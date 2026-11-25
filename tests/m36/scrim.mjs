// M36 · 字幕底衬验收（零 token，零桌面接管，不起 exe）
//
// 病史：内置渲染器把白字直接压在壁纸上，没有任何底衬；实测亮背景下文字带亮度 252.6/255，
// 白字对背景 1.0:1，整行看不见。v1.1 曾把底衬加进内置渲染器，但用户实际用的是
// **inject-page 模式 + AI 生成动画层**，那条路根本不经过内置渲染器 —— 所以没用。
//
// v1.1.1 的正确位置：把底衬做成**注入脚本的最前一段**（src/Sources.cs 的 LyricScrim），
// 它先挂一个 div 进 body，渲染器随后挂 canvas → DOM 顺序天然把画面压在底衬上面。
//
// 本套件做两件事：
//   S 静态：Sources.cs 里确实有那段注入、且 WebView2 注入链把它拼在最前（防漂移）
//   D 动态：把**同一段脚本**放到 Chromium 里，白底 + 后挂的假 canvas，量三段亮度与对比度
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

// ---------- S 静态：注入链有没有接上
const src = fs.readFileSync(sources, 'utf8');
check(src.indexOf('LyricScrim') >= 0, 'S1 Sources.cs 里有 LyricScrim 常量');
check(src.indexOf('AddScriptToExecuteOnDocumentCreatedAsync(LyricScrim + _extraScript)') >= 0,
  'S2 注入链把它拼在渲染器之前（最前一段）');
check(src.indexOf('penguin-scrim') >= 0, 'S3 注入脚本里挂的是 #penguin-scrim');
check(/rgba\(0,0,0,\.62\)/.test(src) && /rgba\(0,0,0,\.56\)/.test(src),
  'S4 渐变浓度是 0.62 底 / 0.56 文字带（按 4.5:1 反推的那组）');
check(src.indexOf('LyricOverlay.ScrimEnabled') >= 0, 'S5 与覆盖层共用同一个开关（ini lyric_scrim）');

