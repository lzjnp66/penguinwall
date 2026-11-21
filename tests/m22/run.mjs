// M22 C1 · 边车真跑验收：音频分析 + 缓存（不起 GUI、不打网络音源、不碰用户数据）。
//
// 手法：起真边车（部署副本 <deploy>/core/index.mjs，node 直跑），--db/--cache/--lx-folder/--ini
// 全部指向本套 out/sandbox/ 下的沙箱，音轨是 makeClickTrack 现造的本地 WAV（v1 §5.8 合成点击轨，
// 避开 §4.5 第 8 条的网络流 5XX 崩溃路径）。断言：
//   A. POST /v1/audio/analyse → analyzing → 轮询 GET /v1/audio/analysis 到 ready，
//      frames/fps/bands/version/data 形状（§4.4 契约）、峰值/节拍在 0.5s 网格上；
//   B. 缓存复用（第二次 POST 直接 ready）、fps 作废重析（30→25 与 force）、schema 含 fps 列；
//   C. 无 ffmpeg：只记 'audio: no ffmpeg, beat layer only'，POST 回 {ok:false,error:'ffmpeg 不在'}，不崩；
//   D. audio_reactive=0 / --no-audio：不分析、连 audio_analysis 表都不建，日志说清；
//   E. 现场完整性：llm-keys.dat 只 stat（284）、llm.json/ini 哈希不变、用户 core.db 既有表
//      逐条不变且无 audio_analysis（C1 沙箱验证，不往用户库建表）、lx/lyric/ini.bak 原位、无残留进程。
//
// 前置：先 build.cmd（边车靠 build 拷到部署目录）；ffmpeg（PENGUIN_FFMPEG）。不需要网络/GUI/音源脚本。
// 跑法：node tests/m22/run.mjs   （约 30 秒；产物在 tests/m22/out/，gitignored）
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import {
  deploy, ffmpeg, nodeExe, iniPath, dataDir, llmKeysPath, llmJsonPath,
  lxRoot, lyricRoot, outDir, sizeOf,
} from '../lib/env.mjs';
import { makeClickTrack } from '../lib/make-media.mjs';

const out = outDir(import.meta.url);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (file) => (fs.existsSync(file)
  ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : '(absent)');

let failures = 0;
let checks = 0;
const check = (ok, label, extra) => {
  checks++;
  if (!ok) failures++;
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? '   [' + String(extra).slice(0, 260) + ']' : ''));
};

// ---------------------------------------------------------------- 前置与现场快照（只 stat/哈希）
const sidecarScript = deploy + '/core/index.mjs';
if (!fs.existsSync(deploy + '/core/audio.mjs') || !fs.existsSync(sidecarScript)) {
  console.error('前置缺失：部署副本没有 core/audio.mjs——先跑 build.cmd（BUILD OK + DEPLOYED）。');
  process.exit(2);
}
if (!fs.existsSync(ffmpeg)) {
  console.error('前置缺失：ffmpeg（' + ffmpeg + '）——设 PENGUIN_FFMPEG=<含 bin/ 的目录>。');
  process.exit(2);
}

const keysBefore = sizeOf(llmKeysPath);
const jsonHashBefore = sha(llmJsonPath);
const iniHashBefore = sha(iniPath);
const inventory = (dir) => {
  if (!fs.existsSync(dir)) return {};
  const map = {};
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isFile()) map[name] = st.size + '@' + st.mtimeMs;
  }
  return map;
};
const lxBefore = inventory(lxRoot);
const lyricBefore = inventory(lyricRoot);
const baksBefore = inventory(dataDir);
const userDb = dataDir + '/core.db';
function userDbSchema() {
  if (!fs.existsSync(userDb)) return null;
  const db = new DatabaseSync(userDb, { readOnly: true });
  try {
    return db.prepare("select name, sql from sqlite_master where type='table' order by name").all()
      .map((r) => r.name + '|' + r.sql).join('\n');
  } finally { db.close(); }
}
const userSchemaBefore = userDbSchema();
const userAudioRowsBefore = (() => {
  if (!fs.existsSync(userDb)) return 0;
  const db = new DatabaseSync(userDb, { readOnly: true });
  try {
    const t = db.prepare("select name from sqlite_master where type='table' and name='audio_analysis'").all();
    return t.length ? Number(db.prepare('select count(*) c from audio_analysis').get().c) : 0;
  } finally { db.close(); }
})();
console.log('scene: llm-keys.dat=' + keysBefore + 'B (只 stat), llm.json/ini 已哈希, 用户 core.db schema 已快照');

