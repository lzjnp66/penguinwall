// M29 C2 · 真生成验收（烧 token，单独 opt-in；docs/upgrade-plan.md §2.9，权威 v1 §6.6）。
//
// 🚨 成本口径（收尾第四步更新，李先生已批）：本套件计划 4 次请求（悲/燃 × Pass1+Pass2），
//    **本轮真请求总上限 5 发**（4 验证 + 1 质量重试余量，含一切重试发）——账本
//    step4-budget.mjs（out/step4-budget.json，计数口径照第三步那套逐发计数）。
//    每首歌发前闸 used+2>5 即停（如实报告，不许静默扩量）；每跑完按日志逐发记账
//    （asking + quality retry + 换模型 retry）。ini llm_magpie_retry=0 关换模型重试；
//    M24 质量重试是产品行为关不掉，发生即计数。不扩大到 5 首；v1 的「5 首主观记录」
//    本轮只做 2 首，原因（token/时间成本）如实进 PLAN.md。
//
// 模型（收尾第四步，李先生拍板换 flash 类）：沙箱档案模型 =
//    bailian-token-plan/deepseek-v4.1-flash-1017（GET /models 核对的真实 id；裸 id
//    deepseek-v4.1-flash-1017 不在列表里，provider 前缀是网关口径）。档案只有一个模型格，
//    Pass 1 与 Pass 2 同走它（产品没有分 Pass 模型配置）——换模型对两 Pass 都生效，如实报。
//    用户真 llm.json（506B active=magpie 双档案）一个字节不碰。
//
// 链路：部署 exe + 真边车 + 真 Magpie 网关（http://127.0.0.1:3425/v1，预设 magpie 免 key 通道）。
//       用户 llm.json 被 shield 挪走，
//       驱动经面板把网关地址/模型填进**沙箱**档案——用户配置一个字节不碰。
// 隔离：用户 lyric\/data\core.db*/cache/ini/llm.json 全部 shield（照 run.mjs C1 手法），
//       真生成写进沙箱 lyric\，收尾原样放回 + 逐文件 sha256 清单比对。
// 缓解：生成期间经面板暂停音乐（m31 做法，避开 core/fallback.mjs 流媒体 5XX 崩溃，§4.5 第 8 条）。
//       audio_reactive=0：不分析网络歌曲（Pass 1 按歌词估，basis 写明），像素强度只由 sections 驱动。
// 判据：
//   G 每首：恰好 2 请求（pass1 asking ×1 + llm: asking ×1，无 retry）；画像落库形状合格；
//     产物 // MOOD: 头 + ≥1 个 palette 色值 + ≥1 个 sections 强度数字（v1 半自动判据）；
//     主歌 vs 副歌截图（--lyric-shot + px.mjs ffmpeg 解 rgba）：副歌 ink 像素 ≥1.25 倍且差 ≥200、
//     整帧通道差>24 像素 ≥0.5%、均值/方差至少一项更高（阈值跑前定死，不事后调）。
//   H 跨首：H1 悲/燃副歌截图色相直方图 L1 距离 ≥0.3（v1 直方图距离阈值）；
//     H2 画像层 palette 色相差 ≥60°（v1 §6.6 判据的执行断言，2026-11-23 收尾第二步补——
//     上轮只在报告里手算 [0]0.5°/[1]7.9°/[2]179.6° 未达成；主色[0]与强调色[1]都核，
//     环形差 min(|ΔH|,360−|ΔH|)，与 run.mjs B5b/单测同一公式。判据本身一字未动）。
//   B 预算：本轮真请求合计 ≤5（4 验证 + 1 质量重试余量，账本逐发对账）；截图跑零 LLM 请求。
//   H3 画像 arousal：悲/燃差 >0.4（v1 §6.6 判据一字未动，收尾第三步补执行断言——
//     上两轮只在报告里手算 0.46/0.36）。
//   Z 现场：llm-keys.dat 284→284、llm.json/ini/core.db* 逐字节、用户 lyric\ 逐文件 sha256 原位、
//     lx\ 原位、无残留进程。
// 跑法：node tests/m29/run-real.mjs --preflight   （只验网关/选歌/取词，零 token，不动用户目录）
//       node tests/m29/run-real.mjs               （真生成，约 10–25 分钟，4 请求）
// 🚨 超时警示（2026-11-22 事故）：本套件预计 15–25 分钟，**必须给足 shell 超时（≥40 分钟）
//    或不设超时**。当天绑了 600s 超时，shell 连进程树被杀、finally 没跑，用户原件丢失。
//    shield 已改挪盘语义（lib/ini.mjs，被杀原件仍在盘上、下轮自动归位），但别拿兜底当保险。
// 产物：tests/m29/out/real-*.png / real-*.log / real-summary.json（gitignored）。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync, execSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { shieldIni, shieldLlm, shieldDataBaks, shieldDb } from '../lib/ini.mjs';
import {
  exe, deploy, iniPath, dataDir, lxRoot, lyricRoot, ffmpeg,
  llmKeysPath as llmKeys, llmJsonPath as jsonPath,
  suiteDir, outDir, sizeOf, nodeExe,
} from '../lib/env.mjs';
import { loadPng } from '../m30/px.mjs';
import { readBudget, gate, record, STEP4_CAP } from './step4-budget.mjs';
import { paletteHits } from './palette-match.mjs';

