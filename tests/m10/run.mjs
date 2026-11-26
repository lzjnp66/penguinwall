// M10 端到端：面板里的「音源脚本」和「歌词渲染器」。
//   第一次运行：真 exe + 真边车 + 真音源脚本（添加 → 运行中 → 停用 → 启用 → 移除 → 再装回来）
//   第二次运行：--lyrics 注入歌词层，内置 → 自定义文件 → 内置 → 用模板做一份，每次都要重新注入并回执版本；
//              最后一节把「在桌面显示歌词」开关关掉再打开。
// 数据目录跟着程序走（<部署目录>\{lx,lyric,data}，默认 E:\penguin-wall2），一个字节都不该落在 C 盘。
// 证据：壁纸日志里的 lx:/lyric:/core: 行 + 面板截图。
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { shieldIni } from '../lib/ini.mjs';
import {
  exe, app, lxRoot, lyricRoot, iniPath, layerTemplate, deployRx, escapeRx, suiteDir, outDir,
} from '../lib/env.mjs';
import { findLxSource, LX_PREP } from '../lib/lx-source.mjs';

const root = suiteDir(import.meta.url);
const out = outDir(import.meta.url);
const customLayer = path.join(lyricRoot, 'my-lyric-layer.js');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// 音源脚本运行时由使用者自备（常带卡密，绝不入库）；缺了整套如实 SKIP，不造假。
const src = findLxSource(out);
if (!src) {
  console.log('SKIP(未验证) m10 整组 —— ' + LX_PREP);
  console.log('\nSKIPPED（缺前置：使用者自备音源脚本）');
  process.exit(0);
}
const attach = src.file;
console.log('音源脚本: ' + attach + '（' + src.origin + '）');

let failures = 0;
let checks = 0;
const check = (ok, label, extra) => {
  checks++;
  if (!ok) failures++;
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra ? '   [' + String(extra).slice(0, 170) + ']' : ''));
};
const line = (text, re) => (text.match(re) || [''])[0];
const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '');

// ---------------------------------------------------------------- shields: 测试不留痕
const ini = shieldIni();

/**
 * 用户的 lx 目录里可能已经有他自己装的脚本：先把它们挪到临时备份里（同盘改名，瞬间完成），
 * 跑完把测试造出来的东西删掉、再把备份原样挪回来。
 */
function shieldLx() {
  const backup = path.join(out, 'lx-backup');
  fs.rmSync(backup, { recursive: true, force: true });
  fs.mkdirSync(backup, { recursive: true });
  fs.mkdirSync(lxRoot, { recursive: true });
  const parked = [];
  for (const name of fs.readdirSync(lxRoot)) {
    if (name === '.cache') continue;
    fs.renameSync(path.join(lxRoot, name), path.join(backup, name));
    parked.push(name);
  }
  return {
    parked,
    restore() {
      for (const name of fs.readdirSync(lxRoot)) {
        if (name === '.cache') continue;
        fs.rmSync(path.join(lxRoot, name), { recursive: true, force: true });
      }
      for (const name of fs.readdirSync(backup))
        fs.renameSync(path.join(backup, name), path.join(lxRoot, name));
      fs.rmSync(backup, { recursive: true, force: true });
    },
  };
}
const lx = shieldLx();

/**
 * M17 之后歌词渲染器多了一份库（lyric\library.json 里的 defaultId 决定"没专属动画的歌用哪份"）。
 * 把它也挪开，从"没有默认动画"的干净状态起跑；跑完原样放回。
 */
function shieldLibrary() {
  const indexFile = path.join(lyricRoot, 'library.json');
  const saved = fs.existsSync(indexFile) ? fs.readFileSync(indexFile) : null;
  fs.rmSync(indexFile, { force: true });
  fs.rmSync(indexFile + '.bak', { force: true });
  return {
    restore() {
      fs.rmSync(indexFile + '.bak', { force: true });
      if (saved === null) fs.rmSync(indexFile, { force: true });
      else fs.writeFileSync(indexFile, saved);
    },
  };
}
const library = shieldLibrary();
ini.ensure('lyric_layer', '');

// 自定义渲染器：模板复制一份，只改 VERSION，用来证明页面上跑的确实是这个文件的内容。
fs.mkdirSync(lyricRoot, { recursive: true });
const hadCustomLayer = fs.existsSync(customLayer);
const template = fs.readFileSync(layerTemplate, 'utf8');
const patched = template.replace("var VERSION = 'penguin.lyric/1';", "var VERSION = 'penguin.lyric/1+my';");
if (patched === template) {
  console.log('FAIL could not patch the template VERSION line');
  process.exit(1);
}
fs.writeFileSync(customLayer, patched, 'utf8');

function drive(file, name, replaces) {
  let code = read(file);
  for (const [key, value] of Object.entries(replaces)) code = code.split(key).join(JSON.stringify(value));
  const gen = path.join(out, name);
  fs.writeFileSync(gen, code, 'utf8');
  return gen;
}

