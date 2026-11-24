// M29 C1+C2 · Pass 1 画像 + Pass 2 带画像生成验收（docs/upgrade-plan.md §2.9，权威 v1 §6.6 行 712–776）。
//
// 手法照 m24：假 OpenAI 接口（127.0.0.1）+ 沙箱真边车（B 组）+ 真 exe GUI 驱动（R 组，部署副本）。
// 本脚本不打真网关、不跑真生成——零 token。真生成（悲/燃两首、4 请求、主副歌像素断言）
// 在 run-real.mjs（烧 token，单独 opt-in，成本口径见 tests/README.md）。
//
// C2 追加判据：Pass 2 的 user message 含 palette/sections/motifs/label 四字段（B9/R2/R3）；
//   「情绪 → 视觉」对照表与 Pass 2 规则进外置模板（S9/B9c）；// MOOD: 头与 palette 色值、
//   sections 强度数字落进产物（B9d/R2f）；没有/不合格画像不注入（B10）；其余照 C1。
//
// 判据（C1 口径）：
//   S 静态：mood.mjs/api 路由/内核开关与命令/库字段/面板三件事接线逐项断言。
//   B 真边车：画像字段形状与取值范围（valence/arousal 归一、palette 合法、sections 单调、
//     motifs 非空）；坏 JSON -> 启发式且日志原文 mood: fallback heuristic、只发一次不重试；
//     没音频按歌词估且写明依据、有音频喂真摘要不编数字；燃/悲两档 arousal 差 >0.4、色相差 >60°；
//     /v1/llm/animation 单段行为不变；日志无 key（硬断言）。
//   R 真程序：llm_mood_pass=0 只发一次请求（硬断言请求计数）；开着时两段（2000+16000）、
//     画像落进 library.json 条目；再生成复用缓存只发一次；面板三件事（显示/手改/重新分析）
//     真程序驱动；D11 优先级不破坏（绑定/歌名档不受影响）；程序日志无 key（硬断言）。
//   Z 现场完整性：llm-keys.dat 284->284（只 stat）、llm.json/ini/core.db* 逐字节、
//     用户库 9 张表 schema 不变（原 8 + audio_analysis）、audio_analysis 行数口径、lyric\ 6 份原位、lx\ 原位、无残留进程。
//
// 前置：先 build.cmd（BUILD OK + DEPLOYED）；ffmpeg（PENGUIN_FFMPEG，B 组音频摘要用）；
//       R 组要部署 lx\ 音源脚本 + 网络（--music-lx wy:347230 取词，与 m16b/m24 同路）。
// 跑法：node tests/m29/run.mjs        （约 6 分钟；产物在 tests/m29/out/，gitignored）
//       node tests/m29/run.mjs --dry  （只静态检查，不动用户目录、不起程序）
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, execFileSync, execSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { shieldIni, shieldLlm, shieldDataBaks, shieldDb } from '../lib/ini.mjs';
import {
  exe, deploy, iniPath, dataDir, lxRoot, lyricRoot, ffmpeg,
  llmKeysPath as llmKeys, llmJsonPath as jsonPath,
  suiteDir, outDir, sizeOf, nodeExe,
} from '../lib/env.mjs';
import { makeStyleTrack } from '../lib/make-media.mjs';
import { validateMood, MOOD_MAX_TOKENS } from '../../core/mood.mjs';

const root = suiteDir(import.meta.url);
const repoRoot = path.resolve(root, '..', '..');
const out = outDir(import.meta.url);
const backup = path.join(root, 'backup');   // 任务口径：用户 lyric\ 挪进 tests/m29/backup/ 再原样放回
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

// 测试密钥/令牌一律纯 ASCII 字面量（脱敏机制会把非 ASCII 改坏 -> ByteString 错）。
const KEY_B = '{{API_KEY_9c1e7a2b}}';
const KEY_R = '{{API_KEY_4d8f2e6a}}';
const TOKEN = '{{TOKEN_7b3a9c1e}}';

// ---------------------------------------------------------------- fixture
// GOOD：四个契约标记齐全 + rAF 循环（与 m24/core 单测同一份口径）。
const GOOD = [
  '// STYLE: m29 fake acceptance renderer',
  '// penguin.lyric/1',
  'var doc = null, position = 0;',
  'window.penguinLyric = { setDoc: function (d) { doc = d; }, setClock: function (p) { position = p; },',
  '  position: function () { return position; }, hasDoc: function () { return !!doc; } };',
  "window.addEventListener('message', function (e) {",
  "  if (e.data && e.data.type === 'penguin-clock') position = e.data.positionMs;",
  "  if (e.data && e.data.type === 'penguin-lyric') doc = e.data.doc;",
  '});',
  'var last = 0;',
  'function loop(now) {',
  "  if (now - last >= 1000) { last = now; window.chrome.webview.postMessage({ type: 'penguin-ack', positionMs: position, seen: 0, version: 'penguin.lyric/1' }); }",
  '  requestAnimationFrame(loop);',
  '}',
  'requestAnimationFrame(loop);',
].join('\n');

// 合格画像（形状照任务口径；v1 §6.6 的 labelEn/bpm/avoid 一并带上）。
const MOOD = {
  label: '燃', labelEn: 'driving', valence: 0.62, arousal: 0.88, bpm: 132,
  palette: ['#0b1d3a', '#3fa9f5', '#ffd166'],
  sections: [
    { name: '主歌', start: 0, end: 42, intensity: 0.35 },
    { name: '副歌', start: 42, end: 128, intensity: 0.95 },
  ],
  motifs: [{ keyword: '海阔天空', visual: '横向速度线 + 云层推进' }],
  avoid: ['满屏随机粒子', '彩虹渐变'],
  basis: '假模型 fixture：按歌词与音频摘要判断（验收用，不是真分析）',
};
const MOOD_BAD = (() => { const m = JSON.parse(JSON.stringify(MOOD)); delete m.sections; return m; })();

const LYRICS = {
  schema: 'lyra.lyric.v1', offsetMs: 0,
  lines: [
    { text: '第一句测试歌词', start: 0, end: 3, words: [{ text: '第一句测试歌词', start: 0, end: 3 }] },
    { text: '第二句测试歌词', start: 3, end: 6, words: [{ text: '第二句测试歌词', start: 3, end: 6 }] },
  ],
};

