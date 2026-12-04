/* §3.4A · 玻璃分类收纳入口与 4 种 60fps 展开动画静态与契约测试。
 * Run with: node --test --test-timeout=15000 core/test/s34a-desktop-shelf.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('C# 5 syntax & zero Explorer DLL injection invariants on §3.4A files', () => {
  const csDir = path.join(ROOT, 'src');
  const allCs = fs.readdirSync(csDir)
    .filter((f) => f.endsWith('.cs'))
    .map((f) => read(path.join('src', f)))
    .join('\n');

  assert.ok(!/\b(?:LoadLibrary[AW]?|CreateRemoteThread|PAGE_EXECUTE(?:_READ|_READWRITE|_WRITECOPY)?|WINEVENT_INCONTEXT)\b/.test(allCs),
    'zero Explorer DLL injection symbols across src/*.cs');

  const shelfCsFiles = ['src/DesktopShelfStore.cs', 'src/DesktopShelfIcons.cs', 'src/DesktopShelfWindows.cs', 'src/DesktopShelf.cs', 'src/MainWindow.Shelf.cs'];
  for (const rel of shelfCsFiles) {
    const code = read(rel);
    assert.ok(!/\bvar\s*\(|(?:^|[\s(=,+?:])\$"[^"\r\n]*\{|\?\.[A-Za-z_]|\bnameof\s*\(|\busing\s+var\b/.test(code),
      rel + ' obeys C# 5 syntax rules');
  }
});

test('non-destructive pure-reference policy: shelf never moves or deletes user files', () => {
  const manager = read('src/DesktopShelf.cs').split('internal static class DesktopShelfSelfTest')[0];
  const windows = read('src/DesktopShelfWindows.cs');
  const icons = read('src/DesktopShelfIcons.cs');
  const cmd = read('src/MainWindow.Shelf.cs');
  for (const [name, src] of [['DesktopShelf.cs', manager], ['DesktopShelfWindows.cs', windows], ['DesktopShelfIcons.cs', icons], ['MainWindow.Shelf.cs', cmd]]) {
    assert.ok(!/\bFile\.(?:Move|Delete)\b|\bDirectory\.(?:Move|Delete)\b/.test(src),
      name + ' must never move or delete user files on disk');
  }
  const store = read('src/DesktopShelfStore.cs');
  const fileOps = store.match(/\b(?:File|Directory)\.(?:Move|Delete)\b/g) || [];
  assert.ok(fileOps.length <= 3, 'DesktopShelfStore only uses File.Delete/Move inside atomic Save()');
  assert.ok(store.includes('File.WriteAllText(tmp, serialized'), 'DesktopShelfStore uses .tmp atomic write');
});

test('zero-overhead default off, ini rollback switches, and CLI flags are wired', () => {
  const engine = read('src/Engine.cs');
  const options = read('src/Options.cs');
  const program = read('src/Program.cs');
  const commands = read('src/MainWindow.Commands.cs');
  const state = read('src/MainWindow.State.cs');

  assert.ok(options.includes('--no-shelf') && options.includes('--shelf-selftest'),
    'Options.cs supports --no-shelf and --shelf-selftest');
  assert.ok(program.includes('DesktopShelfSelfTest.Run()'),
    'Program.cs invokes DesktopShelfSelfTest before single-instance mutex');

  assert.ok(engine.includes('Config.GetBool("desktop_shelf_enabled", false)'),
    'desktop_shelf_enabled defaults to false (zero overhead when off)');
  assert.ok(engine.includes('Config.GetBool("desktop_shelf_locked", false)')
    && engine.includes('Config.GetBool("desktop_shelf_mood_accent", true)')
    && engine.includes('Config.GetInt("desktop_shelf_opacity", 72)'),
    'Engine reads desktop_shelf_locked / mood_accent / opacity ini switches');
  assert.ok(engine.includes('DesktopIcons.SetVisible(true, "shelf-off")'),
    'turning off desktop shelf automatically restores native desktop icons if hidden for shelf');
  assert.ok(engine.includes('DesktopShelf.OnFullscreenOrLock'),
    'Engine yields shelf windows on fullscreen / lock screen');
  assert.ok(commands.includes('case "shelf":') && commands.includes('case "desktopShelfEnabled":')
    && commands.includes('case "desktopShelfLocked":') && commands.includes('case "desktopShelfMoodAccent":')
    && commands.includes('case "desktopShelfOpacity":'),
    'MainWindow.Commands routes shelf commands and 4 ini settings');
  assert.ok(state.includes('settings["desktopShelf"] = _engine.DesktopShelf.PanelPayload()'),
    'MainWindow.State exports desktopShelf payload');
});

test('4 animations, single pre-allocated stage, native FileDrop, and DefView/Progman owner binding', () => {
  const store = read('src/DesktopShelfStore.cs');
  const win = read('src/DesktopShelfWindows.cs');
  const interop = read('src/Interop.cs');

  assert.ok(interop.includes('GWL_HWNDPARENT') && interop.includes('SetWindowLongPtr')
    && interop.includes('SHGetFileInfo') && interop.includes('DestroyIcon'),
    'Interop defines GWL_HWNDPARENT, SetWindowLongPtr, SHGetFileInfo, DestroyIcon');

  assert.ok(store.includes('ComputeCardRect') && store.includes('ComputeCenterRect')
    && store.includes('ComputeStripRect') && store.includes('ComputeRadialNodes'),
    'DesktopShelfStore implements pure geometry layout for card/center/strip/radial');

  assert.ok(win.includes('RenderCard(') && win.includes('RenderCenter(')
    && win.includes('RenderStrip(') && win.includes('RenderRadial('),
    'ShelfStageWindow implements all 4 expand animations');
  assert.ok(win.includes('Timeline.SetDesiredFrameRate(') && win.includes(', 60)'),
    'Shelf animations explicitly target 60fps');
  assert.ok(win.includes('DragDrop.DoDragDrop(') && win.includes('DataFormats.FileDrop'),
    'ShelfStageWindow supports native FileDrop drag-out');
  assert.ok(win.includes('DesktopHost.FindDefView()') && win.includes('Native.SetWindowLongPtr(hwnd, Native.GWL_HWNDPARENT'),
    'Shelf windows bind owner to DefView/Progman via GWL_HWNDPARENT');
  assert.ok(!win.includes('WidthProperty') && !win.includes('HeightProperty'),
    'Shelf animations never animate window Width/Height frame-by-frame (GPU RenderTransform + Opacity only)');
});

test('panel UI .desk-subtabs preserves M40 default tab and obeys tabs/CSS invariants', () => {
  const coreJs = read('ui/js/core.js');
  const deskJs = read('ui/js/views-desktop-ai.js');
  const appJs = read('ui/app.js');
  const css = read('ui/style.css');

  assert.ok(coreJs.includes('desktopSubTab: "taskbar"'),
    'desktopSubTab defaults to taskbar so M40 view remains unchanged');
  assert.ok(deskJs.includes('class="sub-tabs desk-subtabs" role="tablist" focusgroup="tablist nomemory"')
    && deskJs.includes('role="tab"') && deskJs.includes('aria-selected=')
    && !deskJs.includes('aria-controls='),
    'desk-subtabs follows modern-web-guidance tabs pattern without aria-controls');
  assert.ok(deskJs.includes('role="tabpanel"') && deskJs.includes('aria-labelledby="deskTabTaskbar"')
    && deskJs.includes('aria-labelledby="deskTabShelf"'),
    'tabpanels reference tabs via aria-labelledby');

  for (const id of ['setShelfEnabled', 'setShelfLocked', 'setShelfMoodAccent', 'setShelfOpacity', 'shelfNewGroupName']) {
    assert.ok(deskJs.includes('for="' + id + '"')
      && (deskJs.includes('id="' + id + '"') || deskJs.includes('switchHtml("' + id + '"')),
      'shelf control ' + id + ' has explicit label[for]');
  }
  assert.ok(deskJs.includes('switchHtml("setShelfEnabled", !!shelf.enabled, true)')
    && deskJs.includes('switchHtml("setShelfLocked", !!shelf.locked, true)')
    && deskJs.includes('switchHtml("setShelfMoodAccent", shelf.moodAccent !== false, true)'),
    'shelf toggles use role="switch"');
  assert.ok(appJs.includes('data-desk-tab') && appJs.includes('openDesktopShelfTab'),
    'app.js wires desk subtab switching and openDesktopShelfTab message');

  assert.ok(css.includes('.desk-subtabs .sub-tab[aria-selected="true"]::after')
    && css.includes('border-block-end: 2px solid var(--neon-a)'),
    'selected desk subtab uses border-block-end pseudo-element indicator');
  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!cssNoComments.includes('in oklch'), 'ui/style.css remains free of in oklch');
  const shadowMatches = cssNoComments.match(/box-shadow\s*:/g) || [];
  const allowedNone = cssNoComments.match(/box-shadow\s*:\s*none/g) || [];
  assert.ok(shadowMatches.length - allowedNone.length <= 4,
    'ui/style.css introduces zero new non-none box-shadow rules');
});
