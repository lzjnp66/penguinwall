// M16 验收：AI 服务商 / 模型 / DPAPI 密钥。
//
//   1) 第一次启动：老 ini 的 llm_base/llm_model/llm_key 迁进 data\llm.json + data\llm-keys.dat
//   2) 面板：换服务商 → 填接口/模型/密钥 → 刷新模型列表 → 测试连接 → 生成并应用
//   3) 落盘事实：llm.json 有档案、llm-keys.dat 是 PWKEY1 密文且不含明文 sk-、ini 里没有 llm_key
//   4) 重启：面板还显示「已保存」，生成用的是存下来的密钥和选中的模型
//   5) 本地模式（keyRequired:false）：清掉密钥也能生成，请求里没有 authorization 头
//   6) 日志全文不含密钥
//
// 跑之前把 ini 和 data\llm*.{json,dat} 都备份起来，跑完原样放回（这台的 ini 里有真密钥，
// 测试只让假的进去）。
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { shieldIni, shieldDataBaks } from '../lib/ini.mjs';
import {
  exe, dataDir, iniPath, llmJsonPath as jsonPath, llmKeysPath as keysPath,
  sampleLayer, lyricRoot, suiteDir, outDir,
} from '../lib/env.mjs';

const root = suiteDir(import.meta.url);
const out = outDir(import.meta.url);
const sample = fs.readFileSync(sampleLayer, 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const LEGACY_KEY = 'sk-legacy-0123456789';
const PANEL_KEY = 'sk-panel-abcdefghij';

let failures = 0;
let checks = 0;
const check = (ok, label, extra) => {
  checks++;
  if (!ok) failures++;
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? '   [' + String(extra).slice(0, 220) + ']' : ''));
};
const line = (text, re) => (text.match(re) || [''])[0];

// ---------------------------------------------------------------- fake OpenAI endpoint
function fakeServer(reply, port) {
  const seen = [];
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
      res.writeHead(answer.status || 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(answer.json));
    });
  });
  return new Promise((resolve) => {
    server.listen(port || 0, '127.0.0.1', () => resolve({
      url: 'http://127.0.0.1:' + server.address().port,
      port: server.address().port,
      seen,
      close: () => new Promise((done) => server.close(done)),
    }));
  });
}

const modelsAnswer = (ids) => ({ json: { object: 'list', data: ids.map((id) => ({ id })) } });
const scriptAnswer = (model) => ({
  json: {
    model,
    choices: [{ message: { role: 'assistant', content: '```js\n' + sample + '\n```' }, finish_reason: 'stop' }],
    usage: { prompt_tokens: 900, completion_tokens: 800 },
  },
});

/** 面板驱动的公共壳子：每一步都重新查节点（状态推送会重渲染整页）。 */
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
  await wait(1500);
  const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
  return { log, seconds: Math.round((Date.now() - started) / 1000) };
}

const MUSIC = ['--music-lx', 'wy:347230:320k', '--music-volume', '0'];
const aiFiles = () => (fs.existsSync(lyricRoot)
  ? fs.readdirSync(lyricRoot).filter((n) => /^ai-lyric-.*\.js$/.test(n))
  : []);

// ---------------------------------------------------------------- shield + clean start
const ini = shieldIni();
// 这条测的是服务商/密钥面板与重试，落盘细节交给 m19：关掉动画库，回到「ai-lyric-时间戳.js」那条老路。
ini.ensure('lyric_library', '0');
const aside = path.join(out, 'aside');
fs.mkdirSync(aside, { recursive: true });
function moveAside(file) {
  if (!fs.existsSync(file)) return;
  const target = path.join(aside, path.basename(file));
  fs.rmSync(target, { force: true });
  fs.renameSync(file, target);
}
function putBack(file) {
  const target = path.join(aside, path.basename(file));
  if (fs.existsSync(target)) {
    fs.rmSync(file, { force: true });
    fs.renameSync(target, file);
  } else {
    fs.rmSync(file, { force: true });     // 这个文件原来是测试造出来的
  }
}

const before = aiFiles();
const created = [];
// H16：用户真机留下的真密钥备份会抢在 backupFiles[0]，先把它们挪出 data\（不删不读不打印），跑完放回。
const userBaks = shieldDataBaks(path.join(out, 'user-baks'));
// 迁移会留一份 ini 备份（回滚用）；测试造出来的那几份跑完要收走，别留在用户的数据目录里。
const baksBefore = fs.existsSync(dataDir)
  ? fs.readdirSync(dataDir).filter((n) => /^penguin-wall\.ini\.bak-/.test(n)) : [];


