// M29 收尾第三步 · 内核动画等待窗验收（HANDOFF §4.5 第 14 条，2026-11-23）。
//
// 缺陷：Core.cs LlmPost 等待 = 请求 timeoutMs + 60s 宽限（M31 口径），但 llm_timeout 是
//   **每次网关请求**的超时——M24 质量重试会再发一次（M16.5 换模型重试还会翻倍）。上轮悲
//   Pass 2 首发 536.7s + 质量重试进行中，内核 660.1s 窗到点报「边车没有响应（ready）」，
//   边车没崩，是窗口太短。
// 修法：等待窗 = sidecarMs × 最坏尝试数 + 宽限（按请求推导，不写死常数）：
//   mood 路由恒 1（边车不重试）；animation 路由 2（质量重试），retry 开且有别的模型 → 4。
//
// 证明口径（照 H27 的 N=1 真等待手法，零 token）：
//   沙箱 ini llm_timeout=80 → 旧窗 80+60=140s，新窗 2×80+60=220s。
//   假网关第一发延迟 75s 回**语法错脚本**（逼出 M24 质量重试），第二发延迟 75s 回合格脚本
//   → 总时长 ~152s：**旧窗必死（140s 到点放弃）、新窗必活（220s 内跑完）**。
//   断言成功 + 恰好两发 + 耗时 >140s（旧窗上限）+ 无「边车没有响应」。
//   静态断言证推导式本身（×尝试数、mood=1、无写死常数）。
//
// 手法：真 exe（部署副本）+ 真边车 + 127.0.0.1 假网关；用户 ini/llm*/ini.bak 走 lib 挪盘盾，
//   生成产物（ai-lyric-*.js 时间戳路，lyric_library=0）跑完收走；音乐暂停缓解照 m31 B 组
//   （避开 §4.5 第 8 条 fallback 5XX 崩溃）。要网络 + 部署 lx\ 音源脚本（wy:347230 取词）。
// 🚨 后台跑+轮询，绝不绑短 shell 超时（本套件 ~3.5 分钟）；带现场断言，须等别的套件跑完再跑。
// 跑法：node tests/m31/wait-window.mjs
// 产物：out/wait-window.log / out/ww-drive.js（gitignored）。
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, execSync } from 'node:child_process';
import { shieldIni, shieldLlm, shieldDataBaks } from '../lib/ini.mjs';
import {
  exe, deploy, iniPath, dataDir, llmJsonPath as jsonPath, llmKeysPath as keysPath,
  sampleLayer, lyricRoot, lxRoot, ffmpeg, suiteDir, outDir, sizeOf,
} from '../lib/env.mjs';

const root = suiteDir(import.meta.url);
const repoRoot = path.resolve(root, '..', '..');
const out = outDir(import.meta.url);
const sample = fs.readFileSync(sampleLayer, 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (file) => (fs.existsSync(file)
  ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : '(absent)');
const line = (text, re) => (text.match(re) || [''])[0];

let failures = 0, checks = 0, skips = 0;
const check = (ok, label, extra) => {
  checks++;
  if (!ok) failures++;
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? '   [' + String(extra).slice(0, 260) + ']' : ''));
};
const skip = (label, reason) => { skips++; console.log('SKIP ' + label + '   [' + reason + ']'); };

function userInstanceRunning() {
  try {
    const text = execSync('tasklist /FI "IMAGENAME eq penguin-wall.exe" /NH', { encoding: 'utf8' });
    return /penguin-wall\.exe/i.test(text);
  } catch (error) { return false; }
}
if (userInstanceRunning()) {
  console.error('用户自己的 penguin-wall.exe 正在跑：请先托盘退出再跑本验收（绝不杀用户进程）。');
  process.exit(2);
}

// ---------------------------------------------------------------- S 静态：推导式定档
console.log('\n---- S) 静态定档 ----');
const coreSrc = fs.readFileSync(path.join(repoRoot, 'src/Core.cs'), 'utf8');
check(/sidecarMs \* attempts \+ AnimationGraceMs/.test(coreSrc),
  'S1 等待窗 = sidecarMs × 尝试数 + 宽限（推导式，不是写死常数）',
  line(coreSrc, /.*sidecarMs \* attempts.*/));
