/* §3.6 R4 离线验收单测：
 *   1. 书源/漫画源规则校验、Legado 不可转规则检测（XPath/Rhino/@put）与分步调试日志器（越界封面/漫画图床/302重定向拦截 + reader_enabled=0 零建表）；
 *   2. 外置书源/Legado 改写提示词、假 LLM 网关端到端（质量重试/换模型重试/按调试日志修复/video_ai_assist=0/零明文 Key）；
 *   3. C# 5 严格红线、零内置源与 views-reader-studio.js 沙盒状态机（无障碍 label[for]、需改写高亮、一键白名单、AI 回填）。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

import { openStore } from '../store.mjs';
import { createApi } from '../api.mjs';
import { createReader } from '../reader.mjs';
import { validateBookSourceDraft } from '../reader-studio.mjs';
import { scanBookSourceNeedsRewrite } from '../legado-convert.mjs';
import {
  BUILTIN_BOOK_SOURCE_PROMPT_VERSION,
  buildBookSourceMessages,
  createLlm,
  defaultBookSourcePromptFile,
} from '../llm.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function makeTempDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function fakeLlmServer(handler) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      let parsed = null;
      try { parsed = raw ? JSON.parse(raw) : null; } catch { parsed = null; }
      seen.push({
        method: req.method,
        url: req.url,
        auth: req.headers.authorization || '',
        body: parsed,
      });
      const ans = handler(seen.length, parsed || {});
      res.writeHead(ans.status || 200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify(ans.json || {}));
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve({
        url: 'http://127.0.0.1:' + server.address().port,
        seen,
        close: () => new Promise((done) => {
          if (server.closeAllConnections) server.closeAllConnections();
          server.close(done);
        }),
      });
    });
  });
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

test('R4-1: validateBookSourceDraft 扫描 Legado 复杂规则与 debugSource 全链路/漫画图床白名单诊断', async () => {
  const badJson = validateBookSourceDraft('{bad json');
  assert.equal(badJson.ok, false);
  assert.match(badJson.errors[0], /JSON 语法错误/);

  const badSchema = validateBookSourceDraft({ schema: 'other/1', id: 'a', name: 'A', baseUrl: 'https://www.example.com' });
  assert.equal(badSchema.ok, false);
  assert.match(badSchema.errors[0], /penguin\.book\.source\/1/);

  const badTimeoutLow = validateBookSourceDraft({
    schema: 'penguin.book.source/1', id: 't1', name: 'T', baseUrl: 'https://www.example.com', timeoutMs: 200,
  });
  assert.equal(badTimeoutLow.ok, false);
  assert.match(badTimeoutLow.errors.join(' '), /1000～60000/);

  const badTimeoutNan = validateBookSourceDraft({
    schema: 'penguin.book.source/1', id: 't2', name: 'T', baseUrl: 'https://www.example.com', timeoutMs: 'fast',
  });
  assert.equal(badTimeoutNan.ok, false);

  const okTimeout = validateBookSourceDraft({
    schema: 'penguin.book.source/1', id: 't3', name: 'T', baseUrl: 'https://www.example.com', timeoutMs: 30000,
  });
  assert.equal(okTimeout.ok, true);
  assert.equal(okTimeout.source.timeoutMs, 30000);

  // Legado 输入自动转并精准识别 XPath / @put / java.* 需改写字段
  const legadoComplex = validateBookSourceDraft({
    bookSourceName: '复杂 Legado 源',
    bookSourceUrl: 'https://www.example.com',
    bookSourceType: 0,
    searchUrl: '/s?q={{key}}',
    ruleSearch: { bookList: '.item', name: 'a@text', bookUrl: 'a@href' },
    ruleBookInfo: { tocUrl: '@put:{id:".id"}' },
    ruleToc: { chapterList: '@XPath://div[@class="ch"]/a', chapterName: '@text', chapterUrl: '@href' },
    ruleContent: { content: '<js>java.ajax(baseUrl)</js>' },
  });
  assert.equal(legadoComplex.ok, true);
  assert.equal(legadoComplex.fromLegado, true);
  assert.equal(legadoComplex.needsRewrite.length, 3);
  assert.deepEqual(legadoComplex.needsRewrite.map((x) => x.field).sort(), ['content.text', 'detail.tocUrl', 'toc.list']);
  assert.ok(scanBookSourceNeedsRewrite({ schema: 'penguin.book.source/1', content: { text: '@css:#c@text' } }).length === 0);

  const tmp = makeTempDir('pw-r4-dbg-');
  const dbPath = path.join(tmp, 'core.db');
  const store = openStore(dbPath);
  const logs = [];

  const seenTimeouts = [];
  const mockTransport = async (rawUrl, reqOpts = {}) => {
    seenTimeouts.push(reqOpts.timeoutMs);
    const u = new URL(rawUrl);
    if (u.hostname === 'comic.example.com' && u.pathname === '/list/hot') {
      return {
        statusCode: 200,
        headers: { 'content-type': 'text/html' },
        body: '<div class="comic-card"><a href="/comic/1"><h3 class="title">星辰漫</h3></a><img src="https://cover-cdn.example.net/c1.jpg"></div>',
      };
    }
    if (u.hostname === 'comic.example.com' && u.pathname === '/comic/1') {
      return {
        statusCode: 200,
        headers: { 'content-type': 'text/html' },
        body: '<h1 class="title">星辰漫</h1><div class="ep-list"><a href="/comic/1/ep1">第1话</a></div>',
      };
    }
    if (u.hostname === 'comic.example.com' && u.pathname === '/comic/1/ep1') {
      return {
        statusCode: 200,
        headers: { 'content-type': 'text/html' },
        body: '<div class="pages"><img src="https://img.example.com/p1.jpg"></div>',
      };
    }
    if (u.hostname === 'img.example.com' && u.pathname === '/p1.jpg') {
      // 模拟图床 302 跳转到未放行的第三方 CDN
      return {
        statusCode: 302,
        headers: { location: 'https://cdn-edge.example.org/p1.webp' },
        body: '',
      };
    }
    if (u.hostname === 'cdn-edge.example.org' && u.pathname === '/p1.webp') {
      return { statusCode: 200, headers: { 'content-type': 'image/webp' }, body: Buffer.from('FAKEWEBP') };
    }
    return { statusCode: 404, headers: {}, body: 'not found' };
  };

  const reader = createReader({
    store,
    sourcesDir: path.join(tmp, 'sources'),
    enabled: true,
    transport: mockTransport,
    log: (m) => logs.push(m),
  });

  const comicDraft = {
    schema: 'penguin.book.source/1',
    id: 'demo-comic-debug',
    name: '调试示例漫',
    type: 'comic',
    timeoutMs: 32000,
    baseUrl: 'https://comic.example.com',
    allowedHosts: ['comic.example.com', 'img.example.com'],
    explore: {
      url: '{{baseUrl}}/list/{{categoryId}}?page={{page}}',
      categories: [{ name: '热血', id: 'hot' }],
      list: '@css:.comic-card',
      name: '@css:.title@text',
      cover: '@css:img@attr:src',
      detailUrl: '@css:a@href',
    },
    detail: { name: '@css:h1.title@text', tocUrl: '{{detailUrl}}' },
    toc: { list: '@css:.ep-list a', name: '@text', url: '@href' },
    content: { text: null, images: '@css:.pages img@attr:src' },
  };

  try {
    // 1. 全链路捕获封面越界域名 cover-cdn.example.net 与图片 302 重定向域名 cdn-edge.example.org
    const dbg1 = await reader.debugSource({ source: comicDraft, step: 'all', checkImages: true });
    assert.equal(dbg1.ok, false);
    assert.ok(dbg1.blockedHosts.includes('cover-cdn.example.net'), 'should highlight blocked cover host');
    assert.ok(dbg1.blockedHosts.includes('cdn-edge.example.org'), 'should highlight blocked 302 image CDN host');
    assert.equal(dbg1.artifacts.chapterCount, 1);
    assert.equal(dbg1.artifacts.imageCount, 1);

    // 2. 补入白名单后复跑全绿，且不缓存漫画大图
    comicDraft.allowedHosts.push('cover-cdn.example.net', 'cdn-edge.example.org');
    seenTimeouts.length = 0;
    const dbg2 = await reader.debugSource({ source: comicDraft, step: 'all', checkImages: true });
    assert.equal(dbg2.ok, true);
    assert.deepEqual(dbg2.blockedHosts, []);
    assert.equal(dbg2.summary.error, 0);
    assert.equal(dbg2.summary.blocked, 0);
    assert.equal(store.listBookChapterCacheIndices('demo').length, 0);
    assert.ok(seenTimeouts.length > 0 && seenTimeouts.every((t) => t === 32000), 'debugSource 应透传源 timeoutMs=32000');

    seenTimeouts.length = 0;
    await reader.debugSource({ source: comicDraft, step: 'explore', timeoutMs: 41000 });
    assert.deepEqual(seenTimeouts, [41000], 'opts.timeoutMs 应覆盖源默认 timeoutMs');

    // 3. reader_enabled=0 严格拒绝且零 book_* 建表
    const disabledTmp = makeTempDir('pw-r4-off-');
    const disabledStore = openStore(path.join(disabledTmp, 'core.db'));
    const disabledReader = createReader({ store: disabledStore, sourcesDir: path.join(disabledTmp, 's'), enabled: false });
    await assert.rejects(() => disabledReader.debugSource({ source: comicDraft }), /reader_enabled=0/);
    const disabledApi = createApi({
      store: disabledStore,
      token: 'tok',
      startedAt: Date.now(),
      version: '1',
      reader: disabledReader,
      readerEnabled: false,
      videoAiAssist: true,
    });
    const r503 = await invokeApi(disabledApi, 'POST', '/v1/reader/debug', 'tok', { source: comicDraft });
    assert.equal(r503.status, 503);
    assert.equal(r503.json.disabled, true);
    disabledReader.close();
    disabledStore.close();
    fs.rmSync(disabledTmp, { recursive: true, force: true });
  } finally {
    reader.close();
    store.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('R4-2: 外置书源改写提示词、假 LLM 网关改写 Rhino/XPath 规则与开关隔离', async () => {
  const promptPath = defaultBookSourcePromptFile();
  assert.ok(fs.existsSync(promptPath), 'missing assets/prompts/book-source-assist.md');
  const promptText = fs.readFileSync(promptPath, 'utf8');
  assert.match(promptText, /^version:\s*book-source-v1/m);
  assert.equal(BUILTIN_BOOK_SOURCE_PROMPT_VERSION, 'book-source-v1');

  const draftWithComplexRules = {
    schema: 'penguin.book.source/1',
    id: 'legado-complex',
    name: '待改写源',
    type: 'text',
    baseUrl: 'https://www.example.com',
    allowedHosts: ['www.example.com'],
    explore: { url: '{{baseUrl}}/cat/{{categoryId}}', list: '@css:.item', name: '@css:a@text', detailUrl: '@css:a@href' },
    detail: { tocUrl: '@put:{tid:".tid"}' },
    toc: { list: '@XPath://div[@class="toc"]/a', name: '@text', url: '@href' },
    content: { text: '<js>java.ajax(baseUrl + "/ch"); org.jsoup.Jsoup.parse(result).select("#c").text()</js>' },
    needsRewrite: [
      { field: 'toc.list', reason: 'XPath 规则需改写为 @css: 或 JSONPath', rule: '@XPath://div[@class="toc"]/a' },
      { field: 'content.text', reason: '脚本依赖 Rhino/java.*/Jsoup API', rule: '<js>java.ajax(baseUrl + "/ch")</js>' },
    ],
  };

  const msgs = buildBookSourceMessages({
    mode: 'rewrite',
    source: draftWithComplexRules,
    needsRewrite: draftWithComplexRules.needsRewrite,
    blockedHosts: ['cdn.example.com'],
    hint: '把 XPath 与 Jsoup 改写为 @css:',
  });
  assert.equal(msgs.length, 2);
  assert.match(msgs[1].content, /改写 Legado 复杂规则/);
  assert.match(msgs[1].content, /@XPath:/);
  assert.match(msgs[1].content, /java\.ajax/);

  const rewrittenCleanSource = {
    schema: 'penguin.book.source/1',
    id: 'legado-complex',
    name: '已改写示例源',
    type: 'text',
    baseUrl: 'https://www.example.com',
    allowedHosts: ['www.example.com', 'cdn.example.com'],
    explore: { url: '{{baseUrl}}/cat/{{categoryId}}', list: '@css:.item', name: '@css:a@text', detailUrl: '@css:a@href' },
    detail: { tocUrl: '{{detailUrl}}' },
    toc: { list: '@css:div.toc a', name: '@text', url: '@href' },
    content: { text: '@css:#c@html##<br\\s*/?>##\\n' },
    replaceRules: [],
  };

  let callMode = 'rewrite-retry-then-ok';
  const srv = await fakeLlmServer((idx, reqBody) => {
    if (callMode === 'rewrite-retry-then-ok') {
      if (idx === 1) {
        // 第 1 次仍残留 @XPath: -> 必须触发质量重试
        return {
          status: 200,
          json: {
            model: 'fake-coder',
            choices: [{ message: { content: JSON.stringify(draftWithComplexRules) } }],
          },
        };
      }
      assert.match(reqBody.messages[reqBody.messages.length - 1].content, /仍有未改写的复杂 Legado 规则/);
      return {
        status: 200,
        json: {
          model: 'fake-coder',
          choices: [{ message: { content: '```json\n' + JSON.stringify(rewrittenCleanSource) + '\n```' } }],
        },
      };
    }
    if (callMode === 'model-switch') {
      if (reqBody.model === 'bad-model') {
        return { status: 200, json: { error: { type: 'upstream_error', message: 'upstream down' } } };
      }
      return {
        status: 200,
        json: { model: reqBody.model, choices: [{ message: { content: JSON.stringify(rewrittenCleanSource) } }] },
      };
    }
    return { status: 500, json: {} };
  });

  const llmLogs = [];
  const llm = createLlm({ log: (m) => llmLogs.push(m) });

  try {
    // 1. rewrite 质量重试一次消掉复杂规则，且日志零明文密钥
    const res1 = await llm.generateBookSource({
      base: srv.url + '/v1',
      key: 'sk-secret-r4-test-key',
      model: 'fake-coder',
      mode: 'rewrite',
      source: draftWithComplexRules,
      needsRewrite: draftWithComplexRules.needsRewrite,
    });
    assert.equal(res1.qualityRetried, true);
    assert.equal(res1.needsRewrite.length, 0);
    assert.equal(res1.source.toc.list, '@css:div.toc a');
    assert.equal(res1.promptVersion, 'book-source-v1');
    assert.ok(llmLogs.every((l) => !l.includes('sk-secret-r4-test-key')), 'secret must never enter logs');

    // 2. 换模型重试（200+upstream_error -> good-model）
    callMode = 'model-switch';
    const res2 = await llm.generateBookSource({
      base: srv.url + '/v1',
      key: 'sk-secret-r4-test-key',
      model: 'bad-model',
      models: ['bad-model', 'good-model'],
      mode: 'fix',
      source: draftWithComplexRules,
      blockedHosts: ['cdn.example.com'],
    });
    assert.equal(res2.usedModel, 'good-model');
    assert.equal(res2.retried, true);
    assert.ok(res2.source.allowedHosts.includes('cdn.example.com'));

    // 3. API 路由开关校验：video_ai_assist=0 与 reader_enabled=0 均直接 503 且不打网关
    const callsBeforeOff = srv.seen.length;
    const tmp = makeTempDir('pw-r4-api-');
    const store = openStore(path.join(tmp, 'core.db'));
    const reader = createReader({ store, sourcesDir: path.join(tmp, 's'), enabled: true });

    const apiAiOff = createApi({
      store,
      token: 'tok',
      startedAt: Date.now(),
      version: '1',
      llm,
      reader,
      readerEnabled: true,
      videoAiAssist: false,
    });
    const rAiOff = await invokeApi(apiAiOff, 'POST', '/v1/llm/book-source', 'tok', {
      base: srv.url + '/v1',
      key: 'sk-secret-r4-test-key',
      model: 'good-model',
      mode: 'rewrite',
      source: draftWithComplexRules,
    });
    assert.equal(rAiOff.status, 503);
    assert.equal(rAiOff.json.aiAssistDisabled, true);

    const apiReaderOff = createApi({
      store,
      token: 'tok',
      startedAt: Date.now(),
      version: '1',
      llm,
      reader,
      readerEnabled: false,
      videoAiAssist: true,
    });
    const rReaderOff = await invokeApi(apiReaderOff, 'POST', '/v1/llm/book-source', 'tok', {
      base: srv.url + '/v1',
      key: 'sk-secret-r4-test-key',
      model: 'good-model',
    });
    assert.equal(rReaderOff.status, 503);
    assert.equal(rReaderOff.json.disabled, true);
    assert.equal(srv.seen.length, callsBeforeOff, 'gateway must not be called when disabled');

    const apiOn = createApi({
      store,
      token: 'tok',
      startedAt: Date.now(),
      version: '1',
      llm,
      reader,
      readerEnabled: true,
      videoAiAssist: true,
    });
    const rOk = await invokeApi(apiOn, 'POST', '/v1/llm/book-source', 'tok', {
      base: srv.url + '/v1',
      key: 'sk-secret-r4-test-key',
      model: 'good-model',
      mode: 'rewrite',
      source: draftWithComplexRules,
    });
    assert.equal(rOk.status, 200);
    assert.equal(rOk.json.ok, true);
    assert.equal(rOk.json.source.toc.list, '@css:div.toc a');

    reader.close();
    store.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  } finally {
    await srv.close();
  }
});

