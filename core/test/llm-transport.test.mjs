/* H27 · chat 传输层（transportJson，node:http/https）：
 * - 超时完全由 llm_timeout 说话：连接/等响应头/收正文全程受一个整体 timer 控制，
 *   不再有 undici 的隐式 300s headersTimeout（>300s 的真时长证明在 tests/m31/h27.mjs，
 *   这里用「计时器捕获」证钳制值真被注册成整体超时 timer，不真等 300/600 秒）。
 * - 超时错误 name='AbortError' → generate 走 M31 超时文案分支（不重试 + 人话），
 *   mood 走「超时（…s 没回话）」退启发式；绝不落进「连不上模型接口」。
 * - chat 路径不再经过全局 fetch（fetch 间谍零调用）；stream:false 与响应形状不变。
 * - 取消/中断干净：socket 必关、无悬挂句柄、无未处理 rejection。
 * Run with: node --test core/test/
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import https from 'node:https';
import { spawnSync } from 'node:child_process';
import { createLlm, transportJson } from '../llm.mjs';
import { createMood } from '../mood.mjs';

const unhandled = [];
process.on('unhandledRejection', (reason) => unhandled.push(reason));

const GOOD = [
  "// penguin.lyric/1",
  "window.penguinLyric = { setDoc: function (d) { doc = d; }, setClock: function (p) { position = p; },",
  "  position: function () { return position; }, hasDoc: function () { return !!doc; } };",
  "window.addEventListener('message', function (e) {",
  "  if (e.data && e.data.type === 'penguin-clock') position = e.data.positionMs;",
  "  if (e.data && e.data.type === 'penguin-lyric') doc = e.data.doc;",
  "});",
  "var last = 0;",
  "function loop(now) {",
  "  if (now - last >= 1000) { last = now; window.chrome.webview.postMessage({ type: 'penguin-ack', positionMs: position, seen: 0, version: 'penguin.lyric/1' }); }",
  "  requestAnimationFrame(loop);",
  "}",
  "requestAnimationFrame(loop);",
].join('\n');

const MOOD = {
  label: '燃', valence: 0.62, arousal: 0.88, bpm: 132,
  palette: ['#0b1d3a', '#3fa9f5', '#ffd166'],
  sections: [
    { name: '主歌', start: 0, end: 42, intensity: 0.35 },
    { name: '副歌', start: 42, end: 128, intensity: 0.95 },
  ],
  motifs: [{ keyword: '海阔天空', visual: '横向速度线 + 云层推进' }],
};

function doc(lines) {
  return {
    schema: 'lyra.lyric.v1',
    offsetMs: 0,
    lines: lines.map((text, index) => ({
      text, start: index * 3, end: index * 3 + 2.8,
      words: [{ text, start: index * 3, end: index * 3 + 2.8 }],
    })),
  };
}

/** 假接口：headerDelayMs 故意延迟**响应头**（H27 的病灶场景）；hang=true 永不回话。 */
function fakeServer(reply, { headerDelayMs = 0, tls = null } = {}) {
  const seen = [];
  const sockets = new Set();
  const closed = [];
  const handler = (req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, body: body ? JSON.parse(body) : null });
      const answer = reply(seen.length, JSON.parse(body || '{}'));
      if (answer && answer.hang) return;   // 响应头都不发：等客户端自己超时
      setTimeout(() => {
        res.writeHead(answer.status || 200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(answer.json));
      }, headerDelayMs);
    });
  };
  const server = tls ? https.createServer(tls, handler) : http.createServer(handler);
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => { sockets.delete(socket); closed.push(Date.now()); });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({
      url: (tls ? 'https://' : 'http://') + '127.0.0.1:' + server.address().port,
      seen, closed,
      close: () => new Promise((done) => {
        for (const socket of sockets) socket.destroy();
        server.close(done);
      }),
    }));
  });
}