async function run(tag, args) {
  const logFile = path.join(out, tag + '.log');
  for (const file of [logFile]) fs.rmSync(file, { force: true });
  const child = spawn(exe, args.concat(['--no-tray', '--no-dialog', '--log', logFile]), { stdio: 'ignore' });
  await new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    child.on('exit', finish);
    setTimeout(finish, 130000);
  });
  await wait(1200);
  return read(logFile);
}

// ---------------------------------------------------------------------------- run 1: 音源脚本
const lxShot = path.join(out, 'settings-sources.png');
const lxLog = await run('sources', ['--ui-shot', lxShot, '--ui-shot-at', '26',
  '--eval-file', drive(path.join(root, 'lx-drive.js'), 'lx-drive.generated.js', { __ATTACH__: attach }),
  '--seconds', '60']);

console.log('--- 音源脚本');
check(new RegExp('core: spawned pid=\\d+ lx=' + deployRx + '\\\\lx').test(lxLog),
  'the sidecar reads scripts from the program folder, not from C:', line(lxLog, /core: spawned pid=.*/));
check(new RegExp('lx: folder=' + deployRx + '\\\\lx').test(lxLog), 'and says so in its own log', line(lxLog, /lx: folder=.*/));
check(new RegExp('probe: settings rows=0 list=yes folder=' + deployRx + '\\\\lx').test(lxLog),
  'the panel shows that same folder', line(lxLog, /probe: settings .*/));
check(new RegExp('lx: added 星海音乐源\\.js from .*' + escapeRx(path.basename(attach))).test(lxLog),
  'the panel added the new script (named from its own @name header)', line(lxLog, /lx: added .*/));
check(/probe: added=1 row0=星海音乐源\s*v3\.2\.19/.test(lxLog), 'the list shows name + version',
  line(lxLog, /probe: added=.*/));
check(/lx: 星海音乐源 ready, sources=[a-z,]+/.test(lxLog), 'the sidecar loaded it and it reported its platforms',
  line(lxLog, /lx: 星海音乐源 ready.*/));

// 平台是老六样（v3.2.19 多了 qs）：只要求都报出来，顺序由脚本自己决定。
const platforms = ['wy', 'tx', 'kg', 'kw', 'mg', 'qs'];
const runtimeLine = line(lxLog, /probe: runtime=.*/);
check(/运行中/.test(runtimeLine) && platforms.every((p) => runtimeLine.includes(p)),
  'the panel says 运行中 with every platform it can resolve', runtimeLine);

check(/lx: 星海音乐源\.js parked -> 星海音乐源\.js\.off/.test(lxLog), 'switching it off renaming a file, not deleting it',
  line(lxLog, /lx: .* parked -> .*/));
check(/probe: parked=1 off=yes/.test(lxLog), 'the row is drawn as disabled', line(lxLog, /probe: parked=.*/));
check(/lx: 星海音乐源\.js\.off enabled -> 星海音乐源\.js/.test(lxLog), 'switching it back on renames it back',
  line(lxLog, /lx: .* enabled -> .*/));
check(/probe: reenabled=yes/.test(lxLog), 'the row is active again', line(lxLog, /probe: reenabled=.*/));

check(new RegExp('lx: removed 星海音乐源\\.js -> ' + deployRx + '\\\\lx\\\\removed').test(lxLog),
  'removing moves the file into lx\\removed', line(lxLog, /lx: removed .*/));
check(fs.existsSync(path.join(lxRoot, 'removed', '星海音乐源.js')), 'the parked file is really there (not deleted)');
check(/probe: after remove rows=0 empty=[^ ]/.test(lxLog), 'the list is empty again',
  line(lxLog, /probe: after remove .*/));
check(/core: restart requested/.test(lxLog) && (lxLog.match(/core: spawned pid=/g) || []).length >= 3,
  'every change restarted the sidecar',
  (lxLog.match(/core: spawned pid=/g) || []).length + ' spawn(s)');
// M26 起设置页的音源脚本换成两行卡片：名字、版本、状态点各是一个元素，textContent 里不再有「·」
check(/probe: reinstalled=星海音乐源\s*v3\.2\.19.*运行中/.test(lxLog),
  'and an installed script runs from the new folder', line(lxLog, /probe: reinstalled=.*/));
check(fs.existsSync(lxShot) && fs.statSync(lxShot).size > 40000, 'the settings page was captured',
  fs.existsSync(lxShot) ? Math.round(fs.statSync(lxShot).size / 1024) + ' KB' : 'missing');

// ---------------------------------------------------------------------------- run 2: 歌词渲染器
const lyricShot = path.join(out, 'music-lyric.png');
const lyricLog = await run('lyric', ['--lyrics', '--ui-shot', lyricShot, '--ui-shot-at', '32',
  '--eval-file', drive(path.join(root, 'lyric-drive.js'), 'lyric-drive.generated.js', { __CUSTOM__: customLayer }),
  '--seconds', '58']);

