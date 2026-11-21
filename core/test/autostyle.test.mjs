/* M23 · auto-style picker unit tests (pure functions in core/autostyle.mjs).
 * Covers: tier mapping across BPM/energy/brightness combinations, every threshold
 * boundary, illegal/unknown inputs (never throws, degrades sanely), the brightness
 * trim + clamp, featuresFromFrames (v1 §6.6 top-3-band share), and autoStyleForRow.
 * The "analysis not ready" fallback lives in the kernel (no autoStyle -> old default
 * logic) and is asserted by tests/m23/run.mjs on the real program.
 * Run with: node --test core/test/
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  pickStyle, featuresFromFrames, autoStyleForRow,
  TIERS, BPM_LIVELY, BPM_CALM, ENERGY_LOUD, ENERGY_QUIET,
  BRIGHT_HI, BRIGHT_LO, BASE_INTENSITY, INTENSITY_MIN, INTENSITY_MAX,
} from '../autostyle.mjs';

// frame builder: [8 bands, energy, beat]
function frame(bands, energy, beat = 0) {
  return Buffer.from([...bands, energy, beat]);
}
const flat = (v) => [v, v, v, v, v, v, v, v];

test('constants: three tiers, base intensities ordered calm < steady < lively', () => {
  assert.deepEqual(TIERS, ['calm', 'steady', 'lively']);
  assert.ok(BASE_INTENSITY.calm < BASE_INTENSITY.steady);
  assert.ok(BASE_INTENSITY.steady < BASE_INTENSITY.lively);
  assert.ok(INTENSITY_MIN <= BASE_INTENSITY.calm - 0.1 + 1e-9);
  assert.ok(INTENSITY_MAX >= BASE_INTENSITY.lively + 0.1 - 1e-9);
});

test('lively: 140 BPM + loud energy -> lively 1.3 (mid brightness, no trim)', () => {
  const r = pickStyle({ bpm: 140, energy: 180, brightness: 0.3 });
  assert.equal(r.tier, 'lively');
  assert.equal(r.intensity, 1.3);
  assert.match(r.reason, /140/);
  assert.match(r.reason, /180/);
  assert.match(r.reason, /lively/);
});

test('calm: 70 BPM + quiet -> calm, low brightness trims to 0.5', () => {
  const r = pickStyle({ bpm: 70, energy: 30, brightness: 0.05 });
  assert.equal(r.tier, 'calm');
  assert.equal(r.intensity, 0.5);   // 0.6 - 0.1
  assert.match(r.reason, /70/);
});

test('steady: 110 BPM + medium energy -> steady 1.0', () => {
  const r = pickStyle({ bpm: 110, energy: 90, brightness: 0.3 });
  assert.equal(r.tier, 'steady');
  assert.equal(r.intensity, 1.0);
});

test('boundary bpm 89/90: 89 is calm, 90 is steady (energy middle)', () => {
  assert.equal(pickStyle({ bpm: 89, energy: 90, brightness: 0.3 }).tier, 'calm');
  assert.equal(pickStyle({ bpm: 90, energy: 90, brightness: 0.3 }).tier, 'steady');
});

test('boundary bpm 127/128: 127 steady, 128 lively (energy loud)', () => {
  assert.equal(pickStyle({ bpm: 127, energy: 150, brightness: 0.3 }).tier, 'steady');
  assert.equal(pickStyle({ bpm: 128, energy: 150, brightness: 0.3 }).tier, 'lively');
});

test('boundary energy 54/55: 54 calm, 55 steady (bpm middle)', () => {
  assert.equal(pickStyle({ bpm: 110, energy: 54, brightness: 0.3 }).tier, 'calm');
  assert.equal(pickStyle({ bpm: 110, energy: 55, brightness: 0.3 }).tier, 'steady');
});

test('boundary energy 109/110 at 140 BPM: 109 steady, 110 lively', () => {
  assert.equal(pickStyle({ bpm: 140, energy: 109, brightness: 0.3 }).tier, 'steady');
  assert.equal(pickStyle({ bpm: 140, energy: 110, brightness: 0.3 }).tier, 'lively');
});

test('lively rule needs BOTH: fast but quiet is calm, loud but slow is calm', () => {
  assert.equal(pickStyle({ bpm: 150, energy: 40, brightness: 0.3 }).tier, 'calm');
  assert.equal(pickStyle({ bpm: 70, energy: 200, brightness: 0.3 }).tier, 'calm');
});

test('unknown bpm (0) never guesses lively; energy rules still apply', () => {
  assert.equal(pickStyle({ bpm: 0, energy: 200, brightness: 0.3 }).tier, 'steady');
  assert.equal(pickStyle({ bpm: 0, energy: 20, brightness: 0.3 }).tier, 'calm');
});

test('brightness trim boundaries: 0.19 -> -0.1, 0.20 none, 0.39 none, 0.40 -> +0.1', () => {
  assert.equal(pickStyle({ bpm: 110, energy: 90, brightness: 0.19 }).intensity, 0.9);
  assert.equal(pickStyle({ bpm: 110, energy: 90, brightness: 0.20 }).intensity, 1.0);
  assert.equal(pickStyle({ bpm: 110, energy: 90, brightness: 0.39 }).intensity, 1.0);
  assert.equal(pickStyle({ bpm: 110, energy: 90, brightness: 0.40 }).intensity, 1.1);
});

test('intensity clamps: lively+bright <= 1.4, calm+dark >= 0.5', () => {
  assert.equal(pickStyle({ bpm: 160, energy: 250, brightness: 1 }).intensity, 1.4);
  assert.equal(pickStyle({ bpm: 60, energy: 5, brightness: 0 }).intensity, 0.5);
});

test('illegal inputs degrade, never throw: NaN/undefined/negative/out-of-range', () => {
  const bad = [
    { bpm: NaN, energy: NaN, brightness: NaN },
    { bpm: -120, energy: -5, brightness: -0.2 },
    { bpm: 9999, energy: 9999, brightness: 7 },
    { bpm: 'abc', energy: null, brightness: undefined },
    {},
  ];
  for (const input of bad) {
    const r = pickStyle(input);
    assert.ok(TIERS.includes(r.tier), JSON.stringify(input));
    assert.ok(r.intensity >= INTENSITY_MIN && r.intensity <= INTENSITY_MAX);
    assert.ok(Number.isFinite(r.bpm) && Number.isFinite(r.energy) && Number.isFinite(r.brightness));
    assert.ok(r.reason.length > 0);
  }
  assert.equal(pickStyle({ bpm: NaN, energy: NaN, brightness: NaN }).tier, 'calm'); // all -> 0
  assert.equal(pickStyle({ bpm: 9999, energy: 9999, brightness: 7 }).tier, 'lively'); // clamped 500/255/1
  assert.equal(pickStyle({ bpm: -120, energy: -5, brightness: -0.2 }).tier, 'calm');
});

test('reason carries the actual values (log must show the evidence)', () => {
  const r = pickStyle({ bpm: 132, energy: 141.25, brightness: 0.412 });
  assert.match(r.reason, /132/);
  assert.match(r.reason, /141\.3/);
  assert.match(r.reason, /0\.412/);
  assert.equal(r.tier, 'lively');
  assert.equal(r.intensity, 1.4);
});

test('featuresFromFrames: mean energy + top-3-band share (v1 §6.6)', () => {
  // two frames: energy 100 and 200 -> mean 150; bands all 10 except top three = 30
  // per frame bandSum = 5*10 + 3*30 = 140, hiSum = 90 -> brightness 90/140
  const data = Buffer.concat([
    frame([10, 10, 10, 10, 10, 30, 30, 30], 100),
    frame([10, 10, 10, 10, 10, 30, 30, 30], 200),
  ]);
  const f = featuresFromFrames(data);
  assert.equal(f.energy, 150);
  assert.ok(Math.abs(f.brightness - 90 / 140) < 1e-9);
});

test('featuresFromFrames: uniform bands -> brightness exactly 3/8', () => {
  const f = featuresFromFrames(frame(flat(40), 128));
  assert.equal(f.energy, 128);
  assert.ok(Math.abs(f.brightness - 3 / 8) < 1e-9);
});

test('featuresFromFrames: silence / empty / truncated input -> zeros, no NaN', () => {
  for (const data of [Buffer.alloc(0), Buffer.alloc(10), frame(flat(0), 0), Buffer.alloc(7), null, undefined, '']) {
    const f = featuresFromFrames(data);
    assert.equal(f.energy, 0);
    assert.equal(f.brightness, 0);
  }
});

test('featuresFromFrames accepts base64 (the cached row shape)', () => {
  const buf = frame(flat(20), 90);
  const f = featuresFromFrames(buf.toString('base64'));
  assert.equal(f.energy, 90);
  assert.ok(Math.abs(f.brightness - 3 / 8) < 1e-9);
});

test('featuresFromFrames: high-heavy spectrum reads bright, bass-heavy reads dark', () => {
  const bright = featuresFromFrames(frame([0, 0, 0, 0, 0, 80, 80, 80], 200));
  const dark = featuresFromFrames(frame([80, 80, 80, 0, 0, 0, 0, 0], 200));
  assert.equal(bright.brightness, 1);
  assert.equal(dark.brightness, 0);
});

test('autoStyleForRow: cached row -> decision; missing/empty row -> null (not ready)', () => {
  const row = { bpm: 140, frames: Buffer.concat([frame([10, 10, 10, 10, 10, 60, 60, 60], 180)]).toString('base64') };
  const r = autoStyleForRow(row);
  assert.equal(r.tier, 'lively');
  assert.equal(r.bpm, 140);
  assert.equal(r.energy, 180);
  assert.ok(r.brightness > BRIGHT_HI);
  assert.equal(r.intensity, 1.4);
  assert.equal(autoStyleForRow(null), null);
  assert.equal(autoStyleForRow({}), null);
  assert.equal(autoStyleForRow({ bpm: 120, frames: '' }), null);
});

test('threshold exports match the documented M23 decision', () => {
  assert.equal(BPM_LIVELY, 128);
  assert.equal(BPM_CALM, 90);
  assert.equal(ENERGY_LOUD, 110);
  assert.equal(ENERGY_QUIET, 55);
  assert.equal(BRIGHT_HI, 0.4);
  assert.equal(BRIGHT_LO, 0.2);
});