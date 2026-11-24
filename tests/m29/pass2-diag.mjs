// M29 收尾第三步 · Pass 2 截断定性 harness（2026-11-23）。
//
// 用途：真网关单发 Pass 2（/v1/llm/animation，带画像注入），拿「llm: pass2 diag
//   finish=<finish_reason> usage=<JSON> + 脱敏原文头尾」证据，定性 HANDOFF §4.5 第 13 条
//   的截断假设（默认 maxTokens=8000，上轮三次输出 ~22–23k chars 全 Unexpected end of input）。
//   诊断模式：只报告，不判合格——finish=length 是证据，finish=stop 也是证据（假设被推翻）。
//
// 🚨 预算：本轮（收尾第三步）真请求合计 ≤6 发（step3-budget.mjs，与 run-real 共享账本）。
//    本 harness 预留 2 发：截断脚本会逼出 M24 产品质量重试（同一提示词再发一次），
//    那是产品行为不是测试扩量——两发都计数。发前闸 used+2>6 直接拒跑。
// 🚨 本 harness 应在 maxTokens 修复**之前**跑（定性 8000 截断）；修后验证归 run-real。
//
// 隔离：只起**沙箱边车**（部署副本 core/index.mjs + 沙箱 db/cache/ini/lx 副本），不起 exe、
//   不读不写用户 llm.json/ini/core.db/lyric\——magpie 免 key 通道（keyRequired:false）。
//   因此不需要 shield；用户现场零接触（跑完核 llm-keys.dat 284 不变）。
// 画像：固定 fixture（照上轮真 Pass 1 燃画像的形状：label=燃 v0.46 a0.68、配色分离 palette、
//   6 段 + 3 母题）——定性的是输出 token 上限，不是画像内容；fixture 身份如实标注。
// 参考渲染器：部署 assets/lyric/layer-template.js（内核 lyric_layer 空时的默认参考，同路）。
// 选歌：燃 wy:347230（海阔天空，取词核对，不对就停不烧 token）。
//
// 跑法：node tests/m29/pass2-diag.mjs              （定性 1 发，可能 +1 产品质量重试）
//       node tests/m29/pass2-diag.mjs --reset-budget  （销账，零请求）
// 产物：out/pass2-diag-<n>.json（完整响应）+ out/sidecar-p2diag/sidecar.log（diag/raw 原文）。
// 超时纪律：单发可达 ~600s（llm_timeout=600），质量重试再一发——**后台跑+轮询，绝不绑短
//   shell 超时**。套件→边车这一跳走 transportJson（H30：原生 fetch 会被 undici 300s 掐死）。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { deploy, lxRoot, ffmpeg, suiteDir, outDir, nodeExe, llmKeysPath, sizeOf } from '../lib/env.mjs';
import { transportJson } from '../../core/llm.mjs';
import { readBudget, resetBudget, gate, record, STEP3_CAP } from './step3-budget.mjs';

const root = suiteDir(import.meta.url);
const out = outDir(import.meta.url);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const GATEWAY = process.env.PENGUIN_GATEWAY || 'http://127.0.0.1:3425/v1';
const MODEL = process.env.PENGUIN_MODEL || 'bailian-token-plan/qwen3.8-flash';
// 测试令牌纯 ASCII、运行时现造（只在本 harness 与自己的沙箱边车之间共享，不是用户密钥）。
const TOKEN = 'm29p2diag' + crypto.randomBytes(12).toString('hex');

if (process.argv.includes('--reset-budget')) {
  resetBudget();
  console.log('step3 预算已销账（0/' + STEP3_CAP + '）。本命令零请求。');
  process.exit(0);
}

// 发前闸：预留 2（首发 + 可能的产品质量重试）。
let budget;
try { budget = gate(2, 'Pass 2 定性'); }
catch (error) { console.error(String(error.message || error)); process.exit(2); }
const keysBefore = sizeOf(llmKeysPath);

