// M25 验收 · C2（面板手感；C1 内核频率判据全保留）。由 E:/tools/media-test/m25/run.mjs 骨架搬入仓库
// （原件保留不动，作回退），复用 tests/lib/（env.mjs / ini.mjs / lx-source.mjs），
// 产物进 tests/m25/out/（gitignored）。
//
// ★ 本轮范围（docs/M25-plan.md §6 C2，C1 判据全保留）：内核频率与协议字段之外，
//   面板手感判据真跑——A4 面板侧插值误差 p95<50ms（§8.5）、A5 rAF 回调内 JS 耗时
//   p95<2ms（§8.6，包全局 rAF 量）、D1..D4 交互不回跳（§5.4：拖动/暂停/seek/换歌，
//   单独的 D 跑开 INTERACT 门——交互 seek 会在 music: tick 日志造出合法倒退，
//   A6 连续性只吃无交互的 A 跑）、E 默认档 vs 回滚档截图（§8.7 保守对照：回滚档
//   clock_hz=25/music_tick_ms=1000，插值仍然开着，真实差异被低估而非高估）。
//   30/60Hz 各跑一次（A/B 组同判据）。F CPU 增量无可靠自动化口径，照 m30 纪律 SKIP(未验证)。
//
// 档位全部走 shieldIni 临时 ini（§8.8 已定稿：无 CLI 覆盖）：默认 30/250、60Hz、
// 回滚 25/1000、非法 42/50 与 7/5000（回落+clamp）、老渲染器档、clockHz 探针档 ×2。
//
// 手法：真 exe + 真边车 + 真音源脚本（findLxSource，自备不入库）+ 真网络；每跑一份独立
// --log（out/<tag>.log），跑完读日志断言。clockHz 字段的 live 证明用一个探针渲染器
// （out/m25-probe.js 现造）：它把收到的 clock.clockHz 放进 ack 的 first 字段，OnAck 会把
// first 原样写进 drift 日志（`first=clockHz=30`）——只读契约既有字段，不改产品协议。
// 桌面实收帧率 = drift 日志里 clocks 计数对时间戳的斜率（单屏本机；acks 每 5s 一条）。
//
// 收尾纪律（照 m30/m31）：ini 备份还原并摘 llm 三行（不打印）；lx\ lyric\ 整体挪 out/backup/
// 跑完放回；ini.bak-* 挪开放回（不读不打印）；llm.json/llm-keys.dat shieldLlm 挪开放回
// （逐字节校验，H22）；跑前跑后核 llm-keys.dat=284；只杀自己起的 pid；跑前 tasklist 核验，
// 用户实例在跑就退出（H5，不杀用户进程）。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync, execSync } from 'node:child_process';
import { shieldIni, shieldLlm, shieldDataBaks } from '../lib/ini.mjs';
import { findLxSource, LX_PREP } from '../lib/lx-source.mjs';
import {
  exe, iniPath, lxRoot, lyricRoot,
  llmKeysPath as llmKeys, llmJsonPath as jsonPath, sampleLayer,
  suiteDir, outDir, sizeOf,
} from '../lib/env.mjs';

const root = suiteDir(import.meta.url);
const repoRoot = path.resolve(root, '..', '..');
const out = outDir(import.meta.url);
const backup = path.join(out, 'backup');
const drive = path.join(root, 'm25-drive.js');
const MUSIC = ['--music-lx', 'wy:347230:320k', '--music-volume', '0'];
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
const line = (text, re) => (text.match(re) || [''])[0];
const sha = (file) => (fs.existsSync(file)
  ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : '(absent)');

let checks = 0, failures = 0, skips = 0;
const failed = [];
const skipped = [];
function check(ok, label, extra) {
  checks++;
  if (!ok) { failures++; failed.push(label); }
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? '   [' + String(extra).slice(0, 300) + ']' : ''));
}
function skip(label, reason) {
  skips++;
  skipped.push(label + ' —— ' + reason);
  console.log('SKIP(未验证) ' + label + '   [' + reason + ']');
}
class Fatal extends Error { }

// ---------------------------------------------------------------- 跑前核验
function userInstanceRunning() {
  try {
    const text = execSync('tasklist /FI "IMAGENAME eq penguin-wall.exe" /NH', { encoding: 'utf8' });
    return /penguin-wall\.exe/i.test(text);
  } catch (error) { return false; }
}

const dry = process.argv.includes('--dry');
const src = findLxSource(out);

function preflight() {
  if (!fs.existsSync(exe)) throw new Fatal('找不到 ' + exe + '（先 build.cmd 部署 C2）');
  if (!fs.existsSync(drive)) throw new Fatal('找不到驱动 ' + drive);
  if (!fs.existsSync(sampleLayer)) throw new Fatal('找不到老渲染器样本 ' + sampleLayer);
  if (!src) throw new Fatal('缺前置：' + LX_PREP);
  if (userInstanceRunning())
    throw new Fatal('penguin-wall.exe 已在运行（单实例互斥）。不杀用户进程：请用户托盘退出后再跑。');
}

