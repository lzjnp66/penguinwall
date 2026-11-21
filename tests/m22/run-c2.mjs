// M22 C2 · 内核同频分发真程序验收（C1 的边车判据仍在 run.mjs，39 条不动）。
//
// 手法：真 exe（部署副本）+ 真边车 + 本地合成点击轨（makeClickTrack 95s，现造不入库，
// 绝不走网络音源——避开 HANDOFF §4.5 第 8 条的流媒体 5XX 崩溃路径）。桌面层用探针渲染器
// （m22-probe.js，--lyric-layer 注入）经 penguin-ack.first 把 audioIndex/energy/clockHz
// 回报进 drift 日志；面板用 m22-drive.js（--eval-file）数 musicTick 的 M22 新字段并做
// seek/暂停交互；网页壁纸订阅门用 m22-page.html（自己 enableAudio()，经 props-ack 回报）。
//
// 判据（docs/upgrade-plan.md §2.4 真程序四项 + 本轮附加）：
//   F 主跑 30Hz：30s 内 penguin-clock ≈900 帧（clocks 斜率）、面板 ai 逐帧对表、
//     seek 60s 后 audioIndex≈1800 跟上、暂停 ai/energy 冻结（极差 0）、
//     桌面层与面板同源（暂停窗内桌面 ack 的 ai/e == 面板回报，同一份缓存帧同一个 FrameAt）；
//   G 改频 30→60：SetClockHz 触发重析（本轮决定，契约允许），过渡期旧缓存行按自己的
//     fps=30 服务、新行落地按 60——FrameAt 用缓存行 fps 不是当前 ClockHz（§4.4）；
//   H 老渲染器：minimal 样本照旧 ack、无报错（只加不改，penguin.lyric/1 不升版本）；
//   I 订阅门（歌词关）：enableAudio() 后时钟照发、音频字段照收（v1 §5.5 新门）；
//   J --no-audio：内核不请求、边车同收 --no-audio（透传）、订阅页一条时钟都收不到
//     （门退回 M22 之前「仅歌词」），连 audioPending 都没有（节拍层也关，v1 §5.8）；
//   K audio_reactive=0：时钟照发但帧帧 audioPending:true（退 M21 词时间节拍层），不请求；
//     J vs K 即两开关的行为差异；
//   L 无 ffmpeg：边车与内核各记一条 audio: no ffmpeg, beat layer only，不报错不崩，
//     歌词层照常、时钟帧帧 audioPending；
//   P 像素随能量变化（C3 起转 PASS，原 C2 SKIP 项）：内置渲染器 + 能量起伏轨
//     （makeEnergyTrack 64s，16s 响/轻交替），同一份音轨同一截图时刻（8s）两跑——
//     对照跑自然播到响段，seek 跑（m22-seek.js）钉在轻段 20s；--lyric-shot 出图，
//     px.mjs（ffmpeg 解 rgba）数底部粒子柱窄带的彩色像素：响段必须显著多于轻段，
//     且整帧差异可测量。drift 日志 audio=bands 证明渲染器真在用音频（ack audioMode）。
//
// 隔离（照 m25/m31 + 本轮加 db 盾）：ini 备份还原（临时 ini 不含 llm 行、不打印）；
// lx\ lyric\ 整体挪 out/backup/ 跑完放回；ini.bak-* 挪开放回；llm.json/llm-keys.dat
// shieldLlm 挪开放回（逐字节校验，H22）；**用户 core.db/-shm/-wal 与 data\cache 整体
// 挪开放回（逐字节校验）**——测试期间程序写的是沙箱新库，audio_analysis 由程序自己写，
// 用户库既有 8 张表一个字节都不碰。跑前跑后核 llm-keys.dat=284；只杀自己起的 pid；
// 跑前 tasklist 核验，用户实例在跑就退出（H5，不杀用户进程）。
//
// 前置：先 build.cmd（BUILD OK + DEPLOYED）；ffmpeg（PENGUIN_FFMPEG）；不需要网络/音源脚本。
// 跑法：node tests/m22/run-c2.mjs   （约 5.5 分钟，含 C3 像素两跑；产物在 tests/m22/out/，gitignored）
//       node tests/m22/run-c2.mjs --dry   （只静态检查，不动用户目录、不起程序）
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync, execSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { shieldIni, shieldLlm, shieldDataBaks } from '../lib/ini.mjs';
import {
  exe, deploy, iniPath, dataDir, lxRoot, lyricRoot, ffmpeg, ffmpegDir,
  llmKeysPath as llmKeys, llmJsonPath as jsonPath, sampleLayer,
  suiteDir, outDir, sizeOf,
} from '../lib/env.mjs';
import { makeClickTrack, makeEnergyTrack } from '../lib/make-media.mjs';
import { loadPng, regionStats } from '../m30/px.mjs';

