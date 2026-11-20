// M30 验收：歌词动画层置顶（按钮开关）。真 exe + 真边车 + 真音源脚本 + 真网络。
// 结构照 m26/run.mjs；起真程序 + --music-lx wy:347230:320k 那条路照 m10/m11。
// 音源脚本由使用者自备（findLxSource，常带卡密绝不入库）；缺了整套如实 SKIP。
// 本机路径全部走 tests/lib/env.mjs（PENGUIN_DEPLOY / PENGUIN_FFMPEG / PENGUIN_CSC 等可覆盖）。
//
// 设计前提（任务书第 4 节，不是 bug）：面板在前台时覆盖层隐藏。所以每一张「能看见歌词」的
// 整屏截图都有别的窗口（自起的记事本，最大化）在前台；--ui-shot 只拍面板页面，不拍覆盖层。
//
// 参数时机（写死的）：--eval-file 启动后 4s；--desktop-shot 固定 8s 抓整屏且不退出；
//   --ui-shot 拍完 1.2s Shutdown()（所以它是驱动最后一步）；--ui-shot-at 排在 --desktop-shot 之后；
//   --seconds 大于最晚那一步。
//
// 断言读部署目录的 penguin-wall.log（PENGUIN_DEPLOY，默认 E:/penguin-wall2；追加式；每次运行
// 从 spawn 前的文件长度开始取新增部分——跑前已确认没有别的实例，新增部分就是本次会话）。
//
// 收尾纪律（全部写进脚本）：lx\ lyric\ 整体挪到 m30/out/backup/ 再放回；data\penguin-wall.ini.bak-*
// 挪出 data\ 跑完放回（不删、不读、不打印——里面有明文密钥）；ini 用 shieldIni() 备份还原并摘掉
// llm_base/llm_model/llm_key 三行；确保 lyric_topmost 不留在用户 ini；跑前跑后看 data\llm-keys.dat
// 字节数（用户那份 284），被覆盖就用 tests/lib/restore-llm-key.mjs 还原；自起的 notepad 自己关。
//
// 本机做不到的，如实标 SKIP(未验证)，不造假：真锁屏（不锁用户会话）、托盘菜单勾选态（--no-tray 跑的）、
// 多屏（本机单屏，只能代码审阅）、全屏独占若等效手段造不出 QUNS=3 也标未验证。
import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { shieldIni } from '../lib/ini.mjs';
import { findLxSource, LX_PREP } from '../lib/lx-source.mjs';
import {
  exe, mainLog, iniPath, lxRoot, lyricRoot, dataDir, llmKeysPath as llmKeys,
  ffmpeg as ff, csc, testsRoot, suiteDir, outDir,
} from '../lib/env.mjs';
import { Win, ownWhiteWindow } from './win.mjs';
import { statsOf, lyricBand, lyricCyanOf, lyricInkOf } from './px.mjs';

const root = suiteDir(import.meta.url);   // 静态资产：驱动 / fullscreen.cs / whitewin.ps1（入库）
const out = outDir(import.meta.url);      // 产物：截图 / 日志 / backup / 现编 harness（gitignored）
const backup = path.join(out, 'backup');
const MUSIC = ['--music-lx', 'wy:347230:320k', '--music-volume', '0'];

// 音源脚本运行时由使用者自备（常带卡密，绝不入库）；缺了整套如实 SKIP，不造假。
// --dry 只做静态检查，缺音源也放行（preflight 会如实报缺前置）。
const dryRun = process.argv.includes('--dry');
const src = findLxSource(out);
if (!src && !dryRun) {
  console.log('SKIP(未验证) m30 整组 —— ' + LX_PREP);
  console.log('\nSKIPPED（缺前置：使用者自备音源脚本）');
  process.exit(0);
}
const fixtureSource = src ? src.file : null;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
const line = (text, re) => (text.match(re) || [''])[0];
const shotKB = (f) => (fs.existsSync(f) ? Math.round(fs.statSync(f).size / 1024) : 0);
const sizeOf = (f) => (fs.existsSync(f) ? fs.statSync(f).size : -1);

// 像素判据（白底区域内的「粗笔画」青色占比，不看整屏均值）：
// Win11 记事本会恢复用户自己的会话标签，ClearType 文字的 1px 彩色 fringe 会被裸 cyan
// 误判成歌词（上一轮 B2 的 824 个 ink 全是一行用户文本）。lyricInkOf 只数横向 ≥3px 的
// 实心笔画：歌词大号字体通得过，fringe 通不过。实测 on=0.0239 / off=0 / focus-back=0.0352。
const WHITE_DOM = 0.45;   // 歌词带里白纸占比 > 45% → 白底窗口确实在前
const INK_ON = 0.0015;    // 粗笔画 >= 0.15% → 歌词浮在白底上
const INK_OFF = 0.0008;   // 粗笔画 < 0.08% → 白底上看不见歌词（对照组）
const ON_VS_OFF = 4;      // 开/关两张的粗笔画占比至少差 4 倍

let checks = 0, failures = 0;
const failed = [];
const skipped = [];
function check(ok, label, extra) {
  checks++;
  if (!ok) { failures++; failed.push(label); }
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? '   [' + String(extra).slice(0, 300) + ']' : ''));
}
function skip(label, reason) {
  skipped.push(label + ' —— ' + reason);
  console.log('SKIP(未验证) ' + label + '   [' + reason + ']');
}
class Fatal extends Error { }

// ---------------------------------------------------------------- 日志尾读（默认日志，追加式）
class LogTail {
  constructor(file, start) { this.file = file; this.pos = start; this.text = ''; }
  poll() {
    if (!fs.existsSync(this.file)) return;
    const size = fs.statSync(this.file).size;
    if (size < this.pos) this.pos = 0; // 日志被清过：从头读
    if (size === this.pos) return;
    const fd = fs.openSync(this.file, 'r');
    try {
      const buf = Buffer.alloc(size - this.pos);
      fs.readSync(fd, buf, 0, buf.length, this.pos);
      this.pos = size;
      this.text += buf.toString('utf8');
    } finally { fs.closeSync(fd); }
  }
}

const activeRuns = new Set();
function startRun(tag, args, seconds) {
  const before = fs.existsSync(mainLog) ? fs.statSync(mainLog).size : 0;
  const child = spawn(exe, args.concat(['--no-tray', '--no-dialog']), { stdio: 'ignore' });
  const tail = new LogTail(mainLog, before);
  const timer = setInterval(() => tail.poll(), 200);
  const run = {
    tag, child, tail, t0: Date.now(),
    text: () => tail.text,
    async wait(re, ms) {
      const deadline = Date.now() + ms;
      while (Date.now() < deadline) {
        tail.poll();
        const m = tail.text.match(re);
        if (m) return m;
        if (/another instance is already running/.test(tail.text))
          throw new Fatal('别的 penguin-wall 实例抢了互斥（用户开了程序？）——停止测试，请他托盘退出');
        await wait(200);
      }
      return null;
    },
    // 等「idx 之后新出现」的匹配：日志是追加的，老行里同名事件不能让等待立刻假通过。
    async waitAfter(re, idx, ms) {
      const deadline = Date.now() + ms;
      while (Date.now() < deadline) {
        tail.poll();
        const m = tail.text.slice(Math.max(0, idx)).match(re);
        if (m) return m;
        await wait(200);
      }
      return null;
    },
    async exit() {
      const hard = seconds * 1000 + 30000;
      await new Promise((resolve) => {
        let done = false;
        const finish = () => { if (!done) { done = true; resolve(); } };
        child.on('exit', finish);
        setTimeout(() => {
          if (!done) {
            // 只杀自己起的这个测试进程（自己的收尾责任），绝不碰别人的。
            console.log('note: ' + tag + ' 超时未退，taskkill 自己的 pid=' + child.pid);
            try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { }
          }
          finish();
        }, hard);
      });
      clearInterval(timer);
      tail.poll();
      activeRuns.delete(run);
      await wait(1200); // 等程序把 ini/日志写完
      return tail.text;
    },
  };
  activeRuns.add(run);
  return run;
}

// HH:mm:ss.fff → 当天毫秒数（日志时间戳，用来核对「doc 在 8s 截图之前」这类时机）。
function tsOf(text, re) {
  const m = text.match(new RegExp('(\\d\\d:\\d\\d:\\d\\d\\.\\d\\d\\d)  [^\\n]*' + re.source));
  if (!m) return null;
  const [h, mi, s] = m[1].split(':');
  return ((+h) * 3600 + (+mi) * 60 + parseFloat(s)) * 1000;
}
function startTs(text) { return tsOf(text, /penguin-wall2 start/); }