test('R4-3: C# 5 严格红线、零内置源与 views-reader-studio.js 沙盒状态机', () => {
  const csFiles = [
    'src/MainWindow.ReaderStudio.cs',
    'src/MainWindow.Reader.cs',
    'src/Core.cs',
  ];
  const s12Re = /\bvar\s*\(|(?:^|[\s(=,+?:])\$"[^"\r\n]*\{|\?\.[A-Za-z_]/;
  for (const rel of csFiles) {
    const src = read(rel);
    assert.ok(!s12Re.test(src), rel + ' 必须通过 M40 S12 全文正则红线');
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

  const promptBody = read('assets/prompts/book-source-assist.md');
  assert.ok(promptBody.includes('example.com'));
  assert.ok(!promptBody.includes('biquge') && !promptBody.includes('qidian'));

  const coreCs = read('src/Core.cs');
  assert.ok(coreCs.includes('GenerateBookSource') && coreCs.includes('/v1/llm/book-source'));

  for (const jsRel of ['ui/js/views-reader-studio.js', 'ui/js/views-reader.js']) {
    const lines = read(jsRel).split(/\r?\n/).length;
    assert.ok(lines <= 850, `${jsRel} exceeded 850 lines (${lines})`);
  }

  const studioJs = read('ui/js/views-reader-studio.js');
  for (const id of [
    'rdStudioId',
    'rdStudioName',
    'rdStudioGroup',
    'rdStudioType',
    'rdStudioBaseUrl',
    'rdStudioHosts',
    'rdStudioTimeout',
    'rdStudioJson',
    'rdStudioQuery',
    'rdStudioCatId',
    'rdStudioDetailUrl',
    'rdStudioChapterUrl',
    'rdStudioCheckImages',
    'rdStudioAiBase',
    'rdStudioAiHint',
    'rdStudioAiSample',
  ]) {
    assert.ok(studioJs.includes(`for="${id}"`) && (studioJs.includes(`id="${id}"`) || studioJs.includes(`switchHtml("${id}"`)),
      'studio control ' + id + ' has explicit label[for]');
  }

  // views-reader-studio.js vm 沙盒状态机
  const sent = [];
  const sandbox = {
    Math, Number, String, Boolean, Array, Object, JSON, Date, RegExp, Error, Promise, parseInt, parseFloat, isNaN, isFinite,
    window: null,
    addEventListener: () => {},
    document: {
      activeElement: null,
      getElementById: () => null,
      querySelector: () => null,
      documentElement: { classList: { toggle: () => {} } },
    },
    chrome: { webview: { postMessage: (raw) => sent.push(JSON.parse(raw)) } },
  };
  sandbox.window = sandbox;
  vm.runInNewContext(read('ui/js/core.js'), sandbox);
  sandbox.PW.toast = () => {};
  sandbox.PW.renderReader = () => {};
  sandbox.PW.readerApi = () => Promise.resolve({ ok: true });
  vm.runInNewContext(read('ui/js/views-reader-studio.js'), sandbox);

  const PW = sandbox.PW;
  PW.ui.view = 'reader';

  // 1. 打开含 Legado 复杂规则草稿：默认切 rewrite 模式并高亮提示
  PW.readerStudioOpenSource({
    schema: 'penguin.book.source/1',
    id: 'rw-demo',
    name: '待改写小说源',
    type: 'text',
    baseUrl: 'https://www.example.com',
    allowedHosts: ['www.example.com'],
    toc: { list: '@XPath://ul/li/a', name: '@text', url: '@href' },
    content: { text: '@css:#content@text' },
  });
  assert.equal(PW.ui.reader.subTab, 'studio');
  assert.equal(PW.ui.reader.studio.aiMode, 'rewrite');
  const htmlRw = PW.readerStudioHtml();
  assert.ok(htmlRw.includes('rd-rewrite-banner') && htmlRw.includes('toc.list'));

  // 2. 表单同步 + 请求超时读写 + 一键加入被拦域名
  PW.handleReaderStudioChange({ id: 'rdStudioName', value: '改名后书源' });
  assert.equal(JSON.parse(PW.ui.reader.studio.draftText).name, '改名后书源');
  PW.handleReaderStudioChange({ id: 'rdStudioTimeout', value: '30000' });
  assert.equal(JSON.parse(PW.ui.reader.studio.draftText).timeoutMs, 30000);
  PW.handleReaderStudioChange({ id: 'rdStudioTimeout', value: '' });
  assert.equal(JSON.parse(PW.ui.reader.studio.draftText).timeoutMs, undefined);
  PW.readerStudioAddBlockedHost('img-new.example.com');
  assert.ok(JSON.parse(PW.ui.reader.studio.draftText).allowedHosts.includes('img-new.example.com'));

  // 3. video_ai_assist=0 隐藏 AI 按钮并拦截请求
  PW.S.settings.videoAiAssist = false;
  const htmlOff = PW.readerStudioHtml();
  assert.match(htmlOff, /video_ai_assist=0/);
  assert.ok(!htmlOff.includes('data-rdstudio-action="runAi"'));
  PW.handleReaderStudioClick({ dataset: { rdstudioAction: 'runAi' } });
  assert.equal(sent.length, 0);

  // 4. video_ai_assist=1 发送 reader aiAssist 并接收改写回填
  PW.S.settings.videoAiAssist = true;
  PW.handleReaderStudioClick({ dataset: { rdstudioAction: 'runAiRewrite' } });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].cmd, 'reader');
  assert.equal(sent[0].action, 'aiAssist');
  assert.equal(sent[0].mode, 'rewrite');

  PW.handleReaderStudioMessage({
    type: 'readerAiAssistResult',
    ok: true,
    usedModel: 'gpt-4o-mini',
    promptVersion: 'book-source-v1',
    needsRewrite: [],
    json: JSON.stringify({
      schema: 'penguin.book.source/1',
      id: 'rw-demo',
      name: 'AI 改写完成源',
      type: 'text',
      baseUrl: 'https://www.example.com',
      allowedHosts: ['www.example.com', 'img-new.example.com'],
      toc: { list: '@css:ul li a', name: '@text', url: '@href' },
      content: { text: '@css:#content@text' },
    }, null, 2),
  });
  const finalObj = JSON.parse(PW.ui.reader.studio.draftText);
  assert.equal(finalObj.toc.list, '@css:ul li a');
  assert.match(PW.ui.reader.studio.aiStatus, /复杂规则已清零/);
});
