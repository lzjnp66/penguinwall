// M19 验收：AI 生成按歌命名、同内容去重、非当前歌只入库、库条目「重新生成」自己取词。
//
//   1) 放 A（wy:347230），生成 → 文件名就是歌名（`lyric\<A>.js`）、带 @penguin-layer 头、
//      library.json 里 source=ai 且绑定 wy:347230、ini 的 lyric_layer 指过去、状态「已换上」。
//   2) 换一首 B（wy:186016）再生成 → 另一份 `<B>.js`，绑定 wy:186016，两份并存（两首歌两份脚本）。
//   3) 为**不在放的** A 点「重新生成」（直接发 libraryRegenerate）：边车取词 → 写回 `<A>.js`
//      （不产生 `A (2).js`）→ 状态「已存进动画库…（放到《A》时自动用上）」→ ini 仍指着 B 的动画，
//      桌面上的动画没有被打断。
//   4) 同内容去重：让假接口把 `<A>.js` 的正文原样再回一次 → 不写新文件、不复制，
//      日志 `library: same content, reusing <A>.js`，A 那份条目同时绑上 B。
//   5) 401：只留一行「拒绝了这个 Key」，文件与索引都不变。
//
// 跑之前把 ini、data\llm*、lyric\library.json 都备份，跑完原样放回；测试写出来的动画文件删掉。
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { shieldIni, shieldLlm } from '../lib/ini.mjs';
import { exe, dataDir, iniPath, lyricRoot as lyricDir, sampleLayer, lxRoot, suiteDir, outDir } from '../lib/env.mjs';
import { LX_PREP } from '../lib/lx-source.mjs';

const root = suiteDir(import.meta.url);
const out = outDir(import.meta.url);
const indexPath = path.join(lyricDir, 'library.json');
const jsonPath = path.join(dataDir, 'llm.json');
const keysPath = path.join(dataDir, 'llm-keys.dat');
const sample = fs.readFileSync(sampleLayer, 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// 生成按歌名入库（文件名就是歌名），要真放歌拿到歌名，依赖部署 lx\ 的音源脚本 + 网络。
// 缺了就整套如实 SKIP，不造假。
const lxReady = fs.existsSync(lxRoot) && fs.readdirSync(lxRoot).some((n) => /\.js$/i.test(n));
if (!lxReady) {
  console.log('SKIP(未验证) m19 整组 —— 需要部署目录 lx\\ 里已装好可用音源脚本，且能联网取址取词。' + LX_PREP);
  console.log('\nSKIPPED（缺前置：音源脚本/网络）');
  process.exit(0);
}

const KEY = 'sk-m19-0123456789';   // 测试自造的假密钥（只对 127.0.0.1 假接口），非用户密钥
const SONG_A = { key: 'wy:347230', arg: 'wy:347230:320k' };
const SONG_B = { key: 'wy:186016', arg: 'wy:186016:320k' };

let failures = 0;
let checks = 0;
const check = (ok, label, extra) => {
  checks++;
  if (!ok) failures++;
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? '   [' + String(extra).slice(0, 240) + ']' : ''));
};
const line = (text, re) => (text.match(re) || [''])[0];
const count = (text, re) => (text.match(re) || []).length;
const lyricFiles = () => (fs.existsSync(lyricDir) ? fs.readdirSync(lyricDir).filter((n) => /\.js$/.test(n)).sort() : []);
const stripHeader = (text) => {
  let rest = text.replace(/\r\n/g, '\n');
  for (;;) {
    const nl = rest.indexOf('\n');
    const head = nl < 0 ? rest : rest.slice(0, nl);
    if (!head.startsWith('// @penguin-layer ')) return rest;
    rest = nl < 0 ? '' : rest.slice(nl + 1);
  }
};
const entryFor = (state, title) => {
  const list = (state && state.settings && state.settings.lyric && state.settings.lyric.library
    && state.settings.lyric.library.entries) || [];
  return list.filter((one) => one.songTitle === title)[0] || null;
};

