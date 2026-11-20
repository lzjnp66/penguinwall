// 只看一眼设置页「AI 写动画」那一段长什么样（不需要模型接口）。跑完记得看 m14/ai-block.png。
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { shieldIni } from '../lib/ini.mjs';
import { exe, suiteDir, outDir } from '../lib/env.mjs';

const root = suiteDir(import.meta.url);
const out = outDir(import.meta.url);
const drive = path.join(out, 'drive-shot.js');
const shot = path.join(out, 'ai-block.png');

fs.writeFileSync(drive, `(function () {
  var went = false;
  function tick() {
    if (!went) {
      var nav = document.querySelector('[data-view="settings"]');
      if (nav) nav.click();
      went = true;
    }
    var fields = document.querySelector('.llm-fields');
    if (fields) fields.scrollIntoView({ block: 'center' });
    setTimeout(tick, 600);
  }
  setTimeout(tick, 300);
})();`, 'utf8');

const ini = shieldIni();
try {
  fs.rmSync(shot, { force: true });
  // 为了看清「已保存」的提示，临时给一个 key；跑完 ini 会原样还原。
  ini.ensure('llm_key', 'sk-layout-probe');
  ini.ensure('llm_hint', '满屏大字 + 霓虹扫光，安静的段落静止');
  const child = spawn(exe, ['--eval-file', drive, '--ui-shot', shot, '--ui-shot-at', '9',
    '--seconds', '14', '--no-tray', '--no-dialog', '--log', path.join(out, 'ai-block.log')], { stdio: 'ignore' });
  await new Promise((resolve) => { child.on('exit', resolve); setTimeout(resolve, 40000); });
} finally {
  await new Promise((r) => setTimeout(r, 1000));
  ini.restore();
}
console.log(fs.existsSync(shot) ? 'shot ' + Math.round(fs.statSync(shot).size / 1024) + ' KB -> ' + shot : 'no shot');
