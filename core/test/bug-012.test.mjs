/* BUG-012 静态审计与 app.js 全局 click 委托沙盒回归测试：
 * - 验证 ui/app.js 全局 click closest(...) 白名单完整覆盖阅读器/影视源写源工作台与调试器全部交互属性
 * - 验证通过 app.js 真实 document click 监听器派发点击后，能直达 runDebug() 并调用 /v1/video/debug 与 /v1/reader/debug
 * - 验证 JSON 解析失败提示与 API 异常 reject .catch 兜底不卡死在 debugBusy=true
 * Run with: node --test --test-timeout=15000 core/test/bug-012.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function extractAppClickAttrs(appJs) {
  const m = appJs.match(/document\.addEventListener\("click",\s*function\s*\(event\)\s*\{\s*var target = event\.target\.closest\("([^"]+)"\)/);
  assert.ok(m, 'ui/app.js must declare event.target.closest("...") in document click handler');
  return new Set(Array.from(m[1].matchAll(/\[(data-[a-z0-9-]+)\]/g), (x) => x[1]));
}

function toCamel(dataAttr) {
  return dataAttr.replace(/^data-/, '').replace(/-([a-z0-9])/g, (_, ch) => ch.toUpperCase());
}

function makeTarget(attrs) {
  const dataset = {};
  for (const [k, v] of Object.entries(attrs)) {
    if (k.startsWith('data-')) dataset[toCamel(k)] = String(v);
  }
  return {
    dataset,
    closest(selector) {
      for (const part of selector.split(',')) {
        const m = part.trim().match(/^\[(data-[a-z0-9-]+)\]$/);
        if (!m) continue;
        const key = toCamel(m[1]);
        if (Object.prototype.hasOwnProperty.call(dataset, key)) return this;
      }
      return null;
    },
  };
}

function makeElStub() {
  return {
    classList: { add() {}, remove() {}, toggle() {} },
    addEventListener() {},
    querySelectorAll() { return []; },
    querySelector() { return null; },
    scrollTop: 0,
    hidden: true,
    value: '',
  };
}

test('BUG-012 静态审计：app.js click 委托白名单完整覆盖调试器与同类按钮并满足行数红线', () => {
  const appJs = read('ui/app.js');
  const readerStudioJs = read('ui/js/views-reader-studio.js');
  const videoStudioJs = read('ui/js/views-video-studio.js');

  for (const [rel, text] of [
    ['ui/app.js', appJs],
    ['ui/js/views-reader-studio.js', readerStudioJs],
    ['ui/js/views-video-studio.js', videoStudioJs],
  ]) {
    const lines = text.split(/\r?\n/).length;
    assert.ok(lines <= 850, `${rel} must be <= 850 lines (got ${lines})`);
  }

  const clickAttrs = extractAppClickAttrs(appJs);
  const required = [
    'data-rdstudio-action',
    'data-rdstudio-allow-host',
    'data-rdstudio-aimode',
    'data-studio-action',
    'data-studio-allow-host',
    'data-studio-aimode',
    'data-video-edit',
    'data-video-overlay',
    'data-video-set',
    'data-rd-para',
  ];
  for (const attr of required) {
    assert.ok(clickAttrs.has(attr), `ui/app.js click closest(...) missing [${attr}]`);
  }

  for (const [rel, text] of [
    ['ui/js/views-reader-studio.js', readerStudioJs],
    ['ui/js/views-video-studio.js', videoStudioJs],
  ]) {
    const used = new Set(Array.from(text.matchAll(/(data-[a-z0-9-]+)=/g), (x) => x[1]));
    for (const attr of used) {
      assert.ok(clickAttrs.has(attr), `${rel} uses ${attr} which is missing from ui/app.js click closest(...)`);
    }
  }
});

test('BUG-012 端到端沙盒：经由 ui/app.js 真实 click 监听器驱动影视与阅读器调试器全链路及异常兜底', async () => {
  const docListeners = {};
  const toasts = [];
  const videoApiCalls = [];
  const readerApiCalls = [];

  const sandbox = {
    Math, Number, String, Boolean, Array, Object, JSON, Date, RegExp, Error, Promise,
    parseInt, parseFloat, isNaN, isFinite, encodeURIComponent, URLSearchParams, CSS: { escape: (s) => s },
    setTimeout, clearTimeout,
    location: { search: '' },
    window: null,
    addEventListener() {},
    document: {
      activeElement: null,
      hidden: false,
      title: '',
      documentElement: { classList: { toggle() {} } },
      getElementById() { return makeElStub(); },
      querySelector() { return makeElStub(); },
      querySelectorAll() { return []; },
      addEventListener(type, fn) {
        if (!docListeners[type]) docListeners[type] = [];
        docListeners[type].push(fn);
      },
    },
    chrome: {
      webview: {
        addEventListener() {},
        postMessage() {},
      },
    },
  };
  sandbox.window = sandbox;

  vm.runInNewContext(read('ui/js/core.js'), sandbox);

  const PW = sandbox.PW;
  PW.toast = (msg, level) => toasts.push({ msg, level: level || 'info' });
  PW.renderVideo = () => {};
  PW.renderReader = () => {};

  vm.runInNewContext(read('ui/js/views-video-studio.js'), sandbox);
  vm.runInNewContext(read('ui/js/views-video.js'), sandbox);
  vm.runInNewContext(read('ui/js/views-reader-studio.js'), sandbox);
  vm.runInNewContext(read('ui/js/views-reader.js'), sandbox);

  PW.renderMiniPlayer = () => {};
  PW.handleVideoPlayerClick = () => false;
  PW.handleVideoPlayerChange = () => false;
  PW.handleVideoPlayerInput = () => false;
  PW.handleShelfClick = () => false;
  PW.handleDeskTabKeydown = () => false;

  let videoRejectNext = false;
  PW.videoApi = (apiPath, opts) => {
    videoApiCalls.push({ apiPath, opts });
    if (videoRejectNext) {
      videoRejectNext = false;
      return Promise.reject(new Error('模拟影视调试网络异常'));
    }
    return Promise.resolve({
      ok: true,
      blockedHosts: ['cdn-blocked.example.com'],
      logs: [{ step: 'validate', stage: 'schema', level: 'ok', message: 'ok' }],
      summary: { total: 1, ok: 1, warn: 0, error: 0, blocked: 0 },
      artifacts: { detailId: 'vod-99', episodeUrl: 'https://api.example.com/play/99.m3u8' },
    });
  };

  let readerRejectNext = false;
  PW.readerApi = (apiPath, opts) => {
    readerApiCalls.push({ apiPath, opts });
    if (readerRejectNext) {
      readerRejectNext = false;
      return Promise.reject(new Error('模拟阅读调试网络异常'));
    }
    return Promise.resolve({
      ok: true,
      blockedHosts: ['img-blocked.example.com'],
      needsRewrite: [],
      logs: [{ step: 'validate', stage: 'schema', level: 'ok', message: 'ok' }],
      summary: { total: 1, ok: 1, warn: 0, error: 0, blocked: 0, rewrite: 0 },
      artifacts: { detailUrl: 'https://www.example.com/book/1', chapterUrl: 'https://www.example.com/ch/1' },
    });
  };

  vm.runInNewContext(read('ui/app.js'), sandbox);
  const clickHandlers = docListeners.click || [];
  assert.ok(clickHandlers.length >= 1, 'ui/app.js registered document click handler');
  const dispatchClick = (attrs) => {
    const target = makeTarget(attrs);
    for (const fn of clickHandlers) fn({ target });
  };

  // 1. 影视源列表点击「编辑/调试」[data-video-edit] -> 切到工作台并载入该源
  PW.ui.view = 'video';
  PW.ui.video.sources = [{
    schema: 'penguin.video.source/1',
    id: 'vid-src-1',
    name: '测试影视源',
    baseUrl: 'https://api.example.com',
    allowedHosts: ['api.example.com'],
    play: { mode: 'direct' },
  }];
  dispatchClick({ 'data-video-edit': 'vid-src-1' });
  assert.equal(PW.ui.video.subTab, 'studio');
  assert.equal(PW.ui.video.studio.sourceId, 'vid-src-1');

  // 2. 影视调试器点击「开始调试」[data-studio-action="runDebug"] -> 真实触发 /v1/video/debug
  dispatchClick({ 'data-studio-action': 'runDebug' });
  await Promise.resolve();
  assert.equal(videoApiCalls.length, 1);
  assert.equal(videoApiCalls[0].apiPath, '/v1/video/debug');
  assert.equal(videoApiCalls[0].opts.method, 'POST');
  assert.equal(videoApiCalls[0].opts.body.source.id, 'vid-src-1');
  assert.equal(PW.ui.video.studio.debugBusy, false);
  assert.equal(PW.ui.video.studio.detailId, 'vod-99');
  assert.equal(PW.ui.video.studio.episodeUrl, 'https://api.example.com/play/99.m3u8');

  // 3. 影视调试器点击「+ 加入草稿白名单」[data-studio-allow-host]
  dispatchClick({ 'data-studio-allow-host': 'cdn-blocked.example.com' });
  assert.ok(JSON.parse(PW.ui.video.studio.draftText).allowedHosts.includes('cdn-blocked.example.com'));

  // 4. 影视调试器 API reject 兜底：debugBusy 必须复位为 false 且写入错误日志
  videoRejectNext = true;
  dispatchClick({ 'data-studio-action': 'runDebug' });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(PW.ui.video.studio.debugBusy, false);
  assert.equal(PW.ui.video.studio.debugResult.ok, false);
  assert.match(PW.ui.video.studio.debugResult.errors[0], /模拟影视调试网络异常/);

  // 5. 阅读器调试器：点击「开始调试」[data-rdstudio-action="runDebug"] -> 真实触发 /v1/reader/debug
  PW.ui.view = 'reader';
  PW.ui.reader.subTab = 'studio';
  dispatchClick({ 'data-rdstudio-action': 'runDebug' });
  await Promise.resolve();
  assert.equal(readerApiCalls.length, 1);
  assert.equal(readerApiCalls[0].apiPath, '/v1/reader/debug');
  assert.equal(readerApiCalls[0].opts.method, 'POST');
  assert.equal(PW.ui.reader.studio.debugBusy, false);
  assert.equal(PW.ui.reader.studio.detailUrl, 'https://www.example.com/book/1');
  assert.equal(PW.ui.reader.studio.chapterUrl, 'https://www.example.com/ch/1');

  // 6. 阅读器调试器：点击白名单芯片与 AI 模式切换按钮
  dispatchClick({ 'data-rdstudio-allow-host': 'img-blocked.example.com' });
  assert.ok(JSON.parse(PW.ui.reader.studio.draftText).allowedHosts.includes('img-blocked.example.com'));
  dispatchClick({ 'data-rdstudio-aimode': 'fix' });
  assert.equal(PW.ui.reader.studio.aiMode, 'fix');

  // 7. 阅读器调试器 API reject 兜底：debugBusy 复位为 false
  readerRejectNext = true;
  dispatchClick({ 'data-rdstudio-action': 'runDebug' });
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(PW.ui.reader.studio.debugBusy, false);
  assert.equal(PW.ui.reader.studio.debugResult.ok, false);
  assert.match(PW.ui.reader.studio.debugResult.errors[0], /模拟阅读调试网络异常/);

  // 8. 草稿 JSON 无效时点击调试给出 warn toast 提示且不发请求
  const beforeWarnCount = toasts.length;
  PW.ui.reader.studio.draftText = '{invalid json';
  dispatchClick({ 'data-rdstudio-action': 'runDebug' });
  assert.equal(readerApiCalls.length, 2);
  assert.ok(toasts.length > beforeWarnCount && toasts[toasts.length - 1].level === 'warn');
});