try {
  // 老版本的样子：ini 里三行 llm_*，data 里还没有 llm.json / llm-keys.dat。
  moveAside(jsonPath);
  moveAside(keysPath);
  ini.ensure('llm_base', 'http://127.0.0.1:1/v1');
  ini.ensure('llm_model', 'legacy-model');
  ini.ensure('llm_key', LEGACY_KEY);

  // ---------------------------------------------------------------- 1) 迁移 + 面板整条链
  const server = await fakeServer((entry) => (/\/models$/.test(entry.url)
    ? modelsAnswer(['panel-model', 'panel-model-2'])
    : scriptAnswer('panel-model')));
  const shot = path.join(out, 'ai-settings.png');

  const drive1 = writeDriver('drive-1.js', [
    'steps.push(function () { post("nav " + openSettings()); });',
    'steps.push(function () { post("provider " + setProvider("custom")); });',
    'steps.push(function () {',
    '  var ok = setInput("base", ' + JSON.stringify(server.url + '/v1') + ');',
    '  ok = setInput("model", "panel-model") && ok;',
    '  ok = setInput("key", ' + JSON.stringify(PANEL_KEY) + ') && ok;',
    '  ok = setInput("hint", "满屏大字，安静的段落静止") && ok;',
    '  post("filled " + ok);',
    '});',
    'steps.push(function () { post("refresh " + click(\'[data-cmd="llmModels"]\')); });',
    'steps.push(function () {',
    '  var options = document.querySelectorAll("#llmModelSelect option");',
    '  var names = [];',
    '  for (var i = 0; i < options.length; i++) names.push(options[i].getAttribute("value"));',
    '  post("models=" + names.join(",") + " note=" + noteText());',
    '});',
    'steps.push(function () { post("test " + click(\'[data-cmd="llmTest"]\')); });',
    'steps.push(function () { post("testnote=" + noteText()); });',
    'steps.push(function () { post("generate " + click(\'[data-cmd="lyricAi"]\')); });',
    'steps.push(function tick3() {',
    '  var status = statusText();',
    '  if (status.indexOf("已换上") < 0 && status.indexOf("没成功") < 0) { setTimeout(tick3, 900); return; }',
    '  post("done status=" + status);',
    '});',
  ]);

  const first = await run('run1', MUSIC.concat(['--eval-file', drive1, '--ui-shot', shot,
    '--ui-shot-at', '26', '--seconds', '30']));

  check(/probe: nav true/.test(first.log), 'the settings page opened', line(first.log, /probe: nav.*/));
  check(/probe: provider true/.test(first.log), 'the provider dropdown switched to 自定义接口',
    line(first.log, /probe: provider.*/));
  check(/probe: filled true/.test(first.log), 'base / model / key / hint all filled',
    line(first.log, /probe: filled.*/));
  check(/probe: refresh true/.test(first.log), 'the 刷新模型列表 button was clicked',
    line(first.log, /probe: refresh.*/));
  check(/probe: models=.*panel-model/.test(first.log), 'the model list came back into the panel',
    line(first.log, /probe: models=.*/));
  check(/probe: test true/.test(first.log), 'the 测试连接 button was clicked', line(first.log, /probe: test .*/));
  check(/probe: testnote=可用（\d+ ms）/.test(first.log), '测试连接 says 可用（xx ms）',
    line(first.log, /probe: testnote.*/));
  check(/probe: done status=已换上/.test(first.log), 'the generated script was applied',
    line(first.log, /probe: done .*/));

  const modelsCall = server.seen.find((one) => /\/models$/.test(one.url));
  const chatCalls = server.seen.filter((one) => /\/chat\/completions$/.test(one.url));
  check(!!modelsCall && modelsCall.method === 'GET', 'the sidecar asked GET /v1/models', modelsCall && modelsCall.url);
  check(!!modelsCall && modelsCall.auth === 'Bearer ' + PANEL_KEY, 'the models call carried the key',
    modelsCall && modelsCall.auth ? 'given' : 'missing');
  const chat = chatCalls[chatCalls.length - 1];
  check(!!chat && chat.body.model === 'panel-model', 'the chat call used the selected model',
    chat && chat.body.model);
  check(!!chat && chat.auth === 'Bearer ' + PANEL_KEY, 'the chat call carried the stored key',
    chat && chat.auth ? 'given' : 'missing');

  // ---- 落盘事实
  const saved = fs.existsSync(jsonPath) ? JSON.parse(fs.readFileSync(jsonPath, 'utf8')) : null;
  check(!!saved && saved.version === 1, 'data\\llm.json exists with version 1', saved && saved.version);
  const custom = saved && saved.profiles && saved.profiles.custom;
  check(!!custom, 'the custom profile was written', custom && JSON.stringify(custom).slice(0, 120));
  check(!!custom && custom.base === server.url + '/v1', 'its base is what the panel typed', custom && custom.base);
  check(!!custom && custom.model === 'panel-model', 'its model is the one that was picked', custom && custom.model);
  check(!!custom && Array.isArray(custom.models) && custom.models.indexOf('panel-model-2') >= 0,
    'the refreshed list was stored (offline next time)', custom && (custom.models || []).join(','));
  const legacy = saved && saved.profiles && saved.profiles.legacy;
  check(!!legacy && legacy.base === 'http://127.0.0.1:1/v1' && legacy.model === 'legacy-model',
    'the old ini values were migrated into a legacy profile', legacy && JSON.stringify(legacy).slice(0, 120));
  check(!/sk-/.test(fs.readFileSync(jsonPath, 'utf8')), 'llm.json holds no key material');

  const vault = fs.existsSync(keysPath) ? fs.readFileSync(keysPath) : null;
  check(!!vault && vault.slice(0, 6).toString('ascii') === 'PWKEY1', 'data\\llm-keys.dat starts with PWKEY1',
    vault && vault.length + ' bytes');
  check(!!vault && vault.indexOf('sk-') < 0, 'the vault is binary and holds no plaintext key');
  check(!!vault && vault.length > 100, 'the vault really has a ciphertext blob', vault && vault.length);

  const iniNow = fs.readFileSync(iniPath, 'utf8');
  check(!/^llm_key=/m.test(iniNow), 'llm_key is gone from penguin-wall.ini',
    line(iniNow, /^llm_.*/m));
  const backupFiles = fs.existsSync(dataDir)
    ? fs.readdirSync(dataDir).filter((n) => /^penguin-wall\.ini\.bak-/.test(n)) : [];
  check(backupFiles.length > 0, 'the ini was copied aside for rollback first', backupFiles.join(','));
  if (backupFiles.length) {
    const copy = fs.readFileSync(path.join(dataDir, backupFiles[0]), 'utf8');
    check(new RegExp('^llm_key=' + LEGACY_KEY + '$', 'm').test(copy),
      'that backup still has the pre-migration ini line', line(copy, /^llm_key=.*/m) ? '(present)' : '(missing)');
  }

  const log1 = first.log;
  check(!new RegExp(PANEL_KEY).test(log1), 'the panel key never reached the log');
  check(!new RegExp(LEGACY_KEY).test(log1), 'the migrated key never reached the log');
  check((log1.match(/sk-/g) || []).length === 0, 'no line in the log contains sk-',
    (log1.match(/.*sk-.*/g) || []).slice(0, 2).join(' | '));
  check(/llm: provider custom keyRequired=False/.test(log1), 'the log says which profile was used',
    line(log1, /llm: provider .*/));
  check(fs.existsSync(shot) && fs.statSync(shot).size > 20000, 'the settings page was captured',
    fs.existsSync(shot) ? Math.round(fs.statSync(shot).size / 1024) + ' KB' : 'missing');

  const after1 = aiFiles().filter((n) => !before.includes(n));
  created.push(...after1);
  await server.close();

  // ---------------------------------------------------------------- 2) 重启之后还在
  const drive2 = writeDriver('drive-2.js', [
    'steps.push(function () { post("nav " + openSettings()); });',
    'steps.push(function () {',
    '  post("key=" + placeholder("key") + " |model=" + valueOf("model") + " |base=" + valueOf("base")',
    '    + " |provider=" + (q(\'[data-llm="provider"]\') ? q(\'[data-llm="provider"]\').value : "?"));',
    '});',
    'steps.push(function () { post("generate " + click(\'[data-cmd="lyricAi"]\')); });',
    'steps.push(function tick2() {',
    '  var status = statusText();',
    '  if (status.indexOf("已换上") < 0 && status.indexOf("没成功") < 0) { setTimeout(tick2, 900); return; }',
    '  post("done status=" + status);',
    // 状态推送会重渲染整页（滚动位置也归零），所以等有结论之后再把这一块滚到眼前，
    // 并且一直按着，好让 --ui-shot 拍到它。
    '  var box = q(".llm-provider");',
    '  if (box) box.scrollIntoView({ block: "center" });',
    '  setInterval(function () { var again = q(".llm-provider"); if (again) again.scrollIntoView({ block: "center" }); }, 700);',
    '});',
  ]);

  const server2 = await fakeServer((entry) => (/\/models$/.test(entry.url)
    ? modelsAnswer(['panel-model'])
    : scriptAnswer('panel-model')), server.port);      // 同一个端口：存下来的 base 还指着它
  const shot2 = path.join(out, 'ai-block.png');
  const second = await run('run2', MUSIC.concat(['--eval-file', drive2, '--ui-shot', shot2,
    '--ui-shot-at', '22', '--seconds', '40']));
  check(/probe: key=已保存 ….{4}/.test(second.log), 'after a restart the panel still says 已保存',
    line(second.log, /probe: key=.*/));
  check(/probe: key=[^|]*\|\s*model=panel-model\s*\|\s*base=http:\/\/127\.0\.0\.1:\d+\/v1\s*\|\s*provider=custom/
    .test(second.log), 'the picked provider, base and model survived the restart', line(second.log, /probe: key=.*/));
  check(/probe: done status=已换上/.test(second.log), 'a second run generated and applied again',
    line(second.log, /probe: done .*/));
  const chat2 = server2.seen.filter((one) => /\/chat\/completions$/.test(one.url)).pop();
  check(!!chat2 && chat2.auth === 'Bearer ' + PANEL_KEY, 'the key came back out of DPAPI for the request',
    chat2 && chat2.auth ? 'given' : 'missing');
  check(!!chat2 && chat2.body.model === 'panel-model', 'the request used the stored model', chat2 && chat2.body.model);
  check((second.log.match(/sk-/g) || []).length === 0, 'the restart log has no key either',
    (second.log.match(/.*sk-.*/g) || []).slice(0, 2).join(' | '));
  check(fs.existsSync(shot2) && fs.statSync(shot2).size > 20000, 'the rearranged AI block was captured',
    fs.existsSync(shot2) ? Math.round(fs.statSync(shot2).size / 1024) + ' KB' : 'missing');
  created.push(...aiFiles().filter((n) => !before.includes(n)));
  await server2.close();

  // ---------------------------------------------------------------- 3) 本地模式：没有密钥
  const local = await fakeServer((entry) => (/\/models$/.test(entry.url)
    ? { json: { models: [{ name: 'local-model' }] } }        // Ollama 那种形状
    : scriptAnswer('local-model')));
  const drive3 = writeDriver('drive-3.js', [
    'steps.push(function () { post("nav " + openSettings()); });',
    'steps.push(function () { post("clear " + click(\'[data-cmd="llmKeyClear"]\')); });',
    'steps.push(function () {',
    '  var ok = setInput("base", ' + JSON.stringify(local.url + '/v1') + ');',
    '  ok = setInput("model", "local-model") && ok;',
    '  post("filled " + ok + " keyplaceholder=" + placeholder("key"));',
    '});',
    'steps.push(function () { post("generate " + click(\'[data-cmd="lyricAi"]\')); });',
    'steps.push(function tick4() {',
    '  var status = statusText();',
    '  if (status.indexOf("已换上") < 0 && status.indexOf("没成功") < 0) { setTimeout(tick4, 900); return; }',
    '  post("done status=" + status);',
    '});',
  ]);
  const third = await run('run3', MUSIC.concat(['--eval-file', drive3, '--seconds', '40']));
  check(/probe: clear true/.test(third.log), 'the 清除 button removed the stored key', line(third.log, /probe: clear.*/));
  check(/keyplaceholder=本地接口可以留空/.test(third.log), 'the panel now says a local endpoint may be empty',
    line(third.log, /probe: filled.*/));
  check(/probe: done status=已换上/.test(third.log), 'generation worked with no key at all',
    line(third.log, /probe: done status.*/));
  const chat3 = local.seen.filter((one) => /\/chat\/completions$/.test(one.url)).pop();
  check(!!chat3 && !chat3.auth, 'the local request sent no Authorization header', chat3 && chat3.auth);
  check(!!chat3 && chat3.body.model === 'local-model', 'it used the typed model name', chat3 && chat3.body.model);
  check(/llm: provider custom keyRequired=False key=none/.test(third.log), 'the log says there was no key',
    line(third.log, /llm: provider .*/));
  created.push(...aiFiles().filter((n) => !before.includes(n)));
  await local.close();
} finally {
  await wait(800);
  for (const file of [jsonPath, keysPath]) {
    try { putBack(file); } catch (error) { console.log('restore ' + file + ': ' + error.message); }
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
  userBaks.restore();   // H16：用户原来的真密钥备份原样放回
  for (const folder of ['run1', 'run2', 'run3']) {
    try { fs.rmSync(path.join(out, folder + '.log'), { force: true }); } catch (error) { }
  }
}

console.log('\n' + (failures === 0 ? 'ALL PASS' : failures + ' FAILURE(S)')
  + '  (' + (checks - failures) + '/' + checks + ' assertions)');
console.log('shot: ' + path.join(out, 'ai-settings.png'));
console.log('removed test scripts: ' + (created.join(', ') || 'none'));
process.exit(failures === 0 ? 0 : 1);
