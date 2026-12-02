/* §3.1 内测体验优化离线单测（不监听真实端口、不启动 exe、零 token）。
 * Run with: node --test core/test/s31-experience.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import vm from 'node:vm';
import { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import {
  COMPACT_SKELETON,
  COMPACT_REFERENCE_CHARS,
  compactReference,
  buildMessages,
  estimateCost,
  checkScript,
} from '../llm.mjs';
import { createMood } from '../mood.mjs';
import { buildMoodTemplateScript, createMoodTemplate } from '../mood-template.mjs';
import { createApi } from '../api.mjs';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function sampleDoc(wordByWord = true) {
  return {
    schema: 'lyra.lyric.v1',
    offsetMs: 0,
    source: { providerId: 'wy', format: wordByWord ? 'yrc' : 'lrc', wordByWord },
    lines: [
      {
        text: '雨落在夜空里',
        start: 1,
        end: 5,
        translation: 'Rain falls in the night sky',
        words: [
          { text: '雨', start: 1, end: 1.6 },
          { text: '落', start: 1.6, end: 2.3 },
          { text: '在', start: 2.3, end: 3.0 },
          { text: '夜', start: 3.0, end: 3.7 },
          { text: '空', start: 3.7, end: 4.3 },
          { text: '里', start: 4.3, end: 5.0 },
        ],
      },
      {
        text: '奔跑向自由的风',
        start: 6,
        end: 10,
        words: [
          { text: '奔', start: 6, end: 6.6 },
          { text: '跑', start: 6.6, end: 7.2 },
          { text: '向', start: 7.2, end: 7.8 },
          { text: '自', start: 7.8, end: 8.5 },
          { text: '由', start: 8.5, end: 9.2 },
          { text: '的', start: 9.2, end: 9.6 },
          { text: '风', start: 9.6, end: 10.0 },
        ],
      },
    ],
  };
}

test('§13.9: 模板与内置渲染器语法合法、保留契约/动效门与可见度调优', () => {
  const tpl = read('assets/lyric/layer-template.js');
  const builtin = read('assets/lyric/lyric-layer.js');
  const prompt = read('assets/prompts/lyric-animation.md');

  assert.deepEqual(checkScript(tpl), []);
  assert.deepEqual(checkScript(builtin), []);
  assert.match(tpl, /if\s*\(!motionOn\(\)\)\s*return;/);
  assert.match(tpl, /strokeRect/);
  assert.match(tpl, /stepAndDrawSparks/);
  assert.match(tpl, /quadraticCurveTo/);
  assert.match(builtin, /strokeRect/);
  assert.ok(prompt.startsWith('version: animation-v3'), '保持 version: animation-v3 版本头');
  assert.match(prompt, /粒子与线条可见度/);
  assert.match(prompt, /2–3\.5px/);
});

test('§13.10: compactReference 精简内置骨架与自定义注释，且默认不破坏旧 buildMessages', () => {
  const tpl = read('assets/lyric/layer-template.js');
  const compactedBuiltin = compactReference(tpl, 'layer-template.js', true);
  assert.equal(compactedBuiltin, COMPACT_SKELETON);
  assert.ok(compactedBuiltin.length < 3000, '内置骨架显著短于完整模板');

  const customWithComments = [
    '// STYLE: 星尘粒子',
    '/* 多行说明注释',
    '   占很长篇幅 */',
    '// 普通注释行',
    'window.penguinLyric = { setDoc: function(){}, setClock: function(){}, position: function(){return 0;}, hasDoc: function(){return false;} };',
  ].join('\n');
  const compactedCustom = compactReference(customWithComments, 'my-layer.js', false);
  assert.ok(compactedCustom.includes('// STYLE: 星尘粒子'));
  assert.ok(!compactedCustom.includes('多行说明注释'));
  assert.ok(!compactedCustom.includes('普通注释行'));
  assert.ok(compactedCustom.length <= COMPACT_REFERENCE_CHARS + 50);

  const fullMsgs = buildMessages({
    song: { name: '海阔天空', singer: 'Beyond' },
    lyrics: sampleDoc(),
    reference: tpl,
    referenceName: 'layer-template.js',
  });
  const compactMsgs = buildMessages({
    song: { name: '海阔天空', singer: 'Beyond' },
    lyrics: sampleDoc(),
    reference: tpl,
    referenceName: 'layer-template.js',
    compactRef: true,
    referenceIsBuiltin: true,
  });
  assert.ok(fullMsgs[1].content.includes('/* 企鹅壁纸'));
  assert.ok(!compactMsgs[1].content.includes('/* 企鹅壁纸'));
  assert.ok(compactMsgs[1].content.length < fullMsgs[1].content.length * 0.45);
});

