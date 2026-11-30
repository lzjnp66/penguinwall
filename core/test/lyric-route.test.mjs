/* /v1/lyric: does it actually go and get the word-by-word track, and does the cache stop asking?
 *
 * The parser already knew yrc (see lyric.test.mjs); what was missing was plumbing: the platform
 * call only ever asked for `lv`/`tv`, so every document came out of the line-level LRC and the
 * page's words[] was a made-up even split. These tests pin the three things that went wrong when
 * nothing asked for it:
 *
 *   1. yrc wins over lrc when the platform hands over both;
 *   2. the document records that the question was asked (`source.wordSync`), so it is asked ONCE -
 *      for the 11 of 14 songs with no yrc, asking again on every play would be a silent storm;
 *   3. an old cache entry (written before this existed) gets re-asked, but a failed re-ask must not
 *      destroy lyrics the user already has.
 *
 * Fixtures below are real values fetched from the platform on 2026-11-26 (私奔 / 郑钧, id 186513),
 * trimmed to a few lines - the numbers are the point, so they are not invented.
 *
 * Run with: node --test core/test/
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createApi } from '../api.mjs';
import { openStore } from '../store.mjs';

const TOKEN = 'route-test-token';

// Real yrc: [行起点,行时长](字起点,字时长,0)字  - stamps are absolute here (same clock as the line).
const YRC = [
  '[21740,8280](21740,180,0)把(21920,410,0)青(22330,520,0)春(22850,950,0)献(23800,560,0)给(24360,430,0)身(24790,560,0)后(25350,530,0)那(25880,860,0)座(26740,620,0)辉(27360,750,0)煌(28110,140,0)的(28250,630,0)都(28880,1140,0)市',
  '[30260,3000](30260,500,0)别(30760,400,0)再(31160,600,0)哭(31760,900,0)泣',
].join('\n');

const LRC = [
  '[03:02.60]别 再 哭 泣',
  '[03:37.40]把青春献给身后那座辉煌的都市',
].join('\n');

/** A store that only knows the two lyric calls the route makes. */
function makeStore(seed) {
  const rows = new Map(seed ? [seed] : []);
  return {
    rows,
    getLyric(key) { const value = rows.get(key); return value === undefined ? null : JSON.parse(value); },
    putLyric(key, doc) { rows.set(key, JSON.stringify(doc)); },
  };
}

