// M29 · 截图测量路径零 token 自检（shot-path，2026-11-24 第五步缺口修复后新增）。
//
// 背景（定性结论，原文证据见 tests/README.md「M29 截图测量路径」节）：
//   第五步真生成成功（燃 13.0KB/98.7s、悲 11.7KB/113.6s），但截图跑（--music-lx 自动播放）
//   从未应用绑定档：MainWindow.SeedQueueFromOptions 只把 CLI 曲目塞进队列（_now=track），
//   从不走 SyncLyricLibrary——后者只被 PlayTrack/AfterLibraryChange/RebuildLibrary 调用。
//   于是截图量到的是内置渲染器，G-*-g/h/j 与 H1 全部失真。这是**产品 bug**（M17「换歌换
//   动画」对 CLI 启动的歌同样成立），已在 SeedQueueFromOptions 末尾补 SyncLyricLibrary(track)。
//
// 本套件验证「测量对象正确」：造一份**已知内容的假产物** + 正确绑定的 library.json 放进
// 沙箱 lyric\，跑与 run-real 完全相同的截图驱动（m29-seek.js + --lyric-shot），断言：
//   S-a  日志出现 `(bound wy:347230)`（绑定档真被应用，不是内置渲染器）
//   S-b  零 LLM 请求：无 llm: asking / mood: pass1 asking / mood: reanalyse asking，
//        也无 library: generated（没有发生任何生成）
//   S-c  seek 到位（probe: m29 seek positionMs=<目标>）
//   S-d  播放无 music: failed
//   S-e  PNG 产出且非空（>1000B）
//   S-f  PNG 里能数出假产物的已知标记色（≥0.2% 像素）——量的就是这份绑定档
//   S-g  lyric: layer 行指向沙箱 lyric\347230.js（字节数与假产物一致）
//   X    同一份产物在 verse/chorus 两个 seek 位置都被复用，且两帧可测量地不同
//        （假产物画了随 positionMs 变宽的进度条 → 证明时钟真到了两个不同位置）
//   Z    现场完整性（keys 284 / llm.json / ini / core.db* / 用户 lyric\ / lx\ / 无残留进程）
//
// 🚨 零 token 口径：用户 llm.json + llm-keys.dat 全程 shield（沙箱里没有任何 LLM 档案，
//    想发请求也没有网关地址与密钥）；不碰真 Magpie 网关，不发任何生成请求，不记预算账。
//    音乐流媒体走部署 lx\ 真音源（与 run.mjs R 组同路，wy:347230 海阔天空）——那是音频
//    流与歌词文本取回，不是 LLM 请求。日志里的 `lyric: asking wy:347230` 是**取歌词文本**
//    （Engine.cs:316 -> core.ResolveLyric -> /v1/lyric，零 token），不是「又要去生成」；
//    生成的日志签名是 `llm: asking` / `mood: pass1 asking`，S-b 按这两条硬断言。
//
// 跑法：node tests/m29/shot-path.mjs        （约 1–2 分钟，零 token，可反复跑）
//       node tests/m29/shot-path.mjs --dry  （只静态检查，不动用户目录）
// 产物：tests/m29/out/shot-*.png / shot-*.log（gitignored）。
// 🚨 长套件纪律照 run-real：后台跑 + 轮询，绝不绑短 shell 超时；shield 用 tests/lib 挪盘版。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync, execSync } from 'node:child_process';
import { shieldIni, shieldLlm, shieldDataBaks, shieldDb } from '../lib/ini.mjs';
import {
  exe, deploy, iniPath, dataDir, lxRoot, lyricRoot, ffmpeg,
  llmKeysPath as llmKeys, llmJsonPath as jsonPath,
  suiteDir, outDir, sizeOf,
} from '../lib/env.mjs';
import { loadPng } from '../m30/px.mjs';

const root = suiteDir(import.meta.url);
const out = outDir(import.meta.url);
const backup = path.join(root, 'backup', 'shot-path');   // tests/**/backup/ 已 gitignore
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
const line = (text, re) => (text.match(re) || [''])[0];
const win = (p) => p.replace(/\//g, '\\');
const sha = (file) => (fs.existsSync(file)
  ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : '(absent)');

let checks = 0, failures = 0;
const failed = [];
function check(ok, label, extra) {
  checks++;
  if (!ok) { failures++; failed.push(label); }
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? '  [' + String(extra).slice(0, 300) + ']' : ''));
}
class Fatal extends Error { }

