import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertUrlAllowed,
  evalJsonPath,
  evalRegex,
  evalRule,
  fetchAllowed,
  isHostAllowed,
  isPrivateOrLoopbackHost,
  normalizeAllowedHosts,
  renderUrlTemplate,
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