const root = suiteDir(import.meta.url);
const repoRoot = path.resolve(root, '..', '..');
const out = outDir(import.meta.url);
const backup = path.join(out, 'backup');
const drive = path.join(root, 'm22-drive.js');
const probeLayer = path.join(root, 'm22-probe.js');
const probePage = path.join(root, 'm22-page.html');
const wall = path.join(out, 'wall');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
const line = (text, re) => (text.match(re) || [''])[0];
const win = (p) => p.replace(/\//g, '\\');
const sha = (file) => (fs.existsSync(file)
  ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : '(absent)');

let checks = 0, failures = 0, skips = 0;
const failed = [], skipped = [];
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

function preflight() {
  if (!fs.existsSync(exe)) throw new Fatal('找不到 ' + exe + '（先 build.cmd 部署 C2）');
  if (!fs.existsSync(deploy + '/core/audio.mjs')) throw new Fatal('部署副本没有 core/audio.mjs——先 build.cmd');
  if (!fs.existsSync(ffmpeg)) throw new Fatal('缺 ffmpeg（' + ffmpeg + '）——设 PENGUIN_FFMPEG');
  for (const f of [drive, probeLayer, probePage, sampleLayer])
    if (!fs.existsSync(f)) throw new Fatal('找不到 ' + f);
  if (userInstanceRunning())
    throw new Fatal('penguin-wall.exe 已在运行（单实例互斥）。不杀用户进程：请用户托盘退出后再跑。');
}

const dry = process.argv.includes('--dry');
if (dry) {
  console.log('DRY：只做静态检查，不动用户目录、不起程序。');
  try { preflight(); } catch (e) { console.log('note: ' + e.message); }
  for (const f of ['run-c2.mjs', 'm22-drive.js', 'm22-probe.js'])
    execFileSync(process.execPath, ['--check', path.join(root, f)], { stdio: 'inherit' });
  console.log('计划：S 静态 → F 主跑 30Hz（帧数/对表/seek/暂停/同源）→ G 改频 30→60 过渡'
    + ' → H 老渲染器 → I 订阅门（歌词关）→ J --no-audio → K audio_reactive=0 → L 无 ffmpeg'
    + ' → P 像素随能量变化（响/轻两跑 + px 数像素）→ 现场完整性');
  process.exit(0);
}

if (userInstanceRunning()) {
  console.error('用户自己的 penguin-wall.exe 正在跑：请先托盘退出再跑本验收（绝不杀用户进程）。');
  process.exit(2);
}

// ---------------------------------------------------------------- 现场快照（只 stat/哈希，不打印内容）
const keysBefore = sizeOf(llmKeys);
const jsonHashBefore = sha(jsonPath);
const iniHashBefore = sha(iniPath);
const DB_FILES = ['core.db', 'core.db-shm', 'core.db-wal'].map((n) => dataDir + '/' + n);
const dbHashBefore = DB_FILES.map(sha);
const inventory = (dir) => {
  if (!fs.existsSync(dir)) return {};
  const map = {};
  for (const name of fs.readdirSync(dir)) {
    const st = fs.statSync(path.join(dir, name));
    if (st.isFile()) map[name] = st.size;
  }
  return map;
};
const lyricBefore = inventory(lyricRoot);
const lxBefore = inventory(lxRoot);
function userDbSchema() {
  if (!fs.existsSync(dataDir + '/core.db')) return null;
  const db = new DatabaseSync(dataDir + '/core.db', { readOnly: true });
  try {
    return db.prepare("select name, sql from sqlite_master where type='table' order by name").all()
      .map((r) => r.name + '|' + r.sql).join('\n');
  } finally { db.close(); }
}
const userSchemaBefore = userDbSchema();
function userAudioRowCount() {
  if (!fs.existsSync(dataDir + '/core.db')) return 0;
  const db = new DatabaseSync(dataDir + '/core.db', { readOnly: true });
  try {
    const t = db.prepare("select name from sqlite_master where type='table' and name='audio_analysis'").all();
    return t.length ? Number(db.prepare('select count(*) c from audio_analysis').get().c) : 0;
  } finally { db.close(); }
}
const userAudioRowsBefore = userAudioRowCount();
console.log('scene: llm-keys.dat=' + keysBefore + 'B (只 stat), llm.json/ini/core.db* 已哈希, 用户库 schema 已快照');

// ---------------------------------------------------------------- fixture：95s 点击轨 + 探针壁纸
const wav = makeClickTrack(path.join(out, 'media95'), 95);
fs.mkdirSync(wall, { recursive: true });
fs.copyFileSync(probePage, path.join(wall, 'm22-page.html'));
const pageWin = win(path.join(wall, 'm22-page.html'));
const wavWin = win(wav);
console.log('fixture: ' + wav + ' (' + sizeOf(wav) + 'B, 95s, ffmpeg 现造不入库); 壁纸 ' + pageWin);

// ---------------------------------------------------------------- 隔离
const ini = shieldIni();

function shieldDir(live, name) {
  const parked = path.join(backup, name);
  if (fs.existsSync(parked)) {   // 上一轮崩在半路：备份还在就先放回（冲突保留备份，不删）
    fs.mkdirSync(live, { recursive: true });
    for (const n of fs.readdirSync(parked)) {
      if (!fs.existsSync(path.join(live, n))) fs.renameSync(path.join(parked, n), path.join(live, n));
      else console.log('note: 上轮备份冲突，保留 ' + path.join(parked, n) + '（不删，请人工核对）');
    }
    try { fs.rmdirSync(parked); } catch (e) { }
  }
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

// 用户 core.db/-shm/-wal：字节盾（读进内存→删→跑完写回逐字节校验，照 shieldLlm 的纪律）。
// 测试期间程序建的是全新沙箱库（audio_analysis 由程序自己写），用户库一个字节都不碰。
function shieldDb() {
  const saved = DB_FILES.map((f) => (fs.existsSync(f) ? fs.readFileSync(f) : null));
  for (const f of DB_FILES) {
    if (!fs.existsSync(f)) continue;
    try { fs.rmSync(f, { force: true }); }
    catch (error) { throw new Fatal('挪不走用户库 ' + f + ': ' + error.code + '（原件还在原位，整套停）'); }
  }
  return {
    restore() {
      let allOk = true;
      DB_FILES.forEach((f, i) => {
        for (let attempt = 1; attempt <= 6; attempt++) {
          try {
            if (saved[i] === null) { fs.rmSync(f, { force: true }); }
            else fs.writeFileSync(f, saved[i]);
            const ok = saved[i] === null ? !fs.existsSync(f)
              : fs.existsSync(f) && fs.readFileSync(f).equals(saved[i]);
            if (ok) return;
          } catch (error) { /* EPERM/EBUSY：程序刚退出，重试 */ }
          Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400 * attempt);
        }
        allOk = false;
        if (saved[i] !== null) {
          fs.writeFileSync(f + '.rescue', saved[i]);
          console.log('shieldDb: FAIL ' + f + ' 还原失败——原件字节已存到 ' + f + '.rescue，请人工拷回');
        }
      });
      return allOk;
    },
  };
}

// ---------------------------------------------------------------- 真程序跑（每跑独立 --log）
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
  await wait(1200);   // 等程序把 ini/日志写完
  const log = read(logFile);
  if (/another instance is already running/.test(log))
    throw new Fatal('别的 penguin-wall 实例抢了互斥（用户开了程序？）——停止测试，请他托盘退出');
  return log;
}