check(/int attempts = 1;/.test(coreSrc) && /if \(route == "\/v1\/llm\/animation"\)/.test(coreSrc)
  && /attempts = 2;/.test(coreSrc) && /attempts = 4;/.test(coreSrc),
  'S2 尝试数按请求推导：mood 恒 1；animation 2（质量重试）；换模型重试开且有别的模型 → 4');
check(!/Post\(route, payload, sidecarMs \+ AnimationGraceMs/.test(coreSrc),
  'S3 旧「单发 timeout + 宽限」窗已不存在');
const exeMtime = fs.existsSync(exe) ? fs.statSync(exe).mtimeMs : 0;
const srcMtime = fs.statSync(path.join(repoRoot, 'src/Core.cs')).mtimeMs;
check(exeMtime >= srcMtime,
  'S4 部署 exe 不早于 Core.cs 源码（H28：先 build.cmd 再跑）',
  'exe=' + new Date(exeMtime).toISOString() + ' src=' + new Date(srcMtime).toISOString());

// ---------------------------------------------------------------- 现场快照
const keysBefore = sizeOf(keysPath);
const jsonHashBefore = sha(jsonPath);
const iniHashBefore = sha(iniPath);
const inventory = (dir) => {
  if (!fs.existsSync(dir)) return {};
  const map = {};
  for (const name of fs.readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = fs.statSync(full);
    if (st.isFile()) map[name] = st.size + '@' + Math.round(st.mtimeMs);
  }
  return map;
};
const lyricBefore = inventory(lyricRoot);
const lxBefore = inventory(lxRoot);
console.log('scene: llm-keys.dat=' + keysBefore + 'B, llm.json sha=' + jsonHashBefore.slice(0, 12)
  + ', ini sha=' + iniHashBefore.slice(0, 12));

// ---------------------------------------------------------------- 假网关（延迟响应）
const DELAY_MS = 75000;   // 每发 75s < llm_timeout=80s（边车不超时）；两发 ~150s > 旧窗 140s
async function fakeServer() {
  const seen = [];
  const sockets = new Set();
  let chatCount = 0;
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const entry = { url: req.url, body: text ? JSON.parse(text) : null, at: Date.now() };
      seen.push(entry);
      if (/\/models$/.test(req.url)) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ object: 'list', data: [{ id: 'ww-m1' }, { id: 'ww-m2' }] }));
        return;
      }
      chatCount++;
      const mine = chatCount;
      setTimeout(() => {
        const content = mine === 1
          ? sample + '\nfunction broken( {'                    // 语法错 → M24 质量重试
          : '```js\n' + sample + '\n```';                      // 合格 → 已换上
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          model: 'ww-m1',
          choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
          usage: { prompt_tokens: 900, completion_tokens: 800 },
        }));
      }, DELAY_MS);
    });
  });
  server.on('connection', (socket) => { sockets.add(socket); socket.on('close', () => sockets.delete(socket)); });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    seen,
    close: () => new Promise((done) => { for (const s of sockets) s.destroy(); server.close(done); }),
  };
}
const genCalls = (server) => server.seen.filter((one) => /\/chat\/completions$/.test(one.url)
  && one.body && one.body.max_tokens > 1);
/** 日志时刻 HH:MM:SS.mmm -> 当日毫秒（跨午夜回绕修正）。 */
function logMs(log, re) {
  const m = log.match(re);
  if (!m) return null;
  const t = log.slice(0, m.index).split('\n').pop();
  const tm = t.match(/^(\d{2}):(\d{2}):(\d{2})\.(\d{3})/);
  if (!tm) return null;
  return ((+tm[1]) * 3600 + (+tm[2]) * 60 + (+tm[3])) * 1000 + (+tm[4]);
}

