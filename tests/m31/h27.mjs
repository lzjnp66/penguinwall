// H27 验收：chat 传输层修复（core/llm.mjs transportJson，node:http/https）。
//
// 病灶（M29 C2 真生成实测，HANDOFF §4.4 H27）：原生 fetch（undici）自带 300s
// headersTimeout 独立于 AbortSignal 先触发——非流式响应头要等模型写完才发，
// llm_timeout=600 对 >300s 的请求是死代码；且 Headers Timeout Error 的 name 不是
// AbortError，被归成「连不上模型接口」，M31 的超时文案分支根本没走到。
//
// 证明口径（为什么这样验就算验过）：
//   T1（决定性，真等一次 305s，N=1 不是 300s×N）：假服务器**故意延迟响应头 305s**
//     （> undici 隐式上限 300s），llm_timeout=600（timeoutMs=600000）→ 生成成功。
//     旧传输在同场景已实测必死：H27 真生成两发 ~302s Headers Timeout Error
//     （tests/m29/out/real-gen-{ran,bei}.log，undici headersTimeout=300s 是内置默认，
//     零 npm 依赖下不可配）。新传输同场景成功 = 「>300s 隐式上限已消失、600 真生效」。
//   T2/T3（短尺度参数化）：超时值完全由 llm_timeout 说话——5s 档在 ~5s 触发（不是
//     300s），错误走 M31 超时文案分支（kind=timeout、retryable:false、只发一发），
//     mood 走「超时（…s 没回话）」退启发式；响应头阶段也受整体 timer 控制。
//   单测（core/test/llm-transport.test.mjs）：计时器捕获证 600000ms 真被注册成整体
//     超时 timer；fetch 间谍证 chat 路径零 fetch 调用；句柄/rejection 收口断言。
//   本套件 T4/T5：超时后边车照常服务下一发、无 unhandled rejection、stdin EOF 正常退出。
//
// 手法：沙箱真边车（部署副本 core/index.mjs，db/cache/lx/ini 全在 out/ 沙箱）+ 127.0.0.1
// 假接口。**不起 exe、不放音乐、不打真网关、零 token、不写用户目录**（用户资产只 stat/哈希）。
// 套件→边车的调用也走 transportJson——边车要 305s 后才回话，套件自己用 fetch 会被
// 同一个 undici 300s headersTimeout 掐死（H27 的坑连验收脚本都要绕）。
//
// 前置：先 cmd //c build.cmd（BUILD OK + DEPLOYED，S1 逐字节核部署哈希，H28）。
// 跑法：node tests/m31/h27.mjs   （约 5.5 分钟，主要是 T1 的一次 305s 真等待；
//       🚨 后台跑 + 轮询日志，绝不绑短 shell 超时）
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, execSync } from 'node:child_process';
import {
  deploy, dataDir, iniPath, llmJsonPath, llmKeysPath, lyricRoot, lxRoot,
  ffmpeg, nodeExe, suiteDir, outDir, sizeOf,
} from '../lib/env.mjs';
import { transportJson } from '../../core/llm.mjs';

const root = suiteDir(import.meta.url);
const repoRoot = path.resolve(root, '..', '..');
const out = outDir(import.meta.url);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
const sha = (f) => (fs.existsSync(f) ? crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex') : '(absent)');
const line = (text, re) => (text.match(re) || [''])[0];

let checks = 0, failures = 0;
const failed = [];
function check(ok, label, extra) {
  checks++;
  if (!ok) { failures++; failed.push(label); }
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? '   [' + String(extra).slice(0, 300) + ']' : ''));
}

// 测试令牌/密钥一律纯 ASCII 假值（fixture，可入库；与用户真密钥无关）。
const TOKEN = '{{TOKEN_7b3a9c1e}}';
const KEY = '{{API_KEY_9c1e7a2b}}';