function userInstanceRunning() {
  try {
    const text = execSync('tasklist /FI "IMAGENAME eq penguin-wall.exe" /NH', { encoding: 'utf8' });
    return /penguin-wall\.exe/i.test(text);
  } catch (error) { return false; }
}

// ---------------------------------------------------------------- 假产物（已知内容）
// 契约照 run.mjs GOOD fixture（penguin.lyric/1 + rAF ack），另画三样可像素断言的东西：
//   1. 标记色块 #ff2fd6（左上区域，约占帧 4%）——「量到的就是这份假产物」的指纹；
//   2. 底部进度条：宽度 = positionMs / 330000 —— verse/chorus 两个 seek 位置宽度不同，
//      两帧差可测量 → 证明时钟真到了两个不同位置，而不是同一帧截两次；
//   3. 当前歌词行文本（白色）——随位置换行，进一步拉开两帧差。
const MARKER = [255, 47, 214];   // #ff2fd6
const FAKE_SCRIPT = [
  '// STYLE: m29 shot-path fake bound renderer (known content)',
  '// MOOD: 假画像 · 测量路径自检用 · 不是真生成产物',
  '// penguin.lyric/1',
  'var doc = null, position = 0;',
  'window.penguinLyric = { setDoc: function (d) { doc = d; }, setClock: function (p) { position = p; },',
  '  position: function () { return position; }, hasDoc: function () { return !!doc; } };',
  // 收发都走 chrome.webview 通道（照内置层 lyric-layer.js:419/432）：内核 PostWebMessageAsJson
  // 下发、TryGetWebMessageAsString 收 ack——window 的 message 事件收不到，ack 发对象会被丢弃。
  "window.chrome.webview.addEventListener('message', function (e) {",
  '  var m = e.data;',
  "  if (typeof m === 'string') { try { m = JSON.parse(m); } catch (err) { return; } }",
  "  if (m && m.type === 'penguin-clock') position = m.positionMs;",
  "  if (m && m.type === 'penguin-lyric') doc = m.doc;",
  '});',
  // 注入时机是 AddScriptToExecuteOnDocumentCreated（body 还不存在）——照内置层
  // lyric-layer.js:484 的写法，DOM 就绪再挂载；立即碰 document.body 会当场崩（acks=0）。
  'var cv = null;',
  'function mount() {',
  "  cv = document.createElement('canvas');",
  '  cv.style.cssText = \'position:fixed;left:0;top:0;width:100vw;height:100vh;pointer-events:none;z-index:99999\';',
  '  document.body.appendChild(cv);',
  '  requestAnimationFrame(loop);',
  '}',
  "if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();",
  'function draw() {',
  '  if (!cv) return;',
  '  var w = window.innerWidth || 1280, h = window.innerHeight || 720;',
  '  if (cv.width !== w) cv.width = w;',
  '  if (cv.height !== h) cv.height = h;',
  '  var ctx = cv.getContext(\'2d\');',
  '  ctx.clearRect(0, 0, w, h);',
  '  ctx.fillStyle = \'#ff2fd6\';',
  '  ctx.fillRect(Math.round(w * 0.06), Math.round(h * 0.30), Math.round(w * 0.24), Math.round(h * 0.18));',
  '  var frac = Math.max(0, Math.min(1, position / 330000));',
  '  ctx.fillStyle = \'#e8f4ff\';',
  '  ctx.fillRect(0, h - Math.round(h * 0.03), Math.round(w * frac), Math.round(h * 0.03));',
  '  var text = \'\';',
  '  if (doc && doc.lines) {',
  '    for (var i = 0; i < doc.lines.length; i++) {',
  '      var l = doc.lines[i];',
  '      if (position >= l.start * 1000 && position <= l.end * 1000) { text = l.text || \'\'; break; }',
  '    }',
  '  }',
  '  if (text) {',
  '    ctx.fillStyle = \'#ffffff\';',
  '    ctx.font = Math.round(h * 0.05) + \'px sans-serif\';',
  '    ctx.textAlign = \'center\';',
  '    ctx.fillText(text, w / 2, h * 0.55);',
  '  }',
  '}',
  'var last = 0;',
  'function loop(now) {',
  '  draw();',
  "  if (now - last >= 1000) { last = now; window.chrome.webview.postMessage(JSON.stringify({ type: 'penguin-ack', positionMs: position, seen: 0, version: 'penguin.lyric/1' })); }",
  '  requestAnimationFrame(loop);',
  '}',
].join('\n');

