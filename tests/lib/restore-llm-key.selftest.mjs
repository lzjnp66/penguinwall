// H22 回归自测：restore-llm-key.mjs 还原密钥时必须保全 llm.json 的档案与 active。
//
// 事故背景：M30 验收时 shieldLlm 收尾吃 EPERM 覆盖了用户密钥库，我们用 restore-llm-key.mjs
// 还原——它走程序自己的 M16 ini→vault 迁移路径，会**重建整个 llm.json**，把用户原有的
// 非 legacy 档案（Magpie custom）一并抹掉。密钥回来了，配置没了。
//
// 本自测在**沙箱部署**里复现整条还原流程（真 exe + 真迁移路径 + 假数据/假密钥）：
//   造 legacy + magpie 两个档案、active=magpie 的 llm.json，外加一份「被测试覆盖」的
//   假密钥库与带假 llm_key 的 ini 备份 → 跑 restore-llm-key.mjs → 断言：
//     ① 两个档案都还在且逐字段不变、active 仍是 magpie；
//     ② ini 的 llm_key 被程序收走、密钥库被正确还原（DPAPI 解出来就是那把假密钥）；
//     ③ 连跑两遍结果一致（可重复跑）；
//     ④ shieldLlm() 挪走/放回逐字节一致（H22 加固后的常规路径）。
//     ⑤ 模拟进程被杀（2026-11-22 事故回归）：子进程建盾（ini/llm/db 挪盘）后 SIGKILL 自己，
//        不走任何收尾——断言原件字节仍在盘上（shield-parked/），重启套件时孤儿自动归位、
//        逐字节一致，归位幂等，随后建盾/收尾整圈照常。
// 用户真部署只 stat/哈希核对「未被碰过」，不读密钥库内容。全程假密钥，可入库。
//
// 跑法：node tests/lib/restore-llm-key.selftest.mjs
// 前置：部署就绪（沙箱 exe 从 PENGUIN_DEPLOY 复制，默认 E:/penguin-wall2）；
//       用户自己的 penguin-wall.exe 没在跑（单实例互斥，绝不杀用户进程，等不到就退出）。
// 产物：日志在 tests/out/restore-selftest/（gitignored）；沙箱部署在系统临时目录
//       （**不能放 E:\workspace 下**——源码目录带 Low IL 标签，程序自检拒绝运行，H1），
//       全绿后自动清走，失败时保留供检查。约 1 分钟。
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const testsRoot = path.resolve(here, '..');
const norm = (v) => String(v).replace(/\\/g, '/');
const sourceDeploy = norm(process.env.PENGUIN_DEPLOY || 'E:/penguin-wall2');
const out = path.join(testsRoot, 'out', 'restore-selftest');
fs.mkdirSync(out, { recursive: true });
const sandbox = fs.mkdtempSync(path.join(os.tmpdir(), 'penguin-wall-restore-selftest-'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const sha = (file) => (fs.existsSync(file)
  ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : '(absent)');
const sizeOf = (file) => (fs.existsSync(file) ? fs.statSync(file).size : -1);

let checks = 0;
let failures = 0;
const check = (ok, label, extra) => {
  checks++;
  if (!ok) failures++;
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? '   [' + String(extra).slice(0, 220) + ']' : ''));
};

// ---------------------------------------------------------------- 假 fixture（可入库）
const FAKE_KEY = 'sk-SELFTEST-FAKE-000000000000';   // 一眼假的测试密钥，与用户真密钥无关
const FAKE_BAK_NAME = 'penguin-wall.ini.bak-20260101-000000';
const FIXTURE_JSON = {
  version: 1,
  active: 'magpie',
  profiles: {
    legacy: { base: 'https://legacy.selftest.invalid/v1', model: 'selftest-fake-model', label: '原来的接口', models: [] },
    magpie: { base: 'http://127.0.0.1:3425/v1', model: 'selftest-magpie-model', label: 'Magpie 本地网关', models: ['selftest-magpie-model'] },
  },
  savedAt: '2026-01-01 00:00:00',
};
const LEFTOVER_VAULT = Buffer.from('TEST-LEFTOVER-VAULT-NOT-REAL!!');   // 模拟「被测试覆盖」的密钥库