// musicTick 连续性：fromIdx..toIdx 之间的 music: tick 行，间隔 ≤3.5s 且位置不回退。
function tickContinuity(text, fromIdx, toIdx) {
  const seg = text.slice(fromIdx, toIdx === undefined ? text.length : toIdx);
  const re = /(\d\d:\d\d:\d\d\.\d\d\d)  music: tick position=(\d+):(\d+):(\d+\.\d+) playing=(\w+)/g;
  const ticks = [];
  let m;
  while ((m = re.exec(seg))) {
    const [h, mi, s] = m[1].split(':');
    ticks.push({
      t: ((+h) * 3600 + (+mi) * 60 + parseFloat(s)) * 1000,
      pos: (+m[2]) * 3600000 + (+m[3]) * 60000 + parseFloat(m[4]) * 1000,
      playing: m[5],
    });
  }
  let maxGap = 0, back = 0;
  for (let i = 1; i < ticks.length; i++) {
    maxGap = Math.max(maxGap, ticks[i].t - ticks[i - 1].t);
    if (ticks[i].pos < ticks[i - 1].pos - 1500) back++;
  }
  return { n: ticks.length, maxGap, back, playing: ticks.every((t) => t.playing === 'True') };
}

// 诚实前台（照 smoke/backdrop.cs 的实证）：先把 Win32 前台真正交给面板，再抢给目标窗。
// 面板从后台进程链 spawn 时 WPF 自认活跃但没有真前台；不先交给它，Deactivated 永不触发，
// overlay 会一直卡在 hidden (panel active)。上一轮 B5/E7/F 整段就是这个坑。
// 找面板按进程名（findproc）：FindWindow 按标题在这台机器上拿不到（即使 stdin 编码修好），
// 进程名不会骗人。抢完复核前台真的停住了（启动期的 Activate 可能晚到再抢回去），最多 3 轮。
async function findPanel() {
  const byProc = await win.call('findproc', { proc: 'penguin-wall' });
  if (byProc.hwnd !== 0) return byProc.hwnd;
  const byTitle = await win.call('find', { title: '企鹅壁纸' });
  return byTitle.hwnd;
}
async function honestFront(hwnd) {
  const panelHwnd = await findPanel();
  for (let i = 0; i < 3; i++) {
    if (panelHwnd !== 0) {
      await win.call('front', { hwnd: panelHwnd });
      await wait(700);
    } else if (i === 0) {
      console.log('note: honestFront 找不到面板窗口（findproc/find 都 0）');
    }
    const f = await win.call('front', { hwnd });
    await wait(450);
    const g = await win.call('fg');
    if (f.ok && g.hwnd === hwnd) return true;
    await wait(400);
  }
  const g = await win.call('fg');
  console.log('note: honestFront 失败，前台仍是 ' + g.proc);
  return false;
}

// 置前 + 等到「overlay shown」真出现（C/E/F 的 8s 截图/全屏前提）。
// 时机：等启动激活与 4s 驱动落定（~4.2s）再抢前台，抢早了会被面板启动期的 Activate 抢回去。
async function frontUntilShown(run, hwnd, deadlineMs) {
  while (Date.now() - run.t0 < deadlineMs) {
    const anchor = run.text().length; // 只认这次置前之后新出现的 shown（启动焐热那条不算）
    const ok = await honestFront(hwnd);
    if (ok) {
      const m = await run.waitAfter(/lyric: overlay shown/, anchor, 2200);
      if (m) return true;
    }
    await wait(300);
  }
  return false;
}

// 清理自己开的记事本标签：点编辑区拿焦点（front/切标签后焦点可能在标签条，Ctrl+A 会落空）
// → Ctrl+A/Delete → 读回全文长度核验。返回清空后的字符数（0 才算干净）。
async function clearNotepadTab(win, hwnd) {
  const ed = await win.call('editors', { hwnd });
  const m = (ed.editors[0] || '').match(/rect=(-?\d+),(-?\d+),(\d+),(\d+)/);
  if (m) await win.call('clickat', { x: +m[1] + Math.round(+m[3] / 2), y: +m[2] + Math.round(+m[4] / 2) });
  await win.call('key', { vk: 0x41, ctrl: true }); // Ctrl+A
  await win.call('key', { vk: 0x2E });             // Delete
  await wait(300);
  const all = await win.call('edittext', { hwnd, mode: 'all' }, 30000);
  return all.text.length;
}

function grab(file) {
  fs.rmSync(file, { force: true });
  execFileSync(ff, ['-hide_banner', '-loglevel', 'error', '-f', 'gdigrab', '-framerate', '5',
    '-i', 'desktop', '-frames:v', '1', '-y', file], { timeout: 20000, stdio: 'ignore' });
  return shotKB(file);
}

// ---------------------------------------------------------------- 隔离
const ini = shieldIni();

function shieldDir(live, name) {
  const parked = path.join(backup, name);
  // 上一轮崩在半路：备份还在就先放回（同名冲突时保留备份、不删任何东西，如实报告）。
  if (fs.existsSync(parked)) {
    fs.mkdirSync(live, { recursive: true });
    for (const n of fs.readdirSync(parked)) {
      if (!fs.existsSync(path.join(live, n))) fs.renameSync(path.join(parked, n), path.join(live, n));
      else console.log('note: 上轮备份冲突，保留 ' + path.join(parked, n) + '（不删，请人工核对）');
    }
    try { fs.rmdirSync(parked); } catch { }
  }
  fs.mkdirSync(backup, { recursive: true });
  fs.mkdirSync(live, { recursive: true });
  fs.renameSync(live, parked);
  fs.mkdirSync(live, { recursive: true });
  return {
    restore() {
      // 现在 live 里的都是测试造的：清掉，再把用户的原样挪回。
      for (const n of fs.readdirSync(live)) fs.rmSync(path.join(live, n), { recursive: true, force: true });
      for (const n of fs.readdirSync(parked)) fs.renameSync(path.join(parked, n), path.join(live, n));
      fs.rmSync(parked, { recursive: true, force: true });
    },
  };
}

function shieldDataBaks() {
  const parked = path.join(backup, 'data-baks');
  // 幂等：上一轮崩在半路留下的备份先放回 data\（同名冲突保留备份、不删任何东西，如实报告）。
  if (fs.existsSync(parked)) {
    fs.mkdirSync(dataDir, { recursive: true });
    for (const n of fs.readdirSync(parked)) {
      if (!fs.existsSync(path.join(dataDir, n))) fs.renameSync(path.join(parked, n), path.join(dataDir, n));
      else console.log('note: 上轮 data-baks 备份冲突，保留 ' + path.join(parked, n) + '（不删，请人工核对）');
    }
  }
  fs.mkdirSync(parked, { recursive: true });
  const names = fs.existsSync(dataDir)
    ? fs.readdirSync(dataDir).filter((n) => /^penguin-wall\.ini\.bak-/.test(n)) : [];
  for (const n of names) fs.renameSync(path.join(dataDir, n), path.join(parked, n)); // 不读内容
  return {
    restore() {
      for (const n of fs.readdirSync(parked)) {
        // 只动本轮挪走的那几份；来历不明的遗留文件绝不删（可能含用户密钥）。
        if (names.indexOf(n) < 0) { console.log('note: 遗留备份不动 ' + path.join(parked, n)); continue; }
        if (!fs.existsSync(path.join(dataDir, n))) fs.renameSync(path.join(parked, n), path.join(dataDir, n));
        else fs.rmSync(path.join(parked, n), { force: true }); // 理论上不会同名；保险
      }
      try { fs.rmdirSync(parked); } catch { /* 有遗留文件就留着，人工核对 */ }
      // 测试期间程序新造的 bak 清掉（ini 已摘 llm 三行，这些不含密钥）；用户原有的都放回了。
      if (fs.existsSync(dataDir)) {
        for (const n of fs.readdirSync(dataDir)) {
          if (/^penguin-wall\.ini\.bak-/.test(n) && names.indexOf(n) < 0)
            fs.rmSync(path.join(dataDir, n), { force: true });
        }
      }
    },
  };
}