// ---------------------------------------------------------------- 假 OpenAI 接口
// H27 轮改造（M29 收尾）：**按请求内容分派，不再按位置排 behavior 队列**。
// 病灶：M29 C1 起每首新歌多一发 Pass 1 画像请求（无缓存时），按 M19 单段式排的
// 位置队列被整体顶错位（上轮 41/49，8 FAIL 全由此派生，产品日志按设计走）。
// 位置队列对「请求数量变化」天生脆弱；按请求特征分派结构性抗未来增删请求。
// 分派规则（产品判据一字不动，只改假服务器怎么决定回什么）：
//   - Pass 1 画像：system 含「情绪分析师」（mood.mjs MOOD_SYSTEM）或 user 索要
//     「情绪画像 JSON」→ 回固定合格画像（过 validateMood），不消耗 Pass 2 的场景状态；
//   - Pass 2 写脚本：按「歌 + 盘上状态」的幂等阶梯（不依赖请求序号）：
//       A：无文件 → bySong；有文件无 evolve 1 → evolve；有 evolve 1 → evolve2；
//       B：无文件 → bySong；有文件 → currentA（去重场景：把 A 现在那份正文原样回去）；
//   - 401 场景（run3 前 scenario='reject401'）：画像与写脚本一律拒——key 不对是全局的。
let scenario = 'normal';   // 'normal' | 'reject401'
let lastTitle = '';
const seen = [];

// 固定合格画像（形状照 m29 假模型 fixture；m19 不断言画像取值，只要求它合格、
// 让产品侧 Pass 1 → 缓存 → Pass 2 注入整条链按设计走）。
const MOOD_REPLY = {
  label: '燃', labelEn: 'driving', valence: 0.62, arousal: 0.88, bpm: 132,
  palette: ['#0b1d3a', '#3fa9f5', '#ffd166'],
  sections: [
    { name: '主歌', start: 0, end: 42, intensity: 0.35 },
    { name: '副歌', start: 42, end: 128, intensity: 0.95 },
  ],
  motifs: [{ keyword: '海阔天空', visual: '横向速度线 + 云层推进' }],
  avoid: ['满屏随机粒子', '彩虹渐变'],
  basis: 'm19 假模型 fixture：固定画像（验收用，不是真分析）',
};

const server = await new Promise((resolve) => {
  const s = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      const entry = { method: req.method, url: req.url, body: text ? JSON.parse(text) : null };
      seen.push(entry);
      if (/\/models$/.test(req.url)) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ data: [{ id: 'm19-model' }] }));
        return;
      }
      const messages = (entry.body && entry.body.messages) || [];
      const system = String((messages[0] && messages[0].content) || '');
      const user = String((messages[1] && messages[1].content) || '');
      const match = user.match(/歌：([^\n]+)/);
      const songLine = match ? match[1] : '';
      lastTitle = songLine.split(' - ')[0].trim();
      const answer = (content) => {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          model: 'm19-model',
          choices: [{ message: { role: 'assistant', content }, finish_reason: 'stop' }],
        }));
      };

      if (scenario === 'reject401') {
        res.writeHead(401, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message: 'invalid api key' } }));
        return;
      }

      // Pass 1 画像请求：按内容识别，回合格画像，绝不触碰 Pass 2 的场景状态。
      if (system.indexOf('情绪分析师') >= 0 || user.indexOf('现在输出这份情绪画像 JSON') >= 0) {
        answer(JSON.stringify(MOOD_REPLY));
        return;
      }

      // Pass 2 写脚本：歌 + 盘上状态的幂等阶梯。
      const titleA = SONG_A.key.split(':')[1];
      const titleB = SONG_B.key.split(':')[1];
      const ownFile = path.join(lyricDir, lastTitle + '.js');
      const exists = fs.existsSync(ownFile);
      const current = exists ? fs.readFileSync(ownFile, 'utf8') : '';
      let body;
      if (lastTitle === titleB && exists) {
        // 去重场景：B 已有自己那份，这次把 A 现在那份正文原样回去。
        const file = path.join(lyricDir, (globalThis.aFile || ''));
        body = fs.existsSync(file) ? stripHeader(fs.readFileSync(file, 'utf8')) : sample + '\n// song: ' + lastTitle + '\n';
      } else if (!exists) {
        body = sample + '\n// song: ' + lastTitle + '\n';
      } else if (current.indexOf('// evolve 1') < 0) {
        body = sample + '\n// song: ' + lastTitle + '\n// evolve 1\n';
      } else {
        body = sample + '\n// song: ' + lastTitle + '\n// evolve 2\n';
      }
      answer('```js\n' + body + '```');
    });
  });
  s.listen(0, '127.0.0.1', () => resolve({ url: 'http://127.0.0.1:' + s.address().port, close: () => new Promise((d) => s.close(d)) }));
});
const BASE = server.url + '/v1';