const GOOD = [
  '// STYLE: h27 fake acceptance renderer',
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
const MOOD = {
  label: '燃', valence: 0.62, arousal: 0.88, bpm: 132,
  palette: ['#0b1d3a', '#3fa9f5', '#ffd166'],
  sections: [
    { name: '主歌', start: 0, end: 42, intensity: 0.35 },
    { name: '副歌', start: 42, end: 128, intensity: 0.95 },
  ],
  motifs: [{ keyword: '海阔天空', visual: '横向速度线 + 云层推进' }],
};
const LYRICS = {
  schema: 'lyra.lyric.v1', offsetMs: 0,
  lines: [
    { text: '第一句测试歌词', start: 0, end: 3, words: [{ text: '第一句测试歌词', start: 0, end: 3 }] },
    { text: '第二句测试歌词', start: 3, end: 6, words: [{ text: '第二句测试歌词', start: 3, end: 6 }] },
  ],
};

// ---------------------------------------------------------------- 跑前核验
// 本套件不起 exe，但 Z 组要核「用户现场未被碰过」——别的 GUI 套件在跑时盾挂着、
// exe 在跑，现场快照会失真（首轮与 m19 并行就吃过这个亏）。有人在用就退出，串行跑。
if (exeRunning()) {
  console.error('penguin-wall.exe 正在跑（用户实例或别的套件）：请等它退出再跑本验收（绝不杀用户进程）。');
  process.exit(2);
}

// ---------------------------------------------------------------- 现场快照（只 stat/哈希）
const keysBefore = sizeOf(llmKeysPath);
const jsonHashBefore = sha(llmJsonPath);
const iniHashBefore = sha(iniPath);
const inv = (dir) => (fs.existsSync(dir)
  ? fs.readdirSync(dir).map((n) => {
    const st = fs.statSync(path.join(dir, n));
    return n + ':' + (st.isFile() ? st.size : 'dir');
  }).sort().join(',') : '(absent)');
const lyricBefore = inv(lyricRoot);
const lxBefore = inv(lxRoot);
console.log('scene: llm-keys.dat=' + keysBefore + ' bytes, llm.json sha=' + jsonHashBefore.slice(0, 12)
  + ', ini sha=' + iniHashBefore.slice(0, 12));

function exeRunning() {
  try {
    return /penguin-wall\.exe/i.test(execSync('tasklist /FI "IMAGENAME eq penguin-wall.exe" /NH', { encoding: 'utf8' }));
  } catch (error) { return false; }
}

// ---------------------------------------------------------------- 假接口（可延迟响应头 / 挂死）
function fakeServer(reply, { headerDelayMs = 0 } = {}) {
  const seen = [];
  const sockets = new Set();
  const closed = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const entry = { method: req.method, url: req.url, auth: req.headers.authorization, body: text ? JSON.parse(text) : null };
      seen.push(entry);
      const answer = reply(entry);
      if (answer && answer.hang) return;   // 响应头都不发
      setTimeout(() => {
        res.writeHead(answer.status || 200, { 'content-type': 'application/json' });
        res.end(JSON.stringify(answer.json));
      }, headerDelayMs);
    });
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => { sockets.delete(socket); closed.push(Date.now()); });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({
      url: 'http://127.0.0.1:' + server.address().port,
      seen, closed,
      close: () => new Promise((done) => {
        for (const socket of sockets) socket.destroy();
        server.close(done);
      }),
    }));
  });
}
const chatAnswer = (content) => ({
  json: {
    model: 'h27-fake-model',
    choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 400, completion_tokens: 150 },
  },
});
const chatCalls = (fake) => fake.seen.filter((one) => /\/chat\/completions$/.test(one.url));

// ---------------------------------------------------------------- 沙箱真边车（m29 壳子，三条坑都避开）
const sidecarScript = deploy + '/core/index.mjs';
let sidecar = null;
async function startSidecar() {
  const dir = path.join(out, 'h27-sidecar');
  fs.rmSync(dir, { recursive: true, force: true });   // 坑 1：陈旧 conn 指向死端口，目录先清
  fs.mkdirSync(path.join(dir, 'lx'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'penguin-wall.ini'), 'lyrics=1\r\naudio_reactive=0\r\nllm_timeout=600\r\n');
  const conn = path.join(dir, 'core-connection.json');
  const args = [sidecarScript, '--token', TOKEN, '--file', conn,
    '--db', path.join(dir, 'core.db'), '--cache', path.join(dir, 'cache'),
    '--lx-folder', path.join(dir, 'lx'), '--ini', path.join(dir, 'penguin-wall.ini'),
    '--ffmpeg', ffmpeg];
  // 坑 3：stdin 全程 pipe 且不 end——core/index.mjs 靠 EOF 自退；收尾才 end。
  const child = spawn(nodeExe, args, { windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
  child.stdin.on('error', () => { /* 收尾强杀时 EPIPE 不炸父进程 */ });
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
      if (c.pid === child.pid) port = c.port;   // 坑 2：只认自己这次 spawn 的 conn
    } catch { /* not yet */ }
  }
  if (!port) throw new Error('边车没起来\n' + logs.join('\n'));
  const base = 'http://127.0.0.1:' + port;
  // 套件→边车也走 transportJson：T1 边车 305s 后才回话，fetch 会被 undici 300s 掐死。
  const call = async (route, body, timeoutMs) => {
    const res = await transportJson(base + route, {
      method: 'POST',
      headers: { 'x-penguin-token': TOKEN, 'content-type': 'application/json' },
      body: JSON.stringify(body),
      timeoutMs,
    });
    return { status: res.status, json: JSON.parse(res.body) };
  };
  return { child, dir, logs, call };
}