if (dry) {
  console.log('DRY：只做静态检查，不动用户目录、不起程序。');
  try { preflight(); } catch (e) { console.log('note: ' + e.message); }
  for (const f of ['run.mjs', 'm25-drive.js']) {
    execFileSync(process.execPath, ['--check', path.join(root, f)], { stdio: 'inherit' });
    console.log('syntax OK: ' + f);
  }
  console.log('计划：S 静态 → W 热身 → A 默认 30/250（A4/A5 真判 + E 默认档截图）→ D 交互（INTERACT 变体）'
    + ' → B 60Hz → C 回滚 25/1000（E 保守对照截图）→ G 非法回落/clamp ×2'
    + ' → H 老渲染器 → I clockHz 探针 30/60 → E 截图核验 → 现场完整性；F 无自动化口径，如实 SKIP');
  process.exit(0);
}

// ---------------------------------------------------------------- 跑前核验：不杀用户进程（照 m31）
if (userInstanceRunning()) {
  console.error('用户自己的 penguin-wall.exe 正在跑：请先托盘退出再跑本验收（绝不杀用户进程）。');
  process.exit(2);
}

// ---------------------------------------------------------------- 现场快照（只 stat/哈希，不打印内容）
const keysBefore = sizeOf(llmKeys);
const jsonHashBefore = sha(jsonPath);
const iniHashBefore = sha(iniPath);
const inventory = (dir) => {
  if (!fs.existsSync(dir)) return {};
  const map = {};
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isFile()) map[name] = st.size;
  }
  return map;
};
const lyricBefore = inventory(lyricRoot);
const lxBefore = inventory(lxRoot);
console.log('scene: llm-keys.dat=' + keysBefore + ' bytes, llm.json sha=' + jsonHashBefore.slice(0, 12)
  + ', ini sha=' + iniHashBefore.slice(0, 12));

// ---------------------------------------------------------------- 真程序跑（每跑独立 --log）
const activeRuns = new Set();
async function run(tag, args, seconds) {
  const logFile = path.join(out, tag + '.log');
  fs.rmSync(logFile, { force: true });
  const child = spawn(exe, args.concat(['--no-tray', '--no-dialog', '--log', logFile]), { stdio: 'ignore' });
  activeRuns.add(child);
  console.log('  run ' + tag + ' (pid=' + child.pid + ', --seconds ' + seconds + ')...');
  await new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    child.on('exit', finish);
    setTimeout(() => {
      if (!done) {
        // 只杀自己起的这个测试进程（自己的收尾责任），绝不碰别人的。
        console.log('note: ' + tag + ' 超时未退，taskkill 自己的 pid=' + child.pid);
        try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { }
      }
      finish();
    }, seconds * 1000 + 30000);
  });
  activeRuns.delete(child);
  await wait(1200); // 等程序把 ini/日志写完
  const log = read(logFile);
  if (/another instance is already running/.test(log))
    throw new Fatal('别的 penguin-wall 实例抢了互斥（用户开了程序？）——停止测试，请他托盘退出');
  return log;
}

// music: tick 连续性（照 m30 tickContinuity）：1s 口径不变是 M25 的回归硬约束（§9.1）。
function tickContinuity(text) {
  const re = /(\d\d:\d\d:\d\d\.\d\d\d)  music: tick position=(\d+):(\d+):(\d+\.\d+) playing=(\w+)/g;
  const ticks = [];
  let m;
  while ((m = re.exec(text))) {
    const [h, mi, s] = m[1].split(':');
    ticks.push({
      t: ((+h) * 3600 + (+mi) * 60 + parseFloat(s)) * 1000,
      pos: (+m[2]) * 3600000 + (+m[3]) * 60000 + parseFloat(m[4]) * 1000,
    });
  }
  let maxGap = 0, back = 0;
  for (let i = 1; i < ticks.length; i++) {
    maxGap = Math.max(maxGap, ticks[i].t - ticks[i - 1].t);
    if (ticks[i].pos < ticks[i - 1].pos - 1500) back++;
  }
  return { n: ticks.length, maxGap, back };
}

// 桌面页实收帧率：drift 日志里可选 clocks 计数（§8.9）对时间戳的斜率。
// 没有该字段（老渲染器）返回 null。acks 前 3 秒每秒一条、之后每 5s 一条，跨度足够算速率。
function clocksRate(text) {
  const re = /(\d\d:\d\d:\d\d\.\d\d\d)  music: page drift=[^\n]*clocks=(\d+)/g;
  const pts = [];
  let m;
  while ((m = re.exec(text))) {
    const [h, mi, s] = m[1].split(':');
    pts.push({ t: ((+h) * 3600 + (+mi) * 60 + parseFloat(s)) * 1000, c: +m[2] });
  }
  if (pts.length < 2) return null;
  const first = pts[0], last = pts[pts.length - 1];
  const span = (last.t - first.t) / 1000;
  if (span <= 0 || last.c < first.c) return null;
  return { n: pts.length, span: +span.toFixed(1), delta: last.c - first.c, rate: +((last.c - first.c) / span).toFixed(1) };
}

