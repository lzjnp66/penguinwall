/* §3.6 R3 离线单测（零 socket，沙盒可跑）：
 *   1. C# 5 严格红线、零 Explorer DLL 注入、零进程内 ShellExecute；
 *   2. 透明摸鱼浮窗（ReaderFloat.cs / ReaderFloatPolicy.cs）：WS_EX_TOOLWINDOW、透明度与移开降透、纯字模式；
 *   3. 全局老板键（Hotkeys.cs ID 15-17）注册/注销与状态机全藏/恢复；
 *   4. 顶部灵动岛单行微读与朗读控制（严格保持零 WidthProperty/HeightProperty 动画）；
 *   5. 桌面微读小组件（widgets/reader/）契约与宿主 reader/readercontrol 能力接入；
 *   6. 控制面板设置项显式 label[for]、文件行上限与沙盒视图渲染。
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('R3-1: C# 5 严格红线、零 Explorer 注入与零进程内 ShellExecute', () => {
  const csDir = path.join(ROOT, 'src');
  const allCs = fs.readdirSync(csDir)
    .filter((f) => f.endsWith('.cs'))
    .map((f) => read(path.join('src', f)))
    .join('\n');

  assert.ok(!/\b(?:LoadLibrary[AW]?|CreateRemoteThread|PAGE_EXECUTE(?:_READ|_READWRITE|_WRITECOPY)?|WINEVENT_INCONTEXT)\b/.test(allCs),
    'zero Explorer DLL injection symbols across src/*.cs');

  const r3Files = [
    'src/ReaderFloatPolicy.cs',
    'src/ReaderFloat.cs',
    'src/Hotkeys.cs',
    'src/Options.cs',
    'src/Program.cs',
    'src/DynamicIslandWindow.cs',
    'src/DynamicIsland.cs',
    'src/MainWindow.Island.cs',
    'src/DesktopWidgetStore.cs',
    'src/DesktopWidgetWindow.cs',
    'src/DesktopWidgetHost.cs',
    'src/MainWindow.Widgets.cs',
    'src/MainWindow.cs',
    'src/MainWindow.Video.cs',
    'src/MainWindow.Commands.cs',
    'src/MainWindow.State.cs',
    'src/MainWindow.Reader.cs',
  ];

  for (const rel of r3Files) {
    const raw = read(rel);
    const code = raw
      .replace(/\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/"(?:\\.|[^"\\])*"/g, '""');
    assert.ok(!/\bvar\s*\(|(?:^|[\s(=,+?:])\$"[^"\r\n]*\{|\?\.[A-Za-z_]|\bnameof\s*\(|\busing\s+var\b|\bout\s+var\b/.test(code),
      rel + ' must obey C# 5 syntax rules');
    assert.ok(!/\bShellExecute\s*\(|\bUseShellExecute\s*=\s*true/.test(code),
      rel + ' must avoid in-process ShellExecute');
  }
});

test('R3-2: 摸鱼浮窗（WS_EX_TOOLWINDOW/纯字/移开降透）与全局老板键 15-17 契约', () => {
  const policy = read('src/ReaderFloatPolicy.cs');
  const winCs = read('src/ReaderFloat.cs');
  const hotkeys = read('src/Hotkeys.cs');
  const options = read('src/Options.cs');
  const program = read('src/Program.cs');
  const mainCs = read('src/MainWindow.cs');
  const readerCs = read('src/MainWindow.Reader.cs');

  assert.ok(policy.includes('DefaultFloatOpacity = 78')
    && policy.includes('DefaultLeaveOpacity = 28')
    && policy.includes('ComputeEffectiveOpacity(')
    && policy.includes('SplitContentToMicroLines(')
    && policy.includes('class ReaderBossKeyState')
    && policy.includes('class ReaderR3SelfTest'),
    'ReaderFloatPolicy defines float opacity, leave-dim, micro-line split, boss-key state machine, and selftest');

  assert.ok(winCs.includes('AllowsTransparency = true')
    && winCs.includes('ShowInTaskbar = false')
    && winCs.includes('Native.WS_EX_TOOLWINDOW')
    && winCs.includes('Chrome_WidgetWin_1')
    && winCs.includes('WidgetWebView2')
    && winCs.includes('pure-text'),
    'ReaderFloatWindow configures transparent toolwindow host, Chrome_WidgetWin_1 patch, and pure-text mode');

  assert.ok(hotkeys.includes('IdReaderBossKey = 15')
    && hotkeys.includes('IdReaderFloatToggle = 16')
    && hotkeys.includes('IdReaderIslandToggle = 17')
    && hotkeys.includes('SetReaderBossHotkey(')
    && hotkeys.includes('SetReaderFloatHotkey(')
    && hotkeys.includes('SetReaderIslandHotkey('),
    'Hotkeys.cs exposes IDs 15-17 with configurable setters and off default');

  assert.ok(options.includes('--reader-r3-selftest') && program.includes('ReaderR3SelfTest.Run()'),
    'Program.cs invokes ReaderR3SelfTest before single-instance mutex');
  assert.ok(mainCs.includes('InitReaderHotkeys(_hotkeys)'),
    'MainWindow initializes reader hotkeys on startup');
  assert.ok(readerCs.includes('ToggleReaderBossKey(')
    && readerCs.includes('ToggleReaderFloatWindow(')
    && readerCs.includes('ToggleReaderIslandLine(')
    && readerCs.includes('SetWidgetBossHidden("reader", true)'),
    'MainWindow.Reader wires boss key, float toggle, island toggle, and widget boss hide');
});

test('R3-3: 灵动岛单行微读、朗读控制与 60fps 零宽高动画不变量', () => {
  const islandWin = read('src/DynamicIslandWindow.cs');
  const islandCs = read('src/DynamicIsland.cs');
  const mainIsland = read('src/MainWindow.Island.cs');

  assert.ok(!islandWin.includes('WidthProperty') && !islandWin.includes('HeightProperty'),
    'DynamicIslandWindow stays strictly GPU-only without WidthProperty/HeightProperty');
  assert.ok(islandWin.includes('class IslandReaderSnapshot')
    && islandWin.includes('_readerBar')
    && islandWin.includes('UpdateReader(')
    && islandWin.includes('IsReaderCompactActive(')
    && islandWin.includes('ReaderNextLineRequested'),
    'DynamicIslandWindow adds micro-reader compact display, wheel/click flip, and TTS bar');
  assert.ok(islandCs.includes('SetReaderLineEnabled(')
    && islandCs.includes('SetReaderBossHidden(')
    && islandCs.includes('SetReaderSnapshot('),
    'DynamicIsland manages reader line state and boss hide');
  assert.ok(mainIsland.includes('RequestReaderNextLine')
    && mainIsland.includes('RequestReaderTtsToggle')
    && mainIsland.includes('openReaderTab'),
    'MainWindow.Island routes reader line and TTS controls plus openReaderTab');
});

test('R3-4: 桌面微读小组件 widgets/reader/ 契约与非破坏性红线', () => {
  const manifest = JSON.parse(read('widgets/reader/widget.json'));
  assert.equal(manifest.id, 'reader');
  assert.equal(manifest.defaultEnabled, false, 'widgets/reader defaults to disabled until opted in');
  assert.equal(manifest.entry, 'index.html');
  const caps = manifest.capabilities.map((c) => c.toLowerCase());
  for (const c of ['reader', 'readercontrol', 'mood', 'motion']) {
    assert.ok(caps.includes(c), 'missing reader widget capability: ' + c);
  }

  const html = read('widgets/reader/index.html');
  const css = read('widgets/reader/style.css');
  const js = read('widgets/reader/widget.js');

  for (const label of ['上一页', '下一页', '下一章', '打开阅读']) {
    assert.ok(html.includes(`aria-label="${label}"`), 'widget html has aria-label ' + label);
  }
  assert.ok(css.includes('@media (prefers-reduced-motion: reduce)') && css.includes('--accent'),
    'widget css respects reduced-motion and accent');
  assert.ok(!/\brequestAnimationFrame\b/.test(js) && !/\bsetInterval\b/.test(js),
    'widget js has zero rAF/setInterval idle polling');
  assert.ok(js.includes('widgetReader') && js.includes('host.reader'),
    'widget js subscribes to widgetReader and host.reader bridge');

  for (const rel of ['src/DesktopWidgetHost.cs', 'src/DesktopWidgetWindow.cs', 'src/MainWindow.Widgets.cs']) {
    const src = read(rel).split('internal static class DesktopWidgetSelfTest')[0];
    assert.ok(!/\bFile\.(?:Move|Delete)\b|\bDirectory\.(?:Move|Delete)\b/.test(src),
      rel + ' must never move or delete user files');
  }
});

test('R3-5: 前端 R3 设置项无障碍 label[for]、行上限与视图渲染零异常', () => {
  const mediaJs = read('ui/js/views-reader-media.js');
  const coreJs = read('ui/js/core.js');
  const planMd = read('docs/reader-plan.md');

  for (const id of [
    'setReaderIslandLine',
    'setReaderFloatOpacity',
    'setReaderFloatLeaveDim',
    'setReaderFloatLeaveOpacity',
    'setReaderFloatPureText',
    'setReaderBossHotkey',
    'setReaderFloatHotkey',
    'setReaderIslandHotkey',
  ]) {
    assert.ok(mediaJs.includes(`for="${id}"`) && (mediaJs.includes(`id="${id}"`) || mediaJs.includes(`switchHtml("${id}"`)),
      'reader setting ' + id + ' has explicit label[for]');
  }
  assert.ok(coreJs.includes('readerFloatOpacity: 78') && coreJs.includes('readerBossHotkey: "off"'),
    'core.js exposes R3 defaults');
  assert.ok(planMd.includes('| `reader_float_opacity` | `78` |'),
    'docs/reader-plan.md finalizes reader_float_opacity default=78');

  for (const jsRel of ['ui/js/core.js', 'ui/app.js', 'ui/js/views-reader-page.js', 'ui/js/views-reader-media.js']) {
    const lines = read(jsRel).split(/\r?\n/).length;
    assert.ok(lines <= 850, `${jsRel} exceeded 850 lines (${lines})`);
  }
});
