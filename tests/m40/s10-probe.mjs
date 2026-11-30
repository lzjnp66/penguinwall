import fs from 'node:fs';
const real = fs.readFileSync('ui/app.js', 'utf8');

// 复刻改后的判据逻辑（与 tests/m40/run.mjs 一致）
function s10(appJs) {
  const hasDeskSectionTitle = appJs.includes('<h3>桌面与任务栏</h3>')
    || appJs.includes('sectionHead("桌面与任务栏")');
  const hasStaleDeskTitle = appJs.includes('sectionHead("桌面挂载")')
    || appJs.includes('<h3>桌面挂载</h3>');
  return hasDeskSectionTitle && !hasStaleDeskTitle
    && appJs.includes('<label for="setTaskbarMode">')
    && appJs.includes('<label for="setTaskbarDynamic">')
    && appJs.includes('<label for="setTaskbarMaxMode">')
    && appJs.includes('<label for="setTaskbarTint">')
    && appJs.includes('<label for="setDesktopDblClick">')
    && appJs.includes('<label for="setDesktopIconsHotkey">')
    && appJs.includes('<label for="setIconAutoRestore">')
    && appJs.includes('<label for="iconSnapshotName">')
    && appJs.includes('<label for="iconSnapshotSelect">')
    && appJs.includes('switchHtml("setTaskbarDynamic", s.taskbarDynamic !== false, true)')
    && appJs.includes('switchHtml("setDesktopDblClick", !!s.desktopDblClick, true)')
    && appJs.includes('switchHtml("setIconAutoRestore", !!s.iconLayoutAutoRestore, true)');
}

const cases = [
  ['真实源码（应 PASS）', real, true],
  ['标题改成旧名 <h3>桌面挂载</h3>（应 FAIL）', real.replace('<h3>桌面与任务栏</h3>', '<h3>桌面挂载</h3>'), false],
  ['标题改成旧名 sectionHead 写法（应 FAIL）',
    real.replace('<div class="section-head"><h3>桌面与任务栏</h3>', '<div class="section-head">' + 'sectionHead("桌面挂载")'), false],
  ['删掉一个 label setTaskbarTint（应 FAIL）', real.replace('<label for="setTaskbarTint">', '<span>'), false],
  ['删掉一个 switchHtml setIconAutoRestore（应 FAIL）',
    real.replace('switchHtml("setIconAutoRestore", !!s.iconLayoutAutoRestore, true)', ''), false],
  ['换回 sectionHead 写法且语义正确（应 PASS，兼容旧写法）',
    real.replace('<div class="section-head"><h3>桌面与任务栏</h3>', '<div class="section-head">' + 'sectionHead("桌面与任务栏")'), true],
];

let ok = true;
for (const [name, content, expect] of cases) {
  const got = s10(content);
  const pass = got === expect;
  if (!pass) ok = false;
  console.log(`${pass ? 'OK  ' : 'BAD '} ${name}  -> got=${got} expect=${expect}`);
}
console.log(ok ? '\n反证全部符合预期：判据未放宽' : '\n⚠️ 有反证不符合预期');
process.exit(ok ? 0 : 1);