/** 画像形状与取值范围（B/R 组共用）：valence/arousal 归一、palette 合法、sections 单调、motifs 非空。 */
function moodShapeOk(m) {
  if (!m || typeof m !== 'object') return 'not an object';
  if (typeof m.label !== 'string' || !m.label.trim()) return 'label empty';
  for (const k of ['valence', 'arousal']) {
    if (!(typeof m[k] === 'number' && m[k] >= 0 && m[k] <= 1)) return k + ' out of [0,1]: ' + m[k];
  }
  if (!Array.isArray(m.palette) || m.palette.length !== 3) return 'palette not 3';
  if (m.palette.some((c) => !/^#[0-9a-f]{6}$/i.test(String(c)))) return 'palette hex invalid';
  if (!Array.isArray(m.sections) || !m.sections.length) return 'sections empty';
  let prevEnd = -1;
  for (const s of m.sections) {
    if (!(s.start >= 0 && s.end > s.start)) return 'section start<end violated';
    if (!(s.intensity >= 0 && s.intensity <= 1)) return 'intensity out of [0,1]';
    if (s.start < prevEnd) return 'sections not monotonic';
    prevEnd = s.end;
  }
  if (!Array.isArray(m.motifs) || !m.motifs.length) return 'motifs empty';
  return '';
}

// ---------------------------------------------------------------- 跑前核验
function userInstanceRunning() {
  try {
    const text = execSync('tasklist /FI "IMAGENAME eq penguin-wall.exe" /NH', { encoding: 'utf8' });
    return /penguin-wall\.exe/i.test(text);
  } catch (error) { return false; }
}
function preflight() {
  if (!fs.existsSync(exe)) throw new Fatal('找不到 ' + exe + '（先 build.cmd 部署 M29 C1）');
  if (!fs.existsSync(deploy + '/core/mood.mjs'))
    throw new Fatal('部署副本没有 core/mood.mjs——先 build.cmd');
  if (!/\/v1\/llm\/mood/.test(read(deploy + '/core/api.mjs')))
    throw new Fatal('部署副本 core/api.mjs 没有 /v1/llm/mood 路由——先 build.cmd');
  if (!read(deploy + '/assets/prompts/lyric-animation.md').includes('# 情绪画像（Pass 2，可选）'))
    throw new Fatal('部署副本外置模板没有 Pass 2 段（C2）——先 build.cmd');
  if (!fs.existsSync(ffmpeg)) throw new Fatal('缺 ffmpeg（' + ffmpeg + '）——设 PENGUIN_FFMPEG');
}

const dry = process.argv.includes('--dry');
if (dry) {
  console.log('DRY：只做静态检查，不动用户目录、不起程序。');
  try { preflight(); } catch (e) { console.log('note: ' + e.message); }
  execFileSync(process.execPath, ['--check', path.join(root, 'run.mjs')], { stdio: 'inherit' });
  console.log('计划：S 静态接线（含 C2 对照表/注入链路）-> B 沙箱边车（形状/回落/依据/真摘要/单段不变/无 key'
    + ' + C2 四字段注入/对照表/MOOD 产物）-> R 真程序（单段计数/两段/复用/面板三件事/D11/无 key'
    + ' + C2 链路注入与 MOOD 落盘）-> Z 现场完整性');
  process.exit(0);
}
// 遗留后台测试链在跑就先轮询等它排空（单实例互斥会挡新验收）；等不到也不杀用户进程。
for (let i = 0; i < 120 && userInstanceRunning(); i++) {
  if (i === 0) console.log('note: 检测到 penguin-wall.exe 在跑，轮询等它排空（最多 120s，不杀用户进程）...');
  await wait(1000);
}
if (userInstanceRunning()) {
  console.error('penguin-wall.exe 仍在运行（用户自己的实例？）：请托盘退出后再跑，绝不杀用户进程。');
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
console.log('scene: llm-keys.dat=' + keysBefore + 'B (只 stat), llm.json/ini/core.db* 已哈希, 用户库 schema 已快照');

// ---------------------------------------------------------------- 隔离
const ini = shieldIni();
const llmShield = shieldLlm();
const userBaks = shieldDataBaks(path.join(out, 'user-baks'));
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
// core.db 字节盾用 lib 挪盘版（tests/lib/ini.mjs shieldDb，2026-11-23 换掉本地内存版）：
// 原件 rename 进 tests/out/shield-parked/ 全程在盘上，进程被杀也丢不了；建盾时
// restoreShieldOrphans() 自动归位上轮遗留。本地「读进内存再删」副本是 11-22 事故根因，已删。
const lyricShield = shieldDir(lyricRoot, 'lyric');
const dbShield = shieldDb();
const cacheShield = shieldDir(path.join(dataDir, 'cache'), 'cache');

// ---------------------------------------------------------------- 假 OpenAI 接口
function fakeServer(reply) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const entry = {
        method: req.method, url: req.url, auth: req.headers.authorization,
        body: text ? JSON.parse(text) : null,
      };
      seen.push(entry);
      const answer = reply(entry, seen.length);
      res.writeHead(answer.status || 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(answer.json));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({
      url: 'http://127.0.0.1:' + server.address().port,
      seen,
      close: () => new Promise((done) => server.close(done)),
    }));
  });
}
const chatAnswer = (content) => ({
  json: {
    model: 'm29-fake-model',
    choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 400, completion_tokens: 150 },
  },
});
const chatCalls = (fake) => fake.seen.filter((one) => /\/chat\/completions$/.test(one.url));

