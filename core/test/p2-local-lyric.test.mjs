/* P2 unit tests: pure-memory local lyric parsing (/v1/lyric/parse), manual > sibling precedence,
 * and /proxy streaming behavior (FLAC binary pass-through, 302 redirect, upstream 403 -> 502).
 *
 * Run with: node --test core/test/p2-local-lyric.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApi } from '../api.mjs';
import { parseLocalLyric, exportLyric } from '../lyric.mjs';
import { createProxy } from '../proxy.mjs';
import { openStore } from '../store.mjs';

const TOKEN = 'p2-test-token';

const YRC = [
  '[1000,2000](1000,500,0)你(1500,500,0)好(2000,1000,0)呀',
  '[3500,1500](3500,700,0)世(4200,800,0)界',
].join('\n');

const ENHANCED_LRC = [
  '[00:01.00]<00:01.00>你<00:01.50>好<00:02.00>呀',
  '[00:03.50]<00:03.50>世<00:04.20>界',
].join('\n');

const PLAIN_LRC = [
  '[00:01.00]你好呀',
  '[00:03.50]世界',
].join('\n');

const KRC = [
  '[1000,2000]<0,500,0>你<500,500,0>好<1000,1000,0>呀',
  '[3500,1500]<0,700,0>世<700,800,0>界',
].join('\n');

const VTT = [
  'WEBVTT',
  '',
  '00:01.000 --> 00:03.000',
  '你好呀',
  '',
  '00:03.500 --> 00:05.000',
  '世界',
].join('\n');

function tableCount(store) {
  return store.db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type='table'").get().n;
}

async function serveApi({ store, lyricManualIo = true, proxy = null } = {}) {
  const realStore = store || openStore(':memory:');
  const api = createApi({
    store: realStore,
    token: TOKEN,
    startedAt: Date.now(),
    version: 'test',
    proxy: proxy || createProxy({ log: () => {} }),
    lyricManualIo,
  });
  const server = http.createServer(api);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  return {
    base,
    store: realStore,
    close: async () => {
      await new Promise((resolve) => server.close(resolve));
      if (!store) realStore.close();
    },
  };
}

test('parseLocalLyric parses yrc/elrc/krc as word-by-word and keeps lrc/vtt honest', () => {
  const yrcDoc = parseLocalLyric(YRC, { format: 'yrc', fileName: 'demo.yrc' });
  assert.equal(yrcDoc.source.wordSync, 'local');
  assert.equal(yrcDoc.source.wordByWord, true);
  assert.equal(yrcDoc.source.localFormat, 'yrc');
  assert.equal(yrcDoc.source.localFile, 'demo.yrc');
  assert.equal(yrcDoc.lines.length, 2);

  const elrcDoc = parseLocalLyric(ENHANCED_LRC, { fileName: 'demo.lrc' });
  assert.equal(elrcDoc.source.wordSync, 'local');
  assert.equal(elrcDoc.source.wordByWord, true);
  assert.equal(elrcDoc.source.localFormat, 'elrc');

  const lrcDoc = parseLocalLyric(PLAIN_LRC, { fileName: 'demo.lrc' });
  assert.equal(lrcDoc.source.wordSync, 'local');
  assert.equal(lrcDoc.source.wordByWord, false, 'plain LRC must not pretend to be word-by-word');
  assert.equal(lrcDoc.source.localFormat, 'lrc');

  const krcDoc = parseLocalLyric(KRC, { format: 'krc', fileName: 'demo.krc' });
  assert.equal(krcDoc.source.wordSync, 'local');
  assert.equal(krcDoc.source.wordByWord, true);
  assert.equal(krcDoc.source.localFormat, 'krc');

  const vttDoc = parseLocalLyric(VTT, { format: 'vtt', fileName: 'demo.vtt' });
  assert.equal(vttDoc.source.wordSync, 'local');
  assert.equal(vttDoc.source.wordByWord, false);
  assert.equal(vttDoc.source.localFormat, 'vtt');
});

test('parseLocalLyric preserves wordByWord on lyra.lyric.v1 JSON and rejects non-lyric JSON', () => {
  const lineLevelDoc = parseLocalLyric(PLAIN_LRC, { fileName: 'plain.lrc' });
  const exportedLineJson = exportLyric(lineLevelDoc, 'json', { name: 'Demo' }).content;
  const parsedLineJson = parseLocalLyric(exportedLineJson, { fileName: 'plain.json' });
  assert.equal(parsedLineJson.source.wordByWord, false);
  assert.equal(parsedLineJson.source.localFormat, 'json');

  const wordLevelDoc = parseLocalLyric(YRC, { format: 'yrc', fileName: 'word.yrc' });
  const exportedWordJson = exportLyric(wordLevelDoc, 'json', { name: 'Demo' }).content;
  const parsedWordJson = parseLocalLyric(exportedWordJson, { fileName: 'word.json' });
  assert.equal(parsedWordJson.source.wordByWord, true);

  assert.throws(() => parseLocalLyric('{"hello": "world"}', { fileName: 'package.json' }), /lyra\.lyric\.v1/);
  assert.throws(() => parseLocalLyric('   ', { fileName: 'empty.lrc' }), /空的/);
});

test('POST /v1/lyric/parse requires auth, enforces POST, ignores lyricManualIo=false, and does not alter DB tables', async () => {
  const srv = await serveApi({ lyricManualIo: false });
  try {
    const tablesBefore = tableCount(srv.store);

    const unauth = await fetch(srv.base + '/v1/lyric/parse', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: PLAIN_LRC }),
    });
    assert.equal(unauth.status, 401);

    const wrongMethod = await fetch(srv.base + '/v1/lyric/parse?token=' + TOKEN);
    assert.equal(wrongMethod.status, 405);

    const ok = await fetch(srv.base + '/v1/lyric/parse?token=' + TOKEN, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: YRC, format: 'yrc', fileName: 'song.yrc' }),
    });
    assert.equal(ok.status, 200);
    const body = await ok.json();
    assert.equal(body.ok, true);
    assert.equal(body.lines, 2);
    assert.equal(body.wordByWord, true);
    assert.equal(body.format, 'yrc');
    assert.equal(body.doc.source.wordSync, 'local');

    assert.equal(tableCount(srv.store), tablesBefore, 'must not create lyric_manual or modify schema');
  } finally {
    await srv.close();
  }
});

test('GET /v1/lyric?source=file returns manual lyric when present and doc=null otherwise', async () => {
  const srv = await serveApi({ lyricManualIo: true });
  try {
    const filePath = 'E:\\Music\\Test Song.mp3';
    const emptyRes = await fetch(
      srv.base + '/v1/lyric?token=' + TOKEN + '&source=file&id=' + encodeURIComponent(filePath)
    );
    assert.equal(emptyRes.status, 200);
    const emptyBody = await emptyRes.json();
    assert.equal(emptyBody.ok, true);
    assert.equal(emptyBody.doc, null);

    const saveRes = await fetch(srv.base + '/v1/lyric/manual?token=' + TOKEN, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ source: 'file', id: filePath, title: 'Test Song', content: YRC, format: 'yrc' }),
    });
    assert.equal(saveRes.status, 200);

    const manualRes = await fetch(
      srv.base + '/v1/lyric?token=' + TOKEN + '&source=file&id=' + encodeURIComponent(filePath)
    );
    assert.equal(manualRes.status, 200);
    const manualBody = await manualRes.json();
    assert.equal(manualBody.manual, true);
    assert.equal(manualBody.doc.source.wordSync, 'manual');
  } finally {
    await srv.close();
  }
});

test('/proxy relays binary audio, follows 302 redirects, and turns upstream 403 into 502 JSON', async () => {
  const flacBytes = Buffer.from([0x66, 0x4C, 0x61, 0x43, 0x00, 0x00, 0x00, 0x22, 0x10, 0x00, 0x10, 0x00, 0xAA, 0xBB]);
  const upstream = http.createServer((req, res) => {
    if (req.url === '/redirect') {
      res.writeHead(302, { location: '/track.flac' });
      res.end();
      return;
    }
    if (req.url === '/track.flac') {
      res.writeHead(200, {
        'content-type': 'audio/flac',
        'content-length': String(flacBytes.length),
      });
      res.end(flacBytes);
      return;
    }
    res.writeHead(403, { 'content-type': 'text/plain' });
    res.end('forbidden');
  });
  await new Promise((resolve) => upstream.listen(0, '127.0.0.1', resolve));
  const upBase = 'http://127.0.0.1:' + upstream.address().port;

  const srv = await serveApi();
  try {
    const redirRes = await fetch(
      srv.base + '/proxy?token=' + TOKEN + '&u=' + encodeURIComponent(upBase + '/redirect')
    );
    assert.equal(redirRes.status, 200);
    assert.equal(redirRes.headers.get('content-type'), 'audio/flac');
    const gotBuf = Buffer.from(await redirRes.arrayBuffer());
    assert.deepEqual(gotBuf, flacBytes);

    const deniedRes = await fetch(
      srv.base + '/proxy?token=' + TOKEN + '&u=' + encodeURIComponent(upBase + '/denied')
    );
    assert.equal(deniedRes.status, 502);
    const deniedJson = await deniedRes.json();
    assert.equal(deniedJson.ok, false);
  } finally {
    await srv.close();
    await new Promise((resolve) => upstream.close(resolve));
  }
});
