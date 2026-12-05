/* §3.4B · 顶部玻璃灵动岛与文件临时中转搁板静态与契约测试。
 * Run with: node --test --test-timeout=15000 core/test/s34b-dynamic-island.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('C# 5 syntax & zero Explorer DLL injection invariants on §3.4B files', () => {
  const csDir = path.join(ROOT, 'src');
  const allCs = fs.readdirSync(csDir)
    .filter((f) => f.endsWith('.cs'))
    .map((f) => read(path.join('src', f)))
    .join('\n');

  assert.ok(!/\b(?:LoadLibrary[AW]?|CreateRemoteThread|PAGE_EXECUTE(?:_READ|_READWRITE|_WRITECOPY)?|WINEVENT_INCONTEXT)\b/.test(allCs),
    'zero Explorer DLL injection symbols across src/*.cs');

  const islandCsFiles = [
    'src/DynamicIslandStore.cs',
    'src/DynamicIslandWindow.cs',
    'src/DynamicIsland.cs',
    'src/MainWindow.Island.cs',
    'src/Audio.cs',
    'src/DesktopShelf.cs',
    'src/Engine.cs',
    'src/Options.cs',
    'src/Program.cs',
    'src/MainWindow.cs',
    'src/MainWindow.Commands.cs',
    'src/MainWindow.State.cs',
  ];
  for (const rel of islandCsFiles) {
    const code = read(rel);
    assert.ok(!/\bvar\s*\(|(?:^|[\s(=,+?:])\$"[^"\r\n]*\{|\?\.[A-Za-z_]|\bnameof\s*\(|\busing\s+var\b/.test(code),
      rel + ' obeys C# 5 syntax rules');
  }
});

test('non-destructive pure-reference policy: island never moves or deletes user files', () => {
  const manager = read('src/DynamicIsland.cs').split('internal static class DynamicIslandSelfTest')[0];
  const win = read('src/DynamicIslandWindow.cs');
  const cmd = read('src/MainWindow.Island.cs');
  for (const [name, src] of [['DynamicIsland.cs', manager], ['DynamicIslandWindow.cs', win], ['MainWindow.Island.cs', cmd]]) {
    assert.ok(!/\bFile\.(?:Move|Delete)\b|\bDirectory\.(?:Move|Delete)\b/.test(src),
      name + ' must never move or delete user files on disk');
  }
  const store = read('src/DynamicIslandStore.cs');
  const fileOps = store.match(/\b(?:File|Directory)\.(?:Move|Delete)\b/g) || [];
  assert.ok(fileOps.length <= 3, 'DynamicIslandStore only uses File.Delete/Move inside atomic Save()');
  assert.ok(store.includes('File.WriteAllText(tmp, serialized'), 'DynamicIslandStore uses .tmp atomic write');
});

test('zero-overhead default off, ini rollback switches, CLI flags, and Engine/MainWindow wiring', () => {
  const engine = read('src/Engine.cs');
  const options = read('src/Options.cs');
  const program = read('src/Program.cs');
  const commands = read('src/MainWindow.Commands.cs');
  const state = read('src/MainWindow.State.cs');
  const main = read('src/MainWindow.cs');
  const audio = read('src/Audio.cs');
  const shelf = read('src/DesktopShelf.cs');

  assert.ok(options.includes('--no-island') && options.includes('--island-selftest'),
    'Options.cs supports --no-island and --island-selftest');
  assert.ok(program.includes('DynamicIslandSelfTest.Run()'),
    'Program.cs invokes DynamicIslandSelfTest before single-instance mutex');

  assert.ok(engine.includes('Config.GetBool("dynamic_island_enabled", false)'),
    'dynamic_island_enabled defaults to false (zero overhead when off)');
  assert.ok(engine.includes('Config.GetBool("dynamic_island_mood_accent", true)')
    && engine.includes('Config.GetInt("dynamic_island_opacity", 78)')
    && engine.includes('Config.GetBool("dynamic_island_auto_sliver", true)')
    && engine.includes('Config.GetBool("dynamic_island_hover_expand", true)'),
    'Engine reads dynamic_island_* ini switches');
  assert.ok(engine.includes('DynamicIsland.OnFullscreenOrLock')
    && engine.includes('DynamicIsland.OnMusicTick')
    && engine.includes('DynamicIsland.RefreshClock()')
    && engine.includes('DynamicIsland.Dispose()'),
    'Engine connects fullscreen/lock yield, music clock, clock refresh, and Dispose');
  assert.ok(audio.includes('TryGetBars(double positionMs, double[] outBars4)'),
    'Audio provides allocation-free TryGetBars for island equalizer');
  assert.ok(shelf.includes('GetQuickGroups(int maxCount)'),
    'DesktopShelf provides quick group list for island');
  assert.ok(main.includes('HookDynamicIslandEvents()'),
    'MainWindow wires HookDynamicIslandEvents');
  assert.ok(commands.includes('case "island":')
    && commands.includes('case "dynamicIslandEnabled":')
    && commands.includes('case "dynamicIslandMoodAccent":')
    && commands.includes('case "dynamicIslandOpacity":')
    && commands.includes('case "dynamicIslandAutoSliver":')
    && commands.includes('case "dynamicIslandHoverExpand":'),
    'MainWindow.Commands routes island command and 5 ini settings');
  assert.ok(state.includes('settings["dynamicIsland"] = _engine.DynamicIsland.PanelPayload()'),
    'MainWindow.State exports dynamicIsland payload');
});

test('three-state policy, 60fps GPU-only animation, no-activate window, and CF_HDROP drag-in/out', () => {
  const store = read('src/DynamicIslandStore.cs');
  const mgr = read('src/DynamicIsland.cs');
  const win = read('src/DynamicIslandWindow.cs');

  assert.ok(store.includes('enum IslandVisualMode')
    && store.includes('Hidden') && store.includes('Sliver')
    && store.includes('Compact') && store.includes('Expanded'),
    'DynamicIslandStore defines all visual modes');
  const sliverMatch = store.match(/SliverHeight\s*=\s*([0-9.]+)/);
  assert.ok(sliverMatch && Number(sliverMatch[1]) >= 8 && Number(sliverMatch[1]) <= 12,
    'SliverHeight stays inside 8-12px anti-tab-occlusion band');
  assert.ok(store.includes('ComputeBaseMode(') && store.includes('ComputeEffectiveMode(')
    && store.includes('IsBorderlessFullscreenRect(') && store.includes('IsMaximizedCoverRect('),
    'DynamicIslandPolicy provides pure geometry and mode helpers');

  assert.ok(mgr.includes('WINEVENT_OUTOFCONTEXT | Native.WINEVENT_SKIPOWNPROCESS')
    && mgr.includes('UnhookWinEvent'),
    'DynamicIsland uses out-of-context WinEvent hooks and cleans them up on disable/dispose');

  assert.ok(win.includes('WS_EX_NOACTIVATE') && win.includes('WM_MOUSEACTIVATE') && win.includes('MA_NOACTIVATE'),
    'DynamicIslandWindow avoids stealing foreground focus');
  assert.ok(win.includes('Timeline.SetDesiredFrameRate(') && win.includes(', 60)'),
    'DynamicIslandWindow targets 60fps GPU animations');
  assert.ok(!win.includes('WidthProperty') && !win.includes('HeightProperty'),
    'DynamicIslandWindow never animates window Width/Height frame-by-frame');
  assert.ok(win.includes('DataFormats.FileDrop') && win.includes('DragDrop.DoDragDrop(')
    && win.includes('_dragAllPill'),
    'DynamicIslandWindow supports native FileDrop drag-in and single/all CF_HDROP drag-out');
});

test('panel UI .desk-subtabs preserves M40 default tab and obeys tabs/CSS invariants', () => {
  const coreJs = read('ui/js/core.js');
  const deskJs = read('ui/js/views-desktop-ai.js');
  const appJs = read('ui/app.js');
  const css = read('ui/style.css');

  assert.ok(coreJs.includes('desktopSubTab: "taskbar"') && coreJs.includes('dynamicIsland:'),
    'core.js keeps desktopSubTab=taskbar default and includes dynamicIsland state');
  assert.ok(deskJs.includes('id="deskTabIsland"')
    && deskJs.includes('data-desk-tab="island"')
    && deskJs.includes('aria-labelledby="deskTabIsland"')
    && !deskJs.includes('aria-controls='),
    'deskTabIsland follows modern-web-guidance tabs pattern without aria-controls');
  assert.ok(deskJs.includes('["taskbar", "shelf", "island", "widgets"]'),
    'ArrowLeft/ArrowRight cycles cleanly across all 4 desktop subtabs');

  for (const id of ['setIslandEnabled', 'setIslandAutoSliver', 'setIslandHoverExpand', 'setIslandMoodAccent', 'setIslandOpacity']) {
    assert.ok(deskJs.includes('for="' + id + '"')
      && (deskJs.includes('id="' + id + '"') || deskJs.includes('switchHtml("' + id + '"')),
      'island control ' + id + ' has explicit label[for]');
  }
  assert.ok(deskJs.includes('switchHtml("setIslandEnabled", !!isl.enabled, true)')
    && deskJs.includes('switchHtml("setIslandAutoSliver", isl.autoSliver !== false, true)')
    && deskJs.includes('switchHtml("setIslandHoverExpand", isl.hoverExpand !== false, true)')
    && deskJs.includes('switchHtml("setIslandMoodAccent", isl.moodAccent !== false, true)'),
    'island toggles use role="switch"');
  assert.ok(appJs.includes('data-island-action') && appJs.includes('openDesktopIslandTab'),
    'app.js wires island action selectors and openDesktopIslandTab message');

  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!cssNoComments.includes('in oklch'), 'ui/style.css remains free of in oklch');
  const shadowMatches = cssNoComments.match(/box-shadow\s*:/g) || [];
  const allowedNone = cssNoComments.match(/box-shadow\s*:\s*none/g) || [];
  assert.ok(shadowMatches.length - allowedNone.length <= 4,
    'ui/style.css introduces zero new non-none box-shadow rules');
});