// ---------------------------------------------------------------- 面板驱动（照 m31 壳子）
const DRIVER_HEAD = `
(function () {
  var post = function (t) { window.chrome.webview.postMessage(JSON.stringify({ cmd: 'log', text: 'probe: ' + t })); };
  var q = function (sel) { return document.querySelector(sel); };
  function setInput(field, value) {
    var el = q('[data-llm="' + field + '"]');
    if (!el) return false;
    if (el.tagName === 'SELECT') {
      var found = false;
      for (var i = 0; i < el.options.length; i++) if (el.options[i].value === value) { found = true; break; }
      if (!found) { var opt = document.createElement('option'); opt.value = value; opt.textContent = value; el.appendChild(opt); }
      el.value = value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    var setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  function setProvider(id) {
    var el = q('[data-llm="provider"]');
    if (!el) return false;
    el.value = id;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  function statusText() {
    var fields = q('.llm-fields');
    if (!fields || !fields.parentNode) return '';
    var warn = fields.parentNode.querySelector('.warn-line');
    return warn ? warn.textContent : '';
  }
  function openSettings() {
    var nav = q('[data-view="settings"]');
    if (nav && !q('.llm-fields')) nav.click();
    return !!q('.llm-fields');
  }
  function click(sel) { var el = q(sel); if (!el || el.disabled) return false; el.click(); return true; }
  var steps = [];
  var at = 0;
  function tick() {
    if (at >= steps.length) return;
    var step = steps[at++];
    try { step(); } catch (error) { post('driver error: ' + error); }
    if (at < steps.length) setTimeout(tick, 900);
  }
  setTimeout(tick, 300);
`;

// ---------------------------------------------------------------- R 真程序：质量重试跑满旧窗之外
console.log('\n---- R) 真程序（llm_timeout=80，两发各 75s，旧窗 140s 必死 / 新窗 220s 必活）----');
let networkOk = false;
try {
  const response = await fetch('https://music.163.com/api/song/lyric?id=347230&lv=1',
    { signal: AbortSignal.timeout(8000) });
  networkOk = response.ok;
} catch (error) { console.log('  netease unreachable: ' + error.message); }

const ini = shieldIni();
const llmShield = shieldLlm();
const userBaks = shieldDataBaks(path.join(out, 'user-baks-ww'));
const baksBefore = fs.existsSync(dataDir)
  ? fs.readdirSync(dataDir).filter((n) => /^penguin-wall\.ini\.bak-/.test(n)) : [];
const aiFiles = () => (fs.existsSync(lyricRoot)
  ? fs.readdirSync(lyricRoot).filter((n) => /^ai-lyric-.*\.js$/.test(n)) : []);
const before = aiFiles();
const created = [];
const wall = path.join(out, 'wall-ww');
fs.mkdirSync(wall, { recursive: true });
fs.writeFileSync(path.join(wall, 'ww-wall.html'),
  '<!doctype html><meta charset="utf-8"><title>ww wall</title><body style="background:#101418"></body>\n');
