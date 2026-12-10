import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { openStore } from '../store.mjs';
import { createReader, extractChapterNumber, matchTargetChapter, normalizeChapterTitle } from '../reader.mjs';
import { createApi } from '../api.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function makeMockRes() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    writeHead(status, hdrs) { this.statusCode = status; if (hdrs) Object.assign(this.headers, hdrs); },
    end(chunk) { if (chunk) this.body += chunk.toString(); },
    json() { return this.body ? JSON.parse(this.body) : null; },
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

function listTables(store) {
  return store.db.prepare("select name from sqlite_master where type='table' order by name").all().map((r) => r.name);
}

test('零表基线与 reader_enabled=0 开关隔离', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-rd-off-'));
  const store = openStore(':memory:');
  try {
    const initialTables = listTables(store);
    assert.ok(!initialTables.some((t) => t.startsWith('book_')), '初始 core.db 不得建任何 book_* 表');

    const rdOff = createReader({ store, sourcesDir: tmpDir, enabled: false });
    assert.throws(() => rdOff.listSources(), (e) => e.code === 'READER_DISABLED');

    const api = createApi({
      store,
      token: 'tok',
      startedAt: Date.now(),
      version: 'test/1',
      reader: rdOff,
      readerEnabled: false,
    });

    const r1 = makeMockRes();
    await api(makeMockReq('GET', '/v1/reader/status?token=tok'), r1);
    assert.equal(r1.statusCode, 200);
    assert.equal(r1.json().enabled, false);

    const r2 = makeMockRes();
    await api(makeMockReq('GET', '/v1/reader/shelf?token=tok'), r2);
    assert.equal(r2.statusCode, 503);
    assert.equal(r2.json().disabled, true);

    assert.deepEqual(listTables(store), initialTables, 'reader_enabled=0 时不得建任何 book_* 表');
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('书源导入/白名单拦截/发现/并发搜索/目录分页/缓存与净化/漫画拒缓存/换源智能匹配', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-rd-e2e-'));
  const store = openStore(':memory:');
  const sample = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/samples/example-book-source.json'), 'utf8'));

  const srcA = {
    ...sample,
    id: 'src-a',
    name: '源A小说',
    baseUrl: 'https://a.books.test',
    allowedHosts: ['a.books.test'],
  };
  const srcB = {
    ...sample,
    id: 'src-b',
    name: '源B小说',
    baseUrl: 'https://b.books.test',
    allowedHosts: ['b.books.test'],
  };
  const comicSrc = {
    ...sample,
    id: 'comic-c',
    name: '漫画C',
    type: 'comic',
    baseUrl: 'https://c.comic.test',
    allowedHosts: ['c.comic.test'],
    content: { text: null, images: '@css:.pages img@src', nextPage: '' },
  };

  let fetchCount = 0;
  const transport = async (targetUrl) => {
    fetchCount++;
    const u = new URL(targetUrl);
    if (u.hostname === 'a.books.test') {
      if (u.pathname.startsWith('/category/')) {
        return {
          statusCode: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
          body: '<div class="book-item"><span class="title">星海漫游</span><span class="author">作者甲</span><a href="/book/1">详情</a></div>',
        };
      }
      if (u.pathname === '/search') {
        return {
          statusCode: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
          body: '<div class="result-item"><span class="title">星海漫游</span><span class="author">作者甲</span><a href="/book/1">详情</a></div>',
        };
      }
      if (u.pathname === '/book/1') {
        return {
          statusCode: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
          body: '<h1 class="book-title">星海漫游</h1><span class="book-author">作者甲</span><p class="intro">太空故事</p><a class="toc-link" href="/toc/1?p=1">目录</a>',
        };
      }
      if (u.pathname === '/toc/1' && u.searchParams.get('p') === '1') {
        return {
          statusCode: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
          body: '<div class="chapter-list"><a href="/ch/1">第一章 启航</a><a href="/ch/2">第二章 跃迁</a></div><a class="next" href="/toc/1?p=2">下页</a>',
        };
      }
      if (u.pathname === '/toc/1' && u.searchParams.get('p') === '2') {
        return {
          statusCode: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
          body: '<div class="chapter-list"><a href="/ch/3">第3章 星港</a></div>',
        };
      }
      if (u.pathname === '/ch/1') {
        return {
          statusCode: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
          body: '<div id="content">飞船升空。<br/>【广告水印】第一页。<a class="next-page" href="/ch/1-2">下一页</a></div>',
        };
      }
      if (u.pathname === '/ch/1-2') {
        return {
          statusCode: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
          body: '<div id="content">第二页正文。</div>',
        };
      }
      if (u.pathname === '/ch/2') {
        return { statusCode: 200, headers: { 'content-type': 'text/html' }, body: '<div id="content">跃迁完成。</div>' };
      }
      if (u.pathname === '/ch/3') {
        return { statusCode: 200, headers: { 'content-type': 'text/html' }, body: '<div id="content">抵达星港。</div>' };
      }
      if (u.pathname === '/evil-jump') {
        return { statusCode: 302, headers: { location: 'https://evil.invalid/leak' }, body: '' };
      }
    }

    if (u.hostname === 'b.books.test') {
      if (u.pathname === '/search') {
        return {
          statusCode: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
          body: '<div class="result-item"><span class="title">星海漫游</span><span class="author">作者甲</span><a href="/b/99">详情</a></div>',
        };
      }
      if (u.pathname === '/b/99') {
        return {
          statusCode: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
          body: '<h1 class="book-title">星海漫游</h1><div class="chapter-list"><a href="/bch/1">1. 第一章 启航</a><a href="/bch/2">第2章 跃迁（修）</a><a href="/bch/3">第三章：星港！</a></div>',
        };
      }
    }

    if (u.hostname === 'c.comic.test') {
      if (u.pathname === '/ch/1') {
        return {
          statusCode: 200,
          headers: { 'content-type': 'text/html' },
          body: '<div class="pages"><img src="/img/1.jpg"><img src="/img/2.jpg"></div>',
        };
      }
    }

    return { statusCode: 404, headers: {}, body: 'not found' };
  };

  const reader = createReader({ store, sourcesDir: tmpDir, enabled: true, transport });
  try {
    const imp = reader.importSources([srcA, srcB, comicSrc]);
    assert.equal(imp.importedCount, 3);

    // 发现
    const exp = await reader.explore({ sourceId: 'src-a', categoryId: 'xuanhuan', page: 1 });
    assert.equal(exp.items.length, 1);
    assert.equal(exp.items[0].name, '星海漫游');

    // 并发聚合搜索
    const sr = await reader.search({ query: '星海漫游', bookType: 'text' });
    assert.equal(sr.results.length, 2);

    // 详情 + 分页目录
    const det = await reader.detail({ sourceId: 'src-a', detailUrl: 'https://a.books.test/book/1' });
    assert.equal(det.chapters.length, 3);
    assert.deepEqual(det.chapters.map((c) => c.title), ['第一章 启航', '第二章 跃迁', '第3章 星港']);

    // 白名单 302 越界拦截
    await assert.rejects(
      () => reader.chapter({ sourceId: 'src-a', chapterUrl: 'https://a.books.test/evil-jump' }),
      (e) => e.code === 'HOST_BLOCKED' && e.blockedHost === 'evil.invalid'
    );

    // 加入书架并读第 0 章（含分页 + 净化规则 + 缓存）
    const added = reader.addToShelf(det);
    const bookId = added.id;

    reader.saveReplaceRule({ name: '去水印', pattern: '【广告水印】', replacement: '', isRegex: false });

    const beforeFetch = fetchCount;
    const ch0 = await reader.chapter({ bookId, chapterIndex: 0, chapterUrl: det.chapters[0].url, chapterTitle: det.chapters[0].title });
    assert.equal(ch0.cached, false);
    assert.ok(ch0.content.includes('飞船升空。'));
    assert.ok(ch0.content.includes('第二页正文。'));
    assert.ok(!ch0.content.includes('【广告水印】'), '应应用净化替换规则');
    assert.equal(fetchCount - beforeFetch, 2);

    // 第二次读第 0 章走缓存（不触发网络请求）
    const beforeCacheHit = fetchCount;
    const ch0Cached = await reader.chapter({ bookId, chapterIndex: 0, chapterUrl: det.chapters[0].url });
    assert.equal(ch0Cached.cached, true);
    assert.equal(fetchCount, beforeCacheHit);

    // 预缓存后续 2 章
    const pre = await reader.cacheChapters({ bookId, startIndex: 1, count: 2 });
    assert.equal(pre.newlyCached, 2);

    // 漫画源严禁缓存
    const comicAdded = reader.addToShelf({ sourceId: 'comic-c', bookType: 'comic', name: '漫画一', detailUrl: 'https://c.comic.test/m/1' });
    const comicCh = await reader.chapter({ bookId: comicAdded.id, sourceId: 'comic-c', chapterIndex: 0, chapterUrl: 'https://c.comic.test/ch/1' });
    assert.deepEqual(comicCh.images, ['https://c.comic.test/img/1.jpg', 'https://c.comic.test/img/2.jpg']);
    assert.equal(store.listBookChapterCacheIndices(comicAdded.id).length, 0);
    await assert.rejects(() => reader.cacheChapters({ bookId: comicAdded.id }), (e) => e.code === 'COMIC_CACHE_FORBIDDEN');

    // 一键换源 & 同章节智能匹配（精确标题、章号、未命中手动兜底）
    const swHits = await reader.switchSearch({ name: '星海漫游', excludeSourceId: 'src-a' });
    assert.equal(swHits.hits.length, 1);
    assert.equal(swHits.hits[0].sourceId, 'src-b');

    const swApplied = await reader.switchApply({
      bookId,
      targetSourceId: 'src-b',
      targetDetailUrl: 'https://b.books.test/b/99',
      currentChapterTitle: '第3章 星港',
      currentChapterIndex: 2,
    });
    assert.equal(swApplied.matched, true);
    assert.equal(swApplied.targetIndex, 2);
    assert.equal(store.listBookChapterCacheIndices(bookId).length, 0, '换源后应清旧缓存');

    // 本地书纯路径引用（不复制原文件）
    const localTxt = path.join(tmpDir, 'local-book.txt');
    fs.writeFileSync(localTxt, '第一章 本地序\n你好世界。', 'utf8');
    const localImp = reader.importLocalBook(localTxt);
    assert.equal(localImp.book.kind, 'local');
    assert.equal(localImp.book.localPath, path.resolve(localTxt));
  } finally {
    reader.close();
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('换源章节匹配规则纯函数：精确匹配 / 章号匹配 / 未命中手动兜底', () => {
  assert.equal(normalizeChapterTitle('第三章：星港！'), '第三章星港');
  assert.equal(extractChapterNumber('第一百二十三章 风波'), 123);

  const toc = [
    { index: 0, title: '第一章 初入' },
    { index: 1, title: '第2章 转折（精校）' },
  ];
  const m1 = matchTargetChapter(toc, '第一章：初入', 0);
  assert.equal(m1.matched, true);
  assert.equal(m1.method, 'exact_title');

  const m2 = matchTargetChapter(toc, '第二章 不同的副标题', 1);
  assert.equal(m2.matched, true);
  assert.equal(m2.method, 'chapter_number');
  assert.equal(m2.chapter.index, 1);

  const miss = matchTargetChapter(toc, '第99章 终局', 98);
  assert.equal(miss.matched, false);

  const manual = matchTargetChapter(toc, '第99章 终局', 98, 1);
  assert.equal(manual.matched, true);
  assert.equal(manual.method, 'manual');
  assert.equal(manual.chapter.index, 1);
});

test('书源 timeoutMs 校验与全链路（ping/发现/搜索/详情/目录/正文）透传及默认 15000ms', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-rd-timeout-'));
  const store = openStore(':memory:');
  const seenTimeouts = [];
  const transport = async (rawUrl, opts = {}) => {
    seenTimeouts.push({ url: rawUrl, timeoutMs: opts.timeoutMs });
    const u = new URL(rawUrl);
    if (u.pathname.startsWith('/explore')) {
      return { statusCode: 200, headers: { 'content-type': 'text/html' }, body: '<div class="item"><a href="/book/1">书A</a></div>' };
    }
    if (u.pathname.startsWith('/search')) {
      return { statusCode: 200, headers: { 'content-type': 'text/html' }, body: '<div class="item"><a href="/book/1">书A</a></div>' };
    }
    if (u.pathname === '/book/1') {
      return { statusCode: 200, headers: { 'content-type': 'text/html' }, body: '<h1>书A</h1><div class="list"><a href="/ch/1">第1章</a></div>' };
    }
    if (u.pathname === '/ch/1') {
      return { statusCode: 200, headers: { 'content-type': 'text/html' }, body: '<div id="c">正文第一段</div>' };
    }
    return { statusCode: 200, headers: { 'content-type': 'text/html' }, body: 'ok' };
  };

  const reader = createReader({ store, sourcesDir: path.join(tmpDir, 'sources'), enabled: true, transport });
  try {
    const baseSrc = {
      schema: 'penguin.book.source/1',
      id: 'timeout-custom',
      name: '慢站源',
      type: 'text',
      baseUrl: 'https://slow.example.com',
      allowedHosts: ['slow.example.com'],
      timeoutMs: 30000,
      explore: { url: '{{baseUrl}}/explore', list: '@css:.item', name: '@css:a@text', detailUrl: '@css:a@href' },
      search: { url: '{{baseUrl}}/search?q={{key}}', list: '@css:.item', name: '@css:a@text', detailUrl: '@css:a@href' },
      detail: { name: '@css:h1@text', tocUrl: '{{detailUrl}}' },
      toc: { list: '@css:.list a', name: '@text', url: '@href' },
      content: { text: '@css:#c@text' },
    };

    const badRes = reader.importSources({ ...baseSrc, id: 'bad-to', timeoutMs: -5 });
    assert.equal(badRes.ok, false);
    assert.match(badRes.errors[0].error, /timeoutMs/);

    const badNan = reader.importSources({ ...baseSrc, id: 'bad-nan', timeoutMs: 'abc' });
    assert.equal(badNan.ok, false);

    const okImp = reader.importSources(baseSrc);
    assert.equal(okImp.ok, true);
    assert.equal(okImp.imported[0].timeoutMs, 30000);

    await reader.pingSource('timeout-custom');
    await reader.explore({ sourceId: 'timeout-custom', categoryId: '', page: 1 });
    await reader.search({ query: '书A', sourceIds: ['timeout-custom'], page: 1 });
    await reader.detail({ sourceId: 'timeout-custom', detailUrl: 'https://slow.example.com/book/1' });
    const shelfBook = reader.addToShelf({
      sourceId: 'timeout-custom',
      name: '书A',
      detailUrl: 'https://slow.example.com/book/1',
    });
    const tocRes = await reader.toc({ bookId: shelfBook.id, refresh: true });
    await reader.chapter({ bookId: shelfBook.id, chapterIndex: 0, chapterUrl: tocRes.chapters[0].url });

    assert.ok(seenTimeouts.length >= 6);
    assert.ok(seenTimeouts.every((x) => x.timeoutMs === 30000), '所有阶段必须透传源 timeoutMs=30000');

    // 未配置 timeoutMs 的默认书源回退为 15000ms
    seenTimeouts.length = 0;
    const defSrc = { ...baseSrc, id: 'timeout-default' };
    delete defSrc.timeoutMs;
    reader.importSources(defSrc);
    assert.equal(reader.listSources().find((s) => s.id === 'timeout-default').timeoutMs, undefined);
    await reader.pingSource('timeout-default');
    assert.equal(seenTimeouts[0].timeoutMs, 15000);
  } finally {
    reader.close();
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