// ---------------------------------------------------------------- 前置（零 token）
const deployedLlm = fs.readFileSync(deploy + '/core/llm.mjs', 'utf8');
if (!deployedLlm.includes('llm: pass2 diag')) {
  console.error('部署副本 core/llm.mjs 没有 pass2 diag 日志——先 build.cmd（H28）'); process.exit(2);
}
const defaultLine = (deployedLlm.match(/.*clampInt\(request\.maxTokens.*/) || [''])[0].trim();
console.log('部署副本 maxTokens 定档行: ' + defaultLine);
{
  const res = await transportJson(GATEWAY.replace(/\/+$/, '') + '/models', { method: 'GET', timeoutMs: 10000 });
  if (res.status !== 200) { console.error('网关 /models HTTP ' + res.status); process.exit(2); }
  console.log('gateway: ' + GATEWAY + ' /models HTTP 200, model=' + MODEL);
}

// ---------------------------------------------------------------- 沙箱边车（照 pass1-diag 三坑）
const sidecars = [];
async function startSidecar() {
  const dir = path.join(out, 'sidecar-p2diag');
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
  const call = async (method, route, body, timeoutMs) => {
    const res = await transportJson(base + route, {
      method,
      headers: { 'x-penguin-token': TOKEN, 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
      timeoutMs: timeoutMs || 30000,
    });
    return { status: res.status, json: JSON.parse(res.body) };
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

// ---------------------------------------------------------------- 画像 fixture（照上轮真燃画像形状）
const PROFILE = {
  label: '燃', labelEn: 'driving', valence: 0.46, arousal: 0.68,
  palette: ['#e8561a', '#1f4f8f', '#f2f7ff'],
  sections: [
    { name: '前奏', start: 0, end: 28, intensity: 0.3 },
    { name: '主歌一', start: 28, end: 76, intensity: 0.4 },
    { name: '副歌一', start: 76, end: 112, intensity: 0.85 },
    { name: '间奏', start: 112, end: 138, intensity: 0.35 },
    { name: '主歌二', start: 138, end: 186, intensity: 0.45 },
    { name: '副歌二', start: 186, end: 260, intensity: 0.95 },
  ],
  motifs: [
    { keyword: '海阔天空', visual: '横向速度线 + 云层推进' },
    { keyword: '自由', visual: '上升粒子 + 展翼形变' },
    { keyword: '不羁', visual: '斜切光带 + 节拍脉冲' },
  ],
  avoid: ['满屏随机粒子', '彩虹渐变', '深蓝底+暖金万能模板'],
  basis: '诊断 fixture：照收尾第二步真 Pass 1 燃画像形状（label=燃 v0.46 a0.68，主色暖区 H≈17°，强调色冷区环形差 ≥90°）；定性的是输出 token 上限，不是画像内容',
  source: 'fixture',
};

// ---------------------------------------------------------------- 主流程
let failures = 0;
const car = await startSidecar();
try {
  const doc = await fetchLyric(car, '347230');
  if (!doc || !doc.lines || !doc.lines.length) throw new Error('wy:347230 取不到词（lx/网络？）');
  if (!/海阔天空|天空海阔/.test(textOf(doc))) throw new Error('wy:347230 的词不像海阔天空，停（不烧 token）');
  const last = doc.lines[doc.lines.length - 1];
  const durationMs = Math.round((Number(last.end) || Number(last.start) || 0) * 1000);
  const reference = fs.readFileSync(deploy + '/assets/lyric/layer-template.js', 'utf8');
  console.log('song 燃: wy:347230 lines=' + doc.lines.length + ' 时长≈' + (durationMs / 1000).toFixed(0)
    + 's ref=layer-template.js(' + reference.length + 'ch) 预算 ' + budget.used + '/' + STEP3_CAP + ' 已用 [诊断模式]');

  const mark = car.logs.length;
  const started = Date.now();
  // maxTokens 不发：吃边车默认定档（定性对象就是它）；retry:false 关换模型重试（质量重试是
  // M24 产品行为关不掉，预留 2 发）；timeoutMs=600000 与真生成沙箱 ini 同档。
  // 🚨 套件→边车这一跳的超时必须覆盖「首发 + 质量重试」= 2×600s + 宽限（照内核等待窗
  //    口径 1260s）——round1 实测教训：设 660s 时首发 ~570s 回来、质量重试还在飞，
  //    套件自己先超时把边车带走了（H30 的坑要按最坏尝试数算，不只按单发算）。
  let got = null;
  let callError = null;
  try {
    got = await car.call('POST', '/v1/llm/animation', {
      base: GATEWAY, model: MODEL, keyRequired: false,
      song: { name: '海阔天空', singer: 'Beyond', durationMs },
      lyrics: doc, reference, referenceName: 'layer-template.js', hint: '',
      mood: PROFILE, clockHz: 30, trackKey: 'wy:347230', prompt: '',
      retry: false, models: [MODEL], timeoutMs: 600000,
    }, 1260000);
  } catch (error) {
    callError = error;
  }
  const ms = Date.now() - started;
  const newLogs = car.logs.slice(mark);
  const countOf = (re) => newLogs.filter((l) => re.test(l)).length;
  // 上游请求数 = 首发 1 + 质量重试 + 换模型重试（超时/无响应的请求没有 diag，按 retry 日志计）。
  // 🚨 失败路径也记账：请求已发出就是发了（round1 教训：FATAL 路径漏记，账本 0 实际 2）。
  const requests = 1 + countOf(/^llm: quality retry /) + countOf(/^llm: retry /);
  record(requests, {
    phase: 'pass2-diag', song: 'ran', id: '347230', model: MODEL, ms,
    status: got ? got.status : 'harness-error',
    note: callError ? String(callError.message || callError).slice(0, 120) : undefined,
  });
  if (callError) throw callError;
  const n = readBudget().used;
  const file = path.join(out, 'pass2-diag-' + n + '.json');
  fs.writeFileSync(file, JSON.stringify({
    song: { tag: 'ran', id: '347230', name: '海阔天空' },
    request: { model: MODEL, maxTokens: '(边车默认)', durationMs, moodSource: 'fixture' },
    ms, requests, response: got.json,
  }, null, 2), 'utf8');
  console.log('HTTP ' + got.status + ' ' + ms + 'ms 上游请求 ' + requests + ' 发 -> ' + file);
  console.log('边车日志原文（本次请求新增的 llm: 行）：');
  for (const l of newLogs) if (/^llm:/.test(l)) console.log('  | ' + l);
  const r = got.json || {};
  console.log('ok=' + r.ok + ' qualityRetried=' + !!r.qualityRetried
    + ' problem=' + (r.problem || '-') + ' error=' + (r.error || '-')
    + ' usage=' + JSON.stringify(r.usage || null));
  const diagLines = newLogs.filter((l) => /^llm: pass2 diag /.test(l));
  console.log('\n定性结论行（finish_reason 原文）：');
  for (const l of diagLines) console.log('  ' + l);
  if (!diagLines.length) console.log('  （无 diag 行——请求没拿到响应？看 error/超时）');
} catch (error) {
  failures++;
  console.error('FATAL ' + ((error && error.stack) || error));
} finally {
  await stopSidecars();
}
const keysAfter = sizeOf(llmKeysPath);
console.log('\nllm-keys.dat ' + keysBefore + '->' + keysAfter + 'B（只 stat；本 harness 不碰用户目录）');
if (keysBefore !== keysAfter) { failures++; console.log('FAIL llm-keys.dat 字节数变了'); }
console.log('本轮累计发数 ' + readBudget().used + '/' + STEP3_CAP + '；' + (failures ? failures + ' FAILURE(S)' : 'OK（诊断模式：结论看上方 finish_reason 原文）'));
process.exit(failures ? 1 : 0);