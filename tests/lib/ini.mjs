// 测试不许留痕：跑之前把 ini 备份，需要某个键时临时改，跑完（等进程真的写完）再原样放回。
// 上一轮就吃过这个亏——面板把 media_keys=0 写了进去，下一轮启动就默认不抢键了。
import fs from 'node:fs';
import path from 'node:path';
import { iniPath as INI, dataDir as DATA } from './env.mjs';

export function shieldIni() {
  const saved = fs.existsSync(INI) ? fs.readFileSync(INI) : null;
  return { ensure, restore };

  function ensure(key, value) {
    const current = fs.existsSync(INI) ? fs.readFileSync(INI, 'utf8') : '';
    const lines = current.split(/\r?\n/).filter((line) => line.length > 0);
    let replaced = false;
    const next = lines.map((line) => {
      if (!line.startsWith(key + '=')) return line;
      replaced = true;
      return key + '=' + value;
    });
    if (!replaced) next.push(key + '=' + value);
    fs.writeFileSync(INI, next.join('\r\n') + '\r\n', 'utf8');
  }

  function restore() {
    if (saved === null) { fs.rmSync(INI, { force: true }); return; }
    fs.writeFileSync(INI, saved);
  }
}

const LLM_FILES = ['llm.json', 'llm-keys.dat'];

/**
 * M16 起「有没有密钥」不光看 ini：钥匙在 data\llm-keys.dat 里。要测「没密钥就不发请求」，
 * 就得先假装从来没有存过密钥——把这两份挪走，跑完原样放回（顺带收走迁移留下的 ini 备份）。
 */
export function shieldLlm() {
  const saved = {};
  const baks = fs.existsSync(DATA)
    ? fs.readdirSync(DATA).filter((name) => /^penguin-wall\.ini\.bak-/.test(name)) : [];
  for (const name of LLM_FILES) {
    const file = DATA + '/' + name;
    // 上一条测试的程序刚退出时这两份偶尔还被握着（杀毒/索引），别把整条测试带崩。
    try { saved[name] = fs.existsSync(file) ? fs.readFileSync(file) : null; }
    catch (error) { saved[name] = null; console.log('shieldLlm: cannot read ' + file + ': ' + error.code); }
    try { fs.rmSync(file, { force: true }); } catch (error) { console.log('shieldLlm: cannot remove ' + file + ': ' + error.code); }
  }
  return {
    restore() {
      for (const name of LLM_FILES) {
        const file = DATA + '/' + name;
        try {
          if (saved[name] === null) fs.rmSync(file, { force: true });
          else fs.writeFileSync(file, saved[name]);
        } catch (error) { console.log('shieldLlm: cannot restore ' + file + ': ' + error.code); }
      }
      if (!fs.existsSync(DATA)) return;
      for (const name of fs.readdirSync(DATA)) {
        if (/^penguin-wall\.ini\.bak-/.test(name) && baks.indexOf(name) < 0) {
          try { fs.rmSync(DATA + '/' + name, { force: true }); } catch (error) { }
        }
      }
    },
  };
}

/**
 * H16：用户真机留下的 penguin-wall.ini.bak-*（含明文密钥的回滚备份）会干扰 m16b
 * 「backupFiles[0] 应是本轮迁移备份」那条断言。跑前把它们挪出 data\（不删、不读、不打印），
 * 跑完原样放回。asideDir 用套件 out/ 下的目录（gitignored）。
 */
export function shieldDataBaks(asideDir) {
  fs.mkdirSync(asideDir, { recursive: true });
  const moved = [];
  if (fs.existsSync(DATA)) {
    for (const name of fs.readdirSync(DATA)) {
      if (!/^penguin-wall\.ini\.bak-/.test(name)) continue;
      const to = path.join(asideDir, name);
      fs.rmSync(to, { force: true });
      fs.renameSync(path.join(DATA, name), to);
      moved.push(name);
    }
  }
  return {
    moved,
    restore() {
      for (const name of moved) {
        const from = path.join(asideDir, name);
        if (!fs.existsSync(from)) continue;
        fs.rmSync(path.join(DATA, name), { force: true });
        fs.renameSync(from, path.join(DATA, name));
      }
    },
  };
}