// ---------------------------------------------------------------- 跑前核验：不杀用户进程
function userInstanceRunning() {
  try {
    const text = execSync('tasklist /FI "IMAGENAME eq penguin-wall.exe" /NH', { encoding: 'utf8' });
    return /penguin-wall\.exe/i.test(text);
  } catch (error) { return false; }
}
for (let attempt = 0; userInstanceRunning(); attempt++) {
  if (attempt >= 6) {
    console.error('用户自己的 penguin-wall.exe 正在跑（单实例互斥）：请先托盘退出再跑本自测（绝不杀用户进程）。');
    process.exit(2);
  }
  console.log('scene: 用户实例在跑，等 5 秒重试（不杀进程）...');
  await wait(5000);
}

// ---------------------------------------------------------------- 真部署现场快照（只 stat/哈希）
const realKeys = path.join(sourceDeploy, 'data', 'llm-keys.dat');
const realJson = path.join(sourceDeploy, 'data', 'llm.json');
const realKeysBefore = sizeOf(realKeys);
const realJsonBefore = sha(realJson);
console.log('scene: 真部署 llm-keys.dat=' + realKeysBefore + ' bytes（只 stat，不读内容）, llm.json sha=' + realJsonBefore.slice(0, 12));

// ---------------------------------------------------------------- 沙箱部署：从真部署复制程序本体
for (const name of ['penguin-wall.exe', 'Microsoft.Web.WebView2.Core.dll', 'Microsoft.Web.WebView2.Wpf.dll', 'WebView2Loader.dll']) {
  fs.copyFileSync(path.join(sourceDeploy, name), path.join(sandbox, name));
}
for (const dir of ['runtimes', 'assets', 'ui', 'core', 'wallpapers']) {
  fs.cpSync(path.join(sourceDeploy, dir), path.join(sandbox, dir), { recursive: true });
}
const sandboxData = path.join(sandbox, 'data');
fs.mkdirSync(sandboxData, { recursive: true });
fs.writeFileSync(path.join(sandbox, 'penguin-wall.ini'), 'media_keys=0\r\n', 'utf8');
const fakeBak = path.join(sandboxData, FAKE_BAK_NAME);
fs.writeFileSync(fakeBak, [
  'media_keys=0',
  'llm_base=https://legacy.selftest.invalid/v1',
  'llm_model=selftest-fake-model',
  'llm_key=' + FAKE_KEY,
  '',
].join('\r\n'), 'utf8');
const sandboxJson = path.join(sandboxData, 'llm.json');
const sandboxVault = path.join(sandboxData, 'llm-keys.dat');
fs.writeFileSync(sandboxJson, JSON.stringify(FIXTURE_JSON), 'utf8');
fs.writeFileSync(sandboxVault, LEFTOVER_VAULT);
console.log('scene: 沙箱就绪 ' + sandbox + '（legacy+magpie 双档案 active=magpie，假密钥库 ' + LEFTOVER_VAULT.length + ' bytes）');

// ---------------------------------------------------------------- DPAPI 解假密钥库（只解沙箱那份）
// 格式见 src/SecretVault.cs：[6 bytes "PWKEY1"][ProtectedData(UTF-8 JSON {profileId: key})]，
// CurrentUser _scope + 固定 entropy。这里解的是**自造假密钥**，用来证明「密钥库被正确还原」。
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
function fakeVaultHoldsKey() {
  try {
    const text = execSync('powershell -NoProfile -ExecutionPolicy Bypass -File "' + ps1 + '" -Vault "' + sandboxVault + '"',
      { encoding: 'utf8' }).trim();
    const map = JSON.parse(text);
    return map.legacy === FAKE_KEY && Object.keys(map).length === 1;
  } catch (error) {
    console.log('  unlock error: ' + String(error.message).split('\n')[0]);
    return false;
  }
}

