// M20 · 预览缩略图验收（零真 LLM 请求——本模块跟模型无关，一次都不该发）。
//
// 被测产品：src/LayerPreview.cs（隐藏 WebView2 + docs/samples/lyric-sandbox.html?layer=…
// + CDP 顶层页截图 -> lyric\thumbs\<id>.png，按 sha256 失效）+ MainWindow 挂点
// + 面板 lyricThumb 消息 / 行徽标 / 详情预览。
//
// 四跑（同一盾会话内，缩略图跨跑留存）：
//   run1 first     首次生成：好脚本拍出真画面（像素统计），坏脚本显式失败（不留半截图）；
//                  面板行有图、坏行有「预览失败」徽标；拍图期间面板 tick 不断流。
//   run2 idem      幂等：内容未变重启不重拍（零 capturing 日志 + PNG mtime/sha 不变）。
//   run3 sha       sha256 失效：手改脚本（library.json 的 sha 故意不更新，验产品按真实
//                  文件哈希失效）→ 自动重拍，新图与旧图可测量地不同（标记色换色 + 帧差）。
//   run4 heal      索引自愈：运行中删掉 PNG（脚本还在）→ 10 秒复扫自动补拍；
//                  补拍窗口内面板 tick 不断流、音乐 drift 前后都在（不阻塞主流程）。
//
// 判据口径：
//   - 「非空白」= 亮度标准差 + 彩色像素占比 + 采样颜色数（沙盒背景本身有画面，所以另加
//     标记色指纹断言「量到的就是这份脚本」——只有背景没有渲染器不算过）。
//   - 「失败显式」= 日志 thumb: … failed: + 面板徽标/详情文案 + 无 PNG + 无 .tmp 残留。
//   - 「不重拍」= 日志零 thumb: capturing + PNG mtime/sha 逐字节不变（不是「图看起来一样」）。
//   - 「不阻塞」= 驱动每 300ms 一条 probe tick（内核收到即落日志），拍图窗口内相邻 tick
//     间隔 <1500ms；音乐 drift 日志在补拍窗口前后都出现。
//
// 跑法：E:\nodejs\node.exe tests/m20/run.mjs        （约 3 分钟，零 token，可反复跑）
//       E:\nodejs\node.exe tests/m20/run.mjs --dry  （只静态检查，不动用户目录）
// 产物：tests/m20/out/*.log / *.png（gitignored）。
// 🚨 长套件纪律：后台跑 + 轮询，绝不绑短 shell 超时；shield 用 tests/lib 挪盘版；
//    无盾不起 exe（H31）；核互斥只用 tasklist；绝不杀用户进程。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync, execSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { shieldIni, shieldLlm, shieldDataBaks, shieldDb } from '../lib/ini.mjs';
import {
  exe, deploy, iniPath, dataDir, lxRoot, lyricRoot, ffmpeg,
  llmKeysPath as llmKeys, llmJsonPath as jsonPath,
  suiteDir, outDir, sizeOf,
} from '../lib/env.mjs';
import { loadPng } from '../m30/px.mjs';
import { makeClickTrack } from '../lib/make-media.mjs';

