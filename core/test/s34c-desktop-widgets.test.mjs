/* §3.4C · 桌面组件插件宿主与黑胶唱片标杆组件静态与契约测试。
 * Run with: node --test --test-timeout=15000 core/test/s34c-desktop-widgets.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('C# 5 syntax & zero Explorer DLL injection invariants on §3.4C files', () => {
  const csDir = path.join(ROOT, 'src');
  const allCs = fs.readdirSync(csDir)
    .filter((f) => f.endsWith('.cs'))
    .map((f) => read(path.join('src', f)))
    .join('\n');

  assert.ok(!/\b(?:LoadLibrary[AW]?|CreateRemoteThread|PAGE_EXECUTE(?:_READ|_READWRITE|_WRITECOPY)?|WINEVENT_INCONTEXT)\b/.test(allCs),
    'zero Explorer DLL injection symbols across src/*.cs');

  const widgetCsFiles = [
    'src/DesktopWidgetStore.cs',
    'src/DesktopWidgetWindow.cs',
    'src/DesktopWidgetHost.cs',
    'src/MainWindow.Widgets.cs',
    'src/Engine.cs',
    'src/Options.cs',
    'src/Program.cs',
    'src/MainWindow.cs',
    'src/MainWindow.Commands.cs',
    'src/MainWindow.State.cs',
  ];
  for (const rel of widgetCsFiles) {
    const code = read(rel);
    assert.ok(!/\bvar\s*\(|(?:^|[\s(=,+?:])\$"[^"\r\n]*\{|\?\.[A-Za-z_]|\bnameof\s*\(|\busing\s+var\b/.test(code),
      rel + ' obeys C# 5 syntax rules');
  }
});

test('path safety & non-destructive policy on desktop widget host', () => {
  const store = read('src/DesktopWidgetStore.cs');
  assert.ok(store.includes('IsSafeEntryPath(') && store.includes('IndexOf(".."'),
    'DesktopWidgetStore validates entry path traversal');
  const fileOps = store.match(/\b(?:File|Directory)\.(?:Move|Delete)\b/g) || [];
  assert.ok(fileOps.length <= 3, 'DesktopWidgetStore only uses File.Delete/Move inside atomic SaveState()');
  assert.ok(store.includes('File.WriteAllText(tmp, serialized'), 'DesktopWidgetStore uses .tmp atomic write');

  const win = read('src/DesktopWidgetWindow.cs');
  const hostMgr = read('src/DesktopWidgetHost.cs').split('internal static class DesktopWidgetSelfTest')[0];
  const cmd = read('src/MainWindow.Widgets.cs');
  for (const [name, src] of [['DesktopWidgetWindow.cs', win], ['DesktopWidgetHost.cs', hostMgr], ['MainWindow.Widgets.cs', cmd]]) {
    assert.ok(!/\bFile\.(?:Move|Delete)\b|\bDirectory\.(?:Move|Delete)\b/.test(src),
      name + ' must never move or delete user files on disk');
  }
});

test('zero-overhead default off, ini rollback switches, CLI flags, Engine/MainWindow/build.cmd wiring', () => {
  const engine = read('src/Engine.cs');
  const options = read('src/Options.cs');
  const program = read('src/Program.cs');
  const commands = read('src/MainWindow.Commands.cs');
  const state = read('src/MainWindow.State.cs');
  const main = read('src/MainWindow.cs');
  const buildCmd = read('build.cmd');

  assert.ok(options.includes('--no-widgets') && options.includes('--widgets-selftest'),
    'Options.cs supports --no-widgets and --widgets-selftest');
  assert.ok(program.includes('DesktopWidgetSelfTest.Run()'),
    'Program.cs invokes DesktopWidgetSelfTest before single-instance mutex');

  assert.ok(engine.includes('Config.GetBool("desktop_widgets_enabled", false)'),
    'desktop_widgets_enabled defaults to false (zero overhead when off)');
  assert.ok(engine.includes('Config.GetBool("desktop_widgets_locked", false)')
    && engine.includes('Config.GetBool("desktop_widgets_mood_accent", true)')
    && engine.includes('Config.GetInt("desktop_widgets_opacity", DesktopWidgetPolicy.DefaultOpacity)'),
    'Engine reads desktop_widgets_* ini switches');
  assert.ok(engine.includes('DesktopWidgets.OnFullscreenOrLock')
    && engine.includes('DesktopWidgets.OnMusicTick')
    && engine.includes('DesktopWidgets.RebindOwners()')
    && engine.includes('DesktopWidgets.SetMotion(')
    && engine.includes('DesktopWidgets.SetMoodColor(')
    && engine.includes('DesktopWidgets.Dispose()'),
    'Engine connects fullscreen/lock yield, music tick, owner rebind, motion, mood color, and Dispose');
  assert.ok(main.includes('HookDesktopWidgetEvents()'),
    'MainWindow wires HookDesktopWidgetEvents');
  assert.ok(commands.includes('case "widgets":')
    && commands.includes('case "desktopWidgetsEnabled":')
    && commands.includes('case "desktopWidgetsLocked":')
    && commands.includes('case "desktopWidgetsMoodAccent":')
    && commands.includes('case "desktopWidgetsOpacity":'),
    'MainWindow.Commands routes widgets command and 4 ini settings');
  assert.ok(state.includes('settings["desktopWidgets"] = _engine.DesktopWidgets.PanelPayload()'),
    'MainWindow.State exports desktopWidgets payload');
  assert.ok(buildCmd.includes('%ROOT%widgets') && buildCmd.includes('%DEPLOY%\\widgets'),
    'build.cmd syncs widgets directory to bin and deploy targets');
});

test('transparent WebView2CompositionControl host invariants and Chrome_WidgetWin_1 ghost patch', () => {
  const win = read('src/DesktopWidgetWindow.cs');

  assert.ok(win.includes('class WidgetWebView2 : WebView2CompositionControl')
    && win.includes('protected override void OnMouseDoubleClick'),
    'DesktopWidgetWindow suppresses duplicate WebView2 OnMouseDoubleClick');
  assert.ok(win.includes('Chrome_WidgetWin_1') && win.includes('WS_EX_TRANSPARENT') && win.includes('-32000'),
    'DesktopWidgetWindow patches WebView2 Chrome_WidgetWin_1 host off-screen and click-through');
  assert.ok(win.includes('DesktopHost.FindDefView()') && win.includes('Native.GWL_HWNDPARENT'),
    'DesktopWidgetWindow binds DefView/Progman owner when unpinned');
  assert.ok(win.includes('WS_EX_NOACTIVATE') && win.includes('WM_MOUSEACTIVATE') && win.includes('MA_NOACTIVATE'),
    'DesktopWidgetWindow avoids stealing foreground focus');
  assert.ok(win.includes('IsMuted = true')
    && win.includes('TrySuspendAsync()')
    && win.includes('SetVirtualHostNameToFolderMapping('),
    'DesktopWidgetWindow mutes widget audio, supports TrySuspendAsync, and maps virtual host');
});

test('vinyl-record benchmark widget contract: manifest, zero idle draw, reduced-motion, and controls', () => {
  const manifest = JSON.parse(read('widgets/vinyl-record/widget.json'));
  assert.equal(manifest.id, 'vinyl-record');
  assert.equal(manifest.entry, 'index.html');
  assert.ok(manifest.width > 0 && manifest.height > 0);
  const caps = manifest.capabilities.map((c) => c.toLowerCase());
  for (const cap of ['music', 'musiccontrol', 'mood', 'motion', 'audio']) {
    assert.ok(caps.includes(cap), 'vinyl-record declares capability ' + cap);
  }

  const html = read('widgets/vinyl-record/index.html');
  const css = read('widgets/vinyl-record/style.css');
  const js = read('widgets/vinyl-record/widget.js');

  assert.ok(html.includes('aria-label="上一首"')
    && html.includes('aria-label="播放或暂停"')
    && html.includes('aria-label="下一首"')
    && html.includes('aria-label="播放进度"'),
    'vinyl-record index.html provides accessible control labels');

  assert.ok(css.includes('@media (prefers-reduced-motion: reduce)')
    && css.includes('animation-play-state: paused')
    && css.includes('.tonearm')
    && css.includes('--accent'),
    'vinyl-record style.css honors reduced-motion, paused disc, tonearm, and accent');

  assert.ok(!/\brequestAnimationFrame\b/.test(js) && !/\bsetInterval\b/.test(js),
    'vinyl-record widget.js has zero requestAnimationFrame or setInterval idle polling');
  assert.ok(js.includes('penguinWidget') && js.includes('widgetTick') && js.includes('widgetVisibility'),
    'vinyl-record widget.js subscribes to host lifecycle and tick messages');
});

test('panel UI .desk-subtabs adds widgets tab while preserving M40 default and CSS invariants', () => {
  const coreJs = read('ui/js/core.js');
  const deskJs = read('ui/js/views-desktop-ai.js');
  const appJs = read('ui/app.js');
  const css = read('ui/style.css');

  assert.ok(coreJs.includes('desktopSubTab: "taskbar"') && coreJs.includes('desktopWidgets:'),
    'core.js keeps desktopSubTab=taskbar default and includes desktopWidgets state');
  assert.ok(deskJs.includes('id="deskTabWidgets"')
    && deskJs.includes('data-desk-tab="widgets"')
    && deskJs.includes('aria-labelledby="deskTabWidgets"')
    && !deskJs.includes('aria-controls='),
    'deskTabWidgets follows modern-web-guidance tabs pattern without aria-controls');
  assert.ok(deskJs.includes('["taskbar", "shelf", "island", "widgets"]'),
    'ArrowLeft/ArrowRight cycles cleanly across all 4 desktop subtabs');

  for (const id of ['setWidgetsEnabled', 'setWidgetsLocked', 'setWidgetsMoodAccent', 'setWidgetsOpacity']) {
    assert.ok(deskJs.includes('for="' + id + '"')
      && (deskJs.includes('id="' + id + '"') || deskJs.includes('switchHtml("' + id + '"')),
      'widgets control ' + id + ' has explicit label[for]');
  }
  assert.ok(deskJs.includes('switchHtml("setWidgetsEnabled", !!dw.enabled, true)')
    && deskJs.includes('switchHtml("setWidgetsLocked", !!dw.locked, true)')
    && deskJs.includes('switchHtml("setWidgetsMoodAccent", dw.moodAccent !== false, true)'),
    'widgets toggles use role="switch"');
  assert.ok(appJs.includes('data-widget-action') && appJs.includes('openDesktopWidgetsTab'),
    'app.js wires widget action selectors and openDesktopWidgetsTab message');

  const cssNoComments = css.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(!cssNoComments.includes('in oklch'), 'ui/style.css remains free of in oklch');
  const shadowMatches = cssNoComments.match(/box-shadow\s*:/g) || [];
  const allowedNone = cssNoComments.match(/box-shadow\s*:\s*none/g) || [];
  assert.ok(shadowMatches.length - allowedNone.length <= 4,
    'ui/style.css introduces zero new non-none box-shadow rules');
});
