/* BUG-011 静态与契约测试：
 * - 彻底禁止进程内 ShellExecute / UseShellExecute=true（防外壳扩展 DLL 崩溃与 WH_MOUSE_LL 挂死）
 * - OpenPath / RevealInExplorer 走 explorer.exe + UseShellExecute=false，含路径规范化与去抖
 * - 收纳盒与灵动岛磁贴拖出阈值 12px (144.0)、收起即禁用 IsHitTestVisible 并清理按压态
 * Run with: node --test --test-timeout=15000 core/test/bug-011.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('C# 5.0 语法与零 Explorer DLL 注入约束（BUG-011 改动文件）', () => {
  const csDir = path.join(ROOT, 'src');
  const allCs = fs.readdirSync(csDir)
    .filter((f) => f.endsWith('.cs'))
    .map((f) => read(path.join('src', f)))
    .join('\n');

  assert.ok(!/\b(?:LoadLibrary[AW]?|CreateRemoteThread|PAGE_EXECUTE(?:_READ|_READWRITE|_WRITECOPY)?|WINEVENT_INCONTEXT)\b/.test(allCs),
    'zero Explorer DLL injection symbols across src/*.cs');

  const targets = [
    'src/Interop.cs',
    'src/IslandNotifications.cs',
    'src/DesktopShelfWindows.cs',
    'src/DynamicIslandWindow.cs',
    'src/DynamicIsland.cs',
  ];
  for (const rel of targets) {
    const code = read(rel);
    assert.ok(!/\bvar\s*\(|(?:^|[\s(=,+?:])\$"[^"\r\n]*\{|\?\.[A-Za-z_]|\bnameof\s*\(|\busing\s+var\b|\bout\s+var\b/.test(code),
      rel + ' obeys C# 5 syntax rules');
  }
});

test('BUG-011：全仓零进程内 ShellExecute 与 UseShellExecute=true', () => {
  const csDir = path.join(ROOT, 'src');
  for (const f of fs.readdirSync(csDir).filter((name) => name.endsWith('.cs'))) {
    const code = read(path.join('src', f));
    assert.ok(!/DllImport\([^)]*shell32[^)]*\)[\s\S]{0,160}\bShellExecute\b/.test(code),
      `${f} must not P/Invoke ShellExecute`);
    assert.ok(!/\bShellExecute\s*\(/.test(code),
      `${f} must not call ShellExecute(`);
    assert.ok(!/UseShellExecute\s*=\s*true/.test(code),
      `${f} must not set UseShellExecute = true`);
  }
});

test('BUG-011：Interop.cs 进程外 explorer.exe 启动、路径规范化与去抖', () => {
  const interop = read('src/Interop.cs');
  assert.ok(interop.includes('NormalizeLaunchPath(')
    && interop.includes('FormatExplorerPathArgument(')
    && interop.includes('IsDuplicateOpenWithinWindow(')
    && interop.includes('ShouldThrottleDuplicateOpen(')
    && interop.includes('ResolveExplorerExePath('),
    'Interop.cs provides path normalization, quoting, and debounce helpers');
  assert.ok(interop.includes('psi.UseShellExecute = false;')
    && interop.includes('psi.FileName = ResolveExplorerExePath();')
    && interop.includes('"/select," + FormatExplorerPathArgument(clean)'),
    'OpenPath and RevealInExplorer launch explorer.exe out-of-process with UseShellExecute = false');
  assert.ok(interop.includes('cmd.UseShellExecute = false;')
    && interop.includes('"/d /c start \\"\\" " + arg'),
    'Interop.cs fallback uses out-of-process cmd start without ShellExecute');

  const notify = read('src/IslandNotifications.cs');
  assert.ok(notify.includes('Native.OpenPath(exePath);'),
    'IslandNotifications.cs routes executable launch through Native.OpenPath');
});

test('BUG-011：收纳盒与灵动岛防误触拖出、收起禁命中与按压态清理', () => {
  const shelf = read('src/DesktopShelfWindows.cs');
  assert.ok(shelf.includes('dx * dx + dy * dy >= 144.0')
    && !shelf.includes('dx * dx + dy * dy >= 36.0'),
    'DesktopShelfWindows raises drag threshold to 12px (144.0)');
  assert.ok(shelf.includes('ClearTilePressState()')
    && shelf.includes('_backdrop.IsHitTestVisible = false;')
    && shelf.includes('_canvas.IsHitTestVisible = false;')
    && shelf.includes('if (_animatingClose) return;'),
    'DesktopShelfWindows clears press state and disables hit-testing immediately on close');

  const island = read('src/DynamicIslandWindow.cs');
  assert.ok(island.includes('dx * dx + dy * dy >= 144.0')
    && !island.includes('dx * dx + dy * dy >= 36.0'),
    'DynamicIslandWindow raises drag threshold to 12px (144.0)');
  assert.ok(island.includes('ClearTilePressState()')
    && island.includes('_expandedHost.IsHitTestVisible = (target == IslandVisualMode.Expanded);')
    && island.includes('if (_visualMode != IslandVisualMode.Expanded) return;'),
    'DynamicIslandWindow clears press state and gates hit-testing on mode transition');

  const selfTest = read('src/DynamicIsland.cs');
  assert.ok(selfTest.includes('Native.NormalizeLaunchPath(')
    && selfTest.includes('Native.FormatExplorerPathArgument(')
    && selfTest.includes('Native.IsDuplicateOpenWithinWindow('),
    'DynamicIslandSelfTest covers BUG-011 path normalization and debounce');

  const bugsMd = read('docs/bugs.md');
  assert.ok(/\*\*BUG-011\*\*[^\n]*(?:已编码待验|已修复)/.test(bugsMd),
    'BUG-011 marked as 已编码待验 or 已修复 in docs/bugs.md');
});
