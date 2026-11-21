// M23 · 分析驱动自动风格真程序验收（纯函数单测在 core/test/autostyle.test.mjs，21 条）。
//
// 手法：真 exe（部署副本）+ 真边车 + 本地合成音轨（makeStyleTrack 现造三条不同 BPM/能量/亮度，
// 绝不走网络音源——避开 HANDOFF §4.5 第 8 条的流媒体 5XX 崩溃路径）。动画库隔离：用户 lyric\
// 整体挪 out/backup/ 跑完原样放回，测试用的 tier 候选/绑定/歌名条目都是现造 fixture。
// 桌面层用探针渲染器（m23-probe.js，作为 tier=lively 的库条目被自动挑中——不是 --lyric-layer
// 注入，注入会 pin 住渲染器）经 penguin-ack.first 把 styleIntensity 回报进 drift 日志；
// 面板用 m23-drive.js（--eval-file）读 state.lyric.autoStyle / library 条目 audioReactive，
// 数 musicTick 的 styleIntensity，并切页做 DOM 采证（详情「音频强度」「风格档」、own bar「自动风格」）。
// R1–R5 的歌由驱动注入后自己放（panel play file）：--eval-file 固定 4s 才注入，--music 抢先放歌
// 会让分析就绪落在注入之前，pending 窗口与 R3 的绑定索引就都赶不上了（详见 fixture 段注释）。
//
// 判据（docs/upgrade-plan.md §2.5 + v1 §5.10）：
//   S 静态定档：Resolve 优先级链不动、TryAutoStyle 只在默认/内置档生效（bound/title 先返回）、
//     AddFields 的 styleIntensity 只在有决定时发、ini auto_style 默认开、门限/字段/渲染器映射、
//     部署副本与仓库一致、core/llm.mjs 一个字节没碰（M24 边界）。
//   B 真边车：GET /v1/audio/analysis 就绪时带 autoStyle（BPM/能量/亮度/tier/强度/reason），
//     三条合成轨落 lively/calm/steady 三档；auto_style=0 时整个字段消失；没就绪不带。
//   R1 lively：挑中 tier=lively 候选、强度 1.4（亮度 +0.1）、日志写清判断依据、条目 audioReactive
//     落盘、面板/详情/own bar 可见、桌面探针真收到 styleIntensity、分析就绪前不乱挑（pendPre>0）。
//   R2 calm：不同特征挑到不同默认（calm 候选、强度 0.5），与 R1 不是同一份。
//   R4 steady：没有 tier 候选 → 保留用户设的默认（plain.js），只把强度 1.0 写进 audioReactive。
//   R3 bound/title：绑定的、按歌名匹配的，自动风格绝不抢（专门断言 + 日志 skipped）。
//   R5 auto_style=0：回旧行为（不挑、不发强度字段、条目 audioReactive 不变）。
//   R6 老渲染器：--lyric-layer pin 住 minimal 样本，吃 styleIntensity 新字段零报错、ack 照旧。
//   R7 --no-audio：硬关连分析都没有，自动风格无从挑起，回 M22 之前行为。
//   Z 现场完整性：llm-keys.dat=284、llm.json/ini/core.db* 逐字节、用户库既有表 schema 不变、
//     audio_analysis 行数前后不变、lyric/lx/ini.bak 原位、无残留进程。
//
// 前置：先 build.cmd（BUILD OK + DEPLOYED）；ffmpeg（PENGUIN_FFMPEG）；不需要网络/音源脚本。
// 跑法：node tests/m23/run.mjs   （约 5 分钟；产物在 tests/m23/out/，gitignored）
//       node tests/m23/run.mjs --dry   （只静态检查，不动用户目录、不起程序）
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync, execSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { shieldIni, shieldLlm, shieldDataBaks } from '../lib/ini.mjs';
import {
  exe, deploy, iniPath, dataDir, lxRoot, lyricRoot, ffmpeg,
  llmKeysPath as llmKeys, llmJsonPath as jsonPath, sampleLayer,
  suiteDir, outDir, sizeOf, nodeExe,
} from '../lib/env.mjs';
import { makeStyleTrack } from '../lib/make-media.mjs';

const root = suiteDir(import.meta.url);
const repoRoot = path.resolve(root, '..', '..');
const out = outDir(import.meta.url);
const backup = path.join(out, 'backup');
const drive = path.join(root, 'm23-drive.js');
const probeLayer = path.join(root, 'm23-probe.js');
const wallSrc = path.join(root, 'm23-wall.html');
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
  if (!fs.existsSync(exe)) throw new Fatal('找不到 ' + exe + '（先 build.cmd 部署 M23）');
  if (!fs.existsSync(deploy + '/core/autostyle.mjs')) throw new Fatal('部署副本没有 core/autostyle.mjs——先 build.cmd');
  if (!fs.existsSync(ffmpeg)) throw new Fatal('缺 ffmpeg（' + ffmpeg + '）——设 PENGUIN_FFMPEG');
  for (const f of [drive, probeLayer, wallSrc, sampleLayer])
    if (!fs.existsSync(f)) throw new Fatal('找不到 ' + f);
  if (userInstanceRunning())
    throw new Fatal('penguin-wall.exe 已在运行（单实例互斥）。不杀用户进程：请用户托盘退出后再跑。');
}

