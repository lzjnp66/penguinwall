/* §3.5 V4 离线验收单测：
 *   - 源规则校验 & 分步调试日志器（validate/explore/search/detail/play/m3u8/danmaku/越界域名高亮/video_enabled=0）
 *   - 写/修源外置提示词与假 LLM 网关（生成/质量重试/换模型重试/按日志修复/video_ai_assist=0 禁用/零明文 Key）
 *   - C# 5 语法红线、零内置源红线与 views-video-studio.js 沙盒状态机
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
import { createVideo } from '../video.mjs';
import { validateVideoSourceDraft } from '../video-studio.mjs';
import {
  BUILTIN_VIDEO_SOURCE_PROMPT_VERSION,
  buildVideoSourceMessages,
  createLlm,
  defaultVideoSourcePromptFile,
  extractJsonObject,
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

test('V4-1: validateVideoSourceDraft 与 debugSource 全链路调试、越界域名拦截高亮与复跑通过', async () => {
  const badJson = validateVideoSourceDraft('{bad json');
  assert.equal(badJson.ok, false);
  assert.match(badJson.errors[0], /JSON 语法错误/);

  const badSchema = validateVideoSourceDraft({ schema: 'other/1', id: 'a', name: 'A', baseUrl: 'https://api.example.com' });
  assert.equal(badSchema.ok, false);
  assert.match(badSchema.errors[0], /penguin\.video\.source\/1/);

  const jsWarn = validateVideoSourceDraft({
    schema: 'penguin.video.source/1',
    id: 'warn-js',
    name: '告警测试',
    baseUrl: 'https://api.example.com',
    detail: { url: '{{baseUrl}}/d/{{detailId}}', lines: '@js: require("fs").readFileSync("x")' },
    play: { mode: 'direct' },
  });
  assert.equal(jsWarn.ok, true);
  assert.ok(jsWarn.warnings.some((w) => w.includes('沙箱禁止')));

  const tmp = makeTempDir('pw-v4-dbg-');
  const dbPath = path.join(tmp, 'core.db');
  const store = openStore(dbPath);
  const logs = [];

  const mockTransport = async (rawUrl) => {
    const u = new URL(rawUrl);
    if (u.hostname === 'api.example.com' && u.searchParams.get('ac') === 'list') {
      return {
        statusCode: 200,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          class: [{ type_id: '10', type_name: '科幻' }],
          list: [{ vod_id: 'v100', vod_name: '星际迷航', vod_pic: 'https://img.example.com/p.jpg', vod_remarks: 'HD' }],
        }),
      };
    }
    if (u.hostname === 'api.example.com' && u.searchParams.get('wd') === '星际') {
      return {
        statusCode: 200,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          list: [{ vod_id: 'v100', vod_name: '星际迷航', vod_pic: 'https://img.example.com/p.jpg', vod_remarks: 'HD' }],
        }),
      };
    }
    if (u.hostname === 'api.example.com' && u.searchParams.get('ids') === 'v100') {
      return {
        statusCode: 200,
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          list: [{
            vod_name: '星际迷航',
            vod_pic: 'https://img.example.com/p.jpg',
            vod_content: '<p>太空探索</p>',
            vod_play_from: '主线',
            vod_play_url: '第1集$https://cdn.example.com/v100/index.m3u8',
          }],
        }),
      };
    }
    if (u.hostname === 'cdn.example.com' && u.pathname.endsWith('index.m3u8')) {
      return {
        statusCode: 200,
        headers: { 'content-type': 'application/vnd.apple.mpegurl' },
        body: [
          '#EXTM3U',
          '#EXTINF:6.0,',
          'https://seg.blocked-cdn.example.net/part1.ts',
          '#EXT-X-ENDLIST',
        ].join('\n'),
      };
    }
    return { statusCode: 404, headers: {}, body: 'not found' };
  };

  const video = createVideo({
    store,
    sourcesDir: path.join(tmp, 'sources'),
    enabled: true,
    transport: mockTransport,
    log: (m) => logs.push(m),
  });

  const draft = {
    schema: 'penguin.video.source/1',
    id: 'demo-debug',
    name: '调试示例源',
    baseUrl: 'https://api.example.com',
    allowedHosts: ['api.example.com', 'cdn.example.com'],
    explore: {
      url: '{{baseUrl}}/api.php?ac=list',
      categories: '$.class[*]',
      categoryName: '$.type_name',
      categoryId: '$.type_id',
      list: '$.list[*]',
      name: '$.vod_name',
      cover: '$.vod_pic',
      remark: '$.vod_remarks',
      detailId: '$.vod_id',
    },
    search: {
      url: '{{baseUrl}}/api.php?ac=detail&wd={{key}}',
      list: '$.list[*]',
      name: '$.vod_name',
      cover: '$.vod_pic',
      remark: '$.vod_remarks',
      detailId: '$.vod_id',
    },
    detail: {
      url: '{{baseUrl}}/api.php?ac=detail&ids={{detailId}}',
      name: '$.list[0].vod_name',
      cover: '$.list[0].vod_pic',
      intro: '$.list[0].vod_content##<[^>]+>##',
      lines: '@js: result.list[0].vod_play_from.split("$$$")',
      episodes: '@js: result.list[0].vod_play_url.split("$$$").map(l => l.split("#").map(e => { const [n, u] = e.split("$"); return { name: n, url: u }; }))',
    },
    play: { mode: 'direct' },
  };

  try {
    // 1. 全链路跑通但发现封面域 img.example.com 与 m3u8 分片域 seg.blocked-cdn.example.net 被白名单拦下
    const dbg1 = await video.debugSource({ source: draft, step: 'all', query: '星际', checkStream: true });
    assert.equal(dbg1.ok, false);
    assert.ok(dbg1.blockedHosts.includes('img.example.com'), 'should collect blocked cover host');
    assert.ok(dbg1.blockedHosts.includes('seg.blocked-cdn.example.net'), 'should collect blocked m3u8 segment host');
    assert.ok(dbg1.logs.some((l) => l.level === 'blocked' && l.blockedHost === 'seg.blocked-cdn.example.net'));
    assert.equal(dbg1.artifacts.detailId, 'v100');
    assert.equal(dbg1.artifacts.episodeCount, 1);

    // 2. 补入白名单后复跑全绿
    draft.allowedHosts.push('img.example.com', 'seg.blocked-cdn.example.net');
    const dbg2 = await video.debugSource({ source: draft, step: 'all', query: '星际', checkStream: true });
    assert.equal(dbg2.ok, true);
    assert.deepEqual(dbg2.blockedHosts, []);
    assert.equal(dbg2.summary.error, 0);
    assert.equal(dbg2.summary.blocked, 0);

    // 3. video_enabled=0 时严格拒绝且零建表
    const disabledTmp = makeTempDir('pw-v4-off-');
    const disabledStore = openStore(path.join(disabledTmp, 'core.db'));
    const disabledVideo = createVideo({ store: disabledStore, sourcesDir: path.join(disabledTmp, 's'), enabled: false });
    await assert.rejects(() => disabledVideo.debugSource({ source: draft }), /video_enabled=0/);
    const disabledApi = createApi({
      store: disabledStore,
      token: 'tok',
      startedAt: Date.now(),
      version: '1',
      video: disabledVideo,
      videoEnabled: false,
      videoAiAssist: true,
    });
    const r503 = await invokeApi(disabledApi, 'POST', '/v1/video/debug', 'tok', { source: draft });
    assert.equal(r503.status, 503);
    assert.equal(r503.json.disabled, true);
    disabledVideo.close();
    disabledStore.close();
    fs.rmSync(disabledTmp, { recursive: true, force: true });
  } finally {
    video.close();
    store.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('V4-2: 写/修源外置提示词、假 LLM 网关端到端与 video_ai_assist=0 开关', async () => {
  const promptPath = defaultVideoSourcePromptFile();
  assert.ok(fs.existsSync(promptPath), 'missing assets/prompts/video-source-assist.md');
  const promptText = fs.readFileSync(promptPath, 'utf8');
  assert.match(promptText, /^version:\s*video-source-v1/m);

  const msgs = buildVideoSourceMessages({
    mode: 'fix',
    baseUrl: 'https://api.example.com',
    source: { schema: 'penguin.video.source/1', id: 's1', name: 'S1', baseUrl: 'https://api.example.com' },
    blockedHosts: ['cdn2.example.com'],
    debugLogs: [{ step: 'play', stage: 'm3u8-check', level: 'blocked', message: 'blocked', blockedHost: 'cdn2.example.com' }],
    hint: '把 cdn2.example.com 补进白名单',
  });
  assert.equal(msgs.length, 2);
  assert.match(msgs[1].content, /cdn2\.example\.com/);
  assert.match(msgs[1].content, /修复现有影视源/);

  assert.deepEqual(extractJsonObject('说明：\n```json\n{"schema":"penguin.video.source/1","id":"x"}\n```').id, 'x');

  const validSource = {
    schema: 'penguin.video.source/1',
    id: 'ai-demo',
    name: 'AI 生成示例源',
    baseUrl: 'https://api.example.com',
    allowedHosts: ['api.example.com', 'cdn2.example.com'],
    explore: { url: '{{baseUrl}}/list', list: '$.list[*]', name: '$.name', detailId: '$.id' },
    detail: { url: '{{baseUrl}}/d/{{detailId}}', lines: '$.lines', episodes: '$.eps' },
    play: { mode: 'direct' },
  };

  let callMode = 'quality-then-ok';
  const srv = await fakeLlmServer((idx, reqBody) => {
    if (callMode === 'quality-then-ok') {
      if (idx === 1) {
        return { status: 200, json: { choices: [{ message: { content: 'not valid json at all' } }] } };
      }
      assert.match(reqBody.messages[reqBody.messages.length - 1].content, /上次输出校验未通过/);
      return {
        status: 200,
        json: { model: 'fake-coder', choices: [{ message: { content: '```json\n' + JSON.stringify(validSource) + '\n```' } }] },
      };
    }
    if (callMode === 'model-switch') {
      if (reqBody.model === 'bad-model') {
        return { status: 200, json: { error: { type: 'upstream_error', message: 'upstream down' } } };
      }
      return {
        status: 200,
        json: { model: reqBody.model, choices: [{ message: { content: JSON.stringify(validSource) } }] },
      };
    }
    return { status: 500, json: {} };
  });

  const llmLogs = [];
  const llm = createLlm({ log: (m) => llmLogs.push(m) });

  try {
    // 1. 质量重试一次通过，且日志零明文密钥
    const res1 = await llm.generateVideoSource({
      base: srv.url + '/v1',
      key: 'sk-secret-v4-test-key',
      model: 'fake-coder',
      mode: 'generate',
      baseUrl: 'https://api.example.com',
    });
    assert.equal(res1.source.id, 'ai-demo');
    assert.equal(res1.qualityRetried, true);
    assert.equal(res1.promptVersion, 'video-source-v1');
    assert.ok(llmLogs.every((l) => !l.includes('sk-secret-v4-test-key')), 'secret must never enter logs');

    // 2. 上游返回 200+upstream_error 自动换模型重试成功
    callMode = 'model-switch';
    const res2 = await llm.generateVideoSource({
      base: srv.url + '/v1',
      key: 'sk-secret-v4-test-key',
      model: 'bad-model',
      models: ['bad-model', 'good-model'],
      mode: 'fix',
      source: { ...validSource, allowedHosts: ['api.example.com'] },
      blockedHosts: ['cdn2.example.com'],
    });
    assert.equal(res2.usedModel, 'good-model');
    assert.equal(res2.retried, true);
    assert.ok(res2.source.allowedHosts.includes('cdn2.example.com'));

    // 3. API 路由层校验 video_ai_assist=0 返回 503 且不发起网关请求
    const callsBeforeOff = srv.seen.length;
    const tmp = makeTempDir('pw-v4-api-');
    const store = openStore(path.join(tmp, 'core.db'));
    const video = createVideo({ store, sourcesDir: path.join(tmp, 's'), enabled: true });
    const apiOff = createApi({
      store,
      token: 'tok',
      startedAt: Date.now(),
      version: '1',
      llm,
      video,
      videoEnabled: true,
      videoAiAssist: false,
    });
    const offRes = await invokeApi(apiOff, 'POST', '/v1/llm/video-source', 'tok', {
      base: srv.url + '/v1',
      key: 'sk-secret-v4-test-key',
      model: 'good-model',
      mode: 'generate',
    });
    assert.equal(offRes.status, 503);
    assert.equal(offRes.json.aiAssistDisabled, true);
    assert.equal(srv.seen.length, callsBeforeOff, 'gateway must not be called when video_ai_assist=0');

    const apiOn = createApi({
      store,
      token: 'tok',
      startedAt: Date.now(),
      version: '1',
      llm,
      video,
      videoEnabled: true,
      videoAiAssist: true,
    });
    const onRes = await invokeApi(apiOn, 'POST', '/v1/llm/video-source', 'tok', {
      base: srv.url + '/v1',
      key: 'sk-secret-v4-test-key',
      model: 'good-model',
      mode: 'generate',
    });
    assert.equal(onRes.status, 200);
    assert.equal(onRes.json.ok, true);
    assert.equal(onRes.json.source.id, 'ai-demo');

    video.close();
    store.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  } finally {
    await srv.close();
  }
});

test('V4-3: C# 5 语法红线、零内置源与 views-video-studio.js 沙盒状态机', () => {
  const csFiles = [
    'src/MainWindow.VideoStudio.cs',
    'src/MainWindow.Video.cs',
    'src/Core.cs',
    'src/Engine.cs',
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
    assert.ok(!/UseShellExecute\s*=\s*true/i.test(src), rel + ' 严禁 UseShellExecute=true');
    assert.ok(!/\bMessageBox\.Show\b/.test(src), rel + ' 严禁裸 MessageBox.Show');
  }

  const promptBody = read('assets/prompts/video-source-assist.md');
  assert.ok(promptBody.includes('example.com'));
  assert.ok(!promptBody.includes('api.lzizy') && !promptBody.includes('heimuer'));

  const coreCs = read('src/Core.cs');
  assert.ok(coreCs.includes('VideoAiAssist') && coreCs.includes('--no-video-ai-assist') && coreCs.includes('/v1/llm/video-source'));

  const settingsJs = read('ui/js/views-settings.js');
  assert.ok(settingsJs.includes('setVideoAiAssist') && settingsJs.includes('videoAiAssist'));

  // views-video-studio.js vm 沙盒状态机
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
  sandbox.PW.renderVideo = () => {};
  vm.runInNewContext(read('ui/js/views-video-studio.js'), sandbox);

  const PW = sandbox.PW;
  PW.ui.view = 'video';
  PW.ui.video.subTab = 'studio';

  // 1. 编辑器与表单双向同步 + 一键补入白名单
  PW.videoStudioOpenSource({
    schema: 'penguin.video.source/1',
    id: 'studio-test',
    name: '测试源',
    baseUrl: 'https://api.example.com',
    allowedHosts: ['api.example.com'],
    play: { mode: 'direct' },
  });
  PW.handleVideoStudioChange({ id: 'vidStudioName', value: '改名后测试源' });
  const parsedAfterEdit = JSON.parse(PW.ui.video.studio.draftText);
  assert.equal(parsedAfterEdit.name, '改名后测试源');

  PW.addBlockedHostToDraft('cdn-new.example.com');
  const parsedAfterAllow = JSON.parse(PW.ui.video.studio.draftText);
  assert.ok(parsedAfterAllow.allowedHosts.includes('cdn-new.example.com'));

  // 2. videoAiAssist=false 时隐藏 AI 表单且拦截请求
  PW.S.settings.videoAiAssist = false;
  const htmlOff = PW.videoStudioHtml();
  assert.match(htmlOff, /video_ai_assist=0/);
  assert.ok(!htmlOff.includes('data-studio-action="runAi"'));
  PW.handleVideoStudioClick({ dataset: { studioAction: 'runAi' } });
  assert.equal(sent.length, 0);

  // 3. videoAiAssist=true 时可发 aiAssist 请求并接收结果回填草稿
  PW.S.settings.videoAiAssist = true;
  PW.ui.video.studio.aiBaseUrl = 'https://api.example.com';
  const htmlOn = PW.videoStudioHtml();
  assert.ok(htmlOn.includes('data-studio-action="runAi"'));
  PW.handleVideoStudioClick({ dataset: { studioAction: 'runAi' } });
  assert.equal(sent.length, 1);
  assert.equal(sent[0].cmd, 'video');
  assert.equal(sent[0].action, 'aiAssist');

  PW.handleVideoStudioMessage({
    type: 'videoAiAssistResult',
    ok: true,
    usedModel: 'gpt-4o-mini',
    promptVersion: 'video-source-v1',
    json: JSON.stringify({
      schema: 'penguin.video.source/1',
      id: 'ai-filled',
      name: 'AI 回填源',
      baseUrl: 'https://api.example.com',
      allowedHosts: ['api.example.com'],
      play: { mode: 'direct' },
    }, null, 2),
  });
  assert.equal(JSON.parse(PW.ui.video.studio.draftText).id, 'ai-filled');
});
