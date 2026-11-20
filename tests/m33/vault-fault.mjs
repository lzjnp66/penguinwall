// M33 · Bug2 验收：密钥库写失败时，迁移绝不删 ini 里那份唯一的明文密钥（已修）。
//
// 缺陷（HANDOFF §4.5 第 9 条）：LlmConfig.MigrateFromIni 不校验 vault 是否写成功就
// _ini.Remove("llm_key")，而 SecretVault.Save 吞掉写失败——磁盘满/文件被占用/权限问题
// 那一刻，程序以为存好了，把 ini 里唯一的明文密钥删掉 → 密钥永久丢失。
// 修法：Save 返回成败（失败照旧记一行「结果+原因」日志，绝不带密钥内容）；Set/Clear
// 失败回滚内存并返回 false；MigrateFromIni 只有确认写成功才删 ini 密钥行，失败则
// ini 原样保留、不建 llm.json（下次启动自动再试）、面板推 migrationError 警告行；
// 面板保存/清除密钥同样把失败当面说清（不再假装「已保存/已清除」）。
//
// 手法（全程沙箱部署 + 一眼假的测试密钥，**绝不碰用户真密钥**）：
//   沙箱在系统临时目录（不能放 E:\workspace 下，Low IL 自检拒跑，H1），从真部署复制
//   程序本体；ini 放假 llm_base/llm_model/llm_key，无 llm.json → 启动即走真迁移路径。
//   故障注入：data\llm-keys.dat 预置为垃圾字节 + 只读属性 → File.Replace 吃
//   UnauthorizedAccess → Save 失败。断言：ini 的 llm_key 行原样仍在（window_* 几何键
//   是程序退出时的正常落盘，与迁移无关，不做整文件比对）、日志有
//   失败原因、llm.json 未建、面板有警告行、无 .tmp/备份残留、假密钥零进日志；
//   连跑两遍结果一致（可重复）。解除只读后正常迁移：ini 密钥被收走、llm.json 落
//   legacy 档案、DPAPI 解出的就是那把假密钥；再启动一遍不重复迁移（幂等）。
//   最后把密钥库设回只读，经面板存新密钥/点清除：两条路都当面报失败、盘上字节不动。
//
// 跑法：node tests/m33/vault-fault.mjs   （约 1.5 分钟；产物在 tests/m33/out/，gitignored）
// 前置：部署就绪（先 build.cmd）；用户自己的 penguin-wall.exe 没在跑（单实例互斥，
//       绝不杀用户进程，核验+重试）；powershell（DPAPI 解沙箱假密钥库用）。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execSync } from 'node:child_process';
import { deploy, iniPath as realIni, llmJsonPath as realJson, llmKeysPath as realKeys, outDir } from '../lib/env.mjs';

const out = outDir(import.meta.url);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (file) => (fs.existsSync(file)
  ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : '(absent)');
const sizeOf = (file) => (fs.existsSync(file) ? fs.statSync(file).size : -1);

let checks = 0;
let failures = 0;
const check = (ok, label, extra) => {
  checks++;
  if (!ok) failures++;
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? '   [' + String(extra).slice(0, 260) + ']' : ''));
};
const line = (text, re) => (text.match(re) || [''])[0];

// ---------------------------------------------------------------- 假 fixture（可入库）
const FAKE_KEY = 'sk-m33-FAKE-legacy-0123456789abcdef';     // 一眼假，与用户真密钥无关
const FAKE_KEY2 = 'sk-m33-FAKE-panel-fedcba9876543210';
const GARBAGE_VAULT = Buffer.from('M33-FAULT-INJECTION-NOT-A-REAL-VAULT!!');
const INI_ORIGINAL = [
  'media_keys=0',
  'llm_base=https://legacy.m33.invalid/v1',
  'llm_model=m33-fake-model',
  'llm_key=' + FAKE_KEY,
  '',
].join('\r\n');

