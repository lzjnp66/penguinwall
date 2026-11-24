// M29 收尾第四步 · 第 5 发定性（2026-11-24，预算 4/5 已用，余量 1 发改作定性——如实登记）。
//
// 背景：run-real 4 发实测，bailian-token-plan/deepseek-v4.1-flash-1017 的上游把 max_tokens
//   记在 **reasoning + 正文合计**上（与 qwen3.8-flash 经同网关「记正文、reasoning 另计」不同，
//   H26 口径在这个上游不适用）：Pass 2 两发 16000 额度全被默认思考吃光 → HTTP 502 空回复
//   （~74s，网关原话「the whole output spent on reasoning … raise max_tokens … or ask for
//   less reasoning」）；Pass 1 的 2000 额度同样不够（悲 finish=length reasoning 1846+正文 154）。
// 本 harness：按网关自己的建议①「raise max_tokens」验一发——**直连网关单发** Pass 2 请求
//   （max_tokens=32000，边车钳制上限档），不经边车 generate()——那是刻意的：产品质量重试
//   关不掉，走边车若首发改错会再发一发突破 5 发上限；直连保证**恰好 1 个上游请求**。
//   提示词组装与产品同路（core/llm.mjs buildMessages/renderPrompt + 部署 v3 模板 + 画像
//   fixture + layer-template.js 参考），定性的是上游 token 口径，不是产品链路。
// 🚨 预算：step4 账本（out/step4-budget.json）gate(1)，发前 used+1>5 即拒。发后立即落账。
// 隔离：只起沙箱边车取词（零 token），不读不写用户 llm.json/ini/core.db/lyric\；跑完核 keys 284。
// 跑法：node tests/m29/step4-diag.mjs   （后台跑+轮询；32000 token 最坏 ~600s）
// 产物：out/step4-diag-5.json（完整响应）+ out/sidecar-s4diag/sidecar.log。
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { deploy, lxRoot, ffmpeg, suiteDir, outDir, nodeExe, llmKeysPath, sizeOf } from '../lib/env.mjs';
import { transportJson, buildMessages, renderPrompt, endpointOf, checkScript, stripFences, NO_AUDIO_SUMMARY } from '../../core/llm.mjs';
import { readBudget, gate, record, STEP4_CAP } from './step4-budget.mjs';

const root = suiteDir(import.meta.url);
const out = outDir(import.meta.url);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const GATEWAY = process.env.PENGUIN_GATEWAY || 'http://127.0.0.1:3425/v1';
const MODEL = process.env.PENGUIN_MODEL || 'bailian-token-plan/deepseek-v4.1-flash-1017';
const MAX_TOKENS = 32000;   // 边车钳制上限档（256..32000），网关建议①的验证值
const TOKEN = 'm29real-' + crypto.randomBytes(12).toString('hex');

let budget;
try { budget = gate(1, 'step4 第 5 发定性（max_tokens=32000）'); }
catch (error) { console.error(String(error.message || error)); process.exit(2); }
const keysBefore = sizeOf(llmKeysPath);

// ---------------------------------------------------------------- 前置（零 token）
{
  const res = await transportJson(GATEWAY.replace(/\/+$/, '') + '/models', { method: 'GET', timeoutMs: 10000 });
  if (res.status !== 200) { console.error('网关 /models HTTP ' + res.status); process.exit(2); }
  const ids = (JSON.parse(res.body).data || []).map((m) => m.id);
  if (ids.indexOf(MODEL) < 0) { console.error('网关没有 ' + MODEL + '，实际：' + ids.join(', ')); process.exit(2); }
  console.log('gateway: ' + GATEWAY + ' model=' + MODEL + ' max_tokens=' + MAX_TOKENS + ' 预算 ' + budget.used + '/' + STEP4_CAP);
}

// ---------------------------------------------------------------- 沙箱边车取词（零 token，照 pass2-diag）
const sidecars = [];
async function startSidecar() {
  const dir = path.join(out, 'sidecar-s4diag');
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
  const sink = fs.createWriteStream(path.join(dir, 'sidecar.log'));
  child.stdout.on('data', (c) => sink.write(c));
  child.stderr.on('data', (c) => sink.write(c));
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
  if (!port) throw new Error('边车没起来（看 ' + dir + '/sidecar.log）');
  const base = 'http://127.0.0.1:' + port;
  return {
    dir,
    call: async (route) => {
      const res = await transportJson(base + route, { method: 'GET', headers: { 'x-penguin-token': TOKEN }, timeoutMs: 30000 });
      return { status: res.status, json: JSON.parse(res.body) };
    },
  };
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

// ---------------------------------------------------------------- 画像 fixture（照 pass2-diag 燃画像形状）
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
  basis: '诊断 fixture：照收尾第二步真 Pass 1 燃画像形状；定性的是上游 max_tokens 口径（reasoning+正文合计），不是画像内容',
  source: 'fixture',
};

