import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function readAllMainCs() {
  return fs.readdirSync(path.join(ROOT, 'src'))
    .filter((f) => /^MainWindow.*\.cs$/i.test(f))
    .sort()
    .map((f) => fs.readFileSync(path.join(ROOT, 'src', f), 'utf8'))
    .join('\n');
}

function readAllUiJs() {
  const jsDir = path.join(ROOT, 'ui', 'js');
  const parts = fs.existsSync(jsDir)
    ? fs.readdirSync(jsDir).filter((f) => f.endsWith('.js')).sort().map((f) => fs.readFileSync(path.join(jsDir, f), 'utf8'))
    : [];
  parts.push(fs.readFileSync(path.join(ROOT, 'ui', 'app.js'), 'utf8'));
  return parts.join('\n');
}

test('阶段 C：开机自启三处缺陷契约（路径校验 / 诚实写结果 / 撞单实例静默退出）', () => {
  const settingsCs = fs.readFileSync(path.join(ROOT, 'src/Settings.cs'), 'utf8');
  const optionsCs = fs.readFileSync(path.join(ROOT, 'src/Options.cs'), 'utf8');
  const programCs = fs.readFileSync(path.join(ROOT, 'src/Program.cs'), 'utf8');
  const mainCs = readAllMainCs();

  assert.ok(settingsCs.includes('ParseAutostartExePath('));
  assert.ok(settingsCs.includes('EvaluateAutostartStatus('));
  assert.ok(settingsCs.includes('AutostartStatus(out string registeredPath)'));
  assert.ok(settingsCs.includes('SetAutostart(bool on, out string error)'));
  assert.ok(settingsCs.includes('--tray --silent-if-running'));

  assert.ok(optionsCs.includes('public bool SilentIfRunning;'));
  assert.ok(optionsCs.includes('--silent-if-running'));

  assert.ok(
    programCs.includes('!options.NoDialog && !options.StartHidden && !options.SilentIfRunning'),
    'Program.cs must exit silently on single-instance mutex collision with --tray or --silent-if-running'
  );

  assert.ok(mainCs.includes('case "autostartRepair":'));
  assert.ok(mainCs.includes('settings["autostartStatus"] = autoStatus;'));
  assert.ok(mainCs.includes('bool ok = Settings.SetAutostart(want, out autoErr);'));
});

test('阶段 C：#btnPause 语义分离与 pause_stops_music 开关契约', () => {
  const engineCs = fs.readFileSync(path.join(ROOT, 'src/Engine.cs'), 'utf8');
  const mainCs = readAllMainCs();
  const appJs = readAllUiJs();

  assert.ok(engineCs.includes('public bool PauseStopsMusic { get; private set; }'));
  assert.ok(engineCs.includes('pause_stops_music'));
  assert.ok(engineCs.includes('config.GetBool("pause_stops_music", false)'), 'pause_stops_music must default to false (0)');
  assert.ok(engineCs.includes('if (PauseStopsMusic)'));
  assert.ok(engineCs.includes('public void SetPauseStopsMusic(bool on)'));

  assert.ok(mainCs.includes('case "pauseStopsMusic":'));
  assert.ok(mainCs.includes('settings["pauseStopsMusic"] = _engine.PauseStopsMusic;'));

  const headerMatch = appJs.match(/function renderHeader\(\) \{[\s\S]*?\n  \}/);
  assert.ok(headerMatch, 'renderHeader must exist');
  assert.ok(
    headerMatch[0].includes('btnPause.hidden = (view !== "library")'),
    '#btnPause must only be visible on the library view'
  );
  assert.ok(appJs.includes('setPauseStopsMusic'), 'settings page must expose pauseStopsMusic switch');
});

test('阶段 C：面板去重与单一入口契约（设置页不重复渲染桌面区与 AI 表单）', () => {
  const appJs = readAllUiJs();
  const indexHtml = fs.readFileSync(path.join(ROOT, 'ui/index.html'), 'utf8');

  const settingsMatch = appJs.match(/function renderSettings\(\) \{[\s\S]*?\n  \}/);
  assert.ok(settingsMatch, 'renderSettings must exist');
  const settingsBody = settingsMatch[0];

  assert.ok(!settingsBody.includes('desktopSectionHtml('), 'renderSettings must not duplicate desktopSectionHtml');
  assert.ok(!settingsBody.includes('lyricAiBlock('), 'renderSettings must not duplicate lyricAiBlock');
  assert.ok(settingsBody.includes('data-view="ai"'), 'settings should link to AI workbench');
  assert.ok(settingsBody.includes('data-view="desktop"'), 'settings should link to desktop view');
  assert.ok(settingsBody.includes('data-cmd="autostartRepair"'), 'settings should provide autostartRepair action');

  const aiMatch = appJs.match(/function renderAiWorkbench\(\) \{[\s\S]*?\n  \}/);
  assert.ok(aiMatch && aiMatch[0].includes('lyricAiBlock({ hideActions: true })'), 'AI workbench hides duplicate action buttons');

  const deskSecMatch = appJs.match(/function desktopSectionHtml\([\s\S]*?\n  \}/);
  assert.ok(deskSecMatch && !deskSecMatch[0].includes('setTaskbarMode'), 'desktopSectionHtml must not duplicate #setTaskbarMode select');
  const renderDeskMatch = appJs.match(/function renderDesktop\(\) \{[\s\S]*?\n  \}/);
  assert.ok(
    renderDeskMatch && renderDeskMatch[0].includes('role="radiogroup"') && renderDeskMatch[0].includes('role="radio"'),
    'renderDesktop mode cards must expose radiogroup/radio semantics'
  );

  for (const fn of ['renderMusic', 'renderPlayer', 'lyricOwnBar']) {
    const m = appJs.match(new RegExp('function ' + fn + '\\([^)]*\\) \\{[\\s\\S]*?\\n  \\}'));
    assert.ok(m && !m[0].includes('data-cmd="lyricAi"'), fn + ' must route to AI workbench instead of invoking lyricAi directly');
  }

  const usedCmds = new Set();
  for (const src of [appJs, indexHtml]) {
    for (const m of src.matchAll(/data-cmd=["']([a-zA-Z0-9_-]+)["']/g)) {
      usedCmds.add(m[1]);
    }
  }
  const simpleBlockMatch = appJs.match(/var SIMPLE_CMDS\s*=\s*\{([\s\S]*?)\};/);
  assert.ok(simpleBlockMatch);
  const simpleSet = new Set(Array.from(simpleBlockMatch[1].matchAll(/([a-zA-Z0-9_-]+)\s*:/g)).map((m) => m[1]));
  for (const cmd of usedCmds) {
    assert.ok(appJs.includes('cmd === "' + cmd + '"') || simpleSet.has(cmd), 'missing click handler for data-cmd="' + cmd + '"');
  }
});

test('阶段 C：修改的 C# 文件严格遵守 C# 5 红线', () => {
  for (const rel of ['src/Settings.cs', 'src/Options.cs', 'src/Program.cs', 'src/Engine.cs', 'src/MainWindow.cs']) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const stripped = src
      .replace(/\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/"(?:\\.|[^"\\])*"/g, '""');
    assert.ok(!/\$""/.test(stripped), rel + ' must not use C# 6 string interpolation');
    assert.ok(!/\?\./.test(stripped), rel + ' must not use C# 6 null-conditional operator');
    assert.ok(!/\?\?=/.test(stripped), rel + ' must not use C# 8 null-coalescing assignment');
    assert.ok(!/\bout\s+var\b/.test(stripped), rel + ' must not use C# 7 out var');
  }
});
