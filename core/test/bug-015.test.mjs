/* BUG-015 回归测试：
 *   1. isCloudflareChallenge：支持 HTTP 200 <title>人机验证</title> 等站内人机验证页且不误判普通 HTML/JSON/200 CF
 *   2. createVideo + createApi：影视发现/搜索/详情/测速/过盾接口接入 webviewBridge（前后台 interactive 区分、取消返回 403 cfChallenge）
 *   3. createVideoDebugger：影视写源调试器命中 HTTP 200 人机验证与 WebView2 代抓恢复
 *   4. views-video.js & views-video-studio.js（vm 沙盒）：发现/搜索/详情/源列表/工作台过盾按钮通过 app.js click 白名单并触发 /v1/video/shield 重试
 *   5. C# 5 语法红线与跨模块共享 Bridge 静态契约校验
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';

import { openStore } from '../store.mjs';
import { createVideo } from '../video.mjs';
import { createVideoDebugger } from '../video-studio.mjs';
import { createApi } from '../api.mjs';
import { createWebViewBridge, isCloudflareChallenge } from '../webview-fetch.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function makeMockRes() {
  return {
    statusCode: 0,
    headers: {},
    body: Buffer.alloc(0),
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    writeHead(status, hdrs) {
      this.statusCode = status;
      if (hdrs) Object.assign(this.headers, hdrs);
    },
    end(chunk) {
      if (chunk) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
        this.body = Buffer.concat([this.body, buf]);
      }
    },
    json() { return this.body.length ? JSON.parse(this.body.toString('utf8')) : null; },
  };
}

function makeMockReq(method, url, headers = {}, bodyObj = null) {
  const req = new EventEmitter();
  req.method = method;
  req.url = url;
  req.headers = Object.assign({}, headers);
  req.destroy = () => {};
  process.nextTick(() => {
    if (bodyObj !== null) req.emit('data', Buffer.from(JSON.stringify(bodyObj), 'utf8'));
    req.emit('end');
  });
  return req;
}

function makeVideoSource(id = 'kk-src', host = 'www.kankanya.me') {
  return {
    schema: 'penguin.video.source/1',
    id,
    name: '看看呀测试源',
    group: '影视',
    enabled: true,
    baseUrl: `https://${host}`,
    allowedHosts: [host],
    explore: {
      url: '{{baseUrl}}/list/1',
      list: '@css:.vod-item',
      name: '@css:a@text',
      detailId: '@css:a@href',
    },
    search: {
      url: '{{baseUrl}}/search?wd={{key}}',
      list: '@css:.vod-item',
      name: '@css:a@text',
      detailId: '@css:a@href',
    },
    detail: {
      url: '{{baseUrl}}/detail/{{detailId}}',
      name: '@css:h1@text',
      lines: '@js: ["默认线"]',
      episodes: '@css:.ep a',
    },
    play: { mode: 'direct' },
  };
}

test('BUG-015-1: isCloudflareChallenge 准确识别 HTTP 200/403 站内人机验证标题且无误判', () => {
  assert.equal(isCloudflareChallenge({
    statusCode: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
    body: '<!doctype html><html><head><title>人机验证</title></head><body>请完成验证</body></html>',
  }), true);

  assert.equal(isCloudflareChallenge({
    statusCode: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
    body: '<html><head><title>人机验证 - 看看呀</title></head></html>',
  }), true);

  assert.equal(isCloudflareChallenge({
    statusCode: 200,
    headers: { 'content-type': 'text/html' },
    body: '<html><head><title>安全验证</title></head></html>',
  }), true);

  assert.equal(isCloudflareChallenge({
    statusCode: 200,
    headers: { 'content-type': 'text/html' },
    body: '<html><head><title>Verify you are human</title></head></html>',
  }), true);

  assert.equal(isCloudflareChallenge({
    statusCode: 403,
    headers: { 'content-type': 'text/html', server: 'nginx' },
    body: '<html><head><title>人机验证</title></head></html>',
  }), true);

  // 负样本：普通 HTML、JSON、HTTP 200 的 Just a moment... 均不触发
  assert.equal(isCloudflareChallenge({
    statusCode: 200,
    headers: { 'content-type': 'text/html' },
    body: '<html><head><title>看看呀首页</title></head></html>',
  }), false);

  assert.equal(isCloudflareChallenge({
    statusCode: 200,
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ title: '<title>人机验证</title>' }),
  }), false);

  assert.equal(isCloudflareChallenge({
    statusCode: 200,
    headers: { server: 'cloudflare', 'cf-mitigated': 'challenge' },
    body: '<title>Just a moment...</title>',
  }), false);
});

test('BUG-015-2: createVideo + /v1/video/shield 接入过盾协议与前后台策略', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-bug015-vid-'));
  const store = openStore(':memory:');
  const bridgePayloads = [];
  let cancelNextShield = false;

  const bridge = createWebViewBridge({
    url: 'http://127.0.0.1:45701/fetch',
    token: 'tok-v-shield',
    requestImpl: async (payload) => {
      bridgePayloads.push(payload);
      if (cancelNextShield) {
        return {
          ok: false,
          statusCode: 200,
          url: payload.url,
          headers: { 'content-type': 'text/html; charset=utf-8' },
          bodyBase64: Buffer.from('<title>人机验证</title>', 'utf8').toString('base64'),
          cfChallenge: true,
          shieldCancelled: true,
          error: '已取消人机验证',
        };
      }
      let html = '<html><body>ok</body></html>';
      if (payload.url.includes('/list/') || payload.url.includes('/search')) {
        html = '<div class="vod-item"><a href="101">星际测试</a></div>';
      } else if (payload.url.includes('/detail/')) {
        html = '<h1>星际测试</h1><div class="ep"><a href="https://www.kankanya.me/play/1.m3u8">第1集</a></div>';
      }
      return {
        ok: true,
        statusCode: 200,
        url: payload.url,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        bodyBase64: Buffer.from(html, 'utf8').toString('base64'),
        cfChallenge: false,
      };
    },
  });

  const transport = async (targetUrl) => ({
    statusCode: 200,
    headers: { 'content-type': 'text/html; charset=utf-8' },
    body: '<html><head><title>人机验证</title></head><body>verify</body></html>',
    url: targetUrl,
  });

  const src1 = makeVideoSource('kk-a', 'a.kk.example');
  const src2 = makeVideoSource('kk-b', 'b.kk.example');
  fs.writeFileSync(path.join(tmpDir, 'kk-a.json'), JSON.stringify(src1), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'kk-b.json'), JSON.stringify(src2), 'utf8');

  const video = createVideo({
    store,
    sourcesDir: tmpDir,
    enabled: true,
    transport,
    webviewBridge: bridge,
  });
  const api = createApi({
    store,
    token: 'api-tok',
    startedAt: Date.now(),
    version: 'test/1',
    video,
    videoEnabled: true,
  });

  try {
    // 1. 多源并发搜索传 interactive=false
    bridgePayloads.length = 0;
    const searchRes = await video.search({ query: '星际' });
    assert.equal(searchRes.ok, true);
    assert.equal(bridgePayloads.length, 2);
    assert.ok(bridgePayloads.every((p) => p.interactive === false));

    // 2. 发现与详情传 interactive=true
    bridgePayloads.length = 0;
    const expRes = await video.explore({ sourceId: 'kk-a', page: 1 });
    assert.equal(expRes.items.length, 1);
    assert.equal(bridgePayloads[0].interactive, true);

    const detRes = await video.detail({ sourceId: 'kk-a', detailId: '101' });
    assert.equal(detRes.name, '星际测试');

    // 3. /v1/video/shield 支持已保存 sourceId 与草稿 source，且传 forceInteractive=true
    bridgePayloads.length = 0;
    const shieldReq = makeMockReq('POST', '/v1/video/shield', { 'x-penguin-token': 'api-tok' }, {
      sourceId: 'kk-a',
    });
    const shieldRes = makeMockRes();
    await api(shieldReq, shieldRes);
    assert.equal(shieldRes.statusCode, 200);
    assert.equal(shieldRes.json().ok, true);
    assert.equal(bridgePayloads[0].forceInteractive, true);

    bridgePayloads.length = 0;
    const draftShield = await video.openShield({ source: makeVideoSource('draft-kk', 'draft.kk.example') });
    assert.equal(draftShield.ok, true);
    assert.equal(bridgePayloads[0].forceInteractive, true);

    // 4. 取消过盾时 /v1/video/explore 返回 403 JSON（含 cfChallenge & shieldCancelled）
    cancelNextShield = true;
    const failReq = makeMockReq('GET', '/v1/video/explore?sourceId=kk-a&page=1', { 'x-penguin-token': 'api-tok' });
    const failRes = makeMockRes();
    await api(failReq, failRes);
    assert.equal(failRes.statusCode, 403);
    assert.equal(failRes.json().cfChallenge, true);
    assert.equal(failRes.json().shieldCancelled, true);

    // 5. video_enabled=0 拒绝 openShield
    const vidOff = createVideo({ store, sourcesDir: tmpDir, enabled: false, webviewBridge: bridge });
    await assert.rejects(() => vidOff.openShield({ sourceId: 'kk-a' }), (e) => e.code === 'VIDEO_DISABLED');
  } finally {
    video.close();
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('BUG-015-3: createVideoDebugger 识别 HTTP 200 人机验证页与 WebView2 代抓恢复', async () => {
  const bridge = createWebViewBridge({
    url: 'http://127.0.0.1:45702/fetch',
    token: 'tok-v-dbg',
    requestImpl: async (payload) => {
      if (payload.url.includes('still-blocked.kk.example')) {
        return {
          ok: false,
          statusCode: 200,
          url: payload.url,
          headers: { 'content-type': 'text/html; charset=utf-8' },
          bodyBase64: Buffer.from('<title>人机验证</title>', 'utf8').toString('base64'),
          cfChallenge: true,
        };
      }
      return {
        ok: true,
        statusCode: 200,
        url: payload.url,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        bodyBase64: Buffer.from('<div class="vod-item"><a href="1">影片</a></div>', 'utf8').toString('base64'),
        cfChallenge: false,
      };
    },
  });

  const dbg = createVideoDebugger({
    transport: async (url) => ({
      statusCode: 200,
      headers: { 'content-type': 'text/html; charset=utf-8' },
      body: '<html><head><title>人机验证</title></head></html>',
      url,
    }),
    webviewBridge: bridge,
  });

  try {
    const okRun = await dbg.debugSource({
      source: makeVideoSource('vdbg-ok', 'ok.kk.example'),
      step: 'explore',
    });
    assert.equal(okRun.ok, true);
    assert.ok(okRun.logs.some((l) => l.message.includes('WebView2 代抓')));

    const cfRun = await dbg.debugSource({
      source: makeVideoSource('vdbg-cf', 'still-blocked.kk.example'),
      step: 'explore',
    });
    assert.equal(cfRun.ok, false);
    assert.equal(cfRun.cfChallenge, true);
    assert.equal(cfRun.challengeHost, 'still-blocked.kk.example');
    assert.ok(cfRun.challengeUrl.includes('still-blocked.kk.example'));
  } finally {
    dbg.close();
  }
});

test('BUG-015-4: views-video.js 与 views-video-studio.js 过盾交互与 app.js 委托白名单契约', async () => {
  const videoJs = read('ui/js/views-video.js');
  const studioJs = read('ui/js/views-video-studio.js');
  const appJs = read('ui/app.js');

  assert.ok(videoJs.split(/\r?\n/).length <= 850, 'views-video.js 不可超过 850 行');
  assert.ok(studioJs.split(/\r?\n/).length <= 850, 'views-video-studio.js 不可超过 850 行');
  assert.ok(appJs.includes('[data-video-action]') && appJs.includes('[data-studio-action]'));

  const apiCalls = [];
  const box = { innerHTML: '' };
  const sandbox = {
    Math, Number, String, Boolean, Array, Object, JSON, Date, RegExp, Error, Promise,
    parseInt, parseFloat, isNaN, isFinite, encodeURIComponent,
    window: null,
    addEventListener: () => {},
    document: {
      activeElement: null,
      getElementById: (id) => (id === 'content' ? box : null),
      querySelector: () => null,
      documentElement: { classList: { toggle: () => {} } },
    },
    chrome: { webview: { postMessage: () => {} } },
  };
  sandbox.window = sandbox;
  vm.runInNewContext(read('ui/js/core.js'), sandbox);
  sandbox.PW.$ = (id) => (id === 'content' ? box : null);
  sandbox.PW.esc = (s) => String(s || '');
  sandbox.PW.toast = () => {};
  sandbox.PW.switchHtml = () => '';
  sandbox.PW.videoPlayerStageHtml = () => '<div id="stage"></div>';
  sandbox.PW.handleVideoPlayerClick = () => false;
  sandbox.PW.videoPlayEpisode = () => {};
  sandbox.PW.videoApi = async (reqPath, opts) => {
    apiCalls.push({ path: reqPath, opts });
    if (reqPath === '/v1/video/shield') return { ok: true, host: 'www.kankanya.me' };
    if (reqPath.startsWith('/v1/video/explore')) return { ok: true, categories: [], items: [] };
    if (reqPath.startsWith('/v1/video/search')) return { ok: true, results: [], sourceStatus: [] };
    if (reqPath.startsWith('/v1/video/detail')) return { ok: true, sourceId: 'kk', detailId: '1', name: '影片', lines: [], episodes: [] };
    if (reqPath === '/v1/video/debug') return { ok: true, logs: [], summary: { total: 1, ok: 1, warn: 0, error: 0, blocked: 0 }, blockedHosts: [] };
    return { ok: true };
  };
  vm.runInNewContext(videoJs, sandbox);
  vm.runInNewContext(studioJs, sandbox);
  sandbox.PW.renderAll = sandbox.PW.renderVideo;

  const PW = sandbox.PW;
  PW.ui.view = 'video';
  const st = PW.ui.video;
  st.initialized = true;
  st.sources = [makeVideoSource('kk', 'www.kankanya.me')];

  // 1. 发现页过盾按钮
  st.subTab = 'discover';
  st.exploreSourceId = 'kk';
  st.exploreError = '开启了人机验证';
  st.exploreCfChallenge = true;
  PW.renderVideo();
  assert.ok(box.innerHTML.includes('data-video-action="shieldExplore"'));
  PW.handleVideoClick({ dataset: { videoAction: 'shieldExplore' } });
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(apiCalls.some((c) => c.path === '/v1/video/shield'));
  assert.ok(apiCalls.some((c) => c.path.startsWith('/v1/video/explore')));

  // 2. 搜索页 & 详情页 & 源卡片过盾按钮
  apiCalls.length = 0;
  st.subTab = 'search';
  st.searchQuery = '测试';
  st.searchStatus = [{ sourceId: 'kk', sourceName: '看看呀', ok: false, error: '需人机验证', cfChallenge: true }];
  PW.renderVideo();
  assert.ok(box.innerHTML.includes('data-video-action="shieldSearchSrc"'));
  PW.handleVideoClick({ dataset: { videoAction: 'shieldSearchSrc', videoSource: 'kk' } });
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(apiCalls.some((c) => c.path === '/v1/video/shield'));
  assert.ok(apiCalls.some((c) => c.path.startsWith('/v1/video/search')));

  apiCalls.length = 0;
  st.subTab = 'detail';
  st.detail = { sourceId: 'kk', detailId: '1', name: '详情加载失败', intro: '开启了人机验证', cfChallenge: true, lines: [], episodes: [] };
  PW.renderVideo();
  assert.ok(box.innerHTML.includes('data-video-action="shieldDetail"'));
  PW.handleVideoClick({ dataset: { videoAction: 'shieldDetail' } });
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(apiCalls.some((c) => c.path === '/v1/video/shield'));
  assert.ok(apiCalls.some((c) => c.path.startsWith('/v1/video/detail')));

  apiCalls.length = 0;
  st.subTab = 'sources';
  PW.renderVideo();
  assert.ok(box.innerHTML.includes('data-video-action="shieldSrc"'));
  PW.handleVideoClick({ dataset: { videoAction: 'shieldSrc', videoSource: 'kk' } });
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(apiCalls.some((c) => c.path === '/v1/video/shield'));

  // 3. 写源工作台：网页过盾与点击过盾并重新调试
  apiCalls.length = 0;
  PW.videoStudioOpenSource(makeVideoSource('kk', 'www.kankanya.me'));
  st.studio.debugResult = {
    ok: false,
    cfChallenge: true,
    challengeHost: 'www.kankanya.me',
    challengeUrl: 'https://www.kankanya.me/list/1',
    logs: [],
    blockedHosts: [],
    summary: { total: 1, ok: 0, warn: 1, error: 0, blocked: 0 },
  };
  PW.renderVideo();
  assert.ok(box.innerHTML.includes('data-studio-action="openShield"'));
  assert.ok(box.innerHTML.includes('data-studio-action="shieldAndDebug"'));
  PW.handleVideoStudioClick({ dataset: { studioAction: 'shieldAndDebug' } });
  await new Promise((r) => setTimeout(r, 20));
  assert.ok(apiCalls.some((c) => c.path === '/v1/video/shield' && c.opts.body.url === 'https://www.kankanya.me/list/1'));
  assert.ok(apiCalls.some((c) => c.path === '/v1/video/debug'));
});

test('BUG-015-5: C# 5 语法红线与共享 WebView2 桥接静态契约', () => {
  const csFiles = [
    'src/ReaderWebViewBridge.cs',
    'src/Engine.cs',
    'src/Core.cs',
    'src/MainWindow.Video.cs',
  ];
  for (const rel of csFiles) {
    const src = read(rel);
    const stripped = src
      .replace(/\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/"(?:\\.|[^"\\])*"/g, '""');
    assert.ok(!/\$""/.test(stripped), rel + ' 严禁 C# 6 字符串插值');
    assert.ok(!/\?\./.test(stripped), rel + ' 严禁 C# 6 ?. 运算符');
    assert.ok(!/\?\?=/.test(stripped), rel + ' 严禁 C# 8 ??= 运算符');
    assert.ok(!/\bout\s+var\b/.test(stripped), rel + ' 严禁 C# 7 out var');
    assert.ok(!/\bnameof\s*\(/.test(stripped), rel + ' 严禁 C# 6 nameof');
    assert.ok(!/UseShellExecute\s*=\s*true/i.test(src), rel + ' 严禁 UseShellExecute=true');
    assert.ok(!/\bMessageBox\.Show\b/.test(src), rel + ' 严禁裸 MessageBox.Show');
  }

  const bridgeCs = read('src/ReaderWebViewBridge.cs');
  for (const sym of ['TitleTagRegex', 'HumanVerifyTitleRegex', 'IsHtmlContentType', 'HasHumanVerifyTitle', 'isPrimaryTarget']) {
    assert.ok(bridgeCs.includes(sym), 'ReaderWebViewBridge.cs missing ' + sym);
  }
  assert.ok(bridgeCs.includes('FetchViaInPageScriptAsync') && bridgeCs.includes('!string.IsNullOrEmpty(op.BlockedHost)'));
  assert.ok(!/\.click\s*\(/i.test(bridgeCs), '严禁自动点击验证码元素');

  const engineCs = read('src/Engine.cs');
  assert.ok(engineCs.includes('Core.ReaderEnabled || Core.VideoEnabled'));

  const coreCs = read('src/Core.cs');
  assert.ok(coreCs.includes('(ReaderEnabled || VideoEnabled)'));

  const mainVideoCs = read('src/MainWindow.Video.cs');
  assert.ok(mainVideoCs.includes('_engine.SyncReaderBridgeForCore();'));
});