// ---------- D 动态：同一段脚本跑在 Chromium 里
// 从 C# 里把脚本字面量抠出来（去掉 C# 的 + 拼接与引号），保证测的就是产品那段
const pick = (marker, next) => {
  const i = src.indexOf(marker);
  const j = src.indexOf(next, i);
  return src.slice(i, j);
};
// C# 那边是 "…" + "…" 的拼接：取出整段字面量后，把 `" 换行 + "` 这种接缝去掉即可，
// 第一行（以 ? " 开头）也必须算进去，否则会丢掉函数头（第一版就是这么丢掉 IIFE 开头的）。
const startAt = src.indexOf('? "(function(){function mk()');
const endAt = src.indexOf(': "";', startAt);
const literal = src.slice(startAt + 2, endAt);
const script = literal
  .replace(/"\s*\r?\n\s*\+\s*"/g, '')
  .replace(/\\"/g, '"')
  .replace(/\\'/g, "'")
  .replace(/^"/, '')
  .replace(/"\s*$/, '');
check(script.indexOf('penguin-scrim') >= 0 && script.indexOf('linear-gradient') >= 0,
  'D1 从 C# 抠出的脚本是完整的一段', script.length + ' chars');

// 假渲染器：白底上后挂一个 canvas（模拟 AI 动画层：只画自己的东西，不画底衬）
const page = [
  '<!doctype html><meta charset="utf-8">',
  '<style>html,body{margin:0;height:100%;background:#fff}</style>',
  '<body><script>' + script + '</script>',
  '<script>',
  'var c=document.createElement("canvas");c.id="fake-layer";',
  'c.width=innerWidth;c.height=innerHeight;c.style.cssText="position:fixed;left:0;top:0";',
  'document.body.appendChild(c);',
  'var x=c.getContext("2d");x.font="40px sans-serif";x.textAlign="center";',
  'x.fillStyle="#fff";x.fillText("白字压白壁纸",innerWidth/2,innerHeight*0.80);',
  '</script></body>'
].join('');
const pageFile = path.join(out, 'scrim-page.html');
fs.writeFileSync(pageFile, page, 'utf8');

const MEASURE = [
  "(()=>{var w=innerWidth,h=innerHeight,d=document.getElementById('penguin-scrim');",
  "if(!d)return JSON.stringify({error:'no scrim'});",
  "var r=d.getBoundingClientRect();",
  "var cs=getComputedStyle(d);",
  "return JSON.stringify({top:Math.round(r.top),h:Math.round(r.height),z:cs.zIndex,bg:cs.backgroundImage.slice(0,60)});})()"
].join('');

function iab(args) {
  return execFileSync('alma', ['iab'].concat(args), { encoding: 'utf8', timeout: 120000, shell: true }).trim();
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const url = 'file:///' + pageFile.replace(/\\/g, '/');
iab(['goto', '"' + url + '"']);
await sleep(800);
iab(['viewport', '1280', '800']);
await sleep(1200);
const info = JSON.parse(iab(['eval', '"' + MEASURE + '"']).split('\n').filter((l) => l.trim().charAt(0) === '{').pop());
check(!info.error, 'D2 页面里真的出现了 #penguin-scrim', JSON.stringify(info));
if (!info.error) {
  check(info.h > 0 && info.top > 0, 'D3 底衬只占下半屏（不是整屏压暗）',
    'top=' + info.top + ' h=' + info.h + ' viewport=800');
  check(info.top >= 380 && info.top <= 440, 'D4 顶边落在 52% 附近', 'top=' + info.top);
  check(info.z === 'auto', 'D5 不设 z-index（靠 DOM 顺序，让后挂的 canvas 压在上面）', 'z=' + info.z);
}

// 截图量亮度：合成在纯白上，看文字带暗了多少
const shot = path.join(out, 'scrim-shot.png');
iab(['screenshot', '--out', '"' + shot + '"']);
check(fs.existsSync(shot) && fs.statSync(shot).size > 10000, 'D6 截到了页面',
  fs.existsSync(shot) ? fs.statSync(shot).size + 'B' : '缺失');

// 用 PowerShell 读像素（本机有 System.Drawing），合成到白
function bandMeans(png) {
  const ps = [
    'Add-Type -AssemblyName System.Drawing;',
    '$b=[System.Drawing.Bitmap]::FromFile("' + png + '");',
    '$w=$b.Width;$h=$b.Height;$s=@(0.0,0.0,0.0);$n=@(0,0,0);',
    'for($i=0;$i -lt 3;$i++){',
    '  $y0=@(0.05,0.72,0.965)[$i];$y1=@(0.35,0.95,1.0)[$i];',
    '  for($y=[int]($h*$y0);$y -lt [int]($h*$y1);$y+=3){',
    '    for($x=0;$x -lt $w;$x+=6){$c=$b.GetPixel($x,$y);',
    '      $s[$i]+=0.2126*$c.R+0.7152*$c.G+0.0722*$c.B;$n[$i]++}}}',
    '$b.Dispose();',
    '"$([math]::Round($s[0]/$n[0],1)) $([math]::Round($s[1]/$n[1],1)) $([math]::Round($s[2]/$n[2],1))"'
  ].join('');
  const r = execFileSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8', timeout: 120000 }).trim();
  const [top, band, floor] = r.split(/\s+/).map(Number);
  return { top, band, floor };
}

const m = bandMeans(shot);
const lum = (v) => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4); };
const ratio = (1.0 + 0.05) / (lum(m.floor) + 0.05);
check(Math.abs(m.top - 255) <= 2, 'D7 上半个画面不受影响（白底仍是 255）', 'top=' + m.top);
check(m.band < 200, 'D8 文字带明显变暗（无底衬时是 255）', 'band=' + m.band);
check(ratio >= 4.5, 'D9 白字对底衬对比度 ≥4.5:1', ratio.toFixed(2) + ':1');

fs.writeFileSync(path.join(out, 'scrim-result.json'),
  JSON.stringify({ info, means: m, contrast: +ratio.toFixed(2), at: new Date().toISOString() }, null, 1), 'utf8');

console.log('');
if (fail === 0) console.log('ALL PASS  (' + pass + '/' + (pass + fail) + ' assertions)');
else console.log(fail + ' FAILURE(S)  (' + pass + '/' + (pass + fail) + ' assertions)');
process.exit(fail === 0 ? 0 : 1);