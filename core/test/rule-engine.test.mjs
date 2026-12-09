import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import zlib from 'node:zlib';
import {
  DEFAULT_HTTP_TIMEOUT_MS,
  MAX_HTTP_TIMEOUT_MS,
  MIN_HTTP_TIMEOUT_MS,
  assertUrlAllowed,
  evalJsonPath,
  evalRegex,
  evalRule,
  fetchAllowed,
  isHostAllowed,
  isPrivateOrLoopbackHost,
  normalizeAllowedHosts,
  normalizeHttpTimeoutMs,
  renderUrlTemplate,
  resolveHttpProxy,
  selectHtml,
  splitFallback,
} from '../rule-engine.mjs';

test('白名单：精确匹配、通配符、禁止通配符匹配私网/回环 IP、允许字面量私网 IP', () => {
  const allowed = normalizeAllowedHosts({
    baseUrl: 'https://api.example.com:8443',
    allowedHosts: ['*.cdn.example.com', '127.0.0.1'],
  });
  assert.deepEqual(allowed, ['api.example.com', '*.cdn.example.com', '127.0.0.1']);

  assert.equal(isHostAllowed('https://api.example.com/v1', allowed), true);
  assert.equal(isHostAllowed('https://edge1.cdn.example.com/seg.ts', allowed), true);
  assert.equal(isHostAllowed('https://evil.com/x.m3u8', allowed), false);
  assert.equal(isHostAllowed('http://127.0.0.1:8080/vod', allowed), true);
  assert.equal(isHostAllowed('http://localhost/vod', allowed), false);

  // 通配符即使写成 *.0.0.1 或 *.168.1.1 或 *.localhost 也绝不匹配私网/回环地址
  assert.equal(isPrivateOrLoopbackHost('127.0.0.1'), true);
  assert.equal(isPrivateOrLoopbackHost('192.168.1.10'), true);
  assert.equal(isPrivateOrLoopbackHost('10.0.0.1'), true);
  assert.equal(isPrivateOrLoopbackHost('172.16.5.2'), true);
  assert.equal(isPrivateOrLoopbackHost('169.254.1.1'), true);
  assert.equal(isPrivateOrLoopbackHost('::1'), true);
  assert.equal(isPrivateOrLoopbackHost('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrLoopbackHost('cdn.example.com'), false);

  assert.equal(isHostAllowed('http://sub.localhost/a', ['*.localhost']), false);
  assert.equal(isHostAllowed('http://10.0.0.5/a', ['*']), false);

  const logs = [];
  assert.throws(
    () => assertUrlAllowed('https://tracker.evil.net/ad.ts', allowed, 'demo-src', (m) => logs.push(m)),
    (err) => err.code === 'HOST_BLOCKED' && err.blockedHost === 'tracker.evil.net' && err.sourceId === 'demo-src'
  );
  assert.ok(logs.some((l) => l.includes('video: blocked host tracker.evil.net (source demo-src)')));
});

test('受控 HTTP 请求：注入 transport 校验初始域名与 302 跳转拦截', async () => {
  const allowed = ['api.example.com'];
  await assert.rejects(
    () => fetchAllowed({
      url: 'https://api.example.com/redirect-out',
      allowedHosts: allowed,
      sourceId: 'src-1',
      transport: async () => ({
        statusCode: 302,
        headers: { location: 'https://other-cdn.evil.com/leak' },
        body: '',
      }),
    }),
    (err) => err.code === 'HOST_BLOCKED' && err.blockedHost === 'other-cdn.evil.com'
  );

  const ok = await fetchAllowed({
    url: 'https://api.example.com/start',
    allowedHosts: allowed,
    sourceId: 'src-1',
    transport: async (u) => {
      if (u.endsWith('/start')) {
        return { statusCode: 302, headers: { location: '/final' }, body: '' };
      }
      return { statusCode: 200, headers: { 'content-type': 'application/json' }, body: '{"ok":true}' };
    },
  });
  assert.equal(ok.url, 'https://api.example.com/final');
  assert.equal(ok.body, '{"ok":true}');
});

test('JSONPath / 模板 / 正则 / 备选回退链 / 尾部替换清洗', async () => {
  const data = {
    class: [{ type_id: 1, type_name: '电影' }, { type_id: 2, type_name: '剧集' }],
    list: [{ vod_id: 42, vod_name: '测试影片', vod_content: '<p>简介<b>加粗</b></p>' }],
  };

  assert.deepEqual(evalJsonPath(data, '$.class[*].type_name'), ['电影', '剧集']);
  assert.equal(evalJsonPath(data, '@json: $.list[0].vod_name'), '测试影片');
  assert.equal(evalJsonPath(data, '$.list[-1].vod_id'), 42);

  const tpl = renderUrlTemplate('{{baseUrl}}/s?wd={{key}}&pg={{page}}', {
    baseUrl: 'https://api.example.com',
    key: '流浪地球 2',
    page: 1,
  });
  assert.equal(tpl, 'https://api.example.com/s?wd=%E6%B5%81%E6%B5%AA%E5%9C%B0%E7%90%83%202&pg=1');

  assert.equal(evalRegex('id=9981&name=a', '@regex:id=(\\d+)'), '9981');
  assert.deepEqual(evalRegex('a1 b22 c333', '@regex:[a-z](\\d+)', { list: true }), ['1', '22', '333']);

  assert.deepEqual(splitFallback('$.missing || "a||b" || $.list[0].vod_name'), ['$.missing', '"a||b"', '$.list[0].vod_name']);
  const cleaned = await evalRule('$.list[0].vod_content##<[^>]+>##', { result: data });
  assert.equal(cleaned, '简介加粗');

  const fb = await evalRule('$.not_found || $.list[0].vod_name', { result: data });
  assert.equal(fb, '测试影片');
});

test('轻量 HTML/CSS 选择器：tag / .class / #id / [attr] / 后代 / > / :nth-child / @text/@href/@attr', async () => {
  const html = `
    <div id="main">
      <ul class="vod-list">
        <li class="item active"><a href="/vod/101" data-vid="v101">星际穿越 &amp; 重映</a><span class="tag">4K</span></li>
        <li class="item"><a href="/vod/102" data-vid="v102">盗梦空间</a><span class="tag">HD</span></li>
      </ul>
    </div>
  `;
  const nodes = selectHtml(html, '@css:#main > ul.vod-list > li.item', { list: true });
  assert.equal(nodes.length, 2);
  assert.equal(selectHtml(nodes[0], '@css:a@text'), '星际穿越 & 重映');
  assert.equal(selectHtml(nodes[0], '@css:a@href'), '/vod/101');
  assert.equal(selectHtml(nodes[1], '@css:a[data-vid^="v1"]@attr:data-vid'), 'v102');
  assert.equal(selectHtml(html, '@css:ul.vod-list li:nth-child(2) span.tag@text'), 'HD');

  const viaEval = await evalRule('@css:li.active a@text', { result: html });
  assert.equal(viaEval, '星际穿越 & 重映');
});

test('HTTP/HTTPS 代理选择：私网/回环强制直连、NO_PROXY 豁免与 PENGUIN_HTTP_PROXY=off 回滚', () => {
  const p = resolveHttpProxy('https://www.example.com/lib', {
    PENGUIN_HTTP_PROXY: 'http://127.0.0.1:7890',
    HTTPS_PROXY: 'http://127.0.0.1:9999',
  });
  assert.equal(p.href, 'http://127.0.0.1:7890/');

  // 回滚开关：PENGUIN_HTTP_PROXY=off 时忽略外部环境变量
  assert.equal(
    resolveHttpProxy('https://www.example.com/lib', {
      PENGUIN_HTTP_PROXY: 'off',
      HTTPS_PROXY: 'http://127.0.0.1:7890',
      HTTP_PROXY: 'http://127.0.0.1:7890',
    }),
    null
  );

  // 私网/回环地址绝不走代理
  const proxyEnv = { PENGUIN_HTTP_PROXY: 'http://127.0.0.1:7890' };
  assert.equal(resolveHttpProxy('http://127.0.0.1:8080/tts', proxyEnv), null);
  assert.equal(resolveHttpProxy('http://localhost:3000/api', proxyEnv), null);
  assert.equal(resolveHttpProxy('http://192.168.1.2/vod', proxyEnv), null);

  // NO_PROXY 豁免
  assert.equal(
    resolveHttpProxy('https://sub.internal.example/a', {
      PENGUIN_HTTP_PROXY: 'http://127.0.0.1:7890',
      NO_PROXY: 'local.test, .internal.example',
    }),
    null
  );
});

test('代理通道端到端：HTTP 转发与 HTTPS CONNECT 握手均严格遵守 allowedHosts 白名单', async () => {
  const seen = [];
  const srv = http.createServer((req, res) => {
    seen.push({ type: 'http', method: req.method, url: req.url, auth: req.headers['proxy-authorization'] || '' });
    res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('PROXY_HTTP_OK:' + req.url);
  });
  srv.on('connect', (req, socket) => {
    seen.push({ type: 'connect', url: req.url });
    socket.write('HTTP/1.1 407 Proxy Authentication Required\r\n\r\n');
    socket.destroy();
  });

  await new Promise((resolve, reject) => {
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => { srv.off('error', reject); resolve(); });
  });

  const proxyUrl = 'http://user:pass@127.0.0.1:' + srv.address().port;
  try {
    // 1. 白名单内 HTTP 请求经代理转发并带 Proxy-Authorization
    const okRes = await fetchAllowed({
      url: 'http://books.example.com/list',
      allowedHosts: ['books.example.com'],
      proxyUrl,
    });
    assert.equal(okRes.statusCode, 200);
    assert.equal(okRes.body, 'PROXY_HTTP_OK:http://books.example.com/list');
    assert.equal(seen[0].type, 'http');
    assert.equal(seen[0].auth, 'Basic dXNlcjpwYXNz');

    // 2. 越界域名在发往代理之前即被 allowedHosts 拦截
    const countBefore = seen.length;
    await assert.rejects(
      () => fetchAllowed({ url: 'http://evil.example.net/list', allowedHosts: ['books.example.com'], proxyUrl }),
      (err) => err.code === 'HOST_BLOCKED' && err.blockedHost === 'evil.example.net'
    );
    assert.equal(seen.length, countBefore, 'blocked host must never reach proxy');

    // 3. HTTPS 经 CONNECT 握手，遇到代理拒绝时干净报错并关闭连接
    await assert.rejects(
      () => fetchAllowed({ url: 'https://secure.example.com/ch', allowedHosts: ['secure.example.com'], proxyUrl }),
      /代理 CONNECT 失败：HTTP 407/
    );
    assert.ok(seen.some((x) => x.type === 'connect' && x.url === 'secure.example.com:443'));
  } finally {
    await new Promise((done) => {
      if (srv.closeAllConnections) srv.closeAllConnections();
      srv.close(done);
    });
  }
});

test('请求超时规范化（1000～60000ms）与 gzip/br 透明解压', async () => {
  assert.equal(DEFAULT_HTTP_TIMEOUT_MS, 15000);
  assert.equal(MIN_HTTP_TIMEOUT_MS, 1000);
  assert.equal(MAX_HTTP_TIMEOUT_MS, 60000);
  assert.equal(normalizeHttpTimeoutMs(undefined), 15000);
  assert.equal(normalizeHttpTimeoutMs(undefined, undefined), undefined);
  assert.equal(normalizeHttpTimeoutMs(undefined, null), null);
  assert.equal(normalizeHttpTimeoutMs(''), 15000);
  assert.equal(normalizeHttpTimeoutMs('bad'), 15000);
  assert.equal(normalizeHttpTimeoutMs(0), 15000);
  assert.equal(normalizeHttpTimeoutMs(200), 1000);
  assert.equal(normalizeHttpTimeoutMs(45000.6), 45001);
  assert.equal(normalizeHttpTimeoutMs(999999), 60000);

  let seenTimeout = 0;
  let seenAcceptEncoding = '';
  const gzRes = await fetchAllowed({
    url: 'https://api.example.com/gz',
    allowedHosts: ['api.example.com'],
    timeoutMs: 45000,
    transport: async (_u, opts) => {
      seenTimeout = opts.timeoutMs;
      seenAcceptEncoding = opts.headers['accept-encoding'];
      return {
        statusCode: 200,
        headers: { 'content-type': 'text/html; charset=utf-8', 'content-encoding': 'gzip' },
        body: zlib.gzipSync(Buffer.from('<p>压缩正文</p>', 'utf8')),
      };
    },
  });
  assert.equal(seenTimeout, 45000);
  assert.match(seenAcceptEncoding, /gzip/);
  assert.equal(gzRes.body, '<p>压缩正文</p>');

  const brRes = await fetchAllowed({
    url: 'https://api.example.com/br',
    allowedHosts: ['api.example.com'],
    transport: async () => ({
      statusCode: 200,
      headers: { 'content-type': 'text/plain; charset=utf-8', 'content-encoding': 'br' },
      body: zlib.brotliCompressSync(Buffer.from('BROTLI_OK', 'utf8')),
    }),
  });
  assert.equal(brRes.body, 'BROTLI_OK');

  // 真实慢回环连接触发 1000ms 超时提示
  const slowSrv = http.createServer((_req, _res) => {
    // intentionally delay longer than 1000ms
  });
  await new Promise((resolve, reject) => {
    slowSrv.once('error', reject);
    slowSrv.listen(0, '127.0.0.1', () => { slowSrv.off('error', reject); resolve(); });
  });
  try {
    const port = slowSrv.address().port;
    await assert.rejects(
      () => fetchAllowed({
        url: `http://127.0.0.1:${port}/slow`,
        allowedHosts: ['127.0.0.1'],
        timeoutMs: 1000,
      }),
      /请求超时（1000ms）/
    );
  } finally {
    await new Promise((done) => {
      if (slowSrv.closeAllConnections) slowSrv.closeAllConnections();
      slowSrv.close(done);
    });
  }
});
