/* AI 歌词渲染器消息通道兼容与沙盒修复验证。
 * Run with: node --test --test-timeout=15000 core/test/lyric-channel-compat.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { COMPACT_SKELETON } from '../llm.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function extractSandboxScript() {
  const html = read('docs/samples/lyric-sandbox.html');
  const m = html.match(/<script>([\s\S]*?)<\/script>/);
  assert.ok(m, 'lyric-sandbox.html should contain inline <script>');
  return m[1];
}

function runSandboxHarness({ scriptDelayMs = 0, runRenderer }) {
  const code = extractSandboxScript();
  let nowMs = 1000;
  let nextTimerId = 1;
  const timers = new Map();
  const winListeners = new Map();
  let pendingScript = null;

  const addWinListener = (type, fn) => {
    if (!winListeners.has(type)) winListeners.set(type, []);
    winListeners.get(type).push(fn);
  };
  const dispatchWinEvent = (ev) => {
    const list = winListeners.get(ev.type) || [];
    for (const fn of list.slice()) fn(ev);
    return true;
  };

  class FakeMessageEvent {
    constructor(type, init) {
      this.type = type;
      this.data = init ? init.data : undefined;
    }
  }

  const fakeCtx = {
    setTransform() {},
    fillRect() {},
    createRadialGradient() { return { addColorStop() {} }; },
  };
  const hudEl = { style: {}, dataset: {}, innerHTML: '' };
  const bgEl = { width: 0, height: 0, getContext: () => fakeCtx };

  const sandboxWin = {
    location: { search: '?layer=../../lyric/test.js' },
    innerWidth: 480,
    innerHeight: 270,
    devicePixelRatio: 1,
    performance: { now: () => nowMs },
    URLSearchParams,
    MessageEvent: FakeMessageEvent,
    addEventListener: addWinListener,
    dispatchEvent: dispatchWinEvent,
    requestAnimationFrame: () => 1,
    setTimeout(fn, delay) {
      const id = nextTimerId++;
      timers.set(id, { at: nowMs + (Number(delay) || 0), interval: null, fn });
      return id;
    },
    setInterval(fn, delay) {
      const id = nextTimerId++;
      const step = Math.max(1, Number(delay) || 33);
      timers.set(id, { at: nowMs + step, interval: step, fn });
      return id;
    },
    clearTimeout(id) { timers.delete(id); },
    clearInterval(id) { timers.delete(id); },
    document: {
      getElementById(id) {
        if (id === 'hud') return hudEl;
        if (id === 'bg') return bgEl;
        return null;
      },
      createElement(tag) {
        return { tagName: tag.toUpperCase(), src: '', onload: null, onerror: null };
      },
      body: {
        appendChild(el) {
          if (el && el.tagName === 'SCRIPT') pendingScript = el;
        },
      },
    },
  };
  sandboxWin.window = sandboxWin;
  sandboxWin.self = sandboxWin;

  const ctx = vm.createContext(sandboxWin);
  vm.runInContext(code, ctx);

  // 触发 window load 与延迟后的 script.onload
  dispatchWinEvent({ type: 'load' });
  assert.ok(pendingScript, 'sandbox should append <script> on load');

  let rendererLoaded = false;
  const loadAt = nowMs + scriptDelayMs;

  function stepTo(targetMs) {
    while (nowMs <= targetMs) {
      if (!rendererLoaded && nowMs >= loadAt) {
        rendererLoaded = true;
        runRenderer(sandboxWin);
        if (typeof pendingScript.onload === 'function') pendingScript.onload();
      }
      let nextId = null;
      let nextAt = Infinity;
      for (const [id, item] of timers.entries()) {
        if (item.at <= targetMs && item.at < nextAt) {
          nextAt = item.at;
          nextId = id;
        }
      }
      if (nextId === null) {
        if (!rendererLoaded && loadAt <= targetMs) {
          nowMs = loadAt;
          continue;
        }
        nowMs = targetMs;
        break;
      }
      if (!rendererLoaded && loadAt <= nextAt) {
        nowMs = loadAt;
        continue;
      }
      nowMs = nextAt;
      const item = timers.get(nextId);
      if (!item) continue;
      if (item.interval !== null) {
        item.at = nowMs + item.interval;
      } else {
        timers.delete(nextId);
      }
      item.fn();
    }
  }

  stepTo(1000 + 2200);
  return { sandboxWin, hudEl };
}

test('prompt and COMPACT_SKELETON require chrome.webview listener and JSON.stringify ack without 25 Hz regression', () => {
  const prompt = read('assets/prompts/lyric-animation.md');
  assert.match(prompt, /window\.chrome\.webview\.addEventListener\('message'/);
  assert.match(prompt, /JSON\.stringify\(/);
  for (const marker of ['penguinLyric', 'penguin-clock', 'penguin-ack', 'penguin-lyric', 'penguin.lyric/1', '{{clockHz}}', '{{hasAudio}}', '{{audioSummary}}']) {
    assert.ok(prompt.includes(marker), 'prompt keeps marker: ' + marker);
  }
  assert.ok(!prompt.includes('25 Hz'), 'prompt must not reintroduce 25 Hz');

  assert.match(COMPACT_SKELETON, /window\.chrome\.webview\.addEventListener\('message'/);
  assert.match(COMPACT_SKELETON, /window\.addEventListener\('message'/);

  const llmSrc = read('core/llm.mjs');
  assert.ok(llmSrc.includes('内核每 25 Hz'), 'built-in animation-v1 SYSTEM stays intact');
});

test('sandbox supports window-only message listener + object ack (海屿你.js / 我不难过.js pattern)', () => {
  const acksBefore = [];
  const { sandboxWin, hudEl } = runSandboxHarness({
    scriptDelayMs: 20,
    runRenderer(w) {
      let doc = null;
      let pos = 0;
      let playing = false;
      w.penguinLyric = {
        setDoc(d) { doc = d; },
        setClock(m) { pos = Number(m.positionMs) || 0; playing = !!m.playing; },
        position() { return pos; },
        hasDoc() { return !!(doc && doc.lines && doc.lines.length); },
      };
      w.addEventListener('message', (e) => {
        const m = e && e.data;
        if (!m || !m.type) return;
        if (m.type === 'penguin-clock') w.penguinLyric.setClock(m);
        else if (m.type === 'penguin-lyric') w.penguinLyric.setDoc(m.doc);
      });
      w.setInterval(() => {
        const pkt = { type: 'penguin-ack', positionMs: pos, seen: 0, version: 'penguin.lyric/1' };
        acksBefore.push(pkt);
        w.chrome.webview.postMessage(pkt); // 直接传对象，不调 JSON.stringify
      }, 700);
    },
  });

  assert.ok(sandboxWin.penguinLyric.hasDoc(), 'renderer received doc via window message');
  assert.ok(sandboxWin.penguinLyric.position() >= 1500, 'renderer clock reached >= 1500ms');
  assert.ok(acksBefore.length >= 2, 'renderer sent ack objects');
  assert.match(hudEl.innerHTML, /回执：[2-9]\d* 条/, 'sandbox accepted object ack without JSON.stringify');
});

test('sandbox supports chrome.webview-only listener + string ack and handles slow (>150ms) script load', () => {
  const { sandboxWin, hudEl } = runSandboxHarness({
    scriptDelayMs: 200, // 超过原 120ms 一次性发文档竞态窗口
    runRenderer(w) {
      let doc = null;
      let pos = 0;
      w.penguinLyric = {
        setDoc(d) { doc = d; },
        setClock(m) { pos = Number(m.positionMs) || 0; },
        position() { return pos; },
        hasDoc() { return !!(doc && doc.lines && doc.lines.length); },
      };
      w.chrome.webview.addEventListener('message', (e) => {
        const m = e && e.data;
        if (!m || !m.type) return;
        if (m.type === 'penguin-clock') w.penguinLyric.setClock(m);
        else if (m.type === 'penguin-lyric') w.penguinLyric.setDoc(m.doc);
      });
      w.setInterval(() => {
        w.chrome.webview.postMessage(JSON.stringify({
          type: 'penguin-ack', positionMs: pos, seen: 0, version: 'penguin.lyric/1',
        }));
      }, 900);
    },
  });

  assert.ok(sandboxWin.penguinLyric.hasDoc(), 'slow script load (>150ms) still receives doc on script.onload');
  assert.ok(sandboxWin.penguinLyric.position() >= 1500, 'clock advances past ReadyPositionMs');
  assert.match(hudEl.innerHTML, /回执：[1-9]\d* 条/, 'string ack recorded');
  assert.ok(!/25 ?Hz|40 ?ms/.test(read('docs/samples/lyric-sandbox.html')), 'sandbox keeps 30 Hz rate');
});

test('C# sources keep channel bridges, WebMessageAsJson fallback, and LayerPreview stale index healing', () => {
  const sources = read('src/Sources.cs');
  assert.ok(sources.includes('e.WebMessageAsJson'), 'OnPageMessage falls back to WebMessageAsJson for object acks');
  assert.ok(sources.includes("new MessageEvent('message', { data: m })"), 'Bridge forwards clock/lyric to window');
  assert.match(sources, /m\.type === 'penguin-lyric'.*forwardLyric\(m\)/);

  const overlay = read('src/LyricOverlay.cs');
  assert.ok(overlay.includes('MessageBridge') && overlay.includes("new MessageEvent('message',{data:d})"),
    'LyricOverlay forwards chrome.webview clock/lyric to window');

  const preview = read('src/LayerPreview.cs');
  assert.ok(/defineProperty\(window\.chrome,'webview'/.test(preview) && /writable:true/.test(preview),
    'LayerPreview keeps m20 writable chrome.webview guard');
  assert.ok(preview.includes('IndexCompatVersion = 2')
    && preview.includes('StartsWith("渲染器没就绪", StringComparison.Ordinal)')
    && preview.includes('root["compat"] = IndexCompatVersion'),
    'LayerPreview clears stale not-ready failures once across compat upgrade');
});