// 驱动回报解析：ui: m25 report <tag> ticks=40 window=10003 err95=… … clockHz=30 tickMs=250 tickHz=30
function parseReport(text, tag) {
  const l = line(text, new RegExp('ui: m25 report ' + tag + '[^\\n]*'));
  if (!l) return null;
  const num = (k) => { const m = l.match(new RegExp(k + '=([\\d.]+)')); return m ? +m[1] : NaN; };
  return {
    ticks: num('ticks'), window: num('window'), err95: num('err95'), errMax: num('errMax'),
    paint95: num('paint95'), paintMax: num('paintMax'), fresh: num('fresh'),
    clockHz: num('clockHz'), tickMs: num('tickMs'), tickHz: num('tickHz'), raw: l,
  };
}

// 驱动交互回报：ui: m25 interact drag={…} pause={…} seek={…} next={…}（D 跑才有）。
function parseInteract(text) {
  const l = line(text, /ui: m25 interact[^\n]*/);
  if (!l) return null;
  const grab = (k) => {
    const m = l.match(new RegExp(k + '=(\\{[^}]*\\}|null)'));
    if (!m || m[1] === 'null') return null;
    try { return JSON.parse(m[1]); } catch (e) { return null; }
  };
  return { drag: grab('drag'), pause: grab('pause'), seek: grab('seek'), next: grab('next'), raw: l };
}

// ---------------------------------------------------------------- 隔离（照 m30/m31）
const ini = shieldIni();

function shieldDir(live, name) {
  const parked = path.join(backup, name);
  // 上一轮崩在半路：备份还在就先放回（同名冲突保留备份、不删任何东西，如实报告）。
  if (fs.existsSync(parked)) {
    fs.mkdirSync(live, { recursive: true });
    for (const n of fs.readdirSync(parked)) {
      if (!fs.existsSync(path.join(live, n))) fs.renameSync(path.join(parked, n), path.join(live, n));
      else console.log('note: 上轮备份冲突，保留 ' + path.join(parked, n) + '（不删，请人工核对）');
    }
    try { fs.rmdirSync(parked); } catch (e) { }
  }
  fs.mkdirSync(backup, { recursive: true });
  fs.mkdirSync(live, { recursive: true });
  fs.renameSync(live, parked);
  fs.mkdirSync(live, { recursive: true });
  return {
    restore() {
      for (const n of fs.readdirSync(live)) fs.rmSync(path.join(live, n), { recursive: true, force: true });
      for (const n of fs.readdirSync(parked)) fs.renameSync(path.join(parked, n), path.join(live, n));
      fs.rmSync(parked, { recursive: true, force: true });
    },
  };
}

// clockHz 探针渲染器（现造进 out/，不入库）：把 clock.clockHz 放进 ack 的 first 字段，
// OnAck 会把 first 原样写进 drift 日志 → `first=clockHz=30` 就是 penguin-clock 带字段的 live 证据。
// 同时带 clocks 计数，顺带复核桌面实收帧率。只读契约既有字段，不改产品协议。
const probeFile = path.join(out, 'm25-probe.js');
fs.writeFileSync(probeFile, `(function () {
  var clocks = 0, hz = null, pos = 0, seen = false;
  if (window.chrome && window.chrome.webview && window.chrome.webview.addEventListener) {
    window.chrome.webview.addEventListener('message', function (e) {
      var m = e.data;
      if (m && m.type === 'penguin-clock') { clocks++; hz = m.clockHz; pos = Number(m.positionMs) || 0; seen = true; }
    });
  }
  setInterval(function () {
    try {
      window.chrome.webview.postMessage(JSON.stringify({
        type: 'penguin-ack', version: 'penguin.lyric/1', positionMs: pos, seen: seen,
        clocks: clocks, first: 'clockHz=' + hz
      }));
    } catch (e) { }
  }, 1000);
})();
`, 'utf8');

// ---------------------------------------------------------------- 主流程
let lx = null, lyric = null, userBaks = null, llmShield = null;
let fatalError = null;
let networkOk = false;

