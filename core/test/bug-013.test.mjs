/* BUG-013 回归测试：阅读器多页目录截断（200 章 / 前端 120 章）与缓存/容错/去重
 * - 45 页 × 20 章 = 900 章单链分页目录完整抓取 + 5 分钟短时缓存命中与 refresh=true 刷新
 * - 多页数组 nextPage 并发抓取与 #hash / javascript:void(0) 过滤去重
 * - 末页回环（重复章节 URL）立即停止且零重复章节
 * - 后续翻页抖动重试 1 次成功 & 持续失败时温和截断保留已抓章节（tocTruncated=true）
 * - 静态契约与台账校验：ui/js/views-reader.js 移除 slice(0, 120) 且 <= 850 行，docs/bugs.md 归档 BUG-012 并更新 BUG-013
 * Run with: node --test --test-timeout=15000 core/test/bug-013.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { openStore } from '../store.mjs';
import { createReader } from '../reader.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const publicLookup = async () => ({ address: '93.184.216.34', family: 4 });

function buildPageHtml(bookTitle, page, totalPages, perPage = 20, { tailPseudoNext = true, includeOptionSelect = false } = {}) {
  const start = (page - 1) * perPage + 1;
  const links = [];
  for (let i = 0; i < perPage; i++) {
    const chNum = start + i;
    links.push(`<li><a href="/ch/${chNum}.html">第${chNum}章 夜无疆-${chNum}</a></li>`);
  }
  const nextHref = page < totalPages ? `/book/1/index_${page + 1}.html` : (tailPseudoNext ? 'javascript:void(0)' : '');
  const nextHtml = nextHref ? `<div class="listpage"><span class="right"><a href="${nextHref}">下一页</a></span></div>` : '';
  const selectHtml = includeOptionSelect && page === 1
    ? '<select class="page-opts">' +
      Array.from({ length: totalPages }, (_, idx) => {
        const p = idx + 1;
        const href = p === 1 ? '/book/1/' : `/book/1/index_${p}.html${p === 2 ? '#top' : ''}`;
        return `<option value="${href}">第${p}页</option>`;
      }).join('') +
      '<option value="/book/1/index_2.html">重复第2页</option>' +
      '<option value="javascript:;">无效页</option><option value="#anchor">锚点</option></select>'
    : '';
  return `<!doctype html><html><body>
    <h1 class="book-title">${bookTitle}</h1>
    <span class="book-author">辰东</span>
    <div class="list_xm"><ul>${links.join('')}</ul></div>
    ${nextHtml}
    ${selectHtml}
  </body></html>`;
}

test('BUG-013-1: 45 页 × 20 章 = 900 章单链分页目录完整抓取、缓存命中与 refresh 强制重抓', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-bug013-1-'));
  const store = openStore(':memory:');
  let fetchCount = 0;

  const transport = async (targetUrl) => {
    fetchCount++;
    const u = new URL(targetUrl);
    if (u.pathname === '/book/1/') {
      return {
        statusCode: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        body: buildPageHtml('夜无疆', 1, 45, 20),
      };
    }
    const m = u.pathname.match(/^\/book\/1\/index_(\d+)\.html$/);
    if (m) {
      const p = Number(m[1]);
      return {
        statusCode: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        body: buildPageHtml('夜无疆', p, 45, 20),
      };
    }
    return { statusCode: 404, headers: {}, body: 'not found' };
  };

  const reader = createReader({
    store,
    sourcesDir: tmpDir,
    enabled: true,
    lookup: publicLookup,
    transport,
  });

  try {
    const src = {
      schema: 'penguin.book.source/1',
      id: 'kudushu-sim',
      name: '模拟苦读书',
      type: 'text',
      enabled: true,
      baseUrl: 'https://m.kudushu.test',
      allowedHosts: ['m.kudushu.test'],
      detail: {
        name: '@css:h1.book-title@text',
        author: '@css:span.book-author@text',
        tocUrl: '',
      },
      toc: {
        list: '@css:div.list_xm ul li a',
        name: '@text',
        url: '@href',
        nextPage: '@css:div.listpage span.right a@href',
      },
      content: { text: '@css:#content@text' },
    };
    const imp = reader.importSources([src]);
    assert.equal(imp.ok, true);

    const det = await reader.detail({ sourceId: 'kudushu-sim', detailUrl: 'https://m.kudushu.test/book/1/' });
    assert.equal(det.chapterCount, 900);
    assert.equal(det.tocPagesFetched, 45);
    assert.equal(det.tocTruncated, false);
    assert.equal(det.chapters[0].title, '第1章 夜无疆-1');
    assert.equal(det.chapters[899].title, '第900章 夜无疆-900');
    assert.equal(det.chapters[899].index, 899);
    assert.equal(fetchCount, 45);

    // 紧接着调用 toc() 应命中 5 分钟短时缓存，不新增任何 HTTP 请求
    const tocCached = await reader.toc({ sourceId: 'kudushu-sim', detailUrl: 'https://m.kudushu.test/book/1/' });
    assert.equal(tocCached.chapters.length, 900);
    assert.equal(tocCached.tocPagesFetched, 45);
    assert.equal(tocCached.tocTruncated, false);
    assert.equal(fetchCount, 45, 'toc() should reuse cached 900 chapters without refetching');

    // refresh=true 时应绕过缓存重新抓取全部 45 页
    const tocRefreshed = await reader.toc({
      sourceId: 'kudushu-sim',
      detailUrl: 'https://m.kudushu.test/book/1/',
      refresh: true,
    });
    assert.equal(tocRefreshed.chapters.length, 900);
    assert.equal(fetchCount, 90);
  } finally {
    reader.close();
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('BUG-013-2: 多页数组 nextPage 并发抓取、#hash/伪链接过滤与重复章节去重', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-bug013-2-'));
  const store = openStore(':memory:');
  const requestedPaths = [];

  const transport = async (targetUrl) => {
    const u = new URL(targetUrl);
    requestedPaths.push(u.pathname + u.search);
    if (u.pathname === '/book/1/') {
      return {
        statusCode: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        body: buildPageHtml('多页列表书', 1, 6, 10, { tailPseudoNext: false, includeOptionSelect: true }),
      };
    }
    const m = u.pathname.match(/^\/book\/1\/index_(\d+)\.html$/);
    if (m) {
      const p = Number(m[1]);
      return {
        statusCode: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        body: buildPageHtml('多页列表书', p, 6, 10, { tailPseudoNext: false, includeOptionSelect: false }),
      };
    }
    return { statusCode: 404, headers: {}, body: 'not found' };
  };

  const reader = createReader({
    store,
    sourcesDir: tmpDir,
    enabled: true,
    lookup: publicLookup,
    transport,
  });

  try {
    const imp = reader.importSources([{
        schema: 'penguin.book.source/1',
        id: 'multi-opt',
        name: '下拉多页源',
        type: 'text',
        enabled: true,
        baseUrl: 'https://multi.books.test',
        allowedHosts: ['multi.books.test'],
        detail: { name: '@css:h1.book-title@text', tocUrl: '' },
        toc: {
          list: '@css:div.list_xm ul li a',
          name: '@text',
          url: '@href',
          nextPage: '@css:select.page-opts option@attr:value',
        },
        content: { text: '@css:#content@text' },
      }]);
    assert.equal(imp.ok, true);

    const det = await reader.detail({ sourceId: 'multi-opt', detailUrl: 'https://multi.books.test/book/1/' });
    assert.equal(det.chapterCount, 60);
    assert.equal(det.tocPagesFetched, 6);
    assert.equal(det.tocTruncated, false);
    assert.equal(det.chapters[0].title, '第1章 夜无疆-1');
    assert.equal(det.chapters[59].title, '第60章 夜无疆-60');
    assert.equal(requestedPaths.length, 6, 'page 1..6 fetched once each without pseudo/duplicate requests');
  } finally {
    reader.close();
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('BUG-013-3: 末页回环停止、后续页抖动重试成功与持续失败温和截断', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-bug013-3-'));
  const store = openStore(':memory:');
  let page4Attempts = 0;

  const transport = async (targetUrl) => {
    const u = new URL(targetUrl);
    if (u.pathname === '/loop/1') {
      return {
        statusCode: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        body: '<h1 class="book-title">回环书</h1><div class="list_xm"><ul><li><a href="/ch/1">第1章</a></li></ul></div><div class="listpage"><span class="right"><a href="/loop/2">next</a></span></div>',
      };
    }
    if (u.pathname === '/loop/2') {
      return {
        statusCode: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        body: '<div class="list_xm"><ul><li><a href="/ch/2">第2章</a></li></ul></div><div class="listpage"><span class="right"><a href="/loop/3">next</a></span></div>',
      };
    }
    if (u.pathname === '/loop/3') {
      // 内容与第 1 页完全重复（回环假分页）且继续指向 /loop/4
      return {
        statusCode: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        body: '<div class="list_xm"><ul><li><a href="/ch/1">第1章</a></li></ul></div><div class="listpage"><span class="right"><a href="/loop/4">next</a></span></div>',
      };
    }
    if (u.pathname === '/loop/4') {
      assert.fail('looped empty-delta page must stop before requesting /loop/4');
    }

    if (u.pathname === '/retry/1') {
      return {
        statusCode: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        body: buildPageHtml('抖动测试', 1, 4, 20),
      };
    }
    const mRetry = u.pathname.match(/^\/book\/1\/index_(\d+)\.html$/);
    if (mRetry) {
      const p = Number(mRetry[1]);
      if (p === 4) {
        page4Attempts++;
        if (page4Attempts === 1) {
          return { statusCode: 502, headers: {}, body: 'transient error' };
        }
        if (page4Attempts >= 3) {
          return { statusCode: 502, headers: {}, body: 'persistent error' };
        }
      }
      return {
        statusCode: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        body: buildPageHtml('抖动测试', p, 4, 20),
      };
    }
    return { statusCode: 404, headers: {}, body: 'not found' };
  };

  const reader = createReader({
    store,
    sourcesDir: tmpDir,
    enabled: true,
    lookup: publicLookup,
    transport,
  });

  try {
    const imp = reader.importSources([{
        schema: 'penguin.book.source/1',
        id: 'edge-src',
        name: '边界测试源',
        type: 'text',
        enabled: true,
        baseUrl: 'https://edge.books.test',
        allowedHosts: ['edge.books.test'],
        detail: { name: '@css:h1.book-title@text', tocUrl: '' },
        toc: {
          list: '@css:div.list_xm ul li a',
          name: '@text',
          url: '@href',
          nextPage: '@css:div.listpage span.right a@href',
        },
        content: { text: '@css:#content@text' },
      }]);
    assert.equal(imp.ok, true);

    // 1. 回环页面应立即停在 2 章
    const loopDet = await reader.detail({ sourceId: 'edge-src', detailUrl: 'https://edge.books.test/loop/1' });
    assert.equal(loopDet.chapterCount, 2);
    assert.equal(loopDet.tocTruncated, false);

    // 2. 第 4 页首次 502 抖动经重试 1 次成功，完整抓回 80 章
    const retryOk = await reader.detail({ sourceId: 'edge-src', detailUrl: 'https://edge.books.test/retry/1' });
    assert.equal(page4Attempts, 2);
    assert.equal(retryOk.chapterCount, 80);
    assert.equal(retryOk.tocTruncated, false);

    // 3. 第 4 页持续 502 失败时，应温和截断保留前 3 页全部 60 章（且不写入完整缓存）
    const partialRes = await reader.toc({
      sourceId: 'edge-src',
      tocUrl: 'https://edge.books.test/retry/1',
      refresh: true,
    });
    assert.equal(partialRes.chapters.length, 60);
    assert.equal(partialRes.tocTruncated, true);
    assert.equal(partialRes.tocPagesFetched, 3);
  } finally {
    reader.close();
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('BUG-013-4: 前端详情目录移除 120 章截断并校验行上限与 bugs.md 台账同步', () => {
  const viewsReaderJs = read('ui/js/views-reader.js');
  const readerLines = viewsReaderJs.split(/\r?\n/).length;
  assert.ok(readerLines <= 850, `ui/js/views-reader.js must be <= 850 lines (got ${readerLines})`);
  assert.ok(!viewsReaderJs.includes('chs.slice(0, 120)'), 'views-reader.js must not truncate detail TOC at 120 chapters');
  assert.ok(viewsReaderJs.includes('d.tocTruncated'), 'views-reader.js should surface tocTruncated hint');

  const bugsMd = read('docs/bugs.md');
  assert.ok(bugsMd.includes('**BUG-012**') && bugsMd.includes('508f6c4'), 'docs/bugs.md should archive BUG-012 with commit 508f6c4');
  assert.ok(bugsMd.includes('**BUG-013**') && bugsMd.includes('已编码待验'), 'docs/bugs.md should mark BUG-013 as 已编码待验');
});