const root = suiteDir(import.meta.url);
const out = outDir(import.meta.url);
const backup = path.join(root, 'backup', 'real');   // tests/**/backup/ 已 gitignore
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
const line = (text, re) => (text.match(re) || [''])[0];
const win = (p) => p.replace(/\//g, '\\');
const sha = (file) => (fs.existsSync(file)
  ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : '(absent)');

const GATEWAY = process.env.PENGUIN_GATEWAY || 'http://127.0.0.1:3425/v1';
// 收尾第四步：换少思考的 flash 类模型（李先生拍板）。id 以 GET /models 实测为准：
// 裸 id deepseek-v4.1-flash-1017 不存在，真实 id 带 provider 前缀（与 docs 记录一致）。
const MODEL = process.env.PENGUIN_MODEL || 'bailian-token-plan/deepseek-v4.1-flash-1017';
// 测试令牌纯 ASCII、运行时现造（只在本测试与它自己的沙箱边车之间共享，不是用户密钥；
// 固定字面量会被脱敏机制改坏 -> ByteString 错，C1 的 TOKEN 占位符同坑）。
const TOKEN = 'm29real-' + crypto.randomBytes(12).toString('hex');

let checks = 0, failures = 0;
const failed = [];
function check(ok, label, extra) {
  checks++;
  if (!ok) { failures++; failed.push(label); }
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? '   [' + String(extra).slice(0, 300) + ']' : ''));
}
class Fatal extends Error { }

function userInstanceRunning() {
  try {
    const text = execSync('tasklist /FI "IMAGENAME eq penguin-wall.exe" /NH', { encoding: 'utf8' });
    return /penguin-wall\.exe/i.test(text);
  } catch (error) { return false; }
}

// ---------------------------------------------------------------- 沙箱真边车（选歌/取词用，三坑照 run.mjs）
const sidecars = [];
async function startSidecar(name) {
  const dir = path.join(out, 'sidecar-real', name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'lx'), { recursive: true });
  for (const n of fs.readdirSync(lxRoot)) {
    const st = fs.statSync(path.join(lxRoot, n));
    if (st.isFile()) fs.copyFileSync(path.join(lxRoot, n), path.join(dir, 'lx', n));
  }
  const conn = path.join(dir, 'core-connection.json');
  const args = [deploy + '/core/index.mjs', '--token', TOKEN, '--file', conn,
    '--db', path.join(dir, 'core.db'), '--cache', path.join(dir, 'cache'),
    '--lx-folder', path.join(dir, 'lx'), '--ini', path.join(dir, 'penguin-wall.ini'),
    '--ffmpeg', ffmpeg];
  const child = spawn(nodeExe, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  child.stdin.on('error', () => { });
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
      if (c.pid === child.pid) port = c.port;   // 只认自己这次 spawn 的 conn
    } catch { /* not yet */ }
  }
  if (!port) throw new Fatal(name + ': 边车没起来\n' + logs.join('\n'));
  const base = 'http://127.0.0.1:' + port;
  const call = async (method, route) => {
    const res = await fetch(base + route, { method, headers: { 'x-penguin-token': TOKEN } });
    return { status: res.status, json: await res.json() };
  };
  return { name, dir, logs, call };
}
async function stopSidecars() {
  for (const child of sidecars) {
    if (child.exitCode === null && child.signalCode === null) {
      try { child.stdin.end(); } catch (e) { }
    }
  }
  for (let i = 0; i < 30 && sidecars.some((c) => c.exitCode === null && c.signalCode === null); i++) await wait(100);
  for (const child of sidecars) {
    if (child.exitCode === null && child.signalCode === null) { try { child.kill(); } catch (e) { } }
  }
}

// ---------------------------------------------------------------- 选歌与取词（零 token）
const COLD_WORDS = ['泪', '夜', '孤', '冷', '伤', '思念', '再见', '寂寞', '遗憾', '哭'];
function lyricTextOf(doc) {
  return ((doc && doc.lines) || []).map((l) => String((l && l.text) || '')).join('\n');
}
async function fetchLyric(car, id) {
  // lx 脚本初始化要一两秒（'lx: … ready' 之前路由会拒）：轮询重试，不是一发就判死。
  for (let i = 0; i < 24; i++) {
    const got = await car.call('GET', '/v1/lyric?source=wy&id=' + encodeURIComponent(id));
    if (got.status === 200 && got.json.ok && got.json.doc) return got.json.doc;
    await wait(500);
  }
  return null;
}
async function pickSongs(car) {
  // 燃：wy:347230（m16b/m24 同路，海阔天空）。取词核对，不对就停——不烧 token 猜。
  const ranDoc = await fetchLyric(car, '347230');
  if (!ranDoc || !ranDoc.lines || !ranDoc.lines.length) throw new Fatal('wy:347230 取不到词（lx/网络？）');
  const ranText = lyricTextOf(ranDoc);
  if (!/海阔天空|天空海阔/.test(ranText)) throw new Fatal('wy:347230 的词不像海阔天空，停（不烧 token）');
  console.log('song 燃: wy:347230 lines=' + ranDoc.lines.length
    + ' end=' + (ranDoc.lines[ranDoc.lines.length - 1].end || '?') + 's');
  // 悲：搜「好久不见 陈奕迅」——经典悲情慢歌（与燃相反）。选歌规则跑前定死：
  // 歌名含「好久不见」、歌手含陈奕迅、词 ≥20 行、命中 ≥1 个冷词（词风克制，「孤独」即证）。
  const found = await car.call('GET', '/v1/search?source=wy&q=' + encodeURIComponent('好久不见 陈奕迅') + '&limit=8');
  if (found.status !== 200 || !found.json.ok) throw new Fatal('搜索失败：' + JSON.stringify(found.json).slice(0, 200));
  const tracks = found.json.tracks || [];
  for (const t of tracks.slice(0, 5)) {
    const id = String(t.id || t.songmid || '');
    if (!id) continue;
    if (!String(t.name || '').includes('好久不见') || !String(t.singer || '').includes('陈奕迅')) continue;
    const doc = await fetchLyric(car, id);
    if (!doc || !doc.lines || doc.lines.length < 20) continue;
    const text = lyricTextOf(doc);
    const hits = COLD_WORDS.filter((w) => text.includes(w));
    if (hits.length >= 1) {
      console.log('song 悲: wy:' + id + ' "' + (t.name || '?') + ' - ' + (t.singer || '?')
        + '" lines=' + doc.lines.length + ' 冷词=' + hits.join(','));
      return { ran: { tag: 'ran', id: '347230', doc: ranDoc }, bei: { tag: 'bei', id, doc, name: t.name, singer: t.singer } };
    }
  }
  throw new Fatal('搜索「好久不见 陈奕迅」前 5 条都不合格（名/歌手/词行数/冷词）——停，不烧 token');
}

