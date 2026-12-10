/* BUG-014 回归测试：
 *   1. video-proxy.mjs：禁止把 ?url=...m3u8 查询参数误判为 HLS，支持 contentType 识别非 .m3u8 路径 HLS（如 aibox-hls.php），解析页 HTML 不走 m3u8 改写
 *   2. api.mjs：/v1/video/session 透传 contentType 与 isHls
 *   3. video-studio.mjs：?url=...m3u8 返回 HTML 不误送 rewriteM3u8，真实 .m3u8 路径返回 HTML 时报 warn
 *   4. views-video-player.js（vm 沙盒）：handleVideoSniffResult 透传 contentType、manifestParsingError 友好错误提示、<= 850 行
 *   5. VideoSniffer.cs / MainWindow.Video.cs：C# 5 语法红线与静态契约校验
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { EventEmitter } from 'node:events';

import { openStore } from '../store.mjs';
import { createApi } from '../api.mjs';
import { createVideo } from '../video.mjs';
import { createVideoProxy } from '../video-proxy.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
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
        const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
        this.body = Buffer.concat([this.body, b]);
      }
    },
    text() { return this.body.toString('utf8'); },
    json() { return JSON.parse(this.text()); },
  };
}

function makeMockReq(method = 'GET', headers = {}) {
  const req = new EventEmitter();
  req.method = method;
  req.headers = headers;
  return req;
}

function invokeApi(api, method, urlPath, token, bodyObj = null) {
  return new Promise((resolve) => {
    const bodyStr = bodyObj !== null ? JSON.stringify(bodyObj) : '';
    const listeners = {};
    const req = {
      method,
      url: urlPath,
      headers: { 'x-penguin-token': token, 'content-type': 'application/json' },
      on: (ev, fn) => {
        listeners[ev] = fn;
        if (ev === 'end') {
          if (bodyStr && listeners.data) listeners.data(Buffer.from(bodyStr, 'utf8'));
          fn();
        }
      },
      destroy: () => {},
    };
    const res = {
      statusCode: 200,
      headers: {},
      setHeader: (k, v) => { res.headers[k] = v; },
      writeHead: (code, hdrs) => {
        res.statusCode = code;
        if (hdrs) Object.assign(res.headers, hdrs);
      },
      end: (chunk) => {
        let json = null;
        try { json = chunk ? JSON.parse(String(chunk)) : null; } catch { json = null; }
        resolve({ status: res.statusCode, json, raw: String(chunk || '') });
      },
    };
    api(req, res);
  });
}

test('BUG-014-1: video-proxy 仅按路径识别 .m3u8、支持 contentType 判定 HLS 且不改写 HTML 解析页', async () => {
  const parserHtml = '<!doctype html><html><head><title>Player</title></head><body>ok</body></html>';
  const proxy = createVideoProxy({
    transport: async (target) => {
      if (target.startsWith('https://jx.lxyy.club/index.php')) {
        return {
          statusCode: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
          body: parserHtml,
        };
      }
      if (target.startsWith('https://see.lxyy.club/aibox-hls.php')) {
        return {
          statusCode: 200,
          headers: { 'content-type': 'application/vnd.apple.mpegurl' },
          body: '#EXTM3U\n#EXTINF:6.0,\nhttps://cdn.example.com/seg1.ts\n#EXT-X-ENDLIST',
        };
      }
      return { statusCode: 404, headers: {}, body: 'not found' };
    },
  });

  // 1. 解析页 URL 尾随 ?url=...smart.m3u8 -> isHls=false，且不会走 m3u8 改写
  const parserSess = proxy.createSession({
    sourceId: 'time1080-tv',
    url: 'https://jx.lxyy.club/index.php?url=https://jimaoys94.com/public/playback/abc/smart.m3u8',
    allowedHosts: ['jx.lxyy.club', 'jimaoys94.com'],
  });
  assert.equal(parserSess.isHls, false);

  const parserRes = makeMockRes();
  await proxy.handle(makeMockReq('GET'), parserRes, new URL('http://127.0.0.1' + parserSess.proxyPath), 'tok');
  assert.equal(parserRes.statusCode, 200);
  assert.equal(parserRes.text(), parserHtml);
  assert.match(parserRes.headers['content-type'], /text\/html/i);

  // 2. 路径结尾为 .m3u8 且带查询参数 -> isHls=true
  const realM3u8Sess = proxy.createSession({
    sourceId: 'time1080-tv',
    url: 'https://cdn.example.com/live/smart.m3u8?token=abc',
    allowedHosts: ['cdn.example.com'],
  });
  assert.equal(realM3u8Sess.isHls, true);

  // 3. 非 .m3u8 路径（如 aibox-hls.php）但嗅探返回 mpegurl Content-Type -> isHls=true 且正常改写分片
  const phpHlsSess = proxy.createSession({
    sourceId: 'time1080-tv',
    url: 'https://see.lxyy.club/aibox-hls.php?id=1',
    contentType: 'application/vnd.apple.mpegurl; charset=utf-8',
    allowedHosts: ['see.lxyy.club', 'cdn.example.com'],
  });
  assert.equal(phpHlsSess.isHls, true);

  const phpHlsRes = makeMockRes();
  await proxy.handle(makeMockReq('GET'), phpHlsRes, new URL('http://127.0.0.1' + phpHlsSess.proxyPath), 'tok');
  assert.equal(phpHlsRes.statusCode, 200);
  assert.match(phpHlsRes.headers['content-type'], /mpegurl/i);
  assert.ok(phpHlsRes.text().includes('/v1/video/hls?token=tok&sid=' + phpHlsSess.sessionId + '&u=' + encodeURIComponent('https://cdn.example.com/seg1.ts')));
});

test('BUG-014-2: /v1/video/session 透传 contentType 并准确返回 isHls', async () => {
  const tmp = makeTempDir('pw-bug014-api-');
  const store = openStore(path.join(tmp, 'core.db'));
  const video = createVideo({ store, sourcesDir: path.join(tmp, 'sources'), enabled: true });
  const api = createApi({
    store,
    token: 'tok',
    startedAt: Date.now(),
    version: '1',
    video,
    videoEnabled: true,
  });

  try {
    const rPhp = await invokeApi(api, 'POST', '/v1/video/session', 'tok', {
      url: 'https://see.lxyy.club/aibox-hls.php?id=99',
      contentType: 'application/vnd.apple.mpegurl',
      allowedHosts: ['see.lxyy.club'],
    });
    assert.equal(rPhp.status, 200);
    assert.equal(rPhp.json.ok, true);
    assert.equal(rPhp.json.isHls, true);

    const rParser = await invokeApi(api, 'POST', '/v1/video/session', 'tok', {
      url: 'https://jx.lxyy.club/index.php?url=https://jimaoys94.com/a/smart.m3u8',
      contentType: 'text/html; charset=utf-8',
      allowedHosts: ['jx.lxyy.club'],
    });
    assert.equal(rParser.status, 200);
    assert.equal(rParser.json.ok, true);
    assert.equal(rParser.json.isHls, false);
  } finally {
    video.close();
    store.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('BUG-014-3: video-studio 不会把 ?url=...smart.m3u8 HTML 解析页送入 rewriteM3u8', async () => {
  const tmp = makeTempDir('pw-bug014-studio-');
  const store = openStore(path.join(tmp, 'core.db'));

  const video = createVideo({
    store,
    sourcesDir: path.join(tmp, 'sources'),
    enabled: true,
    transport: async (rawUrl) => {
      if (rawUrl === 'https://api.example.com/detail?id=1') {
        return {
          statusCode: 200,
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            name: '测试片',
            lines: ['解析线'],
            episodes: [[{
              name: '第1集',
              url: 'https://jx.lxyy.club/index.php?url=https://jimaoys94.com/public/playback/1/smart.m3u8',
            }]],
          }),
        };
      }
      if (rawUrl.startsWith('https://jx.lxyy.club/index.php')) {
        return {
          statusCode: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
          body: '<html><body>parser page</body></html>',
        };
      }
      if (rawUrl === 'https://api.example.com/bad-list.m3u8') {
        return {
          statusCode: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
          body: '<html><body>forbidden html</body></html>',
        };
      }
      return { statusCode: 404, headers: {}, body: '' };
    },
  });

  try {
    const draft = {
      schema: 'penguin.video.source/1',
      id: 'studio-bug014',
      name: '调试解析页测试源',
      baseUrl: 'https://api.example.com',
      allowedHosts: ['api.example.com', 'jx.lxyy.club'],
      detail: {
        url: '{{baseUrl}}/detail?id={{detailId}}',
        name: '$.name',
        lines: '$.lines[*]',
        episodes: '$.episodes',
      },
      play: { mode: 'direct' },
    };

    const dbgParser = await video.debugSource({
      source: draft,
      step: 'play',
      detailId: '1',
      checkStream: true,
    });
    assert.equal(dbgParser.ok, true);
    assert.ok(!dbgParser.logs.some((l) => l.stage === 'm3u8-check'));

    const dbgRealM3u8Html = await video.debugSource({
      source: draft,
      step: 'play',
      episodeUrl: 'https://api.example.com/bad-list.m3u8',
      checkStream: true,
    });
    const m3u8Warn = dbgRealM3u8Html.logs.find((l) => l.stage === 'm3u8-check');
    assert.ok(m3u8Warn && m3u8Warn.level === 'warn');
  } finally {
    video.close();
    store.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('BUG-014-4: views-video-player.js 透传 contentType、展示 manifestParsingError 提示且 <= 850 行', async () => {
  const playerSrc = read('ui/js/views-video-player.js');
  const lines = playerSrc.split(/\r?\n/).length;
  assert.ok(lines <= 850, 'ui/js/views-video-player.js 超出 850 行上限: ' + lines);

  const fetchCalls = [];
  const hlsHandlers = {};
  let renderCount = 0;

  class FakeHls {
    constructor() {}
    static isSupported() { return true; }
    on(ev, fn) { hlsHandlers[ev] = fn; }
    loadSource() {}
    attachMedia() {}
    destroy() {}
  }
  FakeHls.Events = { MANIFEST_PARSED: 'hlsManifestParsed', ERROR: 'hlsError' };
  FakeHls.ErrorTypes = { MEDIA_ERROR: 'mediaError', NETWORK_ERROR: 'networkError' };

  const fakeVideoEl = {
    paused: true,
    currentTime: 0,
    duration: 0,
    volume: 0.8,
    muted: false,
    playbackRate: 1,
    pause: () => {},
    play: () => Promise.resolve(),
    removeAttribute: () => {},
    load: () => {},
  };

  const sandbox = {
    Math, Number, String, Boolean, Array, Object, JSON, Date, RegExp, Error, Promise, parseInt, parseFloat, isNaN, isFinite, encodeURIComponent,
    window: null,
    Hls: FakeHls,
    addEventListener: () => {},
    fetch: async (url, opts) => {
      fetchCalls.push({ url, opts, body: opts && opts.body ? JSON.parse(opts.body) : null });
      return {
        status: 200,
        text: async () => JSON.stringify({
          ok: true,
          sessionId: 'sess-aibox',
          proxyPath: '/v1/video/hls?sid=sess-aibox',
          isHls: true,
        }),
      };
    },
    document: {
      activeElement: null,
      fullscreenElement: null,
      getElementById: (id) => (id === 'vidVideo' ? fakeVideoEl : null),
      querySelector: () => null,
      documentElement: { classList: { toggle: () => {} } },
    },
    chrome: { webview: { postMessage: () => {} } },
  };
  sandbox.window = sandbox;

  vm.runInNewContext(read('ui/js/core.js'), sandbox);
  sandbox.PW.$ = (id) => (id === 'vidVideo' ? fakeVideoEl : null);
  sandbox.PW.esc = (s) => String(s || '');
  sandbox.PW.toast = () => {};
  sandbox.PW.log = () => {};
  sandbox.PW.renderVideo = () => { renderCount++; };
  vm.runInNewContext(playerSrc, sandbox);

  const PW = sandbox.PW;
  PW.S.core = { ready: true, baseUrl: 'http://127.0.0.1:4680', token: 'tok' };
  PW.ui.video.detail = { sourceId: 'time1080-tv', detailId: 'd1', name: '测试剧' };
  PW.ui.video.sniffReqId = 'req_1';
  PW.ui.video.sniffing = true;

  PW.handleVideoSniffResult({
    reqId: 'req_1',
    ok: true,
    url: 'https://see.lxyy.club/aibox-hls.php?id=1',
    contentType: 'application/vnd.apple.mpegurl',
    headers: { Referer: 'https://jx.lxyy.club/' },
  });

  await new Promise((r) => setTimeout(r, 20));
  const sessCall = fetchCalls.find((c) => c.url.includes('/v1/video/session'));
  assert.ok(sessCall, 'should post /v1/video/session');
  assert.equal(sessCall.body.contentType, 'application/vnd.apple.mpegurl');
  assert.equal(PW.ui.video.isHls, true);

  // 触发 manifestParsingError 应生成可读中文提示
  PW.videoMountPlayer();
  assert.equal(typeof hlsHandlers.hlsError, 'function');
  hlsHandlers.hlsError('hlsError', { fatal: true, type: 'networkError', details: 'manifestParsingError' });
  assert.match(PW.ui.video.playerError, /清单解析失败/);
  assert.ok(renderCount >= 1);
});

test('BUG-014-5: VideoSniffer.cs 与 MainWindow.Video.cs 遵守 C# 5 红线与响应阶段嗅探契约', () => {
  for (const rel of ['src/VideoSniffer.cs', 'src/MainWindow.Video.cs']) {
    const src = read(rel);
    const stripped = src
      .replace(/\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/"(?:\\.|[^"\\])*"/g, '""');
    assert.ok(!/\$""/.test(stripped), rel + ' 严禁 C# 6 字符串插值');
    assert.ok(!/\?\./.test(stripped), rel + ' 严禁 C# 6 ?. 运算符');
    assert.ok(!/\?\?=/.test(stripped), rel + ' 严禁 C# 8 ??= 运算符');
    assert.ok(!/\bout\s+var\b/.test(stripped), rel + ' 严禁 C# 7 out var');
    assert.ok(!/UseShellExecute\s*=\s*true/i.test(src), rel + ' 严禁 UseShellExecute=true');
    assert.ok(!/\bMessageBox\.Show\b/.test(src), rel + ' 严禁裸 MessageBox.Show');
  }

  const snifferCs = read('src/VideoSniffer.cs');
  for (const sym of [
    'public string ContentType = "";',
    'StripQueryAndFragment',
    'IsMediaContentType',
    'IsDisallowedContentType',
    'IsNonMediaResourceContext',
    'IsSamePageWithoutFragment',
    'e.Response.StatusCode',
  ]) {
    assert.ok(snifferCs.includes(sym), 'VideoSniffer.cs missing ' + sym);
  }
  assert.ok(!snifferCs.includes('Log.Write("video: sniff hit " + url'), 'allowed host must wait for WebResourceResponseReceived');

  const mainVideoCs = read('src/MainWindow.Video.cs');
  assert.ok(mainVideoCs.includes('msg["contentType"] = res.ContentType ?? "";'));
});
