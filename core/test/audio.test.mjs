/* M22 C1 · audio analysis unit tests (upgrade-plan §2.4, v1 §5.8):
 *   1. synthetic click track -> peak frames land on 0.5 s multiples ±1 frame
 *   2. 8-band range & normalization
 *   3. cache reuse (same track/fps hits; force / fps change / mtime change re-analyse)
 *   4. missing ffmpeg -> readable error, quiet degradation (no throw)
 * plus the kill switch (audio_reactive=0 / --no-audio must not even create the table).
 *
 * The click track is synthesized on the fly: PCM computed here, wrapped into a WAV by ffmpeg
 * (PENGUIN_FFMPEG via tests/lib/env.mjs - never hardcoded). No big binaries in the repo.
 * Run with: node --test core/test/
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { openStore } from '../store.mjs';
import {
  createAudio, analysePcm, normalizeFps, bandEdges, audioSettings,
  ANALYSIS_VERSION, BAND_COUNT, FRAME_BYTES, SAMPLE_RATE,
} from '../audio.mjs';
import { ffmpeg } from '../../tests/lib/env.mjs';

const haveFfmpeg = fs.existsSync(ffmpeg);
const sandboxes = [];
function sandbox() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'penguin-m22-unit-'));
  sandboxes.push(dir);
  return dir;
}
test.after(() => {
  if (media) {
    try { media.audio.close(); } catch { /* no job */ }
    try { media.store.close(); } catch { /* closed */ }
  }
  for (const dir of sandboxes) {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* windows may hold wal briefly */ }
  }
});

/** 30 s of 440 Hz tone + one decaying impulse every 0.5 s (v1 §5.8), wrapped by ffmpeg. */
let clickWav = null;
function clickTrack() {
  if (clickWav) return clickWav;
  const dir = sandbox();
  const seconds = 30;
  const n = SAMPLE_RATE * seconds;
  const pcm = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const t = i / SAMPLE_RATE;
    let v = 0.15 * Math.sin(2 * Math.PI * 440 * t);
    const sinceClickMs = (t * 1000) % 500;
    if (t >= 0.5 && sinceClickMs < 25 / SAMPLE_RATE * 1000) {
      const j = Math.round(sinceClickMs / 1000 * SAMPLE_RATE);
      v += 0.9 * Math.exp(-j / 8);   // broadband impulse: excites band 0 clearly
    }
    pcm.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(v * 32767))), i * 2);
  }
  const raw = path.join(dir, 'click.pcm');
  clickWav = path.join(dir, 'click.wav');
  fs.writeFileSync(raw, pcm);
  execFileSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y',
    '-f', 's16le', '-ar', String(SAMPLE_RATE), '-ac', '1', '-i', raw, clickWav]);
  return clickWav;
}

async function waitReady(audio, key, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const a = audio.analysis(key);
    if (a.status !== 'analyzing') return a;
    assert.ok(Date.now() < deadline, 'analysis did not finish in ' + timeoutMs + 'ms');
    await new Promise((r) => setTimeout(r, 50));
  }
}

// Shared enabled instance for the media tests (node:test runs tests in order, serially).
let media = null;
function mediaAudio() {
  if (!media) {
    const store = openStore(path.join(sandbox(), 'core.db'));
    const logs = [];
    const audio = createAudio({ store, ffmpeg, log: (m) => logs.push(m) });
    media = { store, logs, audio };   // closed by the top-level after hook
  }
  return media;
}

const KEY = 'local:click';
const FRAME_MS = 40; // 25 fps

test('click track: peak frames land on 0.5 s multiples ±1 frame', { skip: !haveFfmpeg }, async () => {
  const { audio } = mediaAudio();
  const wav = clickTrack();
  const first = await audio.analyse({ trackKey: KEY, url: wav, durationMs: 30000, fps: 25 });
  assert.deepEqual(first, { ok: true, status: 'analyzing' });
  const a = await waitReady(audio, KEY);
  assert.equal(a.status, 'ready');
  assert.equal(a.ready, true);
  assert.equal(a.frames, 750);           // 30 s * 25 fps
  assert.equal(a.fps, 25);
  assert.equal(a.bands, BAND_COUNT);
  assert.equal(a.version, ANALYSIS_VERSION);
  const data = Buffer.from(a.data, 'base64');
  assert.equal(data.length, a.frames * FRAME_BYTES);

  // band-0 peak near every click (k*500 ms) must sit within ±1 frame of the click.
  for (let k = 1; k < 60; k++) {
    const expect = k * 500;
    const centre = Math.round(expect / FRAME_MS);
    let best = -1;
    let bestValue = -1;
    for (let f = centre - 3; f <= centre + 3; f++) {
      const v = data[f * FRAME_BYTES];
      if (v > bestValue) { bestValue = v; best = f; }
    }
    assert.ok(Math.abs(best * FRAME_MS - expect) <= FRAME_MS,
      'click ' + k + ': peak frame ' + best + ' off by ' + Math.abs(best * FRAME_MS - expect) + 'ms');
  }

  // beat flags also line up with the clicks, and the BPM estimate is near 120.
  const beats = [];
  for (let f = 0; f < a.frames; f++) if (data[f * FRAME_BYTES + 9]) beats.push(f * FRAME_MS);
  assert.ok(beats.length >= 50, 'expected ~59 beats, got ' + beats.length);
  for (const t of beats) {
    assert.ok(Math.abs(t - Math.round(t / 500) * 500) <= FRAME_MS, 'beat at ' + t + 'ms off grid');
  }
  assert.ok(a.bpm >= 110 && a.bpm <= 130, 'bpm ' + a.bpm + ' not near 120');
});