// ---------------------------------------------------------------- 跑还原流程（子进程，env 指向沙箱）
const restoreScript = path.join(here, 'restore-llm-key.mjs');
async function runRestore(tag) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const child = spawn(process.execPath, [restoreScript], {
      env: Object.assign({}, process.env, { PENGUIN_DEPLOY: sandbox, PENGUIN_LLM_BAK: fakeBak }),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let text = '';
    child.stdout.on('data', (chunk) => { text += chunk; });
    child.stderr.on('data', (chunk) => { text += chunk; });
    const code = await new Promise((resolve) => {
      let done = false;
      const finish = (v) => { if (!done) { done = true; resolve(v); } };
      child.on('exit', finish);
      setTimeout(() => { try { child.kill(); } catch (error) { } finish(-1); }, 90000);
    });
    fs.writeFileSync(path.join(out, tag + '.log'), text, 'utf8');
    if (code === 0 && /RESTORED/.test(text)) return { code, text };
    if (/another instance is already running/.test(text) && attempt < 2) {
      console.log('  ' + tag + ': 撞上单实例互斥，等 5 秒重试...');
      await wait(5000);
      continue;
    }
    return { code, text };
  }
}

function assertProfiles(tag) {
  const saved = (() => { try { return JSON.parse(fs.readFileSync(sandboxJson, 'utf8')); } catch (error) { return null; } })();
  check(!!saved && !!saved.profiles && !!saved.profiles.legacy && !!saved.profiles.magpie,
    tag + ': llm.json 两个档案都还在（legacy + magpie）',
    saved && saved.profiles ? Object.keys(saved.profiles).join(',') : '(missing)');
  check(!!saved && saved.active === 'magpie', tag + ': active 仍是 magpie（不被迁移改回 legacy）',
    saved && saved.active);
  check(!!saved && saved.profiles
    && JSON.stringify(saved.profiles.legacy) === JSON.stringify(FIXTURE_JSON.profiles.legacy)
    && JSON.stringify(saved.profiles.magpie) === JSON.stringify(FIXTURE_JSON.profiles.magpie),
    tag + ': 两个档案逐字段不变（base/model/label/models）');
  const iniNow = fs.readFileSync(path.join(sandbox, 'penguin-wall.ini'), 'utf8');
  check(!/^llm_key=/m.test(iniNow), tag + ': ini 的 llm_key 已被程序收走');
  check(/^llm_base=/m.test(iniNow) && /^llm_model=/m.test(iniNow), tag + ': ini 的 llm_base/llm_model 还在（迁移只收密钥）');
  check(fs.existsSync(sandboxVault) && fs.readFileSync(sandboxVault).subarray(0, 6).toString('ascii') === 'PWKEY1',
    tag + ': 密钥库已重建为 PWKEY1 格式', sizeOf(sandboxVault) + ' bytes');
  check(fakeVaultHoldsKey(), tag + ': DPAPI 解出的就是那把假 legacy 密钥（密钥库被正确还原，不打印内容）');
  const baksLeft = fs.readdirSync(sandboxData).filter((n) => /^penguin-wall\.ini\.bak-/.test(n));
  check(baksLeft.length === 1 && baksLeft[0] === FAKE_BAK_NAME,
    tag + ': 迁移产生的 ini 备份已收走，只留假原件', baksLeft.join(','));
}

console.log('\n---- 1) 第一遍还原 ----');
const pass1 = await runRestore('pass1');
check(pass1.code === 0 && /RESTORED/.test(pass1.text), 'restore-llm-key.mjs 第一遍 exit 0 + RESTORED',
  'exit=' + pass1.code);
check(/profiles preserved from the pre-restore snapshot: legacy,magpie \(active=magpie\)/.test(pass1.text),
  '第一遍日志明说档案从快照保全', (pass1.text.match(/profiles preserved.*/) || [''])[0]);
assertProfiles('第一遍');

console.log('\n---- 2) 第二遍还原（可重复跑） ----');
const pass2 = await runRestore('pass2');
check(pass2.code === 0 && /RESTORED/.test(pass2.text), 'restore-llm-key.mjs 第二遍 exit 0 + RESTORED',
  'exit=' + pass2.code);
assertProfiles('第二遍');