function writeIni(overrides) {
  const base = {
    lyrics: '1', lyric_layer: '', lyric_topmost: '0', media_keys: '0',
    pause_maximized: '0', pause_fullscreen: '0',
    clock_hz: '30', music_tick_ms: '250',
    folders: win(wall), ffmpeg_path: win(ffmpeg), audio_reactive: '1',
  };
  const map = Object.assign(base, overrides);
  fs.writeFileSync(iniPath, Object.keys(map).map((k) => k + '=' + map[k]).join('\r\n') + '\r\n', 'utf8');
}
const MUSIC = ['--music', wavWin, '--music-volume', '0'];
const PAGE = ['--file', pageWin];

// ---------------------------------------------------------------- 日志解析
const tsOf = (l) => {
  const m = l.match(/^(\d\d):(\d\d):(\d\d)\.(\d\d\d)/);
  return m ? ((+m[1]) * 3600 + (+m[2]) * 60 + (+m[3])) * 1000 + (+m[4]) : null;
};
function tickContinuity(text) {
  const re = /(\d\d:\d\d:\d\d\.\d\d\d)  music: tick position=(\d+):(\d+):(\d+\.\d+) playing=(\w+)/g;
  const ticks = [];
  let m;
  while ((m = re.exec(text))) {
    ticks.push({ t: tsOf(m[0]), pos: (+m[2]) * 3600000 + (+m[3]) * 60000 + parseFloat(m[4]) * 1000 });
  }
  let maxGap = 0, back = 0;
  for (let i = 1; i < ticks.length; i++) {
    maxGap = Math.max(maxGap, ticks[i].t - ticks[i - 1].t);
    if (ticks[i].pos < ticks[i - 1].pos - 1500) back++;
  }
  return { n: ticks.length, maxGap, back };
}
// 桌面实收帧率：drift 日志 clocks 计数对时间戳的斜率（照 m25 §8.9）。
function clocksRate(text) {
  const re = /(\d\d:\d\d:\d\d\.\d\d\d)  music: page drift=[^\n]*clocks=(\d+)/g;
  const pts = [];
  let m;
  while ((m = re.exec(text))) pts.push({ t: tsOf(m[0]), c: +m[2] });
  if (pts.length < 2) return null;
  const first = pts[0], last = pts[pts.length - 1];
  const span = (last.t - first.t) / 1000;
  if (span <= 0 || last.c < first.c) return null;
  return { n: pts.length, span: +span.toFixed(1), delta: last.c - first.c, rate: +((last.c - first.c) / span).toFixed(1) };
}
const driftLines = (text) => text.match(/\d\d:\d\d:\d\d\.\d\d\d  music: page drift=[^\n]*/g) || [];
const firstOf = (l) => (l.match(/first=(.*?) last=/) || ['', ''])[1];
const kv = (s, k) => { const m = s.match(new RegExp(k + '=(-?[\\d.]+|null)')); return m ? (m[1] === 'null' ? null : +m[1]) : NaN; };
// 面板驱动回报：ui: m22 report main n=… win=… aiBad=… exact=… eBad=… pend=… hz=…
function panelReport(text, tag) {
  const l = line(text, new RegExp('ui: m22 report ' + tag + '[^\\n]*'));
  if (!l) return null;
  const num = (k) => { const m = l.match(new RegExp(k + '=([\\d.]+)')); return m ? +m[1] : NaN; };
  return { n: num('n'), win: num('win'), aiBad: num('aiBad'), exact: num('exact'), eBad: num('eBad'),
    pend: num('pend'), hz: num('hz'), pre: num('pre'), preBad: num('preBad'), bad: num('bad'),
    finalHz: num('finalHz'), finalOk: num('finalOk'), raw: l };
}
function panelInteract(text) {
  const l = line(text, /ui: m22 interact[^\n]*/);
  if (!l) return null;
  const grab = (k) => {
    const m = l.match(new RegExp(k + '=(\\{[^}]*\\}|null)'));
    if (!m || m[1] === 'null') return null;
    try { return JSON.parse(m[1]); } catch (e) { return null; }
  };
  return { seek: grab('seek'), pause: grab('pause'), raw: l };
}
// 网页探针回报：props: page applied …"m22":"clocks=… …"（取最后一条）
function pageReport(text) {
  const all = text.match(/props: page applied [^\n]*"m22":"[^"]+"/g) || [];
  if (!all.length) return null;
  const m = all[all.length - 1].match(/"m22":"([^"]+)"/);
  const s = m[1];
  return { clocks: kv(s, 'clocks'), pend: kv(s, 'pend'), aiSeen: kv(s, 'aiSeen'), bad: kv(s, 'bad'),
    ai: kv(s, 'ai'), e: kv(s, 'e'), hz: kv(s, 'hz'), pos: kv(s, 'pos'), sub: kv(s, 'sub'), raw: s };
}

