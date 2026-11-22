// 把用户原来的 AI 密钥从 data\penguin-wall.ini.bak-<time> 迁回 DPAPI 库。
//
// 回归测试（m19 / m14 / m16.5）的 shieldLlm 在恢复 llm-keys.dat 时吃到 EPERM，
// 用户原始密钥库被测试密钥覆盖了。这里走程序自己的 M16 迁移路径把它还原：
//   ini 里放回 bak 那份的 llm_base / llm_model / llm_key → 启动一次 → 程序把 key 加密进
//   data\llm-keys.dat、删掉 ini 里的 llm_key、写下 legacy 档案。
// 全程不打印任何密钥（只打印键名与字节数）。
//
// H22（数据丢失修复）：M16 迁移路径会**重建整个 llm.json**——只写 legacy 一个档案，
// 用户原有的非 legacy 档案（如 Magpie）与 active 选择会被一并抹掉（2026-11-19 用户
// 的 Magpie custom 档案就是这样丢的）。现在迁移前把 llm.json 原样快照，迁移完成后
// 把快照里的 profiles/active 合并回去（快照优先）：**只让密钥库被修复，档案一个不动**。
// 迁移没成功时把快照原样放回，失败的还原不许顺手抹配置。
// 回归自测：node tests/lib/restore-llm-key.selftest.mjs（沙箱部署 + 假密钥，不碰用户数据）。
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
  if (fs.existsSync(file)) {
    const dest = path.join(keep, path.basename(file));
    // M24 同类坑：上一轮留下的副本带 Hidden 属性，CopyFileEx 覆盖隐藏文件回 EPERM——先删再拷。
    if (fs.existsSync(dest)) fs.rmSync(dest, { force: true });
    fs.copyFileSync(file, dest);
  }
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

// 4.5) H22：档案保全。第 1 步已把迁移前的 llm.json 原样快照在 keep/ 里；迁移产物只有
//      legacy 一个档案，这里把快照的 profiles/active 合并回去（快照优先，档案一个不动），
//      只留下迁移修好的密钥库。迁移没成功就把快照原样放回——失败的还原不许抹配置。
const snapshot = (() => {
  try { return JSON.parse(fs.readFileSync(path.join(keep, 'llm.json'), 'utf8')); }
  catch (error) { return null; }   // 迁移前本来就没有 llm.json（或读不了）：无档案可保全
})();
const stamp = () => {
  const d = new Date();
  const p = (n) => String(n).padStart(2, '0');
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' '
    + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds());
};
let mergeFailed = false;
if (snapshot && snapshot.profiles) {
  if (migrated && fs.existsSync(llmJson)) {
    try {
      const fresh = JSON.parse(fs.readFileSync(llmJson, 'utf8'));
      fresh.profiles = Object.assign({}, fresh.profiles, snapshot.profiles);
      if (snapshot.active) fresh.active = snapshot.active;
      fresh.savedAt = stamp();
      fs.writeFileSync(llmJson, JSON.stringify(fresh), 'utf8');
      console.log('profiles preserved from the pre-restore snapshot: '
        + Object.keys(snapshot.profiles).join(',') + ' (active=' + snapshot.active + ')');
    } catch (error) {
      mergeFailed = true;
      console.log('FAIL cannot merge the snapshot profiles back: ' + error.message);
    }
  } else {
    fs.copyFileSync(path.join(keep, 'llm.json'), llmJson);
    console.log('migration did not complete; the snapshot llm.json was put back untouched');
  }
}

const profile = (() => {
  try { return JSON.parse(fs.readFileSync(llmJson, 'utf8')); } catch (error) { return null; }
})();
console.log('log says the key moved: ' + migrated);
console.log('ini has llm_key=' + /^llm_key=/m.test(iniAfter));
console.log('llm.json active=' + (profile ? profile.active : '(missing)'));
console.log('llm.json profiles=' + (profile && profile.profiles ? Object.keys(profile.profiles).join(',') : '(none)'));
console.log('llm-keys.dat bytes=' + (fs.existsSync(vault) ? fs.statSync(vault).size : 0));
console.log('llm keys in ini: ' + keysOf(iniAfter).filter((k) => /^llm_/.test(k)).join(','));

// 5) 迁移顺手做的 ini 备份里有密钥：只留用户原来那一份，其它删掉
for (const name of fs.readdirSync(dataDir)) {
  if (!/^penguin-wall\.ini\.bak-/.test(name)) continue;
  if (path.resolve(path.join(dataDir, name)) === path.resolve(bakPath)) continue;   // 只留用户原来那一份
  fs.rmSync(path.join(dataDir, name), { force: true });
  console.log('removed the migration backup it just made: ' + name);
}

// 档案保全断言：快照里的每个档案逐字段还在、active 不变；没有快照时才按老路断言 legacy。
const preserved = !mergeFailed && (!snapshot || !snapshot.profiles || (profile && profile.profiles
  && profile.active === snapshot.active
  && Object.keys(snapshot.profiles).every((id) => profile.profiles[id]
    && JSON.stringify(profile.profiles[id]) === JSON.stringify(snapshot.profiles[id]))));
const activeOk = snapshot && snapshot.profiles
  ? !!profile && profile.active === snapshot.active
  : !!profile && profile.active === 'legacy';
const ok = migrated && !/^llm_key=/m.test(iniAfter) && profile && preserved && activeOk
  && fs.existsSync(vault) && fs.statSync(vault).size > 100;
console.log('profiles/active preserved: ' + preserved);
console.log(ok ? 'RESTORED' : 'NOT RESTORED');
process.exit(ok ? 0 : 1);
