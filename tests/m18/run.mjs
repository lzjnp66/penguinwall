// M18 验收：面板「动画库」页 —— 管库（导入 / 绑定 / 设默认 / 改名 / 整理 / 解绑 / 移除）。
//
//   1) 空库：导航到动画库、占位符换成人话、导入 a/b 两份 → 列表 2 行、搜索框能过滤、
//      两行都是「导入的」、库里没绑定也没默认 → 正在放的歌仍走内置。
//   2) 放 A（wy:347230）选 a 点「绑到正在放的这首歌」→ 日志 bound、渲染器换到 a、面板打「当前」。
//   3) 放 B（wy:186016）把 a 设成默认 → B 没有专属动画，按默认用 a。
//   4) 改名（文件跟着改名、头里 name 跟着改）→「整理索引」按文件名把默认找回来 →
//      取消默认（回到内置）→ 再设回默认。
//   5) 放 B 选中 b 绑定 → 点 × 解绑（B 落回默认）→ 移除那份改名后的（进 lyric\removed\、
//      索引少一条、默认没了、B 回到内置）。
//
// 跑之前把 ini、data\llm*、lyric\ 里的 *.js 与索引整体挪开，跑完原样放回；测试写出来的动画删掉。
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { shieldIni, shieldLlm } from '../lib/ini.mjs';
import { exe, dataDir, iniPath, lyricRoot as lyricDir, sampleLayer, lxRoot, suiteDir, outDir } from '../lib/env.mjs';
import { LX_PREP } from '../lib/lx-source.mjs';

const root = suiteDir(import.meta.url);
const out = outDir(import.meta.url);
const removedDir = path.join(lyricDir, 'removed');
// M20 起产品会给库条目自动拍缩略图。m18 往真 lyric\ 导入测试脚本时，
// 产品顺手也会给它们拍图 —— 那些图不属于用户库，收尾必须清干净并断言。
const thumbsDir = path.join(lyricDir, 'thumbs');
const indexPath = path.join(lyricDir, 'library.json');
const sample = fs.readFileSync(sampleLayer, 'utf8');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// 绑定/默认/换渲染器都要真放歌（wy:347230 / wy:186016），依赖部署 lx\ 的音源脚本 + 网络。
// 缺了就整套如实 SKIP，不造假。
const lxReady = fs.existsSync(lxRoot) && fs.readdirSync(lxRoot).some((n) => /\.js$/i.test(n));
if (!lxReady) {
  console.log('SKIP(未验证) m18 整组 —— 需要部署目录 lx\\ 里已装好可用音源脚本，且能联网取址取词。' + LX_PREP);
  console.log('\nSKIPPED（缺前置：音源脚本/网络）');
  process.exit(0);
}

const SONG_A = { key: 'wy:347230', arg: 'wy:347230:320k' };
const SONG_B = { key: 'wy:186016', arg: 'wy:186016:320k' };

// 导入素材：样例正文 + 各自一行注释（文件名就是导入后的歌名）。现造，进 out/。
const importA = path.join(out, 'm18-a.js');
const importB = path.join(out, 'm18-b.js');
fs.writeFileSync(importA, sample + '\n// fixture a\n', 'utf8');
fs.writeFileSync(importB, sample + '\n// fixture b\n', 'utf8');

