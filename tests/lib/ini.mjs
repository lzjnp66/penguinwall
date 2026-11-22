// 测试不许留痕：跑之前把 ini 备份，需要某个键时临时改，跑完（等进程真的写完）再原样放回。
// 上一轮就吃过这个亏——面板把 media_keys=0 写了进去，下一轮启动就默认不抢键了。
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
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

// 同步小睡（shield/restore 都是同步函数）：Atomics.wait 在 node 主线程可用。
const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/**
 * M16 起「有没有密钥」不光看 ini：钥匙在 data\llm-keys.dat 里。要测「没密钥就不发请求」，
 * 就得先假装从来没有存过密钥——把这两份挪走，跑完原样放回（顺带收走迁移留下的 ini 备份）。
 *
 * H22 加固（M30 那次 EPERM 事故的根因复盘）：
 *   ① 挪走前读不出原件就**当场抛错**——旧版把读失败记成 saved=null 继续跑，收尾会把
 *      测试生成的文件当「本来就没有」删掉，用户原件等于被我们亲手抹了。宁可整套测试
 *      当场停（文件还在原位），绝不带病往下走。
 *   ② 收尾写回带重试（EPERM/EBUSY 多是程序刚退出、杀毒/索引还握着文件）+ 逐字节校验，
 *      两份都核过才算还原；旧版写失败只 log 一行就继续，留下「json 还原了、密钥库还是
 *      测试的」这种半还原状态。
 *   ③ 重试到底仍失败：原件字节落到旁边 <文件名>.rescue 救援副本并大声 FAIL（人工拷回
 *      即可），绝不静默丢数据；下次还原成功会顺手收走救援副本。
 *   restore() 返回布尔：两份是否都逐字节还原成功（旧调用方不接返回值也兼容）。
 */
export function shieldLlm() {
  const saved = {};
  const baks = fs.existsSync(DATA)
    ? fs.readdirSync(DATA).filter((name) => /^penguin-wall\.ini\.bak-/.test(name)) : [];
  for (const name of LLM_FILES) {
    const file = DATA + '/' + name;
    if (fs.existsSync(file)) {
      // 读失败直接抛（EPERM 等）：套件当场停，用户文件原封不动还在原位。
      saved[name] = fs.readFileSync(file);
    } else {
      saved[name] = null;
    }
    try { fs.rmSync(file, { force: true }); }
    catch (error) {
      // 删不掉没关系：原件字节已在手，收尾会写回；只是提醒这一轮测试可能看到真文件。
      console.log('shieldLlm: cannot remove ' + file + ': ' + error.code + ' (saved bytes in memory, restore will put them back)');
    }
  }
  return {
    restore() {
      let allOk = true;
      for (const name of LLM_FILES) {
        const file = DATA + '/' + name;
        const rescue = file + '.rescue';
        let ok = false;
        for (let attempt = 1; attempt <= 6 && !ok; attempt++) {
          try {
            if (saved[name] === null) fs.rmSync(file, { force: true });
            else {
              // M24 发现的 Windows 坑：SecretVault 给密钥库加 Hidden 属性，而 Win32 的
              // TRUNCATE_EXISTING 对隐藏文件回 ERROR_ACCESS_DENIED——fs.writeFileSync 的
              // 'w' 旗标正中这一条（EPERM 重试到天荒地老也没用）。先删再写（新建不受限），
              // 写回后把 Hidden 属性还回去（原件就是程序建的隐藏文件）。
              if (fs.existsSync(file)) fs.rmSync(file, { force: true });
              fs.writeFileSync(file, saved[name]);
              if (name === 'llm-keys.dat') {
                try { execFileSync('attrib', ['+H', file], { stdio: 'ignore' }); } catch (e) { /* 属性是 cosmetics，字节才是命 */ }
              }
            }
            ok = saved[name] === null
              ? !fs.existsSync(file)
              : fs.existsSync(file) && fs.readFileSync(file).equals(saved[name]);
            if (!ok) console.log('shieldLlm: ' + file + ' attempt ' + attempt + ': content mismatch after write');
          } catch (error) {
            console.log('shieldLlm: cannot restore ' + file + ' (attempt ' + attempt + '): ' + error.code);
          }
          if (!ok && attempt < 6) sleepSync(400 * attempt);
        }
        if (ok) {
          try { fs.rmSync(rescue, { force: true }); } catch (error) { /* 没有救援副本是常态 */ }
        } else {
          allOk = false;
          if (saved[name] !== null) {
            try {
              fs.writeFileSync(rescue, saved[name]);
              console.log('shieldLlm: FAIL ' + file + ' 还原失败——原件字节已存到 ' + rescue + '，请人工拷回');
            } catch (error) {
              console.log('shieldLlm: FAIL ' + file + ' 还原失败，救援副本也写不出: ' + error.code);
            }
          } else {
            console.log('shieldLlm: FAIL 测试残留 ' + file + ' 删不掉，请人工清理');
          }
        }
      }
      if (fs.existsSync(DATA)) {
        for (const name of fs.readdirSync(DATA)) {
          if (/^penguin-wall\.ini\.bak-/.test(name) && baks.indexOf(name) < 0) {
            try { fs.rmSync(DATA + '/' + name, { force: true }); } catch (error) { }
          }
        }
      }
      return allOk;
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
