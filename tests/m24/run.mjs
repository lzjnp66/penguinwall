// M24 · 提示词外置 + 失败重试验收（docs/upgrade-plan.md §2.6，细节权威 v1 §6.1）。
//
// 手法：假 OpenAI 接口（127.0.0.1，m16b 那套思路）+ 沙箱真边车（B 组）+ 真 exe GUI 驱动
// （R 组，部署副本）。不打真网关、不跑真生成——零 token。
//
// 判据（§2.6 四条 + 本轮口径）：
//   S 静态：外置模板带 version: 头、八段结构、音频字段说明/降级要求/性能预算
//     （30 fps/常驻/多屏/125% 缩放/每帧开销上限）/输出格式与契约逐项断言；
//     三个占位符在模板里；内核请求路径传 clockHz/trackKey/prompt。
//   B 真边车：{{clockHz}} 注入 30/60 两档真值（不是 25）；一次语法错触发重试并最终落盘；
//     契约缺 >=2 标记也触发重试、第二次仍失败才报失败（恰好两次请求，不无限重试）；
//     缺 1 个标记只是 warning 不重试；llm_prompt=animation-v1 回内置；读不到文件回内置
//     且有 `llm: prompt builtin` 日志；音频就绪喂真摘要（BPM/包络/节拍密度/段落，<=2KB）、
//     没就绪不编数字；日志无 key（硬断言）。
//   R 真程序：默认外置 v2 落盘（库条目 prompt=animation-v2）、语法错重试后真落盘、
//     ini llm_prompt=animation-v1 回内置（prompt=animation-v1）、clock_hz=60 注入 60、
//     程序日志无 key（硬断言）。
//   Z 现场完整性：llm-keys.dat 284->284（只 stat）、llm.json/ini/core.db* 逐字节、
//     用户库 8 张表 schema 不变、audio_analysis 行数口径、lyric\ 6 份 AI 动画原位、
//     lx\ 与 ini.bak-* 原位、无残留进程。
//
// 前置：先 build.cmd（BUILD OK + DEPLOYED）；ffmpeg（PENGUIN_FFMPEG，B 组音频摘要用）；
//       R 组要部署 lx\ 音源脚本 + 网络（--music-lx wy:347230 取词，与 m16b 同路）。
// 跑法：node tests/m24/run.mjs        （约 5 分钟；产物在 tests/m24/out/，gitignored）
//       node tests/m24/run.mjs --dry  （只静态检查，不动用户目录、不起程序）
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, execFileSync, execSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { shieldIni, shieldLlm, shieldDataBaks } from '../lib/ini.mjs';
import {
  exe, deploy, iniPath, dataDir, lxRoot, lyricRoot, ffmpeg,
  llmKeysPath as llmKeys, llmJsonPath as jsonPath,
  suiteDir, outDir, sizeOf, nodeExe,
} from '../lib/env.mjs';
import { makeStyleTrack } from '../lib/make-media.mjs';
import { audioSummaryOf } from '../../core/llm.mjs';

const root = suiteDir(import.meta.url);
const repoRoot = path.resolve(root, '..', '..');
const out = outDir(import.meta.url);
const backup = path.join(out, 'backup');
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
const KEY_B = 'sk-m24-sidecar-0123456789abcdef';
const KEY_R = 'sk-m24-panel-9876543210fedcba';
const TOKEN = '{{TOKEN_3h09j08m}}';