// ---------------------------------------------------------------- 跑前核验：不杀用户进程
function userInstanceRunning() {
  try {
    const text = execSync('tasklist /FI "IMAGENAME eq penguin-wall.exe" /NH', { encoding: 'utf8' });
    return /penguin-wall\.exe/i.test(text);
  } catch (error) { return false; }
}
for (let attempt = 0; userInstanceRunning(); attempt++) {
  if (attempt >= 6) {
    console.error('用户自己的 penguin-wall.exe 正在跑（单实例互斥）：请先托盘退出再跑本验收（绝不杀用户进程）。');
    process.exit(2);
  }
  console.log('scene: 用户实例在跑，等 5 秒重试（不杀进程）...');
  await wait(5000);
}

// ---------------------------------------------------------------- 真部署现场快照（只 stat/哈希）
const realKeysBefore = sizeOf(realKeys);
const realJsonBefore = sha(realJson);
const realIniBefore = sha(realIni);
console.log('scene: 真部署 llm-keys.dat=' + realKeysBefore + ' bytes（只 stat，不读内容）, llm.json sha='
  + realJsonBefore.slice(0, 12) + ', ini sha=' + realIniBefore.slice(0, 12));

// ---------------------------------------------------------------- 沙箱部署
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'penguin-wall-m33-vault-'));
for (const name of ['penguin-wall.exe', 'Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.Wpf.dll', 'WebView2Loader.dll']) {
  fs.copyFileSync(path.join(deploy, name), path.join(sandbox, name));
}
for (const dir of ['runtimes', 'assets', 'ui', 'core', 'wallpapers']) {
  fs.cpSync(path.join(deploy, dir), path.join(sandbox, dir), { recursive: true });
}
const exe = path.join(sandbox, 'penguin-wall.exe');
const iniFile = path.join(sandbox, 'penguin-wall.ini');
const dataDir = path.join(sandbox, 'data');
const jsonFile = path.join(dataDir, 'llm.json');
const vaultFile = path.join(dataDir, 'llm-keys.dat');
fs.mkdirSync(dataDir, { recursive: true });
fs.writeFileSync(iniFile, INI_ORIGINAL, 'utf8');
console.log('scene: 沙箱就绪 ' + sandbox + '（ini 带假 llm_key，无 llm.json → 启动走真迁移）');

function injectFault() {
  if (fs.existsSync(vaultFile)) fs.chmodSync(vaultFile, 0o666);   // 上一轮留下的只读先解除再重写
  fs.writeFileSync(vaultFile, GARBAGE_VAULT);
  fs.chmodSync(vaultFile, 0o444);    // Windows：去掉写位 = 只读属性 → File.Replace 吃 UnauthorizedAccess
}
function clearFault() {
  if (fs.existsSync(vaultFile)) { fs.chmodSync(vaultFile, 0o666); fs.rmSync(vaultFile, { force: true }); }
}

// ---------------------------------------------------------------- 面板驱动（独立 IIFE，H18）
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
  function noteText() { var el = q('.llm-note'); return el ? el.textContent : ''; }
  function warns() {
    return Array.prototype.map.call(document.querySelectorAll('.warn-line'), function (el) { return el.textContent; }).join(' | ');
  }
  function placeholder(field) { var el = q('[data-llm="' + field + '"]'); return el ? (el.getAttribute('placeholder') || '') : ''; }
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
function writeDriver(name, steps) {
  const file = path.join(out, name);
  fs.writeFileSync(file, DRIVER_HEAD + steps.join('\n') + '\n})();\n', 'utf8');
  return file;
}
async function run(tag, driveFile, seconds) {
  const logFile = path.join(out, tag + '.log');
  fs.rmSync(logFile, { force: true });
  const child = spawn(exe, ['--no-tray', '--no-dialog', '--log', logFile,
    '--eval-file', driveFile, '--seconds', String(seconds)], { stdio: 'ignore' });
  await new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    child.on('exit', finish);
    setTimeout(finish, (seconds + 30) * 1000);
  });
  await wait(1500);
  return fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
}
const lookDriver = writeDriver('drive-look.js', [
  'steps.push(function () { post("nav " + openSettings()); });',
  'steps.push(function () { setTimeout(function () {',
  '  post("warns=" + warns());',
  '  post("keyph=" + placeholder("key"));',
  '}, 1200); });',
]);
const baksIn = () => fs.readdirSync(dataDir).filter((n) => /^penguin-wall\.ini\.bak-/.test(n));

