// M29 前置缺陷 · Pass 1 诊断/验证 harness（2026-11-23）。
//
// 用途：真网关单发 Pass 1（/v1/llm/mood），拿「原始响应诊断日志 + usage + 画像结果」证据。
//   诊断模式（默认）：只报告，不判合格——失败也是证据（mood.mjs 的 diag/raw 日志定性根因）。
//   验证模式 --expect-pass1：断言 source=pass1（不是 heuristic）+ 四字段形状合格。
//
// 🚨 只发 Pass 1，绝不碰 /v1/llm/animation（Pass 2 真生成不在本 harness 职责内）。
// 🚨 发数预算闸：本轮（2026-11-23 Pass1 修复）合计 ≤5 发（诊断 ≤3 + 验证 ≤2）。
//    计数落 out/pass1-budget.json，跨进程累计；单次 --shots ≤3；累计超 5 直接拒跑。
//    下一轮要用先 --reset-budget（显式销账，README 有成本口径）。
//
// 隔离：只起**沙箱边车**（部署副本 core/index.mjs + 沙箱 db/cache/ini/lx 副本），不起 exe、
//   不读不写用户 llm.json/ini/core.db/lyric\——magpie 网关免 key 通道（keyRequired:false），
//   请求形状照 MainWindow.GenerateMood 的 moodRequest（base/model/song/lyrics/timeoutMs）。
//   因此本 harness 不需要 shield；用户现场零接触（跑完可核 llm-keys.dat 284 不变）。
// 选歌：燃 wy:347230（海阔天空，取词核对）；悲 wy:65538（好久不见，上轮实测同首）。
//   取词不合格就停，不烧 token 猜。时长用歌词末行 end 近似（内核传真曲时长，这里只影响
//   提示词里「时长≈Xs」一句，诊断/验证口径一致即可）。
//
// 跑法：node tests/m29/pass1-diag.mjs --shots 2                 （诊断：燃+悲各 1 发）
//       node tests/m29/pass1-diag.mjs --shots 2 --expect-pass1  （修后验证）
//       node tests/m29/pass1-diag.mjs --shots 1 --song bei      （只补一首）
//       node tests/m29/pass1-diag.mjs --reset-budget            （销账，零请求）
// 产物：out/pass1-diag-<tag>-<n>.json（完整响应）+ out/sidecar-diag/sidecar.log（diag/raw 原文）。
// 超时纪律：单发 25–40s；边车请求 timeoutMs=120s。外层 shell 给足超时或后台跑，别绑短超时。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { deploy, lxRoot, ffmpeg, suiteDir, outDir, nodeExe, llmKeysPath, sizeOf } from '../lib/env.mjs';

const root = suiteDir(import.meta.url);
const out = outDir(import.meta.url);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const GATEWAY = process.env.PENGUIN_GATEWAY || 'http://127.0.0.1:3425/v1';
const MODEL = process.env.PENGUIN_MODEL || 'bailian-token-plan/qwen3.8-flash';
const ROUND = '2026-11-23-pass1-fix';
const HARD_CAP = 5;
// 测试令牌纯 ASCII、运行时现造（只在本 harness 与自己的沙箱边车之间共享，不是用户密钥）。
const TOKEN = 'm29diag' + crypto.randomBytes(12).toString('hex');

const argv = process.argv.slice(2);
const flag = (name) => argv.includes(name);
const opt = (name, fallback) => {
  const i = argv.indexOf(name);
  return i >= 0 && argv[i + 1] !== undefined ? argv[i + 1] : fallback;
};
const budgetFile = path.join(out, 'pass1-budget.json');
function readBudget() {
  try { return JSON.parse(fs.readFileSync(budgetFile, 'utf8')); }
  catch (e) { return { round: ROUND, used: 0, shots: [] }; }
}
function writeBudget(b) { fs.writeFileSync(budgetFile, JSON.stringify(b, null, 2), 'utf8'); }

if (flag('--reset-budget')) {
  writeBudget({ round: ROUND, used: 0, shots: [] });
  console.log('budget 已销账（0/' + HARD_CAP + '）。本命令零请求。');
  process.exit(0);
}