// 正确绑定的 library.json（字段名照 LyricLibrary.FromMap；trackKeys 精确命中 wy:347230）。
function fakeLibrary(scriptBytes) {
  const now = Date.now();
  return {
    version: 1,
    defaultId: '',
    entries: [{
      id: 'shot-path-fake-1',
      file: '347230.js',
      songTitle: '347230',
      songArtist: '',
      titleKey: '347230',
      trackKeys: ['wy:347230'],
      source: 'ai',
      provider: 'shot-path-fake',
      model: 'shot-path-fake（已知内容假产物，零 token）',
      hint: '',
      prompt: 'animation-v3',
      style: '// STYLE: m29 shot-path fake bound renderer (known content)',
      styleTier: '',
      audioReactive: 0,
      mood: {
        label: '燃', labelEn: 'driving', valence: 0.62, arousal: 0.88, bpm: 132,
        palette: ['#0b1d3a', '#3fa9f5', '#ffd166'],
        sections: [
          { name: '主歌', start: 0, end: 42, intensity: 0.35 },
          { name: '副歌', start: 42, end: 128, intensity: 0.95 },
        ],
        motifs: [{ keyword: '海阔天空', visual: '标记色块 + 进度条（测量指纹）' }],
        avoid: [],
        basis: 'shot-path 假画像：只为让条目形状与真产物一致，不参与匹配',
        source: 'pass1',
      },
      moodAt: now,
      contract: 'penguin.lyric/1',
      sha256: crypto.createHash('sha256').update(FAKE_SCRIPT).digest('hex'),
      scriptSha256: '',
      size: scriptBytes,
      createdAt: now,
      updatedAt: now,
    }],
  };
}

// verse/chorus 两个 seek 位置（常量，跑前定死）：海阔天空全长约 326s，两点都在曲内。
// 与 run-real 的 pickShots 不同——这里验的是测量路径本身，不是选段逻辑，位置无需画像。
const SHOTS = [
  { which: 'verse', posMs: 9250 },
  { which: 'chorus', posMs: 60000 },
];

// ---------------------------------------------------------------- 跑前核验
function preflight() {
  if (!fs.existsSync(exe)) throw new Fatal('找不到 ' + exe + '（先 build.cmd）');
  if (!fs.existsSync(ffmpeg)) throw new Fatal('缺 ffmpeg（' + ffmpeg + '）');
  if (!fs.existsSync(lxRoot) || !fs.readdirSync(lxRoot).some((n) => /\.js$/i.test(n)))
    throw new Fatal('部署 lx\\ 没有音源脚本——音乐流无法解析（与 run.mjs R 组同前置）');
  if (!fs.existsSync(path.join(root, 'm29-seek.js'))) throw new Fatal('缺 m29-seek.js 驱动');
}
const dry = process.argv.includes('--dry');
if (dry) {
  console.log('DRY：只做静态检查，不动用户目录、不起程序。');
  try { preflight(); console.log('preflight OK'); } catch (e) { console.log('note: ' + e.message); }
  execFileSync(process.execPath, ['--check', path.join(root, 'shot-path.mjs')], { stdio: 'inherit' });
  console.log('计划：假产物+绑定 library.json 进沙箱 -> verse/chorus 两次截图跑（零 LLM）-> X 复用/帧差 -> Z 现场');
  process.exit(0);
}
preflight();
for (let i = 0; i < 120 && userInstanceRunning(); i++) {
  if (i === 0) console.log('note: 检测到 penguin-wall.exe 在跑，轮询等它排空（最多 120s，不杀用户进程）...');
  await wait(1000);
}
if (userInstanceRunning()) {
  console.error('penguin-wall.exe 仍在运行（用户自己的实例？）：请托盘退出后再跑，绝不杀用户进程。');
  process.exit(2);
}