// ---------------------------------------------------------------- 1) 故障注入：写失败 × 2 遍
console.log('\n---- 1) 故障注入：vault 只读 → 迁移必须保住 ini 密钥（连跑两遍） ----');
for (const tag of ['fault1', 'fault2']) {
  injectFault();
  const log = await run(tag, lookDriver, 12);
  // 判据是「密钥行原样仍在」：程序退出时照常把 window_* 几何键写进 ini（与迁移无关），
  // 所以不做整文件逐字节比对，逐行核对 llm_* 三行。
  const iniText = fs.readFileSync(iniFile, 'utf8');
  check(new RegExp('^llm_key=' + FAKE_KEY + '$', 'm').test(iniText)
    && /^llm_base=https:\/\/legacy\.m33\.invalid\/v1$/m.test(iniText)
    && /^llm_model=m33-fake-model$/m.test(iniText),
    tag + ': ini llm_key line STILL THERE verbatim (the bug deleted it); base/model untouched',
    /^llm_key=/m.test(iniText) ? 'llm_key present' : 'llm_key GONE');
  check(!fs.existsSync(jsonFile),
    tag + ': no llm.json written - migration aborted, next start will retry');
  check(fs.existsSync(vaultFile) && fs.readFileSync(vaultFile).equals(GARBAGE_VAULT),
    tag + ': vault file unchanged (still the injected garbage, nothing half-written)');
  check(!fs.existsSync(vaultFile + '.tmp'),
    tag + ': no leftover llm-keys.dat.tmp');
  check(baksIn().length === 0,
    tag + ': redundant ini backup (plain key copy) removed, ini itself is the rollback', baksIn().join(','));
  check(/llm: cannot write .*llm-keys\.dat/.test(log) && /denied|UnauthorizedAccess|拒绝/i.test(log),
    tag + ': log says the vault write failed WITH the reason', line(log, /llm: cannot write.*/));
  check(/llm: migration paused - the key vault could not be written/.test(log),
    tag + ': log says migration paused and ini keeps llm_key', line(log, /llm: migration paused.*/));
  check(/probe: warns=.*没迁移成.*llm_key 已原样保留/.test(log),
    tag + ': PANEL shows the migration warning (not silent)', line(log, /probe: warns=.*/));
  check(!log.includes(FAKE_KEY),
    tag + ': the fake key never reached the log');
}

// ---------------------------------------------------------------- 2) 解除故障：正常迁移仍然成功
console.log('\n---- 2) 解除只读 → 正常迁移成功，ini 密钥被收走 ----');
clearFault();
const okLog = await run('migrate-ok', lookDriver, 12);
const iniNow = fs.readFileSync(iniFile, 'utf8');
check(!/^llm_key=/m.test(iniNow), 'ok: llm_key gone from ini (collected into the vault)');
check(/^llm_base=https:\/\/legacy\.m33\.invalid\/v1$/m.test(iniNow) && /^llm_model=m33-fake-model$/m.test(iniNow),
  'ok: llm_base/llm_model stay in ini (migration only takes the key)');
const saved = fs.existsSync(jsonFile) ? JSON.parse(fs.readFileSync(jsonFile, 'utf8')) : null;
check(!!saved && saved.active === 'legacy' && saved.profiles && saved.profiles.legacy
  && saved.profiles.legacy.base === 'https://legacy.m33.invalid/v1'
  && saved.profiles.legacy.model === 'm33-fake-model',
  'ok: llm.json holds the legacy profile, active=legacy', saved && JSON.stringify(saved.profiles));
check(fs.existsSync(vaultFile) && fs.readFileSync(vaultFile).subarray(0, 6).toString('ascii') === 'PWKEY1',
  'ok: vault rebuilt in PWKEY1 format', sizeOf(vaultFile) + ' bytes');