let failures = 0;
let checks = 0;
const check = (ok, label, extra) => {
  checks++;
  if (!ok) failures++;
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? '   [' + String(extra).slice(0, 260) + ']' : ''));
};
const line = (text, re) => (text.match(re) || [''])[0];
const has = (text, needle) => text.indexOf(needle) >= 0;
const lyricFiles = () => (fs.existsSync(lyricDir) ? fs.readdirSync(lyricDir).filter((n) => /\.js$/.test(n)).sort() : []);
const iniText = () => (fs.existsSync(iniPath) ? fs.readFileSync(iniPath, 'utf8') : '');
const layerOf = () => { const m = iniText().match(/^lyric_layer=(.*)$/m); return m ? m[1].trim() : ''; };
const indexOf_ = () => (fs.existsSync(indexPath) ? JSON.parse(fs.readFileSync(indexPath, 'utf8')) : null);
const entries = () => ((indexOf_() || {}).entries || []);
const defaultId = () => (indexOf_() || {}).defaultId || '';
const entryByFile = (file) => entries().filter((one) => one.file === file)[0] || null;
const listing = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []);
// 测试前把 thumbs\ 整个按字节备份，收尾原样还原。
// 为什么必须备份字节而不是只记文件名：产品「条目没了清图清账」的自愈会把既有缩略图当孤儿删掉，
// 而 m18 会临时替换 library.json —— 产品看到条目没了就清图，只存文件名根本还原不了内容。
const thumbsBefore = listing(thumbsDir);
const thumbsIndexPath = path.join(thumbsDir, 'index.json');
const thumbsIndexBefore = fs.existsSync(thumbsIndexPath) ? fs.readFileSync(thumbsIndexPath, 'utf8') : null;
const thumbsStash = path.join(out, 'thumbs-stash');
fs.rmSync(thumbsStash, { recursive: true, force: true });
fs.mkdirSync(thumbsStash, { recursive: true });
for (const name of thumbsBefore) {
  try { fs.copyFileSync(path.join(thumbsDir, name), path.join(thumbsStash, name)); } catch (error) { }
}
const rx = (text) => String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------------------------------------------------------------- 面板驱动（只读 DOM 采证：S 在 IIFE 里拿不到）
const DRIVER_HEAD = `
(function () {
  var post = function (t) { window.chrome.webview.postMessage(JSON.stringify({ cmd: 'log', text: 'probe: ' + t })); };
  var send = function (obj) { window.chrome.webview.postMessage(JSON.stringify(obj)); };
  var q = function (sel) { return document.querySelector(sel); };
  var qa = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };
  var text = function (sel) { var el = q(sel); return el ? el.textContent : ''; };
  function setInput(sel, value) {
    var el = q(sel);
    if (!el) return false;
    var setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
    setter.call(el, value);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  function rowFiles() {
    return qa('.lyb-row').map(function (row) {
      var b = row.querySelector('b');
      return b ? b.textContent : '?';
    });
  }
  function clickRow(file) {
    var found = qa('.lyb-row').filter(function (row) {
      var b = row.querySelector('b');
      return b && b.textContent === file;
    })[0];
    if (!found) return false;
    found.click();
    return true;
  }
  function act(name) {
    var el = q('.lyb-actions [data-lyb="' + name + '"]');
    if (!el || el.disabled) return false;
    el.click();
    return true;
  }
  function actAny(name) {
    var el = q('[data-lyb="' + name + '"]');
    if (!el || el.disabled) return false;
    el.click();
    return true;
  }
  function unbindChip() {
    var el = q('.lyb-binds [data-lyb="unbind"]');
    if (!el) return false;
    el.click();
    return true;
  }
  function nav(id) {
    var el = q('[data-view="' + id + '"]');
    if (!el) return false;
    el.click();
    return true;
  }
  // 页头「正在放：…」= 面板已经拿到当前这首（绑定/设默认都要它）。
  function playing() { return text('.lyb-head').indexOf('正在放：') >= 0; }
  function hasFlag(label) {
    return qa('.lyb-flag').filter(function (f) { return f.textContent === label; }).length > 0;
  }
  function rowsAre(n) { return qa('.lyb-row').length === n; }
  // 面板偶尔会自己重载一次（那时整页 DOM 是空的）：先把它拉回动画库页，再等状态到齐。
  // file 给了就要求详情里正是这一份（不对就点一下那一行）；返回 false = 这一步下轮重试。
  function ready(file, needPlay) {
    // 先保证在动画库页（「正在放」这句话就在这页的页头上，顺序反了就永远等不到）。
    if (text('#viewTitle') !== '动画库' || !q('.lyb')) { nav('lyrics'); return false; }
    if (needPlay && !playing()) return false;
    if (file && text('.lyb-detail h2') !== file) {
      if (!clickRow(file)) return false;
      return false;
    }
    return true;
  }
  function probe(tag) {
    post(tag + ' rows=' + qa('.lyb-row').length
      + ' files=' + rowFiles().join(',')
      + ' detail=' + text('.lyb-detail h2')
      + ' flags=' + qa('.lyb-flag').map(function (f) { return f.textContent; }).join(',')
      + ' binds=' + qa('.lyb-bind').map(function (f) { return f.textContent; }).join('|')
      + ' actions=' + qa('.lyb-actions [data-lyb]').map(function (b) {
          return b.getAttribute('data-lyb') + (b.disabled ? '(off)' : '');
        }).join(',')
      + ' head=' + text('.lyb-head'));
    post(tag + '2 toast=' + text('#toast') + ' kv=' + text('.lyb-kv'));
  }
  var steps = [];
  var at = 0;
  var retries = 0;
  // 一步返回 false = 还不到时候（比如歌还没到面板），1.2 秒后重跑这一步，最多 40 次。
  function tick() {
    if (at >= steps.length) return;
    var again = false;
    try { again = steps[at]() === false; } catch (error) { post('driver error: ' + error); }
    if (!again) { at++; retries = 0; }
    else if (++retries > 40) { post('gave up on step ' + at); at++; retries = 0; }
    if (at < steps.length) setTimeout(tick, again ? 900 : 1200);
  }
  setTimeout(tick, 400);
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
const shotSize = (file) => (fs.existsSync(file) ? Math.round(fs.statSync(file).size / 1024) : 0);

// ---------------------------------------------------------------- 隔离
const ini = shieldIni();
const llm = shieldLlm();
const fixtureDir = path.join(out, 'fixture');
fs.mkdirSync(fixtureDir, { recursive: true });
for (const name of listing(fixtureDir)) {
  // 上一轮要是崩在中途，先把残留挪回去，别让这一轮从半截开始（目标已有同名就留着不动）。
  const target = path.join(lyricDir, name);
  if (fs.existsSync(target)) { console.log('leftover kept in fixture: ' + name); continue; }
  try { fs.renameSync(path.join(fixtureDir, name), target); } catch (error) { }
}
const stashed = listing(lyricDir).filter((name) => /\.js$/i.test(name) || /^library\.json/.test(name));
for (const name of stashed) fs.renameSync(path.join(lyricDir, name), path.join(fixtureDir, name));
const filesBefore = lyricFiles();
const removedBefore = listing(removedDir);
const baksBefore = fs.existsSync(dataDir) ? fs.readdirSync(dataDir).filter((n) => /^penguin-wall\.ini\.bak-/.test(n)) : [];

const shots = {};
try {
  // 用户 ini 里可能有真 llm_key：摘掉三行，测试不会把它迁进测试用的密钥库。
  const kept = iniText().split(/\r?\n/).filter((t) => !/^llm_(base|model|key)=/.test(t));
  fs.writeFileSync(iniPath, kept.join('\r\n'), 'utf8');
  ini.ensure('lyric_library', '1');

  // ---------------------------------------------------------------- 1) 空库 → 导入两份
  // 第一步只负责把页面拉回动画库页；后面每一步都自己等界面到位（面板偶尔会自载一次）。
  const drive1 = writeDriver('drive-1.js', [
    'steps.push(function () { if (text("#viewTitle") !== "动画库" || !q(".lyb")) { nav("lyrics"); return false; } post("nav true"); });',
    'steps.push(function () {',
    '  if (text("#viewTitle") !== "动画库" || !q(".lyb")) return false;',
    '  if (!rowsAre(0)) return false;',
    '  post("title=" + text("#viewTitle") + " sub=" + text("#viewSub"));',
    '  post("search ph=" + (q("#search") ? q("#search").placeholder : "none")',
    '    + " importbtn=" + !!q(\'[data-lyb="import"]\')',
    '    + " emptyrow=" + text(".lyb-empty-row") + " empty=" + !!q(".lyb-empty")',
    '    + " noside=" + (q("#app") ? q("#app").classList.contains("no-side") : "?"));',
    '  probe("start");',
    '});',
    'steps.push(function () { if (!ready()) return false; send({ cmd: "libraryImport", path: ' + JSON.stringify(importA) + ' }); post("import-a sent"); });',
    'steps.push(function () { if (!ready("m18-a.js")) return false; if (!rowsAre(1)) return false; probe("afterA"); });',
    'steps.push(function () { if (!ready()) return false; send({ cmd: "libraryImport", path: ' + JSON.stringify(importB) + ' }); post("import-b sent"); });',
    'steps.push(function () { if (!ready("m18-a.js")) return false; if (!rowsAre(2)) return false; probe("afterB"); });',
    'steps.push(function () { if (!ready()) return false; setInput("#search", "b"); post("filter sent"); });',
    'steps.push(function () {',
    '  if (!ready("m18-b.js")) return false;',
    '  if (q("#search").value !== "b") { setInput("#search", "b"); return false; }',
    '  if (!rowsAre(1)) return false;',
    '  probe("filterB");',
    '});',
    'steps.push(function () {',
    '  if (!ready()) return false;',
    '  if (q("#search").value !== "") setInput("#search", "");',
    '  if (!rowsAre(2)) return false;',
    '  probe("cleared");',
    '});',
  ]);
  shots.list = path.join(out, 'lyb-list.png');
  fs.rmSync(shots.list, { force: true });
  const log1 = await run('run1', MUSIC(SONG_A).concat(['--eval-file', drive1,
    '--ui-shot', shots.list, '--ui-shot-at', '20', '--seconds', '34']));

  check(/probe: nav true/.test(log1), '左栏有「动画库」并且点得开', line(log1, /probe: nav .*/));
  check(/probe: title=动画库/.test(log1), '页头是「动画库」', line(log1, /probe: title=.*/));
  check(/probe: search ph=搜索动画（文件名\/歌名\/绑定）…/.test(log1),
    '搜索框提示语跟着视图换（不是「搜索壁纸」）', line(log1, /probe: search .*/));
  check(/probe: search .*importbtn=true/.test(log1), '空库也给了「导入…」按钮', line(log1, /importbtn=.*/));
  check(/probe: search .*empty=true/.test(log1), '空库给空状态提示', line(log1, /empty=.*/));
  check(/probe: start rows=0/.test(log1), '开跑时库里一份动画都没有', line(log1, /probe: start .*/));
  check(/library: imported m18-a.js from m18-a.js/.test(log1), '导入 a：日志点名文件', line(log1, /library: imported .*/));
  check(/probe: afterA rows=1 files=m18-a.js detail=m18-a.js/.test(log1),
    '导入后列表一行、右边就是它的详情', line(log1, /probe: afterA .*/));
  check(/probe: afterA2 .*kv=.*导入的/.test(log1), '详情里来源写着「导入的」', line(log1, /probe: afterA2 .*/));
  check(/probe: afterB rows=2 files=m18-a.js,m18-b.js/.test(log1),
    '导入 b 之后两行', line(log1, /probe: afterB .*/));
  check(/probe: filterB rows=1 files=m18-b.js/.test(log1), '搜索框按文件名过滤（只剩 b）', line(log1, /probe: filterB .*/));
  check(/probe: filterB .*head=2 份动画 · 匹配 1/.test(log1), '页头说清「2 份里匹配 1」', line(log1, /probe: filterB .*head=.*/));
  check(/probe: cleared rows=2/.test(log1), '清空搜索回到两行', line(log1, /probe: cleared .*/));
  check(/library: "347230" -> \(builtin\)/.test(log1), '没绑没默认：正在放的这首歌还是内置渲染器',
    line(log1, /library: "347230".*/));
  const lib1 = entries();
  check(lib1.length === 2 && lib1.every((one) => one.source === 'import'), '索引里两条、来源都是 import',
    lib1.map((one) => one.file + '/' + one.source).join(','));
  check(lib1.every((one) => (one.trackKeys || []).length === 0) && defaultId() === '',
    '导入不自动绑定、也不抢默认', JSON.stringify(lib1.map((one) => one.trackKeys)) + ' default=' + defaultId());
  check(lib1.every((one) => !!one.sha256 && !!one.scriptSha256), '导入时就把哈希算好了（面板要显示）',
    lib1.map((one) => (one.scriptSha256 || '').slice(0, 8)).join(','));
  check(/probe: afterB2 .*kv=.*文件哈希/.test(log1), '详情有文件哈希/正文哈希两行', line(log1, /probe: afterB2 .*/));
  check(shotSize(shots.list) > 20, '截图：空库导入两份后的列表页', shotSize(shots.list) + ' KB');

  const idA = (entryByFile('m18-a.js') || {}).id || '';
  const idB = (entryByFile('m18-b.js') || {}).id || '';
  check(/^lq_/.test(idA) && /^lq_/.test(idB) && idA !== idB, '每一份都有独立的 id（面板命令按 id 发）', idA + '/' + idB);

  // ---------------------------------------------------------------- 2) 放 A：绑到这首歌
  const drive2 = writeDriver('drive-2.js', [
    'steps.push(function () { if (!ready("m18-a.js", true)) return false; post("ready head=" + text(".lyb-head")); });',
    'steps.push(function () { if (!ready("m18-a.js", true)) return false; post("selectA true"); probe("selectA"); });',
    'steps.push(function () { if (!ready("m18-a.js", true)) return false; post("bind " + act("bind")); });',
    'steps.push(function () { if (!ready("m18-a.js")) return false; if (!hasFlag("当前")) return false; probe("boundA"); });',
  ]);
  const log2 = await run('run2', MUSIC(SONG_A).concat(['--eval-file', drive2, '--seconds', '20']));

  // 2026-11-25 M20 收回：库条目动作改「集合包含」判定。
  // 原判据把 actions 写死成 bind,default,remove——自 M29 C1（cdbdfca）起中间多了
  // mood-reanalyse（「重新分析情绪」），正则从此永不命中，m18 一跑就 2 条假失败。
  // 意图不变：绑定/设默认/移除三个动作都得在；不限定动作总数，未来再增动作不会误伤。
  // 这不是放宽——仍然逐个要求这三个动作存在，只是不再假定总数恰好是 3。
  function hasActions(text, name) {
    const m = text.match(new RegExp('probe: ' + name + ' .*actions=([a-z,-]*)'));
    if (!m) return false;
    const set = m[1].split(',').filter(Boolean);
    return ['bind', 'default', 'remove'].every(function (a) { return set.indexOf(a) >= 0; });
  }

  check(/probe: selectA true/.test(log2), '列表里点得中 m18-a.js', line(log2, /probe: selectA true/));
  check(hasActions(log2, 'selectA'), '导入的那份给的是绑定/设默认/移除三个动作',
    line(log2, /probe: selectA .*actions=.*/));
  check(/probe: bind true/.test(log2), '「绑到正在放的这首歌」按得下去（正在放 A）', line(log2, /probe: bind .*/));
  check(/library: bound m18-a.js to wy:347230/.test(log2), '日志：绑到 wy:347230', line(log2, /library: bound .*/));
  check(/library: "347230" -> m18-a.js \(bound wy:347230\)/.test(log2), '解析结果成了「按绑定」',
    line(log2, /library: "347230".*/));
  check(/lyric: renderer -> .*m18-a\.js \(bound wy:347230\)/.test(log2), '桌面上的歌词层真的换成了它',
    line(log2, /lyric: renderer -> .*/));
  check(/probe: boundA2 .*toast=已绑定：m18-a\.js ← wy:347230/.test(log2), '面板提示说清「绑了谁给谁」',
    line(log2, /probe: boundA2 .*/));
  check(/probe: boundA .*flags=.*当前/.test(log2), '列表打上「当前」', line(log2, /probe: boundA .*flags=.*/));
  check(/probe: boundA .*binds=wy:347230/.test(log2), '详情里列出绑定的歌（可点掉）', line(log2, /binds=.*/));
  check(/probe: boundA .*head=.*正在放：347230 · 按绑定/.test(log2), '页头说「正在放的这首按绑定匹配」',
    line(log2, /probe: boundA .*head=.*/));
  const bound = entryByFile('m18-a.js') || {};
  check(JSON.stringify(bound.trackKeys) === JSON.stringify([SONG_A.key]), '索引里记下绑定', JSON.stringify(bound.trackKeys));
  check(has(layerOf(), 'm18-a.js'), 'ini 的 lyric_layer 指过去（重启也记得）', layerOf());

  // ---------------------------------------------------------------- 3) 放 B：改默认（先取消、再设回来）
  // B 启动时 ini 的 lyric_layer 指向上一步绑给 A 的那份：库里的默认是空的，于是它被采纳成默认
  // （M17 起的老规矩）。所以这里先「取消默认」，看清 B 掉回内置，再「设为默认动画」看它回来。
  const drive3 = writeDriver('drive-3.js', [
    'steps.push(function () { if (!ready("m18-a.js", true)) return false; post("ready head=" + text(".lyb-head")); });',
    // 启动时它已经是默认（被采纳进来的），按钮这会儿是「取消默认」。
    'steps.push(function () { if (!ready("m18-a.js", true)) return false; if (!hasFlag("默认")) return false; post("undefault " + act("undefault")); });',
    'steps.push(function () { if (!ready("m18-a.js")) return false; if (hasFlag("默认")) return false; probe("undefault"); });',
    'steps.push(function () { if (!ready("m18-a.js")) return false; post("default " + act("default")); });',
    'steps.push(function () { if (!ready("m18-a.js")) return false; if (!hasFlag("默认")) return false; probe("default"); });',
  ]);
  shots.def = path.join(out, 'lyb-default.png');
  fs.rmSync(shots.def, { force: true });
  const log3 = await run('run3', MUSIC(SONG_B).concat(['--eval-file', drive3,
    '--ui-shot', shots.def, '--ui-shot-at', '16', '--seconds', '30']));

  check(/library: adopted m18-a\.js as the default animation/.test(log3),
    '启动时 ini 里那份（上一步绑给 A 的）被采纳成默认——面板上要如实显示', line(log3, /library: adopted .*/));
  check(/probe: undefault true/.test(log3), '「取消默认」按得下去', line(log3, /probe: undefault .*/));
  check(/library: default cleared \(built-in\)/.test(log3), '取消默认：日志说回到内置',
    line(log3, /library: default cleared.*/));
  check(/library: "186016" -> \(builtin\)/.test(log3), '取消默认后 B 立刻掉回内置',
    line(log3, /library: "186016" -> \(builtin\).*/));
  check(/probe: undefault .*head=.*默认：没设/.test(log3), '页头说默认没了', line(log3, /probe: undefault .*head=.*/));
  check(hasActions(log3, 'undefault'), '按钮翻回「设为默认动画」',
    line(log3, /probe: undefault .*actions=.*/));
  check(/probe: default true/.test(log3), '「设为默认动画」按得下去', line(log3, /probe: default .*/));
  check(/library: default -> m18-a.js/.test(log3), '日志：默认改成 m18-a.js', line(log3, /library: default -> .*/));
  check(/library: "186016" -> \(default\) m18-a\.js/.test(log3), 'B 没有专属动画，按默认用上它',
    line(log3, /library: "186016" -> \(default\).*/));
  check(/lyric: renderer -> .*m18-a\.js \(default\)/.test(log3), 'B 的歌词层也换成了它',
    line(log3, /lyric: renderer -> .*/));
  check(/probe: default .*flags=.*默认/.test(log3), '列表打上「默认」', line(log3, /probe: default .*flags=.*/));
  check(/probe: default .*head=.*默认：m18-a\.js/.test(log3), '页头说默认是哪份', line(log3, /probe: default .*head=.*/));
  check(defaultId() === idA, '索引里默认就是 a 那条', defaultId() + ' vs ' + idA);
  check(shotSize(shots.def) > 20, '截图：设成默认之后', shotSize(shots.def) + ' KB');

  // ---------------------------------------------------------------- 4) 改名 → 整理索引 → 取消默认 → 设回默认
  const drive4 = writeDriver('drive-4.js', [
    'steps.push(function () { if (!ready("m18-a.js", true)) return false; post("ready head=" + text(".lyb-head")); });',
    'steps.push(function () {',
    '  if (!ready("m18-a.js", true)) return false;',
    '  if (q("#lybRename") && q("#lybRename").value !== "m18-改名") setInput("#lybRename", "m18-改名");',
    '  post("rename " + actAny("rename"));',
    '});',
    'steps.push(function () { if (!ready("m18-改名.js")) return false; probe("renamed"); });',
    'steps.push(function () { if (!ready("m18-改名.js")) return false; send({ cmd: "libraryRebuild" }); post("rebuild sent"); });',
    'steps.push(function () { if (!ready("m18-改名.js")) return false; if (!rowsAre(2)) return false; probe("rebuilt"); });',
    'steps.push(function () { if (!ready("m18-改名.js")) return false; if (!hasFlag("默认")) return false; post("undefault " + act("undefault")); });',
    'steps.push(function () { if (!ready("m18-改名.js")) return false; if (hasFlag("默认")) return false; probe("undefault"); });',
    'steps.push(function () { if (!ready("m18-改名.js")) return false; post("default2 " + act("default")); });',
    'steps.push(function () { if (!ready("m18-改名.js")) return false; if (!hasFlag("默认")) return false; probe("default2"); });',
  ]);
  const log4 = await run('run4', MUSIC(SONG_B).concat(['--eval-file', drive4, '--seconds', '30']));

  check(/probe: rename true/.test(log4), '改名按钮按得下去', line(log4, /probe: rename .*/));
  check(/library: renamed m18-a.js -> m18-改名.js/.test(log4), '日志：文件跟着改名',
    line(log4, /library: renamed .*/));
  check(!fs.existsSync(path.join(lyricDir, 'm18-a.js')) && fs.existsSync(path.join(lyricDir, 'm18-改名.js')),
    '旧文件没了、新文件在', lyricFiles().join(','));
  const renamedText = fs.existsSync(path.join(lyricDir, 'm18-改名.js'))
    ? fs.readFileSync(path.join(lyricDir, 'm18-改名.js'), 'utf8') : '';
  check(renamedText.indexOf('// @penguin-layer name=m18-改名') === 0, '文件头里 name 跟着改了（索引丢了也能重建）',
    renamedText.split('\n')[0]);
  check(renamedText.indexOf('// fixture a') > 0, '正文原封不动（只加头、只改名）',
    renamedText.split('\n').slice(-2).join(' | '));
  const renamed = entryByFile('m18-改名.js') || {};
  check(renamed.songTitle === 'm18-改名', '索引里的歌名也改了', renamed.songTitle);
  check(JSON.stringify(renamed.trackKeys) === JSON.stringify([SONG_A.key]), '改名没丢绑定（头里带着 track）',
    JSON.stringify(renamed.trackKeys));
  check(/probe: renamed .*detail=m18-改名\.js/.test(log4), '面板上详情标题跟着改', line(log4, /probe: renamed .*/));
  // 改名换的是文件名，绑定和默认都还在这条上（面板上「当前/默认」两个角标都还在）。
  check(/probe: renamed .*flags=.*当前.*默认.*binds=wy:347230/.test(log4),
    '改名之后绑定与默认都还挂在它身上', line(log4, /probe: renamed .*flags=.*/));
  check(/lyric: renderer -> .*m18-改名\.js \(default\)/.test(log4), '正在放的 B 立刻跟上改名后的文件',
    line(log4, /lyric: renderer -> .*改名.*/));
  check(/library: rebuilt 2 -> 2 entries \(default m18-改名\.js\)/.test(log4),
    '整理索引：条目 id 重排，默认按文件名找回来', line(log4, /library: rebuilt .*/));
  check(/probe: rebuilt rows=2 files=m18-b\.js,m18-改名\.js/.test(log4), '整理后还是两份（按文件名重排）',
    line(log4, /probe: rebuilt .*/));
  check(defaultId() === (entryByFile('m18-改名.js') || {}).id, '默认落在重建后的新条目上', defaultId());
  check(/library: default cleared \(built-in\)/.test(log4), '取消默认：日志说回到内置', line(log4, /library: default cleared.*/));
  check(/library: "186016" -> \(builtin\)/.test(log4), '取消默认后 B 解析成内置', line(log4, /library: "186016".*/));
  check(/library: default -> m18-改名\.js/.test(log4), '再设回默认', line(log4, /library: default -> m18-改名.*/));
  check(/probe: default2 .*flags=.*默认/.test(log4), '列表又打上「默认」', line(log4, /probe: default2 .*flags=.*/));

  // ---------------------------------------------------------------- 5) 放 B：绑 b → 解绑 → 移除改名那份
  const drive5 = writeDriver('drive-5.js', [
    'steps.push(function () { if (!ready("m18-b.js", true)) return false; post("ready head=" + text(".lyb-head")); });',
    'steps.push(function () { if (!ready("m18-b.js", true)) return false; post("bindB " + act("bind")); });',
    'steps.push(function () { if (!ready("m18-b.js")) return false; if (!hasFlag("当前")) return false; probe("boundB"); });',
    'steps.push(function () { if (!ready("m18-b.js")) return false; post("unbindB " + unbindChip()); });',
    'steps.push(function () {',
    '  if (!ready("m18-b.js")) return false;',
    '  if (text(".lyb-binds").indexOf("还没绑") < 0) return false;',
    '  probe("unboundB");',
    '});',
    'steps.push(function () { if (!ready("m18-改名.js")) return false; post("remove " + act("remove")); });',
    'steps.push(function () { if (!ready()) return false; if (!rowsAre(1)) return false; probe("removed"); });',
  ]);
  shots.after = path.join(out, 'lyb-after.png');
  fs.rmSync(shots.after, { force: true });
  const log5 = await run('run5', MUSIC(SONG_B).concat(['--eval-file', drive5,
    '--ui-shot', shots.after, '--ui-shot-at', '20', '--seconds', '34']));

  check(/probe: bindB true/.test(log5), 'B 上按「绑到正在放的这首歌」', line(log5, /probe: bindB .*/));
  check(/library: bound m18-b.js to wy:186016/.test(log5), '日志：b 绑到 B', line(log5, /library: bound .*/));
  check(/library: "186016" -> m18-b.js \(bound wy:186016\)/.test(log5), 'B 从「按默认」变成「按绑定」',
    line(log5, /library: "186016".*/));
  check(/probe: boundB .*binds=wy:186016/.test(log5), '详情里挂着 wy:186016', line(log5, /probe: boundB .*binds=.*/));
  check(/probe: unbindB true/.test(log5), '绑定上的 × 点得掉', line(log5, /probe: unbindB .*/));
  check(/library: unbound m18-b.js from wy:186016/.test(log5), '日志：解绑', line(log5, /library: unbound .*/));
  check(/library: "186016" -> \(default\) m18-改名\.js/.test(log5), '解绑后 B 落回默认动画',
    line(log5, /library: "186016" -> (default).*/));
  check(/probe: unboundB .*binds=还没绑任何歌/.test(log5), '详情里回到「还没绑任何歌」', line(log5, /probe: unboundB .*binds=.*/));
  check(/probe: remove true/.test(log5), '移除按钮按得下去', line(log5, /probe: remove .*/));
  check(/library: removed m18-改名\.js/.test(log5), '日志：移除', line(log5, /library: removed .*/));
  check(/library: moved m18-改名\.js -> removed\\m18-改名\.js/.test(log5), '文件挪进 removed\\（没删）',
    line(log5, /library: moved .*/));
  const moved = listing(removedDir).filter((name) => name.indexOf('m18-改名') === 0 && removedBefore.indexOf(name) < 0);
  check(moved.length === 1 && fs.existsSync(path.join(removedDir, moved[0])), 'removed\\ 里真的有这份文件',
    moved.join(','));
  check(entries().length === 1 && entries()[0].file === 'm18-b.js', '索引少一条（只剩 b）',
    entries().map((one) => one.file).join(','));
  check(defaultId() === '', '默认跟着那份一起没了', JSON.stringify(defaultId()));
  check(/library: "186016" -> \(builtin\)/.test(log5), 'B 回到内置渲染器',
    line(log5, /library: "186016" -> \(builtin\).*/));
  check(/probe: removed rows=1 files=m18-b.js/.test(log5), '列表只剩一行', line(log5, /probe: removed .*/));
  check(/probe: removed .*head=.*默认：没设/.test(log5), '页头说默认没了', line(log5, /probe: removed .*head=.*/));
  check(/probe: removed2 .*toast=已移除：lyric\\removed\\m18-改名\.js/.test(log5), '提示说清「文件没删，随时能捞回来」',
    line(log5, /probe: removed2 .*/));
  check(shotSize(shots.after) > 20, '截图：移除之后只剩 b、默认没了', shotSize(shots.after) + ' KB');
} finally {
  await wait(800);
  // 收尾：thumbs\ 整个按备份还原。产品自愈可能已把用户既有图清掉，必须按字节放回。
  const thumbsLeaked = listing(thumbsDir).filter((name) => name !== 'index.json' && thumbsBefore.indexOf(name) < 0);
  const thumbsMissing = thumbsBefore.filter((name) => listing(thumbsDir).indexOf(name) < 0);
  if (fs.existsSync(thumbsStash)) {
    for (const name of listing(thumbsDir)) {
      try { fs.rmSync(path.join(thumbsDir, name), { force: true }); } catch (error) { }
    }
    for (const name of listing(thumbsStash)) {
      try { fs.copyFileSync(path.join(thumbsStash, name), path.join(thumbsDir, name)); } catch (error) { }
    }
  }
  ini.restore();
  llm.restore();
  for (const name of lyricFiles()) {
    if (filesBefore.indexOf(name) >= 0) continue;
    try { fs.rmSync(path.join(lyricDir, name)); } catch (error) { /* already gone */ }
  }
  for (const name of listing(removedDir)) {
    if (removedBefore.indexOf(name) >= 0) continue;
    try { fs.rmSync(path.join(removedDir, name)); } catch (error) { }
  }
  // 这一轮写出来的索引不能盖住用户原来那份：删掉，再把挪走的放回去。
  for (const name of listing(lyricDir)) {
    if (!/^library\.json/.test(name)) continue;
    try { fs.rmSync(path.join(lyricDir, name)); } catch (error) { }
  }
  for (const name of stashed) {
    try { fs.renameSync(path.join(fixtureDir, name), path.join(lyricDir, name)); }
    catch (error) { console.log('restore failed: ' + name + ' (' + error.message + ')'); }
  }
  // M20 新增：产品自动缩略图不许在用户库留残片。
  const thumbsAfter = listing(thumbsDir);
  const thumbsExtra = thumbsAfter.filter((name) => thumbsBefore.indexOf(name) < 0);
  const thumbsStillMissing = thumbsBefore.filter((name) => thumbsAfter.indexOf(name) < 0);
  const indexSame = (thumbsIndexBefore === null)
    ? !fs.existsSync(thumbsIndexPath)
    : (fs.existsSync(thumbsIndexPath) && fs.readFileSync(thumbsIndexPath, 'utf8') === thumbsIndexBefore);
  check(thumbsExtra.length === 0 && thumbsStillMissing.length === 0 && indexSame,
    'Z-thumbs thumbs\\ 按字节还原（测试导入不残留、产品自愈清掉的用户图要放回、index.json 原样）',
    '测试期多拍 ' + thumbsLeaked.length + ' 张 · 自愈清掉 ' + thumbsMissing.length + ' 张 · 现=' + thumbsAfter.length + '/' + thumbsBefore.length + ' · index一致=' + indexSame);
  if (fs.existsSync(dataDir)) {
    for (const name of fs.readdirSync(dataDir)) {
      if (/^penguin-wall\.ini\.bak-/.test(name) && baksBefore.indexOf(name) < 0) {
        try { fs.rmSync(path.join(dataDir, name), { force: true }); } catch (error) { }
      }
    }
  }
}

console.log('\n' + (failures === 0 ? 'ALL PASS' : failures + ' FAILURE(S)')
  + ' (' + (checks - failures) + '/' + checks + ')');
console.log('shots: ' + Object.keys(shots).map((k) => k + '=' + shotSize(shots[k]) + 'KB').join(' '));
process.exit(failures === 0 ? 0 : 1);
