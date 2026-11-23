// M26 验收：设置页 UI 重排（音源脚本两行卡片、右侧预览 key-value、两种窗口尺寸都不溢出）。
//
//   1) 1360×860：库里挑一张不是当前壁纸的卡 → 点「应用到桌面」→ 按钮换成状态徽标；
//      进设置页 → 三个脚本卡片（1 个真跑、2 个停用的，其中一个名字超长）两行结构、
//      6 个平台 chips、摘要一行、工具栏与列表左对齐、没有任何横向溢出、超长名被省略；
//      分区头统一、Tab 顺序按 DOM 顺序、“? 说明”可聚焦、开关点击区 ≥40px。
//   2) 行为不变：停用真脚本 → 卡片变 off、计数变 0 → 再启用 → 卡片回到运行中 + 6 平台；
//      「刷新状态」还是发 lx list。
//   3) 1080×680：同样的断言再跑一遍（右侧预览收到 336、卡片仍不溢出），出第二张截图。
//
// 隔离：ini 整体备份/还原（window_width/height 临时改）；lx 目录整体挪到 lx-backup/，
// 跑完清掉测试造的文件再原样放回；用户 ini 里可能有真 llm_key，摘掉三行。
// M34 收尾补盾（测试侧，判据不变）：本套会起真边车，边车读写 core.db——照 m22/m34 纪律
// 加 shieldDb + shieldLlm（lib 挪盘版），用户库/密钥档案一个字节不碰；「应用到桌面」写的是
// 盾内临时 ini 的 current 键，用户 ini 的 current 不受影响。
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { shieldIni, shieldLlm, shieldDb } from '../lib/ini.mjs';
import { exe, iniPath, lxRoot, suiteDir, outDir } from '../lib/env.mjs';
import { findLxSource, LX_PREP } from '../lib/lx-source.mjs';

const root = suiteDir(import.meta.url);
const out = outDir(import.meta.url);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// 音源脚本运行时由使用者自备（常带卡密，绝不入库）；缺了整套如实 SKIP，不造假。
const src = findLxSource(out);
if (!src) {
  console.log('SKIP(未验证) m26 整组 —— ' + LX_PREP);
  console.log('\nSKIPPED（缺前置：使用者自备音源脚本）');
  process.exit(0);
}
const source = src.file;
console.log('音源脚本: ' + source + '（' + src.origin + '）');

// 停用的那两份：同一份脚本去掉 @name 行（名字就落到文件名上，正好拿来测超长名字），只是挂 .js.off。
const LONG_NAME = '这是一个名字长到会把音源脚本卡片撑破的特别版本请看看标题会不会溢出到右边的开关和移除按钮上'
  + '再往后加一串字让文件名真的超过卡片宽度这才算验收到位音源脚本合集版';
const SHORT_NAME = '另一个停用的脚本';

let failures = 0;
let checks = 0;
const check = (ok, label, extra) => {
  checks++;
  if (!ok) failures++;
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? '   [' + String(extra).slice(0, 300) + ']' : ''));
};
const line = (text, re) => (text.match(re) || [''])[0];
const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');
const listing = (dir) => (fs.existsSync(dir) ? fs.readdirSync(dir).sort() : []);
const shotSize = (file) => (fs.existsSync(file) ? Math.round(fs.statSync(file).size / 1024) : 0);

