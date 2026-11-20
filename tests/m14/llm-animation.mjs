// M14：面板上的「AI 写动画」整条链走一遍。
//   1) 真的假接口（OpenAI 兼容）：收请求、回一份带 ```js 围栏的渲染器
//   2) 真程序：面板切到设置 → 填四格 → 点「生成并应用」→ 边车发出去 → 存文件 → 换渲染器
//   3) 再看一次启动：ini 里已经指向那份新脚本，桌面歌词真出字
//   4) 错误路径：接口回 401，只留一行原因，不写文件
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { shieldIni, shieldLlm } from '../lib/ini.mjs';
import { exe, lyricRoot as lyricFolder, sampleLayer, lxRoot, deployRx, suiteDir, outDir } from '../lib/env.mjs';
import { LX_PREP } from '../lib/lx-source.mjs';

const root = suiteDir(import.meta.url);
const out = outDir(import.meta.url);
const sample = fs.readFileSync(sampleLayer, 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// 这条要真放歌（桌面歌词出字、music: page drift），依赖部署 lx\ 里已装好的音源脚本 + 网络。
// 缺了就整套如实 SKIP，不造假。
const lxReady = fs.existsSync(lxRoot) && fs.readdirSync(lxRoot).some((n) => /\.js$/i.test(n));
if (!lxReady) {
  console.log('SKIP(未验证) m14 整组 —— 需要部署目录 lx\\ 里已装好可用音源脚本，且能联网取址取词。' + LX_PREP);
  console.log('\nSKIPPED（缺前置：音源脚本/网络）');
  process.exit(0);
}

let failures = 0;
let checks = 0;
const check = (ok, label, extra) => {
  checks++;
  if (!ok) failures++;
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra ? '   [' + String(extra).slice(0, 200) + ']' : ''));
};
const line = (text, re) => (text.match(re) || [''])[0];

/** 一个假的 OpenAI 兼容接口。reply(times, body) -> {status, json} */
function fakeServer(reply) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const body = text ? JSON.parse(text) : null;
      seen.push({ url: req.url, auth: req.headers.authorization, body });
      const answer = reply(seen.length, body);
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

/** 面板里的驱动脚本：切设置页、填四格、反复点生成，直到状态行给出结论。 */
function writeDrive(file, baseUrl) {
  fs.writeFileSync(file, `(function () {
  var BASE = ${JSON.stringify(baseUrl)};
  function post(text) { window.chrome.webview.postMessage(JSON.stringify({ cmd: 'log', text: 'probe: ' + text })); }
  function statusText() {
    var fields = document.querySelector('.llm-fields');
    if (!fields || !fields.parentNode) return '';
    var warn = fields.parentNode.querySelector('.warn-line');
    return warn ? warn.textContent : '';
  }
  function openSettings() {
    var nav = document.querySelector('[data-view="settings"]');
    if (nav && !document.querySelector('.llm-fields')) nav.click();
  }
  function fill(field, value) {
    var el = document.querySelector('[data-llm="' + field + '"]');
    if (!el) return false;
    var setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  var tries = 0;
  function tick() {
    tries++;
    if (tries > 16) { post('drive: gave up, status=' + statusText()); return; }
    openSettings();
    var status = statusText();
    if (tries > 1 && (status.indexOf('已换上') >= 0 || status.indexOf('没成功') >= 0)) {
      post('drive: done status=' + status);
      return;
    }
    if (tries === 1) {
      var filled = fill('base', BASE) && fill('model', 'fake-model') && fill('key', 'sk-test') && fill('hint', '满屏大字');
      post('drive: fields ' + (filled ? 'filled' : 'missing') + ' base=' + BASE);
    } else {
      var button = document.querySelector('[data-cmd="lyricAi"]');
      if (button && !button.disabled) { button.click(); post('drive: click ' + tries); }
      else post('drive: click ' + tries + ' skipped (button ' + (button ? 'busy' : 'missing') + ')');
    }
    setTimeout(tick, 2000);
  }
  setTimeout(tick, 400);
})();`, 'utf8');
}

