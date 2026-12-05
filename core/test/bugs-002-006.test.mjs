/* BUG-001 归档核对 + BUG-002 ~ BUG-006 静态与契约测试。
 * Run with: node --test --test-timeout=15000 core/test/bugs-002-006.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('C# 5.0 语法与零 Explorer DLL 注入约束（含新增 IslandNotifications.cs）', () => {
  const csDir = path.join(ROOT, 'src');
  const allCs = fs.readdirSync(csDir)
    .filter((f) => f.endsWith('.cs'))
    .map((f) => read(path.join('src', f)))
    .join('\n');

  assert.ok(!/\b(?:LoadLibrary[AW]?|CreateRemoteThread|PAGE_EXECUTE(?:_READ|_READWRITE|_WRITECOPY)?|WINEVENT_INCONTEXT)\b/.test(allCs),
    'zero Explorer DLL injection symbols across src/*.cs');

  const targets = [
    'src/Interop.cs',
    'src/DesktopShelfIcons.cs',
    'src/DesktopShelfStore.cs',
    'src/DesktopShelfWindows.cs',
    'src/DesktopShelf.cs',
    'src/IslandNotifications.cs',
    'src/DynamicIslandStore.cs',
    'src/DynamicIslandWindow.cs',
    'src/DynamicIsland.cs',
    'src/MainWindow.Island.cs',
    'src/MainWindow.Commands.cs',
    'src/Engine.cs',
  ];
  for (const rel of targets) {
    const code = read(rel);
    assert.ok(!/\bvar\s*\(|(?:^|[\s(=,+?:])\$"[^"\r\n]*\{|\?\.[A-Za-z_]|\bnameof\s*\(|\busing\s+var\b|\bout\s+var\b/.test(code),
      rel + ' obeys C# 5 syntax rules');
  }
});

test('BUG-001 已归档于 671c514，且 BUG-002~006 状态已同步更新', () => {
  const bugsMd = read('docs/bugs.md');
  assert.ok(bugsMd.includes('| **BUG-001** |') && bugsMd.includes('671c514') && bugsMd.includes('✅ 已修复'),
    'BUG-001 must be archived in Section 3 with commit 671c514');
  assert.ok(!bugsMd.includes('### BUG-001'),
    'BUG-001 should no longer remain in pending Section 2');
  for (const id of ['BUG-002', 'BUG-003', 'BUG-004', 'BUG-005', 'BUG-006']) {
    assert.ok(bugsMd.includes(id), `${id} present in docs/bugs.md`);
  }
});

test('BUG-002：玻璃收纳盒动画时长放慢至 260-420ms 且保持 60fps GPU-only', () => {
  const win = read('src/DesktopShelfWindows.cs');
  assert.ok(win.includes('TimeSpan.FromMilliseconds(260)'), 'CloseAnimated uses smooth 260ms');
  assert.ok(win.includes('TimeSpan.FromMilliseconds(360)'), 'RenderCard / hub cards use >=360ms');
  assert.ok(win.includes('TimeSpan.FromMilliseconds(380)'), 'RenderStrip uses 380ms');
  assert.ok(win.includes('TimeSpan.FromMilliseconds(400)'), 'RenderCenter / RenderHubSector use 400ms');
  assert.ok(win.includes('TimeSpan.FromMilliseconds(420)'), 'RenderRadial uses 420ms');
  assert.ok(win.includes('Timeline.SetDesiredFrameRate(') && win.includes(', 60)'), '60fps enforced');
  assert.ok(!win.includes('WidthProperty') && !win.includes('HeightProperty'), 'no frame-by-frame Width/Height animation');
});

test('BUG-003：收纳盒与灵动岛 ScrollViewer 使用自定义玻璃细滚动条', () => {
  const shelfWin = read('src/DesktopShelfWindows.cs');
  const islandWin = read('src/DynamicIslandWindow.cs');
  assert.ok(shelfWin.includes('ApplyGlassScrollStyle(ScrollViewer sv, Color accent)')
    && /TargetType=\\?"\{x:Type ScrollBar\}\\?"/.test(shelfWin)
    && shelfWin.includes('sv.Resources[typeof(ScrollBar)] = st'),
    'ShelfTheme defines arrowless glass ScrollBar style');
  assert.ok(shelfWin.includes('ShelfTheme.ApplyGlassScrollStyle(sv, accent)'),
    'DesktopShelfWindows applies glass scrollbar to grid and strip ScrollViewers');
  assert.ok(islandWin.includes('ShelfTheme.ApplyGlassScrollStyle(_stashScroll, _accent)'),
    'DynamicIslandWindow applies glass scrollbar to stash ScrollViewer');
});

test('BUG-004：高 DPI 清晰度改造（分离光晕层、Display 文本模式与 SHIL_JUMBO/EXTRALARGE 图标）', () => {
  const icons = read('src/DesktopShelfIcons.cs');
  const interop = read('src/Interop.cs');
  const shelfWin = read('src/DesktopShelfWindows.cs');
  const islandWin = read('src/DynamicIslandWindow.cs');

  assert.ok(interop.includes('SHGetImageList') && interop.includes('SHIL_JUMBO') && interop.includes('SHIL_EXTRALARGE'),
    'Interop declares SHGetImageList + SHIL_JUMBO/EXTRALARGE');
  assert.ok(icons.includes('ExtractFromImageList(shfi.iIcon, Native.SHIL_JUMBO)')
    && icons.includes('IsCornerPaddedJumbo(jumbo)')
    && icons.includes('ExtractFromImageList(shfi.iIcon, Native.SHIL_EXTRALARGE)'),
    'DesktopShelfIcons upgrades extraction to JUMBO/EXTRALARGE with corner-pad detection');
  assert.ok(shelfWin.includes('ConfigureCrispWindow(')
    && shelfWin.includes('TextFormattingMode.Display')
    && shelfWin.includes('CreateLayeredGlassShell('),
    'ShelfTheme configures crisp Display text mode and separates glow Effect layer');
  assert.ok(islandWin.includes('ShelfTheme.ConfigureCrispWindow(this)')
    && islandWin.includes('DecodePixelWidth = 160')
    && islandWin.includes('_expandedGlow'),
    'DynamicIslandWindow uses crisp window config, 160px cover decode, and separated glow layer');
});

test('BUG-005：一级纯图标入口（无「常用」文案）、灵动自适应扇形展开与灵动岛末尾总图标', () => {
  const store = read('src/DesktopShelfStore.cs');
  const shelfWin = read('src/DesktopShelfWindows.cs');
  const shelf = read('src/DesktopShelf.cs');
  const islandWin = read('src/DynamicIslandWindow.cs');
  const mainIsland = read('src/MainWindow.Island.cs');

  assert.ok(store.includes('ComputeHubSector(') && store.includes('ComputeSectorCardPositions(') && store.includes('LoadWithHub('),
    'DesktopShelfStore provides hub persistence and adaptive sector geometry');
  assert.ok(shelfWin.includes('class ShelfHubWindow') && shelfWin.includes('BuildHubGlyph(') && shelfWin.includes('ShowHubSector('),
    'DesktopShelfWindows implements Level-1 ShelfHubWindow and radial sector overlay');
  assert.ok(!shelfWin.includes('"常用"') && !islandWin.includes('"常用"'),
    'neither shelf hub nor island quick bar renders the literal text 常用');
  assert.ok(shelf.includes('OpenHubFromAnchor(') && shelf.includes('GetQuickItems('),
    'DesktopShelf exposes OpenHubFromAnchor and GetQuickItems');
  assert.ok(islandWin.includes('_quickItemsPanel') && islandWin.includes('_btnShelfHub')
    && islandWin.includes('OpenShelfHubRequested'),
    'DynamicIslandWindow places quick items strip with master hub icon at the end');
  assert.ok(mainIsland.includes('RequestOpenShelfHub'),
    'MainWindow.Island routes RequestOpenShelfHub to DesktopShelf.OpenHubFromAnchor');
});

test('BUG-006：灵动岛微信等消息提醒监听、隐私保护与零开销关闭', () => {
  const buildCmd = read('build.cmd');
  const notifyCs = read('src/IslandNotifications.cs');
  const island = read('src/DynamicIsland.cs');
  const islandWin = read('src/DynamicIslandWindow.cs');
  const engine = read('src/Engine.cs');
  const commands = read('src/MainWindow.Commands.cs');
  const coreJs = read('ui/js/core.js');
  const deskJs = read('ui/js/views-desktop-ai.js');

  assert.ok(buildCmd.includes('UIAutomationClient.dll') && buildCmd.includes('UIAutomationTypes.dll'),
    'build.cmd links UIAutomationClient and UIAutomationTypes');
  assert.ok(notifyCs.includes('class IslandNotificationMonitor')
    && notifyCs.includes('IslandNotifyPolicy')
    && notifyCs.includes('HandleShellHookFlash')
    && notifyCs.includes('ActivateExternalWindow')
    && notifyCs.includes('IAudioSessionManager2')
    && notifyCs.includes('IAudioMeterInformation')
    && notifyCs.includes('IsChatAudioRisingEdge')
    && notifyCs.includes('HasUnreadTitleHint')
    && notifyCs.includes('wechatappex')
    && notifyCs.includes('EVENT_OBJECT_CREATE')
    && notifyCs.includes('EVENT_OBJECT_NAMECHANGE'),
    'IslandNotifications implements multi-channel WeChat 3.x/4.x + Win11 monitor and safe window activation');
  assert.ok(islandWin.includes('RegisterShellHookWindow') && islandWin.includes('HSHELL_FLASH')
    && islandWin.includes('ShowNotification(') && islandWin.includes('_notifyBanner'),
    'DynamicIslandWindow handles HSHELL_FLASH and renders compact/expanded notification alerts');
  assert.ok(/_notifyPeekActive = true;[\s\S]{0,80}RefreshCompactLabels\(\);/.test(islandWin),
    'DynamicIslandWindow activates _notifyPeekActive before RefreshCompactLabels on first alert');
  assert.ok(engine.includes('Config.GetBool("dynamic_island_notify_enabled", false)')
    && engine.includes('Config.GetBool("dynamic_island_notify_privacy", true)')
    && engine.includes('Config.Get("dynamic_island_notify_scope", "chat")'),
    'Engine defaults notify_enabled=false, notify_privacy=true, scope=chat');
  assert.ok(commands.includes('case "dynamicIslandNotifyEnabled":')
    && commands.includes('case "dynamicIslandNotifyPrivacy":')
    && commands.includes('case "dynamicIslandNotifyScope":'),
    'MainWindow.Commands routes all 3 notification settings');
  assert.ok(island.includes('SyncNotificationMonitor()') && island.includes('TriggerTestNotification('),
    'DynamicIsland manages zero-overhead monitor lifecycle and test trigger');
  assert.ok(coreJs.includes('notifyEnabled: false') && coreJs.includes('notifyPrivacy: true'),
    'core.js initializes notification defaults');
  for (const id of ['setIslandNotifyEnabled', 'setIslandNotifyPrivacy', 'setIslandNotifyScope']) {
    assert.ok(deskJs.includes('for="' + id + '"')
      && (deskJs.includes('id="' + id + '"') || deskJs.includes('switchHtml("' + id + '"')),
      'island notification control ' + id + ' has explicit label[for]');
  }
  assert.ok(deskJs.includes('data-island-action="testNotify"'),
    'views-desktop-ai.js includes testNotify button');
  assert.ok(deskJs.includes('消息监听：'),
    'views-desktop-ai.js renders explicit message monitoring status badge');
});