// ---------------------------------------------------------------- 主流程
let lx = null, lyric = null, cacheShield = null, dbShield = null, userBaks = null, llmShield = null;
let fatalError = null;
let jReport = null, kReport = null;

async function main() {
  preflight();

  // ------------------------------------------------------------ S 静态定档（§4.4 契约）
  console.log('\n---- S) 静态定档 ----');
  const audioSrc = read(path.join(repoRoot, 'src/Audio.cs'));
  const sourcesSrc = read(path.join(repoRoot, 'src/Sources.cs'));
  const engineSrc = read(path.join(repoRoot, 'src/Engine.cs'));
  const overlaySrc = read(path.join(repoRoot, 'src/LyricOverlay.cs'));
  const mainSrc = read(path.join(repoRoot, 'src/MainWindow.cs'));
  const optionsSrc = read(path.join(repoRoot, 'src/Options.cs'));
  const coreSrc = read(path.join(repoRoot, 'src/Core.cs'));

  check(/Math\.Floor\(positionMs \/ 1000\.0 \* _fps\)/.test(audioSrc)
    && !/FrameAt[\s\S]{0,400}_clockHz/.test(audioSrc),
    'S1 Audio.FrameAt 用缓存行自己的 _fps 算索引，不沾当前 ClockHz（§4.4）');
  check(/body\["fps"\] = _clockHz\(\)/.test(audioSrc),
    'S2 Request 的 POST 带 fps = Engine.ClockHz（§4.4）', line(audioSrc, /.*body\["fps"\].*/));
  check(/bool audioLive = _audioSubscribed && _pageReady && Audio != null && Audio\.WantsClock;/.test(sourcesSrc)
    && /if \(!lyricLive && !audioLive\) return;/.test(sourcesSrc),
    'S3 SetClock 门 = 歌词开 OR 页面订阅音频（v1 §5.5），--no-audio 退回仅歌词');
  const callSites = (sourcesSrc.match(/Audio\.AddFields\(/g) || []).length
    + (overlaySrc.match(/_audio\.AddFields\(/g) || []).length
    + (mainSrc.match(/Audio\.AddFields\(/g) || []).length;
  check(callSites === 3 && /public void AddFields\(/.test(audioSrc),
    'S4 桌面层/置顶层/面板 tick 三处都走同一个 Audio.AddFields（同源，一份缓存帧一个口径）', 'callSites=' + callSites);
  check(/a == "--no-audio"/.test(optionsSrc) && /NoAudio \? " --no-audio" : ""/.test(coreSrc),
    'S5 内核解析 --no-audio 并透传给边车命令行');
  check(/public void SetClockHz\(int hz\)/.test(audioSrc) && /Audio\.SetClockHz\(hz\);/.test(engineSrc),
    'S6 SetClockHz 改频触发重析（本轮决定，契约允许）；旧帧按自己的 fps 服务到新行落地');

  // ------------------------------------------------------------ 隔离与临时 ini
  lx = shieldDir(lxRoot, 'lx');
  lyric = shieldDir(lyricRoot, 'lyric');
  cacheShield = shieldDir(dataDir + '/cache', 'cache');
  dbShield = shieldDb();
  userBaks = shieldDataBaks(path.join(out, 'user-baks'));
  llmShield = shieldLlm();

  // ------------------------------------------------------------ F 主跑 30Hz
  console.log('\n---- F) 主跑 30Hz：帧数 / 逐帧对表 / seek / 暂停 / 同源 ----');
  writeIni({});
  const fLog = await run('c2-main', PAGE.concat(['--lyric-layer', win(probeLayer)], MUSIC,
    ['--eval-file', drive, '--seconds', '65']), 65);
  check(/audio: request file:[^\n]*fps 30\)/.test(fLog),
    'F1 内核请求分析（fps=ClockHz=30）', line(fLog, /audio: request[^\n]*/));
  const sideReady = line(fLog, /core: (err )?audio: analysis ready file:[^\n]*/);
  const sideFrames = +(sideReady.match(/ (\d+) frames/) || [0, 0])[1];
  check(sideFrames >= 2800 && sideFrames <= 2900 && /8 bands/.test(sideReady),
    'F2 边车分析就绪 ≈2850 帧（95s×30fps，8 bands）', sideReady);
  const kernReady = line(fLog, /audio: ready file:[^\n]*@30fps[^\n]*/);
  const kernFrames = +(kernReady.match(/ (\d+) frames/) || [0, 0])[1];
  const bpm = +(kernReady.match(/bpm (\d+)/) || [0, 0])[1];
  check(kernFrames === sideFrames && bpm >= 100 && bpm <= 140,
    'F3 内核缓存就绪日志（帧数与边车一致，点击轨 bpm≈120）', kernReady);
  const repF = panelReport(fLog, 'main');
  check(repF !== null && repF.n >= 100 && repF.n <= 140 && repF.aiBad === 0 && repF.eBad === 0
    && repF.pend === 0 && repF.hz === 30 && repF.exact >= repF.n * 0.9,
    'F4 面板 30s 测量窗：musicTick.audioIndex 逐帧=floor(pos/1000*clockHz)、energy 0..255、无 pending',
    repF ? repF.raw : '驱动未回报');
  const rateF = clocksRate(fLog);
  check(rateF !== null && rateF.span >= 25 && rateF.rate >= 27 && rateF.rate <= 33,
    'F5 真程序①：30s 内 penguin-clock ≈900 帧（桌面 clocks 斜率 27..33Hz → 810..990/30s）',
    rateF ? JSON.stringify(rateF) + ' → 30s≈' + Math.round(rateF.rate * 30) + '帧' : 'drift 无 clocks');
  const itF = panelInteract(fLog);
  const seekOk = itF && itF.seek && Math.abs(itF.seek.pos - 60000) <= 2000
    && itF.seek.ai >= 1790 && Math.abs(itF.seek.ai - Math.floor(itF.seek.pos / 1000 * 30)) <= 2;
  check(seekOk, 'F6 真程序②：seek 60s 后 audioIndex 跟上（≈1800，与位置逐帧对表）',
    itF ? JSON.stringify(itF.seek) : '驱动未回报 interact');
  const pauseOk = itF && itF.pause && itF.pause.spread === 0 && itF.pause.eSpread === 0
    && itF.pause.playing === false && itF.pause.n >= 8;
  check(pauseOk, 'F7 真程序③：暂停冻结（2.4s 窗 audioIndex/energy 极差 0，playing:false 照发）',
    itF ? JSON.stringify(itF.pause) : '驱动未回报 interact');
  // 同源：暂停窗内桌面歌词层 ack 的 ai/e 必须等于面板回报（同一份缓存帧、同一个 FrameAt）。
  let sameSrc = null;
  if (itF && itF.pause) {
    const t0 = tsOf(line(fLog, /\d\d:\d\d:\d\d\.\d\d\d  ui: m22 pause-start/));
    const t1 = tsOf(line(fLog, /\d\d:\d\d:\d\d\.\d\d\d  ui: m22 pause-end/));
    if (t0 !== null && t1 !== null) {
      const inWin = driftLines(fLog).filter((l) => { const t = tsOf(l); return t >= t0 && t <= t1 + 50; });
      const vals = inWin.map((l) => firstOf(l)).filter((s) => /^ai=\d/.test(s));
      sameSrc = { acks: inWin.length, matched: vals.filter((s) => kv(s, 'ai') === itF.pause.ai && kv(s, 'e') === itF.pause.e).length,
        sample: vals[0] || '(窗口内无带 ai 的 ack)' };
    }
  }
  check(sameSrc !== null && sameSrc.acks >= 1 && sameSrc.matched === sameSrc.acks && sameSrc.matched >= 1,
    'F8 桌面层与面板同源：暂停窗内桌面 ack 的 ai/e 与面板逐值相等（§2.4 完成标准）',
    sameSrc ? JSON.stringify(sameSrc) + ' 面板 pause=' + JSON.stringify(itF.pause) : '无暂停窗日志');
  const lastFirst = firstOf(driftLines(fLog).slice(-1)[0] || '');
  check(kv(lastFirst, 'bad') === 0 && kv(lastFirst, 'ai') !== null,
    'F9 桌面歌词层逐帧对表 bad=0（audioIndex=floor(pos/1000*clockHz)±1）', lastFirst);
  check(kv(lastFirst, 'beats') > 0,
    'F10 beat 字段真的在跳（点击轨每 0.5s 一拍）', 'beats=' + kv(lastFirst, 'beats'));
  check(!/music: failed|tick handler failed|audio: failed|lyric: post failed/.test(fLog),
    'F11 主跑全程无报错');

  // ------------------------------------------------------------ G 改频 30→60（过渡期旧行按自己的 fps）
  console.log('\n---- G) 改频 30→60：重析 + 过渡期索引口径 ----');
  writeIni({});
  const driveHz = path.join(out, 'm22-drive-hz.js');
  fs.writeFileSync(driveHz, 'window.__M22_HZ = 60;\n' + read(drive), 'utf8');
  const gLog = await run('c2-hz', PAGE.concat(['--lyric-layer', win(probeLayer)], MUSIC,
    ['--eval-file', driveHz, '--seconds', '40']), 40);
  check(/audio: clock_hz -> 60, re-requesting file:/.test(gLog),
    'G1 SetClockHz 触发重析日志', line(gLog, /audio: clock_hz[^\n]*/));
  check(/core: (err )?audio: cache fps 30 != clock 60, re-analysing/.test(gLog),
    'G2 边车 fps 不符作废重析（C1 机制，内核改频真的传到了）', line(gLog, /core: (err )?audio: cache fps[^\n]*/));
  check(/audio: ready file:[^\n]*@60fps/.test(gLog) && /music: clock_hz=60/.test(gLog),
    'G3 新行 @60fps 落地', line(gLog, /audio: ready file:[^\n]*@60fps[^\n]*/));
  const repG = panelReport(gLog, 'hz');
  check(repG !== null && repG.preBad === 0 && repG.bad === 0 && repG.finalHz === 60 && repG.finalOk === 1,
    'G4 过渡期索引不漂移：改频后旧行按 fps=30、新行按 60，两个口径都不沾的样本=0',
    repG ? repG.raw : '驱动未回报');
  check(!/music: failed|audio: failed/.test(gLog), 'G5 改频全程无报错（不重载壁纸不断音乐）');

  // ------------------------------------------------------------ H 老渲染器（只加不改）
  console.log('\n---- H) 老渲染器：新字段不破坏旧契约 ----');
  writeIni({});
  const hLog = await run('c2-old', PAGE.concat(['--lyric-layer', win(sampleLayer)], MUSIC, ['--seconds', '22']), 22);
  check(/music: page drift=/.test(hLog), 'H1 老渲染器 ack 照常', line(hLog, /music: page drift=[^\n]*/));
  check(!/music: page drift=[^\n]*clocks=/.test(hLog), 'H2 老渲染器不带 clocks（可选字段，忽略即可）');
  check(!/music: failed|tick handler failed|lyric: post failed|audio: failed/.test(hLog),
    'H3 老渲染器吃 30Hz 时钟 + bands/energy/beat/audioIndex 新字段无报错');
  const hCont = tickContinuity(hLog);
  check(hCont.n >= 8 && hCont.maxGap <= 3500 && hCont.back === 0,
    'H4 老渲染器档 music: tick 1s 连续', JSON.stringify(hCont));
  check(/audio: ready file:[^\n]*@30fps/.test(hLog),
    'H5 分析照常就绪（字段照发，老渲染器不认识就忽略——契约 penguin.lyric/1 不升版本）');

  // ------------------------------------------------------------ I 订阅门（歌词关）
  console.log('\n---- I) 歌词关 + enableAudio()：新门放行 ----');
  writeIni({ lyrics: '0' });
  const iLog = await run('c2-sub', PAGE.concat(MUSIC, ['--seconds', '22']), 22);
  check(/audio: page subscribed/.test(iLog), 'I1 订阅日志', line(iLog, /audio: page subscribed[^\n]*/));
  const iRep = pageReport(iLog);
  check(iRep !== null && iRep.sub === 1 && iRep.clocks >= 300 && iRep.aiSeen >= 150 && iRep.bad === 0,
    'I2 歌词关着时钟照发、音频字段照收且逐帧对表（v1 §5.5：订阅与歌词互不依赖）',
    iRep ? iRep.raw : '页面未回报');
  check(!/lyric: page ready/.test(iLog), 'I3 确实没有歌词层（门纯靠订阅打开）');
  check(iRep !== null && iRep.hz === 30 && iRep.ai !== null
    && Math.abs(iRep.ai - Math.floor(iRep.pos / 1000 * 30)) <= 2,
    'I4 订阅页的 audioIndex 与位置对表（clockHz=30 随帧下发，页面不猜）',
    iRep ? 'ai=' + iRep.ai + ' pos=' + iRep.pos : '页面未回报');

  // ------------------------------------------------------------ J --no-audio（硬关）
  console.log('\n---- J) --no-audio：不请求、不下发、门退回仅歌词 ----');
  writeIni({ lyrics: '0' });
  const jLog = await run('c2-noaudio', PAGE.concat(MUSIC, ['--no-audio', '--seconds', '20']), 20);
  check(/\d\d:\d\d:\d\d\.\d\d\d  audio: off \(--no-audio\), analysis and beat layer disabled/.test(jLog),
    'J1 内核硬关日志原文', line(jLog, /\d\d:\d\d:\d\d\.\d\d\d  audio: off[^\n]*/));
  check(/core: (err )?audio: off \(--no-audio\), analysis and beat layer disabled/.test(jLog),
    'J2 边车同收 --no-audio（内核透传，两半同一个硬关）', line(jLog, /core: (err )?audio: off[^\n]*/));
  check(!/audio: request/.test(jLog), 'J3 内核一条分析请求都没发');
  jReport = pageReport(jLog);
  check(jReport !== null && jReport.sub === 1 && jReport.clocks === 0 && jReport.aiSeen === 0 && jReport.pend === 0,
    'J4 订阅页一条时钟都收不到（门退回 M22 之前「仅歌词」），连 audioPending 都没有（节拍层也关）',
    jReport ? jReport.raw : '页面未回报');

  // ------------------------------------------------------------ K audio_reactive=0（软关）
  console.log('\n---- K) audio_reactive=0：时钟照发、帧帧 audioPending ----');
  writeIni({ lyrics: '0', audio_reactive: '0' });
  const kLog = await run('c2-off', PAGE.concat(MUSIC, ['--seconds', '22']), 22);
  check(/\d\d:\d\d:\d\d\.\d\d\d  audio: off \(audio_reactive=0\), beat layer only/.test(kLog),
    'K1 内核软关日志原文', line(kLog, /\d\d:\d\d:\d\d\.\d\d\d  audio: off[^\n]*/));
  kReport = pageReport(kLog);
  check(kReport !== null && kReport.sub === 1 && kReport.clocks >= 300
    && kReport.pend === kReport.clocks && kReport.aiSeen === 0,
    'K2 时钟照发但帧帧 audioPending:true（退 M21 词时间节拍层），一帧真频段都没有',
    kReport ? kReport.raw : '页面未回报');
  check(!/audio: request/.test(kLog) && /core: (err )?audio: off \(audio_reactive=0\), beat layer only/.test(kLog),
    'K3 不请求；边车读 ini 自己也软关', line(kLog, /core: (err )?audio: off[^\n]*/));
  check(jReport !== null && kReport !== null && jReport.clocks === 0 && kReport.clocks >= 300,
    'K4 两开关行为差异实证：--no-audio 连时钟门都关（0 帧），audio_reactive=0 保留时钟+节拍层（'
    + (kReport ? kReport.clocks : '?') + ' 帧 audioPending）');
  // K5/K6（C3 追加）：软关 + 内置渲染器——降级链档3（词时间节拍层）的真程序日志原文。
  // K 组上面那跑歌词关着（只有订阅页探针），这里歌词开着、内置渲染器真的在画词时间节拍，
  // ack 的可选 audioMode=words 进 drift 日志——「渲染器真的退档了」不只是内核侧推断。
  writeIni({ audio_reactive: '0' });
  const k5Log = await run('c3-kwords', PAGE.concat(MUSIC, ['--seconds', '22']), 22);
  check(/audio: off \(audio_reactive=0\), beat layer only/.test(k5Log)
    && /music: page drift=[^\n]*audio=words/.test(k5Log),
    'K5 软关+内置渲染器：降级档3 真程序日志（audio: off … beat layer only + drift audio=words）',
    line(k5Log, /music: page drift=[^\n]*audio=words[^\n]*/));
  check(!/music: failed|audio: failed|tick handler failed|lyric: post failed/.test(k5Log)
    && /lyric: page renderer penguin\.lyric\/1/.test(k5Log),
    'K6 软关档内置渲染器照常跑（词时间节拍层）无报错');

  // ------------------------------------------------------------ L 无 ffmpeg（降级不报错）
  console.log('\n---- L) 无 ffmpeg：只记日志，歌词/时钟照常 ----');
  writeIni({ ffmpeg_path: win(path.join(out, 'nope', 'ffmpeg.exe')) });
  const lLog = await run('c2-noff', PAGE.concat(['--lyric-layer', win(probeLayer)], MUSIC, ['--seconds', '25']), 25);
  check(/core: (err )?audio: no ffmpeg, beat layer only/.test(lLog),
    'L1 边车启动日志原文', line(lLog, /core: (err )?audio: no ffmpeg[^\n]*/));
  check(/^.*  audio: no ffmpeg, beat layer only/m.test(lLog),
    'L2 内核请求被拒后也记同一条（降级链每步留日志，不报错）', line(lLog, /\d  audio: no ffmpeg[^\n]*/));
  const lFirst = firstOf(driftLines(lLog).slice(-1)[0] || '');
  const lRate = clocksRate(lLog);
  check(lRate !== null && lRate.rate >= 27 && lRate.rate <= 33
    && kv(lFirst, 'ai') === null && kv(lFirst, 'pend') > 0 && kv(lFirst, 'bad') === 0,
    'L3 时钟照发、帧帧 audioPending（页面走节拍层），没有真频段',
    lFirst + ' rate=' + (lRate ? lRate.rate : '?'));
  const lCont = tickContinuity(lLog);
  check(!/audio: failed|music: failed|tick handler failed/.test(lLog)
    && lCont.n >= 8 && lCont.maxGap <= 3500 && /music: page drift=/.test(lLog),
    'L4 没有崩：歌词层照常 ack、tick 连续、无 failed', JSON.stringify(lCont));

  // ------------------------------------------------------------ P) 像素随能量变化（C3 判据，原 SKIP 转 PASS）
  console.log('\n---- P) 真程序④：像素随能量变化（同一音轨响段 vs 轻段，px.mjs 数像素） ----');
  const energyWav = makeEnergyTrack(path.join(out, 'media-energy'), 64);
  const darkSrc = path.join(root, 'm22-dark.html');
  const darkPage = path.join(wall, 'm22-dark.html');
  fs.copyFileSync(darkSrc, darkPage);
  const seekDrive = path.join(root, 'm22-seek.js');
  const loudPng = path.join(out, 'p-loud.png');
  const quietPng = path.join(out, 'p-quiet.png');
  const EMUSIC = ['--music', win(energyWav), '--music-volume', '0'];
  const DPAGE = ['--file', win(darkPage)];
  writeIni({});
  // 对照跑：8s 截图时自然播到响段（0–16s，pos≈6s）；内置渲染器（不钉 --lyric-layer）。
  const pLoudLog = await run('c3-ploud', DPAGE.concat(EMUSIC,
    ['--lyric-shot', win(loudPng), '--seconds', '14']), 14);
  // seek 跑：驱动把位置钉在轻段 20s（16–32s），同一 8s 截图时刻、同一份音轨。
  const pQuietLog = await run('c3-pquiet', DPAGE.concat(EMUSIC,
    ['--eval-file', seekDrive, '--lyric-shot', win(quietPng), '--seconds', '14']), 14);
  check(/audio: ready file:[^\n]*@30fps/.test(pLoudLog) && /audio: ready file:[^\n]*@30fps/.test(pQuietLog),
    'P1 两跑分析都就绪（像素对照的前提：真频段在场）',
    line(pLoudLog, /audio: ready[^\n]*/));
  check(/music: page drift=[^\n]*audio=bands/.test(pLoudLog) && /music: page drift=[^\n]*audio=bands/.test(pQuietLog),
    'P2 内置渲染器真在用音频：ack audioMode=bands 进 drift 日志（两跑都是）',
    line(pLoudLog, /music: page drift=[^\n]*audio=bands[^\n]*/));
  check(/m22 seek-quiet: positionMs=20000/.test(pQuietLog),
    'P3 seek 驱动到位：轻段截图时位置钉在 20s', line(pQuietLog, /ui: m22 seek-quiet[^\n]*/));
  check(fs.existsSync(loudPng) && fs.existsSync(quietPng),
    'P4 两张截图都出了（--lyric-shot，DevTools 协议截桌面页）',
    sizeOf(loudPng) + 'B / ' + sizeOf(quietPng) + 'B');
  // 粒子柱窄带：内置渲染器把 8 粒子柱画在底部居中（x≈0.278..0.722，y≈0.935..0.985）。
  // 歌词行在 0.80h、翻译约 0.85h，都不进这条带——带里只有 bands 驱动的画面，能量是唯一变量。
  const barBand = { x0: 0.25, y0: 0.93, x1: 0.75, y1: 0.995 };
  const loudImg = loadPng(loudPng), quietImg = loadPng(quietPng);
  const loudBars = regionStats(loudImg, barBand.x0, barBand.y0, barBand.x1, barBand.y1);
  const quietBars = regionStats(quietImg, barBand.x0, barBand.y0, barBand.x1, barBand.y1);
  check(loudBars.color >= quietBars.color * 1.8 && loudBars.color - quietBars.color >= 500,
    'P5 像素随能量变化：响段粒子柱彩色像素显著多于轻段（≥1.8 倍且差≥500）',
    'loud.color=' + loudBars.color + ' quiet.color=' + quietBars.color
    + ' ratio=' + (quietBars.color ? (loudBars.color / quietBars.color).toFixed(2) : 'inf'));
  // 整帧差异（含歌词行呼吸/光晕/粒子柱）：任何通道差 >24 的像素占比 ≥0.5%。
  let diffN = 0;
  const totalPx = loudImg.w * loudImg.h;
  if (loudImg.w === quietImg.w && loudImg.h === quietImg.h) {
    for (let i = 0; i < totalPx; i++) {
      const o = i * 4;
      if (Math.abs(loudImg.data[o] - quietImg.data[o]) > 24
        || Math.abs(loudImg.data[o + 1] - quietImg.data[o + 1]) > 24
        || Math.abs(loudImg.data[o + 2] - quietImg.data[o + 2]) > 24) diffN++;
    }
  }
  check(diffN / totalPx >= 0.005,
    'P6 两张截图整帧可测量地不同（通道差>24 的像素 ≥0.5%）',
    'diff=' + diffN + '/' + totalPx + ' = ' + (100 * diffN / totalPx).toFixed(2) + '%');
  const lyricBand = { x0: 0.10, y0: 0.70, x1: 0.90, y1: 0.90 };
  const loudLyric = regionStats(loudImg, lyricBand.x0, lyricBand.y0, lyricBand.x1, lyricBand.y1);
  const quietLyric = regionStats(quietImg, lyricBand.x0, lyricBand.y0, lyricBand.x1, lyricBand.y1);
  check(loudLyric.content > 0 && quietLyric.content > 0,
    'P7 两跑歌词带都有画面（不是黑屏/空层对照）',
    'loud.content=' + loudLyric.content + ' quiet.content=' + quietLyric.content);
  check(!/music: failed|audio: failed|tick handler failed|lyric: post failed/.test(pLoudLog)
    && !/music: failed|audio: failed|tick handler failed|lyric: post failed/.test(pQuietLog),
    'P8 像素两跑全程无报错');
}

// ---------------------------------------------------------------- 执行 + 收尾
try {
  await main();
} catch (error) {
  if (error instanceof Fatal) { fatalError = error.message; console.log('\nFATAL ' + error.message); }
  else { fatalError = String(error && error.stack || error); console.log('\nERROR ' + fatalError); }
} finally {
  for (const child of activeRuns) {
    try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { }
  }
  await wait(1500);   // 等程序把 ini 写完再还原

  if (lx) lx.restore();
  if (lyric) lyric.restore();
  if (cacheShield) cacheShield.restore();
  if (dbShield) dbShield.restore();
  if (llmShield) {
    for (let attempt = 0; attempt < 5; attempt++) {
      llmShield.restore();
      await wait(400);
      if (sha(jsonPath) === jsonHashBefore && sizeOf(llmKeys) === keysBefore) break;
    }
  }
  ini.restore();
  const restored = read(iniPath);
  if (/^(audio_reactive|clock_hz|music_tick_ms|lyric_topmost)=/m.test(restored)) {
    fs.writeFileSync(iniPath, restored.split(/\r?\n/)
      .filter((t) => !/^(audio_reactive|clock_hz|music_tick_ms|lyric_topmost)=/.test(t)).join('\r\n'), 'utf8');
    console.log('note: 用户 ini 里的测试键已摘除');
  }
  if (userBaks) userBaks.restore();
}

// ---------------------------------------------------------------- 现场完整性
console.log('\n---- Z) 现场完整性（用户数据零触碰） ----');
const keysAfter = sizeOf(llmKeys);
check(keysBefore === 284 && keysAfter === 284, 'Z1 llm-keys.dat 未碰：284 → 284 字节（只 stat）', keysBefore + ' -> ' + keysAfter);
check(sha(jsonPath) === jsonHashBefore, 'Z2 用户 data\\llm.json 逐字节原样（active=magpie 双档案，H22）');
const iniNow = read(iniPath);
check(sha(iniPath) === iniHashBefore && !/^(audio_reactive|clock_hz|music_tick_ms|lyric_topmost)=/m.test(iniNow),
  'Z3 ini 逐字节还原，无 audio_reactive/clock_hz/music_tick_ms/lyric_topmost 测试值');
const sameInventory = (a, b) => JSON.stringify(Object.keys(a).sort().map((k) => [k, a[k]]))
  === JSON.stringify(Object.keys(b).sort().map((k) => [k, b[k]]));
check(sameInventory(lyricBefore, inventory(lyricRoot)) && sameInventory(lxBefore, inventory(lxRoot)),
  'Z4 用户 lyric\\ 与 lx\\ 原样');
check(DB_FILES.every((f, i) => sha(f) === dbHashBefore[i]),
  'Z5 用户 core.db/-shm/-wal 逐字节还原（测试写的是沙箱新库）',
  DB_FILES.map((f, i) => (sha(f) === dbHashBefore[i] ? 'ok' : 'MISMATCH ' + f)).join(', '));
const userSchemaAfter = userDbSchema();
check(userSchemaBefore === userSchemaAfter, 'Z6 用户库 schema 逐条不变（既有 8 张表完好）');
// audio_analysis 由程序自己写（真放歌的合法缓存行可以在）；测试数据绝不入库：核前后行数不变。
const userAudioRows = userAudioRowCount();
check(userAudioRows === userAudioRowsBefore,
  'Z7 用户库 audio_analysis 行数前后不变（测试写的是沙箱新库，一行都不进用户库）',
  userAudioRowsBefore + '→' + userAudioRows);
check(!userInstanceRunning(), 'Z8 无残留 penguin-wall.exe（自起进程自己关，--seconds 自退）');

console.log('\n' + (fatalError ? 'ABORTED: ' + fatalError : (failures === 0 ? 'ALL PASS' : failures + ' FAILURE(S)'))
  + ' (' + (checks - failures) + '/' + checks + ')' + (skips ? ', ' + skips + ' SKIP' : ''));
if (failed.length) { console.log('失败清单:'); for (const f of failed) console.log('  - ' + f); }
if (skipped.length) { console.log('未验证清单（如实标注，不造假）:'); for (const s of skipped) console.log('  - ' + s); }
console.log('logs: ' + out);
process.exit(fatalError || failures > 0 ? 1 : 0);