const scriptAnswer = () => ({
  json: {
    model: 'fake-model-1',
    choices: [{ message: { role: 'assistant', content: '```js\n' + GOOD + '\n```' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 100, completion_tokens: 200 },
  },
});
const genCalls = (server) => server.seen.filter((one) => /\/chat\/completions$/.test(one.url) && one.body && one.body.max_tokens > 1);

const realSetTimeout = globalThis.setTimeout;
const realClearTimeout = globalThis.clearTimeout;

/**
 * 计时器捕获（与 tests/m31/run.mjs 同一手法）：把 delay === expectedMs 的整体超时
 * timer 加速到 20ms 触发，其余定时器原样放行。这样不真等 300/600 秒就能证明
 * 「钳制后的 llm_timeout 值真被注册成了覆盖全程的超时 timer」。
 */
async function withCapturedTimer(expectedMs, fn) {
  const delays = [];
  let accelerated = false;
  globalThis.setTimeout = function (cb, delay, ...rest) {
    if (typeof delay === 'number' && delay >= 2000) delays.push(delay);
    if (!accelerated && delay === expectedMs) { accelerated = true; return realSetTimeout(cb, 20, ...rest); }
    return realSetTimeout(cb, delay, ...rest);
  };
  let watchdog;
  try {
    const guard = new Promise((resolve) => { watchdog = realSetTimeout(() => resolve({ watchdog: true }), 6000); });
    const outcome = await Promise.race([fn(), guard]);
    assert.ok(!outcome || !outcome.watchdog, 'watchdog fired: captured timer never ran');
    return { outcome, delays };
  } finally {
    globalThis.setTimeout = realSetTimeout;
    realClearTimeout(watchdog);
  }
}

test('transportJson: 响应头延迟仍在超时窗内 -> 成功（header 阶段受整体 timer 控制）', async () => {
  const server = await fakeServer(() => ({ json: { hello: 'world' } }), { headerDelayMs: 300 });
  try {
    const started = Date.now();
    const res = await transportJson(server.url + '/v1/chat/completions', {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ping: 1 }), timeoutMs: 2000,
    });
    const elapsed = Date.now() - started;
    assert.equal(res.ok, true);
    assert.equal(res.status, 200);
    assert.deepEqual(JSON.parse(res.body), { hello: 'world' });
    assert.ok(elapsed >= 280, 'really waited for the delayed headers: ' + elapsed + 'ms');
    assert.equal(server.seen.length, 1);
  } finally {
    await server.close();
  }
});

test('transportJson: 超时 name=AbortError、socket 被销毁、可识别为超时', async () => {
  const server = await fakeServer(() => ({ hang: true }));
  try {
    const started = Date.now();
    await assert.rejects(
      transportJson(server.url + '/v1/chat/completions', {
        method: 'POST', body: '{}', timeoutMs: 250,
      }),
      (error) => error.name === 'AbortError',
    );
    const elapsed = Date.now() - started;
    assert.ok(elapsed < 1500, 'timed out at our own 250ms, not some implicit limit: ' + elapsed + 'ms');
    // 客户端超时后必须把连接收掉：服务端看到 socket close。
    const deadline = Date.now() + 2000;
    while (!server.closed.length && Date.now() < deadline) await new Promise((r) => realSetTimeout(r, 25));
    assert.ok(server.closed.length >= 1, 'server saw the socket close after client timeout');
  } finally {
    await server.close();
  }
});

/**
 * 无证书结构断言（openssl 缺失时也必跑）：间谍替换 node:http/https 的 request，
 * https URL 必须命中 node:https、http URL 必须命中 node:http。打到回环 1 端口
 * （必然拒连）——只证「选了哪个模块」，请求本身失败即收口，不需要任何证书。
 */
async function assertProtocolSelection() {
  const realHttpRequest = http.request;
  const realHttpsRequest = https.request;
  const hits = { http: 0, https: 0 };
  http.request = function (...args) { hits.http++; return realHttpRequest.apply(http, args); };
  https.request = function (...args) { hits.https++; return realHttpsRequest.apply(https, args); };
  try {
    await assert.rejects(transportJson('https://127.0.0.1:1/v1', { body: '{}', timeoutMs: 2000 }));
    assert.equal(hits.https, 1, 'https URL -> node:https');
    assert.equal(hits.http, 0, 'https URL must not touch node:http');
    await assert.rejects(transportJson('http://127.0.0.1:1/v1', { body: '{}', timeoutMs: 2000 }));
    assert.equal(hits.http, 1, 'http URL -> node:http');
    assert.equal(hits.https, 1, 'http URL must not touch node:https');
  } finally {
    http.request = realHttpRequest;
    https.request = realHttpsRequest;
  }
}