// ---------------------------------------------------------------- preflight（零 token，不动用户目录）
const preflightOnly = process.argv.includes('--preflight');
async function preflight() {
  if (!fs.existsSync(exe)) throw new Fatal('找不到 ' + exe + '（先 build.cmd）');
  if (!read(deploy + '/assets/prompts/lyric-animation.md').includes('# 情绪画像（Pass 2，可选）'))
    throw new Fatal('部署副本外置模板没有 Pass 2 段（C2）——先 build.cmd');
  if (!read(deploy + '/core/llm.mjs').includes('moodPromptBlock'))
    throw new Fatal('部署副本 core/llm.mjs 没有 C2 注入——先 build.cmd');
  if (!fs.existsSync(ffmpeg)) throw new Fatal('缺 ffmpeg（' + ffmpeg + '）');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  let res;
  let body;
  try {
    res = await fetch(GATEWAY.replace(/\/+$/, '') + '/models', { signal: controller.signal });
    body = await res.text();
  }
  catch (error) { throw new Fatal('网关连不上 ' + GATEWAY + '：' + (error.message || error)); }
  finally { clearTimeout(timer); }
  if (res.status !== 200) throw new Fatal('网关 /models HTTP ' + res.status + '（要 200）');
  // 🚨 先验证再花钱（收尾第四步）：模型 id 必须在网关真实列表里——不在就停，如实报
  //    实际列表，绝不凭猜拼 id 烧 token。GET /models 不计生成预算。
  let ids = [];
  try {
    const json = JSON.parse(body);
    ids = (Array.isArray(json.data) ? json.data : []).map((m) => String(m && m.id || '')).filter(Boolean);
  } catch (error) { throw new Fatal('网关 /models 回来的不是 JSON：' + String(body).slice(0, 200)); }
  if (ids.indexOf(MODEL) < 0) {
    throw new Fatal('网关没有模型 ' + MODEL + '——停，不烧 token。实际列表：' + ids.join(', '));
  }
  console.log('gateway: ' + GATEWAY + ' /models HTTP 200, model=' + MODEL + '（id 在真实列表里，共 ' + ids.length + ' 个）');
}

if (preflightOnly) {
  await preflight();
  const car = await startSidecar('preflight');
  try {
    const songs = await pickSongs(car);
    console.log('preflight OK：燃 wy:' + songs.ran.id + ' / 悲 wy:' + songs.bei.id
      + '（' + songs.bei.name + '）。真生成将发 4 次请求（每首 Pass1+Pass2）。');
  } finally { await stopSidecars(); }
  process.exit(0);
}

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
// 用户 lyric\ 逐文件 sha256 + 大小 + mtime（含 library.json；removed\ 子目录一并清点）。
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
// Z8 口径修正（2026-11-22 C2 收尾真跑实测）：core/lx.mjs writeCache() 每次 fork lx-host 都
// 无条件刷新 <lx>\.cache\<脚本>.js——程序自身运行时行为（用户平时放歌同路径），不是测试污染。
// 本轮真跑 Z8 只抓到该缓存文件 mtime 刷新，sha256 与源脚本逐字节一致（1f1aa475…）。
// 严格清单因此排除程序自有 .cache 运行时目录，另加正向断言：缓存副本必须与源脚本逐字节一致
// （真污染藏进 .cache 也会被抓）。其余文件仍 sha256+大小+mtime 全严格。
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
function userDbSchema() {
  if (!fs.existsSync(dataDir + '/core.db')) return null;
  const db = new DatabaseSync(dataDir + '/core.db', { readOnly: true });
  try {
    return db.prepare("select name, sql from sqlite_master where type='table' order by name").all()
      .map((r) => r.name + '|' + r.sql).join('\n');
  } finally { db.close(); }
}
const userSchemaBefore = userDbSchema();
/** 用户库真实表数（Z5 显示用）。别拿 schema 拼接串的行数当表数——多行 CREATE SQL
 *  会让 9 张表数出 60 行（2026-11-23 实测纠正，旧日志「[60 tables]」即此伪影）。 */
function userDbTableCount() {
  if (!fs.existsSync(dataDir + '/core.db')) return 0;
  const db = new DatabaseSync(dataDir + '/core.db', { readOnly: true });
  try { return db.prepare("select count(*) c from sqlite_master where type='table'").get().c; }
  finally { db.close(); }
}
function userAudioRowCount() {
  if (!fs.existsSync(dataDir + '/core.db')) return 0;
  const db = new DatabaseSync(dataDir + '/core.db', { readOnly: true });
  try {
    const t = db.prepare("select name from sqlite_master where type='table' and name='audio_analysis'").all();
    return t.length ? Number(db.prepare('select count(*) c from audio_analysis').get().c) : 0;
  } finally { db.close(); }
}
const userAudioRowsBefore = userAudioRowCount();
console.log('scene: llm-keys.dat=' + keysBefore + 'B (只 stat), llm.json/ini/core.db* 已哈希, lyric\\ 逐文件 sha256 已快照');

// ---------------------------------------------------------------- 隔离（照 run.mjs C1 手法）
const ini = shieldIni();
const llmShield = shieldLlm();
const userBaks = shieldDataBaks(path.join(out, 'user-baks-real'));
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
// core.db 字节盾用 lib 挪盘版（tests/lib/ini.mjs shieldDb，2026-11-23 换掉本地内存版）：
// 原件 rename 进 tests/out/shield-parked/ 全程在盘上，进程被杀也丢不了；建盾时
// restoreShieldOrphans() 自动归位上轮遗留。本地「读进内存再删」副本是 11-22 事故根因，已删。
const lyricShield = shieldDir(lyricRoot, 'lyric');
const dbShield = shieldDb();
const cacheShield = shieldDir(path.join(dataDir, 'cache'), 'cache');