const dry = process.argv.includes('--dry');
if (dry) {
  console.log('DRY：只做静态检查，不动用户目录、不起程序。');
  try { preflight(); } catch (e) { console.log('note: ' + e.message); }
  for (const f of ['run.mjs', 'm23-drive.js', 'm23-probe.js'])
    execFileSync(process.execPath, ['--check', path.join(root, f)], { stdio: 'inherit' });
  console.log('计划：S 静态 → B 真边车 autoStyle → R1 lively → R2 calm → R4 steady 保留默认'
    + ' → R3 bound/title 优先级保护 → R5 auto_style=0 → R6 老渲染器 → R7 --no-audio → Z 现场完整性');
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

// ---------------------------------------------------------------- fixture：三条不同特征的合成轨 + 壁纸
const mediaDir = path.join(out, 'media');
// 三条 360s/30s 合成轨。时序不靠轨道长度去赌：--eval-file 固定启动后 4s 才注入，
// 所以 R1–R5 的歌由驱动注入后自己放（panel play file，与 --music 同一条 PlayTrack 路径），
// 分析就绪必然落在注入之后——R1 的「就绪前 pending 无强度」（pendPre>0）看得到，
// R3 先整理索引再放歌、绑定赶得上就绪事件。轨道也不能贪长：实测 2400s（703KB 帧数据）
// 内核还吃得下，5400s（1.58MB）会把边车健康检查（900ms 超时）拖超时、内核解析也超时，
// 分析就绪反而拿不到——360s（106KB）离这些限制远得很。R3 另用 calm 的副本（不同 trackKey）：
// 内核库整场共用，直接放 calmWav 会命中 R2 的分析缓存，走不到「就绪事件触发挑选」那条路。
const livelyWav = makeStyleTrack(mediaDir, 'm23-lively', { bpm: 140, profile: 'lively', seconds: 360 });
const calmWav = makeStyleTrack(mediaDir, 'm23-calm', { bpm: 70, profile: 'calm', seconds: 360 });
const midWav = makeStyleTrack(mediaDir, 'm23-mid', { bpm: 110, profile: 'mid', seconds: 30 });
const calmR3Wav = path.join(mediaDir, 'm23-calm-r3.wav');
fs.copyFileSync(calmWav, calmR3Wav);
fs.mkdirSync(wall, { recursive: true });
fs.copyFileSync(wallSrc, path.join(wall, 'm23-wall.html'));
const wallWin = win(path.join(wall, 'm23-wall.html'));
console.log('fixture: lively=' + sizeOf(livelyWav) + 'B calm=' + sizeOf(calmWav) + 'B mid=' + sizeOf(midWav)
  + 'B (ffmpeg 现造不入库); 壁纸 ' + wallWin);

// ---------------------------------------------------------------- 隔离
const ini = shieldIni();
function shieldDir(live, name) {
  const parked = path.join(backup, name);
  if (fs.existsSync(parked)) {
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

// ---------------------------------------------------------------- 动画库 fixture（写进隔离后的 lyric\）
// tier 候选：文件头 tier=calm/steady/lively 是 M23 的候选标记；name 用中文避免与音轨歌名
// （m23-lively/calm/mid）的 TitleKey 撞车。bound.js/title.js 在 R3 前才放（见 main）。
const builtinBody = read(path.join(deploy, 'assets/lyric/lyric-layer.js'));
const probeBody = read(probeLayer);
function header(fields) {
  return Object.keys(fields).map((k) => '// @penguin-layer ' + k + '=' + fields[k]).join('\n') + '\n';
}
function writeEntry(file, fields, body) {
  fs.writeFileSync(path.join(lyricRoot, file), header(fields) + body, 'utf8');
}
// R2.4 采证观察器（只追加在 calm.js fixture 尾部，测试侧代码，不进部署 assets）：
// 内置渲染器自己的 ack 不带强度（first=歌词索引、audioMode=bands），这里只读调它公开的
// window.penguinLyric.audio() 快照（M22 附加 API，含 M23 intensity），另发一条
// first=ai=..si=.. 的 penguin-ack——两种 drift 线并存：audio=bands 证内置真在用音频，
// si=0.5 证桌面层真收到了 M23 强度。不改内置渲染器一个字节。
const calmObserver = `
(function () {
  setInterval(function () {
    try {
      var L = window.penguinLyric;
      if (!L || !L.audio) return;
      var a = L.audio();
      window.chrome.webview.postMessage(JSON.stringify({
        type: 'penguin-ack', version: 'penguin.lyric/1',
        positionMs: L.position(), seen: true,
        first: 'ai=' + a.audioIndex + ' si=' + a.intensity + ' e=' + a.energy + ' mode=' + a.mode
      }));
    } catch (e) { }
  }, 400);
})();
`;
function seedLibraryPhase1() {
  writeEntry('lively.js', { name: '风格候选-燃', tier: 'lively', contract: 'penguin.lyric/1' }, probeBody);
  writeEntry('calm.js', { name: '风格候选-静', tier: 'calm', contract: 'penguin.lyric/1' }, builtinBody + calmObserver);
  writeEntry('plain.js', { name: '通用默认', contract: 'penguin.lyric/1' }, builtinBody);
}
function seedLibraryPhase2() {
  // bound.js 打了 tier=lively 标记但绑了 calm-r3 轨——既是「有绑定不抢」又是「候选排除有绑定条目」的双证。
  writeEntry('bound.js', { name: '绑定专用', tier: 'lively', contract: 'penguin.lyric/1',
    track: 'file:' + win(calmR3Wav) }, builtinBody);
  // title.js 歌名 = calm-r3 轨的歌名（--music 取文件名去扩展名 = m23-calm-r3）→ 歌名档命中。
  writeEntry('title.js', { name: 'm23-calm-r3', contract: 'penguin.lyric/1' }, builtinBody);
}
function libEntry(file) {
  const idx = path.join(lyricRoot, 'library.json');
  if (!fs.existsSync(idx)) return null;
  try {
    const root = JSON.parse(fs.readFileSync(idx, 'utf8'));
    return (root.entries || []).find((e) => e.file === file) || null;
  } catch (e) { return null; }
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
  await wait(1200);
  const log = read(logFile);
  if (/another instance is already running/.test(log))
    throw new Fatal('别的 penguin-wall 实例抢了互斥（用户开了程序？）——停止测试，请他托盘退出');
  return log;
}
function writeIni(overrides) {
  const base = {
    lyrics: '1', lyric_layer: '', lyric_topmost: '0', media_keys: '0',
    pause_maximized: '0', pause_fullscreen: '0',
    clock_hz: '30', music_tick_ms: '250', music_volume: '0',
    folders: win(wall), ffmpeg_path: win(ffmpeg), audio_reactive: '1',
  };
  const map = Object.assign(base, overrides);
  fs.writeFileSync(iniPath, Object.keys(map).map((k) => k + '=' + map[k]).join('\r\n') + '\r\n', 'utf8');
}
const PAGE = ['--file', wallWin];
const music = (wav) => ['--music', win(wav), '--music-volume', '0'];
function driveFor(mode, track) {
  const f = path.join(out, 'm23-drive-' + mode + '.js');
  // 带 track 的模式由驱动在注入后自己放歌（panel play file，与 --music 同一条 PlayTrack 路径），
  // 保证分析就绪落在驱动注入之后；不带 track 的（hardoff）仍走 --music CLI。
  const prefix = 'window.__M23_MODE = ' + JSON.stringify(mode) + ';\n'
    + (track ? 'window.__M23_TRACK = ' + JSON.stringify(win(track)) + ';\n' : '');
  fs.writeFileSync(f, prefix + read(drive), 'utf8');
  return f;
}

// ---------------------------------------------------------------- 日志解析
const tsOf = (l) => {
  const m = l.match(/^(\d\d):(\d\d):(\d\d)\.(\d\d\d)/);
  return m ? ((+m[1]) * 3600 + (+m[2]) * 60 + (+m[3])) * 1000 + (+m[4]) : null;
};
const driftLines = (text) => text.match(/\d\d:\d\d:\d\d\.\d\d\d  music: page drift=[^\n]*/g) || [];
const firstOf = (l) => (l.match(/first=(.*?) last=/) || ['', ''])[1];
const kv = (s, k) => { const m = s.match(new RegExp(k + '=(-?[\\d.]+|null)')); return m ? (m[1] === 'null' ? null : +m[1]) : NaN; };
const autoLines = (text) => text.match(/autostyle: [^\n]*/g) || [];
function panelReport(text, tag) {
  const l = line(text, new RegExp('ui: m23 report ' + tag + ' (\\{[^\\n]*\\})'));
  if (!l) return null;
  try { return JSON.parse(l.match(/(\{[^\n]*\})/)[1]); } catch (e) { return null; }
}
function domReport(text) {
  const l = line(text, /ui: m23 dom (\{[^\n]*\})/);
  if (!l) return null;
  try { return JSON.parse(l.match(/(\{[^\n]*\})/)[1]); } catch (e) { return null; }
}
const noErrors = (text) => !/music: failed|tick handler failed|audio: failed|lyric: post failed/.test(text);

// ---------------------------------------------------------------- B 真边车（沙箱，不起 GUI）
const TOKEN = 'm23suite';
const sidecarScript = deploy + '/core/index.mjs';
const sidecars = [];
async function startSidecar(name, iniText) {
  const dir = path.join(out, 'sidecar', name);
  // 沙箱每次全新：上一轮被强杀（TerminateProcess）的边车来不及跑 exit 钩子，会留下陈旧
  // core-connection.json——轮询第一拍就读到死端口，POST 直接 fetch failed、新边车日志还空着。
  // m22 套件开头整体 rmSync(sandboxRoot) 所以没踩到；这里按目录清，conn/db/log一样不留。
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'lx'), { recursive: true });
  if (iniText !== undefined) fs.writeFileSync(path.join(dir, 'penguin-wall.ini'), iniText);
  const conn = path.join(dir, 'core-connection.json');
  const args = [sidecarScript, '--token', TOKEN, '--file', conn,
    '--db', path.join(dir, 'core.db'), '--cache', path.join(dir, 'cache'),
    '--lx-folder', path.join(dir, 'lx'), '--ini', path.join(dir, 'penguin-wall.ini'),
    '--ffmpeg', ffmpeg];
  // stdin 必须是 'pipe' 且全程保持打开（照 src/Core.cs 内核的持法）：core/index.mjs 靠
  // stdin EOF 判断父进程死没死（'ignore' 或中途 end() 都会让边车读完 conn 就自退）。
  // 这里从不写也从不 end，收尾时才主动关管道让它走 'parent gone' 正常退出。
  const child = spawn(nodeExe, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  child.stdin.on('error', () => { /* 收尾强杀时 EPIPE 不炸父进程 */ });
  sidecars.push(child);
  const logs = [];
  const sink = fs.createWriteStream(path.join(dir, 'sidecar.log'));
  const collect = (chunk) => { sink.write(chunk); for (const l of chunk.toString('utf8').split(/\r?\n/)) if (l) logs.push(l); };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  child.on('exit', () => sink.end());
  let port = 0;
  for (let i = 0; i < 150 && !port; i++) {
    await wait(100);
    if (child.exitCode !== null) break;
    try {
      const c = JSON.parse(fs.readFileSync(conn, 'utf8'));
      if (c.pid === child.pid) port = c.port;   // 只认自己这次 spawn 的 conn，陈旧文件不算数
    } catch { /* not yet */ }
  }
  if (!port) throw new Fatal(name + ': 边车没起来\n' + logs.join('\n'));
  const base = 'http://127.0.0.1:' + port;
  const call = async (method, route, body) => {
    let res;
    try {
      res = await fetch(base + route, {
        method, headers: { 'x-penguin-token': TOKEN, 'content-type': 'application/json' },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (error) {
      // fetch failed 不带原因没法查：把 cause（ECONNREFUSED 等）与路由一起抛出去。
      throw new Error(name + ': ' + method + ' ' + route + ' -> ' + error.message
        + ' (cause=' + ((error.cause && (error.cause.code || error.cause.message)) || '?')
        + ', pid=' + child.pid + ' alive=' + (child.exitCode === null) + ')\n' + logs.join('\n'));
    }
    return { status: res.status, json: await res.json() };
  };
  return { name, dir, logs, call };
}
async function pollReady(car, track, timeoutMs = 60000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const { json } = await car.call('GET', '/v1/audio/analysis?track=' + encodeURIComponent(track));
    if (json.status !== 'analyzing') return json;
    if (Date.now() > deadline) return json;
    await wait(100);
  }
}
async function sidecarChecks() {
  console.log('\n---- B) 真边车：autoStyle 字段形状 + 三档 + 开关 ----');
  const car = await startSidecar('on');   // 无 ini：auto_style 默认开
  const key = 'file:' + livelyWav;
  const first = await car.call('POST', '/v1/audio/analyse',
    { trackKey: key, url: livelyWav, durationMs: 360000, fps: 30 });
  check(first.json.ok === true && ['analyzing', 'ready'].includes(first.json.status),
    'B0 POST analyse lively 轨受理', JSON.stringify(first.json));
  const during = await car.call('GET', '/v1/audio/analysis?track=' + encodeURIComponent(key));
  check(during.json.status === 'analyzing' ? during.json.autoStyle === undefined
    : during.json.status === 'ready' && !!during.json.autoStyle,
    'B1 分析未就绪不带 autoStyle（就绪才带，不乱挑）', 'status=' + during.json.status);
  const lively = await pollReady(car, key);
  const ls = lively.autoStyle;
  check(lively.ready === true && ls && ls.tier === 'lively' && ls.intensity === 1.4
    && ls.bpm >= 128 && ls.energy >= 110 && ls.brightness >= 0.4 && /lively/.test(ls.reason || ''),
    'B2 lively 轨 autoStyle：tier=lively 强度 1.4（亮度+0.1），BPM/能量/亮度/reason 齐全',
    JSON.stringify(ls));
  const calmKey = 'file:' + calmWav;
  await car.call('POST', '/v1/audio/analyse', { trackKey: calmKey, url: calmWav, durationMs: 360000, fps: 30 });
  const calm = await pollReady(car, calmKey);
  check(calm.ready === true && calm.autoStyle && calm.autoStyle.tier === 'calm'
    && calm.autoStyle.intensity === 0.5 && calm.autoStyle.energy < 55,
    'B3 calm 轨 autoStyle：tier=calm 强度 0.5（能量<55、亮度-0.1）', JSON.stringify(calm.autoStyle));
  const midKey = 'file:' + midWav;
  await car.call('POST', '/v1/audio/analyse', { trackKey: midKey, url: midWav, durationMs: 30000, fps: 30 });
  const mid = await pollReady(car, midKey);
  check(mid.ready === true && mid.autoStyle && mid.autoStyle.tier === 'steady' && mid.autoStyle.intensity === 1,
    'B4 mid 轨 autoStyle：tier=steady 强度 1.0（门限之间）', JSON.stringify(mid.autoStyle));
  const idle = await car.call('GET', '/v1/audio/analysis?track=' + encodeURIComponent('file:never-analysed'));
  check(idle.json.autoStyle === undefined, 'B5 没分析过的 track 不带 autoStyle', 'status=' + idle.json.status);

  const off = await startSidecar('off', 'auto_style=0\r\n');
  const offKey = 'file:' + livelyWav;
  await off.call('POST', '/v1/audio/analyse', { trackKey: offKey, url: livelyWav, durationMs: 360000, fps: 30 });
  const offReady = await pollReady(off, offKey);
  check(offReady.ready === true && offReady.autoStyle === undefined,
    'B6 auto_style=0：分析照常就绪但整个 autoStyle 字段消失（回 M23 之前的响应形状）',
    'ready=' + offReady.ready + ' autoStyle=' + JSON.stringify(offReady.autoStyle));
}

// ---------------------------------------------------------------- 主流程
let lx = null, lyric = null, cacheShield = null, dbShield = null, userBaks = null, llmShield = null;
let fatalError = null;

async function main() {
  preflight();

  // ------------------------------------------------------------ S 静态定档
  console.log('\n---- S) 静态定档：优先级 / 开关 / 门限 / 契约 ----');
  const libSrc = read(path.join(repoRoot, 'src/LyricLibrary.cs'));
  const mainSrc = read(path.join(repoRoot, 'src/MainWindow.cs'));
  const audioSrc = read(path.join(repoRoot, 'src/Audio.cs'));
  const autoSrc = read(path.join(repoRoot, 'core/autostyle.mjs'));
  const audioMjs = read(path.join(repoRoot, 'core/audio.mjs'));
  const indexMjs = read(path.join(repoRoot, 'core/index.mjs'));
  const builtin = read(path.join(repoRoot, 'assets/lyric/lyric-layer.js'));
  const template = read(path.join(repoRoot, 'assets/lyric/layer-template.js'));

  const resolveBody = libSrc.slice(libSrc.indexOf('public string Resolve('), libSrc.indexOf('public string Describe('));
  const iBound = resolveBody.indexOf('matchedBy = "bound"');
  const iTitle = resolveBody.indexOf('matchedBy = "title"');
  const iDefault = resolveBody.indexOf('matchedBy = "default"');
  check(iBound >= 0 && iBound < iTitle && iTitle < iDefault,
    'S1 Resolve 优先级链「绑定 > 歌名 > 默认 > 内置」原样（D11，M23 没动它）',
    'bound@' + iBound + ' title@' + iTitle + ' default@' + iDefault);
  const tryBody = mainSrc.slice(mainSrc.indexOf('private bool TryAutoStyle('), mainSrc.indexOf('private void OnAudioReadyForAutoStyle('));
  const iGuard = tryBody.indexOf('matchedBy == "bound" || matchedBy == "title"');
  const iPick = tryBody.indexOf('FindAutoStyleCandidate');
  check(iGuard >= 0 && iPick > iGuard && /return false;/.test(tryBody.slice(iGuard, iPick)),
    'S2 TryAutoStyle 先挡 bound/title（返回 false）才挑候选——自动风格只影响默认/内置档',
    'guard@' + iGuard + ' pick@' + iPick);
  check(/if \(_style != null && _styleApplied\) message\["styleIntensity"\]/.test(audioSrc)
    && /_style = null;/.test(audioSrc) && /public event Action AnalysisReady/.test(audioSrc),
    'S3 AddFields 只在有决定时发 styleIntensity；换歌清空 _style；就绪事件 AnalysisReady 在');
  check(/GetBool\("auto_style", true\)/.test(mainSrc) && /values\.auto_style !== '0'/.test(audioMjs)
    && /autoStyle: audioPrefs\.autoStyle/.test(indexMjs),
    'S4 ini auto_style 默认开（内核 GetBool true / 边车 !==0），关掉即回旧行为');
  check(/BPM_LIVELY = 128/.test(autoSrc) && /BPM_CALM = 90/.test(autoSrc)
    && /ENERGY_LOUD = 110/.test(autoSrc) && /ENERGY_QUIET = 55/.test(autoSrc)
    && /BRIGHT_HI = 0\.40/.test(autoSrc) && /BRIGHT_LO = 0\.20/.test(autoSrc)
    && /calm: 0\.6, steady: 1\.0, lively: 1\.3/.test(autoSrc)
    && /INTENSITY_MIN = 0\.5/.test(autoSrc) && /INTENSITY_MAX = 1\.4/.test(autoSrc),
    'S5 门限/基础强度/钳制与文档一致（128/90、110/55、0.40/0.20、0.6/1.0/1.3、0.5..1.4）');
  const rendererOk = (src) => /typeof message\.styleIntensity === 'number'/.test(src)
    && /Math\.min\(1\.4, Math\.max\(0\.5, message\.styleIntensity\)\)/.test(src)
    && /audio\.intensity = 1;/.test(src) && /\* audio\.intensity/.test(src)
    && /intensity: audio\.intensity/.test(src);
  check(rendererOk(builtin) && rendererOk(template),
    'S6 内置/模板都读 styleIntensity（钳 0.5..1.4）、pending 重置 1、乘在脉冲/粒子柱、audio() 快照带 intensity');
  let deployOk = true;
  for (const f of ['assets/lyric/lyric-layer.js', 'assets/lyric/layer-template.js',
    'core/autostyle.mjs', 'core/audio.mjs', 'core/index.mjs', 'ui/app.js'])
    if (sha(path.join(repoRoot, f)) !== sha(path.join(deploy, f))) { deployOk = false; console.log('  部署不一致: ' + f); }
  check(deployOk, 'S7 部署副本与仓库一致（assets/core/ui 靠 build 拷贝，不一致先 build.cmd）');
  const llmHead = execFileSync('git', ['show', 'HEAD:core/llm.mjs'], { cwd: repoRoot, encoding: 'utf8' });
  check(read(path.join(repoRoot, 'core/llm.mjs')) === llmHead,
    'S8 core/llm.mjs 与 HEAD 逐字节一致（{{clockHz}} 注入仍归 M24，本轮不碰）');

  // ------------------------------------------------------------ B 真边车
  await sidecarChecks();

  // ------------------------------------------------------------ 隔离与临时 ini
  lx = shieldDir(lxRoot, 'lx');
  lyric = shieldDir(lyricRoot, 'lyric');
  cacheShield = shieldDir(dataDir + '/cache', 'cache');
  dbShield = shieldDb();
  userBaks = shieldDataBaks(path.join(out, 'user-baks'));
  llmShield = shieldLlm();
  seedLibraryPhase1();

  // ------------------------------------------------------------ R1 lively
  console.log('\n---- R1) lively 轨：挑中 tier=lively 候选，强度 1.4 ----');
  writeIni({});
  const r1 = await run('m23-lively', PAGE.concat(
    ['--eval-file', driveFor('pick', livelyWav), '--seconds', '40']), 40);
  const a1 = autoLines(r1).find((l) => /-> lively/.test(l)) || '';
  const r1bpm = +(a1.match(/bpm=(\d+)/) || [0, 0])[1];
  const r1energy = +(a1.match(/energy=([\d.]+)/) || [0, 0])[1];
  const r1bright = +(a1.match(/brightness=([\d.]+)/) || [0, 0])[1];
  check(/autostyle: file:[^\n]*-> lively intensity=1\.40 \(picked lively\.js/.test(a1)
    && r1bpm >= 128 && r1energy >= 110 && r1bright >= 0.4,
    'R1.1 日志写清判断依据：BPM/能量/亮度实际值 + 挑中 lively.js + 为什么', a1);
  const readyTs = tsOf(line(r1, /\d\d:\d\d:\d\d\.\d\d\d  audio: ready file:[^\n]*/));
  const autoTs = tsOf(line(r1, /\d\d:\d\d:\d\d\.\d\d\d  autostyle: [^\n]*-> lively[^\n]*/));
  check(readyTs !== null && autoTs !== null && autoTs >= readyTs,
    'R1.2 分析就绪前不乱挑：autostyle 决定发生在 audio: ready 之后', 'ready@' + readyTs + ' auto@' + autoTs);
  check(/lyric: renderer -> [^\n]*lively\.js \(auto-style lively\)/.test(r1),
    'R1.3 桌面渲染器真的换上了 lively.js（auto-style lively）', line(r1, /lyric: renderer -> [^\n]*lively\.js[^\n]*/));
  const le = libEntry('lively.js');
  check(le && le.audioReactive === 1.4 && le.styleTier === 'lively'
    && (libEntry('calm.js') || {}).audioReactive === 0 && (libEntry('plain.js') || {}).audioReactive === 0,
    'R1.4 条目 audioReactive 落盘：lively.js=1.4，其它候选不被乱写', JSON.stringify(le && { ar: le.audioReactive, tier: le.styleTier }));
  const p1 = panelReport(r1, 'pick');
  check(p1 && p1.auto && p1.auto.tier === 'lively' && p1.auto.intensity === 1.4
    && p1.auto.file === 'lively.js' && p1.currentFile === 'lively.js' && p1.curReactive === 1.4
    && p1.siSeen > 0 && p1.si === 1.4 && p1.earlyStyle === 0 && p1.pendPre > 0,
    'R1.5 面板接口可见 autoStyle + 条目 audioReactive；musicTick 带 styleIntensity=1.4；就绪前 pending 无强度',
    p1 ? JSON.stringify(p1) : '驱动未回报');
  const d1 = driftLines(r1).map(firstOf).filter((s) => /^ai=\d/.test(s));
  const siVals = d1.map((s) => kv(s, 'si')).filter((v) => v !== null && !Number.isNaN(v));
  check(siVals.length > 0 && siVals.every((v) => v === 1.4) && d1.every((s) => kv(s, 'bad') === 0),
    'R1.6 桌面探针真收到 styleIntensity=1.4（drift first si），逐帧对表 bad=0',
    'siSamples=' + siVals.length + ' first=' + (d1[d1.length - 1] || ''));
  const dom1 = domReport(r1);
  check(dom1 && dom1.detail === 1 && dom1.own === 1,
    'R1.7 面板 DOM 可见：详情「音频强度」「风格档」+ own bar「自动风格」',
    dom1 ? JSON.stringify(dom1) : '驱动未回报 dom');
  check(noErrors(r1), 'R1.8 lively 跑全程无报错');
  check(p1 && p1.allReactive === 'lively.js=1.4',
    'R1.9 只有被挑中的 lively.js 写了 audioReactive（绑定/歌名/其它候选不沾）', p1 ? p1.allReactive : 'n/a');

  // ------------------------------------------------------------ R2 calm
  console.log('\n---- R2) calm 轨：不同特征挑到不同默认 ----');
  writeIni({});
  const r2 = await run('m23-calm', PAGE.concat(
    ['--eval-file', driveFor('pick', calmWav), '--seconds', '35']), 35);
  const a2 = autoLines(r2).find((l) => /-> calm/.test(l)) || '';
  check(/autostyle: file:[^\n]*-> calm intensity=0\.50 \(picked calm\.js/.test(a2)
    && +(a2.match(/energy=([\d.]+)/) || [0, 999])[1] < 55,
    'R2.1 calm 轨挑中 calm.js 强度 0.5（能量<55、亮度-0.1）', a2);
  const p2 = panelReport(r2, 'pick');
  check(p2 && p2.currentFile === 'calm.js' && p2.auto && p2.auto.file === 'calm.js'
    && p2.currentFile !== (p1 && p1.currentFile),
    'R2.2 不同特征挑到不同默认：calm.js ≠ R1 的 lively.js',
    p2 ? 'current=' + p2.currentFile + ' vs R1=' + (p1 && p1.currentFile) : '驱动未回报');
  const ce = libEntry('calm.js');
  check(ce && ce.audioReactive === 0.5 && (libEntry('lively.js') || {}).audioReactive === 1.4,
    'R2.3 calm.js audioReactive=0.5 落盘，lively.js 的 1.4 不被覆盖', JSON.stringify(ce && ce.audioReactive));
  const si2 = siValsOf(r2);
  check(/music: page drift=[^\n]*audio=bands/.test(r2) && si2.length > 0 && si2.every((v) => v === 0.5),
    'R2.4 内置渲染器真在用音频（drift audio=bands）且收到 styleIntensity=0.5',
    line(r2, /music: page drift=[^\n]*audio=bands[^\n]*/));
  check(noErrors(r2), 'R2.5 calm 跑全程无报错');

  // ------------------------------------------------------------ R4 steady（保留默认）
  console.log('\n---- R4) steady 轨：没有 tier 候选 → 保留用户默认，只调强度 ----');
  writeIni({});
  const r4 = await run('m23-mid', PAGE.concat(
    ['--eval-file', driveFor('default', midWav), '--seconds', '40']), 40);
  const a4 = autoLines(r4).find((l) => /kept default plain\.js/.test(l)) || '';
  check(/m23 default-set plain\.js/.test(r4)
    && /autostyle: file:[^\n]*-> steady intensity=1\.00 \(kept default plain\.js \(no tier candidate\)\)/.test(a4),
    'R4.1 设了默认 plain.js，steady 无候选 → 保留默认、强度 1.0', a4);
  const pe = libEntry('plain.js');
  check(pe && pe.audioReactive === 1, 'R4.2 plain.js audioReactive=1.0 落盘（保留默认也写强度）', JSON.stringify(pe && pe.audioReactive));
  const p4 = panelReport(r4, 'default');
  check(p4 && p4.auto && p4.auto.file === 'plain.js' && p4.currentFile === 'plain.js'
    && p4.defFile === 'plain.js' && p4.si === 1,
    'R4.3 面板：autoStyle.file=plain.js、当前=默认=plain.js、styleIntensity=1', p4 ? JSON.stringify(p4) : '驱动未回报');
  check(/lyric: (renderer ->|layer kept) [^\n]*plain\.js/.test(r4),
    'R4.4 渲染器落在 plain.js（设默认时换上/保持）', line(r4, /lyric: (renderer ->|layer kept) [^\n]*plain\.js[^\n]*/));
  check(noErrors(r4), 'R4.5 steady 跑全程无报错');

  // ------------------------------------------------------------ R3 bound/title（优先级保护）
  console.log('\n---- R3) bound/title：自动风格绝不抢绑定与歌名 ----');
  seedLibraryPhase2();
  writeIni({});
  const r3 = await run('m23-bound', PAGE.concat(
    ['--eval-file', driveFor('bound', calmR3Wav), '--seconds', '55']), 55);
  const pb = panelReport(r3, 'bound');
  check(pb && pb.matchedBy === 'bound' && pb.currentFile === 'bound.js' && pb.auto === null && pb.siSeen === 0,
    'R3.1 绑定档：当前=bound.js、autoStyle=null、不发 styleIntensity（绑定的不被抢）',
    pb ? JSON.stringify(pb) : '驱动未回报 bound');
  check(/autostyle: file:[^\n]*skipped \(matched by bound, binding\/title priority protected\)/.test(r3),
    'R3.2 日志明说绑定档被保护（skipped matched by bound）', line(r3, /autostyle: [^\n]*skipped[^\n]*bound[^\n]*/));
  const be = libEntry('bound.js');
  check(be && be.audioReactive === 0 && (pb ? pb.allReactive.indexOf('bound.js') < 0 : true),
    'R3.3 bound.js 虽打了 tier=lively 标记，audioReactive 不被写（有绑定既不被挑也不当候选）',
    JSON.stringify(be && be.audioReactive));
  const pt = panelReport(r3, 'title');
  check(pt && pt.matchedBy === 'title' && pt.currentFile === 'title.js' && pt.auto === null && pt.siSeen === 0,
    'R3.4 解绑后落歌名档：当前=title.js（歌名=m23-calm-r3）、autoStyle=null、不发强度（歌名的不被抢）',
    pt ? JSON.stringify(pt) : '驱动未回报 title');
  check(/autostyle: file:[^\n]*skipped \(matched by title, binding\/title priority protected\)/.test(r3),
    'R3.5 日志明说歌名档被保护（skipped matched by title）', line(r3, /autostyle: [^\n]*skipped[^\n]*title[^\n]*/));
  check(noErrors(r3) && !/lyric: renderer -> [^\n]*(calm|lively)\.js \(auto-style/.test(r3),
    'R3.6 bound/title 跑无报错，且渲染器没被自动风格换成 calm/lively 候选');

  // ------------------------------------------------------------ R5 auto_style=0
  console.log('\n---- R5) auto_style=0：回旧行为 ----');
  // 前后快照对比：R3 的「整理索引」按 M18 既有语义从文件头重建、audioReactive 归零，
  // 所以这里不断言跨跑的绝对值，只断言 auto_style=0 的这一跑一个字节都不写。
  const livelyArBeforeOff = (libEntry('lively.js') || {}).audioReactive;
  writeIni({ auto_style: '0' });
  const r5 = await run('m23-off', PAGE.concat(
    ['--eval-file', driveFor('off', livelyWav), '--seconds', '30']), 30);
  check(/autostyle: off \(auto_style=0\), keeping the default/.test(r5),
    'R5.1 内核日志说清开关关了、保留默认', line(r5, /autostyle: off[^\n]*/));
  check(!autoLines(r5).some((l) => /-> (lively|calm|steady)/.test(l)) && !/auto-style/.test(r5),
    'R5.2 不挑风格、不换 auto-style 渲染器（回 M23 之前）');
  const p5 = panelReport(r5, 'off');
  check(p5 && p5.auto === null && p5.siSeen === 0 && p5.aiSeen > 0,
    'R5.3 面板：autoStyle=null、musicTick 无 styleIntensity，但分析照常就绪（aiSeen>0）',
    p5 ? JSON.stringify(p5) : '驱动未回报');
  check((libEntry('lively.js') || {}).audioReactive === livelyArBeforeOff,
    'R5.4 关开关后条目 audioReactive 不被改（本跑前后快照一致）',
    livelyArBeforeOff + ' -> ' + JSON.stringify((libEntry('lively.js') || {}).audioReactive));
  check(noErrors(r5), 'R5.5 auto_style=0 跑全程无报错');

  // ------------------------------------------------------------ R6 老渲染器
  console.log('\n---- R6) 老渲染器：吃 styleIntensity 新字段零报错 ----');
  writeIni({});
  const r6 = await run('m23-old', PAGE.concat(['--lyric-layer', win(sampleLayer)], music(livelyWav),
    ['--seconds', '25']), 25);
  check(/lyric: layer pinned by --lyric-layer/.test(r6),
    'R6.1 --lyric-layer pin 住老渲染器（自动风格换不动桌面，符合 pin 语义）', line(r6, /lyric: layer pinned[^\n]*/));
  check(autoLines(r6).some((l) => /-> lively/.test(l)),
    'R6.2 决定照常做（日志有 lively），只是桌面被 pin 住不重建');
  check(/music: page drift=/.test(r6) && !/music: page drift=[^\n]*clocks=/.test(r6),
    'R6.3 老渲染器 ack 照常、不带 clocks（minimal 样本，可选字段忽略即可）', line(r6, /music: page drift=[^\n]*/));
  check(noErrors(r6), 'R6.4 老渲染器吃 styleIntensity 新字段零报错（契约 penguin.lyric/1 不升版本）');

  // ------------------------------------------------------------ R7 --no-audio
  console.log('\n---- R7) --no-audio：硬关连分析都没有 ----');
  writeIni({});
  const r7 = await run('m23-noaudio', PAGE.concat(music(livelyWav),
    ['--no-audio', '--eval-file', driveFor('hardoff'), '--seconds', '25']), 25);
  check(/audio: off \(--no-audio\), analysis and beat layer disabled/.test(r7),
    'R7.1 --no-audio 硬关日志', line(r7, /audio: off[^\n]*/));
  check(autoLines(r7).length === 0, 'R7.2 没有分析就没有自动风格决定（一条 autostyle 都没有）');
  const p7 = panelReport(r7, 'hardoff');
  check(p7 && p7.aiSeen === 0 && p7.siSeen === 0 && p7.auto === null,
    'R7.3 面板：连 audioIndex 都没有（aiSeen=0）、无强度、autoStyle=null', p7 ? JSON.stringify(p7) : '驱动未回报');
}
function siValsOf(text) {
  return driftLines(text).map(firstOf).filter((s) => /^ai=\d/.test(s))
    .map((s) => kv(s, 'si')).filter((v) => v !== null && !Number.isNaN(v));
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
  // 边车收尾：先关 stdin 管道让它走 'parent gone' 正常退出（exit 钩子会清 conn、关库），
  // 3 秒还不退再强杀兜底——不留孤儿占着沙箱数据库和端口。
  for (const child of sidecars) {
    if (child.exitCode === null && child.signalCode === null) {
      try { child.stdin.end(); } catch (e) { }
    }
  }
  for (let i = 0; i < 30 && sidecars.some((c) => c.exitCode === null && c.signalCode === null); i++) await wait(100);
  for (const child of sidecars) {
    if (child.exitCode === null && child.signalCode === null) { try { child.kill(); } catch (e) { } }
  }
  await wait(1500);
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
  if (/^(audio_reactive|auto_style|clock_hz|music_tick_ms|lyric_topmost)=/m.test(restored)) {
    fs.writeFileSync(iniPath, restored.split(/\r?\n/)
      .filter((t) => !/^(audio_reactive|auto_style|clock_hz|music_tick_ms|lyric_topmost)=/.test(t)).join('\r\n'), 'utf8');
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
check(sha(iniPath) === iniHashBefore && !/^(audio_reactive|auto_style|clock_hz|music_tick_ms|lyric_topmost)=/m.test(iniNow),
  'Z3 ini 逐字节还原，无 audio_reactive/auto_style/clock_hz/music_tick_ms/lyric_topmost 测试值');
const sameInventory = (a, b) => JSON.stringify(Object.keys(a).sort().map((k) => [k, a[k]]))
  === JSON.stringify(Object.keys(b).sort().map((k) => [k, b[k]]));
check(sameInventory(lyricBefore, inventory(lyricRoot)) && sameInventory(lxBefore, inventory(lxRoot)),
  'Z4 用户 lyric\\ 与 lx\\ 原样（6 份 AI 动画一份没丢）');
check(DB_FILES.every((f, i) => sha(f) === dbHashBefore[i]),
  'Z5 用户 core.db/-shm/-wal 逐字节还原（测试写的是沙箱新库）',
  DB_FILES.map((f, i) => (sha(f) === dbHashBefore[i] ? 'ok' : 'MISMATCH ' + f)).join(', '));
const userSchemaAfter = userDbSchema();
check(userSchemaBefore === userSchemaAfter, 'Z6 用户库 schema 逐条不变（既有 8 张表完好）');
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
process.exit(failures === 0 && !fatalError ? 0 : 1);