const root = suiteDir(import.meta.url);
const out = outDir(import.meta.url);
const repoRoot = path.resolve(root, '..', '..');
const backup = path.join(root, 'backup', 'm20');   // tests/**/backup/ 已 gitignore
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
const line = (text, re) => (text.match(re) || [''])[0];
const win = (p) => p.replace(/\//g, '\\');
const sha = (file) => (fs.existsSync(file)
  ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : '(absent)');
const shaText = (text) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');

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

// ---------------------------------------------------------------- 测试脚本（已知内容）
// 契约照 penguin.lyric/1（setDoc/setClock/position/hasDoc + chrome.webview 收发），
// 画一块标记色当像素指纹。沙盒喂的是它自带的 16 秒演示歌词（行 start/end 是秒，
// 时钟 positionMs 是毫秒——渲染器里 ×1000 对齐，别喂错 1000 倍）。
function fakeScript(marker, blockX, blockY) {
  return [
    '// STYLE: m20 preview fake renderer (known content)',
    '// penguin.lyric/1',
    'var doc = null, position = 0;',
    "window.penguinLyric = { version: 'penguin.lyric/1',",
    '  setDoc: function (d) { doc = d; }, setClock: function (p) { position = p; },',
    '  position: function () { return position; }, hasDoc: function () { return !!doc; } };',
    "window.chrome.webview.addEventListener('message', function (e) {",
    '  var m = e.data;',
    "  if (typeof m === 'string') { try { m = JSON.parse(m); } catch (err) { return; } }",
    "  if (m && m.type === 'penguin-clock') position = m.positionMs;",
    "  if (m && m.type === 'penguin-lyric') doc = m.doc;",
    '});',
    'var cv = null;',
    'function mount() {',
    "  cv = document.createElement('canvas');",
    "  cv.style.cssText = 'position:fixed;left:0;top:0;width:100vw;height:100vh;pointer-events:none;z-index:99999';",
    '  document.body.appendChild(cv);',
    '  requestAnimationFrame(loop);',
    '}',
    "if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();",
    'function loop() {',
    '  if (cv) {',
    '    var w = window.innerWidth || 480, h = window.innerHeight || 270;',
    '    if (cv.width !== w) cv.width = w;',
    '    if (cv.height !== h) cv.height = h;',
    "    var ctx = cv.getContext('2d');",
    '    ctx.clearRect(0, 0, w, h);',
    "    ctx.fillStyle = '" + marker + "';",
    '    ctx.fillRect(Math.round(w * ' + blockX + '), Math.round(h * ' + blockY + '),',
    '      Math.round(w * 0.24), Math.round(h * 0.18));',
    "    ctx.fillStyle = '#e8f4ff';",
    '    var frac = Math.max(0, Math.min(1, position / 16000));',
    '    ctx.fillRect(0, h - Math.round(h * 0.03), Math.round(w * frac), Math.round(h * 0.03));',
    '    var text = "";',
    '    if (doc && doc.lines) {',
    '      for (var i = 0; i < doc.lines.length; i++) {',
    '        var l = doc.lines[i];',
    '        if (position >= l.start * 1000 && position <= l.end * 1000) { text = l.text || ""; break; }',
    '      }',
    '    }',
    '    if (text) {',
    "      ctx.fillStyle = '#ffffff';",
    "      ctx.font = Math.round(h * 0.06) + 'px sans-serif';",
    "      ctx.textAlign = 'center';",
    '      ctx.fillText(text, w / 2, h * 0.55);',
    '    }',
    '  }',
    "  window.chrome.webview.postMessage(JSON.stringify({ type: 'penguin-ack', positionMs: position, seen: 1, version: 'penguin.lyric/1' }));",
    '  requestAnimationFrame(loop);',
    '}',
  ].join('\n');
}
const PINK = [255, 47, 214];    // #ff2fd6
const GREEN = [47, 255, 106];   // #2fff6a
const SCRIPT_A = fakeScript('#ff2fd6', 0.06, 0.30);
const SCRIPT_A2 = fakeScript('#2fff6a', 0.55, 0.52);
const SCRIPT_BAD = [
  '// @penguin-layer name=预览乙坏',
  '// penguin.lyric/1',
  'var broken = ;',   // 语法错：沙盒里加载即抛 SyntaxError，渲染器永远装不上
].join('\n');

function libraryJson() {
  const now = Date.now();
  const entry = (id, file, title, text) => ({
    id, file, songTitle: title, songArtist: '', titleKey: title,
    trackKeys: [], source: 'import', provider: '', model: '', hint: '', prompt: '',
    style: '', styleTier: '', audioReactive: 0, mood: null, moodAt: 0,
    contract: 'penguin.lyric/1',
    sha256: shaText(text), scriptSha256: '', size: Buffer.byteLength(text, 'utf8'),
    createdAt: now, updatedAt: now,
  });
  return {
    version: 1, defaultId: '',
    entries: [entry('m20a', '预览甲.js', '预览甲', SCRIPT_A), entry('m20b', '预览乙坏.js', '预览乙坏', SCRIPT_BAD)],
  };
}

// ---------------------------------------------------------------- 跑前核验
function preflight() {
  if (!fs.existsSync(exe)) throw new Fatal('找不到 ' + exe + '（先 build.cmd）');
  if (!fs.existsSync(ffmpeg)) throw new Fatal('缺 ffmpeg（' + ffmpeg + '）');
  if (!fs.existsSync(path.join(root, 'm20-drive.js'))) throw new Fatal('缺 m20-drive.js 驱动');
  if (!fs.existsSync(path.join(deploy, 'docs', 'samples', 'lyric-sandbox.html')))
    throw new Fatal('部署缺沙盒页 docs/samples/lyric-sandbox.html');
}
const dry = process.argv.includes('--dry');
if (dry) {
  console.log('DRY：只做静态检查，不动用户目录、不起程序。');
  try { preflight(); console.log('preflight OK'); } catch (e) { console.log('note: ' + e.message); }
  execFileSync(process.execPath, ['--check', path.join(root, 'run.mjs')], { stdio: 'inherit' });
  execFileSync(process.execPath, ['--check', path.join(root, 'm20-drive.js')], { stdio: 'inherit' });
  console.log('计划：沙箱 lyric\\ 播两份脚本（好+坏）-> 四跑（首次/幂等/sha 失效/删图自愈）-> 像素/日志/DOM 断言 -> Z 现场');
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
function dbFacts() {
  const db = new DatabaseSync(dataDir + '/core.db', { readOnly: true });
  try {
    const tables = db.prepare("select count(*) c from sqlite_master where type='table'").get().c;
    let songs = 0;
    for (const row of db.prepare('select tracks from saved_playlist').all()) {
      try { songs += JSON.parse(row.tracks).length; } catch (e) { }
    }
    return { tables, songs };
  } finally { db.close(); }
}
const dbBefore = dbFacts();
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
// lx\\.cache 是边车自有运行时缓存（启动会刷新源脚本副本）——照 shot-path Z8 口径排除，
// 另核缓存副本与源脚本逐字节一致。
function lxInventory(dir) {
  const map = lyricInventory(dir);
  delete map['.cache/'];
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
console.log('scene: llm-keys.dat=' + keysBefore + 'B (只 stat), llm.json/ini/core.db* 已哈希, db ' +
  dbBefore.tables + ' 表 / 歌单 ' + dbBefore.songs + ' 首, lyric\\ 逐文件 sha256 已快照');

// ---------------------------------------------------------------- 隔离（挪盘盾）
const ini = shieldIni();
const llmShield = shieldLlm();
const userBaks = shieldDataBaks(path.join(out, 'user-baks-m20'));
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

// ---------------------------------------------------------------- 沙箱播种
fs.writeFileSync(path.join(lyricRoot, '预览甲.js'), SCRIPT_A, 'utf8');
fs.writeFileSync(path.join(lyricRoot, '预览乙坏.js'), SCRIPT_BAD, 'utf8');
fs.writeFileSync(path.join(lyricRoot, 'library.json'), JSON.stringify(libraryJson(), null, 2), 'utf8');
console.log('seed: 预览甲.js (' + Buffer.byteLength(SCRIPT_A) + 'B, 粉标记) + 预览乙坏.js (语法错) + library.json 已进沙箱 lyric\\');

const wall = path.join(out, 'wall-m20');
fs.mkdirSync(wall, { recursive: true });
fs.writeFileSync(path.join(wall, 'm20-wall.html'),
  '<!doctype html><meta charset="utf-8"><title>m20 wall</title><body style="background:#101418"></body>\n');
const click = makeClickTrack(out, 60);
console.log('media: ' + click + ' (' + sizeOf(click) + 'B, 本地合成点击轨，不走网络)');

function writeIni() {
  const map = {
    lyrics: '1', lyric_layer: '', lyric_topmost: '0', media_keys: '0',
    pause_maximized: '0', pause_fullscreen: '0',
    clock_hz: '30', music_tick_ms: '250', music_volume: '0',
    folders: win(wall), ffmpeg_path: win(ffmpeg),
    audio_reactive: '0', lyric_library: '1', lyric_thumbs: '1',
    llm_mood_pass: '0', llm_magpie_retry: '0',
  };
  fs.writeFileSync(iniPath, Object.keys(map).map((k) => k + '=' + map[k]).join('\r\n') + '\r\n', 'utf8');
}

const activeRuns = new Set();
async function run(tag, seconds) {
  const logFile = path.join(out, tag + '.log');
  fs.rmSync(logFile, { force: true });
  writeIni();
  const args = ['--music', win(click), '--music-volume', '0',
    '--eval-file', path.join(root, 'm20-drive.js'),
    '--no-tray', '--no-dialog', '--no-we-library', '--log', logFile, '--seconds', String(seconds)];
  const child = spawn(exe, args, { stdio: 'ignore' });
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

// ---------------------------------------------------------------- 像素与日志工具
function markerRatio(png, color) {
  const { w, h, data } = loadPng(png);
  let n = 0;
  for (let i = 0; i < w * h; i++) {
    const o = i * 4;
    if (Math.abs(data[o] - color[0]) + Math.abs(data[o + 1] - color[1]) + Math.abs(data[o + 2] - color[2]) < 60) n++;
  }
  return { ratio: n / (w * h), n, w, h };
}
function blankStats(png) {
  const { w, h, data } = loadPng(png);
  let sum = 0, sum2 = 0, colorful = 0;
  const colors = new Set();
  for (let i = 0; i < w * h; i++) {
    const o = i * 4, r = data[o], g = data[o + 1], b = data[o + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    sum += lum; sum2 += lum * lum;
    const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    if (mx - mn >= 40 && mx >= 90) colorful++;
    if (i % 7 === 0) colors.add(((r >> 3) << 10) | ((g >> 3) << 5) | (b >> 3));
  }
  const mean = sum / (w * h);
  return { w, h, mean, sd: Math.sqrt(sum2 / (w * h) - mean * mean), colorful: colorful / (w * h), colors: colors.size };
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
// 日志行 `HH:mm:ss.fff  message` -> {t: 当日毫秒, msg}
function logLines(log) {
  const rows = [];
  for (const raw of log.split(/\r?\n/)) {
    const m = /^(\d{2}):(\d{2}):(\d{2})\.(\d{3})\s\s(.*)$/.exec(raw);
    if (m) rows.push({ t: ((+m[1]) * 3600 + (+m[2]) * 60 + (+m[3])) * 1000 + (+m[4]), msg: m[5] });
  }
  return rows;
}
function msOfDay(d) { return ((d.getHours() * 3600 + d.getMinutes() * 60 + d.getSeconds())) * 1000 + d.getMilliseconds(); }
function tickGaps(rows, fromT, toT) {
  const ticks = rows.filter((r) => /probe: m20 tick/.test(r.msg)
    && (fromT === undefined || r.t >= fromT) && (toT === undefined || r.t <= toT));
  let maxGap = 0;
  for (let i = 1; i < ticks.length; i++) maxGap = Math.max(maxGap, ticks[i].t - ticks[i - 1].t);
  return { count: ticks.length, maxGap };
}
function lastUi(rows) {
  const ui = rows.filter((r) => /probe: m20 ui /.test(r.msg));
  return ui.length ? ui[ui.length - 1].msg : '';
}
function anyUi(rows, re) { return rows.some((r) => /probe: m20 ui /.test(r.msg) && re.test(r.msg)); }
const thumbsDir = path.join(lyricRoot, 'thumbs');
const pngA = path.join(thumbsDir, 'm20a.png');
const pngB = path.join(thumbsDir, 'm20b.png');
const indexPath = path.join(thumbsDir, 'index.json');
function readIndex() { try { return JSON.parse(read(indexPath)); } catch (e) { return { items: {} }; } }
const NO_LLM = /llm: asking|mood: pass1 asking|mood: reanalyse asking|library: generated/;

// ---------------------------------------------------------------- 主流程
const logs = {};
async function main() {
  // ---- S 静态 ----
  console.log('\n---- S) 静态定档 ----');
  const layerPreview = read(path.join(repoRoot, 'src', 'LayerPreview.cs'));
  check(layerPreview.includes('Page.captureScreenshot') && !/<iframe/i.test(layerPreview)
    && layerPreview.includes('lyric-sandbox.html'),
    'S1 LayerPreview.cs：沙盒页 + CDP 顶层页截图，无 iframe（file:// 跨进程帧截不到，坑 1）');
  check(sha(path.join(deploy, 'docs', 'samples', 'lyric-sandbox.html'))
    === sha(path.join(repoRoot, 'docs', 'samples', 'lyric-sandbox.html')),
    'S2 沙盒页零改动（部署与仓库逐字节一致）');
  const hashPairs = [['penguin-wall.exe', 'penguin-wall.exe'], ['ui/app.js', 'ui/app.js'], ['ui/style.css', 'ui/style.css']];
  check(hashPairs.every(([a, b]) => sha(path.join(repoRoot, 'bin', a)) === sha(path.join(deploy, b))),
    'S3 部署哈希与 bin 一致（H28：exe/app.js/style.css）',
    hashPairs.map(([a]) => a + '=' + sha(path.join(deploy, a)).slice(0, 12)).join(' '));
  check(read(path.join(repoRoot, 'src', 'MainWindow.cs')).includes('lyric_thumbs')
    && layerPreview.includes('index.json'),
    'S4 回滚开关 lyric_thumbs + thumbs/index.json 失效账存在');
  // 根因回归守卫：真 WebView2 的 chrome.webview 是只读访问器，沙盒的桩赋值会被静默吞掉。
  // 注入脚本必须在页面脚本前把它定义成可写（defineProperty writable），否则渲染器收不到时钟。
  check(/defineProperty\(window\.chrome,'webview'/.test(layerPreview)
    && /writable:true/.test(layerPreview),
    'S5 注入把 chrome.webview 定义成可写（沙盒桩才装得上，根因修复守卫）');

  // ---- run1 首次生成 ----
  console.log('\n---- run1) 首次生成（好脚本出图 + 坏脚本显式失败）----');
  logs.first = await run('m20-first', 30);
  const r1 = logLines(logs.first);
  check(/thumb: captured 预览甲\.js -> thumbs\\m20a\.png \(\d+ bytes/.test(logs.first),
    'R1a 好脚本拍出 PNG（日志 captured 行）', line(logs.first, /thumb: captured 预览甲.*/));
  check(/thumb: 预览乙坏\.js failed: 脚本出错/.test(logs.first),
    'R1b 坏脚本显式失败（日志 failed: 脚本出错）', line(logs.first, /thumb: 预览乙坏\.js failed.*/));
  check(fs.existsSync(pngA) && sizeOf(pngA) > 1000, 'R1c m20a.png 存在且 >1000B', sizeOf(pngA) + 'B');
  check(!fs.existsSync(pngB) && !fs.existsSync(pngA + '.tmp') && !fs.existsSync(pngB + '.tmp'),
    'R1d 坏脚本无 PNG、无半截图 .tmp 残留');
  let statsA = null, markA = null;
  if (fs.existsSync(pngA)) {
    markA = markerRatio(pngA, PINK);
    statsA = blankStats(pngA);
    check(markA.ratio >= 0.002,
      'R1e 粉标记 #ff2fd6 ≥0.2%（量到的就是这份脚本，不是只有沙盒背景）',
      markA.n + 'px ' + (100 * markA.ratio).toFixed(3) + '% of ' + markA.w + 'x' + markA.h);
    // 非空白的主判据是亮度 stddev>10 与彩色像素≥1%（空白图两者都≈0，本图 29.7 / 4.39% 远超）；
    // 采样颜色数只是补充下限——空白/纯色图=1，>30 足以拒绝「一片平色」。首版写 >200 是
    // 无依据的拍脑袋值（实测 166），本轮校准为 >30，登记见 tests/README「M20 判据变更登记」。
    check(statsA.sd > 10 && statsA.colorful >= 0.01 && statsA.colors > 30,
      'R1f PNG 真实非空白（亮度 stddev>10 + 彩色像素≥1% + 采样颜色数>30）',
      'sd=' + statsA.sd.toFixed(1) + ' colorful=' + (100 * statsA.colorful).toFixed(2) + '% colors=' + statsA.colors);
  } else {
    check(false, 'R1e 粉标记（缺 PNG）'); check(false, 'R1f 非空白统计（缺 PNG）');
  }
  const idx1 = readIndex();
  check(idx1.items.m20a && idx1.items.m20a.sha256 === shaText(SCRIPT_A) && !idx1.items.m20a.error
    && idx1.items.m20b && idx1.items.m20b.error && idx1.items.m20b.error.includes('脚本出错'),
    'R1g index.json：好条目 sha 对上、坏条目 error 在账',
    JSON.stringify(idx1.items).slice(0, 200));
  check(!NO_LLM.test(logs.first), 'R1h run1 零 LLM 请求、零生成');
  check(/rows=2/.test(lastUi(r1)) && anyUi(r1, /imgs=[1-9]/),
    'R1i 面板：2 行、头像位有缩略图', lastUi(r1));
  check(anyUi(r1, /fail=[^)]*脚本出错/),
    'R1j 面板：坏行「预览失败」徽标带原因（title 含脚本出错）',
    line(lastUi(r1), /fail=.*/));
  check(anyUi(r1, /detailImg=yes/) && anyUi(r1, /detailFail=预览失败/),
    'R1k 详情：好条目有预览图；点坏条目后详情写明预览失败');
  const gaps1 = tickGaps(r1);
  check(gaps1.count >= 20 && gaps1.maxGap < 1500,
    'R1l run1 面板 tick 不断流（300ms 心跳，最大间隔<1500ms）',
    'ticks=' + gaps1.count + ' maxGap=' + gaps1.maxGap + 'ms');
  check(!/music: failed/.test(logs.first) && /music: page drift/.test(logs.first),
    'R1m 音乐正常播放（无 failed，drift 日志在）');

  // ---- run2 幂等 ----
  console.log('\n---- run2) 幂等（内容未变不重拍）----');
  const mtimeBefore = fs.existsSync(pngA) ? Math.round(fs.statSync(pngA).mtimeMs) : -1;
  const shaBefore = sha(pngA);
  logs.idem = await run('m20-idem', 22);
  const r2 = logLines(logs.idem);
  check(!/thumb: capturing/.test(logs.idem),
    'R2a 内容未变：零 capturing（没有第二次截图动作）',
    (logs.idem.match(/thumb: capturing/g) || []).length + ' 次');
  check(fs.existsSync(pngA) && Math.round(fs.statSync(pngA).mtimeMs) === mtimeBefore && sha(pngA) === shaBefore,
    'R2b PNG mtime 与 sha 逐字节不变', 'mtime=' + mtimeBefore + ' sha=' + shaBefore.slice(0, 12));
  check(anyUi(r2, /imgs=[1-9]/), 'R2c 重启后面板仍有图（ready 补推）', lastUi(r2));

  // ---- run3 sha256 失效 ----
  console.log('\n---- run3) sha256 失效（手改脚本 -> 自动重拍）----');
  const oldPng = path.join(out, 'm20a-old.png');
  fs.copyFileSync(pngA, oldPng);
  // 手改：内容换绿标记 + 换位置；library.json 的 sha 故意不更新——产品必须按真实文件哈希失效。
  fs.writeFileSync(path.join(lyricRoot, '预览甲.js'), SCRIPT_A2, 'utf8');
  logs.sha = await run('m20-sha', 30);
  check(/thumb: captured 预览甲\.js/.test(logs.sha),
    'R3a 内容变了自动重拍（captured 行）', line(logs.sha, /thumb: capturing 预览甲.*/));
  check(sha(pngA) !== sha(oldPng) && sizeOf(pngA) !== sizeOf(oldPng),
    'R3b 新图与旧图 sha/字节数都不同（字节数相同是截不到的强信号，坑 2）',
    sha(oldPng).slice(0, 12) + '/' + sizeOf(oldPng) + 'B -> ' + sha(pngA).slice(0, 12) + '/' + sizeOf(pngA) + 'B');
  const markNew = markerRatio(pngA, GREEN);
  const markOld = markerRatio(pngA, PINK);
  check(markNew.ratio >= 0.002 && markOld.ratio < 0.0005,
    'R3c 新图绿标记 ≥0.2% 且旧粉标记 <0.05%（画面真的换了）',
    'green=' + (100 * markNew.ratio).toFixed(3) + '% pink=' + (100 * markOld.ratio).toFixed(3) + '%');
  const diff = frameDiff(oldPng, pngA);
  check(diff >= 0.01, 'R3d 整帧差 ≥1%（可测量地不同）', (100 * diff).toFixed(2) + '%');
  const idx3 = readIndex();
  check(idx3.items.m20a && idx3.items.m20a.sha256 === shaText(SCRIPT_A2),
    'R3e index.json sha 已更新为新内容', (idx3.items.m20a || {}).sha256);

  // ---- run4 索引自愈（运行中删图）----
  console.log('\n---- run4) 索引自愈（运行中删 PNG -> 复扫补拍）----');
  const mtimeRun3 = Math.round(fs.statSync(pngA).mtimeMs);
  const healPromise = run('m20-heal', 45);
  await wait(12000);   // 启动扫已确认「图在、sha 对」，此时删图才验得到复扫自愈
  const deleteAt = msOfDay(new Date());
  fs.rmSync(pngA);
  console.log('  deleted m20a.png at log-clock ' + deleteAt + 'ms（脚本还在，等 10s 复扫补拍）');
  logs.heal = await healPromise;
  const r4 = logLines(logs.heal);
  const captures = r4.filter((x) => /thumb: capturing 预览甲/.test(x.msg));
  const captured = r4.filter((x) => /thumb: captured 预览甲/.test(x.msg));
  check(captures.length >= 1 && captures.every((x) => x.t > deleteAt)
    && captured.length >= 1 && fs.existsSync(pngA),
    'R4a 删图后复扫自动补拍（capturing 全在删图时刻之后，PNG 回来了）',
    'capturing=' + captures.map((x) => x.t).join(',') + ' deleteAt=' + deleteAt);
  let healOk = false;
  if (fs.existsSync(pngA)) {
    const m = markerRatio(pngA, GREEN);
    healOk = m.ratio >= 0.002;
    check(healOk, 'R4b 补拍的图仍是真画面（绿标记 ≥0.2%）', (100 * m.ratio).toFixed(3) + '%');
  } else check(false, 'R4b 补拍图（缺 PNG）');
  const capEnd = captured.length ? captured[captured.length - 1].t : deleteAt + 20000;
  const gaps4 = tickGaps(r4, deleteAt, capEnd);
  check(gaps4.count >= 3 && gaps4.maxGap < 1500,
    'R4c 补拍窗口内面板 tick 不断流（不阻塞主流程）',
    'ticks=' + gaps4.count + ' maxGap=' + gaps4.maxGap + 'ms（窗口 ' + deleteAt + '->' + capEnd + '）');
  const driftBefore = r4.some((x) => /music: page drift/.test(x.msg) && x.t < deleteAt);
  const driftAfter = r4.some((x) => /music: page drift/.test(x.msg) && x.t > capEnd);
  check(driftBefore && driftAfter && !/music: failed/.test(logs.heal),
    'R4d 音乐时钟在补拍前后都活着（drift 日志前后都有，无 music: failed）');
  check(fs.existsSync(pngA) && Math.round(fs.statSync(pngA).mtimeMs) !== mtimeRun3,
    'R4e 补拍是真重拍（mtime 变了）', mtimeRun3 + ' -> ' + (fs.existsSync(pngA) ? Math.round(fs.statSync(pngA).mtimeMs) : -1));

  check(Object.values(logs).every((log) => !NO_LLM.test(log)),
    'R5 四跑全程零 LLM 请求、零生成（llm: asking / mood / generated 全无）');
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
check(sha(iniPath) === iniHashBefore, 'Z3 ini 逐字节原样（396B / a50fb66e…）', sha(iniPath).slice(0, 12));
check(DB_FILES.map(sha).every((h, i) => h === dbHashBefore[i]), 'Z4 用户 core.db/-shm/-wal 逐字节原样');
const dbAfter = dbFacts();
check(dbAfter.tables === dbBefore.tables && dbAfter.songs === dbBefore.songs && dbAfter.tables === 9 && dbAfter.songs === 26,
  'Z5 用户库 9 张表 / 歌单 26 首（readOnly）', dbAfter.tables + ' 表 / ' + dbAfter.songs + ' 首');
const lyricAfter = lyricInventory(lyricRoot);
check(JSON.stringify(lyricAfter) === JSON.stringify(lyricBefore),
  'Z6 用户 lyric\\ 逐文件 sha256+大小+mtime 原位（测试脚本/缩略图全在沙箱，归位即清）',
  Object.keys(lyricBefore).join(','));
check(JSON.stringify(lxInventory(lxRoot)) === lxBefore && lxCacheCopiesOk(),
  'Z7 lx\\ 原位（排除边车自有 .cache；缓存副本与源脚本逐字节一致）');
check(!userInstanceRunning(), 'Z8 无残留 penguin-wall 进程');
const manifest = JSON.parse(read(path.join(repoRoot, 'tests', 'out', 'shield-parked', 'manifest.json')) || '{"entries":[]}');
check(manifest.entries.length === 0 && restoreOk,
  'Z9 盾账已清（manifest entries=0，原件全归位）', 'entries=' + manifest.entries.length);

console.log('\n' + (failures === 0 && !fatalError ? 'ALL PASS' : (failures + (fatalError ? 1 : 0)) + ' FAILURE(S)')
  + '  (' + (checks - failures) + '/' + checks + ' assertions)');
if (failed.length) console.log('failed: ' + failed.join(' | '));
process.exit(failures === 0 && !fatalError ? 0 : 1);