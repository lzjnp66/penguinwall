// M33 · Bug1 验收：模型下拉选中后只剩 1 个，切不到别的模型（已修）。
//
// 根因：ui/app.js 把 llmDraft.model（模型格的当前值）当搜索词传给 filterModels；
// 选中某个模型后 query = 完整模型 id，旧规则「每词都要出现在模型名里」只匹配它自己
// → 下拉永远只剩 1 条（用户截图：拿到 6 个模型 / 匹配 1 / 6 个模型）。
// 修法：规则落在纯函数层 ui/llm-models.js——query 去首尾空格后与某个 id 完全相等
// （不分大小写）= 已选中，返回完整列表；部分词仍收窄；空 query 仍全部。
// 面板小字跟着对：命中数 == 总数时用「共 N 个模型」，不再显示「匹配 6 / 6」。
//
// 手法：
//   - 静态：两份产品文件的修法定档。
//   - 纯函数直调（vm 加载面板同一份 llm-models.js）：完整 id / 大小写 / 首尾空格 /
//     vendor/ 前缀 / 部分词 / 空 query / 不在列表里的名字，7 组规则。
//   - GUI 真程序 + 面板驱动（假 OpenAI 接口造 6 个模型，不打真网关、不跑真生成）：
//     刷新模型列表「拿到 6 个模型」→ 选中完整 id → datalist 仍是全部 6 条、
//     小字「共 6 个模型」→ 输入部分词仍收窄「匹配 2 / 6」→ 再切另一个完整 id 仍 6 条。
//
// 前置：部署就绪（先 build.cmd）；GUI 跑不需要网络/音源（假接口在本机回环）。
// 红线：不读/不打印密钥；data\llm.json 与 llm-keys.dat shield 后原样还原（逐字节核对）；
// ini.bak-* 挪开放回；只跑部署副本；不杀用户进程（跑前核验 + 重试）。
// 跑法：node tests/m33/run.mjs   （约 1 分钟；产物在 tests/m33/out/，gitignored）
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import vm from 'node:vm';
import { spawn, execSync } from 'node:child_process';
import { shieldIni, shieldLlm, shieldDataBaks } from '../lib/ini.mjs';
import {
  exe, iniPath, dataDir, llmJsonPath as jsonPath, llmKeysPath as keysPath,
  lyricRoot, lxRoot, suiteDir, outDir, sizeOf,
} from '../lib/env.mjs';

const root = suiteDir(import.meta.url);
const repoRoot = path.resolve(root, '..', '..');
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
const line = (text, re) => (text.match(re) || [''])[0];

