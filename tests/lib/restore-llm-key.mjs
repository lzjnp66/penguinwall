// 把用户原来的 AI 密钥从 data\penguin-wall.ini.bak-<time> 迁回 DPAPI 库。
//
// 回归测试（m19 / m14 / m16.5）的 shieldLlm 在恢复 llm-keys.dat 时吃到 EPERM，
// 用户原始密钥库被测试密钥覆盖了。这里走程序自己的 M16 迁移路径把它还原：
//   ini 里放回 bak 那份的 llm_base / llm_model / llm_key → 启动一次 → 程序把 key 加密进
//   data\llm-keys.dat、删掉 ini 里的 llm_key、写下 legacy 档案。
// 全程不打印任何密钥（只打印键名与字节数）。
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { exe, iniPath, dataDir, llmJsonPath as llmJson, llmKeysPath as vault, testsRoot } from './env.mjs';

// 用户原始密钥备份：优先 PENGUIN_LLM_BAK 显式指定；否则取 data\penguin-wall.ini.bak-* 里
// 带 llm_key 行的最旧一份（文件名带时间戳，字典序即时间序；最旧的是用户原件，测试迁移产生的更新）。
function pickBak() {
  if (process.env.PENGUIN_LLM_BAK) return process.env.PENGUIN_LLM_BAK.replace(/\\/g, '/');
  const baks = fs.existsSync(dataDir)
    ? fs.readdirSync(dataDir).filter((n) => /^penguin-wall\.ini\.bak-/.test(n)).sort() : [];
  for (const name of baks) {
    const full = path.join(dataDir, name);
    try { if (/^llm_key=/m.test(fs.readFileSync(full, 'utf8'))) return full; } catch (e) { /* 读不了就跳过 */ }
  }
  return null;
}
const bakPath = pickBak();
const root = path.join(testsRoot, 'out', 'restore-llm-key');
fs.mkdirSync(root, { recursive: true });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

const keysOf = (text) => text.split(/\r?\n/).map((l) => l.split('=')[0]).filter(Boolean);
if (!bakPath) {
  console.log('FAIL no penguin-wall.ini.bak-* with an llm_key line found in ' + dataDir
    + ' — set PENGUIN_LLM_BAK=<那份备份的路径>');
  process.exit(1);
}
const bak = fs.readFileSync(bakPath, 'utf8');
if (!/^llm_key=/m.test(bak)) {
  console.log('FAIL the backup carries no llm_key line');
  process.exit(1);
}

// 1) 现在的（测试写出来的）llm.json / llm-keys.dat 留个副本，再从 ini 里删掉它们
const keep = path.join(root, 'llm-testleftover');
fs.mkdirSync(keep, { recursive: true });
for (const file of [llmJson, vault]) {
  if (fs.existsSync(file)) fs.copyFileSync(file, path.join(keep, path.basename(file)));
}

// 2) 把 bak 里的三行原样写回 ini（值一个字都不落到 stdout）
const wanted = ['llm_base', 'llm_model', 'llm_key'];
const fromBak = {};
for (const line of bak.split(/\r?\n/)) {
  const key = line.split('=')[0];
  if (wanted.indexOf(key) >= 0 && line.indexOf('=') > 0) fromBak[key] = line;
}
const lines = fs.readFileSync(iniPath, 'utf8').split(/\r?\n/).filter((l) => l.length > 0)
  .filter((l) => wanted.indexOf(l.split('=')[0]) < 0);
for (const key of wanted) if (fromBak[key]) lines.push(fromBak[key]);
fs.writeFileSync(iniPath, lines.join('\r\n') + '\r\n', 'utf8');
console.log('ini now has: ' + keysOf(fs.readFileSync(iniPath, 'utf8')).join(',')
  + ' (llm_key bytes=' + (fromBak.llm_key || '').length + ')');

// 3) 没有 llm.json 时程序才会走「从 ini 迁移」那条路
for (const file of [llmJson, vault]) fs.rmSync(file, { force: true });

// 4) 启动一次，让程序自己迁移
const logFile = path.join(root, 'migrate.log');
fs.rmSync(logFile, { force: true });
const child = spawn(exe,
  ['--no-tray', '--no-dialog', '--seconds', '7', '--log', logFile], { stdio: 'ignore' });
await new Promise((resolve) => {
  let done = false;
  const finish = () => { if (!done) { done = true; resolve(); } };
  child.on('exit', finish);
  setTimeout(finish, 30000);
});
await wait(1500);

const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
const iniAfter = fs.readFileSync(iniPath, 'utf8');
const migrated = /llm: moved the key from penguin-wall\.ini into data\\llm-keys\.dat/.test(log);
const profile = (() => {
  try { return JSON.parse(fs.readFileSync(llmJson, 'utf8')); } catch (error) { return null; }
})();
console.log('log says the key moved: ' + migrated);
console.log('ini has llm_key=' + /^llm_key=/m.test(iniAfter));
console.log('llm.json active=' + (profile ? profile.active : '(missing)'));
console.log('llm-keys.dat bytes=' + (fs.existsSync(vault) ? fs.statSync(vault).size : 0));
console.log('llm keys in ini: ' + keysOf(iniAfter).filter((k) => /^llm_/.test(k)).join(','));

// 5) 迁移顺手做的 ini 备份里有密钥：只留用户原来那一份，其它删掉
for (const name of fs.readdirSync(dataDir)) {
  if (!/^penguin-wall\.ini\.bak-/.test(name)) continue;
  if (path.resolve(path.join(dataDir, name)) === path.resolve(bakPath)) continue;   // 只留用户原来那一份
  fs.rmSync(path.join(dataDir, name), { force: true });
  console.log('removed the migration backup it just made: ' + name);
}

const ok = migrated && !/^llm_key=/m.test(iniAfter) && profile && profile.active === 'legacy'
  && fs.existsSync(vault) && fs.statSync(vault).size > 100;
console.log(ok ? 'RESTORED' : 'NOT RESTORED');
process.exit(ok ? 0 : 1);