function genBody(fake, overrides) {
  return Object.assign({
    base: fake.url + '/v1', key: KEY, model: 'h27-fake-model',
    lyrics: LYRICS, reference: GOOD, referenceName: 'h27-good.js', hint: '',
    timeoutMs: 8000, clockHz: 30,
  }, overrides);
}
function moodBody(fake, overrides) {
  return Object.assign({
    base: fake.url + '/v1', key: KEY, model: 'h27-fake-model',
    song: { name: '测试歌', singer: '测试歌手' }, lyrics: LYRICS, timeoutMs: 8000,
  }, overrides);
}

// ---------------------------------------------------------------- S 静态定档
console.log('\n---- S) 静态定档 ----');
const llmRepo = read(path.join(repoRoot, 'core/llm.mjs'));
const moodRepo = read(path.join(repoRoot, 'core/mood.mjs'));
check(sha(deploy + '/core/llm.mjs') === sha(path.join(repoRoot, 'core/llm.mjs'))
  && sha(deploy + '/core/mood.mjs') === sha(path.join(repoRoot, 'core/mood.mjs')),
  'S1 部署副本 core/llm.mjs + core/mood.mjs 与仓库逐字节一致（H28：先 build.cmd）');

const genOnce = llmRepo.slice(llmRepo.indexOf('async function generateOnce'), llmRepo.indexOf('function qualityRetryMessage'));
check(genOnce.includes('transportJson(endpoint') && !genOnce.includes('fetch('),
  'S2 generateOnce 走 transportJson，chat 路径无 fetch（undici 摘出请求路径）');
check(genOnce.includes('stream: false'),
  'S3 stream:false 原样（假服务器按非流式 choices JSON 应答，一个都不用改）');
check(llmRepo.includes("import http from 'node:http'") && llmRepo.includes("import https from 'node:https'")
  && llmRepo.includes("target.protocol === 'http:' ? http : (target.protocol === 'https:' ? https : null)")
  && llmRepo.includes('agent: false') && llmRepo.includes("error.name = 'AbortError'"),
  'S4 transportJson 按协议选 node:http/https、一次性连接、超时 name=AbortError（M31 分支识别口径）');