// ---------------------------------------------------------------- 主流程
let failures = 0;
const car = await startSidecar();
try {
  let doc = null;
  for (let i = 0; i < 24 && !doc; i++) {
    const got = await car.call('/v1/lyric?source=wy&id=347230');
    if (got.status === 200 && got.json.ok && got.json.doc) doc = got.json.doc;
    else await wait(500);
  }
  if (!doc || !doc.lines || !doc.lines.length) throw new Error('wy:347230 取不到词（lx/网络？）');
  const text = doc.lines.map((l) => l.text || '').join('\n');
  if (!/海阔天空|天空海阔/.test(text)) throw new Error('wy:347230 的词不像海阔天空，停（不烧 token）');

  // 提示词组装与产品同路：部署 v3 模板（去 version 头）+ renderPrompt + buildMessages。
  const tpl = fs.readFileSync(deploy + '/assets/prompts/lyric-animation.md', 'utf8');
  if (!tpl.startsWith('version: animation-v3')) throw new Error('部署模板不是 v3——先 build.cmd');
  const body = tpl.slice(tpl.indexOf('\n') + 1).replace(/^\s*\n/, '');
  const system = renderPrompt(body, { clockHz: 30, hasAudio: false, audioSummary: NO_AUDIO_SUMMARY });
  const reference = fs.readFileSync(deploy + '/assets/lyric/layer-template.js', 'utf8');
  const messages = buildMessages({
    song: { name: '海阔天空', singer: 'Beyond' }, lyrics: doc, reference,
    referenceName: 'layer-template.js', hint: '', system, mood: PROFILE,
  });
  console.log('song 燃: wy:347230 lines=' + doc.lines.length + ' system=' + system.length + 'ch user=' + messages[1].content.length + 'ch [诊断模式：直连单发，恰好 1 请求]');

  const started = Date.now();
  let got = null;
  let callError = null;
  try {
    got = await transportJson(endpointOf(GATEWAY), {
      method: 'POST',
      headers: { 'content-type': 'application/json' },   // magpie 免 key 通道，不发 Authorization
      body: JSON.stringify({ model: MODEL, messages, stream: false, temperature: 0.8, max_tokens: MAX_TOKENS }),
      timeoutMs: 600000,
    });
  } catch (error) { callError = error; }
  const ms = Date.now() - started;
  // 🚨 请求已发出就是发了：成功/失败都立即落账（第三步教训）。直连单发，无重试机制，恒 1。
  record(1, {
    phase: 'step4-diag', song: 'ran', id: '347230', model: MODEL, maxTokens: MAX_TOKENS, ms,
    status: got ? got.status : 'harness-error',
    note: callError ? String(callError.message || callError).slice(0, 120) : '余量 1 发改作定性（网关建议①raise max_tokens 验证）',
  });
  if (callError) throw callError;

  const file = path.join(out, 'step4-diag-5.json');
  fs.writeFileSync(file, JSON.stringify({
    request: { model: MODEL, maxTokens: MAX_TOKENS, moodSource: 'fixture', promptVersion: 'animation-v3' },
    ms, response: JSON.parse(got.body),
  }, null, 2), 'utf8');
  const json = JSON.parse(got.body);
  const choice = json.choices && json.choices[0];
  const raw = (choice && choice.message && (choice.message.content || '')) || '';
  const reasoning = (choice && choice.message && (choice.message.reasoning_content || choice.message.reasoning)) || '';
  const usage = json.usage || null;
  console.log('HTTP ' + got.status + ' ' + ms + 'ms -> ' + file);
  console.log('finish_reason=' + (choice && choice.finish_reason) + ' contentChars=' + raw.length
    + ' reasoningChars=' + reasoning.length + ' usage=' + JSON.stringify(usage));
  if (json.error) console.log('上游错误原文: ' + JSON.stringify(json.error).slice(0, 400));
  if (raw.trim()) {
    const script = stripFences(raw);
    let syntax = 'ok';
    let warnings = [];
    try { warnings = checkScript(script); } catch (error) { syntax = String(error.message || error); }
    console.log('脚本: ' + script.length + ' chars（v3 目标 ≤12000/硬上限 16000） syntax=' + syntax
      + ' warnings=' + JSON.stringify(warnings));
    console.log('首行: ' + script.split('\n')[0]);
  }
  console.log('\n本轮累计发数 ' + readBudget().used + '/' + STEP4_CAP);
} catch (error) {
  failures++;
  console.error('FATAL ' + ((error && error.stack) || error));
} finally {
  await stopSidecars();
}
const keysAfter = sizeOf(llmKeysPath);
console.log('llm-keys.dat ' + keysBefore + '->' + keysAfter + 'B（只 stat；本 harness 不碰用户目录）');
if (keysBefore !== keysAfter) { failures++; console.log('FAIL llm-keys.dat 字节数变了'); }
console.log(failures ? failures + ' FAILURE(S)' : 'OK（诊断模式：结论看上方 finish_reason/usage 原文）');
process.exit(failures ? 1 : 0);