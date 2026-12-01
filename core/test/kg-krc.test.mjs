/* Kugou KRC decrypt, parser, API fallback, and /v1/lyric route tests (pure in-memory, no TCP listen).
 * Run with: node --test core/test/kg-krc.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { deflateSync } from 'node:zlib';
import { parseLyric, detectFormat } from '../lyric.mjs';
import { decryptKrc, createLyricApi } from '../lyric-api.mjs';
import { createApi } from '../api.mjs';
import { openStore } from '../store.mjs';

const TOKEN = 'kg-krc-test-token';
const KRC_KEY = Uint8Array.from([
  0x40, 0x47, 0x61, 0x77, 0x5E, 0x32, 0x74, 0x47,
  0x51, 0x36, 0x31, 0x2D, 0xCE, 0xD2, 0x6E, 0x69,
]);

function encodeKrc(plainText) {
  const deflated = deflateSync(Buffer.from(plainText, 'utf8'));
  const out = Buffer.allocUnsafe(4 + deflated.length);
  out.write('krc1', 0, 'ascii');
  for (let i = 0; i < deflated.length; i++) {
    out[4 + i] = deflated[i] ^ KRC_KEY[i & 15];
  }
  return out;
}

function makeLanguageTag(lyricContent) {
  const json = JSON.stringify({
    content: [
      { type: 0, lyricContent: [] },
      { type: 1, lyricContent },
    ],
  });
  return '[language:' + Buffer.from(json, 'utf8').toString('base64') + ']';
}

function invoke(api, method, pathAndQuery, payload) {
  return new Promise((resolve, reject) => {
    const req = new EventEmitter();
    req.method = method;
    req.url = pathAndQuery;
    req.headers = {};
    if (payload !== undefined) {
      req.headers['content-type'] = 'application/json';
      setImmediate(() => {
        req.emit('data', Buffer.from(JSON.stringify(payload), 'utf8'));
        req.emit('end');
      });
    }
    req.destroy = () => {};

    const headers = {};
    let statusCode = 200;
    const res = {
      setHeader(k, v) { headers[String(k).toLowerCase()] = v; },
      writeHead(code, hdrs) {
        statusCode = code;
        if (hdrs) {
          for (const [k, v] of Object.entries(hdrs)) headers[String(k).toLowerCase()] = v;
        }
      },
      end(body) {
        const text = body ? String(body) : '';
        let parsed = null;
        if (text) {
          try { parsed = JSON.parse(text); } catch { parsed = text; }
        }
        resolve({ status: statusCode, headers, body: parsed });
      },
    };

    Promise.resolve(api(req, res)).catch(reject);
  });
}

const SAMPLE_KRC = [
  '[ti:晴天]',
  '[ar:周杰伦]',
  '[offset:+150]',
  makeLanguageTag([['The story yellow flower'], ['From the day you were born']]),
  '[1000,2000]<0,400,0>故<400,400,0>事<800,600,0>的<1400,600,0>小黄花',
  '[4000,1500] <0,500,0>从<500,500,0>出<1000,500,0>生那年',
].join('\n');

const SAMPLE_LRC = [
  '[00:01.00]故事的小黄花',
  '[00:04.00]从出生那年',
].join('\n');

// ---------------------------------------------------------------- decryptKrc

test('decryptKrc roundtrip strips BOM and confirms byte 5 is ciphertext "8"', () => {
  const raw = encodeKrc('\uFEFF' + SAMPLE_KRC);
  assert.equal(raw.subarray(0, 4).toString('ascii'), 'krc1');
  assert.equal(raw[4], 0x38, 'zlib 0x78 XOR 0x40("@") produces 0x38("8"), making prefix look like "krc18"');

  const decoded = decryptKrc(raw.toString('base64'));
  assert.equal(decoded, SAMPLE_KRC);
});

test('decryptKrc rejects short, bad magic, corrupt zlib, and empty payloads', () => {
  assert.throws(() => decryptKrc(''), /empty/);
  assert.throws(() => decryptKrc('   '), /empty/);
  assert.throws(() => decryptKrc(Buffer.from('krc1', 'ascii')), /header/);
  assert.throws(() => decryptKrc(Buffer.from('krc2abcdef', 'ascii').toString('base64')), /header/);
  assert.throws(() => decryptKrc(Buffer.from('krc1not-valid-zlib', 'ascii').toString('base64')));
  assert.throws(() => decryptKrc(123), /type/);
});

// ---------------------------------------------------------------- parseLyric KRC

test('parseLyric detects krc, parses space-prefixed body, [language:] translations, and enforces monotonicity', () => {
  assert.equal(detectFormat(SAMPLE_KRC), 'krc');
  const doc = parseLyric(SAMPLE_KRC, { providerId: 'lx:kg' });
  assert.equal(doc.source.format, 'krc');
  assert.equal(doc.source.wordByWord, true);
  assert.equal(doc.offsetMs, 150);
  assert.equal(doc.lines.length, 2);

  assert.equal(doc.lines[0].text, '故事的小黄花');
  assert.equal(doc.lines[0].translation, 'The story yellow flower');
  assert.equal(doc.lines[0].words.length, 6);
  assert.equal(doc.lines[1].text, '从出生那年');
  assert.equal(doc.lines[1].translation, 'From the day you were born');

  // Monotonicity & slightly overlapping/past-end words
  const edgeKrc = [
    '[language:not-valid-base64!!!]',
    '[1000,1000]<0,400,0>你<300,400,0>好<900,500,0>呀',
  ].join('\n');
  const edgeDoc = parseLyric(edgeKrc, { format: 'krc' });
  assert.equal(edgeDoc.lines.length, 1);
  assert.equal(edgeDoc.lines[0].translation, '');
  const words = edgeDoc.lines[0].words;
  assert.equal(words.length, 3);
  for (let i = 0; i < words.length; i++) {
    assert.ok(words[i].start >= edgeDoc.lines[0].start - 1e-6);
    assert.ok(words[i].end > words[i].start);
    assert.ok(words[i].end <= edgeDoc.lines[0].end + 1e-6);
    if (i > 0) assert.ok(words[i].start >= words[i - 1].start);
  }
});

// ---------------------------------------------------------------- createLyricApi kg

test('createLyricApi kugou uses krcs search (uppercase hash + ms duration) and lyrics download', async () => {
  const urls = [];
  const krcB64 = encodeKrc(SAMPLE_KRC).toString('base64');
  const api = createLyricApi({
    log: () => {},
    fetchJson: async (url) => {
      urls.push(url);
      if (url.startsWith('http://krcs.kugou.com/search')) {
        return { candidates: [{ id: '857594445', accesskey: 'ABCDEF0123456789ABCDEF0123456789' }] };
      }
      if (url.startsWith('http://lyrics.kugou.com/download') && url.includes('fmt=krc')) {
        return { content: krcB64 };
      }
      throw new Error('unexpected url: ' + url);
    },
  });

  const res = await api.fetchLyric('kg', { id: 'fb6c0a7ec637ecfa8438a4b4475f0170', interval: 245 });
  assert.ok(res && res.krc);
  assert.equal(urls.length, 2);
  assert.match(urls[0], /^http:\/\/krcs\.kugou\.com\/search\?/);
  assert.match(urls[0], /duration=245000/);
  assert.match(urls[0], /hash=FB6C0A7EC637ECFA8438A4B4475F0170/);
  assert.match(urls[1], /^http:\/\/lyrics\.kugou\.com\/download\?/);
  assert.match(urls[1], /fmt=krc/);
});

test('createLyricApi kugou falls back to LRC when KRC decrypt fails or parses empty', async () => {
  const urls = [];
  const lrcB64 = Buffer.from(SAMPLE_LRC, 'utf8').toString('base64');
  const api = createLyricApi({
    log: () => {},
    fetchJson: async (url) => {
      urls.push(url);
      if (url.includes('krcs.kugou.com/search')) {
        return { candidates: [{ id: '123', accesskey: 'ak123' }] };
      }
      if (url.includes('fmt=krc')) {
        return { content: Buffer.from('krc1corrupt', 'ascii').toString('base64') };
      }
      if (url.includes('fmt=lrc')) {
        return { content: lrcB64 };
      }
      return null;
    },
  });

  const res = await api.fetchLyric('kg', { hash: 'ABC123', durationMs: 180000 });
  assert.equal(urls.length, 3);
  assert.equal(res.krc, undefined);
  assert.equal(res.lyric, SAMPLE_LRC);

  // Empty KRC lines -> also falls back to LRC
  const emptyKrcB64 = encodeKrc('[ti:空歌]\n').toString('base64');
  const api2 = createLyricApi({
    log: () => {},
    fetchJson: async (url) => {
      if (url.includes('krcs.kugou.com/search')) return { candidates: [{ id: '123', accesskey: 'ak' }] };
      if (url.includes('fmt=krc')) return { content: emptyKrcB64 };
      if (url.includes('fmt=lrc')) return { content: lrcB64 };
      return null;
    },
  });
  const res2 = await api2.fetchLyric('kg', { hash: 'ABC123' });
  assert.equal(res2.lyric, SAMPLE_LRC);
});

test('createLyricApi kugou respects kgKrc=false and empty candidates', async () => {
  const urls = [];
  const lrcB64 = Buffer.from(SAMPLE_LRC, 'utf8').toString('base64');
  const api = createLyricApi({
    log: () => {},
    kgKrc: false,
    fetchJson: async (url) => {
      urls.push(url);
      if (url.includes('krcs.kugou.com/search')) return { candidates: [{ id: '123', accesskey: 'ak' }] };
      return { content: lrcB64 };
    },
  });
  const res = await api.fetchLyric('kg', { id: 'HASH1' });
  assert.equal(urls.length, 2);
  assert.ok(urls[1].includes('fmt=lrc'));
  assert.equal(res.lyric, SAMPLE_LRC);

  const emptyApi = createLyricApi({
    log: () => {},
    fetchJson: async () => ({ candidates: [] }),
  });
  assert.equal(await emptyApi.fetchLyric('kg', { id: 'HASH2' }), null);
});

// ---------------------------------------------------------------- /v1/lyric route integration

test('/v1/lyric kg KRC: caches result, beats Qishu by default, and allows explicit qs=auto override', async () => {
  const store = openStore(':memory:');
  let fetchCalls = 0;
  let qsCalls = 0;
  const krcB64 = encodeKrc(SAMPLE_KRC).toString('base64');
  const api = createApi({
    store,
    token: TOKEN,
    startedAt: Date.now(),
    version: 'test',
    lx: { ask: async () => '' },
    lyricApi: createLyricApi({
      log: () => {},
      fetchJson: async (url) => {
        fetchCalls++;
        if (url.includes('krcs.kugou.com/search')) return { candidates: [{ id: '1', accesskey: 'ak' }] };
        return { content: krcB64 };
      },
    }),
    qsAuto: true,
    qsLyric: {
      async enhance(doc) {
        qsCalls++;
        if (doc.lines[0].text.includes('故事')) {
          return { ok: false, reason: 'no match' };
        }
        return { ok: true, id: '999', matched: 1 };
      },
    },
  });

  try {
    const first = await invoke(api, 'GET', '/v1/lyric?token=' + TOKEN + '&source=kg&id=FB6C0A&hash=FB6C0A&interval=240');
    assert.equal(first.status, 200);
    assert.equal(first.body.from, 'platform-krc');
    assert.equal(first.body.doc.source.format, 'krc');
    assert.equal(first.body.doc.source.wordSync, 'krc');
    assert.equal(first.body.doc.source.wordByWord, true);
    assert.equal(qsCalls, 0, 'original KRC must win over Qishu by default');

    const second = await invoke(api, 'GET', '/v1/lyric?token=' + TOKEN + '&source=kg&id=FB6C0A&hash=FB6C0A');
    assert.equal(second.body.cached, true);
    assert.equal(fetchCalls, 2, 'cached KRC must not re-query platform');

    // Explicit qs=auto tries Qishu; when Qishu fails, KRC is preserved
    const explicitFail = await invoke(api, 'GET', '/v1/lyric?token=' + TOKEN + '&source=kg&id=FB6C0A&qs=auto');
    assert.equal(qsCalls, 1);
    assert.equal(explicitFail.body.doc.source.wordSync, 'krc');
  } finally {
    store.close();
  }
});

test('/v1/lyric kg upgrades script LRC to KRC when available, and preserves script LRC on failure', async () => {
  const store = openStore(':memory:');
  const krcB64 = encodeKrc(SAMPLE_KRC).toString('base64');
  let mode = 'krc';
  const api = createApi({
    store,
    token: TOKEN,
    startedAt: Date.now(),
    version: 'test',
    lx: { ask: async () => ({ lyric: SAMPLE_LRC }) },
    lyricApi: createLyricApi({
      log: () => {},
      fetchJson: async (url) => {
        if (mode === 'fail') throw new Error('network down');
        if (url.includes('krcs.kugou.com/search')) return { candidates: [{ id: '1', accesskey: 'ak' }] };
        if (url.includes('fmt=krc')) return { content: krcB64 };
        return { content: '' };
      },
    }),
  });

  try {
    const upgraded = await invoke(api, 'GET', '/v1/lyric?token=' + TOKEN + '&source=kg&id=HASH_UP&hash=HASH_UP');
    assert.equal(upgraded.body.from, 'platform-krc');
    assert.equal(upgraded.body.doc.source.wordSync, 'krc');
    assert.equal(upgraded.body.doc.source.wordByWord, true);

    mode = 'fail';
    const kept = await invoke(api, 'GET', '/v1/lyric?token=' + TOKEN + '&source=kg&id=HASH_KEEP&hash=HASH_KEEP');
    assert.equal(kept.body.from, 'script');
    assert.equal(kept.body.doc.source.wordSync, 'lrc-only');
    assert.equal(kept.body.doc.source.kgKrcChecked, true);
    assert.equal(kept.body.doc.lines[0].text, '故事的小黄花');
  } finally {
    store.close();
  }
});

test('/v1/lyric kg upgrades legacy lrc-only cache once and stops retrying when KRC is missing', async () => {
  const store = openStore(':memory:');
  store.putLyric('lx:kg:OLD_HASH', {
    schema: 'lyra.lyric.v1',
    offsetMs: 0,
    lines: [{ text: '故事的小黄花', start: 1, end: 4, words: [{ text: '故', start: 1, end: 2 }], translation: '' }],
    source: { providerId: 'lx:kg', format: 'lrc', wordByWord: false, wordSync: 'lrc-only', qsVersion: 3 },
  });

  let fetchCalls = 0;
  const api = createApi({
    store,
    token: TOKEN,
    startedAt: Date.now(),
    version: 'test',
    lx: { ask: async () => '' },
    lyricApi: createLyricApi({
      log: () => {},
      fetchJson: async (url) => {
        fetchCalls++;
        if (url.includes('krcs.kugou.com/search')) return { candidates: [] };
        return null;
      },
    }),
  });

  // lx returns '' and platform has no candidates -> simulate lx returning LRC so kgKrcChecked is persisted
  const apiWithScript = createApi({
    store,
    token: TOKEN,
    startedAt: Date.now(),
    version: 'test',
    lx: { ask: async () => ({ lyric: SAMPLE_LRC }) },
    lyricApi: createLyricApi({
      log: () => {},
      fetchJson: async () => {
        fetchCalls++;
        return { candidates: [] };
      },
    }),
  });

  try {
    const first = await invoke(apiWithScript, 'GET', '/v1/lyric?token=' + TOKEN + '&source=kg&id=OLD_HASH&hash=OLD_HASH');
    assert.equal(first.body.cached, false);
    assert.equal(first.body.doc.source.kgKrcChecked, true);
    assert.equal(fetchCalls, 1);

    const second = await invoke(apiWithScript, 'GET', '/v1/lyric?token=' + TOKEN + '&source=kg&id=OLD_HASH&hash=OLD_HASH');
    assert.equal(second.body.cached, true);
    assert.equal(fetchCalls, 1, 'kgKrcChecked=true prevents infinite retries');

    // Keep unused variable warning clear by checking api with empty lx doesn't crash when disabled
    assert.ok(api);
  } finally {
    store.close();
  }
});

test('/v1/lyric manual lyric overrides kg KRC and lyricKgKrc=false disables upgrade/recheck', async () => {
  const store = openStore(':memory:');
  store.putLyric('lx:kg:NO_UPGRADE', {
    schema: 'lyra.lyric.v1',
    offsetMs: 0,
    lines: [{ text: '旧行级', start: 1, end: 3, words: [{ text: '旧', start: 1, end: 3 }], translation: '' }],
    source: { providerId: 'lx:kg', format: 'lrc', wordByWord: false, wordSync: 'lrc-only', qsVersion: 3 },
  });

  let fetchCalls = 0;
  const krcB64 = encodeKrc(SAMPLE_KRC).toString('base64');
  const apiDisabled = createApi({
    store,
    token: TOKEN,
    startedAt: Date.now(),
    version: 'test',
    lyricKgKrc: false,
    lx: { ask: async () => ({ lyric: SAMPLE_LRC }) },
    lyricApi: createLyricApi({
      log: () => {},
      kgKrc: false,
      fetchJson: async () => { fetchCalls++; return { candidates: [{ id: '1', accesskey: 'ak' }] }; },
    }),
  });

  const apiEnabled = createApi({
    store,
    token: TOKEN,
    startedAt: Date.now(),
    version: 'test',
    lyricKgKrc: true,
    lx: { ask: async () => '' },
    lyricApi: createLyricApi({
      log: () => {},
      kgKrc: true,
      fetchJson: async (url) => {
        if (url.includes('krcs.kugou.com/search')) return { candidates: [{ id: '1', accesskey: 'ak' }] };
        return { content: krcB64 };
      },
    }),
  });

  try {
    const cachedOld = await invoke(apiDisabled, 'GET', '/v1/lyric?token=' + TOKEN + '&source=kg&id=NO_UPGRADE&hash=NO_UPGRADE');
    assert.equal(cachedOld.body.cached, true);
    assert.equal(fetchCalls, 0, 'lyricKgKrc=false must not re-fetch legacy lrc-only cache');

    const scriptOnly = await invoke(apiDisabled, 'GET', '/v1/lyric?token=' + TOKEN + '&source=kg&id=SCRIPT_ONLY&hash=SCRIPT_ONLY');
    assert.equal(scriptOnly.body.from, 'script');
    assert.equal(fetchCalls, 0, 'lyricKgKrc=false must not upgrade script LRC');

    // Manual lyric priority over kg KRC
    await invoke(apiEnabled, 'POST', '/v1/lyric/manual?token=' + TOKEN, {
      source: 'kg',
      id: 'MANUAL_KG',
      title: '晴天',
      content: '[1000,2000](1000,500,0)手(1500,500,0)工',
    });
    const manualGot = await invoke(apiEnabled, 'GET', '/v1/lyric?token=' + TOKEN + '&source=kg&id=MANUAL_KG&hash=MANUAL_KG');
    assert.equal(manualGot.body.from, 'manual');
    assert.equal(manualGot.body.doc.source.wordSync, 'manual');
    assert.equal(manualGot.body.doc.lines[0].text, '手工');
  } finally {
    store.close();
  }
});