// ---------------------------------------------------------------- 跑前核验：不杀用户进程
function userInstanceRunning() {
  try {
    const text = execSync('tasklist /FI "IMAGENAME eq penguin-wall.exe" /NH', { encoding: 'utf8' });
    return /penguin-wall\.exe/i.test(text);
  } catch (error) { return false; }
}
for (let attempt = 0; userInstanceRunning(); attempt++) {
  if (attempt >= 6) {
    console.error('用户自己的 penguin-wall.exe 正在跑：请先托盘退出再跑本验收（绝不杀用户进程）。');
    process.exit(2);
  }
  console.log('scene: 用户实例在跑，等 5 秒重试（不杀进程）...');
  await wait(5000);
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

// 假接口造的 6 个模型（排序后第一条是 vendor-a/model-one；「flash」恰好命中 2 条）。
const MODELS = ['vendor-a/model-one', 'vendor-a/model-two', 'vendor-b/flash-x',
  'vendor-b/flash-y', 'vendor-c/plain', 'vendor-d/other'];
const FULL1 = 'vendor-a/model-one';
const FULL2 = 'vendor-b/flash-x';

// ---------------------------------------------------------------- 1) 静态定档
console.log('\n---- 1) 静态定档 ----');
const pureSrc = fs.readFileSync(path.join(repoRoot, 'ui/llm-models.js'), 'utf8');
check(pureSrc.includes('list[s].toLowerCase() === selected') && pureSrc.includes('text.trim().toLowerCase()'),
  'llm-models.js: complete id (trimmed, case-insensitive) means selected -> full list',
  line(pureSrc, /.*=== selected.*/));
const appSrc = fs.readFileSync(path.join(repoRoot, 'ui/app.js'), 'utf8');
check(appSrc.includes('if (!query || matched.length === all.length)'),
  'app.js: note says 共 N 个模型 when matched == all (no 匹配 6 / 6)',
  line(appSrc, /.*matched.length === all.length.*/));

// ---------------------------------------------------------------- 2) 纯函数直调（面板同一份文件）
console.log('\n---- 2) 纯函数直调（vm 加载 ui/llm-models.js） ----');
const sandbox = {};
vm.runInNewContext(pureSrc, sandbox);
const api = sandbox.PenguinLlm;
const pick = (query) => Array.from(api.filterModels(MODELS, query));
check(JSON.stringify(pick(FULL1)) === JSON.stringify(MODELS),
  'pure: complete id -> all 6 (was 1 before the fix)', pick(FULL1).length + ' models');
check(JSON.stringify(pick(FULL2)) === JSON.stringify(MODELS),
  'pure: another complete id with vendor/ prefix -> all 6', pick(FULL2).length + ' models');
check(JSON.stringify(pick(FULL1.toUpperCase())) === JSON.stringify(MODELS)
  && JSON.stringify(pick('  ' + FULL1 + '  ')) === JSON.stringify(MODELS),
  'pure: case-insensitive + surrounding whitespace still means selected');
check(JSON.stringify(pick('flash')) === JSON.stringify(['vendor-b/flash-x', 'vendor-b/flash-y']),
  'pure: partial word still narrows (flash -> 2)', pick('flash').join(','));
check(JSON.stringify(pick('')) === JSON.stringify(MODELS) && JSON.stringify(pick('   ')) === JSON.stringify(MODELS),
  'pure: empty query still returns all');
check(pick('vendor-a/model-one-turbo').length === 0,
  'pure: a full-looking name NOT in the list is still a search (no match -> empty)');
check(JSON.stringify(pick('vendor-a model')) === JSON.stringify(['vendor-a/model-one', 'vendor-a/model-two']),
  'pure: multi-word partial search unchanged');

// ---------------------------------------------------------------- 3) GUI 真程序 + 面板驱动
console.log('\n---- 3) GUI 真程序（假接口 6 个模型，不跑真生成） ----');
async function fakeServer(reply) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      seen.push({ method: req.method, url: req.url, body: text ? JSON.parse(text) : null });
      const answer = reply(seen[seen.length - 1]);
      res.writeHead(answer.status || 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(answer.json));
    });
  });
  // WHATWG fetch 的禁连端口表（m31 第二轮撞过 6666）：撞了就换一个再听。
  const BAD_PORTS = new Set([1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53,
    69, 77, 79, 87, 95, 101, 102, 103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137,
    139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532, 540, 548, 554,
    556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723, 2049, 3659, 4045, 5060,
    5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6697, 10080]);
  for (;;) {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    if (!BAD_PORTS.has(server.address().port)) break;
    await new Promise((done) => server.close(done));
  }
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    seen,
    close: () => new Promise((done) => server.close(done)),
  };
}