// ---------------------------------------------------------------- 假模型脚本 fixture
// GOOD：四个契约标记齐全 + rAF 循环（与 core/test/llm.test.mjs 同一份口径）。
const GOOD = [
  '// STYLE: m24 fake acceptance renderer',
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
const BROKEN = 'function broken ( {';
// 缺 3 个标记（语法合法）：penguin-clock/penguin-ack/penguin-lyric 都换成不含原标记的名字。
const MISSING3 = GOOD.split('penguin-clock').join('clock-msg')
  .split('penguin-ack').join('ack-msg').split('penguin-lyric').join('lyric-msg');
// 只缺 1 个标记：仍是 warning，不该触发重试（老行为）。
const MISSING1 = GOOD.split('penguin-ack').join('ack-msg');

const LYRICS = {
  schema: 'lyra.lyric.v1', offsetMs: 0,
  lines: [
    { text: '第一句测试歌词', start: 0, end: 3, words: [{ text: '第一句测试歌词', start: 0, end: 3 }] },
    { text: '第二句测试歌词', start: 3, end: 6, words: [{ text: '第二句测试歌词', start: 3, end: 6 }] },
  ],
};

// ---------------------------------------------------------------- 跑前核验
function userInstanceRunning() {
  try {
    const text = execSync('tasklist /FI "IMAGENAME eq penguin-wall.exe" /NH', { encoding: 'utf8' });
    return /penguin-wall\.exe/i.test(text);
  } catch (error) { return false; }
}
function preflight() {
  if (!fs.existsSync(exe)) throw new Fatal('找不到 ' + exe + '（先 build.cmd 部署 M24）');
  if (!fs.existsSync(deploy + '/assets/prompts/lyric-animation.md'))
    throw new Fatal('部署副本没有 assets/prompts/lyric-animation.md——先 build.cmd');
  if (!/quality retry/.test(read(deploy + '/core/llm.mjs')))
    throw new Fatal('部署副本 core/llm.mjs 不是 M24 版——先 build.cmd');
  if (!fs.existsSync(ffmpeg)) throw new Fatal('缺 ffmpeg（' + ffmpeg + '）——设 PENGUIN_FFMPEG');
}

const dry = process.argv.includes('--dry');
if (dry) {
  console.log('DRY：只做静态检查，不动用户目录、不起程序。');
  try { preflight(); } catch (e) { console.log('note: ' + e.message); }
  execFileSync(process.execPath, ['--check', path.join(root, 'run.mjs')], { stdio: 'inherit' });
  console.log('计划：S 静态模板 -> B 沙箱边车（占位符/重试/回滚/音频摘要/无 key）'
    + ' -> R 真程序四跑（外置落盘/重试落盘/v1 回滚/60Hz）-> Z 现场完整性');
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
const chatAnswer = (script) => ({
  json: {
    model: 'm24-fake-model',
    choices: [{ message: { role: 'assistant', content: script }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 900, completion_tokens: 800 },
  },
});
const chatCalls = (fake) => fake.seen.filter((one) => /\/chat\/completions$/.test(one.url));

// ---------------------------------------------------------------- 沙箱真边车（m23 壳子，三条坑都避开）
const sidecarScript = deploy + '/core/index.mjs';
const sidecars = [];
async function startSidecar(name, iniText) {
  const dir = path.join(out, 'sidecar', name);
  // 坑 1：沙箱目录每次全新——强杀留下的陈旧 conn 指向死端口，只认 pid===child.pid 还不够，
  // 目录本身先清掉（conn/db/log 一样不留）。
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
const lastPromptLog = (car) => (car.logs.filter((l) => /^llm: prompt /.test(l)).pop() || '');
function genBody(fake, overrides) {
  return Object.assign({
    base: fake.url + '/v1', key: KEY_B, model: 'm24-fake-model',
    lyrics: LYRICS, reference: GOOD, referenceName: 'm24-good.js', hint: '',
    timeoutMs: 8000, clockHz: 30,
  }, overrides);
}

// ---------------------------------------------------------------- 真程序跑（m16b/m23 壳子）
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
    // R 组软关音频：不请求分析（提示词走「没有音频数据」降级段，B9 已覆盖就绪摘要），
    // 也避开网络歌曲下载分析的不确定性与 §4.5 第 8 条的流媒体路径。
    audio_reactive: '0', lyric_library: '1',
  };
  const map = Object.assign(base, overrides);
  fs.writeFileSync(iniPath, Object.keys(map).map((k) => k + '=' + map[k]).join('\r\n') + '\r\n', 'utf8');
}
const wall = path.join(out, 'wall');
fs.mkdirSync(wall, { recursive: true });
fs.writeFileSync(path.join(wall, 'm24-wall.html'),
  '<!doctype html><meta charset="utf-8"><title>m24 wall</title><body style="background:#101418"></body>\n');
const MUSIC = ['--music-lx', 'wy:347230:320k', '--music-volume', '0'];
function driveFor(fakeUrl) {
  const f = path.join(out, 'm24-drive-' + path.basename(fakeUrl.replace(/[:/]/g, '_')) + '.js');
  const prefix = 'window.__M24_BASE = ' + JSON.stringify(fakeUrl + '/v1') + ';\n'
    + 'window.__M24_KEY = ' + JSON.stringify(KEY_R) + ';\n';
  fs.writeFileSync(f, prefix + read(path.join(root, 'm24-drive.js')), 'utf8');
  return f;
}
function libEntries() {
  const idx = path.join(lyricRoot, 'library.json');
  if (!fs.existsSync(idx)) return [];
  try { return JSON.parse(fs.readFileSync(idx, 'utf8')).entries || []; } catch (e) { return []; }
}

// ---------------------------------------------------------------- 主流程
let fatalError = null;
async function main() {
  preflight();

  // ================================================================ S 静态定档
  console.log('\n---- S) 静态：外置模板逐项断言（不只断言文件存在）----');
  const promptPath = deploy + '/assets/prompts/lyric-animation.md';
  const tpl = read(promptPath);
  check(tpl.startsWith('version: animation-v2'),
    'S1 模板首行带 version: animation-v2 头', line(tpl, /^version:.*/m));
  const sections = ['角色与目标', '输入说明', '硬契约', '性能预算', '音频（可选）', '编排方法', '输出格式', '自检清单'];
  check(sections.every((s) => tpl.includes('# ' + s)),
    'S2 八段结构齐全（v1 §6.1）', sections.filter((s) => !tpl.includes('# ' + s)).join(',') || 'all present');
  check(['bands', 'energy', 'beat', 'audioIndex', 'audioPending', 'clockHz'].every((f) => tpl.includes(f))
    && tpl.includes('0–255'),
    'S3 音频字段说明齐全（bands/energy/beat/audioIndex/audioPending/clockHz + 量纲）');
  check(tpl.includes('降级要求') && tpl.includes('可能整场都不存在') && tpl.includes('先清零')
    && tpl.includes('绝不沿用'),
    'S4 降级要求是硬性段落（字段可能不存在/先清零不沿用旧值）');
  check(tpl.includes('30 fps') && tpl.includes('常驻') && tpl.includes('多屏') && tpl.includes('125%')
    && tpl.includes('2 ms') && tpl.includes('局部清屏') && tpl.includes('文字宽度缓存')
    && tpl.includes('shadowBlur'),
    'S5 性能预算逐项（30fps/常驻/多屏/125%缩放/每帧<=2ms/局部清屏/宽度缓存/禁整屏shadowBlur）');
  check(tpl.includes('// STYLE:') && tpl.includes('无围栏') && tpl.includes('纯 JavaScript'),
    'S6 输出格式（纯 JS/无围栏/首行 // STYLE:）');
  check(['penguinLyric', 'penguin-clock', 'penguin-ack', 'penguin-lyric', 'penguin.lyric/1'].every((m) => tpl.includes(m)),
    'S7 硬契约四标记 + 版本号齐全');
  check(tpl.includes('{{clockHz}}') && tpl.includes('{{hasAudio}}') && tpl.includes('{{audioSummary}}'),
    'S8 三个占位符在模板里（渲染交给边车）');
  check(!tpl.includes('25 Hz'), 'S9 外置模板不再硬编码 25 Hz（M24 债务的模板侧）');
  check(sha(promptPath) === sha(path.join(repoRoot, 'assets/prompts/lyric-animation.md')),
    'S10 部署副本与仓库模板逐字节一致');
  const llmSrc = read(path.join(repoRoot, 'core/llm.mjs'));
  check(llmSrc.includes('内核每 25 Hz') && llmSrc.includes('BUILTIN_PROMPT_VERSION'),
    'S11 内置 v1 原样保留（回滚基线，老行为不变）');
  const mainSrc = read(path.join(repoRoot, 'src/MainWindow.cs'));
  check(mainSrc.includes('request["clockHz"] = _engine.ClockHz;')
    && mainSrc.includes('request["trackKey"] = SongKey.TrackKey(track);')
    && mainSrc.includes('request["prompt"] = _engine.Config.Get("llm_prompt", "");'),
    'S12 内核生成请求传 clockHz/trackKey/prompt（MainWindow 那条路径）');
  check(mainSrc.includes('Str(result, "promptVersion") ?? "animation-v1"'),
    'S13 库条目 prompt= 跟边车实际版本走（不再硬编码 animation-v1）');
  check(llmSrc.includes('上次的问题：') && llmSrc.includes('llm: quality retry') && llmSrc.includes('missing.length >= 2'),
    'S14 重试语义静态在位（上次的问题/quality retry 日志/缺>=2 标记门限）');

  // ================================================================ B 沙箱真边车
  console.log('\n---- B) 真边车 + 假模型：占位符 / 重试 / 回滚 / 音频摘要 / 无 key ----');
  const car = await startSidecar('main');

  // B1 外置提示词上线：30Hz 真值 + 音频字段说明/降级/性能预算都在线上那份里
  const fake1 = await fakeServer(() => chatAnswer(GOOD));
  const b1 = await car.call('POST', '/v1/llm/animation', genBody(fake1));
  const sys1 = chatCalls(fake1)[0].body.messages[0].content;
  check(b1.status === 200 && b1.json.ok === true && b1.json.promptVersion === 'animation-v2',
    'B1a 默认走外置 v2（响应带 promptVersion=animation-v2）', 'status=' + b1.status);
  check(lastPromptLog(car) === 'llm: prompt animation-v2',
    'B1b 日志 llm: prompt animation-v2', lastPromptLog(car));
  check(sys1.includes('每 30 Hz') && !sys1.includes('25 Hz') && !sys1.includes('{{'),
    'B1c {{clockHz}} 注入 30（线上提示词是 30 Hz 不是 25，占位符无残留）',
    line(sys1, /内核每 \d+ Hz/));
  check(['bands', 'audioPending', '降级要求', '30 fps', '125%', '2 ms', '// STYLE:'].every((s) => sys1.includes(s)),
    'B1d 线上提示词含音频字段说明/降级/性能预算/输出格式');
  check(chatCalls(fake1)[0].auth === 'Bearer ' + KEY_B, 'B1e 假模型真收到了 key（日志无 key 才有意义）');
  await fake1.close();

  // B2/B3 clockHz=60 与非法值回落
  const fake2 = await fakeServer(() => chatAnswer(GOOD));
  await car.call('POST', '/v1/llm/animation', genBody(fake2, { clockHz: 60 }));
  const sys2 = chatCalls(fake2)[0].body.messages[0].content;
  check(sys2.includes('每 60 Hz') && !sys2.includes('25 Hz') && !sys2.includes('每 30 Hz'),
    'B2 clockHz=60 注入 60（不是 25 也不是 30）', line(sys2, /内核每 \d+ Hz/));
  await fake2.close();
  const fake3 = await fakeServer(() => chatAnswer(GOOD));
  await car.call('POST', '/v1/llm/animation', genBody(fake3, { clockHz: 45 }));
  const sys3 = chatCalls(fake3)[0].body.messages[0].content;
  check(sys3.includes('每 30 Hz'), 'B3 非法 clockHz=45 回落 30（与 Engine 白名单同口径）', line(sys3, /内核每 \d+ Hz/));
  await fake3.close();

  // B4 一次语法错 -> 同一提示词 + 「上次的问题」重试 -> 成功落盘
  const fake4 = await fakeServer((entry, n) => chatAnswer(n === 1 ? BROKEN : GOOD));
  const b4 = await car.call('POST', '/v1/llm/animation', genBody(fake4));
  const calls4 = chatCalls(fake4);
  check(calls4.length === 2, 'B4a 语法错触发重试：恰好两次请求', 'calls=' + calls4.length);
  const retryMsg = calls4[1] && calls4[1].body.messages[2];
  check(!!retryMsg && retryMsg.role === 'user' && retryMsg.content.startsWith('上次的问题：')
    && retryMsg.content.includes('语法错误'),
    'B4b 第二次带上「上次的问题：…」+ 错误原文', retryMsg && retryMsg.content.slice(0, 80));
  check(!!calls4[1] && calls4[1].body.messages[0].content === calls4[0].body.messages[0].content
    && calls4[1].body.messages[1].content === calls4[0].body.messages[1].content
    && calls4[1].body.model === calls4[0].body.model,
    'B4c 同一提示词同一模型（system/user 原样，只追加一条）');
  check(b4.json.ok === true && b4.json.qualityRetried === true && b4.json.script.includes('penguinLyric'),
    'B4d 重试后成功（qualityRetried=true）');
  check(car.logs.some((l) => /^llm: quality retry m24-fake-model after syntax$/.test(l)),
    'B4e 日志 llm: quality retry ... after syntax', line(car.logs.join('\n'), /llm: quality retry.*/));
  const landed = path.join(car.dir, 'landed-b4.js');
  fs.writeFileSync(landed, b4.json.script, 'utf8');
  check(fs.existsSync(landed) && read(landed).includes('penguin-ack') && sizeOf(landed) > 200,
    'B4f 最终产物落盘可读回（边车级；真程序落盘见 R2）', sizeOf(landed) + 'B');
  await fake4.close();

  // B5 契约缺 >=2 标记：两次都缺 -> 恰好两次请求后报失败（不无限重试）
  const fake5 = await fakeServer(() => chatAnswer(MISSING3));
  const b5 = await car.call('POST', '/v1/llm/animation', genBody(fake5));
  const calls5 = chatCalls(fake5);
  check(calls5.length === 2, 'B5a 缺 3 标记触发重试且只重试一次：恰好两次请求', 'calls=' + calls5.length);
  check(b5.status === 502 && b5.json.ok === false && /两次都没写对/.test(b5.json.error)
    && /penguin-clock/.test(b5.json.error),
    'B5b 第二次仍失败才报失败（错误带缺失标记原文）', String(b5.json.error).slice(0, 120));
  check(!!calls5[1] && calls5[1].body.messages[2].content.startsWith('上次的问题：')
    && calls5[1].body.messages[2].content.includes('脚本里找不到'),
    'B5c 契约重试也带「上次的问题：…」');
  await fake5.close();

  // B6 只缺 1 个标记：warning 不重试（老行为）
  const fake6 = await fakeServer(() => chatAnswer(MISSING1));
  const b6 = await car.call('POST', '/v1/llm/animation', genBody(fake6));
  check(chatCalls(fake6).length === 1 && b6.json.ok === true && b6.json.warnings.length === 1,
    'B6 缺 1 个标记只是 warning，不触发重试', 'calls=' + chatCalls(fake6).length + ' warnings=' + (b6.json.warnings || []).length);
  await fake6.close();

  // B7 llm_prompt=animation-v1 回内置（回滚开关）
  const fake7 = await fakeServer(() => chatAnswer(GOOD));
  const b7 = await car.call('POST', '/v1/llm/animation', genBody(fake7, { prompt: 'animation-v1', clockHz: 60 }));
  const sys7 = chatCalls(fake7)[0].body.messages[0].content;
  check(sys7.includes('内核每 25 Hz') && !sys7.includes('{{') && b7.json.promptVersion === 'animation-v1',
    'B7a animation-v1 回内置 v1（25 Hz 老口径原样，clockHz 不注入）', line(sys7, /内核每 \d+ Hz/));
  check(lastPromptLog(car) === 'llm: prompt builtin', 'B7b 回滚日志 llm: prompt builtin', lastPromptLog(car));
  await fake7.close();

  // B8 读不到文件 -> 回内置 + 日志（把部署模板临时挪走，跑完原样放回）
  const aside = path.join(out, 'prompt-aside.md');
  fs.renameSync(promptPath, aside);
  try {
    const fake8 = await fakeServer(() => chatAnswer(GOOD));
    const b8 = await car.call('POST', '/v1/llm/animation', genBody(fake8));
    const sys8 = chatCalls(fake8)[0].body.messages[0].content;
    check(sys8.includes('内核每 25 Hz') && b8.json.promptVersion === 'animation-v1',
      'B8a 文件缺失回内置 v1（老行为不变）');
    check(lastPromptLog(car) === 'llm: prompt builtin', 'B8b 缺失日志 llm: prompt builtin', lastPromptLog(car));
    await fake8.close();
  } finally {
    fs.renameSync(aside, promptPath);
  }
  check(sha(promptPath) === sha(path.join(repoRoot, 'assets/prompts/lyric-animation.md')),
    'B8c 模板原样放回（逐字节）');

  // B9 音频就绪：真分析喂真摘要（本地合成轨，不编数字）
  const mediaDir = path.join(out, 'media');
  const wav = makeStyleTrack(mediaDir, 'm24-lively', { bpm: 140, profile: 'lively', seconds: 30 });
  const trackKey = 'file:' + wav;
  await car.call('POST', '/v1/audio/analyse', { trackKey, url: wav, durationMs: 30000, fps: 30 });
  let analysis = null;
  for (let i = 0; i < 600; i++) {
    const got = await car.call('GET', '/v1/audio/analysis?track=' + encodeURIComponent(trackKey));
    if (got.json.status !== 'analyzing') { analysis = got.json; break; }
    await wait(100);
  }
  if (analysis && analysis.ready === true) {
    const fake9 = await fakeServer(() => chatAnswer(GOOD));
    await car.call('POST', '/v1/llm/animation', genBody(fake9, { trackKey }));
    const sys9 = chatCalls(fake9)[0].body.messages[0].content;
    check(sys9.includes('BPM≈' + analysis.bpm) && sys9.includes('能量包络') && sys9.includes('节拍密度')
      && sys9.includes('段落'),
      'B9a 就绪分析喂真摘要（BPM/包络/节拍密度/段落，BPM 用分析真值）', 'bpm=' + analysis.bpm);
    check(sys9.includes('有没有音频数据：true') && !sys9.includes('这次没有音频数据'),
      'B9b hasAudio=true（不写降级段）');
    const summary = audioSummaryOf(analysis);
    check(!!summary && summary.length <= 2048, 'B9c 摘要 <=2KB（v1 §6.1 的 1–2KB 预算）', summary.length + ' chars');
    await fake9.close();
  } else {
    skip('B9a-c 音频就绪摘要', '分析没就绪（status=' + (analysis && analysis.status) + '）');
  }

  // B10 没就绪：不编数字，整段降级说明
  const fake10 = await fakeServer(() => chatAnswer(GOOD));
  await car.call('POST', '/v1/llm/animation', genBody(fake10, { trackKey: 'file:never-analysed-m24' }));
  const sys10 = chatCalls(fake10)[0].body.messages[0].content;
  check(sys10.includes('这次没有音频数据') && sys10.includes('有没有音频数据：false') && !sys10.includes('BPM≈'),
    'B10 分析没就绪不编数字（整段「没有数据」说明，无 BPM/包络）');
  await fake10.close();

  // B11 日志无 key（硬断言）：边车全程日志不含测试 key，也不含任何 sk-
  const allLogs = car.logs.join('\n');
  check(!allLogs.includes(KEY_B) && !/sk-/.test(allLogs),
    'B11 边车日志无 key（硬断言）', allLogs.length + ' chars scanned');

  // ================================================================ R 真程序（部署 exe + 假网关）
  console.log('\n---- R) 真程序：外置落盘 / 重试落盘 / v1 回滚 / 60Hz / 无 key ----');
  const rLogs = [];

  // R1 默认：外置 v2，30Hz，库条目 prompt=animation-v2，真落盘
  writeIni({});
  const fakeR1 = await fakeServer(() => chatAnswer(GOOD));
  const logR1 = await run('r1', MUSIC.concat(['--eval-file', driveFor(fakeR1.url), '--seconds', '40']), 40);
  rLogs.push(logR1);
  const callsR1 = chatCalls(fakeR1);
  const sysR1 = callsR1.length ? callsR1[callsR1.length - 1].body.messages[0].content : '';
  check(/probe: done status=已换上/.test(logR1) || /probe: done status=已存进动画库/.test(logR1),
    'R1a 面板生成成功', line(logR1, /probe: done .*/));
  check(sysR1.includes('每 30 Hz') && !sysR1.includes('25 Hz') && !sysR1.includes('{{'),
    'R1b 真程序请求注入 clockHz=30（不是 25）', line(sysR1, /内核每 \d+ Hz/));
  check(sysR1.includes('这次没有音频数据') && !sysR1.includes('BPM≈'),
    'R1c audio_reactive=0 没分析 -> 降级说明不编数字');
  check(/llm: prompt animation-v2/.test(logR1) && /llm: asking .* clockHz=30/.test(logR1),
    'R1d 程序日志 prompt animation-v2 + asking clockHz=30', line(logR1, /llm: asking .*/));
  const entriesR1 = libEntries();
  const entryR1 = entriesR1.find((e) => e.prompt === 'animation-v2');
  check(!!entryR1 && fs.existsSync(path.join(lyricRoot, entryR1.file))
    && read(path.join(lyricRoot, entryR1.file)).includes('penguinLyric'),
    'R1e 最终产物真落盘进动画库（文件在、内容对）', entryR1 && entryR1.file);
  check(!!entryR1 && entryR1.prompt === 'animation-v2',
    'R1f 库条目 prompt=animation-v2（library.json 索引如实记录）', entryR1 && entryR1.prompt);
  await fakeR1.close();

  // R2 一次语法错 -> 重试 -> 真落盘
  writeIni({});
  const fakeR2 = await fakeServer((entry, n) => chatAnswer(n === 1 ? BROKEN : GOOD));
  const logR2 = await run('r2', MUSIC.concat(['--eval-file', driveFor(fakeR2.url), '--seconds', '40']), 40);
  rLogs.push(logR2);
  const callsR2 = chatCalls(fakeR2);
  check(callsR2.length === 2, 'R2a 真程序链路语法错触发重试：恰好两次请求', 'calls=' + callsR2.length);
  check(!!callsR2[1] && callsR2[1].body.messages[2].content.startsWith('上次的问题：'),
    'R2b 第二次带「上次的问题：…」', callsR2[1] && callsR2[1].body.messages[2].content.slice(0, 60));
  check(/llm: quality retry m24-fake-model after syntax/.test(logR2),
    'R2c 程序日志有 quality retry', line(logR2, /llm: quality retry.*/));
  const entryR2 = libEntries().find((e) => e.prompt === 'animation-v2');
  check(/probe: done status=已换上/.test(logR2) && !!entryR2
    && read(path.join(lyricRoot, entryR2.file)).includes('penguin-ack'),
    'R2d 重试后最终产物真落盘并换上', line(logR2, /probe: done .*/));
  await fakeR2.close();

  // R3 ini llm_prompt=animation-v1 回内置。脚本换个 STYLE 行（内容哈希不同）：
  // 与 R1/R2 完全同文会走 M19「同内容复用」路径（条目不重写、prompt 留旧值，那是既有语义），
  // 不同文才走 GenerateFile 重写，回滚版本才如实记进条目。
  writeIni({ llm_prompt: 'animation-v1' });
  const GOOD_V1 = GOOD.replace('m24 fake acceptance renderer', 'm24 fake rollback variant');
  const fakeR3 = await fakeServer(() => chatAnswer(GOOD_V1));
  const logR3 = await run('r3', MUSIC.concat(['--eval-file', driveFor(fakeR3.url), '--seconds', '40']), 40);
  rLogs.push(logR3);
  const callsR3 = chatCalls(fakeR3);
  const sysR3 = callsR3.length ? callsR3[callsR3.length - 1].body.messages[0].content : '';
  check(sysR3.includes('内核每 25 Hz') && /llm: prompt builtin/.test(logR3),
    'R3a ini llm_prompt=animation-v1 回内置（25 Hz 老口径 + builtin 日志）', line(sysR3, /内核每 \d+ Hz/));
  const entryR3 = libEntries().find((e) => e.prompt === 'animation-v1');
  check(!!entryR3, 'R3b 库条目 prompt=animation-v1（回滚版本也如实记录）', entryR3 && entryR3.file);
  await fakeR3.close();

  // R4 clock_hz=60 注入 60
  writeIni({ clock_hz: '60' });
  const fakeR4 = await fakeServer(() => chatAnswer(GOOD));
  const logR4 = await run('r4', MUSIC.concat(['--eval-file', driveFor(fakeR4.url), '--seconds', '40']), 40);
  rLogs.push(logR4);
  const callsR4 = chatCalls(fakeR4);
  const sysR4 = callsR4.length ? callsR4[callsR4.length - 1].body.messages[0].content : '';
  check(sysR4.includes('每 60 Hz') && !sysR4.includes('25 Hz') && /llm: asking .* clockHz=60/.test(logR4),
    'R4 clock_hz=60 真程序注入 60（不是 25）', line(sysR4, /内核每 \d+ Hz/));
  await fakeR4.close();

  // R5 程序日志无 key（硬断言，四跑全量）
  const allR = rLogs.join('\n');
  check(!allR.includes(KEY_R) && !/sk-/.test(allR),
    'R5 真程序日志无 key（硬断言，四跑全量）', allR.length + ' chars scanned');
}

// Z 组在 shield 全部还原之后跑（m23 口径）：比的是「用户现场原样」，不是隔离中的状态。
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
check(sha(iniPath) === iniHashBefore, 'Z3 ini 逐字节原样（无 llm_prompt/clock_hz 等测试值残留）');
check(DB_FILES.map(sha).every((h, i) => h === dbHashBefore[i]), 'Z4 用户 core.db/-shm/-wal 逐字节原样');
check(userDbSchema() === userSchemaBefore && !!userSchemaBefore
  && userSchemaBefore.split('\n').length >= 8,
  'Z5 用户库既有 8 张表 schema 不变', (userSchemaBefore || '').split('\n').length + ' tables');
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
  console.log('FAIL shield 还原失败（救援副本见 data\\*.rescue，请人工拷回）');
}

console.log('\n' + (failures === 0 && !fatalError ? 'ALL PASS' : (failures + (fatalError ? 1 : 0)) + ' FAILURE(S)')
  + '  (' + (checks - failures) + '/' + checks + ' assertions' + (skips ? ', ' + skips + ' SKIP' : '') + ')');
if (failed.length) console.log('failed: ' + failed.join(' | '));
if (skipped.length) console.log('skipped: ' + skipped.join(' | '));
process.exit(failures === 0 && !fatalError ? 0 : 1);