console.log('\n---- 3) shieldLlm() 挪走/放回（H22 加固后的常规路径） ----');
// env.mjs 在 import 时读 PENGUIN_DEPLOY：先指到沙箱再动态 import，绝不碰真部署。
process.env.PENGUIN_DEPLOY = sandbox;
const { shieldLlm, shieldIni, shieldDb, restoreShieldOrphans } = await import('./ini.mjs');
// 前面哪遍失败留了残缺现场也不让本段崩：缺什么补什么（都是假数据）。
if (!fs.existsSync(sandboxJson)) fs.writeFileSync(sandboxJson, JSON.stringify(FIXTURE_JSON), 'utf8');
if (!fs.existsSync(sandboxVault)) fs.writeFileSync(sandboxVault, LEFTOVER_VAULT);
const jsonBytes = fs.readFileSync(sandboxJson);
const vaultBytes = fs.readFileSync(sandboxVault);
const shield = shieldLlm();
check(!fs.existsSync(sandboxJson) && !fs.existsSync(sandboxVault), 'shieldLlm: 两份都挪走了');
fs.writeFileSync(sandboxJson, '{"profiles":{"test-only":{}}}', 'utf8');
fs.writeFileSync(sandboxVault, Buffer.from('ANOTHER-TEST-LEFTOVER'));
const restored = shield.restore();
check(restored === true, 'shieldLlm.restore() 返回 true（两份都逐字节核过）');
check(fs.readFileSync(sandboxJson).equals(jsonBytes), 'shieldLlm: llm.json 逐字节放回');
check(fs.readFileSync(sandboxVault).equals(vaultBytes), 'shieldLlm: llm-keys.dat（假）逐字节放回');
check(!fs.existsSync(sandboxJson + '.rescue') && !fs.existsSync(sandboxVault + '.rescue'),
  'shieldLlm: 无救援副本残留');
// 「本来就没有」的分支：saved=null 时收尾应删掉测试残留而不是留垃圾。
fs.rmSync(sandboxJson, { force: true });
fs.rmSync(sandboxVault, { force: true });
const shield2 = shieldLlm();
fs.writeFileSync(sandboxJson, '{}', 'utf8');
fs.writeFileSync(sandboxVault, Buffer.from('X'));
const restored2 = shield2.restore();
check(restored2 === true && !fs.existsSync(sandboxJson) && !fs.existsSync(sandboxVault),
  'shieldLlm: 原件不存在时收尾删净测试残留');
// 放回第二遍还原后的现场，供人工检查沙箱。
fs.writeFileSync(sandboxJson, jsonBytes);
fs.writeFileSync(sandboxVault, vaultBytes);

console.log('\n---- 3.5) 模拟进程被杀：原件必须还在盘上，重启套件自动归位（11-22 事故回归） ----');
// 假用户库三件套（沙箱假数据，可入库）。
const sandboxIni = path.join(sandbox, 'penguin-wall.ini');
const dbNames = ['core.db', 'core.db-shm', 'core.db-wal'];
const dbBytes = {};
for (const n of dbNames) {
  dbBytes[n] = Buffer.from('FAKE-USER-' + n.toUpperCase() + '-BYTES-0123456789');
  fs.writeFileSync(path.join(sandboxData, n), dbBytes[n]);
}
const iniBytes = fs.readFileSync(sandboxIni);
const originals = Object.assign({
  'penguin-wall.ini': iniBytes, 'llm.json': jsonBytes, 'llm-keys.dat': vaultBytes,
}, dbBytes);
const liveOf = (n) => (n === 'penguin-wall.ini' ? sandboxIni : path.join(sandboxData, n));
const parkDir = path.join(testsRoot, 'out', 'shield-parked');
const manifestFile = path.join(parkDir, 'manifest.json');
const entriesNow = () => { try { return JSON.parse(fs.readFileSync(manifestFile, 'utf8')).entries; } catch (e) { return []; } };

