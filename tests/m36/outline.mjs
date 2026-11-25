// M36 · 歌词描边 + 阴影验收（零 token，零桌面接管，不起 exe）
//
// 病史（三版都留下记录，别再来一遍）：
//   v1.1.0 底衬加在内置渲染器 → 用户走的是注入模式 + AI 动画层，不经过它，没用。
//   v1.1.1 底衬改到「注入脚本最前一段」→ 技术上罩住所有渲染器了，但**观感不行**：
//          一大块渐变压在动态壁纸上像块黑板，用户要求回滚。
//   v1.1.2 改成**描边 + 阴影**：改的是 canvas 的 fillText 原型，跟着每个字走，
//          不占画面、不受歌词位置变化影响。关掉：ini lyric_outline=0。
//
// 本套件：
//   S 静态：Sources.cs 里确实有 LyricOutline、拼在注入链最前、参数是那组
//   D 动态：把**同一段脚本**从 C# 字面量里抠出来，放进 Chromium，白底上画白字
//          → 断言出现描边（暗像素）且字心仍是白的（可读），无补丁的对照组必须是 0
//
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { suiteDir, outDir } from '../lib/env.mjs';

const root = suiteDir(import.meta.url);
const out = outDir(import.meta.url);
const repo = path.resolve(root, '..', '..');
const sources = path.join(repo, 'src', 'Sources.cs');

let pass = 0, fail = 0;
function check(ok, name, detail) {
  if (ok) { pass++; console.log('PASS ' + name + (detail ? '   [' + detail + ']' : '')); }
  else { fail++; console.log('FAIL ' + name + '   [' + (detail || '') + ']'); }
}

// ---------- S 静态
const src = fs.readFileSync(sources, 'utf8');
check(src.indexOf('LyricOutline') >= 0, 'S1 Sources.cs 里有 LyricOutline');
check(src.indexOf('AddScriptToExecuteOnDocumentCreatedAsync(LyricOutline + _extraScript)') >= 0,
  'S2 注入链把它拼在渲染器之前');
check(src.indexOf('CanvasRenderingContext2D') >= 0 && src.indexOf('P.fillText=function') >= 0,
  'S3 改的是 canvas fillText 原型（不是底衬、不改渲染器）');
check(/rgba\(0,0,0,0\.88\)/.test(src) && /rgba\(0,0,0,0\.55\)/.test(src),
  'S4 描边 0.88 / 阴影 0.55 那组参数');
check(src.indexOf('LyricOverlay.OutlineEnabled') >= 0, 'S5 开关走 ini lyric_outline');
check(src.indexOf('penguin-scrim') < 0, 'S6 底衬已彻底撤掉（源码里不再有 #penguin-scrim）');

// ---------- 从 C# 抠出那段脚本
const startAt = src.indexOf('? "(function(){if(window.__penguinOutline===false)return;');
const endAt = src.indexOf(': "";', startAt);
let script = '';
if (startAt < 0 || endAt < 0) console.log('MISS 脚本字面量');
else {
  script = src.slice(startAt + 2, endAt)
    .replace(/"\s*\r?\n\s*\+\s*"/g, '')
    .replace(/\\"/g, '"')
    .replace(/\\'/g, "'")
    .replace(/^"/, '')
    .replace(/"\s*$/, '');
}
check(script.indexOf('fillText=function') >= 0 && script.indexOf('strokeText') >= 0,
  'D1 抠出的是完整补丁脚本', script.length + ' chars');

// ---------- 两个页面：有补丁 / 无补丁（对照组）
function page(withPatch) {
  return [
    '<!doctype html><meta charset="utf-8">',
    '<style>html,body{margin:0;height:100%;background:#fff;overflow:hidden}</style>',
    '<body>',
    withPatch ? '<script>' + script + '</script>' : '',
    '<script>',
    'var c=document.createElement("canvas");c.id="layer";',
    'c.width=innerWidth;c.height=innerHeight;',
    'document.body.appendChild(c);',
    'var x=c.getContext("2d");',
    'x.font="72px sans-serif";x.textAlign="center";x.textBaseline="middle";',
    'x.fillStyle="#ffffff";',
    'x.fillText("白字压白壁纸",innerWidth/2,innerHeight*0.78);',
    '</script></body>'
  ].join('');
}
const withFile = path.join(out, 'outline-on.html');
const offFile = path.join(out, 'outline-off.html');
fs.writeFileSync(withFile, page(true), 'utf8');
fs.writeFileSync(offFile, page(false), 'utf8');

// 量文字带里「暗像素（描边）」与「亮像素（字心）」的占比
const MEASURE = [
  "(()=>{var c=document.getElementById('layer');",
  "var ctx=c.getContext('2d'),w=c.width,h=c.height,im=ctx.getImageData(0,0,w,h).data;",
  'var dark=0,light=0,total=0;',
  'for(var y=Math.floor(h*0.70);y<Math.floor(h*0.86);y++){',
  'for(var x=0;x<w;x+=2){var i=(y*w+x)*4;',
  'var a=im[i+3]/255;',
  'var r=im[i]*a+255*(1-a),g=im[i+1]*a+255*(1-a),b=im[i+2]*a+255*(1-a);',
  'var l=0.2126*r+0.7152*g+0.0722*b;',
  'total++;if(l<90)dark++;else if(l>235)light++;}}',
  'return JSON.stringify({patch:!!(window.CanvasRenderingContext2D.prototype.__penguinOutline),',
  'darkPct:+(100*dark/total).toFixed(2),lightPct:+(100*light/total).toFixed(2)});})()'
].join('');

function iab(args) {
  return execFileSync('alma', ['iab'].concat(args), { encoding: 'utf8', timeout: 120000, shell: true }).trim();
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function measure(file) {
  iab(['goto', '"file:///' + file.replace(/\\/g, '/') + '"']);
  await sleep(900);
  iab(['viewport', '1280', '800']);
  await sleep(1200);
  const text = iab(['eval', '"' + MEASURE + '"']);
  const line = text.split('\n').map((l) => l.trim()).filter((l) => l.charAt(0) === '{').pop();
  try { return JSON.parse(line); } catch (e) { return null; }
}

const on = await measure(withFile);
const off = await measure(offFile);
console.log('  有描边: ' + JSON.stringify(on));
console.log('  无描边: ' + JSON.stringify(off));

check(!!on && on.patch === true, 'D2 补丁确实挂上了原型', on ? 'patch=' + on.patch : 'null');
check(!!off && off.darkPct < 1, 'D3 对照组（无补丁）白字在白底上几乎没有暗像素', off ? 'dark=' + off.darkPct + '%' : 'null');
if (on && off) {
  check(on.darkPct > 2, 'D4 有描边后出现显著暗像素（黑边）', 'dark=' + on.darkPct + '%');
  check(on.darkPct > off.darkPct * 3 + 1, 'D5 与对照组差异可测量（>3 倍）',
    off.darkPct + '% → ' + on.darkPct + '%');
  check(on.lightPct > off.lightPct * 0.5, 'D6 字心仍是白的（描边没把字填黑）',
    'light=' + on.lightPct + '% vs ' + off.lightPct + '%');
}

fs.writeFileSync(path.join(out, 'outline-result.json'),
  JSON.stringify({ on, off, at: new Date().toISOString() }, null, 1), 'utf8');

console.log('');
if (fail === 0) console.log('ALL PASS  (' + pass + '/' + (pass + fail) + ' assertions)');
else console.log(fail + ' FAILURE(S)  (' + pass + '/' + (pass + fail) + ' assertions)');
process.exit(fail === 0 ? 0 : 1);