// ---------------------------------------------------------------- 现场快照（只 stat/哈希）
const keysBefore = sizeOf(llmKeys);
const jsonHashBefore = sha(jsonPath);
const iniHashBefore = sha(iniPath);
const DB_FILES = ['core.db', 'core.db-shm', 'core.db-wal'].map((n) => dataDir + '/' + n);
const dbHashBefore = DB_FILES.map(sha);
function lyricInventory(dir) {
  const map = {};
  if (!fs.existsSync(dir)) return map;
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isFile()) map[name] = { size: st.size, mtimeMs: Math.round(st.mtimeMs), sha256: sha(full) };
    else if (st.isDirectory()) map[name + '/'] = lyricInventory(full);
  }
  return map;
}
const lyricBefore = lyricInventory(lyricRoot);
function lxInventory(dir) {
  const map = lyricInventory(dir);
  delete map['.cache/'];   // 程序自有运行时缓存（Z8 口径照 run-real）
  return map;
}
function lxCacheCopiesOk() {
  const cacheDir = path.join(lxRoot, '.cache');
  if (!fs.existsSync(cacheDir)) return true;
  for (const name of fs.readdirSync(cacheDir)) {
    const src = path.join(lxRoot, name);
    if (fs.existsSync(src) && sha(path.join(cacheDir, name)) !== sha(src)) return false;
  }
  return true;
}
const lxBefore = JSON.stringify(lxInventory(lxRoot));
console.log('scene: llm-keys.dat=' + keysBefore + 'B (只 stat), llm.json/ini/core.db* 已哈希, lyric\\ 逐文件 sha256 已快照');

// ---------------------------------------------------------------- 隔离（照 run-real 手法）
const ini = shieldIni();
const llmShield = shieldLlm();
const userBaks = shieldDataBaks(path.join(out, 'user-baks-shot'));
function shieldDir(live, name) {
  const parked = path.join(backup, name);
  if (fs.existsSync(parked)) throw new Fatal('上轮备份还在 ' + parked + '——先人工核对放回，不覆盖');
  const existed = fs.existsSync(live);
  fs.mkdirSync(backup, { recursive: true });
  fs.mkdirSync(live, { recursive: true });
  fs.renameSync(live, parked);
  fs.mkdirSync(live, { recursive: true });
  return {
    restore() {
      for (const n of fs.readdirSync(live)) fs.rmSync(path.join(live, n), { recursive: true, force: true });
      if (existed) {
        for (const n of fs.readdirSync(parked)) fs.renameSync(path.join(parked, n), path.join(live, n));
        fs.rmSync(parked, { recursive: true, force: true });
      } else {
        fs.rmSync(parked, { recursive: true, force: true });
        try { fs.rmdirSync(live); } catch (e) { }
      }
    },
  };
}
const lyricShield = shieldDir(lyricRoot, 'lyric');
const dbShield = shieldDb();
const cacheShield = shieldDir(path.join(dataDir, 'cache'), 'cache');

// ---------------------------------------------------------------- 沙箱播种 + 真程序跑
const fakeBytes = Buffer.byteLength(FAKE_SCRIPT, 'utf8');
fs.writeFileSync(path.join(lyricRoot, '347230.js'), FAKE_SCRIPT, 'utf8');
fs.writeFileSync(path.join(lyricRoot, 'library.json'), JSON.stringify(fakeLibrary(fakeBytes), null, 2), 'utf8');
console.log('seed: 假产物 347230.js (' + fakeBytes + 'B) + library.json（trackKeys=[wy:347230]）已进沙箱 lyric\\');

const wall = path.join(out, 'wall-shot');
fs.mkdirSync(wall, { recursive: true });
fs.writeFileSync(path.join(wall, 'm29-real-wall.html'),
  '<!doctype html><meta charset="utf-8"><title>m29 shot-path wall</title><body style="background:#101418"></body>\n');
function writeIni() {
  const map = {
    lyrics: '1', lyric_layer: '', lyric_topmost: '0', media_keys: '0',
    pause_maximized: '0', pause_fullscreen: '0',
    clock_hz: '30', music_tick_ms: '250', music_volume: '0',
    folders: win(wall), ffmpeg_path: win(ffmpeg),
    audio_reactive: '0', lyric_library: '1',
    llm_mood_pass: '1', llm_magpie_retry: '0', llm_timeout: '600',
  };
  fs.writeFileSync(iniPath, Object.keys(map).map((k) => k + '=' + map[k]).join('\r\n') + '\r\n', 'utf8');
}
function driveFor(seekMs) {
  const f = path.join(out, 'm29-drive-m29-seek.js-' + Date.now() + '.js');
  fs.writeFileSync(f, 'window.__M29_SEEK_MS = ' + JSON.stringify(seekMs) + ';\n'
    + read(path.join(root, 'm29-seek.js')), 'utf8');
  return f;
}
const activeRuns = new Set();
async function run(tag, args, seconds) {
  const logFile = path.join(out, tag + '.log');
  fs.rmSync(logFile, { force: true });
  const child = spawn(exe, args.concat(['--no-tray', '--no-dialog', '--no-we-library', '--log', logFile]),
    { stdio: 'ignore' });
  activeRuns.add(child);
  console.log('  run ' + tag + ' (pid=' + child.pid + ', --seconds ' + seconds + ')...');
  await new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    child.on('exit', finish);
    setTimeout(() => {
      if (!done) {
        console.log('note: ' + tag + ' 超时未退，taskkill 自己的 pid=' + child.pid);
        try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { }
      }
      finish();
    }, seconds * 1000 + 30000);
  });
  activeRuns.delete(child);
  await wait(1500);
  const log = read(logFile);
  if (/another instance is already running/.test(log))
    throw new Fatal('别的 penguin-wall 实例抢了互斥（用户开了程序？）——停止测试，请他托盘退出');
  return log;
}