check(/llm: moved the key from penguin-wall\.ini into data\\llm-keys\.dat/.test(okLog)
  && /llm: migrated the old AI settings into /.test(okLog),
  'ok: log says the key moved and the migration finished', line(okLog, /llm: migrated.*/));
const okBaks = baksIn();
check(okBaks.length === 1 && fs.readFileSync(path.join(dataDir, okBaks[0]), 'utf8').includes('llm_key=' + FAKE_KEY),
  'ok: exactly one ini rollback backup, holding the original key line', okBaks.join(','));
check(!/probe: warns=.*没迁移成/.test(okLog),
  'ok: no migration warning on the panel anymore', line(okLog, /probe: warns=.*/));
check(/probe: keyph=已保存/.test(okLog),
  'ok: panel key placeholder says 已保存 (mask only)', line(okLog, /probe: keyph=.*/));
check(!okLog.includes(FAKE_KEY), 'ok: the fake key never reached the log');

// DPAPI 解沙箱假密钥库：证明密钥真的写进去了（只解自造假密钥，不碰用户那份）。
const ps1 = path.join(out, 'unlock-fake-vault.ps1');
fs.writeFileSync(ps1, [
  'param([string]$Vault)',
  'Add-Type -AssemblyName System.Security',
  '$raw = [System.IO.File]::ReadAllBytes($Vault)',
  'if ($raw.Length -lt 14) { Write-Output "TOO-SHORT"; exit 1 }',
  '$magic = [System.Text.Encoding]::ASCII.GetString($raw, 0, 6)',
  'if ($magic -ne "PWKEY1") { Write-Output "NOT-A-VAULT"; exit 1 }',
  '$cipher = New-Object byte[] ($raw.Length - 6)',
  '[Array]::Copy($raw, 6, $cipher, 0, $cipher.Length)',
  '$entropy = [System.Text.Encoding]::UTF8.GetBytes("penguin-wall/llm-keys/v1")',
  '$plain = [System.Security.Cryptography.ProtectedData]::Unprotect($cipher, $entropy, [System.Security.Cryptography.DataProtectionScope]::CurrentUser)',
  '[System.Text.Encoding]::UTF8.GetString($plain)',
].join('\r\n') + '\r\n', 'utf8');
let vaultHoldsFakeKey = false;
try {
  const text = execSync('powershell -NoProfile -ExecutionPolicy Bypass -File "' + ps1 + '" -Vault "' + vaultFile + '"',
    { encoding: 'utf8' }).trim();
  const map = JSON.parse(text);
  vaultHoldsFakeKey = map.legacy === FAKE_KEY && Object.keys(map).length === 1;
} catch (error) {
  console.log('  unlock error: ' + String(error.message).split('\n')[0]);
}
check(vaultHoldsFakeKey, 'ok: DPAPI unlocks exactly the fake legacy key (vault content proven, never printed)');

// ---------------------------------------------------------------- 3) 再启动一遍：不重复迁移（幂等）
console.log('\n---- 3) 再启动一遍：迁移幂等 ----');
const vaultBytes = fs.readFileSync(vaultFile);
const iniBytesOk = fs.readFileSync(iniFile);
const againLog = await run('migrate-again', lookDriver, 10);
check(fs.readFileSync(vaultFile).equals(vaultBytes) && fs.readFileSync(iniFile).equals(iniBytesOk),
  'again: vault and ini byte-for-byte unchanged');
check(baksIn().length === 1 && !/llm: migrated the old AI settings/.test(againLog),
  'again: no second migration, no second backup', baksIn().join(','));
check(!againLog.includes(FAKE_KEY), 'again: the fake key never reached the log');