test('§13.10: estimateCost 正确反映缓存、轻量分档、精简参考与零 token 模板', () => {
  const full = estimateCost({
    lyrics: sampleDoc(),
    referenceChars: 25500,
    compactRef: false,
    moodPass: true,
    hasCachedMood: false,
    model: 'main-model',
    moodModel: 'main-model',
  });
  const optimized = estimateCost({
    lyrics: sampleDoc(),
    referenceChars: 25500,
    compactRef: true,
    referenceIsBuiltin: true,
    moodPass: true,
    hasCachedMood: true,
    model: 'main-model',
    moodModel: 'fast-model',
  });
  assert.equal(full.templateTokens, 0);
  assert.equal(optimized.templateTokens, 0);
  assert.ok(optimized.compactSavedTokens > 5000);
  assert.equal(optimized.pass1In, 0);
  assert.equal(optimized.pass1Out, 0);
  assert.equal(optimized.pass1Tiered, true);
  assert.ok(optimized.totalIn < full.totalIn);
});

test('§13.10: mood-template 零 token 生成可通过 checkScript 并遵守 wordByWord 与 motionOn', async () => {
  const tpl = createMoodTemplate({ log: () => {} });
  const result = await tpl.generate({
    song: { name: '夜雨', singer: '企鹅' },
    lyrics: sampleDoc(false),
    trackKey: 'wy:123',
  });
  assert.equal(result.usage.total_tokens, 0);
  assert.equal(result.model, 'mood-template');
  assert.equal(result.promptVersion, 'mood-template-v1');
  assert.match(result.script, /^\/\/ MOOD: /);
  assert.deepEqual(checkScript(result.script), []);

  // 验证脚本在最小浏览器桩下可执行并正确响应 wordByWord=false / motion=0 / 空文档停表
  const ctx = {
    window: null,
    document: {
      readyState: 'complete',
      body: { appendChild: () => {} },
      documentElement: { appendChild: () => {} },
      createElement: () => ({
        id: '',
        style: {},
        setAttribute: () => {},
        getContext: () => ({
          setTransform: () => {},
          clearRect: () => {},
          save: () => {},
          restore: () => {},
          beginPath: () => {},
          moveTo: () => {},
          lineTo: () => {},
          arc: () => {},
          fill: () => {},
          stroke: () => {},
          rect: () => {},
          clip: () => {},
          fillRect: () => {},
          strokeRect: () => {},
          translate: () => {},
          scale: () => {},
          fillText: () => {},
          measureText: (s) => ({ width: String(s || '').length * 20 }),
          createLinearGradient: () => ({ addColorStop: () => {} }),
        }),
      }),
    },
    innerWidth: 1280,
    innerHeight: 720,
    devicePixelRatio: 1.25,
    addEventListener: () => {},
    requestAnimationFrame: () => 1,
    setInterval: () => 1,
    performance: { now: () => 1000 },
  };
  ctx.window = ctx;
  ctx.chrome = { webview: { addEventListener: () => {}, postMessage: () => {} } };
  vm.runInNewContext(result.script, ctx);

  assert.equal(ctx.penguinLyric.version, 'penguin.lyric/1');
  assert.equal(ctx.penguinLyric.hasDoc(), false);
  ctx.penguinLyric.setDoc(sampleDoc(false));
  assert.equal(ctx.penguinLyric.hasDoc(), true);
  ctx.penguinLyric.setClock({ positionMs: 1500, playing: true, durationMs: 15000, motion: 0 });
  assert.equal(ctx.penguinLyric.audio().motion, 0);

  const builtCustom = buildMoodTemplateScript({
    song: { name: '燃歌', singer: '测试' },
    mood: {
      label: '燃',
      valence: 0.8,
      arousal: 0.9,
      bpm: 136,
      palette: ['#ff7a1a', '#1f6f8f', '#f5f7fa'],
      sections: [{ name: '副歌', start: 0, end: 30, intensity: 0.95 }],
      motifs: [{ keyword: '奔跑', visual: '横向速度线' }],
    },
  });
  assert.match(builtCustom, /^\/\/ MOOD: 燃 · 136 BPM/);
  assert.ok(builtCustom.includes('#ff7a1a'));
  assert.deepEqual(checkScript(builtCustom), []);
});