// ---------------------------------------------------------------- 像素断言
function markerRatio(png) {
  const { w, h, data } = loadPng(png);
  let n = 0;
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (Math.abs(data[o] - MARKER[0]) + Math.abs(data[o + 1] - MARKER[1]) + Math.abs(data[o + 2] - MARKER[2]) < 60) n++;
  }
  return { ratio: n / (w * h), n, w, h };
}
function frameDiff(pa, pb) {
  const ia = loadPng(pa), ib = loadPng(pb);
  if (ia.w !== ib.w || ia.h !== ib.h) return 1;
  let n = 0;
  for (let i = 0; i < ia.w * ia.h; i++) {
    const o = i * 4;
    if (Math.abs(ia.data[o] - ib.data[o]) > 24
      || Math.abs(ia.data[o + 1] - ib.data[o + 1]) > 24
      || Math.abs(ia.data[o + 2] - ib.data[o + 2]) > 24) n++;
  }
  return n / (ia.w * ia.h);
}

// ---------------------------------------------------------------- 主流程
const MUSIC = ['--music-lx', 'wy:347230:320k', '--music-volume', '0'];
const results = {};
async function main() {
  for (const shot of SHOTS) {
    const tag = 'shot-' + shot.which;
    const png = path.join(out, tag + '.png');
    console.log('\n---- S-' + shot.which + ') 截图跑 seek=' + shot.posMs + 'ms（零 LLM 请求）----');
    let shotLog = '';
    for (let attempt = 1; attempt <= 2; attempt++) {
      writeIni();   // lyric_layer 归零：绑定档必须由产品按歌重新应用（这正是被测路径）
      fs.rmSync(png, { force: true });
      shotLog = await run(tag + (attempt > 1 ? '-retry' : ''),
        MUSIC.concat(['--eval-file', driveFor(shot.posMs), '--lyric-shot', win(png), '--seconds', '16']), 16);
      if (fs.existsSync(png) && !/music: failed/.test(shotLog)) break;
      console.log('note: ' + shot.which + ' 第 ' + attempt + ' 次不理想（png=' + fs.existsSync(png)
        + ', music failed=' + /music: failed/.test(shotLog) + '），重试一次（零 token）');
    }
    const boundLine = line(shotLog, /library:.*\(bound wy:.*/);
    check(/\(bound wy:347230\)/.test(shotLog),
      'S-' + shot.which + '-a 绑定档被应用（日志出现 (bound wy:347230)）', boundLine);
    check(!/llm: asking|mood: pass1 asking|mood: reanalyse asking/.test(shotLog)
      && !/library: generated/.test(shotLog),
      'S-' + shot.which + '-b 零 LLM 请求、零生成（llm: asking / mood: pass1 asking / reanalyse / generated 全无）');
    check(new RegExp('probe: m29 seek positionMs=' + shot.posMs).test(shotLog),
      'S-' + shot.which + '-c seek 到位', line(shotLog, /probe: m29 seek.*/));
    check(!/music: failed/.test(shotLog), 'S-' + shot.which + '-d 播放无 failed');
    check(fs.existsSync(png) && sizeOf(png) > 1000,
      'S-' + shot.which + '-e PNG 产出且非空', sizeOf(png) + 'B');
    if (fs.existsSync(png) && sizeOf(png) > 1000) {
      const m = markerRatio(png);
      results[shot.which] = { png, marker: m };
      check(m.ratio >= 0.002,
        'S-' + shot.which + '-f 假产物标记色 #ff2fd6 在画面里（≥0.2% 像素，量的就是绑定档）',
        m.n + 'px ' + (100 * m.ratio).toFixed(3) + '% of ' + m.w + 'x' + m.h);
    } else {
      results[shot.which] = null;
      check(false, 'S-' + shot.which + '-f 假产物标记色（缺 PNG，无法验）');
    }
    const layerLine = line(shotLog, /lyric: layer [^\n]*347230\.js[^\n]*/);
    check(/lyric: layer [^\n]*\\lyric\\347230\.js \(\d+ bytes/.test(shotLog)
      && shotLog.includes('347230.js (' + fakeBytes + ' bytes'),
      'S-' + shot.which + '-g lyric: layer 指向沙箱 347230.js 且字节数与假产物一致（' + fakeBytes + 'B）', layerLine);
    // 留档：绑定档应用后日志里 lyric: asking 仍会出现——那是取歌词文本（零 token），见文件头。
    console.log('  note: lyric: asking 出现=' + /lyric: asking/.test(shotLog)
      + '（取歌词文本，Engine.cs:316 -> /v1/lyric，零 token，不是生成）');
  }

  // ---- X 跨位置：同一份产物两处复用 + 两帧可测量地不同 ----
  const v = results.verse, c = results.chorus;
  check(!!v && !!c, 'X1 同一份绑定产物在 verse/chorus 两个 seek 位置都被复用（两跑 S-a/S-f 都过）');
  if (v && c) {
    const diff = frameDiff(v.png, c.png);
    check(diff >= 0.001,
      'X2 两帧可测量地不同（进度条随 positionMs 变宽 + 歌词换行；≥0.1% 像素通道差>24）',
      (100 * diff).toFixed(3) + '%');
  } else {
    check(false, 'X2 两帧差（缺 PNG，无法比较）');
  }
}

// ---------------------------------------------------------------- 执行 + 收尾
let fatalError = null;
let restoreOk = true;
try {
  await main();
} catch (error) {
  if (error instanceof Fatal) { fatalError = error.message; console.log('\nFATAL ' + error.message); }
  else { fatalError = String((error && error.stack) || error); console.log('\nERROR ' + fatalError); }
} finally {
  for (const child of activeRuns) {
    try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { }
  }
  for (let i = 0; i < 20 && userInstanceRunning(); i++) await wait(500);
  await wait(2500);
  lyricShield.restore();
  cacheShield.restore();
  const dbOk = dbShield.restore();
  let llmOk = false;
  for (let attempt = 0; attempt < 8 && !llmOk; attempt++) {
    llmOk = llmShield.restore();
    if (!llmOk) await wait(600);
  }
  ini.restore();
  userBaks.restore();
  restoreOk = dbOk && llmOk;
}

// ---------------------------------------------------------------- Z 现场完整性（还原后）
console.log('\n---- Z) 现场完整性（shield 还原后核验）----');
check(sizeOf(llmKeys) === keysBefore && keysBefore === 284,
  'Z1 llm-keys.dat 284->284（只 stat 不读内容）', keysBefore + '->' + sizeOf(llmKeys));
check(sha(jsonPath) === jsonHashBefore, 'Z2 用户 llm.json 逐字节原样');
check(sha(iniPath) === iniHashBefore, 'Z3 ini 逐字节原样');
check(DB_FILES.map(sha).every((h, i) => h === dbHashBefore[i]), 'Z4 用户 core.db/-shm/-wal 逐字节原样');
const lyricAfter = lyricInventory(lyricRoot);
check(JSON.stringify(lyricAfter) === JSON.stringify(lyricBefore),
  'Z5 用户 lyric\\ 逐文件 sha256+大小+mtime 原位（假产物全在沙箱，归位即清）',
  Object.keys(lyricBefore).join(','));
check(JSON.stringify(lxInventory(lxRoot)) === lxBefore && lxCacheCopiesOk(),
  'Z6 lx\\ 原位（排除程序自有 .cache；缓存副本与源脚本逐字节一致）');
check(!userInstanceRunning(), 'Z7 无残留 penguin-wall 进程');
if (!restoreOk) {
  failures++; failed.push('shield 还原失败（db 或 llm 文件）');
  console.log('FAIL shield 还原失败（原件仍在 tests/out/shield-parked/，下轮启动自动归位或人工拷回）');
}

console.log('\n' + (failures === 0 && !fatalError ? 'ALL PASS' : (failures + (fatalError ? 1 : 0)) + ' FAILURE(S)')
  + '  (' + (checks - failures) + '/' + checks + ' assertions)');
if (failed.length) console.log('failed: ' + failed.join(' | '));
process.exit(failures === 0 && !fatalError ? 0 : 1);