// ---------------------------------------------------------------- 4) 面板保存/清除密钥：写失败也要当面说清
console.log('\n---- 4) 面板存密钥/清除：vault 只读 → 两条路都报失败、盘上不动 ----');
fs.chmodSync(vaultFile, 0o444);
const panelDriver = writeDriver('drive-panel-fault.js', [
  'steps.push(function () { post("nav " + openSettings()); });',
  'steps.push(function () { post("givekey " + setInput("key", ' + JSON.stringify(FAKE_KEY2) + ')); });',
  'steps.push(function waitSave(attempt) {',
  '  attempt = attempt || 0;',
  '  var n = noteText();',
  '  if (n.indexOf("密钥没保存上") >= 0) { post("savenote=" + n); setTimeout(doClear, 900); return; }',
  '  if (attempt >= 20) { post("save note never came: " + n); return; }',
  '  setTimeout(function () { waitSave(attempt + 1); }, 700);',
  '});',
  'function doClear() {',
  '  post("clearclick " + click(\'[data-cmd="llmKeyClear"]\'));',
  '  waitClear(0);',
  '}',
  'function waitClear(attempt) {',
  '  var n = noteText();',
  '  if (n.indexOf("密钥没删掉") >= 0) { post("clearnote=" + n); post("keyph2=" + placeholder("key")); return; }',
  '  if (attempt >= 20) { post("clear note never came: " + n); return; }',
  '  setTimeout(function () { waitClear(attempt + 1); }, 700);',
  '}',
]);
const panelLog = await run('panel-fault', panelDriver, 20);
check(/probe: savenote=密钥没保存上：.*llm-keys\.dat 写不进去/.test(panelLog),
  'panel: saving a key with a read-only vault says 密钥没保存上 (was a silent 已保存)',
  line(panelLog, /probe: savenote=.*/));
check(/probe: clearnote=密钥没删掉：密钥库写不进去/.test(panelLog),
  'panel: clearing with a read-only vault says 密钥没删掉 (was a silent 已清除)',
  line(panelLog, /probe: clearnote=.*/));
check(/probe: keyph2=已保存/.test(panelLog),
  'panel: placeholder still 已保存 - the old key is honestly still there', line(panelLog, /probe: keyph2=.*/));
check(fs.readFileSync(vaultFile).equals(vaultBytes),
  'panel: vault bytes untouched by both failed operations');
check(!panelLog.includes(FAKE_KEY2) && !panelLog.includes(FAKE_KEY),
  'panel: neither fake key reached the log');
fs.chmodSync(vaultFile, 0o666);

// ---------------------------------------------------------------- 5) 用户真部署未被碰过
console.log('\n---- 5) 用户真部署未被碰过 ----');
check(sizeOf(realKeys) === realKeysBefore && realKeysBefore === 284,
  'real deploy llm-keys.dat untouched: 284 -> 284 bytes (stat only)', realKeysBefore + ' -> ' + sizeOf(realKeys));
check(sha(realJson) === realJsonBefore, 'real deploy llm.json sha256 unchanged',
  realJsonBefore.slice(0, 12) + ' -> ' + sha(realJson).slice(0, 12));
check(sha(realIni) === realIniBefore, 'real deploy ini sha256 unchanged',
  realIniBefore.slice(0, 12) + ' -> ' + sha(realIni).slice(0, 12));
if (userInstanceRunning()) {
  console.log('WARN: 收尾检测到 penguin-wall.exe 在跑——若是用户自开则正常，否则检查自起进程。');
} else {
  console.log('scene: no penguin-wall.exe left running.');
}

// 自造沙箱自己清：全绿才清，失败保留供检查（路径打出来）。
if (failures === 0) {
  try {
    fs.rmSync(sandbox, { recursive: true, force: true });
    console.log('scene: 沙箱已清走 ' + sandbox);
  } catch (error) {
    console.log('WARN: 沙箱清理失败（请人工删）: ' + sandbox + ' ' + error.code);
  }
} else {
  console.log('scene: 有 FAIL，沙箱保留供检查: ' + sandbox);
}
console.log('\n' + (failures === 0 ? 'ALL PASS' : failures + ' FAILURE(S)')
  + '  (' + (checks - failures) + '/' + checks + ' assertions)');
console.log('logs: ' + path.join(out, 'fault1.log') + ' / fault2.log / migrate-ok.log / panel-fault.log');
process.exit(failures === 0 ? 0 : 1);