test('8 bands: edges, byte range, normalization, silence', { skip: !haveFfmpeg }, async () => {
  const edges = bandEdges();
  assert.equal(edges.length, BAND_COUNT + 1);
  assert.equal(Math.round(edges[0]), 60);
  assert.equal(Math.round(edges[BAND_COUNT]), SAMPLE_RATE / 2); // Nyquist at 8 kHz
  for (let i = 1; i < edges.length; i++) assert.ok(edges[i] > edges[i - 1]);

  const { audio } = mediaAudio();
  const a = audio.analysis(KEY);
  const data = Buffer.from(a.data, 'base64');
  for (const byte of data) assert.ok(byte >= 0 && byte <= 255);

  // pure 440 Hz tone: loudest band is the one containing 440 Hz, and it is loud.
  const tone = new Int16Array(SAMPLE_RATE * 2);
  for (let i = 0; i < tone.length; i++) tone[i] = Math.round(0.5 * 32767 * Math.sin(2 * Math.PI * 440 * i / SAMPLE_RATE));
  const r = analysePcm(tone, 25);
  const f = 25; // one second in
  const bands = [...r.data.slice(f * FRAME_BYTES, f * FRAME_BYTES + BAND_COUNT)];
  const loudest = bands.indexOf(Math.max(...bands));
  assert.ok(edges[loudest] <= 440 && 440 < edges[loudest + 1], '440 Hz landed in band ' + loudest);
  assert.ok(bands[loudest] >= 200, 'loud tone should normalize high, got ' + bands[loudest]);
  assert.ok(r.data[f * FRAME_BYTES + BAND_COUNT] >= 190, 'energy envelope should be high');

  // digital silence: every band, the envelope and the beat flag stay at 0.
  const quiet = analysePcm(new Int16Array(SAMPLE_RATE * 2), 25);
  for (const byte of quiet.data) assert.equal(byte, 0);
  assert.equal(quiet.bpm, 0);
});

test('cache reuse: second analyse hits, force re-analyses', { skip: !haveFfmpeg }, async () => {
  const { store, logs, audio } = mediaAudio();
  const wav = clickTrack();
  const createdAt = () => store.db.prepare('select created_at from audio_analysis where track_key = ?').get(KEY).created_at;
  const before = createdAt();
  const second = await audio.analyse({ trackKey: KEY, url: wav, durationMs: 30000, fps: 25 });
  assert.deepEqual(second, { ok: true, status: 'ready' });   // synchronous cache hit, no job
  assert.ok(logs.some((m) => m.includes('audio: cache hit ' + KEY)));
  assert.equal(createdAt(), before, 'cache hit must not rewrite the row');

  const forced = await audio.analyse({ trackKey: KEY, url: wav, durationMs: 30000, fps: 25, force: true });
  assert.equal(forced.status, 'analyzing');
  const a = await waitReady(audio, KEY);
  assert.equal(a.status, 'ready');
  assert.ok(createdAt() >= before, 'force re-analysis rewrites the row');
});

test('fps invalidation: cached fps != clock_hz re-analyses (§4.4)', { skip: !haveFfmpeg }, async () => {
  const { logs, audio } = mediaAudio();
  const wav = clickTrack();
  const r = await audio.analyse({ trackKey: KEY, url: wav, durationMs: 30000, fps: 30 });
  assert.equal(r.status, 'analyzing', 'fps 25 -> 30 must invalidate the cache');
  assert.ok(logs.some((m) => m.includes('audio: cache fps 25 != clock 30')));
  const a = await waitReady(audio, KEY);
  assert.equal(a.status, 'ready');
  assert.equal(a.fps, 30);
  assert.equal(a.frames, 900);           // 30 s * 30 fps, exact
  // and back again: 30 -> 25 also invalidates
  const back = await audio.analyse({ trackKey: KEY, url: wav, durationMs: 30000, fps: 25 });
  assert.equal(back.status, 'analyzing');
  assert.equal((await waitReady(audio, KEY)).fps, 25);
});

