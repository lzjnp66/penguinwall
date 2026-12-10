import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { openStore } from '../store.mjs';
import { createReader } from '../reader.mjs';
import { createReaderDebugger } from '../reader-studio.mjs';
import { createReaderProxy } from '../reader-proxy.mjs';
import { createApi } from '../api.mjs';
import {
  createCloudflareChallengeError,
  createWebViewBridge,
  isCloudflareChallenge,
} from '../webview-fetch.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function makeMockRes() {
  return {
    statusCode: 0,
    headers: {},
    body: Buffer.alloc(0),
    writableEnded: false,
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    writeHead(status, hdrs) {
      this.statusCode = status;
      if (hdrs) {
        for (const [k, v] of Object.entries(hdrs)) this.headers[k.toLowerCase()] = v;
      }
    },
    end(chunk) {
      this.writableEnded = true;
      if (chunk) {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8');
        this.body = Buffer.concat([this.body, buf]);
      }
    },
    text() { return this.body.toString('utf8'); },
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

function makeSampleSource(id = 'cf-src', host = 'm.cfbook.example') {
  return {
    schema: 'penguin.book.source/1',
    id,
    name: 'CF 测试书源',
    group: '小说',
    type: 'text',
    enabled: true,
    baseUrl: `https://${host}`,
    allowedHosts: [host],
    explore: {
      url: '{{baseUrl}}/sort/{{categoryId}}/{{page}}.html',
      categories: [{ name: '玄幻', id: '1' }],
      list: '@css:.book',
      name: '@css:a@text',
      author: '@css:.author@text',
      detailUrl: '@css:a@href',
    },
    search: {
      url: '{{baseUrl}}/search?q={{key}}',
      list: '@css:.book',
      name: '@css:a@text',
      author: '@css:.author@text',
      detailUrl: '@css:a@href',
    },
    detail: {
      name: '@css:h1@text',
      author: '@css:.author@text',
      tocUrl: '',
    },
    toc: {
      list: '@css:.toc a',
      name: '@text',
      url: '@href',
    },
    content: {
      text: '@css:#content@text',
    },
  };
}

test('isCloudflareChallenge 准确识别正负样本', () => {
  assert.equal(isCloudflareChallenge({
    statusCode: 403,
    headers: { 'cf-mitigated': 'challenge', server: 'cloudflare' },
    body: '',
  }), true);

  assert.equal(isCloudflareChallenge({
    statusCode: 503,
    headers: { Server: 'cloudflare' },
    body: '<!DOCTYPE html><html><head><title>Just a moment...</title><script src="https://challenges.cloudflare.com/turnstile/v0/api.js"></script></head></html>',
  }), true);

  assert.equal(isCloudflareChallenge({
    statusCode: 429,
    headers: { server: 'cloudflare' },
    body: '<div id="challenge-running">Checking...</div>',
  }), true);

  // 普通 403 / 404 / 200 不得误判
  assert.equal(isCloudflareChallenge({
    statusCode: 403,
    headers: { server: 'nginx' },
    body: '<html><body>Access Denied</body></html>',
  }), false);

  assert.equal(isCloudflareChallenge({
    statusCode: 200,
    headers: { server: 'cloudflare', 'cf-mitigated': 'challenge' },
    body: '<title>Just a moment...</title>',
  }), false);

  assert.equal(isCloudflareChallenge({
    statusCode: 404,
    headers: { server: 'cloudflare' },
    body: 'Not Found',
  }), false);
});

test('createWebViewBridge + fetchWithShield 智能路由、记忆已过盾主机与 GBK 字节解码', async () => {
  let bridgeCalls = 0;
  let directCalls = 0;
  const gbkTitleHtml = Buffer.concat([
    Buffer.from('<html><head><meta charset="gbk"></head><body><div id="content">', 'ascii'),
    Buffer.from([0xbf, 0xe0, 0xb6, 0xc1, 0xca, 0xe9]), // "苦读书" GBK
    Buffer.from('</div></body></html>', 'ascii'),
  ]);

  const bridge = createWebViewBridge({
    url: 'http://127.0.0.1:45678/fetch',
    token: 'secret-token',
    requestImpl: async (payload) => {
      bridgeCalls++;
      return {
        ok: true,
        statusCode: 200,
        url: payload.url,
        headers: {
          'content-type': 'text/html; charset=gbk',
          'content-encoding': 'br',
          'content-length': '99999',
          'set-cookie': 'cf_clearance=should_strip',
        },
        bodyBase64: gbkTitleHtml.toString('base64'),
        cfChallenge: false,
      };
    },
  });

  // 1. 正常直连不触发桥
  const okDirect = await bridge.fetchWithShield({
    url: 'https://normal.example/index.html',
    allowedHosts: ['normal.example'],
    sourceId: 'norm',
    fetchAllowedFn: async () => {
      directCalls++;
      return { url: 'https://normal.example/index.html', statusCode: 200, headers: {}, body: 'ok' };
    },
  });
  assert.equal(okDirect.statusCode, 200);
  assert.equal(okDirect.viaWebView, false);
  assert.equal(directCalls, 1);
  assert.equal(bridgeCalls, 0);

  // 2. 直连命中 CF 403 -> 自动切换桥 -> 解码 GBK + 剥离危险头 + 记入 shieldedHosts
  const rescued = await bridge.fetchWithShield({
    url: 'https://cf.example/book/1.html',
    allowedHosts: ['cf.example'],
    sourceId: 'cf',
    fetchAllowedFn: async () => {
      directCalls++;
      return {
        url: 'https://cf.example/book/1.html',
        statusCode: 403,
        headers: { server: 'cloudflare', 'cf-mitigated': 'challenge' },
        body: '<title>Just a moment...</title>',
      };
    },
  });
  assert.equal(rescued.statusCode, 200);
  assert.equal(rescued.viaWebView, true);
  assert.ok(rescued.body.includes('苦读书'));
  assert.equal(rescued.headers['content-encoding'], undefined);
  assert.equal(rescued.headers['content-length'], undefined);
  assert.equal(rescued.headers['set-cookie'], undefined);
  assert.equal(bridge.isHostShielded('cf.example'), true);
  assert.equal(directCalls, 2);
  assert.equal(bridgeCalls, 1);

  // 3. 第二次请求同域：直接走桥，不再浪费一次直连 403
  const second = await bridge.fetchWithShield({
    url: 'https://cf.example/book/2.html',
    allowedHosts: ['cf.example'],
    sourceId: 'cf',
    fetchAllowedFn: async () => {
      directCalls++;
      throw new Error('不应再走直连');
    },
  });
  assert.equal(second.statusCode, 200);
  assert.equal(second.viaWebView, true);
  assert.equal(directCalls, 2);
  assert.equal(bridgeCalls, 2);

  // 4. 非白名单域名直接被拒绝，绝不发送到桥
  await assert.rejects(
    () => bridge.fetchViaBridge({
      url: 'https://evil.example/a',
      allowedHosts: ['cf.example'],
      sourceId: 'cf',
    }),
    (err) => err.code === 'HOST_BLOCKED'
  );
  assert.equal(bridgeCalls, 2);
});

test('createReader 集成：interactive 区分前后台、openShield 与 /v1/reader/shield API', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-rd-shield-'));
  const store = openStore(':memory:');
  const bridgePayloads = [];
  let cancelNextShield = false;

  const bridge = createWebViewBridge({
    url: 'http://127.0.0.1:45679/fetch',
    token: 'tok-bridge',
    requestImpl: async (payload) => {
      bridgePayloads.push(payload);
      if (cancelNextShield) {
        return {
          ok: false,
          statusCode: 403,
          url: payload.url,
          headers: { server: 'cloudflare', 'cf-mitigated': 'challenge' },
          bodyBase64: '',
          cfChallenge: true,
          shieldCancelled: true,
          error: '已取消人机验证',
        };
      }
      let html = '<html><body>ok</body></html>';
      if (payload.url.includes('/sort/')) {
        html = '<div class="book"><a href="/book/1">测试小说</a><span class="author">作者甲</span></div>';
      } else if (payload.url.includes('/book/1')) {
        html = '<h1>测试小说</h1><span class="author">作者甲</span><div class="toc"><a href="/ch/1">第1章</a></div>';
      } else if (payload.url.includes('/ch/1')) {
        html = '<div id="content">正文第一段</div>';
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
    statusCode: 403,
    headers: { server: 'cloudflare', 'cf-mitigated': 'challenge' },
    body: '<title>Just a moment...</title>',
    url: targetUrl,
  });

  const src1 = makeSampleSource('cf-a', 'a.cf.example');
  const src2 = makeSampleSource('cf-b', 'b.cf.example');
  fs.writeFileSync(path.join(tmpDir, 'cf-a.json'), JSON.stringify(src1), 'utf8');
  fs.writeFileSync(path.join(tmpDir, 'cf-b.json'), JSON.stringify(src2), 'utf8');

  const reader = createReader({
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
    reader,
    readerEnabled: true,
  });

  try {
    // 1. 多源并发搜索应传 interactive=false
    bridgePayloads.length = 0;
    const searchRes = await reader.search({ query: '测试' });
    assert.equal(searchRes.ok, true);
    assert.equal(bridgePayloads.length, 2);
    assert.ok(bridgePayloads.every((p) => p.interactive === false));

    // 2. 发现 / 详情 / 章节应传 interactive=true
    bridgePayloads.length = 0;
    const exp = await reader.explore({ sourceId: 'cf-a', categoryId: '1', page: 1 });
    assert.equal(exp.items.length, 1);
    assert.equal(bridgePayloads[0].interactive, true);

    const det = await reader.detail({ sourceId: 'cf-a', detailUrl: 'https://a.cf.example/book/1' });
    assert.equal(det.name, '测试小说');
    assert.equal(det.chapters.length, 1);

    const added = reader.addToShelf({
      sourceId: 'cf-a',
      detailUrl: det.detailUrl,
      tocUrl: det.tocUrl,
      name: det.name,
      author: det.author,
    });
    const bookId = added.book.id;

    // 3. 后台批量缓存传 interactive=false
    bridgePayloads.length = 0;
    const cachedRes = await reader.cacheChapters({ bookId, startIndex: 0, count: 1 });
    assert.equal(cachedRes.newlyCached, 1);
    assert.ok(bridgePayloads.every((p) => p.interactive === false));

    // 4. openShield 支持已保存 sourceId 与草稿 source，均传 forceInteractive=true
    bridgePayloads.length = 0;
    const shieldReq = makeMockReq('POST', '/v1/reader/shield', { 'x-penguin-token': 'api-tok' }, {
      sourceId: 'cf-a',
    });
    const shieldRes = makeMockRes();
    await api(shieldReq, shieldRes);
    assert.equal(shieldRes.statusCode, 200);
    assert.equal(shieldRes.json().ok, true);
    assert.equal(bridgePayloads[0].forceInteractive, true);

    bridgePayloads.length = 0;
    const draftShield = await reader.openShield({ source: makeSampleSource('draft-s', 'draft.cf.example') });
    assert.equal(draftShield.ok, true);
    assert.equal(bridgePayloads[0].forceInteractive, true);

    // 5. 取消过盾时 /v1/reader/explore 返回 403 JSON（含 cfChallenge & shieldCancelled）
    cancelNextShield = true;
    const expFailReq = makeMockReq('GET', '/v1/reader/explore?sourceId=cf-a&categoryId=1&page=1', { 'x-penguin-token': 'api-tok' });
    const expFailRes = makeMockRes();
    await api(expFailReq, expFailRes);
    assert.equal(expFailRes.statusCode, 403);
    assert.equal(expFailRes.json().cfChallenge, true);
    assert.equal(expFailRes.json().shieldCancelled, true);

    // 6. reader_enabled=0 拒绝 openShield
    const rdOff = createReader({ store, sourcesDir: tmpDir, enabled: false, webviewBridge: bridge });
    await assert.rejects(() => rdOff.openShield({ sourceId: 'cf-a' }), (e) => e.code === 'READER_DISABLED');
  } finally {
    reader.close();
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('createReaderDebugger 与 createReaderProxy 接入 WebView2 代抓', async () => {
  const bridge = createWebViewBridge({
    url: 'http://127.0.0.1:45680/fetch',
    token: 'tok-dbg',
    requestImpl: async (payload) => {
      if (payload.url.includes('img.comic.example')) {
        return {
          ok: true,
          statusCode: 200,
          url: payload.url,
          headers: { 'content-type': 'image/png' },
          bodyBase64: Buffer.from('PNGDATA', 'ascii').toString('base64'),
          cfChallenge: false,
        };
      }
      if (payload.url.includes('still-blocked.example')) {
        return {
          ok: false,
          statusCode: 403,
          url: payload.url,
          headers: { server: 'cloudflare', 'cf-mitigated': 'challenge' },
          bodyBase64: '',
          cfChallenge: true,
        };
      }
      return {
        ok: true,
        statusCode: 200,
        url: payload.url,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        bodyBase64: Buffer.from('<div class="book"><a href="/book/1">书名</a></div>', 'utf8').toString('base64'),
        cfChallenge: false,
      };
    },
  });

  const dbg = createReaderDebugger({
    transport: async (url) => ({
      statusCode: 403,
      headers: { server: 'cloudflare', 'cf-mitigated': 'challenge' },
      body: '<title>Just a moment...</title>',
      url,
    }),
    webviewBridge: bridge,
  });

  try {
    const okRun = await dbg.debugSource({
      source: makeSampleSource('dbg-ok', 'ok.cf.example'),
      step: 'explore',
      categoryId: '1',
    });
    assert.equal(okRun.ok, true);
    assert.ok(okRun.logs.some((l) => l.message.includes('WebView2 代抓')));

    const cfRun = await dbg.debugSource({
      source: makeSampleSource('dbg-cf', 'still-blocked.example'),
      step: 'explore',
      categoryId: '1',
    });
    assert.equal(cfRun.ok, false);
    assert.equal(cfRun.cfChallenge, true);
    assert.equal(cfRun.challengeHost, 'still-blocked.example');
  } finally {
    dbg.close();
  }

  // 图片代理命中 shieldedHosts 时静默走桥并带 Cache-Control: no-store
  bridge.markHostShielded('img.comic.example', 'comic-1');
  const proxy = createReaderProxy({
    getSource: () => ({
      source: {
        id: 'comic-1',
        allowedHosts: ['img.comic.example'],
        headers: {},
      },
    }),
    webviewBridge: bridge,
  });

  const imgReq = makeMockReq('GET', '/v1/reader/image?sourceId=comic-1&url=' + encodeURIComponent('https://img.comic.example/1.png'));
  const imgRes = makeMockRes();
  await proxy.handleImageProxy(imgReq, imgRes, new URL('http://127.0.0.1' + imgReq.url));
  assert.equal(imgRes.statusCode, 200);
  assert.equal(imgRes.headers['cache-control'], 'no-store');
  assert.equal(imgRes.headers['content-type'], 'image/png');
  assert.equal(imgRes.text(), 'PNGDATA');

  // 验证 CF 错误对象构造
  const cfErr = createCloudflareChallengeError({ url: 'https://m.kudushu.org/sort/1/1.html', sourceId: 'kudushu' });
  assert.equal(cfErr.code, 'CF_CHALLENGE');
  assert.equal(cfErr.cfChallenge, true);
  assert.equal(cfErr.host, 'm.kudushu.org');
});

test('ReaderWebViewBridge.cs 与相关 C# 文件遵守 C# 5 红线及安全约束', () => {
  const csFiles = [
    'src/ReaderWebViewBridge.cs',
    'src/Core.cs',
    'src/Engine.cs',
    'src/MainWindow.Reader.cs',
  ];
  for (const rel of csFiles) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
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
  }

  const bridgeCs = fs.readFileSync(path.join(ROOT, 'src/ReaderWebViewBridge.cs'), 'utf8');
  assert.ok(bridgeCs.includes('IPAddress.Loopback'));
  assert.ok(bridgeCs.includes('X-Bridge-Token'));
  assert.ok(bridgeCs.includes('IsHostAllowed'));
  assert.ok(bridgeCs.includes('IsPrivateOrLoopbackHost'));
  assert.ok(bridgeCs.includes('DispatcherSynchronizationContext'));
  assert.ok(bridgeCs.includes('challenges.cloudflare.com'));
  assert.ok(!/\.click\s*\(/i.test(bridgeCs), '严禁自动点击验证码元素');
});