// ---------------------------------------------------------------- 面板驱动
const DRIVER_HEAD = `
(function () {
  var post = function (t) { window.chrome.webview.postMessage(JSON.stringify({ cmd: 'log', text: 'probe: ' + t })); };
  var send = function (obj) { window.chrome.webview.postMessage(JSON.stringify(obj)); };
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
  await new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    child.on('exit', finish);
    setTimeout(finish, 150000);
  });
  await wait(1500);
  return fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
}

const MUSIC = (song) => ['--music-lx', song.arg, '--music-volume', '0'];
const savedState = () => (fs.existsSync(jsonPath) ? JSON.parse(fs.readFileSync(jsonPath, 'utf8')) : null);
const savedIndex = () => (fs.existsSync(indexPath) ? JSON.parse(fs.readFileSync(indexPath, 'utf8')) : null);
const savedEntries = () => ((savedIndex() || {}).entries || []);
const iniText = () => (fs.existsSync(iniPath) ? fs.readFileSync(iniPath, 'utf8') : '');
const layerOf = () => { const m = iniText().match(/^lyric_layer=(.*)$/m); return m ? m[1].trim() : ''; };

// ---------------------------------------------------------------- 隔离
const ini = shieldIni();
const llm = shieldLlm();
// 库的隔离：把 lyric\ 里现有的 *.js 和索引整体挪到 fixture\，库从「一份都没有」开始跑，
// 跑完再挪回去。不这么做的话，老版本留下的 ai-lyric-*.js 会绑着同一首歌（文件头里有 track=），
// 「重新生成写回自己那份」就会写进那份旧文件，新命名根本没机会出现。
const fixtureDir = path.join(out, 'fixture');
fs.mkdirSync(fixtureDir, { recursive: true });
const stashed = (fs.existsSync(lyricDir) ? fs.readdirSync(lyricDir) : [])
  .filter((name) => /\.js$/i.test(name) || /^library\.json/.test(name));
for (const name of stashed) fs.renameSync(path.join(lyricDir, name), path.join(fixtureDir, name));
const filesBefore = lyricFiles();
fs.mkdirSync(root, { recursive: true });
const baksBefore = fs.existsSync(dataDir) ? fs.readdirSync(dataDir).filter((n) => /^penguin-wall\.ini\.bak-/.test(n)) : [];

try {
  // 用户 ini 里可能有真 llm_key：摘掉三行，测试才不会把它迁进测试用的密钥库。
  const kept = iniText().split(/\r?\n/).filter((text) => !/^llm_(base|model|key)=/.test(text));
  fs.writeFileSync(iniPath, kept.join('\r\n'), 'utf8');
  ini.ensure('lyric_library', '1');

  // ---------------------------------------------------------------- 1) 放 A，生成
  scenario = 'normal';   // A：无文件→bySong，重写→evolve（盘上状态阶梯，见假服务器注释）
  const drive1 = writeDriver('drive-1.js', [
    'steps.push(function () { post("nav " + openSettings()); });',
    'steps.push(function () { post("provider " + setProvider("custom")); });',
    'steps.push(function () {',
    '  var ok = setInput("base", ' + JSON.stringify(BASE) + ');',
    '  ok = setInput("model", "m19-model") && ok;',
    '  ok = setInput("key", ' + JSON.stringify(KEY) + ') && ok;',
    '  post("filled " + ok);',
    '});',
    'steps.push(function () { post("generate " + click(\'[data-cmd="lyricAi"]\')); });',
    'steps.push(function waitDone() {',
    '  var status = statusText();',
    '  if (status.indexOf("已换上") < 0 && status.indexOf("没成功") < 0) { setTimeout(waitDone, 900); return; }',
    '  post("done status=" + status);',
    '  var own = q("#llmOwn");',
    '  post("own=" + (own ? own.textContent : "none"));',
    '  post("regenbtn=" + click(\'[data-regenerate]\'));',   // 「重写这一份」：同一首歌重写它自己那份
    '  setTimeout(function () {',
    '    post("done2 status=" + statusText());',
    '    var again = q("#llmOwn");',
    '    post("own2=" + (again ? again.textContent : "none"));',
    '    // 拍这张截图之前先把 AI 那一块滚到眼前（--ui-shot 在 12 秒）。',
    '    if (again) again.scrollIntoView({ block: "center" });',
    '  }, 4000);',
    '});',
  ]);
  const shotOwn = path.join(out, 'own-animation.png');
  fs.rmSync(shotOwn, { force: true });            // 旧的截图不能替这一次作证
  const log1 = await run('run1', MUSIC(SONG_A).concat(['--eval-file', drive1,
    '--ui-shot', shotOwn, '--ui-shot-at', '12', '--seconds', '30']));

  // --music-lx 不带元数据，曲目名就是 id（Track() 里 name 回落成 id），所以歌名从落盘日志读，
  // 不依赖面板状态到达的时机。
  const genA = (line(log1, /library: generated .*/) || '').match(/library: generated (.+?) for "(.*)" \(bound ([^)]+)\)/);
  const titleA = genA ? genA[2] : '';
  check(!!titleA && titleA === SONG_A.key.split(':')[1], 'A 的曲目名就是 id（--music-lx 没有元数据）',
    titleA + ' | ' + line(log1, /probe: song=.*/));
  check(/probe: filled true/.test(log1), '接口/模型/密钥填好了', line(log1, /probe: filled.*/));
  check(/probe: generate true/.test(log1), '「生成并应用」被点了', line(log1, /probe: generate.*/));
  check(new RegExp('probe: done status=已换上 ' + titleA.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(log1),
    '状态行是「已换上 <歌名>.js」', line(log1, /probe: done .*/));

  const fileA = (genA ? genA[1] : '');
  check(fileA === titleA + '.js', '写的文件名就是歌名', fileA);
  globalThis.aFile = fileA;
  check(fs.existsSync(path.join(lyricDir, fileA)), '动画文件名就是歌名：' + fileA, lyricFiles().filter((n) => n.indexOf(titleA) === 0).join(','));
  const textA = fs.existsSync(path.join(lyricDir, fileA)) ? fs.readFileSync(path.join(lyricDir, fileA), 'utf8') : '';
  check(textA.indexOf('// @penguin-layer name=' + titleA) === 0, '文件开头带 @penguin-layer 头（索引丢了能重建）',
    textA.split('\n')[0]);
  check(textA.indexOf('// song: ' + titleA) > 0, '正文就是模型给的那份', textA.split('\n').slice(-2).join(' | '));

  const libA = savedEntries().filter((one) => one.file === fileA)[0];
  check(!!libA, 'library.json 里有这一条', libA && libA.file);
  check(!!libA && libA.source === 'ai', '来源记成 ai', libA && libA.source);
  check(!!libA && libA.songTitle === titleA, '索引里记着歌名', libA && libA.songTitle);
  check(!!libA && libA.model === 'm19-model', '记着是哪个模型写的', libA && libA.model);
  check(!!libA && JSON.stringify(libA.trackKeys) === JSON.stringify([SONG_A.key]), '绑定的是这首歌（wy:347230）',
    libA && JSON.stringify(libA.trackKeys));
  check(!!libA && !!libA.sha256 && !!libA.scriptSha256 && libA.sha256 !== libA.scriptSha256,
    '文件哈希与正文哈希都记下了（头部不影响正文哈希）', libA && libA.sha256.slice(0, 8) + '/' + libA.scriptSha256.slice(0, 8));
  check(new RegExp('library: generated ' + fileA.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + ' for "'
    + titleA.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '" \\(bound wy:347230\\)').test(log1),
    '日志写清这份是谁的、绑给谁', line(log1, /library: generated .*/));
  check(layerOf() === path.join(lyricDir, fileA).replace(/\//g, '\\') || layerOf().indexOf(fileA) >= 0,
    'ini 的 lyric_layer 指向它', layerOf());
  check(/llm: applied .*\\/.test(log1) && new RegExp('llm: applied .*' + fileA.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(log1),
    '日志说这次真的换上了', line(log1, /llm: applied .*/));

  // 面板上的「重写这一份」：同一首歌再点一次，写回同一个文件、不另存一份。
  check(new RegExp('probe: own=这首歌现在用的是 ' + fileA.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    + '（AI 写的 · m19-model）').test(log1), '面板说清这首歌现在用的是哪一份', line(log1, /probe: own=.*/));
  check(/probe: regenbtn=true/.test(log1), '「重写这一份」按得下去', line(log1, /probe: regenbtn.*/));
  check(count(log1, /llm: applied /g) === 2, '按一下又生成了一次（两次都换上了）', count(log1, /llm: applied /g) + ' 次');
  check(new RegExp('probe: done2 status=已换上 ' + fileA.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(log1),
    '第二次也落在同一个文件上', line(log1, /probe: done2 .*/));
  const evolved = fs.readFileSync(path.join(lyricDir, fileA), 'utf8');
  check(evolved.indexOf('// evolve 1') > 0, '文件里是第二次那版内容', evolved.split('\n').slice(-2).join(' | '));
  check(!fs.existsSync(path.join(lyricDir, titleA + ' (2).js')), '没有因为重写多出一份 (2)',
    lyricFiles().join(','));
  check(fs.existsSync(shotOwn) && fs.statSync(shotOwn).size > 20000, '截图里能看到「重写这一份」那一行',
    fs.existsSync(shotOwn) ? Math.round(fs.statSync(shotOwn).size / 1024) + ' KB' : 'missing');

  // ---------------------------------------------------------------- 2) 放 B：另一份、另一条绑定
  scenario = 'normal';   // B 首发→bySong；regen A（已有 evolve 1）→evolve2；B 再发→currentA 去重
  const entryAId = (savedEntries().filter((one) => one.file === fileA)[0] || {}).id || '';
  const mtimeABefore = fs.statSync(path.join(lyricDir, fileA)).mtimeMs;
  const hashABefore = libA ? libA.scriptSha256 : '';
  check(/^lq_/.test(entryAId), 'A 那条有 id（面板「重新生成」按它发命令）', entryAId);
  check(savedEntries().filter((one) => (one.trackKeys || []).indexOf(SONG_B.key) >= 0).length === 0,
    'B 一开始没有专属动画', savedEntries().length + ' 条里没有 ' + SONG_B.key);

  const drive2 = writeDriver('drive-2.js', [
    'steps.push(function () { post("nav " + openSettings()); });',
    'steps.push(function () { post("generate " + click(\'[data-cmd="lyricAi"]\')); });',
    'steps.push(function waitB() {',
    '  var status = statusText();',
    '  if (status.indexOf("已换上") < 0 && status.indexOf("没成功") < 0) { setTimeout(waitB, 900); return; }',
    '  post("doneB status=" + status);',
    '  send({ cmd: "libraryRegenerate", id: ' + JSON.stringify(entryAId) + ' });',
    '  post("regenA ' + entryAId + '");',
    '});',
    'steps.push(function waitRegen() {',
    '  var status = statusText();',
    '  if (status.indexOf("已存进") < 0 && status.indexOf("没成功") < 0) { setTimeout(waitRegen, 900); return; }',
    '  post("doneRegen status=" + status);',
    '});',
    'steps.push(function () { post("generate2 " + click(\'[data-cmd="lyricAi"]\')); });',
    'steps.push(function waitDedupe() {',
    '  var status = statusText();',
    '  if (status.indexOf("已换上") < 0 && status.indexOf("没成功") < 0) { setTimeout(waitDedupe, 900); return; }',
    '  post("doneDedupe status=" + status);',
    '});',
  ]);
  const log2 = await run('run2', MUSIC(SONG_B).concat(['--eval-file', drive2, '--seconds', '46']));
  const genB = (line(log2, /library: generated .*/) || '').match(/library: generated (.+?) for "(.*)" \(bound ([^)]+)\)/);
  const titleB = genB ? genB[2] : '';
  const fileB = titleB + '.js';

  check(!!titleB && titleB !== titleA, 'B 是另一首歌', titleA + ' / ' + titleB);

  // ① 正常生成 B
  check(new RegExp('probe: doneB status=已换上 ' + titleB.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(log2),
    'B 生成完成并换上', line(log2, /probe: doneB .*/));
  check(fs.existsSync(path.join(lyricDir, fileB)), '第二份文件也是歌名：' + fileB, lyricFiles().join(','));
  const libB = savedEntries().filter((one) => one.file === fileB)[0];
  check(!!libB && JSON.stringify(libB.trackKeys) === JSON.stringify([SONG_B.key]), 'B 那份绑定的是 B（wy:186016）',
    libB && JSON.stringify(libB.trackKeys));
  check(savedEntries().length >= 2, '两首歌两份脚本，索引里两条都在', savedEntries().map((one) => one.file).join(','));
  check(new RegExp('llm: applied .*' + fileB.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(log2),
    '生成 B 那次真的把它换上了', line(log2, /llm: applied .*/));

  // ② 为不在放的 A 点「重新生成」——这一段日志就是证据窗口：只存不换。
  const regenAt = log2.indexOf('library: regenerate ');
  const reuseAt = log2.indexOf('library: same content, reusing ');
  const regenWindow = regenAt < 0 ? '' : log2.slice(regenAt, reuseAt < 0 ? undefined : reuseAt);
  check(/probe: regenA lq_/.test(log2), '拿到了 A 那条的 id', line(log2, /probe: regenA .*/));
  check(new RegExp('probe: doneRegen status=已存进动画库：' + fileA.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    + '（放到《' + titleA.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '》时自动用上）').test(log2),
    '状态行说「已存进动画库…放到《A》时自动用上」', line(log2, /probe: doneRegen .*/));
  const mtimeAAfter = fs.statSync(path.join(lyricDir, fileA)).mtimeMs;
  check(mtimeAAfter > mtimeABefore, 'A 那份文件真的被重新写了一遍', mtimeABefore + ' -> ' + mtimeAAfter);
  check(!fs.existsSync(path.join(lyricDir, titleA + ' (2).js')), '没有另起「A (2).js」——重新生成写回它自己那份',
    lyricFiles().join(','));
  const libA2 = savedEntries().filter((one) => one.file === fileA)[0];
  check(!!libA2 && libA2.scriptSha256 !== hashABefore, 'A 那份的正文哈希变了（内容换了）',
    (libA2 && libA2.scriptSha256 || '').slice(0, 8) + ' vs ' + hashABefore.slice(0, 8));
  check(/library: regenerate ".*" needs its own lyrics \(wy:347230\)/.test(log2),
    '日志说它是去取 A 的歌词了', line(log2, /library: regenerate .*/));
  check(/llm: stored .*not playing/.test(log2), '日志把它记成「存起来，不是正在放的那首」',
    line(log2, /llm: stored .*/));
  check(regenWindow.length > 0 && regenWindow.indexOf('llm: applied') < 0,
    '重新生成那一段没有 llm: applied（桌面动画不被打断）',
    regenWindow.split('\n').filter((one) => one.indexOf('llm:') >= 0).join(' | '));

  // ③ 同内容去重：假接口把 A 现在那份正文原样再回一次
  const filesBeforeDedupe = lyricFiles().join(',');
  const libBeforeDedupe = JSON.stringify(savedEntries());
  check(new RegExp('probe: doneDedupe status=已换上 ' + fileA.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(log2),
    '同内容那次：状态行指向复用的那一份', line(log2, /probe: doneDedupe .*/));
  check(new RegExp('library: same content, reusing ' + fileA.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).test(log2),
    '日志写「同内容，复用」', line(log2, /library: same content.*/));
  check(lyricFiles().join(',') === filesBeforeDedupe, '一个文件都没多写', lyricFiles().join(','));
  const deduped = savedEntries().filter((one) => one.file === fileA)[0];
  check(!!deduped && (deduped.trackKeys || []).indexOf(SONG_B.key) >= 0, '复用的那份同时绑上了 B（一首动画两首歌用）',
    deduped && JSON.stringify(deduped.trackKeys));
  check(savedEntries().length === JSON.parse(libBeforeDedupe).length, '索引条目数没变', savedEntries().length);
  check(layerOf().indexOf(fileA) >= 0, '去重那次直接把桌面换到 A 那份（内容一模一样）', layerOf());

  // ④ 401：只留一行原因
  scenario = 'reject401';   // key 不对是全局的：画像与写脚本一律 401
  const filesBefore401 = lyricFiles().join(',');
  const entriesBefore401 = JSON.stringify(savedEntries());
  const drive3 = writeDriver('drive-3.js', [
    'steps.push(function () { post("nav " + openSettings()); });',
    'steps.push(function () { post("generate " + click(\'[data-cmd="lyricAi"]\')); });',
    'steps.push(function waitFail() {',
    '  var status = statusText();',
    '  if (status.indexOf("没成功") < 0) { setTimeout(waitFail, 900); return; }',
    '  post("done401 status=" + status);',
    '});',
  ]);
  const log3 = await run('run3', MUSIC(SONG_B).concat(['--eval-file', drive3, '--seconds', '24']));
  check(/probe: done401 status=没成功：模型接口拒绝了这个 Key（HTTP 401）：invalid api key/.test(log3),
    '401 报成一句人话', line(log3, /probe: done401 .*/));
  check(lyricFiles().join(',') === filesBefore401, '401 一个文件都不写', lyricFiles().join(','));
  check(JSON.stringify(savedEntries()) === entriesBefore401, '401 不动索引（没有空条目）', String(savedEntries().length));
  await server.close();
} finally {
  await wait(800);
  ini.restore();
  llm.restore();
  for (const name of lyricFiles()) {
    if (filesBefore.indexOf(name) >= 0) continue;
    try { fs.rmSync(path.join(lyricDir, name)); } catch (error) { /* already gone */ }
  }
  // 挪走的旧文件放回去（包括 library.json 和它的 .bak），库回到测试之前的样子。
  for (const name of stashed) {
    try { fs.renameSync(path.join(fixtureDir, name), path.join(lyricDir, name)); }
    catch (error) { console.log('restore failed: ' + name + ' (' + error.message + ')'); }
  }
  if (fs.existsSync(dataDir)) {
    for (const name of fs.readdirSync(dataDir)) {
      if (/^penguin-wall\.ini\.bak-/.test(name) && baksBefore.indexOf(name) < 0) {
        try { fs.rmSync(path.join(dataDir, name), { force: true }); } catch (error) { }
      }
    }
  }
  // run1/run2/run3.log 留着当证据（不进程序目录）。
}

console.log('\n' + (failures === 0 ? 'ALL PASS' : failures + ' FAILURE(S)')
  + ' (' + (checks - failures) + '/' + checks + ')');
process.exit(failures === 0 ? 0 : 1);
