// M18 冒烟：打开动画库页拍一张，看布局有没有崩。
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

import { exe, suiteDir, outDir } from '../lib/env.mjs';

const root = suiteDir(import.meta.url);
const out = outDir(import.meta.url);
const driver = path.join(out, 'drive-smoke.js');
fs.writeFileSync(driver, `(function () {
  var post = function (t) { window.chrome.webview.postMessage(JSON.stringify({ cmd: 'log', text: 'probe: ' + t })); };
  function tick() {
    var nav = document.querySelector('[data-view="lyrics"]');
    if (!nav) { post('no nav'); return; }
    nav.click();
    setTimeout(function () {
      post('nav ok view=' + (document.getElementById('viewTitle') || {}).textContent);
      post('rows=' + document.querySelectorAll('.lyb-row').length
           + ' detail=' + (document.querySelector('.lyb-detail h2') || {}).textContent);
    }, 800);
  }
  setTimeout(tick, 1200);
})();
`, 'utf8');

const shot = path.join(out, 'smoke.png');
fs.rmSync(shot, { force: true });
const log = path.join(out, 'smoke.log');
fs.rmSync(log, { force: true });
const child = spawn(exe, ['--music-lx', 'wy:347230:320k', '--music-volume', '0', '--no-tray', '--no-dialog',
  '--eval-file', driver, '--ui-shot', shot, '--ui-shot-at', '6', '--seconds', '20', '--log', log], { stdio: 'ignore' });
await new Promise((resolve) => { child.on('exit', resolve); setTimeout(resolve, 40000); });
await new Promise((r) => setTimeout(r, 800));
const text = fs.existsSync(log) ? fs.readFileSync(log, 'utf8') : '';
for (const line of text.split('\n')) if (/probe:|library:|js error/.test(line)) console.log(line.slice(0, 200));
console.log('shot: ' + (fs.existsSync(shot) ? Math.round(fs.statSync(shot).size / 1024) + ' KB' : 'missing'));
