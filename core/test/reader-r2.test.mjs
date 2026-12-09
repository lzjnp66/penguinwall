/* §3.6 R2 离线单测（零 socket，沙盒可跑）：
 *   1. 漫画章节拉取、图床防盗链代理、静态 allowedHosts 入口与 302 越界拦截、no-store、零大图缓存；
 *   2. 本地 PDF 魔数校验（拒伪造文件）、/v1/reader/local-pdf 鉴权/拒任意路径/200/Range 206；
 *   3. 自定义 HTTP TTS 代理空地址拒发（400）、模板渲染、白名单放行与 302 越界拦截（403）；
 *   4. C# 5 严格红线、build.cmd System.Speech.dll 引用、零进程内 ShellExecute 与前端设置/舞台沙盒校验。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { openStore } from '../store.mjs';
import { createReader } from '../reader.mjs';
import { extractHttpTtsAllowedHosts, renderTtsHttpUrl } from '../reader-proxy.mjs';
import { inspectLocalBook, readLocalChapter } from '../reader-local.mjs';
import { createApi } from '../api.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function makeMockStreamRes() {
  const pt = new PassThrough();
  const chunks = [];
  const res = pt;
  res.statusCode = 0;
  res.headers = {};
  res.setHeader = (k, v) => { res.headers[String(k).toLowerCase()] = String(v); };
  res.writeHead = (status, hdrs) => {
    res.statusCode = status;
    if (hdrs) {
      for (const [k, v] of Object.entries(hdrs)) {
        res.headers[String(k).toLowerCase()] = String(v);
      }
    }
  };
  pt.on('data', (c) => chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c)));
  res.getBuffer = () => Buffer.concat(chunks);
  res.getText = () => res.getBuffer().toString('utf8');
  res.json = () => {
    const txt = res.getText();
    return txt ? JSON.parse(txt) : null;
  };
  return res;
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

test('R2-1: 漫画章节与图片代理白名单/头隔离/302越界拦截/no-store/禁缓存大图', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-r2-comic-'));
  const store = openStore(':memory:');
  const comicSample = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/samples/example-comic-source.json'), 'utf8'));
  const comicSrc = {
    ...comicSample,
    id: 'comic-r2',
    name: '漫画R2源',
    timeoutMs: 28000,
    baseUrl: 'https://comic.r2.test',
    allowedHosts: ['comic.r2.test', 'cdn.r2.test'],
    headers: { Referer: 'https://comic.r2.test/vip', 'X-Comic-Key': 'secret-hdr' },
  };

  const seenImgHeaders = [];
  const seenImgTimeouts = [];
  const fakePng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
  const transport = async (targetUrl, opts = {}) => {
    const u = new URL(targetUrl);
    if (u.hostname === 'comic.r2.test' && u.pathname === '/ch/1') {
      return {
        statusCode: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
        body: '<div class="comic-pages">'
          + '<img src="https://cdn.r2.test/p1.png">'
          + '<img src="https://cdn.r2.test/redir-evil.png">'
          + '<img src="https://evil.cdn.test/p3.png">'
          + '</div>',
      };
    }
    if (u.hostname === 'cdn.r2.test' && u.pathname === '/p1.png') {
      seenImgHeaders.push(opts.headers || {});
      seenImgTimeouts.push(opts.timeoutMs);
      return {
        statusCode: 200,
        headers: { 'content-type': 'image/png', 'cache-control': 'public, max-age=86400' },
        body: fakePng,
      };
    }
    if (u.hostname === 'cdn.r2.test' && u.pathname === '/redir-evil.png') {
      return {
        statusCode: 302,
        headers: { location: 'https://evil.redirect.test/hack.png' },
        body: '',
      };
    }
    return { statusCode: 404, headers: {}, body: '' };
  };

  try {
    const reader = createReader({ store, sourcesDir: tmpDir, enabled: true, transport });
    reader.importSources(comicSrc);
    const shelfRes = reader.addToShelf({
      sourceId: 'comic-r2',
      bookType: 'comic',
      detailUrl: 'https://comic.r2.test/book/1',
      name: '星海漫画',
    });

    const chRes = await reader.chapter({
      bookId: shelfRes.id,
      sourceId: 'comic-r2',
      chapterIndex: 0,
      chapterUrl: 'https://comic.r2.test/ch/1',
    });
    assert.equal(chRes.bookType, 'comic');
    assert.equal(chRes.images.length, 3);
    assert.equal(chRes.comicPages.length, 3);
    assert.ok(chRes.comicPages[0].proxyPath.includes('/v1/reader/image?'));
    assert.equal(chRes.comicPages[0].blockedHost, '');
    assert.equal(chRes.comicPages[2].blockedHost, 'evil.cdn.test');
    assert.equal(chRes.comicPages[2].proxyPath, '');
    assert.deepEqual(chRes.blockedHosts, ['evil.cdn.test']);

    // 严禁写入 book_chapter_cache
    assert.deepEqual(store.listBookChapterCacheIndices(shelfRes.id), []);

    const api = createApi({
      store,
      token: 'tok',
      startedAt: Date.now(),
      version: 'test/1',
      reader,
      readerEnabled: true,
    });

    // 1. 允许域图片：走代理、补源头、URL 不带机密头、强制 no-store
    const rOk = makeMockStreamRes();
    await api(makeMockReq('GET', chRes.comicPages[0].proxyPath + '&token=tok'), rOk);
    assert.equal(rOk.statusCode, 200);
    assert.equal(rOk.headers['content-type'], 'image/png');
    assert.equal(rOk.headers['cache-control'], 'no-store');
    assert.deepEqual(rOk.getBuffer(), fakePng);
    assert.equal(seenImgHeaders[0].referer, 'https://comic.r2.test/vip');
    assert.equal(seenImgHeaders[0]['x-comic-key'], 'secret-hdr');
    assert.equal(seenImgTimeouts[0], 28000, '图床代理应透传漫画源 timeoutMs');
    assert.ok(!chRes.comicPages[0].proxyPath.includes('secret-hdr'));

    // 2. 入口越界图片：直接 403
    const rBlocked = makeMockStreamRes();
    await api(makeMockReq('GET', `/v1/reader/image?token=tok&sourceId=comic-r2&url=${encodeURIComponent('https://evil.cdn.test/p3.png')}`), rBlocked);
    assert.equal(rBlocked.statusCode, 403);
    assert.equal(rBlocked.json().blockedHost, 'evil.cdn.test');

    // 3. 302 跳转越界：拦截 403
    const rRedir = makeMockStreamRes();
    await api(makeMockReq('GET', chRes.comicPages[1].proxyPath + '&token=tok'), rRedir);
    assert.equal(rRedir.statusCode, 403);
    assert.equal(rRedir.json().blockedHost, 'evil.redirect.test');
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('R2-2: 本地 PDF 魔数校验与 /v1/reader/local-pdf 鉴权/Range 206/拒任意路径', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-r2-pdf-'));
  const store = openStore(':memory:');
  const fakePdfPath = path.join(tmpDir, 'fake.pdf');
  const validPdfPath = path.join(tmpDir, 'sample.pdf');
  const pdfContent = Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n', 'latin1');
  fs.writeFileSync(fakePdfPath, 'NOT_A_PDF_HEADER', 'utf8');
  fs.writeFileSync(validPdfPath, pdfContent);

  try {
    assert.throws(() => inspectLocalBook(fakePdfPath), /%PDF-/);
    const info = inspectLocalBook(validPdfPath);
    assert.equal(info.format, 'pdf');
    assert.equal(info.sizeBytes, pdfContent.length);

    const chLocal = readLocalChapter(validPdfPath, 0);
    assert.equal(chLocal.format, 'pdf');
    assert.equal(chLocal.pdfPath, validPdfPath);

    const reader = createReader({ store, sourcesDir: path.join(tmpDir, 'src'), enabled: true });
    const imp = reader.importLocalBook(validPdfPath);
    assert.equal(imp.book.bookType, 'pdf');
    assert.equal(imp.book.format, 'pdf');

    const ch = await reader.chapter({ bookId: imp.id, chapterIndex: 0 });
    assert.equal(ch.bookType, 'pdf');
    assert.equal(ch.pdfUrl, `/v1/reader/local-pdf?bookId=${encodeURIComponent(imp.id)}`);

    const api = createApi({
      store,
      token: 'tok',
      startedAt: Date.now(),
      version: 'test/1',
      reader,
      readerEnabled: true,
    });

    // 无效 token -> 401
    const rUnauth = makeMockStreamRes();
    await api(makeMockReq('GET', `${ch.pdfUrl}&token=bad`), rUnauth);
    assert.equal(rUnauth.statusCode, 401);

    // 传入未入库 bookId 或伪造任意路径 -> 404
    const rEvil = makeMockStreamRes();
    await api(makeMockReq('GET', `/v1/reader/local-pdf?token=tok&bookId=${encodeURIComponent(validPdfPath)}`), rEvil);
    assert.equal(rEvil.statusCode, 404);

    // 完整 200 OK
    const rFull = makeMockStreamRes();
    await api(makeMockReq('GET', `${ch.pdfUrl}&token=tok`), rFull);
    assert.equal(rFull.statusCode, 200);
    assert.equal(rFull.headers['content-type'], 'application/pdf');
    assert.equal(rFull.headers['accept-ranges'], 'bytes');
    assert.deepEqual(rFull.getBuffer(), pdfContent);

    // Range 206 Partial Content
    const rPart = makeMockStreamRes();
    await api(makeMockReq('GET', `${ch.pdfUrl}&token=tok`, { range: 'bytes=0-8' }), rPart);
    assert.equal(rPart.statusCode, 206);
    assert.equal(rPart.headers['content-range'], `bytes 0-8/${pdfContent.length}`);
    assert.equal(rPart.getText(), '%PDF-1.4\n');
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('R2-3: 自定义 HTTP TTS 代理空地址拒发(400)、模板渲染、白名单放行与302越界拦截(403)', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-r2-tts-'));
  const store = openStore(':memory:');

  assert.deepEqual(extractHttpTtsAllowedHosts('http://127.0.0.1:8080/tts?text={{text}}'), ['127.0.0.1']);
  assert.deepEqual(extractHttpTtsAllowedHosts('ftp://bad.host/tts'), []);
  assert.equal(
    renderTtsHttpUrl('http://127.0.0.1:8080/tts?text={{text}}&rate={{rate}}', { text: '你好世界', rate: 2 }),
    'http://127.0.0.1:8080/tts?text=%E4%BD%A0%E5%A5%BD%E4%B8%96%E7%95%8C&rate=2'
  );
  assert.equal(
    renderTtsHttpUrl('http://127.0.0.1:8080/tts', { text: '测试' }),
    'http://127.0.0.1:8080/tts?text=%E6%B5%8B%E8%AF%95'
  );

  try {
    // 1. 未配置 HTTP TTS 时：status 标 false，speak 拒发 400
    const readerOff = createReader({ store, sourcesDir: tmpDir, enabled: true, ttsHttpUrl: '' });
    const apiOff = createApi({
      store, token: 'tok', startedAt: Date.now(), version: 'test/1', reader: readerOff, readerEnabled: true,
    });
    const stOff = makeMockStreamRes();
    await apiOff(makeMockReq('GET', '/v1/reader/status?token=tok'), stOff);
    assert.equal(stOff.json().ttsHttpConfigured, false);

    const spOff = makeMockStreamRes();
    await apiOff(makeMockReq('POST', '/v1/reader/tts/speak?token=tok', {}, { text: '测试' }), spOff);
    assert.equal(spOff.statusCode, 400);
    assert.equal(spOff.json().ttsDisabled, true);

    // 2. 配置后：放行同主机，302 越界拦截 403
    const fakeAudio = Buffer.from('ID3-MOCK-MP3');
    const transport = async (targetUrl) => {
      const u = new URL(targetUrl);
      if (u.hostname === 'tts.local.test' && u.pathname === '/speak') {
        if (u.searchParams.get('text') === 'redir') {
          return { statusCode: 302, headers: { location: 'https://evil.tts.test/leak.mp3' }, body: '' };
        }
        return { statusCode: 200, headers: { 'content-type': 'audio/mpeg' }, body: fakeAudio };
      }
      return { statusCode: 404, headers: {}, body: '' };
    };
    const readerOn = createReader({
      store,
      sourcesDir: tmpDir,
      enabled: true,
      ttsHttpUrl: 'https://tts.local.test/speak?text={{text}}&rate={{rate}}',
      transport,
    });
    const apiOn = createApi({
      store, token: 'tok', startedAt: Date.now(), version: 'test/1', reader: readerOn, readerEnabled: true,
    });

    const stOn = makeMockStreamRes();
    await apiOn(makeMockReq('GET', '/v1/reader/status?token=tok'), stOn);
    assert.equal(stOn.json().ttsHttpConfigured, true);

    const spOk = makeMockStreamRes();
    await apiOn(makeMockReq('POST', '/v1/reader/tts/speak?token=tok', {}, { text: '第一章', rate: 1 }), spOk);
    assert.equal(spOk.statusCode, 200);
    assert.equal(spOk.headers['content-type'], 'audio/mpeg');
    assert.deepEqual(spOk.getBuffer(), fakeAudio);

    const spBlocked = makeMockStreamRes();
    await apiOn(makeMockReq('POST', '/v1/reader/tts/speak?token=tok', {}, { text: 'redir' }), spBlocked);
    assert.equal(spBlocked.statusCode, 403);
    assert.equal(spBlocked.json().blockedHost, 'evil.tts.test');
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('R2-4: C# 5 红线、build.cmd System.Speech 引用、零 ShellExecute 与示例源零真实域名', () => {
  const buildCmd = fs.readFileSync(path.join(ROOT, 'build.cmd'), 'utf8');
  assert.ok(buildCmd.includes('System.Speech.dll'), 'build.cmd 必须引用 System.Speech.dll');

  const comicSample = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/samples/example-comic-source.json'), 'utf8'));
  assert.equal(comicSample.type, 'comic');
  assert.ok(comicSample.baseUrl.includes('example.com'));

  for (const rel of ['src/ReaderAudioPolicy.cs', 'src/ReaderTts.cs', 'src/MainWindow.Reader.cs', 'src/Music.cs']) {
    const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const stripped = raw
      .replace(/\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/"(?:\\.|[^"\\])*"/g, '""');
    assert.ok(!/\$""/.test(stripped), `${rel} 不得含 C# 6 字符串插值`);
    assert.ok(!/\?\./.test(stripped), `${rel} 不得含 ?. 空条件运算符`);
    assert.ok(!/\bout\s+var\b/.test(stripped), `${rel} 不得含 out var`);
    assert.ok(!/UseShellExecute\s*=\s*true/i.test(raw), `${rel} 严禁 UseShellExecute=true`);
    assert.ok(!/ShellExecute/i.test(raw), `${rel} 严禁 ShellExecute`);
  }
});

test('R2-5: 前端漫画视图、PDF 舞台、听书条与设置页 label[for] 沙盒校验', () => {
  const indexHtml = fs.readFileSync(path.join(ROOT, 'ui/index.html'), 'utf8');
  const scriptRefs = Array.from(indexHtml.matchAll(/<script\s+src="([^"]+)"><\/script>/g)).map((m) => m[1]);
  const elements = new Map();
  const makeEl = (id = '') => ({
    id, innerHTML: '', textContent: '', value: '', checked: false, hidden: false, disabled: false,
    dataset: {}, style: { setProperty: () => {}, removeProperty: () => {}, display: '' },
    classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
    setAttribute: () => {}, getAttribute: () => null, addEventListener: () => {},
    closest: () => null, querySelector: () => makeEl('qs'), querySelectorAll: () => [],
    getBoundingClientRect: () => ({ width: 400, height: 225, top: 700, bottom: 772, left: 0, right: 400 }),
  });
  const getEl = (id) => {
    if (!elements.has(id)) elements.set(id, makeEl(id));
    return elements.get(id);
  };
  let hostListener = null;
  const sandbox = {
    Math, Number, String, Boolean, Array, Object, JSON, Date, RegExp, Error, parseInt, parseFloat, isNaN,
    URLSearchParams, encodeURIComponent, decodeURIComponent, CSS: { escape: (s) => String(s) },
    performance: { now: () => 1000 }, setTimeout: () => 1, clearTimeout: () => {}, setInterval: () => 1, clearInterval: () => {},
    requestAnimationFrame: () => 0, cancelAnimationFrame: () => {},
    document: {
      hidden: false, documentElement: makeEl('html'), body: makeEl('body'), activeElement: null, title: '',
      getElementById: getEl, querySelector: () => makeEl('qs'), querySelectorAll: () => [],
      createElement: (t) => makeEl(t), addEventListener: () => {},
    },
    location: { search: '' }, matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    Image: function () { return {}; }, innerHeight: 860,
    chrome: { webview: { postMessage: () => {}, addEventListener: (_e, fn) => { hostListener = fn; } } },
    addEventListener: () => {},
  };
  sandbox.window = sandbox;
  const ctx = vm.createContext(sandbox);
  for (const rel of scriptRefs) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'ui', rel), 'utf8'), ctx, { filename: rel });
  }
  const sample = sandbox.PW.mockState();
  sample.core = { ready: true, baseUrl: 'http://127.0.0.1:4899', token: 'tok' };
  sample.settings.readerTtsEngine = 'sapi';
  sample.settings.readerMusicMode = 'duck';
  sample.settings.readerDuckVolume = 25;
  hostListener({ data: Object.assign({ type: 'state' }, sample) });

  // 设置页检查 label[for] 与新控件
  sandbox.PW.ui.view = 'settings';
  sandbox.PW.renderAll();
  const settingsHtml = getEl('content').innerHTML;
  for (const id of ['setReaderEnabled', 'setReaderCacheChapters', 'setReaderTtsEngine', 'setReaderTtsHttp', 'setReaderMusicMode', 'setReaderDuckVolume', 'setReaderTtsRate']) {
    assert.ok(settingsHtml.includes(`for="${id}"`), `设置页缺少显式 label[for=${id}]`);
    assert.ok(settingsHtml.includes(`id="${id}"`), `设置页缺少控件 id=${id}`);
  }

  // 漫画阅读舞台
  const rd = sandbox.PW.ui.reader;
  rd.initialized = true;
  rd.subTab = 'read';
  rd.book = { id: 'c1', kind: 'online', bookType: 'comic', name: '测试漫画', sourceId: 'comic-r2' };
  rd.chapters = [{ index: 0, title: '第一话' }];
  rd.chapterData = {
    bookType: 'comic',
    comicPages: [
      { index: 0, url: 'https://cdn.r2.test/1.png', proxyPath: '/v1/reader/image?sourceId=comic-r2&url=x', blockedHost: '' },
      { index: 1, url: 'https://evil.test/2.png', proxyPath: '', blockedHost: 'evil.test', blockedReason: '越界' },
    ],
    blockedHosts: ['evil.test'],
  };
  sandbox.PW.ui.view = 'reader';
  sandbox.PW.renderAll();
  const comicHtml = getEl('content').innerHTML;
  assert.ok(comicHtml.includes('rd-comic-stage'));
  assert.ok(comicHtml.includes('evil.test'));

  // PDF 舞台
  rd.book = { id: 'p1', kind: 'local', bookType: 'pdf', format: 'pdf', name: '测试PDF', localPath: 'D:\\test.pdf' };
  rd.chapterData = { bookType: 'pdf', format: 'pdf', pdfUrl: '/v1/reader/local-pdf?bookId=p1', sizeBytes: 2048 };
  sandbox.PW.renderAll();
  const pdfHtml = getEl('content').innerHTML;
  assert.ok(pdfHtml.includes('rd-pdf-frame'));
  assert.ok(pdfHtml.includes('/v1/reader/local-pdf?bookId=p1'));

  // 听书条
  rd.book = { id: 't1', kind: 'local', bookType: 'text', format: 'txt', name: '测试小说' };
  rd.chapterData = { bookType: 'text', format: 'txt', content: '第一段正文\n第二段正文' };
  rd.tts.open = true;
  sandbox.PW.renderAll();
  const ttsHtml = getEl('content').innerHTML;
  assert.ok(ttsHtml.includes('rd-tts-bar'));
  assert.ok(ttsHtml.includes('data-rd-para="0"'));
});