// ---- C2：假模型照画像写脚本（证明注入的数据真的能被模型用上，不是只进了提示词）----
const MOOD_MARKER = '已确认的情绪设定（情绪画像 JSON，必须遵守）：\n';
/** 从 Pass 2 的 user message 里取回注入的画像 JSON（没有注入回 null）。 */
function moodInUser(content) {
  const at = String(content || '').indexOf(MOOD_MARKER);
  if (at < 0) return null;
  try { return JSON.parse(String(content).slice(at + MOOD_MARKER.length).split('\n')[0]); }
  catch (e) { return null; }
}
/** 照画像产出一份合格脚本：// MOOD: 头 + palette 色值 + sections 强度数字 + 契约 body。 */
function moodScript(m) {
  return [
    '// MOOD: ' + m.label + (Number(m.bpm) > 0 ? ' · ' + m.bpm + ' BPM' : '') + ' · 副歌加强',
    'var PALETTE = ' + JSON.stringify(m.palette) + ';',
    'var SECTIONS = ' + JSON.stringify(m.sections) + ';',
    GOOD.split('\n').slice(1).join('\n'),   // 去掉 // STYLE: 首行，契约 body 原样
  ].join('\n');
}
/** R2/R3/R4 的假模型：max_tokens=MOOD_MAX_TOKENS(2000) 是 Pass 1（回画像），其余是 Pass 2（照注入的画像回脚本）。 */
const twoPassReply = (entry) => {
  if (entry.body && entry.body.max_tokens === MOOD_MAX_TOKENS) return chatAnswer(JSON.stringify(MOOD));
  const m = entry.body && entry.body.messages && moodInUser(entry.body.messages[1].content);
  return chatAnswer(m ? moodScript(m) : GOOD);
};

// ---------------------------------------------------------------- 沙箱真边车（m24 壳子，三条坑都避开）
const sidecarScript = deploy + '/core/index.mjs';
const sidecars = [];
async function startSidecar(name, iniText) {
  const dir = path.join(out, 'sidecar', name);
  // 坑 1：沙箱目录每次全新——强杀留下的陈旧 conn 指向死端口，目录本身先清掉。
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(path.join(dir, 'lx'), { recursive: true });
  if (iniText !== undefined) fs.writeFileSync(path.join(dir, 'penguin-wall.ini'), iniText);
  const conn = path.join(dir, 'core-connection.json');
  const args = [sidecarScript, '--token', TOKEN, '--file', conn,
    '--db', path.join(dir, 'core.db'), '--cache', path.join(dir, 'cache'),
    '--lx-folder', path.join(dir, 'lx'), '--ini', path.join(dir, 'penguin-wall.ini'),
    '--ffmpeg', ffmpeg];
  // 坑 3：stdin 全程 'pipe' 且不 end——core/index.mjs 靠 EOF 自退；收尾才 end 让它正常退。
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
      // 坑 2：只认自己这次 spawn 的 conn（pid 相等），陈旧文件不算数。
      if (c.pid === child.pid) port = c.port;
    } catch { /* not yet */ }
  }
  if (!port) throw new Fatal(name + ': 边车没起来\n' + logs.join('\n'));
  const base = 'http://127.0.0.1:' + port;
  const call = async (method, route, body) => {
    const res = await fetch(base + route, {
      method, headers: { 'x-penguin-token': TOKEN, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
  };
  return { name, dir, logs, call };
}
function moodBody(fake, overrides) {
  return Object.assign({
    base: fake.url + '/v1', key: KEY_B, model: 'm29-fake-model',
    song: { name: '测试歌', singer: '测试歌手' },
    lyrics: LYRICS, timeoutMs: 8000,
  }, overrides);
}
function genBody(fake, overrides) {
  return Object.assign({
    base: fake.url + '/v1', key: KEY_B, model: 'm29-fake-model',
    lyrics: LYRICS, reference: GOOD, referenceName: 'm29-good.js', hint: '',
    timeoutMs: 8000, clockHz: 30,
  }, overrides);
}

// ---------------------------------------------------------------- 真程序跑（m16b/m24 壳子）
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
    folders: win(wall), ffmpeg_path: win(ffmpeg),
    // R 组软关音频：不请求分析（Pass 1 走「没有音频数据」按歌词估，B4 已覆盖就绪摘要），
    // 也避开网络歌曲下载分析的不确定性与 §4.5 第 8 条的流媒体路径。
    audio_reactive: '0', lyric_library: '1',
  };
  const map = Object.assign(base, overrides);
  fs.writeFileSync(iniPath, Object.keys(map).map((k) => k + '=' + map[k]).join('\r\n') + '\r\n', 'utf8');
}
const wall = path.join(out, 'wall');
fs.mkdirSync(wall, { recursive: true });
fs.writeFileSync(path.join(wall, 'm29-wall.html'),
  '<!doctype html><meta charset="utf-8"><title>m29 wall</title><body style="background:#101418"></body>\n');
const MUSIC = ['--music-lx', 'wy:347230:320k', '--music-volume', '0'];
function driveFor(driveFile, fakeUrl) {
  const f = path.join(out, 'm29-drive-' + path.basename(driveFile) + '-'
    + (fakeUrl ? path.basename(fakeUrl.replace(/[:/]/g, '_')) : 'nofake') + '.js');
  const prefix = fakeUrl
    ? 'window.__M29_BASE = ' + JSON.stringify(fakeUrl + '/v1') + ';\n'
      + 'window.__M29_KEY = ' + JSON.stringify(KEY_R) + ';\n'
    : '';
  fs.writeFileSync(f, prefix + read(path.join(root, driveFile)), 'utf8');
  return f;
}
const indexPath = path.join(lyricRoot, 'library.json');
function libEntries() {
  if (!fs.existsSync(indexPath)) return [];
  try { return JSON.parse(fs.readFileSync(indexPath, 'utf8')).entries || []; } catch (e) { return []; }
}
function hueOf(hex) {
  const r = parseInt(hex.slice(1, 3), 16) / 255, g = parseInt(hex.slice(3, 5), 16) / 255, b = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(r, g, b), min = Math.min(r, g, b), d = max - min;
  if (d === 0) return 0;
  let h = max === r ? ((g - b) / d) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
}

