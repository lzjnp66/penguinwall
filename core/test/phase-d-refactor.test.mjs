/* 阶段 D 离线验收单测：MainWindow.cs partial 拆分 + 增量状态包 + JS 模块化 + CSS 拍平。
 * Run with: node --test --test-timeout=15000 core/test/phase-d-refactor.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

function lineCount(rel) {
  return read(rel).split(/\r?\n/).length;
}

test('D1: MainWindow.cs 已按域拆分为 C# 5 partial class 且接入增量状态推送与 Flatten 多脚本内联', () => {
  const expectedFiles = [
    'src/MainWindow.cs',
    'src/MainWindow.Commands.cs',
    'src/MainWindow.Music.cs',
    'src/MainWindow.Playback.cs',
    'src/MainWindow.Lx.cs',
    'src/MainWindow.Ai.cs',
    'src/MainWindow.LyricLibrary.cs',
    'src/MainWindow.State.cs',
    'src/MainWindow.Usability.cs',
    'src/MainWindow.Download.cs',
    'src/MainWindow.LyricIO.cs',
    'src/MainWindow.Reader.cs',
  ];

  for (const rel of expectedFiles) {
    const full = path.join(ROOT, rel);
    assert.ok(fs.existsSync(full), 'missing partial file: ' + rel);
    const lines = lineCount(rel);
    assert.ok(lines <= 1400, rel + ' exceeded 1400 lines (' + lines + ')');

    const src = read(rel);
    assert.ok(src.includes('partial class MainWindow'), rel + ' must declare partial class MainWindow');

    // C# 5 strict check
    const stripped = src
      .replace(/\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/"(?:\\.|[^"\\])*"/g, '""');
    assert.ok(!/\$""/.test(stripped), rel + ' must not use C# 6 string interpolation');
    assert.ok(!/\?\./.test(stripped), rel + ' must not use C# 6 null-conditional operator');
    assert.ok(!/\?\?=/.test(stripped), rel + ' must not use C# 8 null-coalescing assignment');
    assert.ok(!/\bout\s+var\b/.test(stripped), rel + ' must not use C# 7 out var');
  }

  // M39 S7 contract must stay in MainWindow.cs
  const coreCs = read('src/MainWindow.cs');
  for (const sym of [
    'PanelAutomationActive',
    'SyncPanelActivity',
    'panel_suspend',
    'TrySuspendAsync',
    'ui: panel dormant',
    'ui: panel suspended',
  ]) {
    assert.ok(coreCs.includes(sym), 'MainWindow.cs must keep M39 contract symbol: ' + sym);
  }

  // Flatten() must inline all relative <script src="..."> tags
  assert.match(coreCs, /Regex\.Replace\(/, 'Flatten() must inline all local scripts via Regex.Replace');
  assert.ok(coreCs.includes('delegate(Match match)'), 'Flatten() must use C# 5 anonymous delegate');

  // Incremental statePatch methods
  const stateCs = read('src/MainWindow.State.cs');
  assert.ok(stateCs.includes('public void SendSettingsPatch()'));
  assert.ok(stateCs.includes('public void SendPlaylistPatch()'));
  assert.ok(stateCs.includes('public void SendLxPatch()'));
  assert.ok(stateCs.includes('patch["type"] = "statePatch"'));
});

test('D2: ui/app.js 按域拆分为 ui/js/*.js，交叉引用零缺失且全视图沙盒遍历零异常', () => {
  const indexHtml = read('ui/index.html');
  const scriptRefs = Array.from(indexHtml.matchAll(/<script\s+src="([^"]+)"><\/script>/g)).map((m) => m[1]);
  assert.deepEqual(scriptRefs, [
    'vendor/hls.min.js',
    'js/core.js',
    'js/views-library.js',
    'js/views-desktop-ai.js',
    'js/views-settings.js',
    'js/views-music-account.js',
    'js/views-music.js',
    'js/views-player.js',
    'js/views-lyrics.js',
    'js/views-video-overlay.js',
    'js/views-video-player.js',
    'js/views-video-studio.js',
    'js/views-video.js',
    'js/views-reader-media.js',
    'js/views-reader-page.js',
    'js/views-reader-studio.js',
    'js/views-reader.js',
    'app.js',
  ]);

  const definedPw = new Set(['ui']);
  const texts = {};
  for (const rel of scriptRefs) {
    const uiRel = 'ui/' + rel;
    const text = read(uiRel);
    texts[uiRel] = text;
    if (rel.startsWith('vendor/')) continue;
    const lines = text.split(/\r?\n/).length;
    assert.ok(lines <= 850, uiRel + ' exceeded 850 lines (' + lines + ')');
    for (const m of text.matchAll(/\bPW\.([A-Za-z_$]\w*)\s*=/g)) {
      definedPw.add(m[1]);
    }
  }

  const coreText = texts['ui/js/core.js'];
  const uiKeys = new Set(Array.from(coreText.matchAll(/^\s{4}([A-Za-z_]\w*):/gm)).map((m) => m[1]));

  for (const [uiRel, text] of Object.entries(texts)) {
    if (uiRel.startsWith('ui/vendor/')) continue;
    const code = text
      .replace(/\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'/g, '""');
    for (const m of code.matchAll(/\bPW\.([A-Za-z_$]\w*)/g)) {
      assert.ok(definedPw.has(m[1]), uiRel + ' references undefined PW.' + m[1]);
    }
    for (const m of code.matchAll(/\bui\.([A-Za-z_$]\w*)/g)) {
      assert.ok(uiKeys.has(m[1]), uiRel + ' references undefined ui.' + m[1]);
    }
  }

  // Build minimal DOM sandbox and load all scripts in index.html order
  const makeClassList = () => {
    const set = new Set();
    return {
      add: (...c) => c.forEach((x) => set.add(x)),
      remove: (...c) => c.forEach((x) => set.delete(x)),
      toggle: (c, force) => {
        if (force === undefined) { if (set.has(c)) set.delete(c); else set.add(c); }
        else if (force) set.add(c); else set.delete(c);
      },
      contains: (c) => set.has(c),
    };
  };

  const makeEl = (id = '') => {
    const subEls = new Map();
    const el = {
      id,
      innerHTML: '',
      textContent: '',
      value: '',
      placeholder: '',
      title: '',
      className: '',
      hidden: false,
      disabled: false,
      checked: false,
      scrollTop: 0,
      dataset: {},
      classList: makeClassList(),
      style: { setProperty: () => {}, removeProperty: () => {}, display: '' },
      attrs: {},
      setAttribute: (k, v) => { el.attrs[k] = String(v); },
      getAttribute: (k) => el.attrs[k] || null,
      addEventListener: () => {},
      closest: () => null,
      querySelector: (sel) => {
        if (!subEls.has(sel)) subEls.set(sel, makeEl(id + '>' + sel));
        return subEls.get(sel);
      },
      querySelectorAll: () => [],
      appendChild: () => {},
      remove: () => {},
      focus: () => {},
      setSelectionRange: () => {},
      scrollIntoView: () => {},
      getBoundingClientRect: () => ({ width: 400, height: 225, top: 700, bottom: 772, left: 0, right: 400 }),
    };
    return el;
  };

  const elements = new Map();
  const getEl = (id) => {
    if (!elements.has(id)) elements.set(id, makeEl(id));
    return elements.get(id);
  };

  const docEl = makeEl('html');
  const bodyEl = makeEl('body');
  const sent = [];
  let hostListener = null;

  const sandbox = {
    Math, Number, String, Boolean, Array, Object, JSON, Date, RegExp, Error, parseInt, parseFloat, isNaN,
    URLSearchParams,
    encodeURIComponent,
    decodeURIComponent,
    CSS: { escape: (s) => String(s) },
    performance: { now: () => 1000 },
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: () => 1,
    clearInterval: () => {},
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    document: {
      hidden: false,
      documentElement: docEl,
      body: bodyEl,
      activeElement: null,
      title: '',
      getElementById: (id) => getEl(id),
      querySelector: () => makeEl('qs'),
      querySelectorAll: () => [],
      createElement: (tag) => makeEl(tag),
      addEventListener: () => {},
    },
    location: { search: '' },
    matchMedia: () => ({ matches: false, addEventListener: () => {} }),
    Image: function () { return {}; },
    innerHeight: 860,
    chrome: {
      webview: {
        postMessage: (m) => sent.push(JSON.parse(m)),
        addEventListener: (_ev, fn) => { hostListener = fn; },
      },
    },
    addEventListener: () => {},
  };
  sandbox.window = sandbox;

  const ctx = vm.createContext(sandbox);
  for (const rel of scriptRefs) {
    vm.runInContext(texts['ui/' + rel], ctx, { filename: rel });
  }

  assert.equal(typeof sandbox.PW.applyState, 'function');
  assert.equal(typeof sandbox.PW.applyStatePatch, 'function');
  assert.equal(typeof hostListener, 'function');

  // Seed mockState and traverse all 8 views without uncaught errors
  const sample = sandbox.PW.mockState();
  hostListener({ data: Object.assign({ type: 'state' }, sample) });

  for (const v of ['library', 'playlist', 'music', 'video', 'reader', 'player', 'lyrics', 'desktop', 'ai', 'settings']) {
    sandbox.PW.ui.view = v;
    sandbox.PW.renderAll();
    const html = getEl('content').innerHTML;
    assert.ok(typeof html === 'string' && html.length > 0, 'view ' + v + ' rendered empty content');
  }

  // Test incremental statePatch message path
  hostListener({
    data: {
      type: 'statePatch',
      settings: Object.assign({}, sandbox.PW.S.settings, { fps: 60, pauseStopsMusic: true }),
      status: Object.assign({}, sandbox.PW.S.status, { fps: 60 }),
      paused: false,
      current: sandbox.PW.S.current,
    },
  });
  assert.equal(sandbox.PW.S.settings.fps, 60);
  assert.equal(sandbox.PW.S.settings.pauseStopsMusic, true);
});

test('D3: ui/style.css 完成 6 层拍平、媒体查询合并且核心契约无损', () => {
  const css = read('ui/style.css');
  const lines = css.split(/\r?\n/).length;
  assert.ok(lines < 2700, 'ui/style.css should be flattened under 2700 lines, got ' + lines);

  const codeOnly = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!codeOnly.includes('in oklch'), 'ui/style.css must not use in oklch');

  const count1200 = (codeOnly.match(/@media\s*\(max-width:\s*1200px\)/g) || []).length;
  const countMotion = (codeOnly.match(/@media\s*\(prefers-reduced-motion:\s*no-preference\)/g) || []).length;
  assert.equal(count1200, 1, 'should merge @media (max-width: 1200px) into 1 block');
  assert.equal(countMotion, 1, 'should merge @media (prefers-reduced-motion: no-preference) into 1 block');
  assert.ok(!codeOnly.includes('@keyframes pulse {'), 'dead v1 @keyframes pulse should be removed');
  assert.ok(codeOnly.includes('@keyframes pulse-v2'), '@keyframes pulse-v2 should be preserved');

  for (const token of ['--ink-0:', '--ink-1:', '--text-hi:', '--accent:', '--neon-a:', ':root.win-transparent', ':root.win-inset']) {
    assert.ok(css.includes(token), 'ui/style.css missing token/rule: ' + token);
  }
});