// ---------------------------------------------------------------- 沙箱与边车启动器
const sandboxRoot = path.join(out, 'sandbox');
fs.rmSync(sandboxRoot, { recursive: true, force: true });
const TOKEN = 'm22-acceptance-token';
const children = [];

async function startSidecar(name, { iniText, extraArgs = [] } = {}) {
  const dir = path.join(sandboxRoot, name);
  fs.mkdirSync(path.join(dir, 'lx'), { recursive: true });
  if (iniText !== undefined) fs.writeFileSync(path.join(dir, 'penguin-wall.ini'), iniText);
  const conn = path.join(dir, 'core-connection.json');
  const args = [sidecarScript,
    '--token', TOKEN, '--file', conn,
    '--db', path.join(dir, 'core.db'),
    '--cache', path.join(dir, 'cache'),
    '--lx-folder', path.join(dir, 'lx'),
    '--ini', path.join(dir, 'penguin-wall.ini'),
    '--ffmpeg', ffmpeg].concat(extraArgs);   // extraArgs 里的 --ffmpeg 覆盖（parseArgs 后者胜）
  const child = spawn(nodeExe, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  children.push(child);
  const logs = [];
  const logFile = path.join(dir, 'sidecar.log');
  const sink = fs.createWriteStream(logFile);
  const collect = (chunk) => {
    sink.write(chunk);
    for (const line of chunk.toString('utf8').split(/\r?\n/)) if (line) logs.push(line);
  };
  child.stdout.on('data', collect);
  child.stderr.on('data', collect);
  child.on('exit', () => sink.end());
  // 等 connection 文件出现（边车原子写入 {port,token,pid}）
  let port = 0;
  for (let i = 0; i < 150 && !port; i++) {
    await wait(100);
    if (child.exitCode !== null) break;
    try { port = JSON.parse(fs.readFileSync(conn, 'utf8')).port; } catch { /* not yet */ }
  }
  if (!port) throw new Error(name + ': sidecar did not come up\n' + logs.join('\n'));
  const base = 'http://127.0.0.1:' + port;
  const call = async (method, route, body) => {
    const res = await fetch(base + route, {
      method,
      headers: { 'x-penguin-token': TOKEN, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
  };
  const stop = async () => {
    if (child.exitCode !== null || child.signalCode !== null) return;
    const exited = new Promise((r) => child.once('exit', r));
    child.kill();
    await Promise.race([exited, wait(5000)]);
  };
  return { name, dir, logs, call, stop, child };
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

const wav = makeClickTrack(path.join(out, 'media'));
console.log('fixture: ' + wav + ' (' + sizeOf(wav) + ' bytes, ffmpeg 现造，不入库)');
const KEY = 'local:click';
const analyseBody = (fps, force) => ({ trackKey: KEY, url: wav, durationMs: 30000, fps, ...(force ? { force: true } : {}) });

let main = null;
let noff = null;
let off = null;
let offcli = null;
try {
  // ---------------------------------------------------------------- A. 主边车：分析 → ready → 形状
  console.log('\n---- A) 真边车：POST analyse → 轮询 GET analysis 到 ready ----');
  main = await startSidecar('main');   // 无 ini：默认开（v1 §5.1）
  const health = await main.call('GET', '/v1/health');
  check(health.json.ok === true, 'A0 边车 health ok', 'port up, pid=' + health.json.pid);

  const first = await main.call('POST', '/v1/audio/analyse', analyseBody(30));
  check(first.json.ok === true && first.json.status === 'analyzing',
    'A1 首次 POST analyse fps=30 → {ok:true,status:"analyzing"}', JSON.stringify(first.json));
  const during = await main.call('GET', '/v1/audio/analysis?track=' + KEY);
  check(['analyzing', 'ready'].includes(during.json.status) && during.json.ready === (during.json.status === 'ready'),
    'A2 分析期间 GET → analyzing（快机器可能已 ready）', JSON.stringify({ status: during.json.status, ready: during.json.ready }));

  const a = await pollReady(main, KEY);
  check(a.ready === true && a.status === 'ready', 'A3 轮询到 ready', JSON.stringify({ ready: a.ready, status: a.status }));
  check(a.fps === 30 && a.bands === 8 && a.version === 1,
    'A4 fps=30 bands=8 version=1（§4.4 形状）', JSON.stringify({ fps: a.fps, bands: a.bands, version: a.version }));
  const data = Buffer.from(a.data || '', 'base64');
  check(a.frames === 900 && data.length === 9000,
    'A5 frames=900（30s×30fps），data base64 解码 = frames×10 字节', 'frames=' + a.frames + ' bytes=' + data.length);
  let inRange = true;
  for (const b of data) if (b < 0 || b > 255) inRange = false;
  const beats = [];
  for (let f = 0; f < a.frames; f++) if (data[f * 10 + 9]) beats.push(f * 1000 / 30);
  const onGrid = beats.every((t) => Math.abs(t - Math.round(t / 500) * 500) <= 1000 / 30 + 1e-9);
  check(inRange && beats.length >= 50 && onGrid,
    'A6 字节全在 0..255，节拍 ≥50 个且都落在 0.5s 网格 ±1 帧', 'beats=' + beats.length + ' bpm=' + a.bpm);
  check(main.logs.some((m) => m.includes('audio: analysis ready ' + KEY + ' 900 frames (8 bands')),
    'A7 日志 audio: analysis ready … 900 frames (8 bands…)',
    main.logs.find((m) => m.includes('analysis ready')));

  // ---------------------------------------------------------------- B. 缓存复用 + fps 作废重析
  console.log('\n---- B) 缓存复用 / fps 作废重析 / force / schema ----');
  const second = await main.call('POST', '/v1/audio/analyse', analyseBody(30));
  check(second.json.ok === true && second.json.status === 'ready',
    'B1 同 track 同 fps 第二次 POST → 直接 ready（缓存命中）', JSON.stringify(second.json));
  check(main.logs.some((m) => m.includes('audio: cache hit ' + KEY + ' (30 fps, 900 frames)')),
    'B2 日志 audio: cache hit', main.logs.find((m) => m.includes('cache hit')));

  const reFps = await main.call('POST', '/v1/audio/analyse', analyseBody(25));
  check(reFps.json.status === 'analyzing',
    'B3 fps 30→25：缓存作废重析（§4.4）', JSON.stringify(reFps.json));
  check(main.logs.some((m) => m.includes('audio: cache fps 30 != clock 25, re-analysing ' + KEY)),
    'B4 日志 audio: cache fps 30 != clock 25, re-analysing',
    main.logs.find((m) => m.includes('cache fps')));
  const a25 = await pollReady(main, KEY);
  check(a25.ready === true && a25.fps === 25 && a25.frames === 750,
    'B5 重析后 fps=25 frames=750', JSON.stringify({ fps: a25.fps, frames: a25.frames }));

  const forced = await main.call('POST', '/v1/audio/analyse', analyseBody(25, true));
  check(forced.json.status === 'analyzing', 'B6 force:true 同 fps 也重析', JSON.stringify(forced.json));
  check((await pollReady(main, KEY)).ready === true, 'B7 force 重析到 ready');

  const idle = await main.call('GET', '/v1/audio/analysis?track=wy:never');
  check(idle.json.ready === false && idle.json.status === 'idle'
    && 'frames' in idle.json && 'fps' in idle.json && 'bands' in idle.json && 'version' in idle.json && 'data' in idle.json,
    'B8 未知 track → ready:false status:idle，字段齐全', JSON.stringify(idle.json));
  const badPost = await main.call('POST', '/v1/audio/analyse', { url: wav, durationMs: 30000, fps: 30 });
  check(badPost.json.ok === false, 'B9 缺 trackKey → ok:false', JSON.stringify(badPost.json));
  const noTrack = await main.call('GET', '/v1/audio/analysis');
  check(noTrack.status === 400, 'B10 GET 不带 track → 400', 'http ' + noTrack.status);
  const live = await main.call('POST', '/v1/audio/analyse', { trackKey: 'wy:live', url: 'http://127.0.0.1:1/x', durationMs: 0, fps: 30 });
  check(live.json.ok === false && main.logs.some((m) => m.includes('audio: unknown duration wy:live, beat layer only')),
    'B11 未知时长 → 退节拍层并留日志', JSON.stringify(live.json));

  const db = new DatabaseSync(path.join(main.dir, 'core.db'), { readOnly: true });
  const cols = db.prepare('pragma table_info(audio_analysis)').all().map((c) => c.name + ':' + c.type.toLowerCase() + (c.notnull ? ':nn' : ''));
  const row = db.prepare('select fps, bands, version, length(frames) as len from audio_analysis where track_key = ?').get(KEY);
  db.close();
  check(cols.some((c) => c.startsWith('fps:integer:nn')) && cols.includes('track_key:text')
    && cols.some((c) => c.startsWith('file_sha256:text')) && cols.some((c) => c.startsWith('file_mtime:integer')),
    'B12 schema：fps integer not null + sha256/mtime 指纹列', cols.join(', '));
  check(Number(row.fps) === 25 && Number(row.bands) === 8 && Number(row.version) === 1,
    'B13 缓存行 fps=25 bands=8 version=1', JSON.stringify(row));

  // ---------------------------------------------------------------- C. 无 ffmpeg：降级不报错
  console.log('\n---- C) 无 ffmpeg：只记日志，不崩 ----');
  noff = await startSidecar('noff', { extraArgs: ['--ffmpeg', path.join(sandboxRoot, 'nope.exe')] });
  check(noff.logs.includes('audio: no ffmpeg, beat layer only'),
    'C1 启动日志原文 audio: no ffmpeg, beat layer only', noff.logs.find((m) => m.includes('no ffmpeg')));
  const nf = await noff.call('POST', '/v1/audio/analyse', analyseBody(30));
  check(nf.status === 200 && nf.json.ok === false && nf.json.error === 'ffmpeg 不在',
    'C2 POST → HTTP 200 {ok:false,error:"ffmpeg 不在"}（不是 5XX）', JSON.stringify(nf.json));
  const nfa = await noff.call('GET', '/v1/audio/analysis?track=' + KEY);
  check(nfa.json.ready === false && nfa.json.status === 'unavailable',
    'C3 GET → ready:false status:unavailable', JSON.stringify(nfa.json));
  check((await noff.call('GET', '/v1/health')).json.ok === true, 'C4 边车没有崩（health 仍 ok）');

  // ---------------------------------------------------------------- D. 开关：不分析、不建表
  console.log('\n---- D) audio_reactive=0 / --no-audio：不分析、不建表 ----');
  off = await startSidecar('off', { iniText: 'audio_reactive=0\r\n' });
  const offPost = await off.call('POST', '/v1/audio/analyse', analyseBody(30));
  check(offPost.json.ok === false && offPost.json.status === 'off',
    'D1 audio_reactive=0：POST → ok:false status:off', JSON.stringify(offPost.json));
  check(off.logs.some((m) => m.includes('audio: off (audio_reactive=0), beat layer only')),
    'D2 日志 audio: off (audio_reactive=0), beat layer only', off.logs.find((m) => m.includes('audio: off')));
  let dbOff = new DatabaseSync(path.join(off.dir, 'core.db'), { readOnly: true });
  let t = dbOff.prepare("select name from sqlite_master where type='table' and name='audio_analysis'").all();
  dbOff.close();
  check(t.length === 0, 'D3 audio_reactive=0 连 audio_analysis 表都没建');

  offcli = await startSidecar('offcli', { extraArgs: ['--no-audio'] });
  const cliPost = await offcli.call('POST', '/v1/audio/analyse', analyseBody(30));
  check(cliPost.json.ok === false && cliPost.json.status === 'off',
    'D4 --no-audio：POST → ok:false status:off', JSON.stringify(cliPost.json));
  check(offcli.logs.some((m) => m.includes('audio: off (--no-audio), analysis and beat layer disabled')),
    'D5 日志 audio: off (--no-audio), analysis and beat layer disabled（v1 §5.8：连节拍层也关）',
    offcli.logs.find((m) => m.includes('audio: off')));
  dbOff = new DatabaseSync(path.join(offcli.dir, 'core.db'), { readOnly: true });
  t = dbOff.prepare("select name from sqlite_master where type='table' and name='audio_analysis'").all();
  dbOff.close();
  check(t.length === 0, 'D6 --no-audio 也没建表');
} catch (error) {
  check(false, '套件异常中断', (error && error.stack) || error);
} finally {
  for (const car of [main, noff, off, offcli]) {
    if (car) { try { await car.stop(); } catch { /* already gone */ } }
  }
}

// ---------------------------------------------------------------- E. 现场完整性
console.log('\n---- E) 现场完整性（用户数据零触碰） ----');
const keysAfter = sizeOf(llmKeysPath);
check(keysBefore === 284 && keysAfter === 284, 'E1 llm-keys.dat 284→284（只 stat，不读内容）', keysBefore + '→' + keysAfter);
check(sha(llmJsonPath) === jsonHashBefore, 'E2 用户 llm.json 逐字节原样（active=magpie 双档案不动）');
check(sha(iniPath) === iniHashBefore, 'E3 用户 ini 逐字节原样（无 audio_reactive/clock_hz 等测试值写入）');
const userSchemaAfter = userDbSchema();
check(userSchemaBefore === userSchemaAfter, 'E4 用户 core.db 既有表逐条不变（只读快照对比）');
// audio_analysis 由程序自己写：表可以在（C1 交付轮 m25 回归建出空表；C2 落地后真放歌
// 会写入合法缓存行，如 wy:347230）——测试数据绝不行：判据核「本套件前后行数不变」。
function userAudioRowCount() {
  if (!fs.existsSync(userDb)) return 0;
  const db = new DatabaseSync(userDb, { readOnly: true });
  try {
    const t = db.prepare("select name from sqlite_master where type='table' and name='audio_analysis'").all();
    return t.length ? Number(db.prepare('select count(*) c from audio_analysis').get().c) : 0;
  } finally { db.close(); }
}
const userAudioRows = userAudioRowCount();
check(userAudioRows === userAudioRowsBefore,
  'E5 用户 core.db 分析行数前后不变（C1 全在沙箱库，不往用户库写一行）',
  userAudioRowsBefore + '→' + userAudioRows);
check(JSON.stringify(inventory(lxRoot)) === JSON.stringify(lxBefore)
  && JSON.stringify(inventory(lyricRoot)) === JSON.stringify(lyricBefore),
  'E6 lx\\ / lyric\\ 原位原样');
const baksAfter = inventory(dataDir);
const bakNames = (m) => Object.keys(m).filter((n) => n.startsWith('penguin-wall.ini.bak-')).sort().join(',');
check(bakNames(baksBefore) === bakNames(baksAfter), 'E7 data\\ini.bak-* 原样（不删不读）', bakNames(baksAfter));
const alive = children.filter((c) => c.exitCode === null && c.signalCode === null);
check(alive.length === 0, 'E8 自起的边车全部已关（无残留进程）', 'spawned=' + children.length + ' alive=' + alive.length);

console.log('\n' + (failures === 0 ? 'ALL PASS' : 'FAILED') + ' (' + (checks - failures) + '/' + checks + ')');
process.exit(failures === 0 ? 0 : 1);