// ---------------------------------------------------------------- 主流程
let fatalError = null;
async function main() {
  preflight();

  // ================================================================ S 静态定档
  console.log('\n---- S) 静态：C1 接线逐项断言 ----');
  check(sha(deploy + '/core/mood.mjs') === sha(path.join(repoRoot, 'core/mood.mjs')),
    'S1 部署副本 core/mood.mjs 与仓库逐字节一致');
  check(read(path.join(repoRoot, 'core/api.mjs')).includes("case '/v1/llm/mood'")
    && read(path.join(repoRoot, 'core/index.mjs')).includes('createMood({ log, audio })'),
    'S2 边车路由 /v1/llm/mood + index 装配 createMood');
  const mainSrc = read(path.join(repoRoot, 'src/MainWindow.cs'));
  check(mainSrc.includes('GetBool("llm_mood_pass", true)') && mainSrc.includes('Core.GenerateMood(')
    && mainSrc.includes('case "libraryMoodSet"') && mainSrc.includes('case "libraryMoodReanalyse"'),
    'S3 内核读 llm_mood_pass（默认开）+ GenerateMood + 手改/重新分析两命令');
  const libSrc = read(path.join(repoRoot, 'src/LyricLibrary.cs'));
  check(libSrc.includes('public Dictionary<string, object> Mood;') && libSrc.includes('public long MoodAt;')
    && libSrc.includes('SanitizeMood') && libSrc.includes('map["mood"] = entry.Mood;'),
    'S4 库条目 mood/moodAt 字段 + 序列化 + SanitizeMood 收口');
  check(read(path.join(repoRoot, 'src/Core.cs')).includes('LlmPost("/v1/llm/mood"'),
    'S5 Core.GenerateMood 走 /v1/llm/mood（与 animation 同一超时口径）');
  const uiSrc = read(path.join(repoRoot, 'ui/app.js'));
  check(uiSrc.includes('libraryMoodSet') && uiSrc.includes('libraryMoodReanalyse')
    && uiSrc.includes('lyb-flag mood') && uiSrc.includes('buildMoodEdit')
    && read(path.join(repoRoot, 'ui/style.css')).includes('.lyb-flag.mood'),
    'S6 面板三件事接线（徽标显示/手改表单/重新分析按钮）+ CSS');
  check(mainSrc.includes('FindSongEntry') && mainSrc.includes('mood: reuse cached profile')
    && mainSrc.includes('mood: profile attached to'),
    'S7 缓存复用 + 画像随条目落定的日志语义在位');
  const productFiles = ['core/mood.mjs', 'core/api.mjs', 'core/index.mjs', 'src/MainWindow.cs',
    'src/LyricLibrary.cs', 'src/Core.cs', 'ui/app.js', 'ui/style.css'];
  const redactionMarker = '{{' + 'SECRET';   // 拼出来，避免把脱敏占位符字面量写进代码
  check(productFiles.every((f) => !read(path.join(repoRoot, f)).includes(redactionMarker)),
    'S8 产品文件无脱敏占位符字面量（开关名以 v1 §6.6 核实的 llm_mood_pass 为准）');

  // ---- C2 静态：Pass 2 注入接线 + 外置模板对照表 ----
  const tpl = read(path.join(repoRoot, 'assets/prompts/lyric-animation.md'));
  check(tpl.includes('# 情绪画像（Pass 2，可选）') && tpl.includes('已确认的设定，必须遵守')
    && ['色彩只用 palette', 'arousal', 'intensity', 'doc.lines[].start', '视觉母题', 'avoid']
      .every((s) => tpl.includes(s)),
    'S9 外置模板有 Pass 2 段（v1 §6.6 五条要求措辞）');
  check(['悲', '静', '甜', '怅', '燃', '躁'].every((label) => tpl.includes('| ' + label + ' |'))
    && tpl.includes('粒子密度') && tpl.includes('下限提示')
    && tpl.includes('最终以 palette/sections/motifs 为准') && tpl.includes('不要复述情绪分析'),
    'S10 对照表六行照 v1 §6.6 形状（情绪/色温/幅度/速度/排版/粒子密度 + 下限提示语义）');
  check(tpl.includes('// MOOD:') && read(path.join(repoRoot, 'core/llm.mjs')).includes('export function moodPromptBlock')
    && mainSrc.includes('request["mood"] = _pendingMood;')
    && mainSrc.includes('mood: pass2 with profile')
    && read(path.join(repoRoot, 'src/LyricLibrary.cs')).includes('// MOOD:'),
    'S11 // MOOD: 头链路：模板要求 + 边车注入 + 内核随请求带画像 + 库 ReadStyleLine 认头');

  // ================================================================ B 沙箱真边车
  console.log('\n---- B) 真边车 + 假模型：形状 / 启发式回落 / 依据 / 真摘要 / 单段不变 / 无 key ----');
  const car = await startSidecar('main');

  // B1 合格画像：形状与取值范围 + max_tokens=MOOD_MAX_TOKENS + 恰好一次
  const fake1 = await fakeServer(() => chatAnswer(JSON.stringify(MOOD)));
  const b1 = await car.call('POST', '/v1/llm/mood', moodBody(fake1));
  check(b1.status === 200 && b1.json.ok === true && b1.json.source === 'pass1' && b1.json.fallback === false,
    'B1a Pass 1 合格 JSON -> 200 source=pass1', 'status=' + b1.status);
  const m1 = b1.json.mood || {};
  check(m1.valence === 0.62 && m1.arousal === 0.88,
    'B1b valence/arousal 归一取值原样（0–1）', m1.valence + '/' + m1.arousal);
  check(Array.isArray(m1.palette) && m1.palette.length === 3
    && m1.palette.every((c) => /^#[0-9a-f]{6}$/.test(c)),
    'B1c palette 三色且色值合法', JSON.stringify(m1.palette));
  check(Array.isArray(m1.sections) && m1.sections.length === 2
    && m1.sections[0].start === 0 && m1.sections[0].end === 42 && m1.sections[1].start === 42
    && m1.sections.every((s) => s.intensity >= 0 && s.intensity <= 1),
    'B1d sections 时间单调（相接不重叠）且 intensity 有界');
  check(Array.isArray(m1.motifs) && m1.motifs.length >= 1 && m1.motifs[0].keyword === '海阔天空',
    'B1e motifs 非空', JSON.stringify(m1.motifs));
  const calls1 = chatCalls(fake1);
  check(calls1.length === 1 && calls1[0].body.max_tokens === MOOD_MAX_TOKENS,
    'B1f 恰好一次请求且 max_tokens=2000（600 截断修复后口径，证据见 mood.mjs）', 'calls=' + calls1.length);
  check(calls1[0].auth === 'Bearer ' + KEY_B, 'B1g 假模型真收到了 key（日志无 key 才有意义）');
  await fake1.close();

  // B2 坏 JSON（缺 sections）-> 启发式 + 日志原文 + 不重试
  const fake2 = await fakeServer(() => chatAnswer(JSON.stringify(MOOD_BAD)));
  const b2 = await car.call('POST', '/v1/llm/mood', moodBody(fake2));
  check(b2.status === 200 && b2.json.source === 'heuristic' && b2.json.fallback === true,
    'B2a 坏 JSON（缺 sections）退启发式', 'source=' + b2.json.source);
  check(car.logs.includes('mood: fallback heuristic'),
    'B2b 日志原文 mood: fallback heuristic', line(car.logs.join('\n'), /mood: fallback.*/));
  check(chatCalls(fake2).length === 1, 'B2c Pass 1 失败不重试：恰好一次请求', 'calls=' + chatCalls(fake2).length);
  check(moodShapeOk(b2.json.mood) === '' && validateMood(b2.json.mood) !== null,
    'B2d 启发式产物过同一道形状校验', moodShapeOk(b2.json.mood) || 'ok');
  await fake2.close();

  // B3 没音频：按歌词估且写明依据（用坏回复逼出启发式，依据必须是歌词口径）
  const fake3 = await fakeServer(() => chatAnswer('这不是 JSON'));
  const b3 = await car.call('POST', '/v1/llm/mood', moodBody(fake3, { trackKey: 'file:never-analysed-m29' }));
  const user3 = chatCalls(fake3)[0].body.messages[1].content;
  check(user3.includes('这次没有音频数据') && !user3.includes('BPM≈'),
    'B3a 没就绪不编数字（user 整段降级说明，无 BPM）');
  check(b3.json.source === 'heuristic' && String(b3.json.mood.basis || '').includes('没有音频数据')
    && String(b3.json.mood.basis || '').includes('按歌词估') && b3.json.mood.bpm === undefined,
    'B3b 启发式按歌词估且 basis 写明依据（不编 BPM）', String(b3.json.mood.basis).slice(0, 100));
  await fake3.close();

  // B4/B5 音频就绪：真摘要进 Pass 1；燃/悲两档启发式差异（v1 §6.6 半自动判据）
  const mediaDir = path.join(out, 'media');
  const wavLively = makeStyleTrack(mediaDir, 'm29-lively', { bpm: 140, profile: 'lively', seconds: 30 });
  const wavCalm = makeStyleTrack(mediaDir, 'm29-calm', { bpm: 60, profile: 'calm', seconds: 30 });
  async function analyseTrack(wav) {
    const trackKey = 'file:' + wav;
    await car.call('POST', '/v1/audio/analyse', { trackKey, url: wav, durationMs: 30000, fps: 30 });
    for (let i = 0; i < 600; i++) {
      const got = await car.call('GET', '/v1/audio/analysis?track=' + encodeURIComponent(trackKey));
      if (got.json.status !== 'analyzing') return { trackKey, analysis: got.json };
      await wait(100);
    }
    return { trackKey, analysis: null };
  }
  const lively = await analyseTrack(wavLively);
  const calm = await analyseTrack(wavCalm);
  if (lively.analysis && lively.analysis.ready === true && calm.analysis && calm.analysis.ready === true) {
    const fake4 = await fakeServer(() => chatAnswer(JSON.stringify(MOOD)));
    await car.call('POST', '/v1/llm/mood', moodBody(fake4, { trackKey: lively.trackKey }));
    const user4 = chatCalls(fake4)[0].body.messages[1].content;
    check(user4.includes('BPM≈' + lively.analysis.bpm) && user4.includes('能量包络') && user4.includes('节拍密度'),
      'B4a 就绪分析喂真摘要（BPM 用分析真值，不编数字）', 'bpm=' + lively.analysis.bpm);
    await fake4.close();
    const fake4b = await fakeServer(() => chatAnswer('坏 JSON'));
    const b4b = await car.call('POST', '/v1/llm/mood', moodBody(fake4b, { trackKey: lively.trackKey }));
    check(b4b.json.source === 'heuristic'
      && String(b4b.json.mood.basis || '').includes('BPM≈' + lively.analysis.bpm)
      && b4b.json.mood.bpm === lively.analysis.bpm,
      'B4b 回落启发式也用真 BPM（依据里是真值）', 'bpm=' + b4b.json.mood.bpm);
    await fake4b.close();
    const fake5a = await fakeServer(() => chatAnswer('坏 JSON'));
    const fake5b = await fakeServer(() => chatAnswer('坏 JSON'));
    const hLively = (await car.call('POST', '/v1/llm/mood', moodBody(fake5a, { trackKey: lively.trackKey }))).json.mood;
    const hCalm = (await car.call('POST', '/v1/llm/mood', moodBody(fake5b, { trackKey: calm.trackKey }))).json.mood;
    check(hLively.arousal - hCalm.arousal > 0.4,
      'B5a 燃/悲两档 arousal 差 >0.4（v1 §6.6 半自动判据）',
      hLively.arousal + ' - ' + hCalm.arousal + ' = ' + (hLively.arousal - hCalm.arousal).toFixed(2));
    const diff = Math.abs(hueOf(hLively.palette[1]) - hueOf(hCalm.palette[1]));
    const hueDiff = Math.min(diff, 360 - diff);
    check(hueDiff > 60, 'B5b 两档 palette 色相差 >60°', hueDiff.toFixed(0) + '° (' + hLively.label + '/' + hCalm.label + ')');
    await fake5a.close();
    await fake5b.close();
  } else {
    skip('B4a-B5b 音频就绪摘要与两档差异', '分析没就绪（lively=' + (lively.analysis && lively.analysis.status)
      + ', calm=' + (calm.analysis && calm.analysis.status) + '）');
  }

  // B6 /v1/llm/animation 单段行为不变（M24 基线；Pass 2 带画像属 C2）
  const fake6 = await fakeServer(() => chatAnswer(GOOD));
  const b6 = await car.call('POST', '/v1/llm/animation', genBody(fake6));
  check(chatCalls(fake6).length === 1 && b6.json.ok === true && b6.json.promptVersion === 'animation-v2',
    'B6 animation 路由仍单段一次请求（M24 行为不破坏）', 'calls=' + chatCalls(fake6).length);
  await fake6.close();

  // B7 没 key：前置错误 502、零请求（人话）
  const fake7 = await fakeServer(() => chatAnswer(JSON.stringify(MOOD)));
  const b7 = await car.call('POST', '/v1/llm/mood', moodBody(fake7, { key: '' }));
  check(b7.status === 502 && /没有 API Key/.test(b7.json.error) && chatCalls(fake7).length === 0,
    'B7 没 key 直接拒（502 人话，零请求）', String(b7.json.error).slice(0, 60));
  await fake7.close();

  // B8 日志无 key（硬断言）
  const allLogs = car.logs.join('\n');
  check(!allLogs.includes(KEY_B) && !/sk-/.test(allLogs),
    'B8 边车日志无 key（硬断言）', allLogs.length + ' chars scanned');

  // ---- C2：B9 Pass 2 带画像（四字段注入 + 对照表 + // MOOD: 头与色值/强度落产物）----
  const fake9 = await fakeServer((entry) => {
    const m = moodInUser(entry.body && entry.body.messages && entry.body.messages[1].content);
    return chatAnswer(m ? moodScript(m) : GOOD);
  });
  const b9 = await car.call('POST', '/v1/llm/animation', genBody(fake9, { mood: MOOD }));
  const calls9 = chatCalls(fake9);
  const user9 = calls9[0] && calls9[0].body.messages[1].content;
  const system9 = calls9[0] && calls9[0].body.messages[0].content;
  check(calls9.length === 1 && b9.status === 200 && b9.json.ok === true,
    'B9a 给了画像的 animation 仍恰好一次请求（Pass 1 不在边车侧重跑）', 'calls=' + calls9.length);
  check(['palette', 'sections', 'motifs', 'label'].every((f) => user9.includes(f))
    && user9.includes(JSON.stringify(MOOD)) && user9.includes('已确认的情绪设定') && user9.includes('必须遵守'),
    'B9b Pass 2 user message 含 palette/sections/motifs/label 四字段（画像 JSON 原样）',
    user9.length + ' chars');
  check(user9.includes('色彩只用 palette') && user9.includes('禁止彩虹渐变')
    && user9.includes('doc.lines[].start') && user9.includes('视觉母题')
    && user9.includes('满屏随机粒子、彩虹渐变') && user9.includes('// MOOD: 燃 · 132 BPM · 副歌加强'),
    'B9c Pass 2 五条要求 + // MOOD: 头要求照 v1 §6.6 进 user message');
  check(['悲', '静', '甜', '怅', '燃', '躁'].every((l) => system9.includes('| ' + l + ' |'))
    && system9.includes('粒子密度') && system9.includes('下限提示') && system9.includes('// MOOD:'),
    'B9d 渲染后的 system（外置模板）带六行对照表与 // MOOD: 规则');
  const script9 = String(b9.json.script || '');
  check(script9.split('\n')[0] === '// MOOD: 燃 · 132 BPM · 副歌加强'
    && MOOD.palette.every((c) => script9.includes(c))
    && script9.includes('0.95') && script9.includes('0.35'),
    'B9e 产物首行 // MOOD: 头 + palette 三色值 + sections 强度数字真用上（假模型照画像写）',
    script9.split('\n')[0]);
  await fake9.close();

  // B10 没有/不合格画像：注入整段不出现（M24 单段行为原样）
  const fake10 = await fakeServer(() => chatAnswer(GOOD));
  await car.call('POST', '/v1/llm/animation', genBody(fake10));
  const badMood = JSON.parse(JSON.stringify(MOOD)); delete badMood.sections;
  await car.call('POST', '/v1/llm/animation', genBody(fake10, { mood: badMood }));
  const calls10 = chatCalls(fake10);
  check(calls10.length === 2 && calls10.every((c) => !c.body.messages[1].content.includes('已确认的情绪设定')),
    'B10 没画像/缺 sections 的画像都不注入（M24 行为不破坏）', 'calls=' + calls10.length);
  await fake10.close();

  // ================================================================ R 真程序（部署 exe + 假网关）
  console.log('\n---- R) 真程序：单段计数 / 两段 / 复用 / 面板三件事 / D11 / 无 key ----');
  const rLogs = [];

  // R1 llm_mood_pass=0：只发一次请求（硬断言），条目无画像
  writeIni({ llm_mood_pass: '0' });
  const fakeR1 = await fakeServer(() => chatAnswer(GOOD));
  const logR1 = await run('r1', MUSIC.concat(['--eval-file', driveFor('m29-drive.js', fakeR1.url), '--seconds', '40']), 40);
  rLogs.push(logR1);
  const callsR1 = chatCalls(fakeR1);
  check(callsR1.length === 1, 'R1a llm_mood_pass=0 只发一次请求（硬断言请求计数）', 'calls=' + callsR1.length);
  const entryR1 = libEntries()[0];
  check(!!entryR1 && (entryR1.mood === null || entryR1.mood === undefined),
    'R1b 单段模式条目不带画像', entryR1 && JSON.stringify(entryR1.mood));
  check(!/mood: pass1 asking/.test(logR1) && /probe: done status=已换上|probe: done status=已存进动画库/.test(logR1),
    'R1c 无 Pass 1 日志且生成成功（M24 行为原样）', line(logR1, /probe: done .*/));
  await fakeR1.close();

  // R2 llm_mood_pass=1：两段（2000 + 16000），画像落进 library.json 条目
  writeIni({ llm_mood_pass: '1' });
  const fakeR2 = await fakeServer(twoPassReply);
  const logR2 = await run('r2', MUSIC.concat(['--eval-file', driveFor('m29-drive.js', fakeR2.url), '--seconds', '45']), 45);
  rLogs.push(logR2);
  const callsR2 = chatCalls(fakeR2);
  check(callsR2.length === 2, 'R2a 开着且无缓存：恰好两次请求（Pass 1 + Pass 2）', 'calls=' + callsR2.length);
  check(callsR2.length === 2 && callsR2[0].body.max_tokens === MOOD_MAX_TOKENS && callsR2[1].body.max_tokens === 16000,
    'R2b 第一发 max_tokens=2000（画像），第二发 16000（脚本，M29 收尾第三步 8000 截断修复）',
    callsR2.map((c) => c.body.max_tokens).join(','));
  const entryR2 = libEntries()[0];
  check(!!entryR2 && moodShapeOk(entryR2.mood) === '' && entryR2.mood.label === '燃'
    && entryR2.mood.source === 'pass1' && entryR2.moodAt > 0,
    'R2c 画像落进 library.json 条目（形状合格 + source=pass1 + moodAt）',
    entryR2 && moodShapeOk(entryR2.mood) || 'ok');
  check(/mood: pass1 done source=pass1 label=燃/.test(logR2) && /mood: profile attached to/.test(logR2)
    && /mood: pass2 with profile \(label=燃\)/.test(logR2),
    'R2d 程序日志 pass1 done + pass2 with profile + profile attached', line(logR2, /mood: pass2 .*/));
  check(!!entryR2 && fs.existsSync(path.join(lyricRoot, entryR2.file))
    && read(path.join(lyricRoot, entryR2.file)).includes('penguinLyric'),
    'R2e 脚本真落盘（画像只是元数据，不影响产物）', entryR2 && entryR2.file);
  // ---- C2：真程序链路的四字段注入与 // MOOD: 产物 ----
  const userR2 = callsR2.length === 2 ? callsR2[1].body.messages[1].content : '';
  check(['palette', 'sections', 'motifs', 'label'].every((f) => userR2.includes(f))
    && userR2.includes('已确认的情绪设定') && userR2.includes('"#3fa9f5"') && userR2.includes('0.95'),
    'R2f Pass 2 user message 含 palette/sections/motifs/label 四字段（真程序链路，画像来自 Pass 1）',
    userR2.length + ' chars');
  const fileR2 = entryR2 ? read(path.join(lyricRoot, entryR2.file)) : '';
  check(fileR2.includes('// MOOD: 燃 · 132 BPM · 副歌加强')
    && MOOD.palette.every((c) => fileR2.includes(c)) && fileR2.includes('0.95') && fileR2.includes('0.35'),
    'R2g 产物含 // MOOD: 头 + palette 色值 + sections 强度数字（假模型照注入画像写）',
    line(fileR2, /\/\/ MOOD:.*/));
  check(!!entryR2 && String(entryR2.style || '').includes('燃 · 132 BPM'),
    'R2h // MOOD: 头进库条目 style（ReadStyleLine 认头，列表直接可见）', entryR2 && entryR2.style);
  const moodAtR2 = entryR2 ? entryR2.moodAt : 0;
  await fakeR2.close();

  // R3 再生成默认复用画像：只发一次（Pass 2），moodAt 不变
  writeIni({ llm_mood_pass: '1' });
  const fakeR3 = await fakeServer(twoPassReply);
  const logR3 = await run('r3', MUSIC.concat(['--eval-file', driveFor('m29-drive.js', fakeR3.url), '--seconds', '40']), 40);
  rLogs.push(logR3);
  const callsR3 = chatCalls(fakeR3);
  check(callsR3.length === 1 && callsR3[0].body.max_tokens === 16000,
    'R3a 有缓存再生成只发一次（复用画像，不重跑 Pass 1）', 'calls=' + callsR3.length);
  check(/mood: reuse cached profile/.test(logR3),
    'R3b 复用日志 mood: reuse cached profile', line(logR3, /mood: reuse .*/));
  const entryR3 = libEntries()[0];
  check(!!entryR3 && entryR3.moodAt === moodAtR2 && entryR3.mood && entryR3.mood.label === '燃',
    'R3c 画像原样（moodAt 不变）', moodAtR2 + ' -> ' + (entryR3 && entryR3.moodAt));
  const userR3 = callsR3.length === 1 ? callsR3[0].body.messages[1].content : '';
  check(['palette', 'sections', 'motifs', 'label'].every((f) => userR3.includes(f))
    && userR3.includes('已确认的情绪设定'),
    'R3d 复用缓存的画像照样注入 Pass 2（四字段齐全，不重跑 Pass 1）', userR3.length + ' chars');
  await fakeR3.close();

  // R4 面板三件事：显示 / 手改 / 重新分析（真程序驱动）
  writeIni({ llm_mood_pass: '1' });
  const fakeR4 = await fakeServer(twoPassReply);
  const logR4 = await run('r4', MUSIC.concat(['--eval-file', driveFor('m29-panel-drive.js', fakeR4.url), '--seconds', '75']), 75);
  rLogs.push(logR4);
  check(/probe: mood-show ok/.test(logR4),
    'R4a 面板可显示（详情含 label/色板/依据）', line(logR4, /probe: mood-show .*/));
  check(/probe: mood-edit done/.test(logR4) && /library: mood edited for .*label=手改测试/.test(logR4),
    'R4b 面板可手改（DOM 见「手改测试」+ 内核落库日志）', line(logR4, /library: mood edited .*/));
  const callsR4 = chatCalls(fakeR4);
  check(/probe: mood-reanalyse done/.test(logR4) && /mood: reanalyse asking/.test(logR4)
    && /library: mood reanalysed for/.test(logR4)
    && callsR4.length === 1 && callsR4[0].body.max_tokens === MOOD_MAX_TOKENS,
    'R4c 面板可重新分析（重跑 Pass 1 恰好一发 2000，DOM 回到模型画像）',
    'calls=' + callsR4.length + ' ' + line(logR4, /mood: reanalyse asking .*/));
  const entryR4 = libEntries()[0];
  check(!!entryR4 && entryR4.mood && entryR4.mood.label === '燃' && entryR4.mood.source === 'pass1'
    && entryR4.mood.valence === 0.62 && entryR4.moodAt > moodAtR2,
    'R4d 重新分析后画像落库（label 回到模型值、moodAt 更新）',
    entryR4 && entryR4.mood.label + '/' + entryR4.mood.source + '/' + entryR4.moodAt);
  await fakeR4.close();

  // R5 D11 优先级：绑定/歌名档不受画像功能影响（种子库 + 观察驱动，零生成）
  const seedEntry = libEntries()[0];
  if (!seedEntry) throw new Fatal('R5 需要前面跑出来的库条目做种子');
  const seedMood = seedEntry.mood;
  function seedLibrary(titleOnly) {
    const bound = JSON.parse(JSON.stringify(seedEntry));
    bound.id = 'lq_m29_bound'; bound.file = 'm29-bound.js';
    bound.mood = Object.assign({}, seedMood, { label: titleOnly ? '歌名档' : '绑定档' });
    bound.moodAt = 111;
    if (titleOnly) bound.trackKeys = [];   // 去掉精确绑定 -> 落到歌名档
    const def = JSON.parse(JSON.stringify(seedEntry));
    def.id = 'lq_m29_default'; def.file = 'm29-default.js';
    def.songTitle = '别的歌'; def.titleKey = '别的歌'; def.trackKeys = [];
    def.mood = Object.assign({}, seedMood, { label: '默认档' });
    def.moodAt = 222;
    fs.writeFileSync(path.join(lyricRoot, 'm29-bound.js'), GOOD, 'utf8');
    fs.writeFileSync(path.join(lyricRoot, 'm29-default.js'), GOOD, 'utf8');
    fs.writeFileSync(indexPath, JSON.stringify({ version: 1, defaultId: 'lq_m29_default', entries: [bound, def] }), 'utf8');
    return { bound, def };
  }
  // R5a 绑定档（writeIni 重置 lyric_layer，避免上一跑应用过的层泄漏进初始层）
  writeIni({});
  seedLibrary(false);
  const logR5a = await run('r5a', MUSIC.concat(['--eval-file', driveFor('m29-d11-drive.js', null), '--seconds', '35']), 35);
  rLogs.push(logR5a);
  const afterR5a = libEntries();
  check(/\(bound wy:347230\)/.test(logR5a) && /probe: d11 head=.*按绑定/.test(logR5a)
    && /probe: d11 mood=绑定档/.test(logR5a),
    'R5a1 绑定档优先（日志 bound + 面板「按绑定」+ 徽标「绑定档」）', line(logR5a, /probe: d11 head=.*/));
  check(!/llm: asking/.test(logR5a) && !/mood: pass1 asking/.test(logR5a)
    && afterR5a.find((e) => e.id === 'lq_m29_default').mood.label === '默认档'
    && afterR5a.find((e) => e.id === 'lq_m29_bound').mood.label === '绑定档',
    'R5a2 播放不触发生成/画像改写（默认档画像原样，D11 不破坏）');
  // R5b 歌名档
  writeIni({});
  seedLibrary(true);
  const logR5b = await run('r5b', MUSIC.concat(['--eval-file', driveFor('m29-d11-drive.js', null), '--seconds', '35']), 35);
  rLogs.push(logR5b);
  check(/\(title\)/.test(logR5b) && /probe: d11 head=.*按歌名/.test(logR5b)
    && /probe: d11 mood=歌名档/.test(logR5b),
    'R5b 歌名档优先于默认（日志 title + 面板「按歌名」+ 徽标「歌名档」）', line(logR5b, /probe: d11 head=.*/));

  // R6 程序日志无 key（硬断言，全部跑）
  const allR = rLogs.join('\n');
  check(!allR.includes(KEY_R) && !/sk-/.test(allR),
    'R6 真程序日志无 key（硬断言，全部跑）', allR.length + ' chars scanned');
}

// Z 组在 shield 全部还原之后跑（m24 口径）：比的是「用户现场原样」，不是隔离中的状态。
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
  // 边车收尾：先 end stdin 走 'parent gone' 正常退（exit 钩子清 conn 关库），3 秒不退再强杀。
  for (const child of sidecars) {
    if (child.exitCode === null && child.signalCode === null) {
      try { child.stdin.end(); } catch (e) { }
    }
  }
  for (let i = 0; i < 30 && sidecars.some((c) => c.exitCode === null && c.signalCode === null); i++) await wait(100);
  for (const child of sidecars) {
    if (child.exitCode === null && child.signalCode === null) { try { child.kill(); } catch (e) { } }
  }
  // 等自起进程真的退干净再还原（首轮吃过 EPERM：exe 刚退、DPAPI 文件还被握着/杀毒在扫）。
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
check(sha(jsonPath) === jsonHashBefore, 'Z2 用户 llm.json 逐字节原样（active=magpie 双档案）');
check(sha(iniPath) === iniHashBefore, 'Z3 ini 逐字节原样（无 llm_mood_pass/llm_prompt/clock_hz 等测试值残留）');
check(DB_FILES.map(sha).every((h, i) => h === dbHashBefore[i]), 'Z4 用户 core.db/-shm/-wal 逐字节原样');
check(userDbSchema() === userSchemaBefore && !!userSchemaBefore
  && userDbTableCount() >= 8,
  'Z5 用户库既有表 schema 不变（实测 9 张：原 8 + audio_analysis）', userDbTableCount() + ' tables');
check(userAudioRowCount() === userAudioRowsBefore,
  'Z6 audio_analysis 行数口径前后一致（合法缓存不要求空表）', userAudioRowsBefore + '->' + userAudioRowCount());
const lyricAfter = inventory(lyricRoot);
check(Object.keys(lyricBefore).every((n) => lyricAfter[n] === lyricBefore[n])
  && Object.keys(lyricAfter).length === Object.keys(lyricBefore).length,
  'Z7 用户 lyric\\ 原位（6 份文件逐大小，测试产物零残留）',
  Object.keys(lyricBefore).filter((n) => lyricAfter[n] !== lyricBefore[n]).join(',')
    || Object.keys(lyricBefore).length + ' files all present');
check(JSON.stringify(inventory(lxRoot)) === JSON.stringify(lxBefore), 'Z8 lx\\ 原位');
check(!userInstanceRunning(), 'Z9 无残留 penguin-wall 进程');
if (!restoreOk) {
  failures++; failed.push('shield 还原失败（db 或 llm 文件）');
  console.log('FAIL shield 还原失败（原件仍在 tests/out/shield-parked/，下轮启动自动归位或人工拷回）');
}

console.log('\n' + (failures === 0 && !fatalError ? 'ALL PASS' : (failures + (fatalError ? 1 : 0)) + ' FAILURE(S)')
  + '  (' + (checks - failures) + '/' + checks + ' assertions' + (skips ? ', ' + skips + ' SKIP' : '') + ')');
if (failed.length) console.log('failed: ' + failed.join(' | '));
if (skipped.length) console.log('skipped: ' + skipped.join(' | '));
process.exit(failures === 0 && !fatalError ? 0 : 1);