console.log('--- 歌词渲染器');
const renderers = [...lyricLog.matchAll(/lyric: page renderer (\S+) for/g)].map((m) => m[1]);
check(renderers.length >= 4, 'the page was rebuilt and re-injected for every change',
  renderers.join(' -> '));
check(renderers[0] === 'penguin.lyric/1', 'it started on the built-in renderer', renderers[0]);
check(renderers[1] === 'penguin.lyric/1+my', '选择文件… replaced it with the custom file (its own VERSION came through)',
  renderers[1]);
check(renderers[2] === 'penguin.lyric/1', 'switching back to 内置 re-injected the built-in one', renderers[2]);
check(renderers[3] === 'penguin.lyric/1+my', '用模板做一份 made the custom file the renderer again', renderers[3]);
check(new RegExp('lyric: renderer -> ' + deployRx + '\\\\lyric\\\\my-lyric-layer\\.js').test(lyricLog),
  'the custom renderer lives in the program folder too', line(lyricLog, /lyric: renderer -> .*/));
check(/lyric: renderer -> built-in/.test(lyricLog), 'and "builtin" empties it again',
  line(lyricLog, /lyric: renderer -> built-in/));
check(/probe: baseline select=builtin current=内置/.test(lyricLog), 'the panel starts on 内置',
  line(lyricLog, /probe: baseline .*/));
check(/probe: custom select=custom current=my-lyric-layer\.js/.test(lyricLog),
  'the panel follows the change to 自定义文件 + the file name', line(lyricLog, /probe: custom .*/));
check(/probe: builtin select=builtin current=内置/.test(lyricLog), 'and back to 内置',
  line(lyricLog, /probe: builtin .*/));
check(/probe: template button=yes disabled=false/.test(lyricLog) &&
  /probe: template select=custom current=my-lyric-layer\.js/.test(lyricLog),
  '用模板做一份 is available and becomes the renderer', line(lyricLog, /probe: template .*/));

// 桌面歌词总开关：在音乐页（正在播放下面），关了不再注入，打开马上补回来。
// 判据变更（2026-11-26，用户要求删掉界面上的长句说明，说明进 docs/使用说明.md）：
// 这三条原来靠 hint 文本读状态，现在只看开关本身；产品行为没变，也没有放宽。
check(/probe: music switch=yes/.test(lyricLog),
  '播放页上就有一个「桌面歌词」开关', line(lyricLog, /probe: music switch=.*/));
check(/lyric: desktop lyrics off \(panel\)/.test(lyricLog) &&
  /probe: desktop off=false/.test(lyricLog),
  '关掉它，日志记一笔，开关变成关', line(lyricLog, /probe: desktop off=.*/));
check(/lyric: desktop lyrics on \(panel\)/.test(lyricLog) &&
  /probe: desktop on=true/.test(lyricLog),
  '再打开，开关状态回来', line(lyricLog, /probe: desktop on=.*/));
const lastRenderer = [...lyricLog.matchAll(/lyric: page renderer (\S+) for/g)].pop();
check(lastRenderer && lastRenderer[1] === 'penguin.lyric/1+my' &&
  lyricLog.lastIndexOf('lyric: page renderer') > lyricLog.lastIndexOf('lyric: desktop lyrics on'),
  'turning it back on rebuilt the page and injected the current renderer again',
  lastRenderer ? lastRenderer[1] : 'none');
const iniAfterLyric = read(iniPath);
check(new RegExp('lyric_layer=' + deployRx + '\\\\lyric\\\\my-lyric-layer\\.js').test(iniAfterLyric),
  'the ini keeps the custom renderer, so it is still there next start',
  line(iniAfterLyric, /lyric_layer=.*/));
check(/^lyrics=1$/m.test(iniAfterLyric), 'the switch writes ini lyrics= so it survives a restart',
  line(iniAfterLyric, /^lyrics=.*/m));
check(fs.existsSync(lyricShot) && fs.statSync(lyricShot).size > 40000,
  'the music page with the lyric switch was captured',
  fs.existsSync(lyricShot) ? Math.round(fs.statSync(lyricShot).size / 1024) + ' KB' : 'missing');

// ---------------------------------------------------------------------------- 目录/C 盘
console.log('--- 数据目录');
check(fs.existsSync(path.join(app, 'data', 'core.db')), 'the database lives in <exe>\\data');
check(!fs.existsSync(path.join(process.env.LOCALAPPDATA, 'penguin-wall')),
  'nothing was created in %LOCALAPPDATA% any more');

// ---------------------------------------------------------------------------- cleanup
await wait(1500);
ini.restore();
lx.restore();
library.restore();
if (!hadCustomLayer) fs.rmSync(customLayer, { force: true });
src.cleanup();   // 若音源脚本是从 lx\ 复制到 out/ 的，删掉那份复制件（卡密不留仓库工作区）

console.log('\n' + (failures === 0 ? 'ALL PASS' : failures + ' FAILURE(S)')
  + '  (' + (checks - failures) + '/' + checks + ' assertions)');
console.log('shots: ' + lxShot + '  ' + lyricShot);
process.exit(failures === 0 ? 0 : 1);