async function run(tag, args) {
  const logFile = path.join(out, tag + '.log');
  fs.rmSync(logFile, { force: true });
  const child = spawn(exe, args.concat(['--no-tray', '--no-dialog', '--log', logFile]), { stdio: 'ignore' });
  const started = Date.now();
  await new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    child.on('exit', finish);
    setTimeout(finish, 120000);
  });
  await wait(1200);
  const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
  return { log, seconds: (Date.now() - started) / 1000 };
}

const aiFiles = () => (fs.existsSync(lyricFolder)
  ? fs.readdirSync(lyricFolder).filter((name) => /^ai-lyric-.*\.js$/.test(name)) : []);

const ini = shieldIni();
const llm = shieldLlm();   // M16：密钥库也是状态，测完原样放回
// M19 之后「生成」默认按歌名入库、同内容复用（那份链路由 m19/run.mjs 专门验）。这条 M14 验收
// 测的是老落盘路径（时间戳文件名、不带头），所以把动画库关掉跑 —— 那也是用户 lyric_library=0 时的样子。
ini.ensure('lyric_library', '0');
const before = aiFiles();
const created = [];
const okDrive = path.join(out, 'drive-ok.js');
const badDrive = path.join(out, 'drive-bad.js');

try {
  // ---------------------------------------------------------------- 1) 正路
  const server = await fakeServer(() => ({
    json: {
      model: 'fake-model',
      choices: [{ message: { role: 'assistant', content: '好的，这是脚本：\n```js\n' + sample + '\n```\n' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1200, completion_tokens: 900 },
    },
  }));
  writeDrive(okDrive, server.url + '/v1');
  const shot = path.join(out, 'ai-settings.png');

  const first = await run('ai-ok', [
    '--music-lx', 'wy:347230:320k', '--music-volume', '0',
    '--eval-file', okDrive, '--ui-shot', shot, '--ui-shot-at', '34', '--seconds', '45',
  ]);

  check(/probe: drive: fields filled/.test(first.log), 'the panel filled the four fields',
    line(first.log, /probe: drive: fields.*/));
  check(/llm: asking fake-model at http:\/\/127\.0\.0\.1:\d+\/v1 ref=\S+\.js lyrics=\d+ lines/.test(first.log),
    'the kernel handed lyrics + the template to the sidecar', line(first.log, /llm: asking .*/));
  check(server.seen.length >= 1, 'the fake model endpoint was called', server.seen.length + ' request(s)');
  const request = server.seen[0];
  if (request) {
    check(request.url === '/v1/chat/completions', 'the sidecar called /chat/completions', request.url);
    check(request.auth === 'Bearer sk-test', 'the key travelled as a Bearer header', request.auth);
    check(request.body.model === 'fake-model', 'the model name went along', request.body.model);
    const user = request.body.messages[1].content;
    check(/歌词文档/.test(user) && /words/.test(user), 'the lyric document was in the prompt', user.length + ' chars');
    check(/penguinLyric/.test(user), 'the reference renderer was in the prompt too');
    check(/满屏大字/.test(user), 'the extra requirement was in the prompt');
    check(request.body.stream === false && request.body.max_tokens > 1000, 'one non-streaming call with a token budget',
      'max_tokens=' + request.body.max_tokens);
  }
  check(new RegExp('llm: applied ' + deployRx + '\\\\lyric\\\\ai-lyric-\\d{8}-\\d{6}\\.js \\(\\d+ chars, \\d+ bytes').test(first.log),
    'the script was saved next to the program', line(first.log, /llm: applied .*/));
  check(/lyric: renderer -> .*ai-lyric-/.test(first.log), 'the engine switched to it',
    line(first.log, /lyric: renderer -> .*/));
  check(/lyric: layer .*ai-lyric-\d{8}-\d{6}\.js \(\d+ bytes/.test(first.log), 'the page got the new renderer',
    line(first.log, /lyric: layer .*/));
  check(/lyric: page renderer penguin\.lyric\/1/.test(first.log), 'the generated script announced the contract',
    line(first.log, /lyric: page renderer .*/));
  check(/probe: drive: done status=已换上 ai-lyric-/.test(first.log), 'the panel showed the outcome',
    line(first.log, /probe: drive: done .*/));
  check(fs.existsSync(shot) && fs.statSync(shot).size > 20000, 'the settings panel was captured',
    fs.existsSync(shot) ? Math.round(fs.statSync(shot).size / 1024) + ' KB' : 'missing');
  check(!/sk-test/.test(first.log), 'the key never reached the log');

  const after = aiFiles().filter((name) => !before.includes(name));
  created.push(...after);
  check(after.length === 1, 'exactly one new script file was written', after.join(','));
  if (after.length) {
    const saved = fs.readFileSync(path.join(lyricFolder, after[0]), 'utf8');
    check(saved.trim() === sample.trim(), 'the saved file is the model answer, no fences left behind',
      saved.length + ' chars');
  }
  await server.close();

  // ---------------------------------------------------------------- 2) 重启之后还在用
  const second = await run('ai-apply', [
    '--music-lx', 'wy:347230:320k', '--music-volume', '0',
    '--lyric-shot', path.join(out, 'ai-layer.png'), '--seconds', '22',
  ]);
  check(/lyric: layer .*ai-lyric-\d{8}-\d{6}\.js/.test(second.log), 'the ini still points at the generated script',
    line(second.log, /lyric: layer .*/));
  check(/music: page drift=[+-]?\d+ms/.test(second.log), 'the generated layer is alive on the desktop',
    line(second.log, /music: page drift=.*/));
  const layerShot = path.join(out, 'ai-layer.png');
  check(fs.existsSync(layerShot) && fs.statSync(layerShot).size > 20000, 'the desktop really drew it',
    fs.existsSync(layerShot) ? Math.round(fs.statSync(layerShot).size / 1024) + ' KB' : 'missing');

  // ---------------------------------------------------------------- 3) 错误路径
  const badServer = await fakeServer(() => ({ status: 401, json: { error: { message: 'invalid api key' } } }));
  writeDrive(badDrive, badServer.url);
  const third = await run('ai-bad', [
    '--music-lx', 'wy:347230:320k', '--music-volume', '0',
    '--eval-file', badDrive, '--seconds', '40',
  ]);
  check(/llm: failed: 模型接口拒绝了这个 Key（HTTP 401）：invalid api key/.test(third.log),
    'a rejected key comes back as one readable line', line(third.log, /llm: failed: .*/));
  check(!/llm: applied/.test(third.log), 'nothing was saved when the model refused');
  const afterBad = aiFiles().filter((name) => !before.includes(name));
  check(afterBad.length === created.length, 'the bad run added no file', afterBad.join(','));
  check(/probe: drive: done status=没成功/.test(third.log), 'the panel showed the failure',
    line(third.log, /probe: drive: done .*/));
  await badServer.close();
} finally {
  await wait(800);
  ini.restore();
  llm.restore();
  for (const name of created) {
    try { fs.rmSync(path.join(lyricFolder, name)); } catch (error) { /* already gone */ }
  }
}

console.log('\n' + (failures === 0 ? 'ALL PASS' : failures + ' FAILURE(S)')
  + '  (' + (checks - failures) + '/' + checks + ' assertions)');
console.log('shots: ' + path.join(out, 'ai-settings.png') + '  ' + path.join(out, 'ai-layer.png'));
console.log('removed test scripts: ' + (created.join(', ') || 'none'));
process.exit(failures === 0 ? 0 : 1);