/**
 * 运行时自签证书（零密钥入库纪律：仓库里不出现任何 .key/.crt，测试自签证书也不例外
 * ——避免触发密钥扫描器、不给纪律留例外口子）。openssl 生成到 os.tmpdir（仓库外，
 * 不会漏进版本库），用完整目录删除；openssl 不可用返回 null，TLS 子断言如实跳过
 * 并标注原因（t.diagnostic），协议选择结构断言照跑，绝不静默放宽。
 * 私钥内容全程不打印、不落日志（openssl 的 stderr 也不外泄）。
 */
function makeLoopbackTls() {
  let dir = null;
  try {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'h27-tls-'));
    const keyFile = path.join(dir, 'localhost.key');
    const crtFile = path.join(dir, 'localhost.crt');
    const run = spawnSync('openssl', [
      'req', '-x509', '-newkey', 'rsa:2048', '-nodes',
      '-keyout', keyFile, '-out', crtFile, '-days', '1',
      '-subj', '/CN=localhost', '-addext', 'subjectAltName=IP:127.0.0.1,DNS:localhost',
    ], { timeout: 30000, windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'] });
    if (run.error || run.status !== 0 || !fs.existsSync(keyFile) || !fs.existsSync(crtFile)) {
      fs.rmSync(dir, { recursive: true, force: true });
      return null;
    }
    return {
      key: fs.readFileSync(keyFile),
      cert: fs.readFileSync(crtFile),
      cleanup: () => fs.rmSync(dir, { recursive: true, force: true }),
    };
  } catch {
    if (dir) { try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* ignore */ } }
    return null;
  }
}

test('transportJson: 协议选择 https→node:https / http→node:http（结构断言必跑）+ 回环 TLS（openssl 运行时自签）', async (t) => {
  await assertProtocolSelection();
  const tls = makeLoopbackTls();
  if (!tls) {
    t.diagnostic('SKIP TLS 子断言：openssl 不可用（未安装或生成失败）；协议选择结构断言已通过，不是静默放宽');
    return;
  }
  const server = await fakeServer(() => ({ json: { secure: true } }), { tls });
  const previous = process.env.NODE_TLS_REJECT_UNAUTHORIZED;
  process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';   // 只影响本测试进程；openssl 运行时自签证书
  try {
    const res = await transportJson(server.url + '/v1/chat/completions', {
      method: 'POST', body: '{}', timeoutMs: 4000,
    });
    assert.equal(res.ok, true);
    assert.deepEqual(JSON.parse(res.body), { secure: true });
    assert.equal(server.seen.length, 1);
  } finally {
    if (previous === undefined) delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
    else process.env.NODE_TLS_REJECT_UNAUTHORIZED = previous;
    await server.close();
    tls.cleanup();   // 临时证书目录（含私钥）跑完即删
  }
});

test('transportJson: 非 http(s) 协议可读报错，不发请求', async () => {
  await assert.rejects(
    transportJson('ftp://127.0.0.1:21/v1', { body: '{}', timeoutMs: 1000 }),
    /http:\/\/ 或 https:\/\//,
  );
});

test('generate: chat 不再经过全局 fetch（fetch 间谍零调用），延迟响应头照样成功', async () => {
  const server = await fakeServer(() => scriptAnswer(), { headerDelayMs: 250 });
  const realFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = () => { fetchCalls++; throw new Error('chat path must not use fetch (H27)'); };
  try {
    const llm = createLlm({ log: () => {} });
    const result = await llm.generate({
      base: server.url, key: 'sk-test', model: 'fake-model-1',
      lyrics: doc(['第一句']), reference: GOOD, hint: '', timeoutMs: 5000,
    });
    assert.equal(result.script.trim(), GOOD.trim());
    assert.equal(fetchCalls, 0, 'undici/fetch is off the chat request path');
    assert.equal(genCalls(server).length, 1);
    assert.equal(server.seen[0].body.stream, false, 'stream:false 原样（假服务器不用改）');
  } finally {
    globalThis.fetch = realFetch;
    await server.close();
  }
});