const win = (p) => p.replace(/\//g, '\\');
// 沙箱 ini：llm_timeout=80（旧窗 140s / 新窗 220s 的分界实验档）；llm_magpie_retry=0 隔离
// 质量重试（尝试数=2）；lyric_library=0 走时间戳文件路（不碰库索引，产物跑完收走）。
fs.writeFileSync(iniPath, [
  'lyrics=1', 'lyric_layer=', 'lyric_topmost=0', 'media_keys=0',
  'pause_maximized=0', 'pause_fullscreen=0', 'music_volume=0',
  'folders=' + win(wall), 'ffmpeg_path=' + win(ffmpeg),
  'lyric_library=0', 'llm_timeout=80', 'llm_magpie_retry=0',
].join('\r\n') + '\r\n', 'utf8');

let runLog = '';
let server = null;
try {
  if (!networkOk) {
    for (const label of ['R1', 'R2', 'R3', 'R4', 'R5', 'R6', 'R7'])
      skip(label + ' 真程序等待窗', '网络不可达，wy:347230 取不了词');
  } else {
    server = await fakeServer();
    const drive = path.join(out, 'ww-drive.js');
    fs.writeFileSync(drive, DRIVER_HEAD + [
      'steps.push(function () { post("nav " + openSettings()); });',
      'steps.push(function () { post("provider " + setProvider("magpie")); });',
      'steps.push(function () {',
      '  var ok = setInput("base", ' + JSON.stringify(server.url + '/v1') + ');',
      '  ok = setInput("model", "ww-m1") && ok;',
      '  post("filled " + ok);',
      '});',
      // 歌词要等边车取回来：点到「正在生成」为止（照 m31 tryGenerate）。
      'steps.push(function tryGenerate(attempt) {',
      '  attempt = attempt || 0;',
      '  var s = statusText();',
      '  if (s.indexOf("正在生成") >= 0 || s.indexOf("已换上") >= 0 || s.indexOf("没成功") >= 0) { post("generate started"); return; }',
      '  if (attempt >= 40) { post("generate never started"); return; }',
      '  post("generate click " + click(\'[data-cmd="lyricAi"]\'));',
      '  setTimeout(function () { tryGenerate(attempt + 1); }, 2500);',
      '});',
      // 音乐暂停缓解（m31 B 组）：等到「正在生成」才 toggle 一次，完成分支里恢复。
      'steps.push(function pauseMusic(attempt) {',
      '  attempt = attempt || 0;',
      '  var s = statusText();',
      '  if (s.indexOf("正在生成") >= 0) {',
      '    window.chrome.webview.postMessage(JSON.stringify({ cmd: "music", action: "toggle" }));',
      '    post("music toggle -> pause for the wait");',
      '    return;',
      '  }',
      '  if (s.indexOf("没成功") >= 0 || s.indexOf("已换上") >= 0 || attempt >= 80) { post("music pause skipped, status=" + s); return; }',
      '  setTimeout(function () { pauseMusic(attempt + 1); }, 1000);',
      '});',
      'steps.push(function waitDone() {',
      '  var s = statusText();',
      '  if (s.indexOf("已换上") < 0 && s.indexOf("没成功") < 0) { setTimeout(waitDone, 2000); return; }',
      '  post("done status=" + s);',
      '  window.chrome.webview.postMessage(JSON.stringify({ cmd: "music", action: "toggle" }));',
      '  post("music toggle -> resume after the wait");',
      '});',
    ].join('\n') + '\n})();\n', 'utf8');
    const logFile = path.join(out, 'wait-window.log');
    fs.rmSync(logFile, { force: true });
    console.log('  run: 两发各 75s（~150s 总时长），--seconds 210，假网关零 token...');
    const child = spawn(exe, ['--music-lx', 'wy:347230:320k', '--music-volume', '0',
      '--eval-file', drive, '--no-tray', '--no-dialog', '--no-we-library',
      '--seconds', '210', '--log', logFile], { stdio: 'ignore' });
    await new Promise((resolve) => {
      let done = false;
      const finish = () => { if (!done) { done = true; resolve(); } };
      child.on('exit', finish);
      setTimeout(() => {
        if (!done) { try { execSync('taskkill /PID ' + child.pid + ' /T /F', { stdio: 'ignore' }); } catch (e) { } }
        finish();
      }, 280000);
    });
    await wait(1500);
    runLog = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
    created.push(...aiFiles().filter((n) => !before.includes(n)));

    const chats = genCalls(server);
    const tAsk = logMs(runLog, /llm: asking/);
    const tDone = logMs(runLog, /probe: done status=/);
    const elapsedMs = tAsk !== null && tDone !== null ? tDone - tAsk : null;
    console.log('  elapsed asking->done: ' + elapsedMs + 'ms（旧窗上限 140000ms，新窗上限 220000ms）');
    check(/probe: done status=已换上/.test(runLog),
      'R1 质量重试在等待窗内跑完成功（旧窗 140s 会在重试中途放弃）', line(runLog, /probe: done status.*/));
    check(chats.length === 2 && chats[0].body.model === 'ww-m1' && chats[1].body.model === 'ww-m1'
      && JSON.stringify(chats[1].body.messages).includes('上次的问题'),
      'R2 恰好两发同一模型（M24 质量重试，第二发带「上次的问题」）',
      chats.map((c) => c.body.model).join(' -> '));
    check(elapsedMs !== null && elapsedMs > 140000,
      'R3 总耗时 >140s（= 旧窗 timeout+60 上限——旧窗必死的场景真跑活了）', elapsedMs + 'ms');
    // R4 只扫生成窗（llm: asking 起）：启动时面板 bootstrap 快于边车就绪的
    // 「边车没有响应（starting）」是正常噪声（H30 ②教训：跨阶段扫全量日志会假失败）。
    const askIdx = runLog.indexOf('llm: asking');
    const genWindow = askIdx >= 0 ? runLog.slice(askIdx) : runLog;
    check(!/边车没有响应/.test(genWindow),
      'R4 生成窗内无「边车没有响应」（内核没有先于边车放弃）');
    check(/llm: quality retry ww-m1 after syntax/.test(runLog),
      'R5 质量重试日志原文', line(runLog, /llm: quality retry.*/));
    check(chats.length === 2 && chats.every((c) => c.body.max_tokens === 16000),
      'R6 两发 max_tokens=16000（内核 llm_tokens 默认 8000→16000 端到端生效）',
      chats.map((c) => c.body.max_tokens).join(','));
    check(/music: panel pause/.test(runLog),
      'R7 生成期间音乐已暂停（m31 缓解，避开 fallback 5XX 崩溃）', line(runLog, /music: panel pause.*/));
  }
} finally {
  if (server) await server.close();
  await wait(800);
  for (let attempt = 0; attempt < 5; attempt++) {
    llmShield.restore();
    await wait(400);
    if (sha(jsonPath) === jsonHashBefore && sizeOf(keysPath) === keysBefore) break;
  }
  ini.restore();
  for (const name of created) {
    try { fs.rmSync(path.join(lyricRoot, name)); } catch (error) { /* already gone */ }
  }
  if (fs.existsSync(dataDir)) {
    for (const name of fs.readdirSync(dataDir)) {
      if (/^penguin-wall\.ini\.bak-/.test(name) && baksBefore.indexOf(name) < 0) {
        try { fs.rmSync(path.join(dataDir, name), { force: true }); } catch (error) { }
      }
    }
  }
  userBaks.restore();
}

// ---------------------------------------------------------------- Z 现场完整性
console.log('\n---- Z) 现场完整性 ----');
check(keysBefore === 284 && sizeOf(keysPath) === 284, 'Z1 llm-keys.dat 284->284（只 stat）',
  keysBefore + '->' + sizeOf(keysPath));
check(sha(jsonPath) === jsonHashBefore, 'Z2 用户 llm.json 逐字节原样');
check(sha(iniPath) === iniHashBefore, 'Z3 ini 逐字节原样（无 llm_timeout=80 等测试值残留）');
const sameInventory = (a, b) => JSON.stringify(Object.keys(a).sort().map((k) => [k, a[k]]))
  === JSON.stringify(Object.keys(b).sort().map((k) => [k, b[k]]));
check(sameInventory(lyricBefore, inventory(lyricRoot)) && sameInventory(lxBefore, inventory(lxRoot)),
  'Z4 用户 lyric\\ / lx\\ 原位（测试产物已收走）');
check(!userInstanceRunning(), 'Z5 无残留 penguin-wall 进程');

console.log('\n' + (failures === 0 ? 'ALL PASS' : failures + ' FAILURE(S)')
  + '  (' + (checks - failures) + '/' + checks + ' assertions' + (skips ? ', ' + skips + ' SKIP' : '') + ')');
console.log('log: ' + path.join(out, 'wait-window.log'));
process.exit(failures === 0 ? 0 : 1);