// ---------------------------------------------------------------- 真程序跑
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
const wall = path.join(out, 'wall-real');
fs.mkdirSync(wall, { recursive: true });
fs.writeFileSync(path.join(wall, 'm29-real-wall.html'),
  '<!doctype html><meta charset="utf-8"><title>m29 real wall</title><body style="background:#101418"></body>\n');
function writeIni() {
  const map = {
    lyrics: '1', lyric_layer: '', lyric_topmost: '0', media_keys: '0',
    pause_maximized: '0', pause_fullscreen: '0',
    clock_hz: '30', music_tick_ms: '250', music_volume: '0',
    folders: win(wall), ffmpeg_path: win(ffmpeg),
    // 软关音频：不分析网络歌曲（Pass 1 按歌词估并写明依据）；像素强度只由 sections 驱动。
    audio_reactive: '0', lyric_library: '1',
    llm_mood_pass: '1',
    // 预算保护：关换模型重试（4 请求口径）。质量重试若被上游逼出，计数断言会抓住。
    llm_magpie_retry: '0',
    // M29 C2 收尾：默认 300s 不够——上轮燃 Pass 2（带画像注入，提示词更长）撞 300s 超时失败；
    // M31 锚的 174.6s 是无画像单样本。沙箱 ini 提到边车钳制上限 600s（只改沙箱，用户 ini 有盾）。
    llm_timeout: '600',
  };
  fs.writeFileSync(iniPath, Object.keys(map).map((k) => k + '=' + map[k]).join('\r\n') + '\r\n', 'utf8');
}
function driveFor(driveFile, prefixVars) {
  const f = path.join(out, 'm29-drive-' + path.basename(driveFile) + '-' + Date.now() + '.js');
  const prefix = Object.keys(prefixVars).map((k) => 'window.' + k + ' = ' + JSON.stringify(prefixVars[k]) + ';\n').join('');
  fs.writeFileSync(f, prefix + read(path.join(root, driveFile)), 'utf8');
  return f;
}
const indexPath = path.join(lyricRoot, 'library.json');
function libEntries() {
  if (!fs.existsSync(indexPath)) return [];
  try { return JSON.parse(fs.readFileSync(indexPath, 'utf8')).entries || []; } catch (e) { return []; }
}
function entryOf(id) {
  return libEntries().find((e) => (e.trackKeys || []).some((k) => k === 'wy:' + id)) || null;
}
function moodShapeOk(m) {
  if (!m || typeof m !== 'object') return 'not an object';
  if (typeof m.label !== 'string' || !m.label.trim()) return 'label empty';
  for (const k of ['valence', 'arousal']) {
    if (!(typeof m[k] === 'number' && m[k] >= 0 && m[k] <= 1)) return k + ' out of [0,1]';
  }
  if (!Array.isArray(m.palette) || m.palette.length !== 3) return 'palette not 3';
  if (!Array.isArray(m.sections) || !m.sections.length) return 'sections empty';
  if (!Array.isArray(m.motifs) || !m.motifs.length) return 'motifs empty';
  return '';
}
/** 日志时刻 HH:MM:SS.mmm -> 当日毫秒（跨午夜回绕修正）。 */
function logMs(log, re) {
  const m = log.match(re);
  if (!m) return null;
  const t = log.slice(0, m.index).split('\n').pop();
  const tm = t.match(/^(\d{2}):(\d{2}):(\d{2})\.(\d{3})/);
  if (!tm) return null;
  return ((+tm[1]) * 3600 + (+tm[2]) * 60 + (+tm[3])) * 1000 + (+tm[4]);
}
const countOf = (log, re) => (log.match(re) || []).length;

// ---------------------------------------------------------------- 像素判据（px.mjs ffmpeg 解 rgba）
// 壁纸底色 #101418 = (16,20,24)（wall-real html 定死）。ink = 与底色通道绝对差之和 >60 的像素。
const BG = [16, 20, 24];
function frameStats(png) {
  const img = loadPng(png);
  const { w, h, data } = img;
  const total = w * h;
  let ink = 0, lumSum = 0, lumSq = 0, histN = 0;
  const hist = new Array(12).fill(0);
  for (let i = 0; i < total; i++) {
    const o = i * 4;
    const r = data[o], g = data[o + 1], b = data[o + 2];
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    lumSum += lum; lumSq += lum * lum;
    if (Math.abs(r - BG[0]) + Math.abs(g - BG[1]) + Math.abs(b - BG[2]) > 60) {
      ink++;
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      if (max >= 60 && (max - min) / max > 0.15) {
        const d = max - min;
        let hue = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
        hue = (hue * 60 + 360) % 360;
        hist[Math.min(11, Math.floor(hue / 30))]++;
        histN++;
      }
    }
  }
  const mean = lumSum / total;
  return {
    file: path.basename(png), w, h, total, ink, rInk: ink / total,
    mean, variance: lumSq / total - mean * mean,
    hist: hist.map((n) => (histN ? n / histN : 0)), histN,
  };
}
function frameDiff(a, b) {
  if (a.w !== b.w || a.h !== b.h) return 1;
  const ia = loadPng(a.fileFull), ib = loadPng(b.fileFull);
  let n = 0;
  for (let i = 0; i < a.total; i++) {
    const o = i * 4;
    if (Math.abs(ia.data[o] - ib.data[o]) > 24
      || Math.abs(ia.data[o + 1] - ib.data[o + 1]) > 24
      || Math.abs(ia.data[o + 2] - ib.data[o + 2]) > 24) n++;
  }
  return n / a.total;
}
function hueL1(a, b) {
  let d = 0;
  for (let i = 0; i < 12; i++) d += Math.abs(a.hist[i] - b.hist[i]);
  return d;
}
/** HSV 色相（与 run.mjs hueOf / mood.test.mjs 同一公式）。 */
function hueOf(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d === 0) return 0;
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}
function hueDiff(a, b) {
  const d = Math.abs(hueOf(a) - hueOf(b));
  return Math.min(d, 360 - d);
}
/** 主歌/副歌截图点：强度最低/最高且 ≥6s 的段取中点（前后留 2s）。 */
function pickShots(mood) {
  const pool = mood.sections.filter((s) => s.end - s.start >= 6);
  const use = pool.length >= 2 ? pool : mood.sections;
  const verse = use.reduce((a, b) => (a.intensity <= b.intensity ? a : b));
  const chorus = use.reduce((a, b) => (a.intensity >= b.intensity ? a : b));
  const mid = (s) => Math.round(Math.min(s.end - 2, Math.max(s.start + 2, (s.start + s.end) / 2)) * 1000);
  return { verse: { ...verse, posMs: mid(verse) }, chorus: { ...chorus, posMs: mid(chorus) } };
}