async function main() {
  preflight();

  // 网络探针（照 m31）：取词接口不可达时 GUI 组如实 SKIP，不造假。
  try {
    const response = await fetch('https://music.163.com/api/song/lyric?id=347230&lv=1',
      { signal: AbortSignal.timeout(8000) });
    networkOk = response.ok;
  } catch (error) { console.log('  netease unreachable: ' + error.message); }

  // ------------------------------------------------------------ S 静态定档（C1 契约）
  console.log('\n---- S) 静态定档 ----');
  const engineSrc = read(path.join(repoRoot, 'src/Engine.cs'));
  const musicSrc = read(path.join(repoRoot, 'src/Music.cs'));
  const sourcesSrc = read(path.join(repoRoot, 'src/Sources.cs'));
  const overlaySrc = read(path.join(repoRoot, 'src/LyricOverlay.cs'));
  const mainSrc = read(path.join(repoRoot, 'src/MainWindow.cs'));
  const optionsSrc = read(path.join(repoRoot, 'src/Options.cs'));
  const llmSrc = read(path.join(repoRoot, 'core/llm.mjs'));
  const appSrc = read(path.join(repoRoot, 'ui/app.js'));

  check(/raw == 25 \|\| raw == 30 \|\| raw == 50 \|\| raw == 60/.test(engineSrc)
    && /GetInt\("clock_hz", 30\)/.test(engineSrc),
    'S1 Engine: clock_hz 白名单 25/30/50/60，默认 30（§8.1）', line(engineSrc, /.*GetInt\("clock_hz".*/));
  check(!/clock.hz|music.tick/i.test(optionsSrc),
    'S2 Options: 无 --clock-hz / --music-tick-ms CLI（§8.8 ini-only）');
  check(/GetInt\("music_tick_ms", 250\)/.test(mainSrc) && /ms < 100/.test(mainSrc) && /ms > 1000/.test(mainSrc),
    'S3 MainWindow: music_tick_ms 默认 250，clamp 100..1000（§8.3）', line(mainSrc, /.*GetInt\("music_tick_ms".*/));
  check(/message\["clockHz"\] = ClockHz;/.test(sourcesSrc) && /message\["clockHz"\] = _clockHz;/.test(overlaySrc),
    'S4 两处 PostClock（桌面层/置顶层）都带 clockHz（§9.7 同形状）');
  check(/tick\["clockHz"\] = _engine\.ClockHz;/.test(mainSrc)
    && /settings\["clockHz"\] = _engine\.ClockHz;/.test(mainSrc)
    && /settings\["musicTickMs"\] = PanelTickMs\(\);/.test(mainSrc)
    && /clockHz: 30, musicTickMs: 250/.test(appSrc)
    && !/key: "clockHz"|key: "musicTickMs"|setClockHz|setMusicTickMs/.test(appSrc),
    'S5 musicTick/SendState 带新字段；S.settings 默认 clockHz:30/musicTickMs:250，设置页未暴露（§8.2 ini-only）');
  check(/_ticks % _hz == 0/.test(musicSrc) && !/_ticks % 25/.test(musicSrc)
    && /内核每 25 Hz/.test(llmSrc),
    'S6 Pump 日志模数随 hz（1s 一条）；core/llm.mjs「每 25 Hz」M24 债务本轮未动（§8.4）');
  const cssSrc = read(path.join(repoRoot, 'ui/style.css'));
  check(/transform: scaleX\(0\)/.test(cssSrc) && /transform-origin: left center/.test(cssSrc)
    && /will-change: transform/.test(cssSrc)
    && /function interpPos\(\)/.test(appSrc) && /function paintPosition\(posMs\)/.test(appSrc)
    && /rafId = requestAnimationFrame\(progressLoop\)/.test(appSrc)
    && !/getBoundingClientRect/.test(line(appSrc, /function progressLoop[\s\S]*?\n  }/)),
    'S7 C2 静态：bar 走 transform（scaleX/translateX）、rAF 每帧经全局 rAF 重新请求、循环内不量布局（§5.2/§5.3）');

  if (!networkOk) {
    skip('W/A/B/C/G/H/I 全部 GUI 组', '网络不可达，wy:347230 取不了词/放不了歌');
    return;
  }

  // ------------------------------------------------------------ 隔离与临时 ini
  lx = shieldDir(lxRoot, 'lx');
  lyric = shieldDir(lyricRoot, 'lyric');
  userBaks = shieldDataBaks(path.join(out, 'user-baks'));   // H16：用户 ini.bak-* 挪开放回
  llmShield = shieldLlm();                                  // H22：llm.json/llm-keys.dat 挪开放回
  // ini：摘 llm 三行（不打印），临时键都是测试用的，restore 原样放回。
  const kept = read(iniPath).split(/\r?\n/).filter((t) => t.length > 0 && !/^llm_(base|model|key)=/.test(t));
  fs.writeFileSync(iniPath, kept.join('\r\n') + '\r\n', 'utf8');
  ini.ensure('lyrics', '1');             // 桌面歌词开：时钟的门（!_lyrics）要过
  ini.ensure('lyric_layer', '');         // 内置渲染器（H/I 组用 --lyric-layer 钉住别的）
  ini.ensure('lyric_topmost', '0');      // 置顶层关：本轮只测桌面层时钟
  ini.ensure('media_keys', '0');         // 不抢用户的媒体键
  ini.ensure('pause_maximized', '0');    // 用户在用电脑：最大化窗口不该暂停桌面层
  ini.ensure('pause_fullscreen', '0');   // 同上，全屏也不暂停（测试期间时钟要连续）
  fs.copyFileSync(src.file, path.join(lxRoot, '星海音乐源.js'));

  // ------------------------------------------------------------ W 热身：焐热取址/歌词缓存
  console.log('\n---- W) 热身 ----');
  ini.ensure('clock_hz', '30');
  ini.ensure('music_tick_ms', '250');
  const wLog = await run('warmup', MUSIC.concat(['--seconds', '22']), 22);
  check(/lyric: doc \d+ lines/.test(wLog), 'W1 热身有词可看（lyric: doc … lines）', line(wLog, /lyric: doc[^\n]*/));

  // ------------------------------------------------------------ A 默认档：clock_hz=30 / music_tick_ms=250
  // E 默认档截图顺路拍：--desktop-shot 固定 8s（测量窗内，正在放）；--ui-shot-at 22 排在
  // 驱动测量完之后（H14：拍完 1.2s Shutdown，是最后一步；驱动 ~15s 已 done，留足重试余量）。
  console.log('\n---- A) 默认档 30Hz / 250ms ----');
  const shotDefaultUi = path.join(out, 'e-default-ui.png');
  const shotDefaultDesktop = path.join(out, 'e-default-desktop.png');
  const aLog = await run('default', MUSIC.concat(['--eval-file', drive,
    '--desktop-shot', shotDefaultDesktop,
    '--ui-shot', shotDefaultUi, '--ui-shot-at', '22', '--seconds', '28']), 28);
  check(/music: clock_hz=30/.test(aLog), 'A1 启动日志 music: clock_hz=30', line(aLog, /music: clock_hz=[^\n]*/));
  check(/music: panel tick_ms=250/.test(aLog), 'A2 启动日志 music: panel tick_ms=250', line(aLog, /music: panel tick_ms=[^\n]*/));
  const repA = parseReport(aLog, 'default');
  check(repA !== null && repA.ticks >= 36 && repA.ticks <= 44,
    'A3 10s musicTick ≈ 40（36..44，250ms）', repA ? repA.raw : '驱动未回报');
  check(repA !== null && repA.err95 < 50,
    'A4 进度条插值误差 p95 < 50ms（面板侧：|画出位置−(最新tick+本地流逝)|，§8.5）',
    repA ? 'err95=' + repA.err95 + 'ms errMax=' + repA.errMax + 'ms fresh=' + repA.fresh + 'ms' : '驱动未回报');
  check(repA !== null && repA.paint95 < 2,
    'A5 rAF 回调内 JS 耗时 p95 < 2ms（包全局 rAF 量，§8.6；全帧耗时不作判据）',
    repA ? 'paint95=' + repA.paint95 + 'ms paintMax=' + repA.paintMax + 'ms' : '驱动未回报');
  const aCont = tickContinuity(aLog);
  check(aCont.n >= 8 && aCont.maxGap <= 3500 && aCont.back === 0,
    'A6 music: tick 1s 口径连续、位置不回退（回归 §9.1）', JSON.stringify(aCont));
  const aRate = clocksRate(aLog);
  check(aRate !== null && aRate.span >= 8 && aRate.rate >= 27 && aRate.rate <= 33,
    'A7 桌面页实收 ≈30Hz（clocks 斜率 27..33，§8.9）', aRate ? JSON.stringify(aRate) : 'drift 日志无 clocks 字段');
  check(repA !== null && repA.clockHz === 30 && repA.tickMs === 250,
    'A8 SendState.settings 带 clockHz=30 / musicTickMs=250（§4.3 协议）', repA ? 'clockHz=' + repA.clockHz + ' tickMs=' + repA.tickMs : '驱动未回报');
  check(repA !== null && repA.tickHz === 30,
    'A9 musicTick 带 clockHz=30（§4.3 诊断字段）', repA ? 'tickHz=' + repA.tickHz : '驱动未回报');

  // ------------------------------------------------------------ D 交互不回跳（§5.4，INTERACT 变体单独跑）
  // 交互里的 seek 会在 music: tick 日志造出合法的位置倒退，所以不混进 A 跑（A6 要干净）。
  console.log('\n---- D) 交互不回跳（拖动/暂停/seek/换歌） ----');
  const driveInteract = path.join(out, 'm25-drive-interact.js');
  fs.writeFileSync(driveInteract, 'window.__M25_INTERACT = true;\n' + read(drive), 'utf8');
  const dLog = await run('interact', MUSIC.concat(['--eval-file', driveInteract, '--seconds', '44']), 44);
  const it = parseInteract(dLog);
  check(it !== null && it.drag !== null && it.drag.n > 0 && it.drag.back === 0,
    'D1 拖动进度条无回跳（松手基准吸附，1.5s 内无退回拖动前区域，§5.4-1）',
    it ? JSON.stringify(it.drag) : '驱动未回报 interact');
  check(it !== null && it.pause !== null && it.pause.frozen === true,
    'D2 暂停后画出的位置冻结（1.2s 极差 < 50ms，§5.4-2）',
    it ? JSON.stringify(it.pause) : '驱动未回报 interact');
  check(it !== null && it.seek !== null && it.seek.n > 0 && it.seek.back === 0,
    'D3 seek 后立即吸附、无回跳（落点后 >250ms 倒退 = 0）',
    it ? JSON.stringify(it.seek) : '驱动未回报 interact');
  check(it !== null && it.next !== null && it.next.reset === true && it.next.back === 0,
    'D4 换歌后位置归零吸附、无旧歌在途 tick 回拉（§5.4-3）',
    it ? JSON.stringify(it.next) : '驱动未回报 interact');
  check(!/music: failed|tick handler failed|js error/.test(dLog), 'D5 交互全程无报错');

  // ------------------------------------------------------------ B 60Hz 档（面板推送仍 250ms，两者解耦）
  console.log('\n---- B) 60Hz 档 ----');
  ini.ensure('clock_hz', '60');
  const bLog = await run('hz60', MUSIC.concat(['--eval-file', drive, '--seconds', '26']), 26);
  check(/music: clock_hz=60/.test(bLog), 'B1 启动日志 music: clock_hz=60', line(bLog, /music: clock_hz=[^\n]*/));
  const repB = parseReport(bLog, 'hz60');
  check(repB !== null && repB.ticks >= 36 && repB.ticks <= 44,
    'B2 60Hz 档 musicTick 仍 ≈40（面板频率与时钟解耦，§4.1）', repB ? repB.raw : '驱动未回报');
  const bRate = clocksRate(bLog);
  check(bRate !== null && bRate.span >= 8 && bRate.rate >= 54 && bRate.rate <= 66,
    'B3 桌面页实收 ≈60Hz（clocks 斜率 54..66）', bRate ? JSON.stringify(bRate) : 'drift 日志无 clocks 字段');
  const bCont = tickContinuity(bLog);
  check(bCont.n >= 8 && bCont.maxGap <= 3500 && !/music: failed/.test(bLog),
    'B4 60Hz 播放不卡（tick 连续、无 failed）', JSON.stringify(bCont));
  check(repB !== null && repB.tickHz === 60 && repB.clockHz === 60,
    'B5 60Hz 档 musicTick.clockHz / settings.clockHz 都是 60', repB ? 'tickHz=' + repB.tickHz + ' clockHz=' + repB.clockHz : '驱动未回报');
  check(repB !== null && repB.err95 < 50 && repB.paint95 < 2,
    'B6 60Hz 档插值误差/回调耗时同判据（30/60Hz 各跑一次，§1.1）',
    repB ? 'err95=' + repB.err95 + 'ms paint95=' + repB.paint95 + 'ms' : '驱动未回报');

  // ------------------------------------------------------------ C 回滚档：clock_hz=25 / music_tick_ms=1000（旧行为）
  // E 对照截图顺路拍（§8.7 保守对照：插值仍然开着，只把基准更新降到 1Hz——不加 debug 键，
  // 真实差异被低估而非高估，报告如实注明）。--ui-shot-at 19 在驱动测量完（~15s）之后。
  console.log('\n---- C) 回滚档 25Hz / 1000ms ----');
  ini.ensure('clock_hz', '25');
  ini.ensure('music_tick_ms', '1000');
  const shotRollbackUi = path.join(out, 'e-rollback-ui.png');
  const shotRollbackDesktop = path.join(out, 'e-rollback-desktop.png');
  const cLog = await run('rollback', MUSIC.concat(['--eval-file', drive,
    '--desktop-shot', shotRollbackDesktop,
    '--ui-shot', shotRollbackUi, '--ui-shot-at', '19', '--seconds', '24']), 24);
  check(/music: clock_hz=25/.test(cLog), 'C1 回滚档启动日志 music: clock_hz=25', line(cLog, /music: clock_hz=[^\n]*/));
  const repC = parseReport(cLog, 'rollback');
  check(repC !== null && repC.ticks >= 8 && repC.ticks <= 12,
    'C2 回滚档 10s musicTick ≈10（1Hz 旧行为）', repC ? repC.raw : '驱动未回报');
  check(!/music: failed|tick handler failed/.test(cLog), 'C3 回滚档无报错');
  const cRate = clocksRate(cLog);
  check(cRate !== null && cRate.span >= 8 && cRate.rate >= 22.5 && cRate.rate <= 27.5,
    'C4 回滚档桌面页实收 ≈25Hz（clocks 斜率 22.5..27.5）', cRate ? JSON.stringify(cRate) : 'drift 日志无 clocks 字段');
  check(repC !== null && repC.err95 < 50,
    'C5 回滚档插值仍开（1Hz 基准下误差仍 p95<50ms——E 对照是保守对照，§8.7）',
    repC ? 'err95=' + repC.err95 + 'ms fresh=' + repC.fresh + 'ms' : '驱动未回报');

  // ------------------------------------------------------------ E 截图对比（§8.7 保守对照）
  console.log('\n---- E) 截图对比（默认档 vs 回滚档；回滚档插值仍开，保守对照） ----');
  const shotOk = (f) => fs.existsSync(f) && fs.statSync(f).size > 20 * 1024;
  const kb = (f) => (fs.existsSync(f) ? Math.round(fs.statSync(f).size / 1024) + 'KB' : '(missing)');
  check(shotOk(shotDefaultUi), 'E1 默认档面板截图（30Hz/250ms + rAF 插值）> 20KB', shotDefaultUi + ' ' + kb(shotDefaultUi));
  check(shotOk(shotRollbackUi), 'E2 回滚档面板截图（25Hz/1000ms，插值仍开）> 20KB', shotRollbackUi + ' ' + kb(shotRollbackUi));
  check(shotOk(shotDefaultDesktop), 'E3 默认档桌面截图 > 20KB', shotDefaultDesktop + ' ' + kb(shotDefaultDesktop));
  check(shotOk(shotRollbackDesktop), 'E4 回滚档桌面截图 > 20KB', shotRollbackDesktop + ' ' + kb(shotRollbackDesktop));
  console.log('note: E 对照口径（§8.7）——回滚档只降基准更新频率（clock_hz=25/music_tick_ms=1000），'
    + '面板插值仍然开着，不是「关掉插值的对比」；真实差异被低估而非高估，视觉对比留人工。');

  // ------------------------------------------------------------ G 非法值：白名单回落 warn + clamp
  console.log('\n---- G) 非法值回落 / clamp ----');
  ini.ensure('clock_hz', '42');
  ini.ensure('music_tick_ms', '50');
  const g1Log = await run('bad-42-50', MUSIC.concat(['--eval-file', drive, '--seconds', '24']), 24);
  check(/music: warn clock_hz=42 not in whitelist 25\/30\/50\/60, falling back to 30/.test(g1Log),
    'G1 clock_hz=42 非法 → warn 说清原值 42 与回落值 30（§8.1）', line(g1Log, /music: warn clock_hz=[^\n]*/));
  check(/music: clock_hz=30/.test(g1Log), 'G2 回落后生效 music: clock_hz=30', line(g1Log, /music: clock_hz=[^\n]*/));
  check(/music: panel tick_ms=100/.test(g1Log), 'G3 music_tick_ms=50 → clamp 到 100（§8.3）', line(g1Log, /music: panel tick_ms=[^\n]*/));
  const repG1 = parseReport(g1Log, 'default');
  // 100ms 档注：面板 DispatcherTimer 走 WM_TIMER，Win11 24H2 量化到 15.625ms 网格 →
  // 100ms 圆整为 109.4ms（理论 ≈91/10s，实测 90）。判据按量化后的理论值给 ±15%。
  check(repG1 !== null && repG1.ticks >= 78 && repG1.ticks <= 105,
    'G4 clamp 后 10s musicTick ≈91（100ms 档，WM_TIMER 量化到 109.4ms）', repG1 ? repG1.raw : '驱动未回报');

  ini.ensure('clock_hz', '7');
  ini.ensure('music_tick_ms', '5000');
  const g2Log = await run('bad-7-5000', MUSIC.concat(['--eval-file', drive, '--seconds', '24']), 24);
  check(/music: warn clock_hz=7 not in whitelist 25\/30\/50\/60, falling back to 30/.test(g2Log),
    'G5 clock_hz=7 非法 → warn 说清原值 7 与回落值 30', line(g2Log, /music: warn clock_hz=[^\n]*/));
  check(/music: panel tick_ms=1000/.test(g2Log), 'G6 music_tick_ms=5000 → clamp 到 1000（回滚上限）', line(g2Log, /music: panel tick_ms=[^\n]*/));
  const repG2 = parseReport(g2Log, 'rollback');
  check(repG2 !== null && repG2.ticks >= 8 && repG2.ticks <= 12,
    'G7 clamp 后 10s musicTick ≈10（1000ms 档）', repG2 ? repG2.raw : '驱动未回报');

  // ------------------------------------------------------------ H 老渲染器：只加字段，向后兼容
  console.log('\n---- H) 老渲染器（minimal 样本，不带 clocks） ----');
  ini.ensure('clock_hz', '30');
  ini.ensure('music_tick_ms', '250');
  const hLog = await run('old-renderer', MUSIC.concat(['--lyric-layer', sampleLayer, '--seconds', '18']), 18);
  check(/music: page drift=/.test(hLog), 'H1 老渲染器 ack 照常（drift 日志在）', line(hLog, /music: page drift=[^\n]*/));
  check(!/music: page drift=[^\n]*clocks=/.test(hLog),
    'H2 老渲染器不带 clocks → drift 日志无该字段（可选字段，不影响）');
  check(!/music: failed|tick handler failed|lyric: post failed/.test(hLog), 'H3 老渲染器跑 30Hz 时钟无报错');
  const hCont = tickContinuity(hLog);
  check(hCont.n >= 8 && hCont.maxGap <= 3500 && hCont.back === 0,
    'H4 老渲染器档 music: tick 1s 连续', JSON.stringify(hCont));

  // ------------------------------------------------------------ I clockHz 字段 live 探针（30 / 60 各一次）
  console.log('\n---- I) penguin-clock.clockHz 探针 ----');
  const i30Log = await run('probe-30', MUSIC.concat(['--lyric-layer', probeFile, '--seconds', '18']), 18);
  check(/music: page drift=[^\n]*first=clockHz=30/.test(i30Log),
    'I1 桌面页实收 penguin-clock 带 clockHz=30（探针经 ack.first 回报）', line(i30Log, /music: page drift=[^\n]*/));
  const i30Rate = clocksRate(i30Log);
  check(i30Rate !== null && i30Rate.span >= 8 && i30Rate.rate >= 27 && i30Rate.rate <= 33,
    'I2 探针档桌面实收 ≈30Hz', i30Rate ? JSON.stringify(i30Rate) : '无 clocks');
  ini.ensure('clock_hz', '60');
  const i60Log = await run('probe-60', MUSIC.concat(['--lyric-layer', probeFile, '--seconds', '18']), 18);
  check(/music: page drift=[^\n]*first=clockHz=60/.test(i60Log),
    'I3 60Hz 档 penguin-clock 带 clockHz=60', line(i60Log, /music: page drift=[^\n]*/));
  const i60Rate = clocksRate(i60Log);
  check(i60Rate !== null && i60Rate.span >= 8 && i60Rate.rate >= 54 && i60Rate.rate <= 66,
    'I4 探针档桌面实收 ≈60Hz', i60Rate ? JSON.stringify(i60Rate) : '无 clocks');

  // ------------------------------------------------------------ F：无自动化口径的，如实标注
  skip('F CPU 增量（30/60Hz 对比）', '无可靠自动化口径——人工性能监视器对比，或批准 typeperf 采样方案');
}

// ---------------------------------------------------------------- 执行 + 收尾
try {
  await main();
} catch (error) {
  if (error instanceof Fatal) { fatalError = error.message; console.log('\nFATAL ' + error.message); }
  else { fatalError = String(error && error.stack || error); console.log('\nERROR ' + fatalError); }
} finally {
  // 自己起的全部自己关（只杀自己的 pid）。
  for (const child of activeRuns) {
    try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { }
  }
  await wait(1500); // 等程序把 ini 写完再还原

  if (lx) lx.restore();
  if (lyric) lyric.restore();
  if (llmShield) {
    // H22：逐字节还原，失败重试（EPERM/EBUSY 多是程序刚退出）。
    for (let attempt = 0; attempt < 5; attempt++) {
      llmShield.restore();
      await wait(400);
      if (sha(jsonPath) === jsonHashBefore && sizeOf(llmKeys) === keysBefore) break;
    }
  }
  ini.restore();
  // 确保测试键不留在用户 ini 里（shieldIni 已原样放回；这里再核一遍，同 m30 纪律）。
  const restored = read(iniPath);
  if (/^(clock_hz|music_tick_ms|lyric_topmost)=/m.test(restored)) {
    fs.writeFileSync(iniPath, restored.split(/\r?\n/)
      .filter((t) => !/^(clock_hz|music_tick_ms|lyric_topmost)=/.test(t)).join('\r\n'), 'utf8');
    console.log('note: 用户 ini 里的 clock_hz/music_tick_ms/lyric_topmost 测试键已摘除');
  }
  if (userBaks) userBaks.restore();
  if (src) src.cleanup();
}

// ---------------------------------------------------------------- 现场完整性
console.log('\n---- 现场完整性 ----');
const keysAfter = sizeOf(llmKeys);
check(keysBefore === 284 && keysAfter === 284, 'llm-keys.dat 未碰：284 → 284 字节', keysBefore + ' -> ' + keysAfter);
check(sha(jsonPath) === jsonHashBefore, '用户 data\\llm.json 逐字节原样（active=magpie 双档案，H22）',
  jsonHashBefore.slice(0, 12) + ' -> ' + sha(jsonPath).slice(0, 12));
const iniNow = read(iniPath);
check(sha(iniPath) === iniHashBefore && !/^(clock_hz|music_tick_ms|lyric_topmost)=/m.test(iniNow),
  'ini 逐字节还原，无 clock_hz/music_tick_ms/lyric_topmost 测试值',
  iniHashBefore.slice(0, 12) + ' -> ' + sha(iniPath).slice(0, 12));
const sameInventory = (a, b) => JSON.stringify(Object.keys(a).sort().map((k) => [k, a[k]]))
  === JSON.stringify(Object.keys(b).sort().map((k) => [k, b[k]]));
check(sameInventory(lyricBefore, inventory(lyricRoot)) && sameInventory(lxBefore, inventory(lxRoot)),
  '用户 lyric\\ 与 lx\\ 原样（测试脚本已清走）',
  'lyric ' + Object.keys(lyricBefore).length + '->' + Object.keys(inventory(lyricRoot)).length
  + ', lx ' + Object.keys(lxBefore).length + '->' + Object.keys(inventory(lxRoot)).length);
check(!userInstanceRunning(), '无残留 penguin-wall.exe（自起进程自己关）');

console.log('\n' + (fatalError ? 'ABORTED: ' + fatalError : (failures === 0 ? 'ALL PASS' : failures + ' FAILURE(S)'))
  + ' (' + (checks - failures) + '/' + checks + ')' + (skips ? ', ' + skips + ' SKIP' : ''));
if (failed.length) { console.log('失败清单:'); for (const f of failed) console.log('  - ' + f); }
if (skipped.length) { console.log('未验证清单（如实标注，不造假）:'); for (const s of skipped) console.log('  - ' + s); }
console.log('logs: ' + out);
process.exit(fatalError || failures > 0 ? 1 : 0);