test('§13.10: createMood 支持 maxTokens 覆写与 /v1/llm/mood-template 路由连通', async () => {
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      seen.push(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        model: 'light-mood-model',
        choices: [{
          finish_reason: 'stop',
          message: {
            content: JSON.stringify({
              label: '甜',
              valence: 0.78,
              arousal: 0.34,
              palette: ['#4a3442', '#ff9ec4', '#fff5f8'],
              sections: [{ name: '全曲', start: 0, end: 180, intensity: 0.6 }],
              motifs: [{ keyword: '阳光', visual: '暖色微粒' }],
              basis: 'test',
            }),
          },
        }],
      }));
    });
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject);
      resolve();
    });
  });
  try {
    const port = server.address().port;
    const moodSvc = createMood({ log: () => {} });
    const res = await moodSvc.analyse({
      base: 'http://127.0.0.1:' + port + '/v1',
      key: 'sk-test',
      model: 'light-mood-model',
      maxTokens: 2048,
      song: { name: '甜歌', singer: '歌手' },
      lyrics: sampleDoc(true),
    });
    assert.equal(res.source, 'pass1');
    assert.equal(seen[0].max_tokens, 2048);
    assert.equal(seen[0].model, 'light-mood-model');
  } finally {
    if (server.closeAllConnections) server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }

  // 内存测试 /v1/llm/mood-template 路由（不监听端口）
  const api = createApi({
    store: { file: 'mem.db' },
    token: 'tok-1',
    startedAt: Date.now(),
    version: '1',
    moodTemplate: createMoodTemplate({ log: () => {} }),
  });
  const payload = JSON.stringify({ song: { name: '路由测试', singer: '企鹅' }, lyrics: sampleDoc(true) });
  const req = Readable.from([Buffer.from(payload, 'utf8')]);
  req.method = 'POST';
  req.url = '/v1/llm/mood-template?token=tok-1';
  req.headers = { 'content-type': 'application/json' };
  let statusCode = 0;
  let respBody = '';
  const res = new Writable({
    write(chunk, _enc, cb) { respBody += chunk.toString('utf8'); cb(); },
  });
  res.setHeader = () => {};
  res.writeHead = (code) => { statusCode = code; };
  await api(req, res);
  assert.equal(statusCode, 200);
  const json = JSON.parse(respBody);
  assert.equal(json.ok, true);
  assert.equal(json.usage.total_tokens, 0);
  assert.deepEqual(checkScript(json.script), []);
});

test('§3.1: Modern Web Guidance 规范契约（base-select / aria / motion / color-scheme）', () => {
  const tmpl = buildMoodTemplateScript({ song: { name: '减动效测试', singer: '测试' } });
  assert.match(tmpl, /prefers-reduced-motion: reduce/);
  assert.match(tmpl, /onMotionPrefChange/);

  const jsDir = path.join(ROOT, 'ui', 'js');
  const uiParts = fs.existsSync(jsDir)
    ? fs.readdirSync(jsDir).filter((f) => f.endsWith('.js')).sort().map((f) => fs.readFileSync(path.join(jsDir, f), 'utf8'))
    : [];
  uiParts.push(read('ui/app.js'));
  const appJs = uiParts.join('\n');
  assert.match(appJs, /id="llmMoodModelSelect"[^>]*class="llm-select llm-model-select"/);
  assert.match(appJs, /function llmMoodModelSelectHtml[\s\S]*?<selectedcontent><\/selectedcontent>/);
  assert.match(appJs, /id="pvAudioVol"[^>]*aria-valuetext=/);
  assert.match(appJs, /aria-pressed="/);
  assert.match(appJs, /switchHtml\("pvAudioOn", audioOn, true, 'aria-labelledby="pvAudioLabel" aria-describedby="pvAudioNote"'\)/);

  const styleCss = read('ui/style.css');
  assert.match(styleCss, /\.drop-card\s*\{[\s\S]*?border-radius:\s*10px;/);
  assert.match(styleCss, /\.media-ctrl\s*\{[\s\S]*?color-scheme:\s*dark;/);
  assert.match(styleCss, /@media\s*\(prefers-reduced-motion:\s*no-preference\)\s*\{[\s\S]*?transition-behavior:\s*allow-discrete;/);
});