// 面板驱动壳子（H18：独立 IIFE，helper 不共享；抄 m31/m16b 骨架）。
const DRIVER_HEAD = `
(function () {
  var post = function (t) { window.chrome.webview.postMessage(JSON.stringify({ cmd: 'log', text: 'probe: ' + t })); };
  var q = function (sel) { return document.querySelector(sel); };
  function setInput(field, value) {
    var el = q('[data-llm="' + field + '"]');
    if (!el) return false;
    var setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  // 正在打字：只发 input（change 要等离开格子才发；提前发 change 等于把半截词
  // 提交成模型名，内核会把手打名字并进列表，就不是「打字中」的场景了）。
  function typeInput(field, value) {
    var el = q('[data-llm="' + field + '"]');
    if (!el) return false;
    var setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  }
  function setProvider(id) {
    var el = q('[data-llm="provider"]');
    if (!el) return false;
    el.value = id;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  function noteText() { var el = q('.llm-note'); return el ? el.textContent : ''; }
  function modelNote() { var el = q('#llmModelNote'); return el ? el.textContent : ''; }
  function optionCount() { var el = q('#llmModelChoices'); return el ? el.querySelectorAll('option').length : -1; }
  function valueOf(field) { var el = q('[data-llm="' + field + '"]'); return el ? (el.value || '') : ''; }
  function openSettings() {
    var nav = q('[data-view="settings"]');
    if (nav && !q('.llm-fields')) nav.click();
    return !!q('.llm-fields');
  }
  function click(sel) { var el = q(sel); if (!el || el.disabled) return false; el.click(); return true; }
  function state() { return 'options=' + optionCount() + ' note=' + modelNote() + ' value=' + valueOf('model'); }
  function waitFor(cond, fn, attempt) {
    attempt = attempt || 0;
    if (cond()) { fn(); return; }
    if (attempt >= 80) { post('waitFor timeout'); return; }
    setTimeout(function () { waitFor(cond, fn, attempt + 1); }, 500);
  }
  var modelsReady = false, full2Done = false, partialDone = false, switchDone = false, upperDone = false;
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

const server = await fakeServer((entry) => (/\/models$/.test(entry.url)
  ? { json: { object: 'list', data: MODELS.map((id) => ({ id })) } }
  : { status: 500, json: { error: { message: 'generation must not happen in m33 bug1' } } }));

const driveFile = path.join(out, 'drive-models.js');
fs.writeFileSync(driveFile, DRIVER_HEAD + [
  'steps.push(function () { post("nav " + openSettings()); });',
  'steps.push(function () { post("provider " + setProvider("magpie")); });',
  'steps.push(function () { post("base " + setInput("base", ' + JSON.stringify(server.url + '/v1') + ')); });',
  // 边车没起来/地址还没落盘时刷新会吃 Toast：自门控重试，点到「拿到 6」为止。
  'steps.push(function refresh(attempt) {',
  '  attempt = attempt || 0;',
  '  var n = noteText();',
  '  if (n.indexOf("拿到 6") >= 0) {',
  '    post("models note=" + n);',
  '    setTimeout(function () { post("initial " + state()); modelsReady = true; }, 1300);',
  '    return;',
  '  }',
  '  if (attempt >= 40) { post("models never arrived note=" + n); return; }',
  '  click(\'[data-cmd="llmModels"]\');',
  '  setTimeout(function () { refresh(attempt + 1); }, 1500);',
  '});',
  // 选中一个完整 id（用户选下拉/打全名都是这条路）：datalist 必须仍是全部 6 条。
  'steps.push(function () { waitFor(function () { return modelsReady; }, function () {',
  '  setInput("model", ' + JSON.stringify(FULL2) + ');',
  '  setTimeout(function () { post("full2 " + state()); full2Done = true; }, 1300);',
  '}); });',
  // 部分词（正在打字）：仍按原规则收窄到 2 条。
  'steps.push(function () { waitFor(function () { return full2Done; }, function () {',
  '  typeInput("model", "flash");',
  '  setTimeout(function () { post("partial " + state()); partialDone = true; }, 1300);',
  '}); });',
  // 再切另一个完整 id：不用先清空，直接切得动。
  'steps.push(function () { waitFor(function () { return partialDone; }, function () {',
  '  setInput("model", ' + JSON.stringify(FULL1) + ');',
  '  setTimeout(function () { post("switch " + state()); switchDone = true; }, 1300);',
  '}); });',
  // 大小写不敏感的完整 id 也算选中。
  'steps.push(function () { waitFor(function () { return switchDone; }, function () {',
  '  typeInput("model", ' + JSON.stringify(FULL1.toUpperCase()) + ');',
  '  setTimeout(function () { post("upper " + state()); upperDone = true; }, 1300);',
  '}); });',
  'steps.push(function () { waitFor(function () { return upperDone; }, function () {',
  '  var box = q(".llm-provider");',
  '  if (box) box.scrollIntoView({ block: "center" });',
  '  setInterval(function () { var again = q(".llm-provider"); if (again) again.scrollIntoView({ block: "center" }); }, 700);',
  '  post("drive complete");',
  '}); });',
].join('\n') + '\n})();\n', 'utf8');

const baksBefore = fs.existsSync(dataDir)
  ? fs.readdirSync(dataDir).filter((n) => /^penguin-wall\.ini\.bak-/.test(n)).sort() : [];
const ini = shieldIni();
const llmShield = shieldLlm();           // data\llm.json + llm-keys.dat 挪开，跑完原样放回
const userBaks = shieldDataBaks(path.join(out, 'user-baks'));   // H16
const logFile = path.join(out, 'run-models.log');
const shot = path.join(out, 'models-selected.png');
let log = '';
try {
  fs.rmSync(logFile, { force: true });
  const child = spawn(exe, ['--no-tray', '--no-dialog', '--log', logFile,
    '--eval-file', driveFile, '--ui-shot', shot, '--ui-shot-at', '30', '--seconds', '35'], { stdio: 'ignore' });
  await new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    child.on('exit', finish);
    setTimeout(finish, 70000);
  });
  await wait(1500);
  log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';

  check(/probe: nav true/.test(log), 'GUI: settings page opened', line(log, /probe: nav.*/));
  check(/probe: provider true/.test(log), 'GUI: provider switched to preset magpie', line(log, /probe: provider.*/));
  check(/probe: models note=拿到 6 个模型/.test(log), 'GUI: fake endpoint gave 6 models',
    line(log, /probe: models note.*/));
  check(/probe: initial options=6 note=共 6 个模型/.test(log),
    'GUI: right after refresh the datalist holds all 6 and the note says 共 6 个模型',
    line(log, /probe: initial.*/));
  check(/probe: full2 options=6 note=共 6 个模型 value=vendor-b\/flash-x/.test(log),
    'GUI: a selected complete id keeps ALL 6 options + 共 6 个模型 (the bug: was 1 + 匹配 1 / 6)',
    line(log, /probe: full2.*/));
  check(/probe: partial options=2 note=匹配 2 \/ 6 个模型 value=flash/.test(log),
    'GUI: typing a partial word still narrows to 2 with 匹配 2 / 6',
    line(log, /probe: partial.*/));
  check(/probe: switch options=6 note=共 6 个模型 value=vendor-a\/model-one/.test(log),
    'GUI: switching straight to another complete id works without clearing first',
    line(log, /probe: switch.*/));
  check(/probe: upper options=6 note=共 6 个模型/.test(log),
    'GUI: an uppercase complete id also counts as selected', line(log, /probe: upper.*/));
  check(!log.includes('匹配 1 / 6') && !log.includes('匹配 6 / 6'),
    'GUI: no 匹配 1 / 6 or 匹配 6 / 6 anywhere in the log');
  check(/probe: drive complete/.test(log), 'GUI: driver ran to the end', line(log, /probe: drive complete.*/));
  const modelsCall = server.seen.find((one) => /\/models$/.test(one.url));
  check(!!modelsCall && !server.seen.some((one) => /\/chat\/completions$/.test(one.url)),
    'GUI: only /models was asked, no generation call (no tokens burned)',
    server.seen.map((one) => one.url).join(','));
  const saved = fs.existsSync(jsonPath) ? JSON.parse(fs.readFileSync(jsonPath, 'utf8')) : null;
  const magpie = saved && saved.profiles && saved.profiles.magpie;
  check(!!magpie && Array.isArray(magpie.models) && magpie.models.length === 6
    && MODELS.every((m) => magpie.models.includes(m)),
    'GUI: llm.json magpie profile holds all 6 models', magpie && JSON.stringify(magpie.models));
  check(fs.existsSync(shot) && fs.statSync(shot).size > 20000, 'GUI: settings screenshot captured',
    fs.existsSync(shot) ? Math.round(fs.statSync(shot).size / 1024) + ' KB' : 'missing');
} finally {
  await server.close();
  await wait(800);
  // llm.json / llm-keys.dat 原样放回（H15/H22：EPERM 重试 + 逐字节校验）。
  for (let attempt = 0; attempt < 5; attempt++) {
    llmShield.restore();
    await wait(400);
    if (sha(jsonPath) === jsonHashBefore && sizeOf(keysPath) === keysBefore) break;
  }
  ini.restore();
  userBaks.restore();
}

// ---------------------------------------------------------------- 4) 现场完整性
console.log('\n---- 4) 现场完整性 ----');
const keysAfter = sizeOf(keysPath);
check(keysBefore === 284 && keysAfter === 284, 'llm-keys.dat untouched: 284 -> 284 bytes',
  keysBefore + ' -> ' + keysAfter);
check(sha(jsonPath) === jsonHashBefore, 'user data\\llm.json restored byte-for-byte',
  jsonHashBefore.slice(0, 12) + ' -> ' + sha(jsonPath).slice(0, 12));
const iniNow = fs.existsSync(iniPath) ? fs.readFileSync(iniPath, 'utf8') : '';
check(sha(iniPath) === iniHashBefore && !/^lyric_topmost=/m.test(iniNow),
  'ini restored byte-for-byte, no lyric_topmost', iniHashBefore.slice(0, 12) + ' -> ' + sha(iniPath).slice(0, 12));
const baksNow = fs.existsSync(dataDir)
  ? fs.readdirSync(dataDir).filter((n) => /^penguin-wall\.ini\.bak-/.test(n)).sort() : [];
check(JSON.stringify(baksNow) === JSON.stringify(baksBefore),
  'user ini backups in place, test migration backups collected', baksNow.join(','));
const lyricAfter = inventory(lyricRoot);
const lxAfter = inventory(lxRoot);
const sameInventory = (a, b) => JSON.stringify(Object.keys(a).sort().map((k) => [k, a[k]]))
  === JSON.stringify(Object.keys(b).sort().map((k) => [k, b[k]]));
check(sameInventory(lyricBefore, lyricAfter) && sameInventory(lxBefore, lxAfter),
  'user lyric\\ and lx\\ files unchanged',
  'lyric ' + Object.keys(lyricBefore).length + '->' + Object.keys(lyricAfter).length
  + ', lx ' + Object.keys(lxBefore).length + '->' + Object.keys(lxAfter).length);
if (userInstanceRunning()) {
  console.log('WARN: penguin-wall.exe still running after the suite —— 检查是否自起进程未关。');
} else {
  console.log('scene: no penguin-wall.exe left running.');
}

console.log('\n' + (failures === 0 ? 'ALL PASS' : failures + ' FAILURE(S)')
  + '  (' + (checks - failures) + '/' + checks + ' assertions)');
console.log('logs: ' + logFile);
process.exit(failures === 0 ? 0 : 1);