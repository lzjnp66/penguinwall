// M31 验收：Magpie 原生适配（docs/upgrade-plan.md §2.11 三条缺口）。
//
//   缺口 1：预设 magpie 空 key 直接可用 —— 目录 JSON 与内置兜底表都 keyRequired:false，
//           复用 ollama/lmstudio 的免 key 通道；GUI 真程序选预设 + 填地址 + 空 key，
//           「测试连接」与「AI 写动画」两条路都走通（不再被「先填密钥」Toast 拦）。
//   缺口 2：占位符端口 8080 → 3425，并注明「以你网关实际端口为准」（静态 + 活 DOM 各验一遍）。
//   缺口 3：llm_timeout 默认 180→300（实测 qwen3.8-flash 单次 174.6s，约 1.7 倍余量）、
//           边车钳制上限 300→600；超时**不**自动换模型重试（手动单次动作 / 上游可能已耗
//           token / Essential 档 2~3 并发 / 换慢模型照样超时），文案说人话给可操作建议。
//
// 手法：
//   - 静态：六处产品改动逐一定档核对（含依据注释）。
//   - 边车直调（真 core/llm.mjs + 假接口 + 计时器捕获）：默认 300000 / 上限钳 600000 /
//     下限钳 5000，各证「只发一次、不重试、retryable:false、文案正确」。
//   - 真网关 smoke：边车 test() 打 http://127.0.0.1:3425/v1（max_tokens:1，便宜）；
//     网关不在就如实 SKIP。**真生成（174s+、烧 token）本轮不跑**，如实标注。
//   - GUI 真程序三跑（假 OpenAI 接口，抄 m16b 骨架）：
//       A 预设 magpie 空 key：测试连接 + 生成并应用都通，请求无 Authorization；
//       C 重试对照组：429 → 换模型重试成功（证明重试机制是armed的，超时不重试是决策不是坏了）；
//       B 超时：ini 不放 llm_timeout（吃 C# 默认 300），假接口挂死 → 300 秒后报错，
//         只发一次、无 llm: retry、面板文案含「300 秒 / llm_timeout / 更快的模型」。
//         生成开始后经面板 toggle 暂停音乐、跑完恢复——避开既有边车崩溃 bug（流媒体
//         上游 5XX → fallback.mjs ffmpeg 兜底 unhandled rejection → exit(1) 重启，
//         HANDOFF §4.5 已知未修复，非 M31 引入，本轮不修）。
//
// 前置：部署就绪（先 build.cmd）；GUI 三跑要网络 + 部署 lx\ 音源脚本（--music-lx wy:347230
// 取词，与 m16b 同路）；真网关 smoke 要本机 Magpie 网关在 3425  listening。缺前置如实 SKIP。
// 红线：不读/不打印密钥；data\llm.json 与 llm-keys.dat shield 后原样还原（逐字节核对）；
// ini.bak-* 挪开放回；只跑部署副本；不杀用户进程（跑前 tasklist 核验，有人在用就退出）。
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, execSync } from 'node:child_process';
import { shieldIni, shieldLlm, shieldDataBaks } from '../lib/ini.mjs';
import {
  exe, iniPath, dataDir, llmJsonPath as jsonPath, llmKeysPath as keysPath,
  sampleLayer, lyricRoot, lxRoot, suiteDir, outDir, sizeOf,
} from '../lib/env.mjs';
import { createLlm } from '../../core/llm.mjs';

const root = suiteDir(import.meta.url);
const repoRoot = path.resolve(root, '..', '..');
const out = outDir(import.meta.url);
const sample = fs.readFileSync(sampleLayer, 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (file) => (fs.existsSync(file)
  ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : '(absent)');

let failures = 0;
let checks = 0;
let skips = 0;
const check = (ok, label, extra) => {
  checks++;
  if (!ok) failures++;
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? '   [' + String(extra).slice(0, 260) + ']' : ''));
};
const skip = (label, reason) => {
  skips++;
  console.log('SKIP ' + label + '   [' + reason + ']');
};
const line = (text, re) => (text.match(re) || [''])[0];

// ---------------------------------------------------------------- 跑前核验：不杀用户进程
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

// ---------------------------------------------------------------- 现场快照（只 stat/哈希，不打印内容）
const keysBefore = sizeOf(keysPath);
const jsonHashBefore = sha(jsonPath);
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
const lyricBefore = inventory(lyricRoot);
const lxBefore = inventory(lxRoot);
console.log('scene: llm-keys.dat=' + keysBefore + ' bytes, llm.json sha=' + jsonHashBefore.slice(0, 12)
  + ', ini sha=' + iniHashBefore.slice(0, 12));