check(moodRepo.includes('transportJson(endpoint') && !/=\s*await fetch\(/.test(moodRepo),
  'S5 mood Pass 1 同走 transportJson（同受 llm_timeout 控制的非流式 chat）');
check(llmRepo.includes('clampInt(request.timeoutMs, 5000, 600000, 300000)'),
  'S6 M31 钳制原样：5..600s 默认 300s');
check(/GET \/models 与 test\(\) 的 ping 仍走 fetch：它们是固定短超时的快请求（2–60s \/ 30s）/.test(llmRepo),
  'S7 GET /models 与 test ping 保留 fetch 的理由已写明（短超时 ≪ undici 300s，不构成 H27 风险）');

// ---------------------------------------------------------------- 主流程
let fatalError = null;
const fakes = [];
try {
  sidecar = await startSidecar();
  console.log('sidecar up (pid=' + sidecar.child.pid + ')');

  // ---- T2 先跑短的：超时完全由 llm_timeout 说话 + M31 文案分支（5s 档） ----
  console.log('\n---- T2) 超时分类（5s 档，挂死接口） ----');
  const hang = await fakeServer(() => ({ hang: true }));
  fakes.push(hang);
  const t2Start = Date.now();
  const t2 = await sidecar.call('/v1/llm/animation', genBody(hang, { timeoutMs: 5000, models: ['h27-fake-model', 'h27-other'] }), 20000);
  const t2Ms = Date.now() - t2Start;
  check(t2.status === 502 && t2.json.ok === false, 'T2a 5s 档超时报失败（HTTP 502）', 'status=' + t2.status);
  check(t2Ms >= 4500 && t2Ms < 9000, 'T2b 在 ~5s 触发（不是 300s，也不是别的隐式上限）', t2Ms + 'ms');
  check(String(t2.json.error).includes('想了 5 秒还没写完') && String(t2.json.error).includes('llm_timeout')
    && String(t2.json.error).includes('更快的模型'),
    'T2c 走 M31 超时人话文案（秒数 + llm_timeout + 更快的模型）', t2.json.error);
  check(!String(t2.json.error).includes('连不上模型接口') && !String(t2.json.error).includes('Headers Timeout'),
    'T2d 绝不归成「连不上模型接口」/ Headers Timeout Error', t2.json.error);
  const t2Attempt = (t2.json.attempts || [])[0] || {};
  check(t2Attempt.kind === 'timeout' && t2Attempt.retryable === false && (t2.json.attempts || []).length === 1,
    'T2e 错误分类 kind=timeout、retryable:false、恰好一次尝试', JSON.stringify(t2.json.attempts));
  check(chatCalls(hang).length === 1 && !sidecar.logs.some((l) => l.includes('llm: retry')),
    'T2f 上游只发一发，无换模型重试', chatCalls(hang).length + ' call(s)');
  await wait(300);
  check(hang.closed.length >= 1, 'T2g 超时后连接被销毁（服务端看到 socket close）', hang.closed.length + ' closed');
  await hang.close();

  // ---- T3 mood Pass 1：慢响应头成功 + 超时分类退启发式 ----
  console.log('\n---- T3) mood Pass 1（慢响应头 / 超时） ----');
  const slowMood = await fakeServer(() => chatAnswer(JSON.stringify(MOOD)), { headerDelayMs: 1200 });
  fakes.push(slowMood);
  const t3a = await sidecar.call('/v1/llm/mood', moodBody(slowMood, { timeoutMs: 8000 }), 20000);
  check(t3a.status === 200 && t3a.json.source === 'pass1' && t3a.json.mood && t3a.json.mood.label === '燃',
    'T3a 响应头延迟 1.2s 仍在超时窗内 -> source=pass1（header 阶段受整体 timer 控制）',
    'source=' + t3a.json.source + ' ms=' + t3a.json.ms);
  await slowMood.close();
  const hangMood = await fakeServer(() => ({ hang: true }));
  fakes.push(hangMood);
  const t3Start = Date.now();
  const t3b = await sidecar.call('/v1/llm/mood', moodBody(hangMood, { timeoutMs: 5000 }), 20000);
  const t3Ms = Date.now() - t3Start;
  check(t3b.status === 200 && t3b.json.source === 'heuristic' && t3b.json.fallback === true
    && String(t3b.json.reason).includes('超时（5s 没回话）'),
    'T3b mood 超时分类「超时（5s 没回话）」退启发式', t3b.json.reason);
  check(t3Ms >= 4500 && t3Ms < 9000 && chatCalls(hangMood).length === 1,
    'T3c ~5s 触发、只发一次不重试', t3Ms + 'ms, ' + chatCalls(hangMood).length + ' call(s)');
  check(sidecar.logs.some((l) => l.includes('mood: fallback heuristic')),
    'T3d 日志原文 mood: fallback heuristic', line(sidecar.logs.join('\n'), /mood: fallback.*/));
  await hangMood.close();

  // ---- T1 决定性：305s 延迟响应头 + llm_timeout=600 -> 成功（一次真等待） ----
  console.log('\n---- T1) 305s 延迟响应头 + llm_timeout=600（真等 ~305s，旧传输此场景必死 ~300s） ----');
  const DELAY_MS = 305000;
  const slow = await fakeServer(() => chatAnswer('```js\n' + GOOD + '\n```'), { headerDelayMs: DELAY_MS });
  fakes.push(slow);
  const t1LogFrom = sidecar.logs.length;   // T2 的超时是预期失败，它的 llm: failed 不算 T1 的账
  const t1Start = Date.now();
  console.log('  T1 asking at ' + new Date().toISOString() + ' (headers arrive after ' + (DELAY_MS / 1000) + 's)...');
  const t1 = await sidecar.call('/v1/llm/animation', genBody(slow, { timeoutMs: 600000 }), 615000);
  const t1Ms = Date.now() - t1Start;
  console.log('  T1 answered after ' + (t1Ms / 1000).toFixed(1) + 's, status=' + t1.status);
  check(t1.status === 200 && t1.json.ok === true && String(t1.json.script || '').includes('penguinLyric'),
    'T1a llm_timeout=600 时 305s（>300s）慢响应头生成成功——undici 隐式 300s 上限已消失',
    'status=' + t1.status + ' scriptChars=' + String(t1.json.script || '').length);
  check(t1Ms >= 303000 && t1Ms < 590000,
    'T1b 真的等了 >300s 才拿到响应（不是提前返回的假证明）', (t1Ms / 1000).toFixed(1) + 's');
  check(chatCalls(slow).length === 1, 'T1c 上游恰好一发（无重试无重发）', chatCalls(slow).length + ' call(s)');
  check(!sidecar.logs.some((l) => l.includes('Headers Timeout'))
    && !sidecar.logs.slice(t1LogFrom).some((l) => l.includes('llm: failed')),
    'T1d 边车日志无 Headers Timeout，T1 期间无 llm: failed（T2 的预期超时不算）');
  check(sidecar.logs.some((l) => /llm: h27-fake-model -> \d+ chars/.test(l)),
    'T1e 边车正常落生成日志', line(sidecar.logs.join('\n'), /llm: h27-fake-model -> .*/));
  await slow.close();

  // ---- T4 超时/长请求之后边车照常服务（句柄收口不影响后续），EOF 正常退出 ----
  console.log('\n---- T4) 边车健康与收尾 ----');
  const fast = await fakeServer(() => chatAnswer('```js\n' + GOOD + '\n```'));
  fakes.push(fast);
  const t4 = await sidecar.call('/v1/llm/animation', genBody(fast, { timeoutMs: 8000 }), 20000);
  check(t4.status === 200 && t4.json.ok === true, 'T4a 超时与 305s 长请求之后，下一发照常成功', 'status=' + t4.status);
  await fast.close();
  check(sidecar.child.exitCode === null, 'T4b 边车全程同一个进程（无崩溃重启）', 'pid=' + sidecar.child.pid);
  check(!sidecar.logs.some((l) => /unhandled|UnhandledPromiseRejection/i.test(l)),
    'T4c 边车日志无 unhandled rejection');
  const exitPromise = new Promise((resolve) => sidecar.child.on('exit', (code) => resolve(code)));
  sidecar.child.stdin.end();
  const exitCode = await Promise.race([exitPromise, wait(10000).then(() => '(still running)')]);
  check(exitCode === 0, 'T4d stdin EOF 后 10s 内正常退出（exit 0）', 'exit=' + exitCode);

  // ---- Z 现场完整性（本套件不写用户目录，只核对） ----
  console.log('\n---- Z) 现场完整性 ----');
  check(keysBefore === 284 && sizeOf(llmKeysPath) === 284, 'Z1 llm-keys.dat 284 -> 284（只 stat 不读内容）',
    keysBefore + ' -> ' + sizeOf(llmKeysPath));
  check(sha(llmJsonPath) === jsonHashBefore && sha(iniPath) === iniHashBefore,
    'Z2 用户 llm.json / ini 逐字节原样', jsonHashBefore.slice(0, 12) + ' / ' + iniHashBefore.slice(0, 12));
  check(inv(lyricRoot) === lyricBefore && inv(lxRoot) === lxBefore, 'Z3 用户 lyric\\ 与 lx\\ 清单不变');
  check(!exeRunning(), 'Z4 无 penguin-wall.exe 残留（本套件不起 exe）');
} catch (error) {
  fatalError = error;
  console.error('FATAL: ' + ((error && error.stack) || error));
} finally {
  for (const fake of fakes) { try { await fake.close(); } catch { /* already closed */ } }
  if (sidecar && sidecar.child.exitCode === null) {
    try { sidecar.child.stdin.end(); } catch { /* ignore */ }
    await wait(1500);
    if (sidecar.child.exitCode === null) {
      try { execSync('taskkill /PID ' + sidecar.child.pid + ' /T /F', { stdio: 'ignore' }); } catch { /* ignore */ }
    }
  }
}

console.log('\n' + (failures === 0 && !fatalError ? 'ALL PASS' : (failures + (fatalError ? 1 : 0)) + ' FAILURE(S)')
  + ' (' + (checks - failures) + '/' + checks + ')');
if (failed.length) console.log('failed: ' + failed.join(' | '));
console.log('logs: ' + path.join(out, 'h27-sidecar', 'sidecar.log'));
process.exit(failures === 0 && !fatalError ? 0 : 1);