// ---------------------------------------------------------------- 主流程
const summary = { gateway: GATEWAY, model: MODEL, plannedRequests: 4, songs: [], totals: {} };
let fatalError = null;
async function main() {
  await preflight();
  const car = await startSidecar('pick');
  let songs;
  try { songs = await pickSongs(car); }
  finally { await stopSidecars(); }
  writeIni();

  const allLogs = [];
  const budgetAtStart = readBudget().used;
  summary.budget = { cap: STEP4_CAP, usedAtStart: budgetAtStart };
  console.log('budget: 本轮已用 ' + budgetAtStart + '/' + STEP4_CAP + '，本套件计划 4 发（+1 质量重试余量）');
  for (const song of [songs.ran, songs.bei]) {
    const tag = song.tag;
    // 发前闸：再发 2 发（Pass1+Pass2）会超本轮总上限就停——如实报告，不许静默扩量。
    // 质量重试是产品行为关不掉，发生在两首歌之间时下一首的闸会抓住。
    try { gate(2, '真生成 ' + tag); }
    catch (error) {
      summary.budget.stoppedBefore = tag;
      console.log('\nBUDGET-STOP ' + String(error.message || error));
      break;
    }
    console.log('\n---- G-' + tag + ') 真生成 wy:' + song.id + '（Pass 1 + Pass 2，计划 2 请求）----');
    writeIni();   // 每跑重置：上一跑应用动画写进的 lyric_layer 不许泄漏（R5a 教训）
    const drive = driveFor('m29-real-drive.js', { __M29_BASE: GATEWAY, __M29_MODEL: MODEL });
    const music = ['--music-lx', 'wy:' + song.id + ':320k', '--music-volume', '0'];
    // llm_timeout=600 后单 Pass 合法上限 600s；收尾第三步起内核等待窗 = timeout×尝试数+宽限
    // （Pass 2 质量重试在窗内合法跑完），两 Pass 串行最坏 ~660+1260s+启动：跑窗 1400→1950
    // （驱动安全计数同步 1900s），正常完成仍会 quit 早退，不白等。
    const genLog = await run('real-gen-' + tag, music.concat(['--eval-file', drive, '--seconds', '1950']), 1950);
    allLogs.push(genLog);
    const rec = { tag, id: song.id, name: song.name || '347230(海阔天空)' };
    summary.songs.push(rec);
    // 逐发记账（含重试发）：asking 各计 1，quality retry / 换模型 retry 每条日志 = 多发 1 请求。
    // 请求已发生，立即落账（被杀也不丢账）；上轮「计划 4 实际 6」的计数缺口本轮补上。
    const nQuality = countOf(genLog, /llm: quality retry /g);
    const nModelRetry = countOf(genLog, /llm: retry /g);
    const shotRequests = countOf(genLog, /mood: pass1 asking/g) + countOf(genLog, /llm: asking/g)
      + nQuality + nModelRetry;
    record(shotRequests, { phase: 'real-gen', tag, id: song.id, qualityRetries: nQuality, modelRetries: nModelRetry });
    rec.budgetUsed = readBudget().used;
    console.log('  budget: 本跑 ' + shotRequests + ' 发（质量重试 ' + nQuality + ' / 换模型 ' + nModelRetry
      + '），本轮累计 ' + rec.budgetUsed + '/' + STEP4_CAP);

    const doneLine = line(genLog, /probe: done status=.*/);
    check(/probe: done status=(已换上|已存进动画库)/.test(genLog),
      'G-' + tag + '-a 生成成功（面板结论）', doneLine);
    // 🚨 第五步教训（2026-11-24）：真生成产物必须**立刻留档**。那一轮两首都生成成功
    // （13.0KB/98.7s、11.7KB/113.6s，落库断言全过），但截图跑没读到绑定档 → 像素/色相
    // 判据拿无效截图算，全部失真；而产物随 shieldDir 归位一起消失，**想重跑测量只能再烧
    // 4 发**。这里生成一结束就把沙箱产物拷进 out/products/，之后测量失败可零 token 重跑，
    // 也方便人工目检脚本质量。**留档只读拷贝，不动沙箱与用户目录。**
    try {
      const prodDir = path.join(out, 'products');
      fs.mkdirSync(prodDir, { recursive: true });
      let nProd = 0;
      for (const f of fs.readdirSync(lyricRoot)) {
        if (!/\.js$/i.test(f)) continue;
        fs.copyFileSync(path.join(lyricRoot, f), path.join(prodDir, tag + '-' + f));
        nProd++;
      }
      const idxSrc = path.join(lyricRoot, 'library.json');
      if (fs.existsSync(idxSrc)) fs.copyFileSync(idxSrc, path.join(prodDir, tag + '-library.json'));
      console.log('  products: 留档 ' + nProd + ' 份 → ' + prodDir + '（测量失败可零 token 重跑）');
    } catch (e) { console.log('  note: 产物留档失败 ' + String(e.message || e)); }
    const nPass1 = countOf(genLog, /mood: pass1 asking/g);
    const nPass2 = countOf(genLog, /llm: asking/g);
    const nRetry = countOf(genLog, /llm: retry |llm: quality retry|mood: reanalyse asking/g);
    rec.requests = shotRequests;   // 含重试发（上轮只数 asking 的计数缺口已补）
    const fin1 = genLog.match(/mood: pass1 diag finish=(\S+)/);
    const fin2 = genLog.match(/llm: pass2 diag finish=(\S+)/);
    rec.pass1Finish = fin1 ? fin1[1] : null;
    rec.pass2Finish = fin2 ? fin2[1] : null;
    console.log('  finish_reason: pass1=' + rec.pass1Finish + ' pass2=' + rec.pass2Finish);
    // 收尾第四步：逐发 diag 提取（contentChars/reasoningChars/usage JSON）——换模型后
    // 重点核 reasoning_tokens 是否真降下来（上轮 24302 vs 正文 8002）。质量重试会有
    // 多条 diag，全收（pass2Diags），末条是最终尝试（pass2Diag）。
    function diagParse(text) {
      if (!text) return null;
      const g = (re) => { const m = text.match(re); return m ? m[1] : null; };
      let usage = null;
      try { usage = JSON.parse(g(/usage=(\{.*\})\s*$/) || 'null'); } catch (e) { usage = null; }
      return {
        finish: g(/finish=(\S+)/),
        contentChars: g(/contentChars=(\d+)/) !== null ? Number(g(/contentChars=(\d+)/)) : null,
        reasoningChars: g(/reasoningChars=(\d+)/) !== null ? Number(g(/reasoningChars=(\d+)/)) : null,
        maxTokens: g(/maxTokens=(\d+)/) !== null ? Number(g(/maxTokens=(\d+)/)) : null,
        usage,
        reasoningTokens: usage && usage.completion_tokens_details
          ? Number(usage.completion_tokens_details.reasoning_tokens) : null,
      };
    }
    rec.pass1Diag = diagParse(line(genLog, /mood: pass1 diag [^\n]*/));
    rec.pass2Diags = (genLog.match(/llm: pass2 diag [^\n]*/g) || []).map(diagParse);
    rec.pass2Diag = rec.pass2Diags.length ? rec.pass2Diags[rec.pass2Diags.length - 1] : null;
    console.log('  diag: pass1 contentChars=' + (rec.pass1Diag && rec.pass1Diag.contentChars)
      + ' reasoningTokens=' + (rec.pass1Diag && rec.pass1Diag.reasoningTokens)
      + ' | pass2 contentChars=' + (rec.pass2Diag && rec.pass2Diag.contentChars)
      + ' reasoningTokens=' + (rec.pass2Diag && rec.pass2Diag.reasoningTokens)
      + '（' + rec.pass2Diags.length + ' 条 diag）');
    check(nPass1 === 1 && nPass2 === 1 && nRetry === 0,
      'G-' + tag + '-b 恰好 2 请求（Pass1×1 + Pass2×1，无换模型/质量/重新分析重试）',
      'pass1=' + nPass1 + ' pass2=' + nPass2 + ' retry=' + nRetry);
    check(/music: panel pause/.test(genLog),
      'G-' + tag + '-c 生成期间音乐已暂停（m31 缓解，避开 fallback 5XX 崩溃）', line(genLog, /music: panel pause.*/));

    const t0 = logMs(genLog, /mood: pass1 asking/);
    const t1 = logMs(genLog, /llm: asking/);
    const t2 = logMs(genLog, /probe: done status=/);
    rec.pass1Ms = t0 !== null && t1 !== null ? t1 - t0 : null;
    rec.pass2Ms = t1 !== null && t2 !== null ? t2 - t1 : null;
    const tokM = genLog.match(/mood: pass1 [^\n]*tokens=(\d+)\/(\d+)/);
    const tokL = genLog.match(/core: err llm: [^\n]*tokens=(\d+)\/(\d+)/);
    rec.pass1Tokens = tokM ? { prompt: +tokM[1], completion: +tokM[2] } : null;
    rec.pass2Tokens = tokL ? { prompt: +tokL[1], completion: +tokL[2] } : null;
    console.log('  耗时: pass1≈' + rec.pass1Ms + 'ms pass2≈' + rec.pass2Ms + 'ms; tokens: '
      + JSON.stringify(rec.pass1Tokens) + ' / ' + JSON.stringify(rec.pass2Tokens));

    const entry = entryOf(song.id);
    rec.mood = entry ? entry.mood : null;
    check(!!entry && moodShapeOk(entry.mood) === '' && entry.moodAt > 0,
      'G-' + tag + '-d 画像落进沙箱库条目（形状合格 + moodAt）',
      entry ? (entry.mood.label + ' source=' + entry.mood.source + ' arousal=' + entry.mood.arousal
        + ' sections=' + entry.mood.sections.length) : 'no entry');
    if (!entry) continue;
    const file = path.join(lyricRoot, entry.file);
    const script = read(file);
    rec.scriptBytes = sizeOf(file);
    rec.scriptChars = script.length;
    rec.scriptFile = entry.file;
    rec.style = entry.style;
    // 第七步：改用 palette-match（接受等价 rgb()/rgba() 写法，仍逐通道比对画像真色值，判据未放宽）。
    const paletteHit = paletteHits(entry.mood.palette, script);
    const intensityHit = (entry.mood.sections || []).filter((s) => {
      const v = String(s.intensity);
      return script.includes(v) || script.includes(v.replace(/^0/, ''));
    });
    check(/\/\/ MOOD:/.test(script) && paletteHit.length >= 1 && intensityHit.length >= 1,
      'G-' + tag + '-e 产物 // MOOD: 头 + ≥1 palette 色值 + ≥1 sections 强度数字（v1 半自动判据）',
      line(script, /\/\/ MOOD:.*/) + ' | palette命中=' + paletteHit.join(',')
        + ' | intensity命中=' + intensityHit.map((s) => s.intensity).join(','));
    check(String(entry.style || '').length > 0,
      'G-' + tag + '-f // MOOD: 头进库条目 style（生成后列表直接可见）', entry.style);

    // ---- 主歌 vs 副歌截图（零 LLM 请求；绑定档自动应用）----
    const shots = pickShots(entry.mood);
    rec.shots = shots;
    console.log('  截图点: 主歌 ' + shots.verse.name + ' intensity=' + shots.verse.intensity
      + ' @' + shots.verse.posMs + 'ms / 副歌 ' + shots.chorus.name + ' intensity=' + shots.chorus.intensity
      + ' @' + shots.chorus.posMs + 'ms');
    const stats = {};
    for (const which of ['verse', 'chorus']) {
      const png = path.join(out, 'real-' + tag + '-' + which + '.png');
      let shotLog = '';
      for (let attempt = 1; attempt <= 2; attempt++) {
        writeIni();   // 同上：lyric_layer 归零，绑定档由 SyncLyricLibrary 按歌重新应用
        const seekDrive = driveFor('m29-seek.js', { __M29_SEEK_MS: shots[which].posMs });
        shotLog = await run('real-shot-' + tag + '-' + which + (attempt > 1 ? '-retry' : ''),
          music.concat(['--eval-file', seekDrive, '--lyric-shot', win(png), '--seconds', '16']), 16);
        allLogs.push(shotLog);
        if (fs.existsSync(png) && !/music: failed/.test(shotLog)) break;
        console.log('note: ' + tag + '-' + which + ' 截图跑第 ' + attempt + ' 次不理想（png='
          + fs.existsSync(png) + ', music failed=' + /music: failed/.test(shotLog) + '），重试一次（零 token）');
        fs.rmSync(png, { force: true });
      }
      check(fs.existsSync(png) && /probe: m29 seek positionMs=/.test(shotLog)
        && /\(bound wy:/.test(shotLog) && !/llm: asking|mood: pass1 asking/.test(shotLog)
        && !/music: failed/.test(shotLog),
        'G-' + tag + '-g-' + which + ' 截图跑：seek 到位 + 绑定档应用 + 零 LLM 请求 + 播放无 failed',
        line(shotLog, /probe: m29 seek.*/) + ' | ' + line(shotLog, /library:.*bound.*/));
      if (!fs.existsSync(png)) { stats[which] = null; continue; }
      stats[which] = frameStats(png);
      stats[which].fileFull = png;
      rec[which] = { posMs: shots[which].posMs, intensity: shots[which].intensity, ...stats[which], fileFull: undefined };
      console.log('  ' + which + ': ink=' + stats[which].ink + ' (' + (100 * stats[which].rInk).toFixed(3)
        + '%) mean=' + stats[which].mean.toFixed(2) + ' var=' + stats[which].variance.toFixed(1)
        + ' histN=' + stats[which].histN);
    }
    if (stats.verse && stats.chorus) {
      const ratio = stats.verse.ink ? stats.chorus.ink / stats.verse.ink : Infinity;
      rec.inkRatio = ratio;
      check(stats.chorus.ink >= stats.verse.ink * 1.25 && stats.chorus.ink - stats.verse.ink >= 200,
        'G-' + tag + '-h 副歌画面强度明显更高：ink 像素 ≥1.25 倍且差 ≥200（跑前定死阈值）',
        'verse=' + stats.verse.ink + ' chorus=' + stats.chorus.ink + ' ratio=' + ratio.toFixed(2));
      const diff = frameDiff(stats.verse, stats.chorus);
      rec.frameDiff = diff;
      check(diff >= 0.005,
        'G-' + tag + '-i 两截图整帧可测量地不同（通道差>24 像素 ≥0.5%）',
        (100 * diff).toFixed(2) + '%');
      check(stats.chorus.mean > stats.verse.mean || stats.chorus.variance > stats.verse.variance * 1.2,
        'G-' + tag + '-j 均值/方差至少一项副歌更高（v1 像素均值/方差比较）',
        'mean ' + stats.verse.mean.toFixed(2) + '->' + stats.chorus.mean.toFixed(2)
          + ' var ' + stats.verse.variance.toFixed(1) + '->' + stats.chorus.variance.toFixed(1));
    }
  }

  // ---- H 跨首：悲/燃色相直方图距离（v1：两张截图色相分布必须不同）----
  const ran = summary.songs.find((s) => s.tag === 'ran');
  const bei = summary.songs.find((s) => s.tag === 'bei');
  if (ran && ran.chorus && bei && bei.chorus) {
    const dist = hueL1(ran.chorus, bei.chorus);
    summary.totals.hueL1 = dist;
    check(dist >= 0.3,
      'H1 悲/燃副歌截图色相直方图 L1 距离 ≥0.3（跑前定死阈值）', dist.toFixed(3));
  } else {
    check(false, 'H1 悲/燃色相直方图距离（缺截图，无法比较）');
  }

  // ---- H2 画像层跨首色相（v1 §6.6「色相差 >60°」的执行断言；主色[0]与强调色[1]都核）----
  if (ran && ran.mood && bei && bei.mood
      && Array.isArray(ran.mood.palette) && Array.isArray(bei.mood.palette)) {
    const diffs = [0, 1, 2].map((i) => hueDiff(ran.mood.palette[i], bei.mood.palette[i]));
    summary.totals.paletteHueDiffs = diffs.map((d) => +d.toFixed(1));
    summary.totals.paletteHues = {
      ran: ran.mood.palette.map((c) => +hueOf(c).toFixed(1)),
      bei: bei.mood.palette.map((c) => +hueOf(c).toFixed(1)),
    };
    check(diffs[0] >= 60 && diffs[1] >= 60,
      'H2 跨首画像 palette 色相差 ≥60°（主色[0]与强调色[1]都核；环形差，判据一字未动）',
      '[0]' + diffs[0].toFixed(1) + '° [1]' + diffs[1].toFixed(1) + '° [2]' + diffs[2].toFixed(1) + '°');
  } else {
    check(false, 'H2 跨首画像 palette 色相差（缺画像，无法比较）');
  }

  // ---- H3 画像 arousal：悲/燃差 >0.4（v1 §6.6 判据一字未动；收尾第三步补执行断言，
  //      上两轮只在报告里手算 0.46/0.36。与 run.mjs B5a 同一公式同一阈值。）----
  if (ran && ran.mood && bei && bei.mood
      && typeof ran.mood.arousal === 'number' && typeof bei.mood.arousal === 'number') {
    const diff = Math.abs(ran.mood.arousal - bei.mood.arousal);
    summary.totals.arousalDiff = +diff.toFixed(2);
    summary.totals.arousals = { ran: ran.mood.arousal, bei: bei.mood.arousal };
    check(diff > 0.4,
      'H3 悲/燃画像 arousal 差 >0.4（v1 §6.6 判据一字未动，模型逐轮波动如实记）',
      '燃=' + ran.mood.arousal + ' 悲=' + bei.mood.arousal + ' 差=' + diff.toFixed(2));
  } else {
    check(false, 'H3 悲/燃 arousal 差（缺画像，无法比较）');
  }

  // ---- B 预算：本轮真请求合计 ≤5（4 验证 + 1 质量重试余量），账本与日志逐发对账 ----
  // （收尾第四步口径：李先生已批上限 5；计数口径照第三步那套——重试发每条日志计 1，
  //  账本 used 与日志总数必须相等。）
  const all = allLogs.join('\n');
  const totalPass1 = countOf(all, /mood: pass1 asking/g);
  const totalPass2 = countOf(all, /llm: asking/g);
  const totalQuality = countOf(all, /llm: quality retry /g);
  const totalModelRetry = countOf(all, /llm: retry /g);
  const totalActual = totalPass1 + totalPass2 + totalQuality + totalModelRetry;
  const budgetNow = readBudget();
  summary.totals.requests = totalActual;
  summary.totals.requestBreakdown = { pass1: totalPass1, pass2: totalPass2, qualityRetry: totalQuality, modelRetry: totalModelRetry };
  summary.budget.usedAtEnd = budgetNow.used;
  check(budgetNow.used <= STEP4_CAP && totalActual === budgetNow.used - budgetAtStart,
    'B1 逐发计数：本轮真请求合计 ≤' + STEP4_CAP + '（4 验证 + 1 质量重试余量），账本与日志一致',
    '本套件 pass1=' + totalPass1 + ' pass2=' + totalPass2 + ' 质量重试=' + totalQuality
    + ' 换模型=' + totalModelRetry + '；本轮累计 ' + budgetNow.used + '/' + STEP4_CAP
    + (summary.budget.stoppedBefore ? '（预算闸停在 ' + summary.budget.stoppedBefore + ' 前）' : ''));
  check(!/llm: retry |llm: quality retry/.test(all),
    'B2 全程无换模型/质量重试（预算未被意外扩大）');
  check(!/sk-[A-Za-z0-9]{8}/.test(all) && !/Bearer /.test(all),
    'B3 日志无 key（硬断言；magpie 免 key 通道本就不发密钥）', all.length + ' chars scanned');
  fs.writeFileSync(path.join(out, 'real-summary.json'), JSON.stringify(summary, null, 2), 'utf8');
  console.log('\nsummary 已写 ' + path.join(out, 'real-summary.json'));
}

// ---------------------------------------------------------------- 执行 + 收尾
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
  await stopSidecars();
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
check(sha(jsonPath) === jsonHashBefore, 'Z2 用户 llm.json 逐字节原样（active=magpie 双档案，真生成走沙箱档案）');
check(sha(iniPath) === iniHashBefore, 'Z3 ini 逐字节原样（无 llm_mood_pass/llm_magpie_retry 等测试值残留）');
check(DB_FILES.map(sha).every((h, i) => h === dbHashBefore[i]), 'Z4 用户 core.db/-shm/-wal 逐字节原样');
check(userDbSchema() === userSchemaBefore && !!userSchemaBefore,
  'Z5 用户库既有表 schema 不变（实测 9 张：原 8 + audio_analysis）',
  userDbTableCount() + ' tables');
check(userAudioRowCount() === userAudioRowsBefore,
  'Z6 audio_analysis 行数前后一致', userAudioRowsBefore + '->' + userAudioRowCount());
const lyricAfter = lyricInventory(lyricRoot);
check(JSON.stringify(lyricAfter) === JSON.stringify(lyricBefore),
  'Z7 用户 lyric\\ 逐文件 sha256+大小+mtime 原位（6 份文件零污染，真生成产物全在沙箱）',
  Object.keys(lyricBefore).join(','));
check(JSON.stringify(lxInventory(lxRoot)) === lxBefore && lxCacheCopiesOk(),
  'Z8 lx\\ 原位（排除程序自有 .cache 运行时目录；缓存副本与源脚本逐字节一致）');
check(!userInstanceRunning(), 'Z9 无残留 penguin-wall 进程');
if (!restoreOk) {
  failures++; failed.push('shield 还原失败（db 或 llm 文件）');
  console.log('FAIL shield 还原失败（原件仍在 tests/out/shield-parked/，下轮启动自动归位或人工拷回）');
}

console.log('\n' + (failures === 0 && !fatalError ? 'ALL PASS' : (failures + (fatalError ? 1 : 0)) + ' FAILURE(S)')
  + '  (' + (checks - failures) + '/' + checks + ' assertions)');
if (failed.length) console.log('failed: ' + failed.join(' | '));
process.exit(failures === 0 && !fatalError ? 0 : 1);