// ---------------------------------------------------------------- fake OpenAI endpoint（支持挂死）
async function fakeServer(reply, port) {
  const seen = [];
  const sockets = new Set();
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const entry = {
        method: req.method,
        url: req.url,
        auth: req.headers.authorization,
        body: text ? JSON.parse(text) : null,
      };
      seen.push(entry);
      const answer = reply(entry, seen.length);
      if (answer && answer.hang) return;                 // 故意不回话：等边车自己超时
      res.writeHead(answer.status || 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(answer.json));
    });
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  // WHATWG fetch 的禁连端口表（IRC 的 6666 等）：随机端口撞上它，边车 fetch 直接
  // 回「bad port」，整条链假失败（第二轮就撞过 6666）。撞了就换一个再听。
  const BAD_PORTS = new Set([1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53,
    69, 77, 79, 87, 95, 101, 102, 103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137,
    139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532, 540, 548, 554,
    556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723, 2049, 3659, 4045, 5060,
    5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6697, 10080]);
  for (;;) {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(port || 0, '127.0.0.1', resolve);
    });
    if (!BAD_PORTS.has(server.address().port)) break;
    await new Promise((done) => server.close(done));
  }
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    port: server.address().port,
    seen,
    close: () => new Promise((done) => {
      for (const socket of sockets) socket.destroy();
      server.close(done);
    }),
  };
}