// ---------------------------------------------------------------- 主流程
const shots = {};
let win = null, white = null, screen = null, band = null;
let llmBefore = -1, llmAfter = -1;
let lx = null, lyric = null, baks = null;
let fatalError = null;

function preflight() {
  if (!fs.existsSync(exe)) throw new Fatal('找不到 ' + exe + '（先 build.cmd 部署）');
  if (!fs.existsSync(ff)) throw new Fatal('找不到 ffmpeg：' + ff);
  if (!fixtureSource) throw new Fatal('缺前置：' + LX_PREP);
  const tl = execFileSync('tasklist', ['/FI', 'IMAGENAME eq penguin-wall.exe', '/FO', 'CSV', '/NH'], { encoding: 'utf8' });
  if (/penguin-wall\.exe/i.test(tl))
    throw new Fatal('penguin-wall.exe 已在运行（单实例互斥）。不杀用户进程：请用户托盘退出后再跑。');
}

async function main() {
  preflight();
  fs.mkdirSync(out, { recursive: true });
  fs.mkdirSync(backup, { recursive: true });

  llmBefore = sizeOf(llmKeys);
  console.log('llm-keys.dat before = ' + llmBefore + ' bytes（用户那份应为 284；只读字节数，不读内容）');

  lx = shieldDir(lxRoot, 'lx');
  lyric = shieldDir(lyricRoot, 'lyric');
  baks = shieldDataBaks();

  // ini：摘掉 llm 三行（不打印），临时键都是测试用的，restore 会原样放回。
  const kept = read(iniPath).split(/\r?\n/).filter((t) => !/^llm_(base|model|key)=/.test(t));
  fs.writeFileSync(iniPath, kept.join('\r\n'), 'utf8');
  ini.ensure('lyrics', '1');            // 桌面歌词总开关：开（置顶层才有词可画）
  ini.ensure('lyric_layer', '');        // 内置渲染器（像素判据对着它的青色描边）
  ini.ensure('lyric_topmost', '0');
  ini.ensure('media_keys', '0');        // 不抢用户的媒体键
  ini.ensure('pause_maximized', '0');   // 最大化记事本不该暂停桌面层（musicTick 要连续）
  ini.ensure('pause_fullscreen', '1');  // 全屏让路要开着
  ini.ensure('window_width', '1360');
  ini.ensure('window_height', '860');

  // fixture：音源脚本由使用者自备（findLxSource 找到的那份，不入库）；歌词动画用随程序部署的内置那份。
  fs.copyFileSync(fixtureSource, path.join(lxRoot, '星海音乐源.js'));

  win = new Win();
  win.start();
  screen = await win.call('screen');
  band = lyricBand(screen);
  console.log('screen: ' + screen.bounds.width + 'x' + screen.bounds.height
    + ' workarea ' + screen.workingArea.width + 'x' + screen.workingArea.height
    + ' screens=' + screen.screens);
  if (screen.screens > 1) console.log('note: 检测到多屏——整屏截图是虚拟屏，判据按主屏工作区取带');

  white = await ownWhiteWindow(win, root);
  console.log('白底窗口: ' + white.note + ' hwnd=' + white.hwnd + ' pid=' + white.pid);

  // ------------------------------------------------------------ W 热身：先让「有词可看」成立
  // 网络取址 + 歌词文档第一次可能慢于 8s 的固定截图；热身把边车缓存焐热，后面的运行才赶得上。
  console.log('\n--- W 热身（wy:347230:320k，缓存焐热）');
  const w = startRun('warmup', MUSIC.concat(['--seconds', '26']), 26);
  const wDoc = await w.wait(/lyric: doc \d+ lines/, 24000);
  const wText = await w.exit();
  check(/lx: .* ready, sources=/.test(wText), 'W1 音源脚本加载成功（fixture 自带，不依赖会话临时路径）',
    line(wText, /lx: .* ready.*/));
  check(/music: lx wy:347230:320k -> http/.test(wText), 'W2 wy:347230:320k 真取到了地址',
    line(wText, /music: lx wy:347230.*/));
  check(/lyric: asking wy:347230/.test(wText), 'W3 日志 lyric: asking wy:347230', line(wText, /lyric: asking .*/));
  const wLines = (wText.match(/lyric: doc (\d+) lines/) || [, '0'])[1];
  check(!!wDoc && +wLines > 0, 'W4 lyric: doc … lines …（有词可看成立）', line(wText, /lyric: doc .*/));
  if (!wDoc || +wLines === 0)
    throw new Fatal('拿不到歌词文档（需要网络与能跑的音源脚本）——后面的画面断言没有前提，停止。');

  // ------------------------------------------------------------ A 开：面板点开关 → 记事本在前 → 歌词浮在其上
  console.log('\n--- A 置顶开（overlay-on.png + settings-on.png）');
  let aText = '', aPreOk = false;
  for (let attempt = 1; attempt <= 2 && !aPreOk; attempt++) {
    ini.ensure('lyric_topmost', '0');
    shots.on = path.join(out, 'overlay-on.png');
    shots.settingsOn = path.join(out, 'settings-on.png');
    fs.rmSync(shots.on, { force: true });
    fs.rmSync(shots.settingsOn, { force: true });
    const a = startRun('overlay-on', MUSIC.concat([
      '--eval-file', path.join(root, 'overlay-drive.js'),
      '--desktop-shot', shots.on,
      '--ui-shot', shots.settingsOn, '--ui-shot-at', '12', '--seconds', '28']), 28);
    const aOn = await a.wait(/lyric: overlay on/, 9500);
    let frontOk = false;
    if (aOn) frontOk = await honestFront(white.hwnd);
    await a.wait(/lyric: overlay shown/, 6000);
    aText = await a.exit();
    const t0 = startTs(aText);
    const tOn = tsOf(aText, /lyric: overlay on/);
    const tDoc = tsOf(aText, /lyric: doc \d+ lines/);
    aPreOk = !!aOn && frontOk && t0 !== null && tOn !== null && tDoc !== null
      && tOn - t0 < 7300 && tDoc - t0 < 7800;
    if (!aPreOk) {
      console.log('note: A 第 ' + attempt + ' 次的前提不满足（on@' + (tOn !== null && t0 !== null ? (tOn - t0) : '?')
        + 'ms doc@' + (tDoc !== null && t0 !== null ? (tDoc - t0) : '?') + 'ms front=' + frontOk + '）'
        + (attempt === 1 ? '，重试一次' : '，按实际情况断言'));
    }
  }
  const aOnIdx = aText.indexOf('lyric: overlay on');
  const aShownIdx = aText.indexOf('lyric: overlay shown');
  const aHiddenIdx = aText.indexOf('lyric: overlay hidden (panel active)');
  check(aOnIdx >= 0, 'A1 面板点开关 → lyric: overlay on', line(aText, /lyric: overlay on.*/));
  check(aHiddenIdx > aOnIdx && (aShownIdx < 0 || aHiddenIdx < aShownIdx),
    'A2 点开那一刻面板在前台 → overlay hidden (panel active)（设计，不是 bug）',
    line(aText, /lyric: overlay hidden \(panel active\).*/));
  check(aShownIdx > aHiddenIdx, 'A3 node 置前记事本 → lyric: overlay shown', line(aText, /lyric: overlay shown.*/));
  check(/lyric: overlay page ready/.test(aText), 'A4 lyric: overlay page ready', line(aText, /lyric: overlay page ready.*/));
  const aStyles = aText.match(/lyric: overlay styles=0x([0-9a-fA-F]{8})/);
  check(!!aStyles && (parseInt(aStyles[1], 16) & 0x20) !== 0,
    'A5 lyric: overlay styles=0x…（8 位 hex）含 0x20 WS_EX_TRANSPARENT',
    aStyles ? aStyles[0] : line(aText, /lyric: overlay styles.*/) || 'missing');
  check(/lyric: desktop layer paused \(overlay on\)/.test(aText),
    'A6 单层画词：lyric: desktop layer paused (overlay on)', line(aText, /lyric: desktop layer paused.*/));
  const aRebuildAfter = (aText.slice(aOnIdx >= 0 ? aOnIdx : 0).match(/engine: rebuild, surfaces=/g) || []).length;
  const aWebAfter = (aText.slice(aOnIdx >= 0 ? aOnIdx : 0).match(/web: [^\n]*\(lyric layer\)/g) || []).length;
  check(aOnIdx >= 0 && aRebuildAfter === 0 && aWebAfter === 0,
    'A7 开关期间没有 surface 重建（engine: rebuild / web: …(lyric layer) 都不再出现）',
    'rebuild=' + aRebuildAfter + ' web=' + aWebAfter);
  const aTicks = tickContinuity(aText, aOnIdx >= 0 ? aOnIdx : 0);
  check(aTicks.n >= 5 && aTicks.maxGap <= 3500 && aTicks.back === 0,
    'A8 musicTick 连续（间隔≤3.5s、位置不回退）', JSON.stringify(aTicks));
  check(/probe: A baseline music switch checked=false/.test(aText)
    && /probe: A topmost click sent \(music \.lyric-bar\)/.test(aText),
    'A9 音乐页 .lyric-bar 里「桌面歌词」旁边有 setLyricTopmost，初始关、点得动',
    line(aText, /probe: A baseline .*/));
  check(/probe: A music switch on checked=true/.test(aText),
    'A10 点后状态从 state.settings.lyricTopmost 回来（音乐页开关变开）', line(aText, /probe: A music switch on .*/));
  check(/probe: A settings switch on checked=true/.test(aText),
    'A11 设置页「歌词」分区同一颗开关也是开（两处同源）', line(aText, /probe: A settings switch on .*/));
  const aToast = line(aText, /probe: A music switch on .*toast=.*/);
  check(/面板/.test(aToast) && /(前台|切到|切走)/.test(aToast),
    'A12 Toast 说清「面板在前台时不显示，切到别的窗口才看得到」', aToast);
  check(/probe: A ready for the settings-on shot/.test(aText), 'A13 驱动跑完（ui-shot 是最后一步）',
    line(aText, /probe: A ready .*/));
  check(shotKB(shots.settingsOn) > 20, 'A14 截图 settings-on.png（面板设置页，开关为开）', shotKB(shots.settingsOn) + ' KB');
  check(/lyric_topmost=1/.test(read(iniPath)), 'A15 开关落盘 ini lyric_topmost=1', line(read(iniPath), /lyric_topmost=.*/));
  let sOn = null;
  if (shotKB(shots.on) > 20 && aPreOk) {
    sOn = statsOf(shots.on, band);
    const paper = sOn.rWhite >= WHITE_DOM ? 'white' : (sOn.rUniformDark >= WHITE_DOM ? 'dark' : 'none');
    const ink = lyricInkOf(shots.on, band).r;
    check(paper !== 'none' && ink >= INK_ON,
      'A16 overlay-on.png：白底窗口在前、歌词浮在其上（带内纸面占比+粗笔画占比，不是整屏均值）',
      JSON.stringify({ paper, white: sOn.rWhite.toFixed(3), ink: ink.toFixed(4) }));
  } else {
    check(false, 'A16 overlay-on.png：白底窗口在前、歌词浮在其上',
      shotKB(shots.on) + ' KB, 前提(8s 前 on+doc+置前)=' + aPreOk);
  }

  // ------------------------------------------------------------ B 对照组 + 开关循环
  console.log('\n--- B 对照（overlay-off.png）+ 开→关循环');
  ini.ensure('lyric_topmost', '0');
  shots.off = path.join(out, 'overlay-off.png');
  shots.cycle = path.join(out, 'cycle-off.png');
  shots.desktopActive = path.join(out, 'desktop-layer-active.png');
  for (const f of [shots.off, shots.cycle, shots.desktopActive]) fs.rmSync(f, { force: true });
  const b = startRun('cycle', MUSIC.concat([
    '--eval-file', path.join(root, 'cycle-drive.js'),
    '--desktop-shot', shots.off,
    '--lyric-shot', shots.desktopActive,
    '--ui-shot', shots.cycle, '--ui-shot-at', '16', '--seconds', '24']), 24);
  await b.wait(/penguin-wall2 start/, 4000);
  await wait(4500); // ≈5s：8s 对照截图之前把记事本置前（置顶此刻是关的）
  await honestFront(white.hwnd);
  // B5 的前提是「开时记事本在前台」：驱动的 el.click() 是 JS 点击不抢前台，但 Alma 等第三进程会。
  // 循环期间盯住前台：被第三方抢走就置回记事本（次数如实记进 extra），不干预面板自己的前台
  // （那是产品行为）。判据本身不变：仍要求 overlay on 之后新出现 shown。
  let bFrontFixes = 0;
  const bKeeper = setInterval(async () => {
    try {
      const g = await win.call('fg');
      if (g.hwnd !== white.hwnd && g.proc !== 'penguin-wall') {
        await win.call('front', { hwnd: white.hwnd });
        bFrontFixes++;
        console.log('note: B 循环前台被 ' + g.proc + ' 抢走，已置回记事本（第 ' + bFrontFixes + ' 次）');
      }
    } catch { }
  }, 800);
  const bText = await b.exit();
  clearInterval(bKeeper);
  const bOnIdx = bText.indexOf('lyric: overlay on');
  const bOffIdx = bText.indexOf('lyric: overlay off');
  const bResumedIdx = bText.indexOf('lyric: desktop layer resumed');
  check(/probe: B baseline checked=false/.test(bText), 'B1 对照组前提：置顶关着', line(bText, /probe: B baseline .*/));
  let sOff = null, inkOff = 0;
  if (shotKB(shots.off) > 20) {
    sOff = statsOf(shots.off, band);
    const paper = sOff.rWhite >= WHITE_DOM ? 'white' : (sOff.rUniformDark >= WHITE_DOM ? 'dark' : 'none');
    inkOff = lyricInkOf(shots.off, band).r;
    check(paper !== 'none' && inkOff < INK_OFF,
      'B2 overlay-off.png：同样记事本在前，歌词看不见（置顶关 → 只在图标层下面；粗笔画判据免疫记事本 ClearType fringe）',
      JSON.stringify({ paper, white: sOff.rWhite.toFixed(3), ink: inkOff.toFixed(4) }));
  } else check(false, 'B2 overlay-off.png：同样记事本在前，歌词看不见', shotKB(shots.off) + ' KB');
  if (sOn && sOff) {
    const inkOn = lyricInkOf(shots.on, band).r;
    check(inkOn >= inkOff * ON_VS_OFF + 0.001,
      'B3 判据能区分「浮在记事本上」与「只在图标层下」：开/关粗笔画占比差 ≥4 倍',
      'on=' + inkOn.toFixed(4) + ' off=' + inkOff.toFixed(4));
  } else check(false, 'B3 开/关粗笔画占比差 ≥4 倍', '有一张截图没拍成');
  check(bOnIdx >= 0, 'B4 循环：再开 → lyric: overlay on', line(bText, /lyric: overlay on.*/));
  check(bOnIdx >= 0 && bText.indexOf('lyric: overlay shown', bOnIdx) > bOnIdx,
    'B5 开时记事本在前台 → overlay shown（不经过面板隐藏）',
    line(bText, /lyric: overlay shown.*/) + ' 前台纠偏=' + bFrontFixes);
  check(bOffIdx > bOnIdx, 'B6 再点关 → lyric: overlay off', line(bText, /lyric: overlay off.*/));
  check(bResumedIdx > bOffIdx, 'B7 关掉立刻交还桌面层：lyric: desktop layer resumed',
    line(bText, /lyric: desktop layer resumed.*/));
  const bSeg = bText.slice(bOnIdx >= 0 ? bOnIdx : 0, bResumedIdx > 0 ? bResumedIdx + 40 : undefined);
  const bRebuild = (bSeg.match(/engine: rebuild, surfaces=/g) || []).length;
  check(bOnIdx >= 0 && bRebuild === 0, 'B8 开→关全程没有 surface 重建', 'rebuild=' + bRebuild);
  const bTicks = tickContinuity(bText, bOnIdx >= 0 ? bOnIdx : 0, bResumedIdx > 0 ? bResumedIdx + 2000 : undefined);
  check(bTicks.n >= 3 && bTicks.maxGap <= 3500 && bTicks.back === 0,
    'B9 开关循环期间 musicTick 连续', JSON.stringify(bTicks));
  check(/probe: B cycle on checked=true/.test(bText) && /probe: B cycle off checked=false/.test(bText),
    'B10 驱动确认开→关两个状态都从内核回执回来', line(bText, /probe: B cycle off .*/));
  check(shotKB(shots.cycle) > 20, 'B11 截图 cycle-off.png（音乐页，开关回到关）', shotKB(shots.cycle) + ' KB');
  check(/lyric_topmost=0/.test(read(iniPath)), 'B12 关也落盘 lyric_topmost=0', line(read(iniPath), /lyric_topmost=.*/));

  // ------------------------------------------------------------ C 重启保持
  console.log('\n--- C 重启保持（ini lyric_topmost=1 → overlay restored）');
  ini.ensure('lyric_topmost', '1');
  shots.restored = path.join(out, 'restored.png');
  shots.paused = path.join(out, 'desktop-layer-paused.png');
  shots.settingsRestored = path.join(out, 'settings-restored.png');
  for (const f of [shots.restored, shots.paused, shots.settingsRestored]) fs.rmSync(f, { force: true });
  const c = startRun('restore', MUSIC.concat([
    '--eval-file', path.join(root, 'restore-drive.js'),
    '--desktop-shot', shots.restored,
    '--lyric-shot', shots.paused,
    '--ui-shot', shots.settingsRestored, '--ui-shot-at', '12', '--seconds', '20']), 20);
  const cRestored = await c.wait(/lyric: overlay restored/, 7000);
  // 8s 截图的前提：shown 必须在 8s 之前真出现。等启动激活与 4s 驱动落定再抢前台，
  // 抢早了会被面板启动期 Activate 抢回去（上一轮 C7 就是 8s 时还 hidden）。
  await wait(Math.max(0, c.t0 + 4200 - Date.now()));
  const cFrontOk = cRestored ? await frontUntilShown(c, white.hwnd, 7400) : false;
  if (!cFrontOk) console.log('note: C 前提不满足：8s 前没等到 shown');
  const cText = await c.exit();
  const cRestoredIdx = cText.indexOf('lyric: overlay restored');
  const cOnIdx = cText.indexOf('lyric: overlay on');
  check(cRestoredIdx >= 0 && (cOnIdx < 0 || cRestoredIdx < cOnIdx),
    'C1 启动时 ini 记着开 → lyric: overlay restored（不是靠面板再点一次）',
    line(cText, /lyric: overlay restored.*/));
  const cHiddenIdx = cText.indexOf('lyric: overlay hidden (panel active)');
  // M30 B5 修复后启动焐热 Show 也如实记 shown（那一刻面板还没 Activated），
  // 「记事本置前」的 shown 必须取 hidden 之后的新行——同 B5/E6 的 waitAfter 纪律，老行不算。
  const cShownIdx = cHiddenIdx >= 0 ? cText.indexOf('lyric: overlay shown', cHiddenIdx + 20) : -1;
  check(cHiddenIdx >= 0 && cShownIdx > cHiddenIdx,
    'C2 启动面板在前台 → hidden (panel active)；记事本置前 → shown',
    cShownIdx >= 0 ? cText.slice(cShownIdx, cShownIdx + 80).split('\n')[0] : 'hidden 之后没有新 shown');
  check(/probe: C settings switch restored checked=true/.test(cText)
    && /probe: C music switch restored checked=true/.test(cText),
    'C3 重启后两处开关都从 state.settings.lyricTopmost 拿到开', line(cText, /probe: C settings switch .*/));
  check(/lyric: desktop layer paused \(overlay on\)/.test(cText),
    'C4 重启后仍是单层画词（desktop layer paused）', line(cText, /lyric: desktop layer paused.*/));
  const cStyles = cText.match(/lyric: overlay styles=0x([0-9a-fA-F]{8})/);
  check(!!cStyles && (parseInt(cStyles[1], 16) & 0x20) !== 0, 'C5 重启后 styles 仍含 0x20',
    cStyles ? cStyles[0] : 'missing');
  check(/probe: C ready for the settings-restored shot/.test(cText) && shotKB(shots.settingsRestored) > 20,
    'C6 截图 settings-restored.png（重启后设置页开关为开）', shotKB(shots.settingsRestored) + ' KB');
  if (shotKB(shots.restored) > 20 && cFrontOk) {
    const sR = statsOf(shots.restored, band);
    const paper = sR.rWhite >= WHITE_DOM ? 'white' : (sR.rUniformDark >= WHITE_DOM ? 'dark' : 'none');
    const ink = lyricInkOf(shots.restored, band).r;
    check(paper !== 'none' && ink >= INK_ON, 'C7 restored.png：重启后歌词仍浮在记事本上',
      JSON.stringify({ paper, ink: ink.toFixed(4) }));
  } else check(false, 'C7 restored.png：重启后歌词仍浮在记事本上',
    shotKB(shots.restored) + ' KB, 前提(8s 前 shown)=' + cFrontOk);
  // --lyric-shot 只对网页壁纸有效（Surface.CaptureLyric）；当前壁纸不是网页时如实标未验证，
  // 单层画词的硬断言是 C4 那条日志（任务书：二选一，日志那条必须有）。
  const cNoWeb = /lyric snapshot: [^\n]*(is not showing a web page|no surface)/.test(cText)
    || /lyric snapshot: [^\n]*(is not showing a web page|no surface)/.test(bText);
  if (cNoWeb || shotKB(shots.paused) === 0 || shotKB(shots.desktopActive) === 0) {
    skip('C8 --lyric-shot 桌面歌词页为空（像素）',
      '当前壁纸不是网页页，CaptureLyric 拍不到歌词页（日志断言 C4 已覆盖单层画词）');
  } else {
    // 网页壁纸（极光雪原）本身是大片青绿极光：绝对 ink 阈值会把极光当歌词（上一轮 paused=0.0300
    // 全是极光，裁图目检无词）。改用渲染器描边色窄带（#8fe6ff/#b6f0ff：b≥240 g≥200 b−r≥30 r≥80），
    // 只数真正的歌词笔画。断言意图不变：开时桌面页空、关时同一页有词。
    const full = { x0: 0, y0: 0, x1: 1, y1: 1 };
    const sP = lyricCyanOf(shots.paused, full);
    const sA = lyricCyanOf(shots.desktopActive, full);
    check(sP.r < 0.0002 && sA.r >= 0.001 && sA.r >= sP.r * ON_VS_OFF + 0.0005,
      'C8 --lyric-shot：置顶开时桌面歌词页空（对照：置顶关时同一页有词；窄带描边色，极光免疫）',
      'paused=' + sP.r.toFixed(5) + '(' + sP.n + 'px) active=' + sA.r.toFixed(5) + '(' + sA.n + 'px)');
  }
  check(/lyric_topmost=1/.test(read(iniPath)), 'C9 ini 仍是 lyric_topmost=1', line(read(iniPath), /lyric_topmost=.*/));

  // ------------------------------------------------------------ D --no-lyric-topmost 临时关（不写 ini）
  console.log('\n--- D --no-lyric-topmost（ini=1 但临时关）');
  const d = startRun('flag-off', ['--no-lyric-topmost'].concat(MUSIC, ['--seconds', '16']), 16);
  await d.wait(/lyric: doc \d+ lines/, 14000);
  const dText = await d.exit();
  check(!/lyric: overlay (restored|on|styles|shown)/.test(dText),
    'D1 ini=1 + --no-lyric-topmost → 不建覆盖层（没有 restored/on/styles/shown）',
    line(dText, /lyric: overlay .*/) || 'no overlay line');
  check(/lyric: doc \d+ lines/.test(dText), 'D2 桌面歌词不受影响（doc 照常）', line(dText, /lyric: doc .*/));
  check(!/lyric: desktop layer paused/.test(dText), 'D3 桌面层照常画词（没有 paused）',
    line(dText, /lyric: desktop layer paused.*/) || 'no paused line');
  check(/lyric_topmost=1/.test(read(iniPath)), 'D4 临时关不写 ini（仍 lyric_topmost=1）',
    line(read(iniPath), /lyric_topmost=.*/));

  // ------------------------------------------------------------ E 面板前台隐藏/切走恢复 + 输入穿透 + 开始菜单
  console.log('\n--- E 前台切换 + 输入穿透（真敲字+真双击）+ 开始菜单');
  ini.ensure('lyric_topmost', '1');
  const e = startRun('focus', MUSIC.concat(['--seconds', '110']), 110);
  await e.wait(/lyric: overlay restored/, 7000);
  await wait(Math.max(0, e.t0 + 4200 - Date.now()));
  const eFrontOk = await frontUntilShown(e, white.hwnd, 8000);
  // 取 frontUntilShown 刚置前记事本产生的那条 shown（lastIndexOf）：启动焐热现在也记 shown，
  // indexOf 会指到启动行，紧随其后的启动 hidden(panel active) 就能让 E6 假通过。
  const eShownIdx = e.text().lastIndexOf('lyric: overlay shown');
  if (!eFrontOk || eShownIdx < 0) console.log('note: E 前提不满足：overlay shown 未出现（前台切换失败？）');

  // 命中测试：鼠标划过置顶层覆盖的区域，WindowFromPoint 应落在下面的白底窗（WS_EX_TRANSPARENT
  // 让命中测试跳过置顶层——这正是「下方窗口仍能 hover」的机制）。5 个点 + 真移动。
  const sb = screen.bounds, wa = screen.workingArea;
  const hitY = Math.round(wa.y + wa.height * 0.80);
  let hitsOk = 0;
  const hitDetail = [];
  for (const fx of [0.2, 0.35, 0.5, 0.65, 0.8]) {
    const x = Math.round(sb.x + sb.width * fx);
    const h = await win.call('hit', { x, y: hitY });
    hitDetail.push(h.proc + ':' + h.hwnd);
    if (h.hwnd === white.hwnd) hitsOk++;
  }
  await win.call('move', { x: Math.round(sb.width * 0.3), y: hitY });
  await win.call('move', { x: Math.round(sb.width * 0.7), y: hitY });
  check(hitsOk === 5, 'E1 点击穿透：划过置顶层 5 个点，命中全落在下方白底窗（hover 可达）',
    hitDetail.join(' '));

  // ---- E2/E3 新证法（probe-e2type6 已验证）：键盘/鼠标穿过置顶层到达下方记事本。
  // Win11 26H2 build 26300 开始菜单并入 SearchHost，StartMenuExperienceHost 无窗口，
  // 旧「认进程名」的 E2/E3 是假阴性；改用输入穿透实证：分段真敲 48 行标记词 → 读回核验
  // → Ctrl+Home → 歌词带高度真双击 → UIA TextPattern 读回选中的词+矩形+前台。
  const NL = 48, REP = 8;
  let e2ok = false, e3ok = false, e2extra = '', e3extra = '', frontFixes = 0;
  let typedSomething = false, tabOpened = false;
  shots.notepadTyped = path.join(out, 'notepad-typed.png');
  fs.rmSync(shots.notepadTyped, { force: true });
  try {
    // 前提：记事本在前台（frontUntilShown 刚置前过；再核一次，被抢就置回并计数）。
    const g0 = await win.call('fg');
    if (g0.hwnd !== white.hwnd) { await win.call('front', { hwnd: white.hwnd }); await wait(400); frontFixes++; }
    if (white.kind === 'notepad') {
      // Win11 记事本会恢复用户自己的会话标签：必须 Ctrl+N 开新标签且 TabItem+1 才允许敲字，
      // 否则敲进用户恢复的标签就是污染用户文档——宁可前提失败也不敲。
      const t0 = await win.call('tabs', { hwnd: white.hwnd });
      await win.call('key', { vk: 0x4E, ctrl: true }); // Ctrl+N
      await wait(800);
      let t1 = await win.call('tabs', { hwnd: white.hwnd });
      if (t1.count <= t0.count) { await win.call('key', { vk: 0x4E, ctrl: true }); await wait(800); t1 = await win.call('tabs', { hwnd: white.hwnd }); }
      if (t1.count <= t0.count) throw new Error('Ctrl+N 没开新标签（TabItem 未 +1）——防污染不敲字');
      tabOpened = true;
      await win.call('key', { vk: 0x30, ctrl: true }); // Ctrl+0 复位缩放
      await wait(300);
    }
    const lines = [];
    for (let i = 1; i <= NL; i++) lines.push(Array(REP).fill('e2ln' + String(i).padStart(2, '0')).join(' '));
    typedSomething = true;
    const tType = Date.now();
    // 分段敲：每 12 行一段，段间核前台；被第三进程抢走就置回（次数如实记进 extra）。
    for (let c = 0; c < NL; c += 12) {
      const g = await win.call('fg');
      if (g.hwnd !== white.hwnd) { await win.call('front', { hwnd: white.hwnd }); await wait(400); frontFixes++; }
      const chunk = lines.slice(c, c + 12).join('\n') + (c + 12 < NL ? '\n' : '');
      await win.call('type', { text: chunk }, 30000);
    }
    const typeMs = Date.now() - tType;
    const all = await win.call('edittext', { hwnd: white.hwnd, mode: 'all' }, 30000);
    const got = all.text.match(/e2ln\d\d/g) || [];
    const uniq = new Set(got);
    e2ok = got.length === NL * REP && uniq.size === NL;
    grab(shots.notepadTyped);
    e2extra = JSON.stringify({ tokens: got.length + '/' + (NL * REP), uniq: uniq.size, frontFixes, ms: typeMs, shot: shotKB(shots.notepadTyped) + 'KB' });
    // E3：Ctrl+Home 回到首行 → 歌词带高度（工作区 80%）真双击 → UIA 读回选区。
    await win.call('key', { vk: 0x24, ctrl: true }); // Ctrl+Home
    await wait(600);
    const lineRect = (all.rects && all.rects[0]) || { x: 75, y: 82, w: 1000, h: 24 };
    let cx = Math.round(lineRect.x + lineRect.w * 0.55);
    cx = Math.max(Math.round(sb.width * 0.10) + 10, Math.min(Math.round(sb.width * 0.90) - 10, cx));
    const cy = Math.round(wa.y + wa.height * 0.80);
    const ov = await win.call('overlayrect'); // 置顶层确实在（点击才谈得上「穿过它」）
    const fgBefore = await win.call('fg');
    const clicked = await win.call('dblclickat', { x: cx, y: cy });
    const sel = await win.call('edittext', { hwnd: white.hwnd, mode: 'selection' }, 30000);
    const fgAfter = await win.call('fg');
    const rectOk = sel.rects.length >= 1 && sel.rects[0].y - 2 <= cy && cy <= sel.rects[0].y + sel.rects[0].h + 2;
    const tokenOk = /^e2ln\d\d$/.test(sel.text) && sel.text !== 'e2ln01'; // 选中的是点击坐标所在行的词，不是首行
    const fgOk = fgBefore.hwnd === white.hwnd && clicked.fg.hwnd === white.hwnd && fgAfter.hwnd === white.hwnd;
    e3ok = e2ok && tokenOk && rectOk && fgOk && ov.hwnd !== 0;
    e3extra = JSON.stringify({ sel: sel.text, click: cx + ',' + cy, rect: sel.rects[0] || null, tokenOk, rectOk, fgOk, overlay: ov.hwnd, fg: fgAfter.proc, frontFixes });
  } catch (err) {
    e2extra = e2extra || ('异常: ' + err.message);
    e3extra = e3extra || ('异常: ' + err.message);
    console.log('note: E2/E3 敲字段异常 ' + err.message);
  } finally {
    // 清理纪律：点编辑区拿焦点 → Ctrl+A/Delete → len=0 核验 → Ctrl+W（只关自己开的标签）。
    // 紧急清空只认「前台标题含 e2ln」（或自起白底窗）；否则活动标签可能是用户的，绝不动。
    if (typedSomething) {
      try {
        const g = await win.call('fg');
        if (white.kind !== 'notepad' || /e2ln/.test(g.title)) {
          const lenAfter = await clearNotepadTab(win, white.hwnd);
          if (white.kind === 'notepad' && tabOpened && lenAfter === 0) {
            const t2 = await win.call('tabs', { hwnd: white.hwnd });
            if (t2.count > 1) { await win.call('key', { vk: 0x57, ctrl: true }); await wait(500); } // Ctrl+W
            console.log('note: E2/E3 清理 len=0 tabs=' + t2.count + '（Ctrl+W ' + (t2.count > 1 ? 'sent' : 'skipped') + '）');
          } else {
            console.log('note: E2/E3 清理 len=' + lenAfter + '（未核验为 0，不关标签，人工核对）');
          }
        } else {
          console.log('note: E2/E3 紧急清空 SKIPPED：前台标题不含 e2ln（可能敲进别处，人工核对）');
        }
      } catch (e2) { console.log('note: E2/E3 清理失败 ' + e2.message); }
    }
  }
  check(e2ok && shotKB(shots.notepadTyped) > 20,
    'E2 置顶开+记事本前台：分段真敲 48 行标记词，读回 384/384 uniq=48（键盘输入穿过置顶层到达下方窗口）', e2extra);
  check(e3ok,
    'E3 歌词带高度真双击 → UIA 选中的词=点击行标记、选区矩形含点击 y、全程前台=记事本（点击穿透置顶层）', e3extra);

  // ---- E2b/E3b 开始菜单：本轮限时 20 分钟验证（probe-taskbar4/5/6），未能可靠真点打开，如实 SKIP。
  // 原因（实测，不拿进程名/搜索页凑绿）：
  //  1) 宿主进程合并：Win11 26H2 build 26300 开始菜单并入 SearchHost，与搜索页同进程同窗口，
  //     StartMenuExperienceHost 无窗口；须靠内容签名 StartMenuVirtualPrev/NextTabStop 区分菜单 vs 搜索。
  //  2) 可点区域偏移：任务栏 StartButton 的 UIA rect 中心（682,1050）真点落进的是搜索页
  //     （dbg=nodes=4 ids=SearchTextBox,ContentElement，无菜单签名）；GetClickablePoint 在该 XAML 岛
  //     返回 null（cp=none），浅焐热（5 轮双层 WalkNodes）后按钮矩形稳定但真可点区域仍定位不到。
  //  3) 环境：用户正在游戏（fg=LeagueClientUx），shell 前台不稳定，不宜反复抢前台深挖。
  // 输入穿透的产品行为已由 E1（命中穿透）+ E2/E3（真敲字+真双击穿过置顶层）实证覆盖。
  const smSkipReason = 'Win11 26H2 开始菜单并入 SearchHost（需 StartMenuVirtual*TabStop 内容签名）；'
    + 'StartButton rect 中心真点落进搜索页（可点区域偏移），GetClickablePoint=null（cp=none），'
    + '浅焐热后仍定位不到真可点区域；限时 20 分钟内未能可靠真点打开（probe-taskbar4/5/6），不拿进程名凑绿';
  skip('E2b 真点任务栏开始按钮 → 开始菜单在前台', smSkipReason);
  skip('E3b start-menu.png：开始菜单区域没有粗笔画歌词（歌词没挡住它）', smSkipReason);

  // 面板被激活 → hidden (panel active)；切回记事本 → shown。
  const panelHwnd = await findPanel();
  check(panelHwnd !== 0, 'E5 找到面板窗口（按进程名 penguin-wall）', panelHwnd);
  // 置前必须紧邻核验：Alma 等第三进程会抢前台，裸 front 的结果不能丢（上一轮 E6 就是 front 完不核验）。
  // 被抢走就重试（最多 3 轮）；仍抢不到就把 fg 如实记进 extra——环境干扰不算产品失败，
  // 但判据也不放宽：panelFrontOk 与「shown 之后新的 hidden 日志」两者缺一不可。
  let panelFrontOk = false;
  let panelFg = null;
  for (let i = 0; i < 3 && !panelFrontOk; i++) {
    await win.call('front', { hwnd: panelHwnd });
    await wait(500);
    panelFg = await win.call('fg');
    panelFrontOk = panelFg.hwnd === panelHwnd;
    if (!panelFrontOk) await wait(400);
  }
  // 启动时已经有一条 hidden (panel active)：必须等「shown 之后新出现」的那条，不能让老行假通过。
  // 护栏：shown 没出现过时 eShownIdx=-1，waitAfter 会从老行假匹配——必须先有 shown 才谈 E6/E7。
  const eHidden2 = eShownIdx >= 0
    ? await e.waitAfter(/lyric: overlay hidden \(panel active\)/, eShownIdx + 20, 6000) : null;
  const eText1 = e.text();
  const eHidden2Idx = eText1.lastIndexOf('lyric: overlay hidden (panel active)');
  check(eShownIdx >= 0 && panelFrontOk && eHidden2 !== null && eHidden2Idx > eShownIdx,
    'E6 点面板（置前）→ lyric: overlay hidden (panel active)',
    eShownIdx < 0 ? '前提不满足：shown 未出现'
      : 'fg=' + (panelFg ? panelFg.proc + ':' + panelFg.hwnd : '?') + ' ' + line(eText1, /lyric: overlay hidden \(panel active\).*/));
  await honestFront(white.hwnd);
  const eShown2 = eHidden2Idx >= 0
    ? await e.waitAfter(/lyric: overlay shown/, eHidden2Idx + 20, 6000) : null;
  const eText2 = e.text();
  check(eShownIdx >= 0 && eShown2 !== null && eText2.lastIndexOf('lyric: overlay shown') > eHidden2Idx,
    'E7 切到记事本 → lyric: overlay shown、歌词回来', line(eText2, /lyric: overlay shown.*/));
  shots.focusBack = path.join(out, 'focus-back.png');
  grab(shots.focusBack);
  if (shotKB(shots.focusBack) > 20) {
    const sF = statsOf(shots.focusBack, band);
    const paper = sF.rWhite >= WHITE_DOM ? 'white' : (sF.rUniformDark >= WHITE_DOM ? 'dark' : 'none');
    const ink = lyricInkOf(shots.focusBack, band).r;
    check(paper !== 'none' && ink >= INK_ON, 'E8 focus-back.png：切走后歌词又浮在记事本上',
      JSON.stringify({ paper, ink: ink.toFixed(4) }));
  } else check(false, 'E8 focus-back.png：切走后歌词又浮在记事本上', shotKB(shots.focusBack) + ' KB');
  await e.exit();

  // ------------------------------------------------------------ F 全屏让路（等效手段：D3D9 独占全屏）
  console.log('\n--- F 全屏让路（D3D9 独占全屏等效手段）');
  let fsExe = path.join(out, 'fullscreen.exe');
  let fsReady = fs.existsSync(fsExe)
    && fs.statSync(fsExe).mtimeMs >= fs.statSync(path.join(root, 'fullscreen.cs')).mtimeMs;
  if (!fsReady && fs.existsSync(csc)) {
    try {
      execFileSync(csc, ['/nologo', '/platform:x64', '/target:winexe', '/out:' + fsExe,
        '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', path.join(root, 'fullscreen.cs')],
        { stdio: 'pipe', timeout: 60000 });
      fsReady = fs.existsSync(fsExe);
    } catch (err) {
      console.log('note: fullscreen.cs 编译失败：' + String(err.stderr || err.message).slice(0, 300));
    }
  }
  if (!fsReady) {
    skip('F 全屏让路（hidden (全屏程序) / 退出后回来）', '等效手段不可用：csc 缺失或 fullscreen.cs 编译失败');
  } else {
    ini.ensure('lyric_topmost', '1');
    const fsLog = path.join(out, 'fullscreen.log');
    fs.rmSync(fsLog, { force: true });
    const f = startRun('fullscreen', MUSIC.concat(['--seconds', '44']), 44);
    await f.wait(/lyric: overlay restored/, 7000);
    await wait(Math.max(0, f.t0 + 4200 - Date.now()));
    const fFrontOk = await frontUntilShown(f, white.hwnd, 8000);
    const fShownIdx = f.text().indexOf('lyric: overlay shown');
    if (!fFrontOk || fShownIdx < 0) console.log('note: F 前提不满足：overlay shown 未出现');
    // 延长驻留（应对流媒体首次 open 偶尔 9s+，任务书明示「重试或延长驻留，别改判据」）：
    // 等音乐真开始 tick 再驻留一小段才进全屏，让 shown→hidden 采样窗口里有足够 tick。
    // F3 判据（n≥3、间隔≤3.5s、位置不回退）一字未改，只是让「全屏期间音乐在播」的前提成立。
    await f.wait(/music: tick position=/, 12000);
    await wait(3000);
    let state3 = false, harnessFailed = false, qunsMax = -1;
    const harness = spawn(fsExe, ['8', fsLog], { stdio: 'ignore' });
    activeRuns.add({ child: harness });
    const harnessDone = new Promise((resolve) => {
      harness.on('exit', resolve);
      harness.on('error', (e) => { harnessFailed = true; console.log('note: harness 起不来：' + e.message); resolve(); });
      setTimeout(resolve, 25000); // 保险丝：harness 自己也有 +5s 强退
    });
    const deadline = Date.now() + 16000;
    while (Date.now() < deadline) {
      const fl = read(fsLog);
      // 第三进程（win-server）也查一次 QUNS：harness 看到 3 而主程序不让路时，
      // 这条旁证能分清「等效条件没成立」和「主程序没收到」（本轮靠它定位到 shcore 错声明）。
      try { const q = await win.call('quns'); qunsMax = Math.max(qunsMax, q.state); } catch { }
      if (/NotificationState=3/.test(fl)) { state3 = true; break; }
      if (/CreateDevice\(exclusive\) hr=0x[0-9A-F]+|Direct3DCreate9 returned null|exception:/.test(fl)) { harnessFailed = true; break; }
      await wait(300);
    }
    if (state3) console.log('note: F 等效条件成立（harness QUNS=3；第三进程旁证 max=' + qunsMax + '）');
    if (!state3) {
      const fl = read(fsLog);
      skip('F 全屏让路', harnessFailed
        ? '本机建不出 D3D9 独占全屏设备：' + line(fl, /fullscreen: (CreateDevice[^\n]*|exception[^\n]*)/)
        : '等效手段没造出 QUNS_RUNNING_D3D_FULL_SCREEN(3)（本机 fullscreen optimizations？日志：'
          + (line(fl, /NotificationState=\d+/) || '无状态行') + '）');
    } else {
      const fHidden = await f.waitAfter(/lyric: overlay hidden \(全屏程序\)/, fShownIdx, 10000);
      const fText1 = f.text();
      check(fHidden !== null, 'F1 全屏独占 → lyric: overlay hidden (全屏程序)',
        line(fText1, /lyric: overlay hidden \(全屏程序\).*/));
      check(/render off -> 全屏程序/.test(fText1), 'F2 引擎同源让路：render off -> 全屏程序',
        line(fText1, /render off -> 全屏程序.*/));
      const fTicks = tickContinuity(fText1, fShownIdx >= 0 ? fShownIdx : 0);
      check(fShownIdx >= 0 && fTicks.n >= 3 && fTicks.maxGap <= 3500,
        'F3 全屏期间音乐不断（musicTick 连续）',
        fShownIdx < 0 ? '前提不满足：shown 未出现 ' + JSON.stringify(fTicks) : JSON.stringify(fTicks));
    }
    await harnessDone;
    if (state3) {
      const fHiddenIdx = f.text().indexOf('lyric: overlay hidden (全屏程序)');
      // 护栏：hidden (全屏程序) 没出现过时 fHiddenIdx=-1，waitAfter 会拿启动时的老 shown 假通过。
      const fBack = fHiddenIdx >= 0
        ? await f.waitAfter(/lyric: overlay shown/, fHiddenIdx + 20, 12000) : null;
      const fText2 = f.text();
      check(fHiddenIdx >= 0 && fBack !== null && fText2.lastIndexOf('lyric: overlay shown') > fHiddenIdx,
        'F4 退出全屏 → lyric: overlay shown 回来',
        fHiddenIdx < 0 ? '前提不满足：hidden (全屏程序) 未出现' : line(fText2, /lyric: overlay shown.*/));
      check(fHiddenIdx >= 0 && fText2.lastIndexOf('render on') > fText2.indexOf('render off -> 全屏程序'),
        'F5 render on（引擎也回来了）', line(fText2, /render on.*/) || 'no render on line');
      shots.fullscreenBack = path.join(out, 'fullscreen-back.png');
      grab(shots.fullscreenBack);
      if (fHiddenIdx >= 0 && shotKB(shots.fullscreenBack) > 20) {
        const sB = statsOf(shots.fullscreenBack, band);
        const paper = sB.rWhite >= WHITE_DOM ? 'white' : (sB.rUniformDark >= WHITE_DOM ? 'dark' : 'none');
        const ink = lyricInkOf(shots.fullscreenBack, band).r;
        check(paper !== 'none' && ink >= INK_ON, 'F6 fullscreen-back.png：退出全屏后歌词浮回记事本上',
          JSON.stringify({ paper, ink: ink.toFixed(4) }));
      } else check(false, 'F6 fullscreen-back.png：退出全屏后歌词浮回记事本上',
        fHiddenIdx < 0 ? '前提不满足：hidden (全屏程序) 未出现' : shotKB(shots.fullscreenBack) + ' KB');
    }
    await f.exit();
  }

  // ------------------------------------------------------------ 本机做不到 / 不做的，如实标注
  skip('锁屏让路 hidden (锁屏)', 'QUNS_NOT_PRESENT 需要真锁屏——不锁用户会话，只能代码审阅');
  skip('托盘菜单「歌词置顶」勾选态', '验收跑 --no-tray；托盘交互无法可靠自动化，只能代码审阅');
  if (screen.screens === 1) skip('多屏每屏一个覆盖层', '本机只有一块屏，多屏分支只能代码审阅');
}