// 子进程：建盾（ini/llm/db 全挪盘）后直接 SIGKILL 自己——finally/restore 一律没机会跑。
const killerScript = path.join(out, 'kill-shield-child.mjs');
const marker = path.join(out, 'kill-shield-marker.txt');
fs.rmSync(marker, { force: true });
fs.writeFileSync(killerScript, [
  "import fs from 'node:fs';",
  "import { pathToFileURL } from 'node:url';",
  "const { shieldIni, shieldLlm, shieldDb } = await import(pathToFileURL(process.argv[2]).href);",
  'shieldIni(); shieldLlm(); shieldDb();',
  "fs.writeFileSync(process.argv[3], 'shields-built-then-killed');",
  "process.kill(process.pid, 'SIGKILL');",
].join('\n') + '\n', 'utf8');
const killer = spawn(process.execPath, [killerScript, path.join(here, 'ini.mjs'), marker], {
  env: Object.assign({}, process.env, { PENGUIN_DEPLOY: sandbox }),
  stdio: ['ignore', 'pipe', 'pipe'],
});
let killerLog = '';
killer.stdout.on('data', (c) => { killerLog += c; });
killer.stderr.on('data', (c) => { killerLog += c; });
const killerExit = await new Promise((resolve) => {
  let done = false;
  const finish = (v) => { if (!done) { done = true; resolve(v); } };
  killer.on('exit', (code, signal) => finish({ code, signal }));
  setTimeout(() => { try { killer.kill(); } catch (e) { } finish({ code: -1, signal: 'timeout' }); }, 20000);
});
fs.writeFileSync(path.join(out, 'kill-shield-child.log'), killerLog, 'utf8');
check(fs.existsSync(marker), '被杀子进程：盾已建好（marker 在）', JSON.stringify(killerExit));
check(killerExit.signal === 'SIGKILL' || killerExit.code !== 0, '被杀子进程：确实死于非命（没走收尾）');
// 核心回归：进程死了，原件字节必须还在盘上（旧内存版这里就没了）。
let parkedAll = true;
for (const n of Object.keys(originals)) {
  const parked = path.join(parkDir, (n === 'penguin-wall.ini' ? 'ini' : n.startsWith('core.db') ? 'db' : 'llm') + '__' + n);
  if (!fs.existsSync(parked) || !fs.readFileSync(parked).equals(originals[n])) parkedAll = false;
}
check(parkedAll, '被杀后：6 份原件字节都还在 shield-parked/（逐字节等于原件）');
check(Object.keys(originals).every((n) => !fs.existsSync(liveOf(n))), '被杀后：原位已被挪空（测试现场）');
check(entriesNow().length === 6, '被杀后：manifest 记着 6 笔账', entriesNow().length);

// 「重启套件」：建盾前孤儿自动归位（这里直接调归位入口，等价于下一轮套件启动的第一步）。
const restoredCount = restoreShieldOrphans();
check(restoredCount === 6, '重启归位：6 份原件全部自动归位', restoredCount);
let backAll = true;
for (const n of Object.keys(originals))
  if (!fs.existsSync(liveOf(n)) || !fs.readFileSync(liveOf(n)).equals(originals[n])) backAll = false;
check(backAll, '重启归位：原位逐字节等于原件（ini/llm.json/假密钥库/db 三件套）');
check(entriesNow().length === 0, '重启归位：账已销清');
check(restoreShieldOrphans() === 0, '重启归位：幂等（再跑一遍无事发生）');
// 归位后套件照常开跑：建盾 → 收尾整圈。
const sIni = shieldIni(); const sLlm = shieldLlm(); const sDb = shieldDb();
check(!fs.existsSync(sandboxIni) && !fs.existsSync(sandboxJson) && !fs.existsSync(path.join(sandboxData, 'core.db')),
  '归位后再建盾：照常挪空');
const okIni = sIni.restore(); const okLlm = sLlm.restore(); const okDb = sDb.restore();
check(okIni === true && okLlm === true && okDb === true, '归位后收尾：三盾 restore() 全 true');
let cycleAll = true;
for (const n of Object.keys(originals))
  if (!fs.existsSync(liveOf(n)) || !fs.readFileSync(liveOf(n)).equals(originals[n])) cycleAll = false;
check(cycleAll, '归位后整圈：原件逐字节无损');
check(entriesNow().length === 0, '整圈后：账销清，无残留条目');

console.log('\n---- 4) 用户真部署未被碰过 ----');
check(sizeOf(realKeys) === realKeysBefore, '真部署 llm-keys.dat 字节数不变（只 stat）',
  realKeysBefore + ' -> ' + sizeOf(realKeys));
check(sha(realJson) === realJsonBefore, '真部署 llm.json sha256 不变',
  realJsonBefore.slice(0, 12) + ' -> ' + sha(realJson).slice(0, 12));
if (userInstanceRunning()) {
  console.log('WARN: 收尾检测到 penguin-wall.exe 在跑——若是用户自开则正常，否则检查自起进程。');
} else {
  console.log('scene: no penguin-wall.exe left running.');
}

// 自起进程自己关、自造沙箱自己清：全绿才清，失败保留供检查（路径打出来）。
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
console.log('logs: ' + path.join(out, 'pass1.log') + ' / pass2.log');
process.exit(failures === 0 ? 0 : 1);