const modelsAnswer = (ids) => ({ json: { object: 'list', data: ids.map((id) => ({ id })) } });
const scriptAnswer = (model) => ({
  json: {
    model,
    choices: [{ message: { role: 'assistant', content: '```js\n' + sample + '\n```' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 900, completion_tokens: 800 },
  },
});
// 只数「生成」调用：测试连接发的是 max_tokens:1 的 ping，不是生成，不该算进重试计数
// （GUI 跑期间面板窗口在桌面上可见，可能被外部点到「测试连接」——首轮 B 就吃过一次）。
const genCalls = (server) => server.seen.filter((one) => /\/chat\/completions$/.test(one.url)
  && one.body && one.body.max_tokens > 1);
const doc = (lines) => ({
  schema: 'lyra.lyric.v1',
  offsetMs: 0,
  lines: lines.map((text, index) => ({
    text, start: index * 3, end: index * 3 + 2.8,
    words: [{ text, start: index * 3, end: index * 3 + 2.8 }],
  })),
});

// ---------------------------------------------------------------- 1) 静态：六处改动定档
console.log('\n---- 1) 静态定档 ----');
const catalog = JSON.parse(fs.readFileSync(path.join(repoRoot, 'assets/llm-providers.json'), 'utf8'));
const magpieEntry = catalog.find((one) => one.id === 'magpie');
check(!!magpieEntry && magpieEntry.keyRequired === false && magpieEntry.base === '',
  'catalog: magpie is keyRequired:false with base left empty', JSON.stringify(magpieEntry));

const llmConfigSrc = fs.readFileSync(path.join(repoRoot, 'src/LlmConfig.cs'), 'utf8');
check(/""id"": ""magpie""[\s\S]*?""keyRequired"": false/.test(llmConfigSrc),
  'built-in fallback table: magpie is keyRequired:false too',
  line(llmConfigSrc, /.*magpie.*/));

const appSrc = fs.readFileSync(path.join(repoRoot, 'ui/app.js'), 'utf8');
check(appSrc.includes('http://127.0.0.1:3425/v1（示例，以你网关实际端口为准）') && !appSrc.includes('127.0.0.1:8080'),
  'ui placeholder: 3425 + 以你网关实际端口为准, no old 8080 placeholder left',
  line(appSrc, /.*baseHint = magpie.*/));

const mainSrc = fs.readFileSync(path.join(repoRoot, 'src/MainWindow.cs'), 'utf8');
check(mainSrc.includes('http://127.0.0.1:3425/v1（示例，以你网关实际端口为准') && !mainSrc.includes('127.0.0.1:8080'),
  'MainWindow empty-base toast: 3425 + 以你网关实际端口为准',
  line(mainSrc, /.*还没填 Magpie 的地址.*/));
check(/GetInt\("llm_timeout", 300\)/.test(mainSrc) && !/GetInt\("llm_timeout", 180\)/.test(mainSrc),
  'MainWindow default llm_timeout is 300 (was 180)', line(mainSrc, /.*GetInt\("llm_timeout".*/));

const coreSrc = fs.readFileSync(path.join(repoRoot, 'src/Core.cs'), 'utf8');
check(/AnimationGraceMs = 60000/.test(coreSrc) && /sidecarMs > 600000/.test(coreSrc)
  && !/AnimationTimeoutMs/.test(coreSrc),
  'Core.cs waits sidecar timeout + 60s grace (fixed 240s gone)',
  line(coreSrc, /.*AnimationGraceMs = .*/));

const llmSrc = fs.readFileSync(path.join(repoRoot, 'core/llm.mjs'), 'utf8');
check(/clampInt\(request\.timeoutMs, 5000, 600000, 300000\)/.test(llmSrc),
  'sidecar clamp is 5..600s with 300s default', line(llmSrc, /.*clampInt\(request\.timeoutMs.*/));

// ---------------------------------------------------------------- 2) 边车直调：钳制 + 超时不重试 + 文案
// 计时器捕获：把 llm.mjs 注册的 abort 定时器（delay === 期望钳制值）加速到 25ms 触发，
// 其余定时器原样放行；6 秒看门狗兜底。这样不用真等 300/600 秒就能读到钳制后的值。
console.log('\n---- 2) 边车直调（真 llm.mjs + 假接口 + 计时器捕获） ----');
const llm = createLlm({ log: (text) => console.log('  sidecar> ' + text) });
const realSetTimeout = globalThis.setTimeout;

async function timeoutProbe(label, extra, expectedMs) {
  const hang = await fakeServer((entry) => (/\/models$/.test(entry.url)
    ? modelsAnswer(['probe/m1', 'probe/m2'])
    : { hang: true }));
  const delays = [];
  let accelerated = false;
  globalThis.setTimeout = function (fn, delay, ...rest) {
    if (typeof delay === 'number' && delay >= 2000) delays.push(delay);
    if (!accelerated && delay === expectedMs) { accelerated = true; return realSetTimeout(fn, 25, ...rest); }
    return realSetTimeout(fn, delay, ...rest);
  };
  let outcome;
  try {
    const watchdog = new Promise((resolve) => realSetTimeout(() => resolve({ watchdog: true }), 6000));
    outcome = await Promise.race([
      llm.generate(Object.assign({
        base: hang.url + '/v1', keyRequired: false, model: 'probe/m1',
        models: ['probe/m1', 'probe/m2'], lyrics: doc(['一句歌词']),
      }, extra)).then(() => ({ ok: true }), (error) => ({ ok: false, error })),
      watchdog,
    ]);
  } finally {
    globalThis.setTimeout = realSetTimeout;
    await hang.close();
  }
  const chatCalls = genCalls(hang);
  const error = outcome.error;
  const seconds = String(expectedMs / 1000);
  check(!outcome.watchdog && delays.indexOf(expectedMs) >= 0,
    label + ': abort timer registered at ' + expectedMs + 'ms (clamp/default effective)',
    'delays=' + delays.join(','));
  check(!!error && error.message.includes('想了 ' + seconds + ' 秒还没写完')
    && error.message.includes('llm_timeout') && error.message.includes('更快的模型'),
    label + ': human message with the right seconds + actionable advice',
    error && error.message);
  check(!!error && error.retryable === false && error.kind === 'timeout'
    && Array.isArray(error.attempts) && error.attempts.length === 1,
    label + ': retryable=false, kind=timeout, exactly one attempt recorded',
    error && ('retryable=' + error.retryable + ' kind=' + error.kind + ' attempts=' + (error.attempts || []).length));
  check(chatCalls.length === 1,
    label + ': only ONE upstream call, no model-switch retry', chatCalls.length + ' call(s)');
  return error;
}

await timeoutProbe('default (no timeoutMs)', {}, 300000);
await timeoutProbe('upper clamp (999000ms)', { timeoutMs: 999000 }, 600000);
await timeoutProbe('lower clamp (1000ms)', { timeoutMs: 1000 }, 5000);

// ---------------------------------------------------------------- 3) 真网关 smoke（便宜；真生成不跑）
console.log('\n---- 3) 真网关 smoke（test()，max_tokens:1） ----');
const GATEWAY = 'http://127.0.0.1:3425/v1';
// --no-gateway：整段真网关 smoke 跳过（含 GET /models）。M29 收尾第六步这种「零 token、
// 不许打真网关」的轮次用——test() 会发 max_tokens:1 的真 chat，也算打网关。判据本身不改，
// 只是如实 SKIP（缺前置口径），不带旗标的轮次行为一字不变。
const noGateway = process.argv.includes('--no-gateway');
let gatewayModels = [];
if (noGateway) {
  console.log('  --no-gateway: 本轮禁打真网关，smoke 整段跳过（如实 SKIP）');
} else {
  try {
    const listed = await llm.listModels({ base: GATEWAY, keyRequired: false, timeoutMs: 4000 });
    gatewayModels = listed.models || [];
    if (listed.warning && gatewayModels.length === 0) console.log('  gateway warning: ' + listed.warning);
  } catch (error) { console.log('  gateway unreachable: ' + error.message); }
}
if (noGateway) {
  skip('gateway /models with preset semantics (keyRequired:false, no key)', '--no-gateway（本轮零 token 禁打真网关）');
  skip('gateway test() with preset semantics', '--no-gateway（本轮零 token 禁打真网关）');
} else if (gatewayModels.length === 0) {
  skip('gateway /models with preset semantics (keyRequired:false, no key)', '本机 3425 网关不可达');
  skip('gateway test() with preset semantics', '本机 3425 网关不可达');
} else {
  check(gatewayModels.length > 0,
    'gateway /models answered with NO key (preset magpie semantics)', gatewayModels.length + ' models');
  const model = gatewayModels.includes('bailian-token-plan/qwen3.8-flash')
    ? 'bailian-token-plan/qwen3.8-flash' : gatewayModels[0];
  try {
    const tested = await llm.test({ base: GATEWAY, keyRequired: false, model });
    check(tested && tested.ok === true,
      'gateway test() ok with NO key: ' + model,
      'verified=' + tested.verified + ' latency=' + tested.latencyMs + 'ms'
      + (tested.warning ? ' warning=' + tested.warning : ''));
  } catch (error) {
    check(false, 'gateway test() ok with NO key: ' + model, error.message);
  }
}
console.log('NOTE: 真生成（qwen3.8-flash 单次 174s+、烧 token）本轮未跑，如实标注；'
  + '生成链路由假接口 GUI 跑 A 覆盖，网关可达性由上面的 test() smoke 覆盖。');

// ---------------------------------------------------------------- 4) GUI 真程序（假接口）
console.log('\n---- 4) GUI 真程序 ----');
let networkOk = false;
try {
  const response = await fetch('https://music.163.com/api/song/lyric?id=347230&lv=1',
    { signal: AbortSignal.timeout(8000) });
  networkOk = response.ok;
} catch (error) { console.log('  netease unreachable: ' + error.message); }

/** 面板驱动的公共壳子（H18：独立 IIFE，helper 不共享；抄 m16b）。 */
const DRIVER_HEAD = `
(function () {
  var post = function (t) { window.chrome.webview.postMessage(JSON.stringify({ cmd: 'log', text: 'probe: ' + t })); };
  var q = function (sel) { return document.querySelector(sel); };
  function setInput(field, value) {
    var el = q('[data-llm="' + field + '"]');
    if (!el) return false;
    // M34：模型格已是原生 <select>——值不在选项里就先补一条（内核 ModelChoices 本就会
    // 把手打名字并进列表，这里等价模拟「该模型在列表里」），再选中 + change，走用户挑选
    // 的同一条提交路。其余格仍是 <input>，走原路。判据不变，只是驱动说新元素的语言。
    if (el.tagName === 'SELECT') {
      var found = false;
      for (var i = 0; i < el.options.length; i++) if (el.options[i].value === value) { found = true; break; }
      if (!found) {
        var opt = document.createElement('option');
        opt.value = value;
        opt.textContent = value;
        el.appendChild(opt);
      }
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
  function noteText() { var el = q('.llm-note'); return el ? el.textContent : ''; }
  function openSettings() {
    var nav = q('[data-view="settings"]');
    if (nav && !q('.llm-fields')) nav.click();
    return !!q('.llm-fields');
  }
  function click(sel) {
    var el = q(sel);
    if (!el || el.disabled) return false;
    el.click();
    return true;
  }
  function placeholder(field) {
    var el = q('[data-llm="' + field + '"]');
    return el ? (el.getAttribute('placeholder') || '') : '';
  }
  function valueOf(field) {
    var el = q('[data-llm="' + field + '"]');
    return el ? (el.value || '') : '';
  }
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

function writeDriver(name, steps) {
  const file = path.join(out, name);
  fs.writeFileSync(file, DRIVER_HEAD + steps.join('\n') + '\n})();\n', 'utf8');
  return file;
}

async function run(tag, args, capMs) {
  const logFile = path.join(out, tag + '.log');
  fs.rmSync(logFile, { force: true });
  const child = spawn(exe, args.concat(['--no-tray', '--no-dialog', '--log', logFile]), { stdio: 'ignore' });
  const started = Date.now();
  await new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    child.on('exit', finish);
    setTimeout(finish, capMs || 120000);
  });
  await wait(1500);
  const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
  return { log, seconds: Math.round((Date.now() - started) / 1000) };
}

const MUSIC = ['--music-lx', 'wy:347230:320k', '--music-volume', '0'];
const aiFiles = () => (fs.existsSync(lyricRoot)
  ? fs.readdirSync(lyricRoot).filter((n) => /^ai-lyric-.*\.js$/.test(n)) : []);
const fillMagpie = (serverUrl, model) => [
  'steps.push(function () { post("nav " + openSettings()); });',
  'steps.push(function () { post("provider " + setProvider("magpie")); });',
  'steps.push(function () {',
  '  var ok = setInput("base", ' + JSON.stringify(serverUrl + '/v1') + ');',
  '  ok = setInput("model", ' + JSON.stringify(model) + ') && ok;',
  '  post("filled " + ok + " keyval=[" + valueOf("key") + "]");',
  '});',
];
// 歌词要等边车取回来（wy:347230）：没到位时点生成只会吃「还没有歌词」Toast。
// 这一步自己重试：点到状态里出现「正在生成」为止（最多 40 次，约 100 秒）。
const tryGenerate = [
  'steps.push(function tryGenerate(attempt) {',
  '  attempt = attempt || 0;',
  '  var s = statusText();',
  '  if (s.indexOf("正在生成") >= 0 || s.indexOf("已换上") >= 0 || s.indexOf("没成功") >= 0) { post("generate started"); return; }',
  '  if (attempt >= 40) { post("generate never started"); return; }',
  '  post("generate click " + click(\'[data-cmd="lyricAi"]\'));',
  '  setTimeout(function () { tryGenerate(attempt + 1); }, 2500);',
  '});',
];
// 驱动变更（M29 第三步 m31 回归定性，产品判据一字不动）：B 组 300s 真超时等待里，
// 隐藏/被遮挡页的链式 setTimeout 会进 Chromium intensive throttling（约 5 分钟后每分钟
// 才醒一次）——step3 实测内核 19:15:04.360 已 SendState「没成功：…」，驱动 2s 轮询在
// 剩余 28s 里一次都没醒来，三条 UI 断言取空。修法：轮询保留，但完成判定改双通道——
// MutationObserver 盯 DOM（消息事件与微任务不受计时器节流影响，state 一到立刻捕获），
// 另加心跳探针（每 15 次轮询报 hidden/status）与 visibilitychange 探针留时间戳证据。
// complete 加 finished 门：音乐恢复（onDone）保证恰好一次。断言口径不变。
const waitDone = (pollMs, onDone) => [
  'steps.push(function waitDone() {',
  '  var finished = false;',
  '  var polls = 0;',
  '  var t0 = Date.now();',
  '  var mo = null;',
  '  function complete(s, via) {',
  '    if (finished) return;',
  '    finished = true;',
  '    if (mo) mo.disconnect();',
  '    post("done via " + via + " after " + (Date.now() - t0) + "ms, polls=" + polls + ", hidden=" + document.hidden);',
  '    post("done status=" + s);',
  onDone || '',
  '    var box = q(".llm-provider");',
  '    if (box) box.scrollIntoView({ block: "center" });',
  '    setInterval(function () { var again = q(".llm-provider"); if (again) again.scrollIntoView({ block: "center" }); }, 700);',
  '  }',
  '  function look(via) {',
  '    if (finished) return;',
  '    var s = statusText();',
  '    if (s.indexOf("已换上") >= 0 || s.indexOf("没成功") >= 0) complete(s, via);',
  '  }',
  '  mo = new MutationObserver(function () { look("mutation"); });',
  '  mo.observe(document.body, { childList: true, subtree: true, characterData: true });',
  '  document.addEventListener("visibilitychange", function () {',
  '    post("visibility hidden=" + document.hidden + " at poll=" + polls);',
  '    look("visibility");',
  '  });',
  '  function poll() {',
  '    if (finished) return;',
  '    polls++;',
  '    look("poll");',
  '    if (finished) return;',
  '    if (polls % 15 === 0) post("wait heartbeat polls=" + polls + " hidden=" + document.hidden + " status=" + statusText());',
  '    setTimeout(poll, ' + pollMs + ');',
  '  }',
  '  poll();',
  '});',
];

const ini = shieldIni();
ini.ensure('lyric_library', '0');        // 时间戳文件那条老路，落盘细节归 m19
const llmShield = shieldLlm();           // data\llm.json + llm-keys.dat 挪开，跑完原样放回
const userBaks = shieldDataBaks(path.join(out, 'user-baks'));   // H16
const baksBefore = fs.existsSync(dataDir)
  ? fs.readdirSync(dataDir).filter((n) => /^penguin-wall\.ini\.bak-/.test(n)) : [];
const before = aiFiles();
const created = [];

function dropIniKey(key) {
  const current = fs.existsSync(iniPath) ? fs.readFileSync(iniPath, 'utf8') : '';
  const lines = current.split(/\r?\n/).filter((l) => l.length > 0 && !l.startsWith(key + '='));
  fs.writeFileSync(iniPath, lines.join('\r\n') + '\r\n', 'utf8');
}

try {
  if (!networkOk) {
    skip('GUI run A (preset magpie, empty key, test+generate)', '网络不可达，wy:347230 取不了词');
    skip('GUI run C (429 retry control)', '网络不可达');
    skip('GUI run B (timeout default 300, no retry)', '网络不可达');
  } else {
    // ------------------------------------------------ A) 预设 magpie + 空 key：两条路都通
    const serverA = await fakeServer((entry) => (/\/models$/.test(entry.url)
      ? modelsAnswer(['magpie-m1', 'magpie-m2'])
      : scriptAnswer('magpie-m1')));
    const shotA = path.join(out, 'magpie-preset.png');
    const driveA = writeDriver('drive-a.js', [
      'steps.push(function () { post("nav " + openSettings()); });',
      'steps.push(function () { post("provider " + setProvider("magpie")); });',
      'steps.push(function () { post("baseph=" + placeholder("base") + " |keyph=" + placeholder("key")); });',
      'steps.push(function () {',
      '  var ok = setInput("base", ' + JSON.stringify(serverA.url + '/v1') + ');',
      '  ok = setInput("model", "magpie-m1") && ok;',
      '  post("filled " + ok + " keyval=[" + valueOf("key") + "]");',
      '});',
      'steps.push(function () { post("refresh " + click(\'[data-cmd="llmModels"]\')); });',
      'steps.push(function () { post("models note=" + noteText()); });',
      'steps.push(function () { post("test " + click(\'[data-cmd="llmTest"]\')); });',
      'steps.push(function waitTest() {',
      '  var n = noteText();',
      '  if (n.indexOf("可用（") < 0 && n.indexOf("不可用") < 0) { setTimeout(waitTest, 700); return; }',
      '  post("testnote=" + n);',
      '});',
    ].concat(tryGenerate).concat(waitDone(900)));
    const runA = await run('run-a', MUSIC.concat(['--eval-file', driveA, '--ui-shot', shotA,
      '--ui-shot-at', '26', '--seconds', '30']));
    const logA = runA.log;
    check(/probe: nav true/.test(logA), 'A: settings page opened', line(logA, /probe: nav.*/));
    check(/probe: provider true/.test(logA), 'A: provider switched to preset magpie', line(logA, /probe: provider.*/));
    check(/probe: baseph=http:\/\/127\.0\.0\.1:3425\/v1（示例，以你网关实际端口为准）/.test(logA),
      'A: live DOM placeholder is 3425 + 以你网关实际端口为准', line(logA, /probe: baseph.*/));
    check(/probe: filled true keyval=\[\]/.test(logA), 'A: base/model filled, key left EMPTY',
      line(logA, /probe: filled.*/));
    check(/probe: models note=拿到 2 个模型/.test(logA), 'A: model list refreshed with no key',
      line(logA, /probe: models note.*/));
    check(/probe: testnote=可用（\d+ ms）/.test(logA), 'A: 测试连接 says 可用 with no key',
      line(logA, /probe: testnote.*/));
    check(/probe: done status=已换上/.test(logA), 'A: AI 写动画 generated and applied with no key',
      line(logA, /probe: done status.*/));
    check(!logA.includes('先填密钥') && !logA.includes('这个服务商要密钥'),
      'A: no key-gate toast anywhere in the log');
    const modelsCallA = serverA.seen.find((one) => /\/models$/.test(one.url));
    const chatA = genCalls(serverA).pop();
    check(!!modelsCallA && !modelsCallA.auth, 'A: /models carried NO Authorization header',
      modelsCallA && (modelsCallA.auth || '(none)'));
    check(!!chatA && !chatA.auth, 'A: chat carried NO Authorization header', chatA && (chatA.auth || '(none)'));
    check(!!chatA && chatA.body.model === 'magpie-m1', 'A: chat used the typed model', chatA && chatA.body.model);
    check(/llm: provider magpie keyRequired=False key=none/.test(logA),
      'A: log says provider magpie keyRequired=False key=none', line(logA, /llm: provider .*/));
    const savedA = fs.existsSync(jsonPath) ? JSON.parse(fs.readFileSync(jsonPath, 'utf8')) : null;
    const magpieProfile = savedA && savedA.profiles && savedA.profiles.magpie;
    check(!!magpieProfile && magpieProfile.base === serverA.url + '/v1' && magpieProfile.model === 'magpie-m1'
      && savedA.active === 'magpie'
      && Array.isArray(magpieProfile.models) && magpieProfile.models.indexOf('magpie-m2') >= 0,
      'A: llm.json holds the magpie profile + refreshed list (no custom detour)',
      magpieProfile && JSON.stringify(magpieProfile).slice(0, 160));
    check(fs.existsSync(shotA) && fs.statSync(shotA).size > 20000, 'A: settings screenshot captured',
      fs.existsSync(shotA) ? Math.round(fs.statSync(shotA).size / 1024) + ' KB' : 'missing');
    created.push(...aiFiles().filter((n) => !before.includes(n)));
    await serverA.close();

    // ------------------------------------------------ C) 重试对照组：429 → 换模型成功
    let chatCount = 0;
    const serverC2 = await fakeServer((entry) => {
      if (/\/models$/.test(entry.url)) return modelsAnswer(['magpie-m1', 'magpie-m2']);
      chatCount++;
      if (chatCount === 1) return { status: 429, json: { error: { message: 'slow down', type: 'rate_limit_exceeded' } } };
      return scriptAnswer('magpie-m2');
    });
    const driveC = writeDriver('drive-c.js', fillMagpie(serverC2.url, 'magpie-m1')
      .concat(tryGenerate).concat(waitDone(900)));
    const runC = await run('run-c', MUSIC.concat(['--eval-file', driveC, '--seconds', '35']));
    const chatsC = genCalls(serverC2);
    check(/probe: done status=.*已换上/.test(runC.log) && /换了 magpie-m2 重试成功/.test(runC.log),
      'C: 429 then model-switch retry succeeded', line(runC.log, /probe: done status.*/));
    check(chatsC.length === 2 && chatsC[0].body.model === 'magpie-m1' && chatsC[1].body.model === 'magpie-m2',
      'C: exactly two calls, m1 -> m2 (retry machinery is armed)',
      chatsC.map((one) => one.body.model).join(' -> '));
    check(/llm: retry magpie-m1 -> magpie-m2/.test(runC.log), 'C: retry log line present',
      line(runC.log, /llm: retry.*/));
    created.push(...aiFiles().filter((n) => !before.includes(n)));
    await serverC2.close();

    // ------------------------------------------------ B) 超时：ini 无 llm_timeout → C# 默认 300
    // 缓解（测试侧，不是 M31 产品改动）：300 秒等待里音乐一直在放，网易 CDN 5XX 时
    // core/fallback.mjs 的 ffmpeg 兜底转码抛 unhandled rejection → 边车 exit(1) 重启，
    // 把挂着的 LLM 请求打死（第三轮实测 ~227s 被打断，报「边车没有响应（ready）」）。
    // 那是既有缺陷（HANDOFF §4.5 已知未修复），本轮不修它；这里只在生成开始后经面板
    // {cmd:'music',action:'toggle'}（MainWindow.cs MusicCommand→ToggleMusic）暂停音乐，
    // MediaPlayer 不再读流就不会触发兜底转码。暂停做成自门控步骤（等到「正在生成」才
    // toggle 一次）；恢复必须挂在 waitDone 的完成分支里——独立后续步骤会被 tick 在
    // 900ms 后提前执行，等于等待中途就恢复音乐，缓解失效。跑完 toggle 回原播放态。
    dropIniKey('llm_timeout');
    const serverB = await fakeServer((entry) => (/\/models$/.test(entry.url)
      ? modelsAnswer(['magpie-m1', 'magpie-m2'])
      : { hang: true }));
    const pauseMusicB = [
      'steps.push(function pauseMusic(attempt) {',
      '  attempt = attempt || 0;',
      '  var s = statusText();',
      '  if (s.indexOf("正在生成") >= 0) {',
      '    window.chrome.webview.postMessage(JSON.stringify({ cmd: "music", action: "toggle" }));',
      '    post("music toggle -> pause for the 300s wait");',
      '    return;',
      '  }',
      '  if (s.indexOf("没成功") >= 0 || s.indexOf("已换上") >= 0 || attempt >= 80) { post("music pause skipped, status=" + s); return; }',
      '  setTimeout(function () { pauseMusic(attempt + 1); }, 1000);',
      '});',
    ];
    const resumeOnDone = 'window.chrome.webview.postMessage(JSON.stringify({ cmd: "music", action: "toggle" }));'
      + ' post("music toggle -> resume after the timeout wait");';
    const driveB = writeDriver('drive-b.js', fillMagpie(serverB.url, 'magpie-m1')
      .concat(tryGenerate).concat(pauseMusicB).concat(waitDone(2000, resumeOnDone)));
    console.log('  run B: waiting out the 300s default timeout (~5.5 min, fake endpoint, no tokens;'
      + ' music paused via panel toggle once generation starts, resumed when done)...');
    const runB = await run('run-b', MUSIC.concat(['--eval-file', driveB, '--seconds', '335']), 400000);
    const logB = runB.log;
    console.log('  B music mitigation: ' + (line(logB, /music: panel pause.*/) || '(no pause line)')
      + ' | ' + (line(logB, /music: panel resume.*/) || '(no resume line)'));
    const statusB = line(logB, /probe: done status=.*/);
    const chatsB = genCalls(serverB);
    console.log('  B chat calls: ' + serverB.seen.filter((one) => /\/chat\/completions$/.test(one.url))
      .map((one) => 'max_tokens=' + one.body.max_tokens + ' model=' + one.body.model).join(' | '));
    check(/probe: done status=没成功/.test(logB), 'B: generation failed with a timeout error', statusB);
    check(statusB.includes('想了 300 秒还没写完'),
      'B: message says 300 秒 —— C# default 300 reached the sidecar end-to-end', statusB);
    check(statusB.includes('llm_timeout') && statusB.includes('更快的模型'),
      'B: message carries actionable advice (llm_timeout / 更快的模型)', statusB);
    check(chatsB.length === 1, 'B: only ONE generation call despite 2 models + retry on (test pings excluded)',
      chatsB.length + ' generation call(s)');
    check(!/llm: retry/.test(logB), 'B: no llm: retry line in the whole log');
    check(/llm: failed: 这个模型想了 300 秒还没写完/.test(logB), 'B: kernel logged the human timeout message',
      line(logB, /llm: failed.*/));
    await serverB.close();
  }
} finally {
  await wait(800);
  // llm.json / llm-keys.dat 原样放回（H15：EPERM 就重试），新造的 ini 备份收走，用户备份放回。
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

// ---------------------------------------------------------------- 5) 现场完整性
console.log('\n---- 5) 现场完整性 ----');
const keysAfter = sizeOf(keysPath);
check(keysBefore === 284 && keysAfter === 284, 'llm-keys.dat untouched: 284 -> 284 bytes',
  keysBefore + ' -> ' + keysAfter);
check(sha(jsonPath) === jsonHashBefore, 'user data\\llm.json restored byte-for-byte',
  jsonHashBefore.slice(0, 12) + ' -> ' + sha(jsonPath).slice(0, 12));
const iniNow = fs.existsSync(iniPath) ? fs.readFileSync(iniPath, 'utf8') : '';
check(sha(iniPath) === iniHashBefore && !/^lyric_topmost=/m.test(iniNow),
  'ini restored byte-for-byte, no lyric_topmost', iniHashBefore.slice(0, 12) + ' -> ' + sha(iniPath).slice(0, 12));
const lyricAfter = inventory(lyricRoot);
const lxAfter = inventory(lxRoot);
const sameInventory = (a, b) => JSON.stringify(Object.keys(a).sort().map((k) => [k, a[k]]))
  === JSON.stringify(Object.keys(b).sort().map((k) => [k, b[k]]));
check(sameInventory(lyricBefore, lyricAfter) && sameInventory(lxBefore, lxAfter),
  'user lyric\\ and lx\\ files unchanged (test scripts removed)',
  'lyric ' + Object.keys(lyricBefore).length + '->' + Object.keys(lyricAfter).length
  + ', lx ' + Object.keys(lxBefore).length + '->' + Object.keys(lxAfter).length);
if (userInstanceRunning()) {
  console.log('WARN: penguin-wall.exe still running after the suite —— 检查是否自起进程未关。');
} else {
  console.log('scene: no penguin-wall.exe left running.');
}

console.log('\n' + (failures === 0 ? 'ALL PASS' : failures + ' FAILURE(S)')
  + '  (' + (checks - failures) + '/' + checks + ' assertions'
  + (skips ? ', ' + skips + ' SKIP' : '') + ')');
console.log('logs: ' + path.join(out, 'run-a.log') + ' / run-c.log / run-b.log');
process.exit(failures === 0 ? 0 : 1);