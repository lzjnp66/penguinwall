/* §3.4 桌面横向残影修复（shadow.js / clearRect 守卫）与透明相框霓虹光雾流动验证。
 * Run with: node --test --test-timeout=15000 core/test/s34-ghosting-and-neon-frame.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function extractWrappedScriptHelper() {
  const sources = read('src/Sources.cs');
  const start = sources.indexOf('internal static string WrapLyricExtraScript(string script)');
  assert.ok(start >= 0, 'WrapLyricExtraScript must exist in src/Sources.cs');
  const end = sources.indexOf('private const string Bridge', start);
  const block = sources.slice(start, end);
  const retIdx = block.indexOf('return ');
  assert.ok(retIdx >= 0);
  const expr = block.slice(retIdx + 7);
  const parts = expr.split(/\bscript\s*\+/);
  assert.equal(parts.length, 2, 'WrapLyricExtraScript should splice script once');
  const decodeStrings = (src) => {
    let out = '';
    const re = /"((?:\\.|[^"\\])*)"/g;
    let m;
    while ((m = re.exec(src)) !== null) {
      out += JSON.parse('"' + m[1] + '"');
    }
    return out;
  };
  return (script) => decodeStrings(parts[0]) + script + decodeStrings(parts[1]);
}

function createCanvasHarness({ dpr = 1.25 } = {}) {
  const clearCalls = [];
  const fillCalls = [];

  class FakeContext2D {
    constructor(canvas, scaleX = dpr, scaleY = dpr) {
      this.canvas = canvas;
      this.font = '600 40px "Microsoft YaHei"';
      this.fillStyle = 'rgba(31,111,143,0.9)';
      this.globalAlpha = 1;
      this.shadowColor = 'rgba(0,0,0,0)';
      this.shadowBlur = 0;
      this.shadowOffsetX = 0;
      this.shadowOffsetY = 0;
      this._m = { a: scaleX, b: 0, c: 0, d: scaleY };
    }
    getTransform() {
      return this._m;
    }
    fillText(text, x, y) {
      fillCalls.push({
        canvasId: this.canvas.id,
        text,
        x,
        y,
        fillStyle: this.fillStyle,
        globalAlpha: this.globalAlpha,
        shadowColor: this.shadowColor,
        shadowBlur: this.shadowBlur,
        shadowOffsetX: this.shadowOffsetX,
        shadowOffsetY: this.shadowOffsetY,
      });
    }
    clearRect(x, y, w, h) {
      clearCalls.push({ canvasId: this.canvas.id, x, y, w, h });
    }
  }

  return { FakeContext2D, clearCalls, fillCalls };
}

test('shadow.js expands dirty clearRect on lyric canvas and scales low-alpha shadow', () => {
  const shadowCode = read('assets/lyric/shadow.js');
  const { FakeContext2D, clearCalls, fillCalls } = createCanvasHarness({ dpr: 1.25 });

  const sandbox = {
    window: {
      devicePixelRatio: 1.25,
      __penguinShadow: { alpha: 0.77, blur: 0.212, dy: 0.055 },
    },
    CanvasRenderingContext2D: FakeContext2D,
    console,
  };
  sandbox.window.window = sandbox.window;
  vm.runInNewContext(shadowCode, sandbox);

  const lyricCanvas = { id: 'penguin-lyric-layer', width: 2400, height: 1350 };
  const wallCanvas = { id: 'wallpaper-bg-canvas', width: 2400, height: 1350 };

  const lCtx = new FakeContext2D(lyricCanvas, 1.25 * 1.25, 1.25 * 1.25); // dpr * sc(1.25)
  // 1) 深海蓝文字触发白色柔和字影（alpha=0.9 -> effA=0.77）
  lCtx.fillStyle = 'rgba(31,111,143,0.90)';
  lCtx.shadowBlur = 12; // 模拟脚本自身当前字 shadowBlur
  lCtx.fillText('海', 400, 300);
  assert.equal(fillCalls[0].shadowColor, 'rgba(255,255,255,0.77)');
  assert.ok(lCtx.__pwShadowBleed >= 40, 'bleed should cover shadowBlur * scale');

  // 2) 低透明度文字按文字 alpha 缩放阴影浓度，极低透明度跳过加影
  lCtx.shadowBlur = 0;
  lCtx.fillStyle = 'rgba(31,111,143,0.20)';
  lCtx.fillText('淡', 420, 300);
  assert.equal(fillCalls[1].shadowColor, 'rgba(255,255,255,0.216)');

  lCtx.fillStyle = 'rgba(31,111,143,0.01)';
  lCtx.fillText('隐', 440, 300);
  assert.equal(fillCalls[2].shadowColor, 'rgba(0,0,0,0)');

  // 3) 模拟海屿你原版.js 脏矩形局部清屏（x=400.3, y=280.4, w=120.2, h=40.1）
  lCtx.clearRect(400.3, 280.4, 120.2, 40.1);
  assert.equal(clearCalls.length, 1);
  const expanded = clearCalls[0];
  assert.ok(Number.isInteger(expanded.x) && Number.isInteger(expanded.y), 'dirty clearRect must snap outward to integers');
  assert.ok(expanded.x <= 400 - lCtx.__pwShadowBleed, 'left edge expanded by bleed');
  assert.ok(expanded.x + expanded.w >= 520.5 + lCtx.__pwShadowBleed, 'right edge expanded by bleed');

  // 4) 整屏 clearRect(0, 0, 1920, 1080) 原样透传
  lCtx.clearRect(0, 0, 1920, 1080);
  assert.deepEqual(clearCalls[1], { canvasId: 'penguin-lyric-layer', x: 0, y: 0, w: 1920, h: 1080 });

  // 5) 第三方壁纸普通画布局部 clearRect 不被篡改
  const wCtx = new FakeContext2D(wallCanvas, 1.25, 1.25);
  wCtx.clearRect(100, 100, 50, 50);
  assert.deepEqual(clearCalls[2], { canvasId: 'wallpaper-bg-canvas', x: 100, y: 100, w: 50, h: 50 });
});

test('WrapLyricExtraScript (lyric_shadow=0) & LyricOverlay.cs install fallback clearRect guard', () => {
  const wrap = extractWrappedScriptHelper();
  const { FakeContext2D, clearCalls } = createCanvasHarness({ dpr: 1 });
  const createdCanvas = { id: 'custom-canvas', width: 1280, height: 720, style: {} };
  const existing = [];

  const sandbox = {
    window: {
      devicePixelRatio: 1,
      addEventListener() {},
      chrome: { webview: { postMessage() {} } },
    },
    document: {
      readyState: 'complete',
      body: {},
      documentElement: {},
      getElementsByTagName: (tag) => (tag === 'canvas' ? existing : []),
      addEventListener() {},
    },
    CanvasRenderingContext2D: FakeContext2D,
    setTimeout() {},
  };
  sandbox.window.window = sandbox.window;

  const userScript = `
    existing.push(createdCanvas);
    var ctx = new CanvasRenderingContext2D(createdCanvas, 1, 1);
    drawFrame = function () {
      ctx.shadowBlur = 14;
      ctx.fillText('风', 200, 180);
      ctx.clearRect(192, 160, 40, 40);
    };
  `;
  sandbox.existing = existing;
  sandbox.createdCanvas = createdCanvas;
  sandbox.drawFrame = null;

  vm.runInNewContext(wrap(userScript), sandbox);
  assert.equal(createdCanvas.__pwLyricCanvas, true, 'newly mounted lyric canvas must be tagged');
  assert.equal(FakeContext2D.prototype.__pwClearGuard, true, 'fallback guard must install when shadow.js absent');

  sandbox.drawFrame();
  assert.equal(clearCalls.length, 1);
  assert.ok(clearCalls[0].x <= 192 - 24 && clearCalls[0].w >= 40 + 48, 'dirty clearRect expanded even without shadow.js');

  const overlayCs = read('src/LyricOverlay.cs');
  assert.ok(overlayCs.includes('window.__pwIsLyricOnlyPage=true;'), 'LyricOverlay sets __pwIsLyricOnlyPage');
  assert.ok(overlayCs.includes('__pwClearGuard'), 'LyricOverlay installs clearRect guard');
});

test('AI lyric prompt bans partial dirty-rect / translucent trail clears', () => {
  const prompt = read('assets/prompts/lyric-animation.md');
  assert.ok(prompt.includes('每帧整屏清屏'), 'prompt recommends full-frame clearRect');
  assert.ok(prompt.includes('禁止手写脏矩形局部清屏或用半透明 `fillRect` 拖尾'), 'prompt forbids partial dirty-rect / trail clears');
  assert.ok(!prompt.includes('只清脏区域或用半透明拖尾'), 'stale partial-clear advice removed');
});

test('panel_bg_mode=neon supported across C#, HTML, JS, and CSS with motion/focus/visual invariants', () => {
  const stateCs = read('src/MainWindow.State.cs');
  assert.ok(stateCs.includes('s == "neon"'), 'NormalizePanelBgMode accepts neon');

  const html = read('ui/index.html');
  assert.ok(html.includes('id="frameBgNeon"') && html.includes('orb-a') && html.includes('orb-b') && html.includes('orb-c'),
    'index.html includes #frameBgNeon and 3 neon orbs');

  const settingsJs = read('ui/js/views-settings.js');
  assert.ok(settingsJs.includes('opt("neon", "透明 · 霓虹光雾流动")'), 'settings view offers neon mode option');
  assert.ok(settingsJs.includes('syncPanelFocusClass'), 'settings view toggles panel-blurred class');
  assert.ok(settingsJs.includes('win-frame-neon'), 'updateFrameBackdrop manages win-frame-neon');

  const appJs = read('ui/app.js');
  assert.ok(appJs.includes('PW.syncPanelFocusClass'), 'visibilitychange syncs panel focus class');

  const styleCss = read('ui/style.css');
  assert.ok(styleCss.includes(':root.win-frame.win-frame-neon .frame-bg'), 'frame-bg shown in neon mode');
  assert.ok(styleCss.includes('.frame-bg-neon') && styleCss.includes('isolation: isolate'), 'neon container isolates blend mode');
  assert.ok(styleCss.includes('mix-blend-mode: screen'), 'neon orbs use screen blend mode');
  assert.ok(styleCss.includes('@keyframes frame-neon-drift-a')
    && styleCss.includes('@keyframes frame-neon-drift-b')
    && styleCss.includes('@keyframes frame-neon-drift-c'), 'neon drift keyframes defined');
  assert.ok(styleCss.includes(':root:not(.motion-off):not(.panel-blurred).win-frame-neon .frame-neon-orb'),
    'animation opts in only when motion allowed and panel focused');

  const cssNoComments = styleCss.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!cssNoComments.includes('in oklch'), 'ui/style.css remains free of in oklch');

  // 验证 CSS 动画仅在 @media (prefers-reduced-motion: no-preference) 内部启用
  const optInIdx = styleCss.indexOf(':root:not(.motion-off):not(.panel-blurred).win-frame-neon .frame-neon-orb');
  const mediaIdx = styleCss.lastIndexOf('@media (prefers-reduced-motion: no-preference)');
  assert.ok(mediaIdx >= 0 && optInIdx > mediaIdx, 'neon animation opt-in lives inside prefers-reduced-motion: no-preference');
});

test('§3.4 UI polish fixes outer frame clipping, mini-player alignment, and music list rounding/spacing', () => {
  const mainCs = read('src/MainWindow.cs');
  assert.ok(mainCs.includes('_useLayered && _windowAcrylicMode != "off"'),
    'MainWindow avoids GDI SetWindowRgn / WPF Clip in pure transparent frame mode');
  assert.ok(mainCs.includes('else if (wantRound && _useLayered)'),
    'MainWindow clears SetWindowRgn and sets DWMWCP_DONOTROUND for layered transparent frame');

  const styleCss = read('ui/style.css');
  assert.ok(styleCss.includes('.tb-buttons { display: flex; height: 100%; align-items: stretch; }'),
    'titlebar buttons fit inside 1px titlebar borders');
  assert.ok(styleCss.includes(':root.win-transparent.win-frame:not(.win-maximized) body { padding: 1px; }'),
    'transparent frame keeps 1px body inset so outer border is never edge-clipped');
  assert.ok(styleCss.includes('left: 12px; right: 12px; bottom: 12px; border-radius: 10px; overflow: hidden;'),
    'mini-player aligns to 12px frame inset and clips corners');
  assert.ok(styleCss.includes(':root.win-transparent.win-frame:not(.win-maximized) .mini-player::before')
    && styleCss.includes('left: 10px; right: 10px; height: 1px;'),
    'mini-player top accent line insets away from rounded corners');
  assert.ok(styleCss.includes(':root .music-main-pane { min-width: 0; display: flex; flex-direction: column; gap: 12px; padding: 14px; border-radius: 10px; overflow: hidden; }'),
    'music-main-pane has 14px padding and 10px border-radius');
  assert.ok(styleCss.includes(':root .mlist-tabs { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; min-height: 30px; padding: 2px 2px 0; }'),
    'mlist-tabs has top breathing room and vertical centering');
  assert.ok(styleCss.includes(':root.win-transparent.win-frame .music-main-pane .mlist')
    && styleCss.includes('border-radius: 10px;'),
    'inner music list has 10px rounded box');

  const cssNoComments = styleCss.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!cssNoComments.includes('in oklch'), 'ui/style.css remains free of in oklch');
  const shadowMatches = cssNoComments.match(/box-shadow\s*:/g) || [];
  const allowedNoneOrToast = cssNoComments.match(/box-shadow\s*:\s*none/g) || [];
  assert.ok(shadowMatches.length - allowedNoneOrToast.length <= 4,
    'no new non-none box-shadow rules introduced beyond existing 4 v1 rules');
});

test('AI lyric prompt enforces font caps, W*0.80 margin, credit downsizing, and runtime 100% canvas sizing', () => {
  const prompt = read('assets/prompts/lyric-animation.md');
  assert.ok(prompt.includes('position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2147483647'),
    'prompt requires width:100%;height:100% on fixed lyric canvas');
  assert.ok(prompt.includes('56px') && prompt.includes('62px') && prompt.includes('W * 0.80'),
    'prompt caps main lyric font size and enforces W * 0.80 safe width');
  assert.ok(prompt.includes('演职员/元信息行降档'), 'prompt requires downsizing credit lines');
  assert.ok(!prompt.includes('粗黑、超大'), 'prompt removes oversized mood table hint');

  const llmMjs = read('core/llm.mjs');
  assert.ok(llmMjs.includes('position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2147483647'),
    'builtin SYSTEM prompt also enforces width:100%;height:100%');

  const overlayCs = read('src/LyricOverlay.cs');
  assert.ok(overlayCs.includes('canvas#penguin-lyric-layer{width:100%;height:100%}'),
    'LyricOverlay.cs provides 100% fallback sizing for #penguin-lyric-layer');

  const sandboxHtml = read('docs/samples/lyric-sandbox.html');
  assert.ok(sandboxHtml.includes('#penguin-lyric-layer { width: 100%; height: 100%; }'),
    'lyric-sandbox.html provides 100% fallback sizing for #penguin-lyric-layer');

  // 验证 WrapLyricExtraScript 自动补全缺省 width/height，但不覆盖脚本显式设置的尺寸
  const wrap = extractWrappedScriptHelper();
  const cMissingSize = { id: 'penguin-lyric-layer', style: { position: 'fixed', zIndex: '' } };
  const cExplicitSize = { id: 'custom-sized', style: { position: 'fixed', width: '80vw', height: '50vh', zIndex: '10' } };
  const existing = [];
  const sandbox = {
    window: { addEventListener() {}, chrome: { webview: { postMessage() {} } } },
    document: {
      readyState: 'complete',
      body: {},
      documentElement: {},
      getElementsByTagName: (tag) => (tag === 'canvas' ? existing : []),
      addEventListener() {},
    },
    setTimeout() {},
  };
  sandbox.window.window = sandbox.window;
  sandbox.existing = existing;
  sandbox.cMissingSize = cMissingSize;
  sandbox.cExplicitSize = cExplicitSize;

  vm.runInNewContext(wrap('existing.push(cMissingSize, cExplicitSize);'), sandbox);

  assert.equal(cMissingSize.style.width, '100%');
  assert.equal(cMissingSize.style.height, '100%');
  assert.equal(cMissingSize.style.zIndex, '2147483647');
  assert.equal(cExplicitSize.style.width, '80vw');
  assert.equal(cExplicitSize.style.height, '50vh');
  assert.equal(cExplicitSize.style.zIndex, '10');
});