/** A live server around the real handler, so the test exercises routing, auth and JSON together. */
async function serve(services) {
  const api = createApi(Object.assign({
    store: makeStore(),
    token: TOKEN,
    startedAt: Date.now(),
    version: 'test',
  }, services));
  const server = http.createServer(api);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  return {
    get: async (query) => {
      const response = await fetch(base + '/v1/lyric?' + query);
      return { status: response.status, body: await response.json() };
    },
    getPath: async (pathnameAndQuery) => {
      const response = await fetch(base + pathnameAndQuery);
      return { status: response.status, body: await response.json() };
    },
    post: async (pathname, payload) => {
      const response = await fetch(base + pathname + '?token=' + TOKEN, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
      });
      return { status: response.status, body: await response.json() };
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

function services({ yrc, lyric, failAsk }) {
  const calls = { ask: 0, fetch: 0 };
  return {
    calls,
    lx: {
      ask() {
        calls.ask++;
        if (failAsk) return Promise.reject(new Error('lx 脚本没应答'));
        return Promise.resolve('');
      },
    },
    lyricApi: {
      fetchLyric() {
        calls.fetch++;
        return Promise.resolve(yrc ? { lyric, yrc } : { lyric });
      },
    },
  };
}

test('yrc is preferred over lrc and the document says so', async () => {
  const wire = await serve(services({ yrc: YRC, lyric: LRC }));
  try {
    const { status, body } = await wire.get('token=' + TOKEN + '&source=wy&id=186513');
    assert.equal(status, 200);
    assert.equal(body.from, 'platform-yrc', 'reported source names the word-by-word answer');
    assert.equal(body.doc.source.format, 'yrc', 'parsed as yrc, not as line-level lrc');
    assert.equal(body.doc.source.wordByWord, true, 'wordByWord is what the page keys off');
    assert.equal(body.doc.source.wordSync, 'yrc', 'the document records that it was asked');

    const line = body.doc.lines[0];
    assert.equal(line.text, '把青春献给身后那座辉煌的都市');
    assert.equal(line.start, 21.74);
    assert.equal(line.words.length, 14, 'one word slot per character, not a made-up even split');
    assert.equal(line.words[1].text, '青');
    assert.equal(line.words[1].start, 21.92, 'takes the platform stamp, not start + index * step');
    assert.equal(line.words[2].start, 22.33);
    assert.equal(line.words[2].end, 22.85);
  } finally { await wire.close(); }
});

test('the second play is served from cache - the platform is asked once', async () => {
  const plan = services({ yrc: YRC, lyric: LRC });
  const wire = await serve(plan);
  try {
    const first = await wire.get('token=' + TOKEN + '&source=wy&id=186513');
    const second = await wire.get('token=' + TOKEN + '&source=wy&id=186513');
    assert.equal(first.body.cached, false);
    assert.equal(second.body.cached, true);
    assert.equal(plan.calls.fetch, 1, 'wordSync on the stored doc is what stops the second ask');
    assert.equal(plan.calls.ask, 1);
    assert.equal(second.body.doc.source.format, 'yrc');
  } finally { await wire.close(); }
});

test('no yrc: lrc is used and still asked only once', async () => {
  const plan = services({ lyric: LRC });
  const wire = await serve(plan);
  try {
    const first = await wire.get('token=' + TOKEN + '&source=wy&id=347230');
    assert.equal(first.body.from, 'platform');
    assert.equal(first.body.doc.source.format, 'lrc');
    assert.equal(first.body.doc.source.wordSync, 'lrc-only', 'a miss is recorded too, or it re-asks forever');
    await wire.get('token=' + TOKEN + '&source=wy&id=347230');
    assert.equal(plan.calls.fetch, 1);
  } finally { await wire.close(); }
});

test('an old cache entry gets re-asked once and is upgraded to yrc', async () => {
  const legacy = JSON.stringify({
    schema: 'lyra.lyric.v1', offsetMs: 0,
    lines: [{ text: '把青春献给身后那座辉煌的都市', start: 217.4, end: 220, words: [{ text: '把', start: 217.4, end: 218 }], translation: '' }],
    source: { providerId: 'lx:wy', format: 'lrc', wordByWord: false },
  });
  const store = makeStore(['lx:wy:186513', legacy]);
  const wire = await serve(Object.assign(services({ yrc: YRC, lyric: LRC }), { store }));
  try {
    const { body } = await wire.get('token=' + TOKEN + '&source=wy&id=186513');
    assert.equal(body.cached, false, 'a document without wordSync is stale');
    assert.equal(body.doc.source.format, 'yrc');
    assert.equal(body.doc.source.wordSync, 'yrc');
    assert.equal(JSON.parse(store.rows.get('lx:wy:186513')).source.wordSync, 'yrc', 'the upgrade is written back');
  } finally { await wire.close(); }
});

test('a failed re-ask keeps the lyrics the user already had', async () => {
  const legacy = JSON.stringify({
    schema: 'lyra.lyric.v1', offsetMs: 0,
    lines: [{ text: '别 再 哭 泣', start: 182.6, end: 185.6, words: [{ text: '别', start: 182.6, end: 184 }], translation: '' }],
    source: { providerId: 'lx:wy', format: 'lrc', wordByWord: false },
  });
  const store = makeStore(['lx:wy:186513', legacy]);
  const wire = await serve(Object.assign(services({ failAsk: true }), { store }));
  try {
    const { status, body } = await wire.get('token=' + TOKEN + '&source=wy&id=186513');
    assert.equal(status, 200, 'an upgrade attempt must never turn into "no lyrics"');
    assert.equal(body.stale, true);
    assert.equal(body.doc.lines.length, 1);
    assert.equal(body.doc.source.wordSync, undefined, 'nothing was asked successfully, so keep it stale');
  } finally { await wire.close(); }
});

// ------------------------------------------------------------------ 汽水逐字（可选增强）
// 开关由内核（ini lyric_qs）决定：关着时 createApi 根本拿不到 qsLyric，这一段整体跳过。
// 打开后的两条路都要测：成功要写成 qs，失败要留 qsMiss 且文档一个字不改。

test('汽水开着：没有 yrc 的歌被增强，并记成 qs', async () => {
  const plan = services({ lyric: LRC });
  plan.qsAuto = true;
  plan.qsLyric = {
    async enhance(doc) {
      doc.lines[0].words = [{ text: '别', start: 0, end: 1 }];
      return { ok: true, id: '6705077352415627266', matched: 1 };
    },
  };
  const wire = await serve(plan);
  try {
    const { body } = await wire.get('token=' + TOKEN + '&source=wy&id=347230');
    assert.equal(body.doc.source.wordSync, 'qs');
    assert.equal(body.doc.source.wordByWord, true, '汽水增强后必须开启逐字扫光标记');
    assert.equal(body.doc.source.qsTrackId, '6705077352415627266');
    assert.equal(body.doc.source.qsMatched, 1);
  } finally { await wire.close(); }
});

test('汽水没匹配到：记 qsMiss，歌词原样返回', async () => {
  const plan = services({ lyric: LRC });
  plan.qsAuto = true;
  plan.qsLyric = { async enhance() { return { ok: false, reason: 'no match' }; } };
  const wire = await serve(plan);
  try {
    const { status, body } = await wire.get('token=' + TOKEN + '&source=wy&id=347230');
    assert.equal(status, 200);
    assert.equal(body.doc.source.wordSync, 'lrc-only');
    assert.equal(body.doc.source.wordByWord, false, '未匹配到汽水时保持行级');
    assert.ok(body.doc.source.qsMiss > 0, '记住问过，7 天内不再重问');
    assert.equal(body.doc.lines.length, 2);
  } finally { await wire.close(); }
});

test('汽水关着（默认）：一次都不调', async () => {
  let called = 0;
  const plan = services({ lyric: LRC });
  plan.qsLyric = null;
  const wire = await serve(plan);
  try {
    await wire.get('token=' + TOKEN + '&source=wy&id=347230');
    assert.equal(called, 0);
    assert.equal(plan.calls.fetch, 1, '只有平台歌词那一次');
  } finally { await wire.close(); }
});

// ---------------------------------------------------------------- 换源（qs= 参数）
// 三种值：off = 只平台；<id/链接> = 用指定的那一首；auto = 显式要求走汽水。
// 带了这个参数就不许吃缓存——否则用户点了「换」没反应。

test('换源 off：不建汽水，也不吃缓存', async () => {
  let called = 0;
  const plan = services({ lyric: LRC });
  plan.qsLyric = { async enhance() { called++; return { ok: true, id: '1', matched: 1 }; } };
  const wire = await serve(plan);
  try {
    await wire.get('token=' + TOKEN + '&source=wy&id=347230');
    const again = await wire.get('token=' + TOKEN + '&source=wy&id=347230&qs=off');
    assert.equal(called, 0, 'off 就是不用汽水');
    assert.equal(again.body.cached, false, '带 qs 必须重取');
    assert.equal(again.body.doc.source.wordSync, 'lrc-only');
  } finally { await wire.close(); }
});

test('换源 指定 id：把 id 交给汽水，不走搜索', async () => {
  const seen = [];
  const plan = services({ lyric: LRC });
  plan.qsLyric = {
    async enhance(doc, info, forced) {
      seen.push(forced);
      doc.lines[0].words = [{ text: '别', start: 0, end: 1 }];
      return { ok: true, id: forced ? '6705077352415627266' : 'auto', matched: 1 };
    },
  };
  const wire = await serve(plan);
  try {
    const { body } = await wire.get('token=' + TOKEN + '&source=wy&id=347230&qs=6705077352415627266');
    assert.deepEqual(seen, ['6705077352415627266'], '指定值原样传下去');
    assert.equal(body.doc.source.wordSync, 'qs');
    assert.equal(body.doc.source.wordByWord, true);
    assert.equal(body.doc.source.qsTrackId, '6705077352415627266');
    assert.equal(body.doc.source.qsForced, true);
  } finally { await wire.close(); }
});

test('换源 auto：显式要求时即使默认关着也试一次', async () => {
  let called = 0;
  const plan = services({ lyric: LRC });
  plan.qsAuto = false;                                  // ini lyric_qs=0
  plan.qsLyric = { async enhance(doc) { called++; return { ok: true, id: '2', matched: 3 }; } };
  const wire = await serve(plan);
  try {
    await wire.get('token=' + TOKEN + '&source=wy&id=347230');
    assert.equal(called, 0, '默认关着就不试');
    await wire.get('token=' + TOKEN + '&source=wy&id=347230&qs=auto');
    assert.equal(called, 1, '用户显式选「汽水」就试');
  } finally { await wire.close(); }
});

test('默认：有 yrc 就用 yrc，不去碰汽水（用户实测《私奔》结论）', async () => {
  let called = 0;
  const plan = services({ yrc: YRC, lyric: LRC });
  plan.qsAuto = true;                                   // ini lyric_qs=1
  plan.qsLyric = { async enhance() { called++; return { ok: true, id: '1', matched: 1 }; } };
  const wire = await serve(plan);
  try {
    const { body } = await wire.get('token=' + TOKEN + '&source=wy&id=186513');
    assert.equal(called, 0, 'yrc 跟这首歌绑定，汽水是另一版，默认不混用');
    assert.equal(body.doc.source.wordSync, 'yrc');
  } finally { await wire.close(); }
});

test('显式选汽水：压过 yrc（用户点了那一档）', async () => {
  let called = 0;
  const plan = services({ yrc: YRC, lyric: LRC });
  plan.qsAuto = true;
  plan.qsLyric = {
    async enhance(doc) {
      called++;
      doc.lines[0].words = [{ text: '把', start: 21.74, end: 21.92 }];
      return { ok: true, id: '6705077352415627266', matched: 1 };
    },
  };
  const wire = await serve(plan);
  try {
    const { body } = await wire.get('token=' + TOKEN + '&source=wy&id=186513&qs=auto');
    assert.equal(called, 1);
    assert.equal(body.doc.source.wordSync, 'qs');
    assert.equal(body.doc.source.wordByWord, true);
  } finally { await wire.close(); }
});

test('显式选汽水但没匹配到：退回 yrc，不丢逐字', async () => {
  const plan = services({ yrc: YRC, lyric: LRC });
  plan.qsAuto = true;
  plan.qsLyric = { async enhance() { return { ok: false, reason: 'no match' }; } };
  const wire = await serve(plan);
  try {
    const { body } = await wire.get('token=' + TOKEN + '&source=wy&id=186513&qs=auto');
    assert.equal(body.doc.source.wordSync, 'yrc', '一次汽水失败不该把已有的逐字带走');
  } finally { await wire.close(); }
});

test('汽水旧缓存缺 wordByWord=true 时命中缓存自动补正且不重打接口', async () => {
  const staleQs = JSON.stringify({
    schema: 'lyra.lyric.v1',
    offsetMs: 0,
    lines: [{
      text: '别 再 哭 泣',
      start: 182.6,
      end: 185.6,
      words: [{ text: '别', start: 182.6, end: 184 }],
      translation: '',
    }],
    source: { providerId: 'lx:wy', format: 'lrc', wordByWord: false, wordSync: 'qs', qsVersion: 3 },
  });
  const store = makeStore(['lx:wy:347230', staleQs]);
  const plan = services({ lyric: LRC });
  plan.store = store;
  const wire = await serve(plan);
  try {
    const { status, body } = await wire.get('token=' + TOKEN + '&source=wy&id=347230');
    assert.equal(status, 200);
    assert.equal(body.cached, true);
    assert.equal(body.doc.source.wordSync, 'qs');
    assert.equal(body.doc.source.wordByWord, true, '命中旧 qs 缓存时自动补齐 wordByWord=true');
    assert.equal(plan.calls.ask, 0, '命中缓存不应重打音源');
    assert.equal(plan.calls.fetch, 0, '命中缓存不应重打平台');
    assert.equal(JSON.parse(store.rows.get('lx:wy:347230')).source.wordByWord, true, '补正结果写回缓存');
  } finally { await wire.close(); }
});

// ---------------------------------------------------------------- P1: lyric_manual 隔离与防覆写 + 导出

test('lyric_manual 懒建表：未写手工歌词前不创建表，写入后与 lyric 物理隔离', async () => {
  const store = openStore(':memory:');
  try {
    const before = store.db.prepare("select name from sqlite_master where type='table' and name='lyric_manual'").get();
    assert.equal(before, undefined, '没导过手工歌词时不得多建 lyric_manual 表');
    assert.equal(store.getManualLyric('lx:wy:347230'), null);
    assert.equal(store.deleteManualLyric('lx:wy:347230'), false);

    const plan = services({ yrc: YRC, lyric: LRC });
    plan.store = store;
    const wire = await serve(plan);
    try {
      // 先拉一次自动歌词进 lyric 表
      await wire.get('token=' + TOKEN + '&source=wy&id=186513');
      const autoRow = store.getLyric('lx:wy:186513');
      assert.equal(autoRow.source.wordSync, 'yrc');

      // 导入手工逐字歌词 -> 落进 lyric_manual
      const imp = await wire.post('/v1/lyric/manual', {
        source: 'wy',
        id: '186513',
        title: '私奔 (Live)',
        content: '[1000,2000](1000,500,0)手(1500,500,0)工',
      });
      assert.equal(imp.status, 200);
      assert.equal(imp.body.manual, true);
      assert.equal(imp.body.doc.source.wordSync, 'manual');
      assert.equal(imp.body.doc.source.wordByWord, true);

      const after = store.db.prepare("select name from sqlite_master where type='table' and name='lyric_manual'").get();
      assert.equal(after.name, 'lyric_manual');
      // 自动表 lyric 仍原封不动
      assert.equal(store.getLyric('lx:wy:186513').source.wordSync, 'yrc');
      // 读取 /v1/lyric 优先返回 manual
      const got = await wire.get('token=' + TOKEN + '&source=wy&id=186513');
      assert.equal(got.body.from, 'manual');
      assert.equal(got.body.doc.source.wordSync, 'manual');
      assert.equal(got.body.doc.source.wordByWord, true);
      assert.equal(got.body.doc.lines[0].text, '手工');
    } finally { await wire.close(); }
  } finally { store.close(); }
});

test('四条防覆写路径钉死：qsVersion / qs=off|auto / refresh=1 / qsRetry 均不可冲掉手工逐字', async () => {
  const store = openStore(':memory:');
  try {
    const plan = services({ yrc: YRC, lyric: LRC });
    plan.store = store;
    plan.qsAuto = true;
    plan.qsLyric = {
      async enhance(doc) {
        doc.lines[0].words = [{ text: '别', start: 0, end: 1 }];
        return { ok: true, id: '6705077352415627266', matched: 1 };
      },
    };
    const wire = await serve(plan);
    try {
      await wire.post('/v1/lyric/manual', {
        source: 'wy',
        id: '186513',
        title: '私奔',
        content: '[5000,2000](5000,600,0)自(5600,600,0)制',
      });

      // 1) 强行把手工记录里的 qsVersion 改成旧版本 1（模拟未来规则升级到 4）-> 不触发重抓
      const rawRow = store.getManualLyric('lx:wy:186513');
      rawRow.source.qsVersion = 1;
      store.putManualLyric('lx:wy:186513', rawRow, '私奔');
      const r1 = await wire.get('token=' + TOKEN + '&source=wy&id=186513');
      assert.equal(r1.body.doc.source.wordSync, 'manual');
      assert.equal(r1.body.doc.source.wordByWord, true);
      assert.equal(r1.body.doc.lines[0].text, '自制');
      assert.equal(plan.calls.ask, 0);

      // 2) 全局默认 lyric_source=lrc / qs (fromDefault=1) -> 仍优先返回手工歌词，不覆盖
      const r2a = await wire.get('token=' + TOKEN + '&source=wy&id=186513&qs=off&fromDefault=1');
      assert.equal(r2a.body.doc.source.wordSync, 'manual');
      assert.equal(r2a.body.doc.lines[0].text, '自制');
      const r2b = await wire.get('token=' + TOKEN + '&source=wy&id=186513&qs=auto&fromDefault=1');
      assert.equal(r2b.body.doc.source.wordSync, 'manual');
      assert.equal(r2b.body.doc.lines[0].text, '自制');

      // 2b) 单曲临时点芯片 qs=off / qs=auto -> 仅返回临时自动歌词进 lyric 表，绝不破坏 lyric_manual
      const tempOff = await wire.get('token=' + TOKEN + '&source=wy&id=186513&qs=off');
      assert.equal(tempOff.body.doc.source.wordSync, 'yrc');
      const tempAuto = await wire.get('token=' + TOKEN + '&source=wy&id=186513&qs=auto');
      assert.equal(tempAuto.body.doc.source.wordSync, 'qs');
      // 再次普通播放或点 qs=manual，手工歌词完好无损
      const backNormal = await wire.get('token=' + TOKEN + '&source=wy&id=186513');
      assert.equal(backNormal.body.doc.source.wordSync, 'manual');
      assert.equal(backNormal.body.doc.lines[0].text, '自制');

      // 3) refresh=1 -> 不覆盖手工歌词
      const r3 = await wire.get('token=' + TOKEN + '&source=wy&id=186513&refresh=1');
      assert.equal(r3.body.doc.source.wordSync, 'manual');
      assert.equal(r3.body.doc.lines[0].text, '自制');

      // 4) 同表兜底：即使在 lyric 自动表里直接存了一条 wordSync='manual'（且缺 qsVersion），
      // qsVersion 升级 / qsRetry / qs=auto 都不得覆盖它
      store.putLyric('lx:wy:999999', {
        schema: 'lyra.lyric.v1',
        offsetMs: 0,
        lines: [{ text: '旧表手工', start: 1, end: 3, words: [{ text: '旧', start: 1, end: 1.5 }, { text: '表', start: 1.5, end: 2 }, { text: '手', start: 2, end: 2.5 }, { text: '工', start: 2.5, end: 3 }], translation: '' }],
        source: { providerId: 'manual', format: 'yrc', wordByWord: false, wordSync: 'manual', qsVersion: 1 },
      });
      const r4 = await wire.get('token=' + TOKEN + '&source=wy&id=999999');
      assert.equal(r4.body.doc.source.wordSync, 'manual');
      assert.equal(r4.body.doc.source.wordByWord, true);
      assert.equal(r4.body.doc.lines[0].text, '旧表手工');
      await wire.get('token=' + TOKEN + '&source=wy&id=999999&qs=auto');
      assert.equal(store.getLyric('lx:wy:999999').lines[0].text, '旧表手工');
    } finally { await wire.close(); }
  } finally { store.close(); }
});

test('POST /v1/lyric/manual/reset 删除手工歌词后恢复自动源，/v1/lyric/export 返回四种格式文本', async () => {
  const store = openStore(':memory:');
  try {
    const plan = services({ yrc: YRC, lyric: LRC });
    plan.store = store;
    const wire = await serve(plan);
    try {
      await wire.post('/v1/lyric/manual', {
        source: 'wy',
        id: '186513',
        title: '私奔',
        content: '[1000,2000](1000,500,0)自(1500,500,0)制',
      });

      const expYrc = await wire.getPath('/v1/lyric/export?token=' + TOKEN + '&source=wy&id=186513&format=yrc&name=私奔&singer=郑钧');
      assert.equal(expYrc.status, 200);
      assert.equal(expYrc.body.ext, '.yrc');
      assert.match(expYrc.body.content, /\[ti:私奔\]/);
      assert.match(expYrc.body.content, /\[1000,2000\]\(1000,500,0\)自\(1500,500,0\)制/);

      const expJson = await wire.post('/v1/lyric/export', { source: 'wy', id: '186513', format: 'json' });
      assert.equal(expJson.status, 200);
      assert.equal(JSON.parse(expJson.body.content).source.wordSync, 'manual');

      const reset = await wire.post('/v1/lyric/manual/reset', { source: 'wy', id: '186513' });
      assert.equal(reset.status, 200);
      assert.equal(reset.body.removed, true);

      const after = await wire.get('token=' + TOKEN + '&source=wy&id=186513');
      assert.equal(after.body.from, 'platform-yrc');
      assert.equal(after.body.doc.source.wordSync, 'yrc');
    } finally { await wire.close(); }
  } finally { store.close(); }
});

test('lyricManualIo=false 回滚开关生效：拒绝导入导出并跳过 manual 表', async () => {
  const store = openStore(':memory:');
  try {
    const plan = services({ yrc: YRC, lyric: LRC });
    plan.store = store;
    plan.lyricManualIo = false;
    const wire = await serve(plan);
    try {
      const imp = await wire.post('/v1/lyric/manual', { source: 'wy', id: '186513', content: '[00:01.00]abc' });
      assert.equal(imp.status, 503);
      const exp = await wire.getPath('/v1/lyric/export?token=' + TOKEN + '&source=wy&id=186513&format=lrc');
      assert.equal(exp.status, 503);
    } finally { await wire.close(); }
  } finally { store.close(); }
});