// ---------------------------------------------------------------- 执行 + 收尾
if (dryRun) {
  console.log('DRY：只做静态检查，不动用户目录、不起程序。');
  try { preflight(); } catch (e) { console.log('note: ' + e.message); }
  for (const f of ['run.mjs', 'win.mjs', 'px.mjs', 'overlay-drive.js', 'cycle-drive.js', 'restore-drive.js', 'b5e6-drive.js']) {
    execFileSync(process.execPath, ['--check', path.join(root, f)], { stdio: 'inherit' });
    console.log('syntax OK: ' + f);
  }
  console.log('fixture: ' + (fixtureSource
    ? fixtureSource + ' (' + shotKB(fixtureSource) + ' KB, 来源 ' + src.origin + ')'
    : '缺——' + LX_PREP));
  console.log('计划：W 热身 → A 开(on+settings 截图) → B 对照+循环 → C 重启保持 → D --no-lyric-topmost → E 前台/穿透/开始菜单 → F 全屏等效');
  if (src) src.cleanup();   // dry 也不留音源脚本复制件（卡密不留痕）
  process.exit(0);
}

try {
  await main();
} catch (error) {
  if (error instanceof Fatal) { fatalError = error.message; console.log('\nFATAL ' + error.message); }
  else { fatalError = String(error && error.stack || error); console.log('\nERROR ' + fatalError); }
} finally {
  // 自己起的全部自己关：测试程序（若还在）、白底窗、win 服务。
  for (const r of activeRuns) {
    try { execFileSync('taskkill', ['/PID', String(r.child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch { }
  }
  if (white) { try { await white.close(); } catch (e) { console.log('note: 关白底窗失败 ' + e); } }
  if (win) win.stop();
  await wait(1500); // 等程序把 ini 写完再还原

  if (lx) lx.restore();
  if (lyric) lyric.restore();
  ini.restore();
  // 确保 lyric_topmost 不留在用户 ini 里（哪怕原文件里碰巧有，也摘掉——这是测试键）。
  const restored = read(iniPath);
  if (/^lyric_topmost=/m.test(restored)) {
    fs.writeFileSync(iniPath, restored.split(/\r?\n/).filter((t) => !/^lyric_topmost=/.test(t)).join('\r\n'), 'utf8');
    console.log('note: 用户 ini 里的 lyric_topmost 行已摘除');
  }
  if (baks) baks.restore();
  if (src) src.cleanup();   // findLxSource 若复制过音源脚本到 out/，用完即删（卡密不留痕）

  llmAfter = sizeOf(llmKeys);
  console.log('llm-keys.dat after = ' + llmAfter + ' bytes (before ' + llmBefore + ')');
  if (llmBefore >= 0 && llmAfter !== llmBefore) {
    console.log('note: llm-keys.dat 字节数变了，用 tests/lib/restore-llm-key.mjs 还原（不打印密钥）');
    try {
      execFileSync(process.execPath, [path.join(testsRoot, 'lib', 'restore-llm-key.mjs')], { stdio: 'inherit', timeout: 120000 });
    } catch (e) { console.log('note: 还原脚本失败：' + e); }
    llmAfter = sizeOf(llmKeys);
    console.log('llm-keys.dat restored = ' + llmAfter + ' bytes');
  }
}

console.log('\n' + (fatalError ? 'ABORTED: ' + fatalError : (failures === 0 ? 'ALL PASS' : failures + ' FAILURE(S)'))
  + ' (' + (checks - failures) + '/' + checks + ')');
if (failed.length) { console.log('失败清单:'); for (const f of failed) console.log('  - ' + f); }
if (skipped.length) { console.log('未验证清单（如实标注，不造假）:'); for (const s of skipped) console.log('  - ' + s); }
console.log('shots: ' + Object.keys(shots).map((k) => k + '=' + shotKB(shots[k]) + 'KB').join(' '));
process.exit(fatalError || failures > 0 ? 1 : 0);