test('generate: 超时走 M31 文案分支（kind=timeout、不重试、绝不是「连不上模型接口」）', async () => {
  const server = await fakeServer(() => ({ hang: true }));
  try {
    const llm = createLlm({ log: () => {} });
    const { outcome, delays } = await withCapturedTimer(5000, () => llm.generate({
      base: server.url, key: 'sk-test', model: 'fake-model-1', models: ['fake-model-1', 'fake-model-2'],
      lyrics: doc(['第一句']), timeoutMs: 5000,
    }).then(() => ({ ok: true }), (error) => ({ ok: false, error })));
    assert.ok(delays.indexOf(5000) >= 0, 'overall timer registered at the clamped llm_timeout: ' + delays.join(','));
    assert.equal(outcome.ok, false);
    const error = outcome.error;
    assert.ok(error.message.includes('想了 5 秒还没写完'), error.message);
    assert.ok(error.message.includes('llm_timeout') && error.message.includes('更快的模型'), error.message);
    assert.ok(!error.message.includes('连不上模型接口'), 'timeout must NOT be classified as unreachable: ' + error.message);
    assert.equal(error.kind, 'timeout');
    assert.equal(error.retryable, false);
    assert.equal(error.attempts.length, 1);
    assert.equal(genCalls(server).length, 1, 'exactly one upstream call, no model-switch retry');
  } finally {
    await server.close();
  }
});

test('generate: 上限钳 600 真被注册成整体超时 timer（999000 -> 600000ms）', async () => {
  const server = await fakeServer(() => ({ hang: true }));
  try {
    const llm = createLlm({ log: () => {} });
    const { outcome, delays } = await withCapturedTimer(600000, () => llm.generate({
      base: server.url, key: 'sk-test', model: 'fake-model-1',
      lyrics: doc(['第一句']), timeoutMs: 999000,
    }).then(() => ({ ok: true }), (error) => ({ ok: false, error })));
    assert.ok(delays.indexOf(600000) >= 0, '600000ms timer registered: ' + delays.join(','));
    assert.equal(outcome.ok, false);
    assert.ok(outcome.error.message.includes('想了 600 秒还没写完'), outcome.error.message);
    assert.equal(outcome.error.kind, 'timeout');
    // >300s 的真实等待证明（隐式 300s 上限已消失）在 tests/m31/h27.mjs T1：305s 延迟响应头 + 600s 成功。
  } finally {
    await server.close();
  }
});

test('mood: Pass 1 超时分类「超时（5s 没回话）」退启发式，只发一次', async () => {
  const server = await fakeServer(() => ({ hang: true }));
  try {
    const mood = createMood({ log: () => {} });
    const { outcome } = await withCapturedTimer(5000, () => mood.analyse({
      base: server.url, key: 'sk-test', model: 'fake-model-1',
      song: { name: '测试歌' }, lyrics: doc(['第一句']), timeoutMs: 5000,
    }));
    assert.equal(outcome.ok, true);
    assert.equal(outcome.source, 'heuristic');
    assert.equal(outcome.fallback, true);
    assert.ok(String(outcome.reason).includes('超时（5s 没回话）'), outcome.reason);
    assert.equal(server.seen.length, 1, 'Pass 1 失败只发一次，不重试');
  } finally {
    await server.close();
  }
});

test('mood: Pass 1 成功也走 node:http（fetch 间谍零调用），画像照收', async () => {
  const server = await fakeServer(() => ({
    json: { model: 'fake-model-1', choices: [{ message: { role: 'assistant', content: JSON.stringify(MOOD) }, finish_reason: 'stop' }] },
  }), { headerDelayMs: 150 });
  const realFetch = globalThis.fetch;
  let fetchCalls = 0;
  globalThis.fetch = () => { fetchCalls++; throw new Error('mood path must not use fetch (H27)'); };
  try {
    const mood = createMood({ log: () => {} });
    const result = await mood.analyse({
      base: server.url, key: 'sk-test', model: 'fake-model-1',
      song: { name: '测试歌' }, lyrics: doc(['第一句']), timeoutMs: 5000,
    });
    assert.equal(result.source, 'pass1');
    assert.equal(result.mood.label, '燃');
    assert.equal(fetchCalls, 0);
    assert.equal(server.seen.length, 1);
    assert.equal(server.seen[0].body.max_tokens, 8000); // 第四步 2000->8000（flash 上游 reasoning+正文合计口径）
  } finally {
    globalThis.fetch = realFetch;
    await server.close();
  }
});

test('cleanup: 全部请求收口后无残留 socket 句柄、无未处理 rejection', async () => {
  await new Promise((r) => realSetTimeout(r, 100));
  const handles = process.getActiveResourcesInfo().filter((kind) => kind === 'Socket' || kind === 'TLSSocket');
  assert.deepEqual(handles, [], 'no lingering sockets: ' + handles.join(','));
  assert.deepEqual(unhandled, [], 'no unhandled rejections');
});