// M36 · 字幕底衬验收（零 token，零桌面接管，不起 exe）
//
// 背景：内置渲染器把白字直接压在壁纸上，**完全没有底衬**。亮视频壁纸上实测文字带亮度 252.6/255
// ——白底白字，对比度 1.0:1，整行看不见（用户反馈「歌词在某些视频壁纸上显示不清楚」）。
//
// 做法：在 docs/samples/lyric-sandbox.html 里装渲染器，把画布**合成到纯白**上量三块亮度：
//   top（上半个画面）/ band（文字带）/ scrimOnly（最底部纯底衬区）。
// 断言：上半个画面不受影响、文字带明显变暗、白字对底衬 ≥4.5:1、开关能整层关掉。
//
// 跑法：/e/nodejs/node.exe tests/m36/scrim.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { suiteDir, outDir } from '../lib/env.mjs';

const root = suiteDir(import.meta.url);
const out = outDir(import.meta.url);
const repo = path.resolve(root, '..', '..');
const sandbox = path.join(repo, 'docs', 'samples', 'lyric-sandbox.html');
const layer = path.join(repo, 'assets', 'lyric', 'lyric-layer.js');

let pass = 0, fail = 0;
function check(ok, name, detail) {
  if (ok) { pass++; console.log('PASS ' + name + (detail ? '   [' + detail + ']' : '')); }
  else { fail++; console.log('FAIL ' + name + '   [' + (detail || '') + ']'); }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
function iab(args) {
  return execFileSync('alma', ['iab'].concat(args), { encoding: 'utf8', timeout: 120000, shell: true }).trim();
}

// 只用单引号，外层用双引号交给 shell —— 避免引号打架
const MEASURE = [
  '(()=>{var c=document.getElementById(\'penguin-lyric-layer\');',
  'if(!c)return JSON.stringify({error:\'no layer\'});',
  'var ctx=c.getContext(\'2d\'),w=c.width,h=c.height,im=ctx.getImageData(0,0,w,h).data;',
  'function bm(y0,y1){var s=0,n=0;for(var y=Math.floor(h*y0);y<Math.floor(h*y1);y++){',
  'for(var x=0;x<w;x+=3){var i=(y*w+x)*4,a=im[i+3]/255;',
  'var r=im[i]*a+255*(1-a),g=im[i+1]*a+255*(1-a),b=im[i+2]*a+255*(1-a);',
  's+=0.2126*r+0.7152*g+0.0722*b;n++;}}return +(s/n).toFixed(1);}',
  'return JSON.stringify({top:bm(.05,.35),band:bm(.72,.95),scrimOnly:bm(.965,1.0)});})()'
].join('');

function fileUrl(p, q) {
  return 'file:///' + p.replace(/\\/g, '/') + (q ? '?' + q : '');
}

async function measure(url, label) {
  iab(['goto', '"' + url + '"']);
  await sleep(1500);
  iab(['viewport', '1280', '800']);
  await sleep(2500);   // 沙盒每帧重画，等几帧把 doc 吃进去
  let text = '';
  for (let i = 0; i < 6; i++) {
    text = iab(['eval', '"' + MEASURE + '"']);
    if (text.indexOf('band') >= 0) break;
    await sleep(500);
  }
  let value = null;
  try {
    const line = text.split('\n').map((l) => l.trim()).filter((l) => l.charAt(0) === '{').pop();
    value = JSON.parse(line);
  } catch (e) { }
  console.log('  ' + label + ': ' + text.replace(/\s+/g, ' ').slice(0, 110));
  return value;
}

const lum = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };

// ---------- 1) 当前渲染器（带底衬）
const on = await measure(fileUrl(sandbox, 'layer=' + encodeURIComponent(layer.replace(/\\/g, '/'))), '当前渲染器');
check(!!on && !on.error, 'S1 沙盒里装上渲染器并量到画布', on ? JSON.stringify(on) : 'null');
let ratio = 0;
if (on && !on.error) {
  check(Math.abs(on.top - 255) <= 1, 'S2 上半个画面不受底衬影响（合成到白仍 255）', 'top=' + on.top);
  check(on.band < 200, 'S3 文字带明显变暗（旧版实测 252.6）', 'band=' + on.band);
  check(on.scrimOnly < 150, 'S4 纯底衬区够暗', 'scrimOnly=' + on.scrimOnly);
  ratio = (1.0 + 0.05) / (lum(on.scrimOnly) + 0.05);
  check(ratio >= 4.5, 'S5 白字对底衬对比度 ≥4.5:1（旧版 1.0:1，等于看不见）', ratio.toFixed(2) + ':1');
}

// ---------- 2) 关掉开关 → 必须回到无底衬
const offFile = path.join(out, 'off-probe.js');
fs.writeFileSync(offFile, fs.readFileSync(layer, 'utf8') + '\nwindow.__penguinScrim = false;\n', 'utf8');
const off = await measure(fileUrl(sandbox, 'layer=' + encodeURIComponent(offFile.replace(/\\/g, '/'))), '关掉底衬');
check(!!off && !off.error, 'S6 关掉开关后仍能装上渲染器', off ? JSON.stringify(off) : 'null');
if (off && !off.error) {
  check(off.band > 245 && off.scrimOnly > 245, 'S7 window.__penguinScrim=false 能整层关掉（回到 253/255）',
    'band=' + off.band + ' scrimOnly=' + off.scrimOnly);
  check(!!on && !on.error && on.scrimOnly < off.scrimOnly - 50, 'S8 开/关差异可测量（差值 >50）',
    on && !on.error ? ('on=' + on.scrimOnly + ' off=' + off.scrimOnly) : 'on 缺失');
}

fs.rmSync(offFile, { force: true });
fs.writeFileSync(path.join(out, 'scrim-result.json'),
  JSON.stringify({ on: on || null, off: off || null, contrast: +ratio.toFixed(2), at: new Date().toISOString() }, null, 1), 'utf8');

console.log('');
if (fail === 0) console.log('ALL PASS  (' + pass + '/' + (pass + fail) + ' assertions)');
else console.log(fail + ' FAILURE(S)  (' + pass + '/' + (pass + fail) + ' assertions)');
process.exit(fail === 0 ? 0 : 1);