// ---------------------------------------------------------------- 面板驱动（只读 DOM 采证）
const DRIVER_HEAD = `
(function () {
  var post = function (t) { window.chrome.webview.postMessage(JSON.stringify({ cmd: 'log', text: 'probe: ' + t })); };
  var send = function (obj) { window.chrome.webview.postMessage(JSON.stringify(obj)); };
  var q = function (sel) { return document.querySelector(sel); };
  var qa = function (sel) { return Array.prototype.slice.call(document.querySelectorAll(sel)); };
  var text = function (sel) { var el = q(sel); return el ? el.textContent : ''; };
  function clean(t) { return String(t == null ? '' : t).replace(/\\s+/g, ' ').trim(); }
  function nav(id) { var el = q('[data-view="' + id + '"]'); if (!el) return false; el.click(); return true; }
  function box(el) { if (!el) return null; var r = el.getBoundingClientRect();
    return { l: Math.round(r.left), r: Math.round(r.right), w: Math.round(r.width), h: Math.round(r.height) }; }
  // 看得见 = 有三块以上的 client rect（[hidden] 的元素是 0）
  function shown(el) { return !!el && el.getClientRects().length > 0; }
  function statesOf() {
    return qa('.lx-card').map(function (c) {
      var s = c.querySelector('.lx-state');
      return c.className.indexOf('off') >= 0 ? 'off' : (s ? (s.className.split(' ').pop()) : '?');
    }).join(',');
  }
  function focusRuleCount() {
    var n = 0;
    for (var i = 0; i < document.styleSheets.length; i++) {
      var rules = null;
      try { rules = document.styleSheets[i].cssRules; } catch (error) { continue; }
      if (!rules) continue;
      for (var j = 0; j < rules.length; j++) {
        if (String(rules[j].cssText || '').indexOf('focus-visible') >= 0) n++;
      }
    }
    return n;
  }
  // 浏览器 Tab 走的就是这些元素，顺序 = 文档顺序（querySelectorAll 保证）
  function focusables() {
    var sel = 'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex]:not([tabindex="-1"])';
    return qa(sel).filter(function (el) {
      if (el.closest('[hidden]')) return false;
      var r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return false;
      var cs = getComputedStyle(el);
      return cs.visibility !== 'hidden' && cs.display !== 'none';
    });
  }
  function libraryReady() { return text('#viewTitle') === '库' && qa('[data-card]').length > 0; }
  // 注意：只认「三张卡片在不在」，运行中与否由具体那一步自己等（停用/启用期间本来就没有运行中）
  function settingsReady() { return text('#viewTitle') === '设置' && qa('.lx-card').length === 3; }
  var steps = [];
  var at = 0;
  var retries = 0;
  function tick() {
    if (at >= steps.length) return;
    var again = false;
    try { again = steps[at]() === false; } catch (error) { post('driver error: ' + error); }
    if (!again) { at++; retries = 0; }
    else if (++retries > 40) { post('gave up on step ' + at); at++; retries = 0; }
    if (at < steps.length) setTimeout(tick, again ? 900 : 1200);
  }
  setTimeout(tick, 500);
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
  return read(logFile);
}

// ---------------------------------------------------------------- 隔离
const ini = shieldIni();
const llmShield = shieldLlm();
const dbShield = shieldDb();

/** 用户的 lx 目录整体挪开（同盘改名），跑完清空测试造的文件再原样放回。 */
function shieldLx() {
  const backup = path.join(out, 'lx-backup');
  fs.rmSync(backup, { recursive: true, force: true });
  fs.mkdirSync(backup, { recursive: true });
  fs.mkdirSync(lxRoot, { recursive: true });
  for (const name of fs.readdirSync(lxRoot)) {
    if (name === 'removed') continue;              // 用户自己的「已移除」区一份都不动
    fs.renameSync(path.join(lxRoot, name), path.join(backup, name));
  }
  return {
    restore() {
      for (const name of fs.readdirSync(lxRoot)) {
        if (name === 'removed') continue;
        fs.rmSync(path.join(lxRoot, name), { recursive: true, force: true });
      }
      for (const name of fs.readdirSync(backup))
        fs.renameSync(path.join(backup, name), path.join(lxRoot, name));
      fs.rmSync(backup, { recursive: true, force: true });
    },
  };
}

const lx = shieldLx();
const removedBefore = listing(path.join(lxRoot, 'removed'));

// 停用的那两份：同一份脚本去掉 @name 行（名字就落到文件名上，正好拿来测超长名字）。
const bodyWithoutName = fs.readFileSync(source, 'utf8').split(/\r?\n/)
  .filter((one) => !/^\s*\*?\s*@name\b/.test(one))
  .join('\n');

// 三份脚本：一份真的（星海，6 平台）、一份超长名字的（停用）、一份短名字的（停用）。
// 每次开程序前都按这个状态重置一遍：上一轮要是停在半路，这一轮不该跟着歪。
function resetFixture() {
  for (const name of listing(lxRoot)) {
    if (name === 'removed') continue;
    fs.rmSync(path.join(lxRoot, name), { recursive: true, force: true });
  }
  fs.writeFileSync(path.join(lxRoot, '星海音乐源.js'), fs.readFileSync(source, 'utf8'), 'utf8');
  fs.writeFileSync(path.join(lxRoot, LONG_NAME + '.js.off'), bodyWithoutName, 'utf8');
  fs.writeFileSync(path.join(lxRoot, SHORT_NAME + '.js.off'), bodyWithoutName, 'utf8');
}
resetFixture();

const shots = {};
let dryNote = null;
try {
  // 用户 ini 里可能有真 llm_key：摘掉三行，测试不会把它迁进测试用的密钥库。
  const kept = read(iniPath).split(/\r?\n/).filter((t) => !/^llm_(base|model|key)=/.test(t));
  fs.writeFileSync(iniPath, kept.join('\r\n'), 'utf8');

  // ---------------------------------------------------------------- 1) 1360×860
  ini.ensure('window_width', '1360');
  ini.ensure('window_height', '860');

  const drive1 = writeDriver('drive-1360.js', [
    // 库里挑一张「不是当前」的卡：点一下，侧栏有「应用到桌面」就说明它还不是当前。
    // M34 收尾驱动适配（判据不变）：点卡触发 renderAll() 重建整个卡片网格，旧 NodeList
    // 里后续节点全部脱离文档，click 冒泡不到 document 委托——只有第一张真被点中；
    // 首卡恰是当前壁纸时就误报「every card is already current」。改为快照 id 序、
    // 每轮按 id 重查活节点再点，并先打印首卡身份与当前壁纸供实证。
    'steps.push(function () {',
    '  if (!libraryReady()) { nav("library"); return false; }',
    '  var ids = qa("[data-card]").map(function (c) { return c.getAttribute("data-card"); });',
    '  var using = q("[data-card] .using");',
    '  var currentId = using ? using.closest("[data-card]").getAttribute("data-card") : "(none)";',
    '  post("lib-order n=" + ids.length + " first=" + ids[0] + " current=" + currentId',
    '    + " head3=" + ids.slice(0, 3).join(" | "));',
    '  var picked = null;',
    '  for (var i = 0; i < ids.length; i++) {',
    '    var card = q(\'[data-card="\' + CSS.escape(ids[i]) + \'"]\');',
    '    if (!card) continue;',
    '    card.click();',
    '    if (shown(q("#btnApply"))) { picked = ids[i]; break; }',
    '  }',
    '  if (!picked) { post("no applicable card: every card is already current"); return; }',
    '  post("picked=" + picked + " applyShown=" + shown(q("#btnApply")) + " badgeShown=" + shown(q("#pvState")));',
    '});',
    // 点「应用到桌面」
    'steps.push(function () {',
    '  if (text("#viewTitle") !== "库") { nav("library"); return false; }',
    '  var apply = q("#btnApply");',
    '  if (!shown(apply)) return false;',
    '  apply.click();',
    '  post("apply sent");',
    '});',
    // 按钮消失、徽标出现，而且 facts 里没有裸的「—」
    'steps.push(function () {',
    '  if (text("#viewTitle") !== "库") { nav("library"); return false; }',
    '  var badge = q("#pvState");',
    '  if (!shown(badge) || shown(q("#btnApply"))) return false;',
    '  post("badge shown=" + clean(badge.textContent) + " h=" + box(badge).h',
    '    + " applyShown=" + shown(q("#btnApply")) + " applyDisabled=" + q("#btnApply").disabled);',
    '  post("facts=" + clean(text("#pvFacts")));',
    '  post("facts2 dims=" + qa("#pvFacts dd.dim").length',
    '    + " bareDash=" + qa("#pvFacts dd").filter(function (d) { return clean(d.textContent) === "—"; }).length',
    '    + " locBtn=" + !!q("#pvFacts [data-open]")',
    '    + " locMono=" + (q("#pvFacts dd.loc .mono") ? getComputedStyle(q("#pvFacts dd.loc .mono")).fontFamily.slice(0, 20) : "none"));',
    '});',
    // 进设置页，等三张卡片都在
    'steps.push(function () {',
    '  if (!settingsReady()) { if (text("#viewTitle") !== "设置") nav("settings"); return false; }',
    '  post("settings cards=" + qa(".lx-card").length + " states=" + statesOf());',
    '});',
    // 布局探针：两行结构、chips、摘要、工具栏对齐、无溢出
    'steps.push(function () {',
    '  if (!settingsReady()) { if (text("#viewTitle") !== "设置") nav("settings"); return false; }',
    '  var cards = qa(".lx-card");',
    '  var running = cards.filter(function (c) { return /运行中/.test(c.textContent); });',
    '  if (running.length !== 1) return false;',
    '  if (!running[0].querySelectorAll(".lx-chips i").length) return false;',
    '  var rows = cards.map(function (c) {',
    '    return (c.querySelector(".lx-card-head") ? "H" : "-") + (c.querySelector(".lx-card-foot") ? "F" : "-");',
    '  }).join(",");',
    '  post("rows=" + rows + " states=" + statesOf()',
    '    + " chips=" + running[0].querySelectorAll(".lx-chips i").length',
    '    + " chipsText=" + Array.prototype.map.call(running[0].querySelectorAll(".lx-chips i"), function (c) { return c.textContent; }).join("/"));',
    '  var long = cards.filter(function (c) {',
    '    var n = c.querySelector(".lx-name"); return n && n.scrollWidth > n.clientWidth + 2;',
    '  });',
    '  var longName = long.length ? long[0].querySelector(".lx-name") : null;',
    '  post("names=" + cards.map(function (c) { return clean((c.querySelector(".lx-name") || {}).textContent || "").slice(0, 12); }).join("/")',
    '    + " longClipped=" + long.length',
    '    + " longScroll=" + (longName ? longName.scrollWidth : 0) + "/" + (longName ? longName.clientWidth : 0));',
    '  var tools = q(".lx-tools");',
    '  var list = q(".lx-list");',
    '  var firstBtn = q(".lx-tools .btn");',
    '  var firstCard = cards[0];',
    '  post("tools nb=" + qa(".lx-tools .btn").length',
    '    + " which=" + qa(".lx-tools .btn").map(function (b) { return b.getAttribute("data-lx"); }).join(",")',
    '    + " align=" + box(firstBtn).l + "/" + box(firstCard).l',
    '    + " toolsTop=" + box(tools).r + " listTop=" + box(list).r);',
    '  post("sum=" + clean(text(".lx-sum")) + " count=" + clean(text(".lx-sum-count"))',
    '    + " folder=" + clean(text("[data-lx-folder]"))',
    '    + " folderTitle=" + (q("[data-lx-folder]") ? q("[data-lx-folder]").getAttribute("title") : "none"));',
    '  var doc = document.documentElement;',
    '  post("overflow doc=" + doc.scrollWidth + "/" + doc.clientWidth',
    '    + " content=" + (q("#content") ? box(q("#content")).r : 0)',
    '    + " block=" + (q("#lxBlock") ? box(q("#lxBlock")).r : 0));',
    '  post("overflow2 cardR=" + cards.map(function (c) { return box(c).r; }).join(",")',
    '    + " cardOver=" + cards.filter(function (c) { return box(c).r > box(q("#lxBlock")).r + 1; }).length',
    '    + " chipsOver=" + cards.filter(function (c) {',
    '        var ch = c.querySelector(".lx-chips"); return ch && box(ch).r > box(c).r + 1;',
    '      }).length);',
    '  post("sections=" + qa(".section").length + " heads=" + qa(".section-head").length',
    '    + " mores=" + qa(".more summary").length',
    '    + " h3s=" + qa(".section-head h3").length);',
    '  post("sizes switch=" + box(q("#setFullscreen")).h + " smallSwitch=" + box(q(".lx-card .switch.small input")).h',
    '    + " btn=" + box(q("[data-cmd=\\"rescan\\"]")).h + " select=" + box(q("#setFps")).h);',
    '  post("style tabular=" + getComputedStyle(q(".lx-ver")).fontVariantNumeric',
    '    + " lxList=" + getComputedStyle(q(".lx-list")).overflowY + "/" + getComputedStyle(q(".lx-list")).maxHeight',
    '    + " focusRules=" + focusRuleCount());',
    '  post("side w=" + (q("#side") ? box(q("#side")).w : 0)',
    '    + " sectionW=" + qa(".section").map(function (s) { return box(s).w; }).join(","));',
    '});',
    // Tab 顺序：可聚焦元素按文档顺序、每个都真能拿到焦点、第一个是帧率下拉框
    'steps.push(function () {',
    '  if (!settingsReady()) { if (text("#viewTitle") !== "设置") nav("settings"); return false; }',
    '  var all = focusables();',
    '  var inContent = all.filter(function (el) { return q("#content").contains(el); });',
    '  if (!inContent.length) return false;',
    '  var okFocus = 0;',
    '  var probe = inContent.slice(0, 10);',
    '  for (var i = 0; i < probe.length; i++) { probe[i].focus(); if (document.activeElement === probe[i]) okFocus++; }',
    '  var ordered = 0;',
    '  for (var j = 1; j < inContent.length; j++) {',
    '    var rel = inContent[j - 1].compareDocumentPosition(inContent[j]);',
    '    if (rel & 4) ordered++;',
    '  }',
    '  function nameOf(el) {',
    '    return el.id || (el.getAttribute("data-cmd") ? "cmd:" + el.getAttribute("data-cmd") : el.tagName.toLowerCase());',
    '  }',
    '  post("tab n=" + inContent.length + " focused=" + okFocus + "/" + probe.length',
    '    + " ordered=" + ordered + "/" + (inContent.length - 1)',
    '    + " first=" + nameOf(inContent[0])',
    '    + " seq=" + probe.map(nameOf).join(">"));',
    '  post("tab2 applyInTab=" + all.filter(function (el) { return el.id === "btnApply"; }).length',
    '    + " badgeInTab=" + all.filter(function (el) { return el.id === "pvState"; }).length',
    '    + " sideOpenInTab=" + all.filter(function (el) { return el.id === "btnOpenFolder"; }).length',
    '    + " summaryInTab=" + all.filter(function (el) { return el.tagName === "SUMMARY"; }).length);',
    '});',
    // 行为：停用真脚本 → 卡片 off、计数 0（按文件名点，别认位置：停用后列表会重排）
    'steps.push(function () {',
    '  if (!settingsReady()) { if (text("#viewTitle") !== "设置") nav("settings"); return false; }',
    '  var box = q("[data-lx-toggle=\\"星海音乐源.js\\"]");',
    '  if (!box || !box.checked) return false;',
    '  box.checked = false;',
    '  box.dispatchEvent(new Event("change", { bubbles: true }));',
    '  post("toggle-off sent=" + box.getAttribute("data-lx-toggle"));',
    '});',
    'steps.push(function () {',
    '  if (text("#viewTitle") !== "设置") { nav("settings"); return false; }',
    '  if (qa(".lx-card").length !== 3) return false;',
    '  if (qa(".lx-card.off").length < 1) return false;',
    '  post("after-off off=" + qa(".lx-card.off").length + " states=" + statesOf()',
    '    + " count=" + clean(text(".lx-sum-count")));',
    '});',
    // 再启用回来（同样按文件名认；停用后文件成了 .js.off，所以用前缀匹配）
    'steps.push(function () {',
    '  if (!settingsReady()) { if (text("#viewTitle") !== "设置") nav("settings"); return false; }',
    '  var box = q("[data-lx-toggle^=\\"星海音乐源\\"]");',
    '  if (!box || box.checked) return false;',
    '  box.checked = true;',
    '  box.dispatchEvent(new Event("change", { bubbles: true }));',
    '  post("toggle-on sent=" + box.getAttribute("data-lx-toggle"));',
    '});',
    'steps.push(function () {',
    '  if (text("#viewTitle") !== "设置") { nav("settings"); return false; }',
    '  if (qa(".lx-card").length !== 3) return false;',
    '  var running = qa(".lx-card").filter(function (c) { return /运行中/.test(c.textContent); });',
    '  if (running.length !== 1) return false;',
    '  if (running[0].querySelectorAll(".lx-chips i").length !== 6) return false;',
    '  post("after-on on=" + running.length + " chips=" + running[0].querySelectorAll(".lx-chips i").length',
    '    + " states=" + statesOf() + " count=" + clean(text(".lx-sum-count")));',
    '});',
    // 「刷新状态」还在发 lx list
    'steps.push(function () {',
    '  if (!settingsReady()) { if (text("#viewTitle") !== "设置") nav("settings"); return false; }',
    '  var btn = q(".lx-tools [data-lx=\\"list\\"]");',
    '  if (!btn) return false;',
    '  btn.click();',
    '  post("refresh clicked tools=" + qa(".lx-tools .btn").map(function (b) { return b.getAttribute("data-lx"); }).join(","));',
    '});',
    // 截图：把音源脚本那块拉到中间
    'steps.push(function () {',
    '  if (!settingsReady()) { if (text("#viewTitle") !== "设置") nav("settings"); return false; }',
    '  var block = q("#lxBlock");',
    '  if (block) block.scrollIntoView({ block: "center" });',
    '  post("ready for the 1360 shot");',
    '});',
  ]);
  if (process.argv.indexOf('--dry') >= 0) throw { dryRun: true, message: drive1 };
  shots.big = path.join(out, 'settings-1360.png');
  fs.rmSync(shots.big, { force: true });
  const log1 = await run('run1360', ['--eval-file', drive1,
    '--ui-shot', shots.big, '--ui-shot-at', '74', '--seconds', '88']);

  check(/engine: started/.test(log1), '程序起来了', line(log1, /engine: started.*/));
  check(/probe: picked=\S+ applyShown=true badgeShown=false/.test(log1),
    '库里挑到一张还不是当前的壁纸：给的是「应用到桌面」按钮', line(log1, /probe: picked=.*/));
  check(/probe: apply sent/.test(log1), '按钮点得下去', line(log1, /probe: apply sent/));
  check(/probe: badge shown=已应用到桌面 h=36 applyShown=false/.test(log1),
    '应用之后按钮换成「已应用到桌面」徽标（不再是灰按钮）', line(log1, /probe: badge .*/));
  check(/probe: badge .*applyDisabled=true/.test(log1), '藏起来的按钮同时是 disabled（老驱动不会误点）',
    line(log1, /probe: badge .*applyDisabled=.*/));
  check(/probe: facts=.*位置/.test(log1), '预览详情有 key-value 几行（含位置）', line(log1, /probe: facts=.*/));
  check(/probe: facts2 dims=\d+ bareDash=0/.test(log1), '预览详情里没有裸的「—」，空值都换成了解释',
    line(log1, /probe: facts2 .*/));
  check(/probe: facts2 .*locBtn=true/.test(log1), '位置旁边有「在文件夹中显示」', line(log1, /probe: facts2 .*/));
  check(/probe: facts2 .*locMono="Cascadia Mono"/.test(log1), '位置用等宽字体', line(log1, /probe: facts2 .*/));
  check(/probe: settings cards=3/.test(log1), '设置页里三个脚本三张卡', line(log1, /probe: settings .*/));
  check(/probe: rows=HF,HF,HF/.test(log1), '每个脚本都是「头 + 脚」两行结构', line(log1, /probe: rows=.*/));
  check(/probe: rows=.*states=on,warn,off|probe: rows=.*states=on,off,off/.test(log1),
    '状态点分得清运行中/停用', line(log1, /probe: rows=.*states=.*/));
  check(/probe: rows=.*chips=6/.test(log1), '跑起来的那份报出 6 个平台 chips', line(log1, /probe: rows=.*chips=.*/));
  // 平台顺序由脚本自己决定（这里是 kg/kw/mg/qs/tx/wy）：只要求是那 6 个、一个不多一个不少
  const chipsText = (line(log1, /chipsText=[a-z/]+/) || '').replace('chipsText=', '').split('/').filter(Boolean);
  const platformsWanted = ['wy', 'tx', 'kg', 'kw', 'mg', 'qs'];
  check(chipsText.length === 6 && platformsWanted.every((p) => chipsText.indexOf(p) >= 0),
    'chips 就是那 6 个平台', chipsText.join('/'));
  check(/probe: names=.*longClipped=1/.test(log1), '超长名字被省略号收住（真的比容器宽）',
    line(log1, /probe: names=.*/));
  check(/probe: tools nb=3 which=add,openFolder,list/.test(log1), '三个全局按钮收成一条工具栏',
    line(log1, /probe: tools .*/));
  const align = line(log1, /align=(\d+)\/(\d+)/).replace('align=', '').split('/').map(Number);
  check(align.length === 2 && Math.abs(align[0] - align[1]) <= 1, '工具栏和脚本列表左对齐', align.join('/'));
  check(/probe: sum=1 个启用 \/ 3 个已装/.test(log1), '「现在 N 个启用 / M 个已装」收进一行',
    line(log1, /probe: sum=.*/));
  check(/probe: sum=.*folder=E:\\penguin-wall2\\lx/.test(log1), '同一行里跟着文件夹路径', line(log1, /probe: sum=.*/));
  const over = line(log1, /probe: overflow doc=(\d+)\/(\d+)/);
  const overNums = over.replace('probe: overflow doc=', '').split('/').map(Number);
  check(overNums.length === 2 && overNums[0] <= overNums[1], '整页没有横向滚动', over);
  check(/probe: overflow2 .*cardOver=0/.test(log1), '没有一张卡片越出音源脚本那块', line(log1, /probe: overflow2 .*/));
  check(/probe: overflow2 .*chipsOver=0/.test(log1), '平台 chips 也没越出卡片', line(log1, /probe: overflow2 .*/));
  check(/probe: sections=7 heads=7 mores=\d+ h3s=7/.test(log1), '七个分区都是统一的卡片头',
    line(log1, /probe: sections=.*/));
  check((log1.match(/probe: sections=7 heads=7 mores=(\d+)/) || [, '0'])[1] > 0, '长说明收进了「?」',
    line(log1, /probe: sections=.*mores=.*/));
  const sizes = line(log1, /probe: sizes switch=(\d+) smallSwitch=(\d+) btn=(\d+) select=(\d+)/);
  const sizesN = sizes.replace('probe: sizes ', '').replace(/[a-zA-Z]+=/g, '').split(' ').map(Number);
  check(sizesN.length === 4 && sizesN[0] >= 40 && sizesN[1] >= 40, '开关的点击区 ≥ 40px（大小两种）', sizes);
  check(sizesN.length === 4 && sizesN[2] === sizesN[3], '一行里的按钮和下拉框同高', sizes);
  check(/probe: style tabular=tabular-nums/.test(log1), '版本号用等宽数字', line(log1, /probe: style .*/));
  check(/probe: style .*lxList=auto\/340px/.test(log1), '脚本列表自己滚（限高 + overflow）',
    line(log1, /probe: style .*lxList=.*/));
  check(/probe: style .*focusRules=[1-9]/.test(log1), '样式里有 focus ring 规则', line(log1, /probe: style .*focusRules=.*/));
  const sideW = line(log1, /probe: side w=(\d+)/);
  check(/probe: side w=404/.test(log1), '1360 宽时右侧预览还是 404', sideW);
  check(/probe: tab n=\d+ focused=10\/10/.test(log1), '设置页前十个可聚焦控件都拿得到焦点',
    line(log1, /probe: tab n=.*/));
  const tabLine = line(log1, /probe: tab n=.*/);
  const orderedM = tabLine.match(/ordered=(\d+)\/(\d+)/);
  check(!!orderedM && orderedM[1] === orderedM[2], 'Tab 顺序就是文档顺序', tabLine);
  check(/probe: tab .*first=setFps/.test(log1), '设置页里第一个能 Tab 到的是帧率下拉框', tabLine);
  check(/probe: tab2 applyInTab=0 badgeInTab=0.*summaryInTab=[1-9]/.test(log1),
    '藏起来的按钮和徽标不在 Tab 序列里，「?」进得去', line(log1, /probe: tab2 .*/));
  check(/probe: tab2 .*sideOpenInTab=1/.test(log1), '右边「打开文件夹」还在 Tab 序列里', line(log1, /probe: tab2 .*/));
  check(/ui: lx toggle 星海音乐源\.js -> false/.test(log1), '点开关还是发 lx toggle（停用）',
    line(log1, /ui: lx toggle .*/));
  check(/probe: after-off off=3 states=\S*off/.test(log1), '停用后那张卡压暗、状态点变「已停用」',
    line(log1, /probe: after-off .*/));
  check(/probe: after-off .*count=0 个启用 \/ 3 个已装/.test(log1), '停用后计数跟着变 0',
    line(log1, /probe: after-off .*count=.*/));
  check(/ui: lx toggle 星海音乐源\.js(\.off)? -> true/.test(log1), '再点回去还是发 lx toggle（启用）',
    line(log1, /ui: lx toggle .*-> true/));
  check(/probe: after-on on=1 chips=6/.test(log1), '启用后回到运行中 + 6 个平台',
    line(log1, /probe: after-on .*/));
  check(/probe: after-on .*count=1 个启用 \/ 3 个已装/.test(log1), '计数回到 1', line(log1, /probe: after-on .*/));
  check(/ui: lx list/.test(log1), '「刷新状态」还是发 lx list', line(log1, /ui: lx list/));
  check(/probe: refresh clicked tools=add,openFolder,list/.test(log1), '工具栏三个按钮都还在',
    line(log1, /probe: refresh .*/));
  check(/probe: ready for the 1360 shot/.test(log1), '驱动跑完（1360）', line(log1, /ready for the 1360 shot/));
  check(shotSize(shots.big) > 20, '截图：1360×860 的设置页 + 音源脚本卡片', shotSize(shots.big) + ' KB');

  // ---------------------------------------------------------------- 2) 1080×680
  // 上一轮可能停在半路（脚本文件状态没复原）：开程序前按定义重建一遍。
  resetFixture();
  ini.ensure('window_width', '1080');
  ini.ensure('window_height', '680');

  const drive2 = writeDriver('drive-1080.js', [
    'steps.push(function () {',
    '  // 第一次重试时把现场打出来：这一步卡住时才知道是标题没换还是脚本列表没到',
    '  if (retries === 0) post("diag title=" + text("#viewTitle") + " cards=" + qa(".lx-card").length',
    '    + " rail=" + !!q("[data-view=\\"settings\\"]") + " content=" + !!q("#content"));',
    '  if (!settingsReady()) { if (text("#viewTitle") !== "设置") nav("settings"); return false; }',
    '  var running = qa(".lx-card").filter(function (c) { return /运行中/.test(c.textContent); });',
    '  if (running.length !== 1) return false;',
    '  if (running[0].querySelectorAll(".lx-chips i").length !== 6) return false;',
    '  post("narrow cards=" + qa(".lx-card").length + " states=" + statesOf()',
    '    + " chips=" + running[0].querySelectorAll(".lx-chips i").length',
    '    + " side=" + box(q("#side")).w + " content=" + box(q("#content")).w);',
    '});',
    'steps.push(function () {',
    '  if (!settingsReady()) { if (text("#viewTitle") !== "设置") nav("settings"); return false; }',
    '  var cards = qa(".lx-card");',
    '  var doc = document.documentElement;',
    '  var block = q("#lxBlock");',
    '  post("narrow2 doc=" + doc.scrollWidth + "/" + doc.clientWidth',
    '    + " cardOver=" + cards.filter(function (c) { return box(c).r > box(block).r + 1; }).length',
    '    + " chipsOver=" + cards.filter(function (c) {',
    '        var ch = c.querySelector(".lx-chips"); return ch && box(ch).r > box(c).r + 1;',
    '      }).length);',
    '  var long = cards.filter(function (c) {',
    '    var n = c.querySelector(".lx-name"); return n && n.scrollWidth > n.clientWidth + 2;',
    '  });',
    '  var firstBtn = q(".lx-tools .btn");',
    '  post("narrow3 longClipped=" + long.length',
    '    + " align=" + box(firstBtn).l + "/" + box(cards[0]).l',
    '    + " switch=" + box(q("#setFullscreen")).h + " smallSwitch=" + box(q(".lx-card .switch.small input")).h',
    '    + " secW=" + qa(".section").map(function (s) { return box(s).w; }).join(","));',
    '  post("narrow4 facts=" + clean(text("#pvFacts")) + " dims=" + qa("#pvFacts dd.dim").length',
    '    + " bareDash=" + qa("#pvFacts dd").filter(function (d) { return clean(d.textContent) === "—"; }).length);',
    '});',
    'steps.push(function () {',
    '  if (!settingsReady()) { if (text("#viewTitle") !== "设置") nav("settings"); return false; }',
    '  var block = q("#lxBlock");',
    '  if (block) block.scrollIntoView({ block: "center" });',
    '  post("ready for the 1080 shot");',
    '});',
  ]);
  shots.small = path.join(out, 'settings-1080.png');
  fs.rmSync(shots.small, { force: true });
  const log2 = await run('run1080', ['--eval-file', drive2,
    '--ui-shot', shots.small, '--ui-shot-at', '24', '--seconds', '42']);

  check(/probe: narrow cards=3 states=on,off,off/.test(log2), '窄窗里还是三张卡、状态不变',
    line(log2, /probe: narrow .*/));
  check(/probe: narrow .*chips=6/.test(log2), '窄窗里 6 个平台 chips 一个不少', line(log2, /probe: narrow .*/));
  check(/probe: narrow .*side=336/.test(log2), '右侧预览收到 336', line(log2, /probe: narrow .*/));
  const narrow2 = line(log2, /probe: narrow2 doc=(\d+)\/(\d+)/);
  const narrowN = narrow2.replace('probe: narrow2 doc=', '').split('/').map(Number);
  check(narrowN.length === 2 && narrowN[0] <= narrowN[1], '窄窗整页没有横向滚动', narrow2);
  check(/probe: narrow2 .*cardOver=0/.test(log2), '窄窗里卡片也不越界', line(log2, /probe: narrow2 .*/));
  check(/probe: narrow2 .*chipsOver=0/.test(log2), '窄窗里 chips 也不越界', line(log2, /probe: narrow2 .*/));
  check(/probe: narrow3 longClipped=[1-9]/.test(log2), '窄窗里超长名字还是省略号', line(log2, /probe: narrow3 .*/));
  const align2 = line(log2, /align=(\d+)\/(\d+)/).replace('align=', '').split('/').map(Number);
  check(align2.length === 2 && Math.abs(align2[0] - align2[1]) <= 1, '窄窗里工具栏和列表仍左对齐',
    align2.join('/'));
  const narrow3 = line(log2, /probe: narrow3 .*/);
  const switchN = (narrow3.match(/switch=(\d+) smallSwitch=(\d+)/) || []).slice(1).map(Number);
  check(switchN.length === 2 && switchN[0] >= 40 && switchN[1] >= 40, '窄窗里点击区仍然 ≥ 40', narrow3);
  check(/probe: narrow4 facts=.*位置.* dims=\d+ bareDash=0/.test(log2), '窄窗里 facts 也是 key-value 且没有裸「—」',
    line(log2, /probe: narrow4 .*/));
  check(/probe: ready for the 1080 shot/.test(log2), '驱动跑完（1080）', line(log2, /ready for the 1080 shot/));
  check(shotSize(shots.small) > 20, '截图：1080×680 的设置页', shotSize(shots.small) + ' KB');

  // 跑完 ini 里应该是测试用的那个尺寸（证明窗口真按它开），还原交给收尾
  check(/window_width=1080/.test(read(iniPath)), '窗口尺寸是 ini 里的 window_width（1080）',
    line(read(iniPath), /window_width=.*/));
} catch (error) {
  if (error && error.dryRun) dryNote = error.message;
  else throw error;
} finally {
  await wait(800);
  ini.restore();
  llmShield.restore();
  dbShield.restore();
  lx.restore();
  for (const name of listing(path.join(lxRoot, 'removed'))) {
    if (removedBefore.indexOf(name) >= 0) continue;
    try { fs.rmSync(path.join(lxRoot, 'removed', name), { force: true }); } catch (error) { }
  }
  src.cleanup();   // 若音源脚本是从 lx\ 复制到 out/ 的，删掉那份复制件（卡密不留仓库工作区）
}
if (dryNote) {
  console.log('DRY: driver written to ' + dryNote + ' (program not started)');
  process.exit(0);
}

console.log('\n' + (failures === 0 ? 'ALL PASS' : failures + ' FAILURE(S)')
  + ' (' + (checks - failures) + '/' + checks + ')');
console.log('shots: ' + Object.keys(shots).map((k) => k + '=' + shotSize(shots[k]) + 'KB').join(' '));
process.exit(failures === 0 ? 0 : 1);