test('local fingerprint: mtime change invalidates the cache', { skip: !haveFfmpeg }, async () => {
  const { logs, audio } = mediaAudio();
  const wav = clickTrack();
  const stat = fs.statSync(wav);
  fs.utimesSync(wav, stat.atime, new Date(stat.mtimeMs + 2000));
  const r = await audio.analyse({ trackKey: KEY, url: wav, durationMs: 30000, fps: 25 });
  assert.equal(r.status, 'analyzing');
  assert.ok(logs.some((m) => m.includes('audio: file changed (sha256/mtime)')));
  assert.equal((await waitReady(audio, KEY)).status, 'ready');
});

test('missing ffmpeg: readable error, quiet degradation, no throw', async () => {
  const store = openStore(path.join(sandbox(), 'core.db'));
  const logs = [];
  const audio = createAudio({ store, ffmpeg: null, log: (m) => logs.push(m) });
  // startup already announces the degradation, exactly once, with the v1 wording
  assert.ok(logs.includes('audio: no ffmpeg, beat layer only'), logs.join(' | '));
  const r = await audio.analyse({ trackKey: 'wy:1', url: 'http://example.invalid/x.mp3', durationMs: 60000, fps: 30 });
  assert.equal(r.ok, false);
  assert.equal(r.error, 'ffmpeg 不在');
  const a = audio.analysis('wy:1');
  assert.equal(a.ready, false);
  assert.equal(a.status, 'unavailable');
  assert.equal(Number(store.db.prepare('select count(*) as n from audio_analysis').get().n), 0);
  audio.close();
  store.close();
});

test('kill switch: audio_reactive=0 / --no-audio never create the table', async () => {
  for (const reason of ['audio_reactive=0', '--no-audio']) {
    const store = openStore(path.join(sandbox(), 'core.db'));
    const logs = [];
    const audio = createAudio({ store, ffmpeg, enabled: false, disableReason: reason, log: (m) => logs.push(m) });
    const tables = store.db.prepare("select name from sqlite_master where type='table' and name='audio_analysis'").all();
    assert.equal(tables.length, 0, reason + ' must not create audio_analysis');
    const r = await audio.analyse({ trackKey: 'wy:1', url: 'x', durationMs: 60000, fps: 30 });
    assert.equal(r.ok, false);
    assert.equal(r.status, 'off');
    assert.ok(logs.some((m) => m.includes('audio: off (' + reason + ')')), logs.join(' | '));
    // v1 §5.8: --no-audio disables the beat layer too; audio_reactive=0 degrades to it.
    assert.ok(logs.some((m) => m.includes(reason === '--no-audio'
      ? 'analysis and beat layer disabled' : 'beat layer only')));
    audio.close();
    store.close();
  }
});

test('audioSettings: ini defaults, audio_reactive=0, --no-audio precedence, limit', () => {
  const dir = sandbox();
  const dbFile = path.join(dir, 'data', 'core.db');
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  // no ini anywhere: default on, 480 s limit (v1 §5.1/§5.3)
  let s = audioSettings({ args: {}, dbFile });
  assert.equal(s.enabled, true);
  assert.equal(s.limitSec, 480);
  // ini next to the exe (one level above data\)
  fs.writeFileSync(path.join(dir, 'penguin-wall.ini'), 'audio_reactive=0\r\naudio_analyse_limit=60\r\n');
  s = audioSettings({ args: {}, dbFile });
  assert.equal(s.enabled, false);
  assert.equal(s.reason, 'audio_reactive=0');
  assert.equal(s.limitSec, 60);
  // --no-audio wins even when the ini says on
  fs.writeFileSync(path.join(dir, 'penguin-wall.ini'), 'audio_reactive=1\r\n');
  s = audioSettings({ args: { 'no-audio': true }, dbFile });
  assert.equal(s.enabled, false);
  assert.equal(s.reason, '--no-audio');
});

test('fps whitelist and unknown duration degrade quietly', async () => {
  assert.equal(normalizeFps(25), 25);
  assert.equal(normalizeFps(30), 30);
  assert.equal(normalizeFps(50), 50);
  assert.equal(normalizeFps(60), 60);
  assert.equal(normalizeFps(24), 30);
  assert.equal(normalizeFps(0), 30);
  assert.equal(normalizeFps('30'), 30);

  const store = openStore(path.join(sandbox(), 'core.db'));
  const logs = [];
  const audio = createAudio({ store, ffmpeg: haveFfmpeg ? ffmpeg : null, log: (m) => logs.push(m) });
  const r = await audio.analyse({ trackKey: 'wy:live', url: 'http://example.invalid/stream', durationMs: 0, fps: 30 });
  assert.equal(r.ok, false);
  assert.ok(r.error.includes('未知时长'));
  assert.ok(logs.some((m) => m.includes('audio: unknown duration wy:live, beat layer only')));
  audio.close();
  store.close();
});