const shots = Number(opt('--shots', '2'));
const songFilter = opt('--song', 'both');
const expectPass1 = flag('--expect-pass1');
if (!Number.isInteger(shots) || shots < 1 || shots > 3) {
  console.error('--shots 必须是 1..3（诊断阶段单轮上限 3 发）'); process.exit(2);
}
const budget = readBudget();
if (budget.round !== ROUND) {
  console.error('预算账是别的轮次（' + budget.round + '）——先 --reset-budget 显式销账'); process.exit(2);
}
if (budget.used + shots > HARD_CAP) {
  console.error('预算闸：已用 ' + budget.used + '/' + HARD_CAP + '，再发 ' + shots + ' 会超——停。'
    + '（本轮口径：诊断 ≤3 + 验证 ≤2，合计 ≤5；超了就停下报告，不许静默扩量）');
  process.exit(2);
}
const keysBefore = sizeOf(llmKeysPath);

// ---------------------------------------------------------------- 沙箱边车（照 run-real.mjs 三坑）
const sidecars = [];
async function startSidecar() {
  const dir = path.join(out, 'sidecar-diag');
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
      if (c.pid === child.pid) port = c.port;
    } catch (e) { /* not yet */ }
  }
  if (!port) throw new Error('边车没起来\n' + logs.join('\n'));
  const base = 'http://127.0.0.1:' + port;
  const call = async (method, route, body) => {
    const res = await fetch(base + route, {
      method,
      headers: { 'x-penguin-token': TOKEN, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return { status: res.status, json: await res.json() };
  };
  return { dir, logs, call };
}
async function stopSidecars() {
  for (const child of sidecars) {
    if (child.exitCode === null && child.signalCode === null) { try { child.stdin.end(); } catch (e) { } }
  }
  for (let i = 0; i < 30 && sidecars.some((c) => c.exitCode === null && c.signalCode === null); i++) await wait(100);
  for (const child of sidecars) {
    if (child.exitCode === null && child.signalCode === null) { try { child.kill(); } catch (e) { } }
  }
}

// ---------------------------------------------------------------- 选歌取词（零 token）
async function fetchLyric(car, id) {
  for (let i = 0; i < 24; i++) {
    const got = await car.call('GET', '/v1/lyric?source=wy&id=' + encodeURIComponent(id));
    if (got.status === 200 && got.json.ok && got.json.doc) return got.json.doc;
    await wait(500);
  }
  return null;
}
const textOf = (doc) => ((doc && doc.lines) || []).map((l) => String((l && l.text) || '')).join('\n');
async function pickSongs(car) {
  const songs = [];
  if (songFilter === 'both' || songFilter === 'ran') {
    const doc = await fetchLyric(car, '347230');
    if (!doc || !doc.lines || !doc.lines.length) throw new Error('wy:347230 取不到词（lx/网络？）');
    if (!/海阔天空|天空海阔/.test(textOf(doc))) throw new Error('wy:347230 的词不像海阔天空，停（不烧 token）');
    songs.push({ tag: 'ran', id: '347230', name: '海阔天空', singer: 'Beyond', doc });
  }
  if (songFilter === 'both' || songFilter === 'bei') {
    const doc = await fetchLyric(car, '65538');
    if (!doc || !doc.lines || doc.lines.length < 20) throw new Error('wy:65538 取不到合格词（行数 <20？）');
    const text = textOf(doc);
    if (!/好久不见|你会不会|忽然的出现/.test(text)) throw new Error('wy:65538 的词不像好久不见，停（不烧 token）');
    songs.push({ tag: 'bei', id: '65538', name: '好久不见', singer: '陈奕迅', doc });
  }
  if (shots < songs.length) songs.length = shots;   // --shots 1 --song both：只发第一首
  return songs;
}

// ---------------------------------------------------------------- 画像形状（照 run.mjs moodShapeOk 口径）
function moodShapeOk(m) {
  if (!m || typeof m !== 'object') return 'not an object';
  if (typeof m.label !== 'string' || !m.label.trim()) return 'label empty';
  for (const k of ['valence', 'arousal']) {
    if (!(typeof m[k] === 'number' && m[k] >= 0 && m[k] <= 1)) return k + ' out of [0,1]';
  }
  if (!Array.isArray(m.palette) || m.palette.length !== 3
    || m.palette.some((c) => !/^#[0-9a-f]{6}$/i.test(String(c)))) return 'palette not 3 hex';
  if (!Array.isArray(m.sections) || !m.sections.length) return 'sections empty';
  if (!Array.isArray(m.motifs) || !m.motifs.length) return 'motifs empty';
  return '';
}

// ---------------------------------------------------------------- 主流程
let failures = 0;
const car = await startSidecar();
try {
  const songs = await pickSongs(car);
  console.log('gateway=' + GATEWAY + ' model=' + MODEL + ' 计划 ' + songs.length + ' 发'
    + '（预算 ' + budget.used + '/' + HARD_CAP + ' 已用）' + (expectPass1 ? ' [验证模式]' : ' [诊断模式]'));
  const { MOOD_MAX_TOKENS } = await import('file://' + deploy + '/core/mood.mjs');
  console.log('部署副本 MOOD_MAX_TOKENS=' + MOOD_MAX_TOKENS);
  for (const song of songs) {
    const last = song.doc.lines[song.doc.lines.length - 1];
    const durationMs = Math.round((Number(last.end) || Number(last.start) || 0) * 1000);
    console.log('\n---- ' + song.tag + ' wy:' + song.id + ' ' + song.name + ' lines=' + song.doc.lines.length
      + ' 时长≈' + (durationMs / 1000).toFixed(0) + 's（末行 end 近似）----');
    const mark = car.logs.length;
    const started = Date.now();
    const got = await car.call('POST', '/v1/llm/mood', {
      base: GATEWAY, model: MODEL, keyRequired: false,
      song: { name: song.name, singer: song.singer, durationMs },
      lyrics: song.doc, durationMs, timeoutMs: 120000,
    });
    const ms = Date.now() - started;
    // 预算记账在请求发出后立即落盘（被杀也不丢账）。
    budget.used++;
    budget.shots.push({ at: new Date().toISOString(), tag: song.tag, id: song.id, model: MODEL, ms, status: got.status });
    writeBudget(budget);
    const n = budget.used;
    const file = path.join(out, 'pass1-diag-' + song.tag + '-' + n + '.json');
    fs.writeFileSync(file, JSON.stringify({ song: { tag: song.tag, id: song.id, name: song.name }, request: { model: MODEL, maxTokens: MOOD_MAX_TOKENS, durationMs }, ms, response: got.json }, null, 2), 'utf8');
    console.log('HTTP ' + got.status + ' ' + ms + 'ms -> ' + file);
    console.log('边车日志原文（本次请求新增的 mood: 行）：');
    for (const l of car.logs.slice(mark)) if (/^mood:/.test(l)) console.log('  | ' + l);
    const r = got.json || {};
    console.log('source=' + r.source + ' fallback=' + r.fallback + ' reason=' + (r.reason || '-')
      + ' usage=' + JSON.stringify(r.usage || null));
    if (r.mood) {
      console.log('mood=' + JSON.stringify(r.mood));
      console.log('shape=' + (moodShapeOk(r.mood) || 'ok'));
    }
    if (expectPass1) {
      const ok = got.status === 200 && r.ok === true && r.source === 'pass1' && r.fallback === false
        && moodShapeOk(r.mood) === '';
      if (!ok) failures++;
      console.log((ok ? 'PASS' : 'FAIL') + ' ' + song.tag + ' 真模型 Pass 1 合格画像（source=pass1，非 heuristic，四字段齐全）');
    }
  }
} catch (error) {
  failures++;
  console.error('FATAL ' + ((error && error.stack) || error));
} finally {
  await stopSidecars();
}
const keysAfter = sizeOf(llmKeysPath);
console.log('\nllm-keys.dat ' + keysBefore + '->' + keysAfter + 'B（只 stat；本 harness 不碰用户目录）');
if (keysBefore !== keysAfter) { failures++; console.log('FAIL llm-keys.dat 字节数变了'); }
console.log('本轮累计发数 ' + budget.used + '/' + HARD_CAP + '；' + (failures ? failures + ' FAILURE(S)' : 'OK'));
process.exit(failures ? 1 : 0);