// M34 · 模型选择器原生化 + 动效无障碍（两条轴）验收。
//
// 范围 A（模型格）：原生 <select> + appearance:base-select（select 与 ::picker 双 opt-in），
//   选项永远来自完整模型列表、与当前值无关（m33 Bug1 结构性绝迹）；label[for]/name/
//   button>selectedcontent 触发器；CSS.supports 每次渲染时读，不支持退系统下拉不报错。
// 范围 B（动效）：标题栏可见「暂停动画/播放动画」按钮（所有视图，刻意不加 aria-pressed），
//   ini ui_motion（默认 1，与 audio_reactive 分开）→ Engine.SetUiMotion → 表面/置顶层/面板
//   三路分发；面板 .motion-off 根类 + 位移类动画默认静态 opt-in；canvas 渲染器 motionOn()
//   每帧实时读两条轴（时钟 motion 字段 && !prefers-reduced-motion），停终态全不透明。
// 扩围（已批准）：WPF 图片慢推/渐变呼吸也归 ui_motion && SystemParameters.ClientAreaAnimation
//   管（后者是 Chromium 映射 prefers-reduced-motion 的同一 OS 设置）；视频/网页内容不门。
//
// 手法（上一轮定稿，本轮实现）：
//   S 静态定档：原生化契约/退役零残留、motion 分发链（Engine→MainWindow→Sources/Surface/
//     LyricOverlay）、CSS 门结构（默认静态 opt-in，无事后 animation:none / 全局 0.01ms）、
//     渲染器两轴合成与 ack/audio() 只加不改、教程 motion/renderPulse 字段、部署哈希一致。
//   D 沙盒（headless Edge + CDP，node 实时驱动）：
//     面板——真 index.html/app.js/style.css（chrome.webview 桩），CDP 可信按键验 picker
//       开合/键盘选择/typeahead 跳转；Emulation.setEmulatedMedia 验 OS 减弱轴；CSS.supports
//       stub 验退化不报错；计算样式/对比度/目标尺寸/焦点环；rAF 门控（开→停→tick 级位置）。
//     渲染器——假内核 30Hz 真频段时钟，__motionIni 模拟 ini 轴、CDP 模拟 OS 轴，像素采样
//       验粒子柱停/文字终态全不透明/换行终态；老渲染器吃 motion 字段零报错。
//   R 真程序两跑（假 6 模型接口 + 本地合成点击轨，不打真网关、不跑真生成）：
//     R1 面板刷新模型→select 全 6 条→点按钮 暂停→恢复→再暂停（drift motion=1→0→1→0，
//       ini ui_motion=0 收尾）；R2 重启记得暂停态（boot 即 播放动画/.motion-off），点一下
//       恢复（drift 0→1，ini ui_motion=1）——持久化 + 双向传播都是真程序日志原文。
//   Z 现场：keys 284、llm.json/ini/core.db* 逐字节、用户库 9 张表 readOnly、lyric 6 份、
//     lx 原样、无残留进程。
//
// 前置：先 build.cmd（部署副本必须与仓库一致，S 会哈希核对）；Edge（headless）；ffmpeg。
// 红线：不读/不打印密钥；用户 llm.json/llm-keys.dat/ini/core.db/lyric/lx 全部 lib 挪盘盾
//   （含 restoreShieldOrphans 自动归位），跑完逐字节还原；只跑部署副本；不杀用户进程。
// 跑法：node tests/m34/run.mjs        （约 3 分钟；产物在 tests/m34/out/，gitignored）
//       node tests/m34/run.mjs --dry  （只静态定档，不起浏览器/真程序）
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, execSync, execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { shieldIni, shieldLlm, shieldDb, shieldDataBaks } from '../lib/ini.mjs';
import { makeClickTrack } from '../lib/make-media.mjs';
import {
  deploy, exe, iniPath, dataDir, llmKeysPath as keysPath, llmJsonPath as jsonPath,
  lyricRoot, lxRoot, ffmpeg, suiteDir, outDir, sizeOf,
} from '../lib/env.mjs';

const root = suiteDir(import.meta.url);
const repoRoot = path.resolve(root, '..', '..');
const out = outDir(import.meta.url);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
const win = (p) => String(p).replace(/\//g, '\\');
const sha = (file) => (fs.existsSync(file)
  ? crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex') : '(absent)');

let checks = 0, failures = 0;
const failed = [];
function check(ok, label, extra) {
  checks++;
  if (!ok) { failures++; failed.push(label); }
  console.log((ok ? 'PASS ' : 'FAIL ') + label + (extra !== undefined ? '   [' + String(extra).slice(0, 300) + ']' : ''));
}
class Fatal extends Error { }
const line = (text, re) => (text.match(re) || [''])[0];

function findEdge() {
  if (process.env.PENGUIN_EDGE && fs.existsSync(process.env.PENGUIN_EDGE)) return process.env.PENGUIN_EDGE;
  for (const p of [
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  ]) if (fs.existsSync(p)) return p;
  return null;
}
const edge = findEdge();
const dry = process.argv.includes('--dry');

// ---------------------------------------------------------------- 跑前核验：不杀用户进程
function userInstanceRunning() {
  try {
    const text = execSync('tasklist /FI "IMAGENAME eq penguin-wall.exe" /NH', { encoding: 'utf8' });
    return /penguin-wall\.exe/i.test(text);
  } catch (error) { return false; }
}
if (!dry) {
  for (let attempt = 0; userInstanceRunning(); attempt++) {
    if (attempt >= 6) {
      console.error('用户自己的 penguin-wall.exe 正在跑：请先托盘退出再跑本验收（绝不杀用户进程）。');
      process.exit(2);
    }
    console.log('scene: 用户实例在跑，等 5 秒重试（不杀进程）...');
    await wait(5000);
  }
}

// ---------------------------------------------------------------- 现场快照（只 stat/哈希，不打印内容）
const keysBefore = sizeOf(keysPath);
const jsonHashBefore = sha(jsonPath);
const iniHashBefore = sha(iniPath);
const DB_FILES = ['core.db', 'core.db-shm', 'core.db-wal'].map((n) => dataDir + '/' + n);
const dbHashBefore = DB_FILES.map(sha);
function userDbSchema() {
  if (!fs.existsSync(dataDir + '/core.db')) return null;
  const db = new DatabaseSync(dataDir + '/core.db', { readOnly: true });
  try {
    const rows = db.prepare("select name, sql from sqlite_master where type='table' order by name").all();
    return { tables: rows.length, schema: rows.map((r) => r.name + '|' + r.sql).join('\n') };
  } finally { db.close(); }
}
const userSchemaBefore = userDbSchema();
const userTablesBefore = userSchemaBefore ? userSchemaBefore.tables : 0;
const inventory = (dir) => {
  if (!fs.existsSync(dir)) return {};
  const map = {};
  for (const name of fs.readdirSync(dir)) {
    const st = fs.statSync(path.join(dir, name));
    if (st.isFile()) map[name] = st.size + '@' + st.mtimeMs;
  }
  return map;
};
const lyricBefore = inventory(lyricRoot);
const lxBefore = inventory(lxRoot);
const baksBefore = fs.existsSync(dataDir)
  ? fs.readdirSync(dataDir).filter((n) => /^penguin-wall\.ini\.bak-/.test(n)).sort() : [];
console.log('scene: llm-keys.dat=' + keysBefore + 'B (只 stat), llm.json/ini/core.db* 已哈希, '
  + '用户库 ' + userTablesBefore + ' 张表（readOnly 快照）, lyric ' + Object.keys(lyricBefore).length + ' 份');

// ---------------------------------------------------------------- S 静态定档
function staticChecks() {
  console.log('---- S) 静态定档：原生化契约 / motion 分发链 / CSS 门 / 渲染器 / 教程 ----');
  const appSrc = read(path.join(repoRoot, 'ui/app.js'));
  const htmlSrc = read(path.join(repoRoot, 'ui/index.html'));
  const cssSrc = read(path.join(repoRoot, 'ui/style.css'));
  const engineSrc = read(path.join(repoRoot, 'src/Engine.cs'));
  const mainSrc = read(path.join(repoRoot, 'src/MainWindow.cs'));
  const sourcesSrc = read(path.join(repoRoot, 'src/Sources.cs'));
  const surfaceSrc = read(path.join(repoRoot, 'src/Surface.cs'));
  const overlaySrc = read(path.join(repoRoot, 'src/LyricOverlay.cs'));
  const builtin = read(path.join(repoRoot, 'assets/lyric/lyric-layer.js'));
  const template = read(path.join(repoRoot, 'assets/lyric/layer-template.js'));
  const guide = read(path.join(repoRoot, 'docs/lyric-renderer-guide.md'));

  const selectBody = appSrc.slice(appSrc.indexOf('function llmModelSelectHtml'), appSrc.indexOf('function llmFieldHtml'));
  check(selectBody.includes('id="llmModelSelect"') && selectBody.includes('name="llmModel"')
    && selectBody.includes('for="llmModelSelect"') && selectBody.includes('data-llm="model"')
    && selectBody.includes('var options = all.slice();')
    && selectBody.includes('options.indexOf(value) < 0') && selectBody.includes('selected disabled')
    && selectBody.includes('baseSelectSupported()'),
    'S1 模型格原生 select：label[for]/name/data-llm、选项=完整列表 slice（与当前值无关）、'
    + '当前值不在列表防御补一条、空值 disabled 占位、触发器按 CSS.supports 内嵌');
  check(/function baseSelectSupported\(\)[\s\S]{0,200}CSS\.supports\("appearance", "base-select"\)/.test(appSrc)
    && !/var baseSelectCache|cachedSupports/.test(appSrc),
    'S2 CSS.supports("appearance","base-select") 每次渲染时读（不是加载时缓存）',
    line(appSrc, /.*CSS\.supports\("appearance".*/));
  check(!fs.existsSync(path.join(repoRoot, 'ui/llm-models.js'))
    && !htmlSrc.includes('llm-models.js')
    && !/datalist|filterModels|refreshModelChoices|PenguinLlm|llmModelChoices/.test(appSrc)
    && !/LIMIT/.test(selectBody),
    'S3 ui/llm-models.js 退役零残留：无文件、无 script 标签、datalist/filterModels/LIMIT 零引用');
  check(/\.llm-model-select,\s*\n\.llm-model-select::picker\(select\)\s*\{\s*\n\s*appearance: base-select;/.test(cssSrc)
    && cssSrc.includes('::picker-icon') && cssSrc.includes('option::checkmark')
    && cssSrc.includes('.llm-model-select option:hover')
    && /::picker\(select\)\s*\{[\s\S]{0,220}box-shadow: var\(--shadow\)/.test(cssSrc)
    && /\.llm-select\s*\{[\s\S]{0,120}flex: 1 1 auto; min-width: 0;/.test(cssSrc),
    'S4 select 与 ::picker(select) 双 opt-in + picker-icon/checkmark/hover/picker 阴影 + flex 宽度约束');
  check(htmlSrc.includes('id="btnMotion"')
    && /id="btnMotion"[\s\S]{0,200}<\/div>\s*<\/header>/.test(htmlSrc)   // 头部工具区（所有视图共用），不是某个视图的局部
    && appSrc.includes('btn.textContent = label')
    && /on \? "暂停动画" : "播放动画"/.test(appSrc)
    && !/setAttribute\("aria-pressed"/.test(appSrc)
    && /#btnMotion\s*\{[\s\S]{0,160}min-block-size: 28px;[\s\S]{0,80}padding: 4px 10px;/.test(cssSrc),
    'S5 标题栏 #btnMotion 所有视图可见、文案 暂停动画/播放动画 切换、刻意不加 aria-pressed、'
    + 'min-block-size 28px + padding 目标尺寸');
  check(/UiMotion = config\.GetBool\("ui_motion", true\)/.test(engineSrc)
    && /public void SetUiMotion\(bool on\)[\s\S]{0,500}Config\.Set\("ui_motion", on\)[\s\S]{0,300}surface\.SetMotion\(on\)[\s\S]{0,120}_overlay\.SetMotion\(on\)/.test(engineSrc)
    && engineSrc.includes('Log.Write("ui: motion "')
    && /case "uiMotion":[\s\S]{0,200}_engine\.SetUiMotion\(motion\)[\s\S]{0,300}Toast\(/.test(mainSrc)
    && mainSrc.includes('settings["uiMotion"] = _engine.UiMotion'),
    'S6 ini ui_motion（默认 1，独立键）→ Engine.SetUiMotion 写 ini + 表面/置顶层扇出 + 日志；'
    + 'MainWindow setting 分发 + Toast + settings["uiMotion"] 推面板');
  check(/message\["motion"\] = Motion \? 1 : 0;/.test(sourcesSrc)
    && /message\["motion"\] = _motion \? 1 : 0;/.test(overlaySrc)
    && /public void SetMotion\(bool on\)[\s\S]{0,160}_content\.Motion = on;/.test(surfaceSrc)
    && /motion = " motion=" \+ Convert\.ToString/.test(sourcesSrc)
    && /if \(message\.TryGetValue\("motion", out rawMotion\) && rawMotion != null\)/.test(sourcesSrc),
    'S7 内核两处 PostClock 带 motion:0/1（WebWallpaper + LyricOverlayWindow）；drift 只在渲染器'
    + '带了 motion 才追加（只加不改，老渲染器无此字段）');
  const wpfGate = /protected static bool WpfMotionAllowed\(bool userSwitch\)[\s\S]{0,260}SystemParameters\.ClientAreaAnimation/.test(sourcesSrc);
  const onMotionCount = (sourcesSrc.match(/protected override void OnMotion\(bool on\)/g) || []).length;
  const videoBody = sourcesSrc.slice(sourcesSrc.indexOf('class VideoWallpaper'), sourcesSrc.indexOf('class BrokenWallpaper'));
  check(wpfGate && onMotionCount === 2 && !/Motion|WpfMotionAllowed/.test(videoBody),
    'S8 扩围（已批准）：ImageWallpaper 慢推 + GradientWallpaper 呼吸各挂 OnMotion 门'
    + '（ui_motion && SystemParameters.ClientAreaAnimation，同一 OS 设置）；VideoWallpaper 零门（内容非装饰）',
    'OnMotion overrides=' + onMotionCount);
  const cssCode = cssSrc.replace(/\/\*[\s\S]*?\*\//g, '');   // 注释里提到 animation:none 是说明文字，不算声明
  const motionBlock = cssCode.slice(cssCode.indexOf('@media (prefers-reduced-motion: no-preference)'));
  const cssHead = cssCode.slice(0, cssCode.indexOf('@media (prefers-reduced-motion: no-preference)'));
  check((motionBlock.match(/:root:not\(\.motion-off\)/g) || []).length >= 6
    && !/animation:\s*none/.test(cssCode) && !/animation-duration:\s*0\.01/.test(cssCode)
    && cssHead.includes('transition: background 0.15s, border-color 0.15s;')
    && cssHead.includes('transition: border-color 0.16s, box-shadow 0.16s;')
    && cssHead.includes('transition: opacity 0.2s;'),
    'S9 位移类动画全在 @media(no-preference) + :root:not(.motion-off) 门内（默认静态 opt-in）；'
    + '无事后 animation:none / 全局 0.01ms；色彩/边框/opacity 过渡在门外永远保留');
  for (const [name, src] of [['内置', builtin], ['模板', template]]) {
    check(/function motionOn\(\)\s*\{\s*\n\s*return motionIni && !\(motionQuery && motionQuery\.matches\);/.test(src)
      && /if \(typeof message\.motion === 'number' \|\| typeof message\.motion === 'boolean'\)/.test(src)
      && /motion: motionOn\(\) \? 1 : 0/.test(src)
      && src.includes('renderPulse: +lastRenderPulse.toFixed(4)')
      && src.includes("var VERSION = 'penguin.lyric/1'")
      && /if \(!motionOn\(\)\) return;/.test(src),
      'S10 ' + name + '渲染器：motionOn()=ini 轴 && !matchMedia（每帧实时读）、motion 可选摄入、'
      + 'ack/audio() 带 motion、audio() 带 renderPulse（门控后真画出去的脉冲）、粒子柱停画、契约不升版本');
  }
  check(guide.includes('| `motion` |') && guide.includes('renderPulse')
    && guide.includes('### 5.8') && guide.includes('ui_motion')
    && guide.includes('prefers-reduced-motion') && guide.includes('ClientAreaAnimation'),
    'S11 教程补齐契约新增字段：5.7 字段表 motion 行 + audio() 快照 motion/renderPulse + 5.8 两轴专节');
  for (const f of ['ui/app.js', 'ui/style.css', 'ui/index.html',
    'assets/lyric/lyric-layer.js', 'assets/lyric/layer-template.js', 'docs/lyric-renderer-guide.md']) {
    check(sha(path.join(repoRoot, f)) === sha(path.join(deploy, f)),
      'S12 部署副本与仓库一致：' + f + '（不一致先 build.cmd）',
      sha(path.join(repoRoot, f)).slice(0, 12) + ' / ' + sha(path.join(deploy, f)).slice(0, 12));
  }
  const llmHead = execFileSync('git', ['show', 'HEAD:core/llm.mjs'], { cwd: repoRoot, encoding: 'utf8' });
  check(read(path.join(repoRoot, 'core/llm.mjs')) === llmHead,
    'S13 core/llm.mjs 与 HEAD 逐字节一致（传输层本轮不碰）');
}

// ---------------------------------------------------------------- D 沙盒公共（headless Edge + CDP）
function cdpClient(wsUrl) {
  const ws = new WebSocket(wsUrl);
  let id = 0;
  const pending = new Map();
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString());
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
  });
  const opened = new Promise((resolve, reject) => {
    ws.addEventListener('open', resolve);
    ws.addEventListener('error', () => reject(new Error('CDP websocket 连不上')));
  });
  return {
    opened,
    send(method, params) {
      return new Promise((resolve) => {
        const mid = ++id;
        pending.set(mid, resolve);
        ws.send(JSON.stringify({ id: mid, method, params: params || {} }));
      });
    },
    close() { try { ws.close(); } catch (e) { } },
  };
}

const sandboxes = [];
async function launch(dir, pageFile, match) {
  if (!edge) throw new Fatal('找不到 Edge（设 PENGUIN_EDGE）');
  const profile = path.join(out, 'edge-profile-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7));
  const url = 'file:///' + path.join(dir, pageFile).replace(/\\/g, '/');
  const child = spawn(edge, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--mute-audio', '--allow-file-access-from-files',
    '--user-data-dir=' + profile, '--remote-debugging-port=0', '--window-size=1280,800',
    url,
  ], { stdio: 'ignore' });
  const sb = {
    child, profile, cdp: null,
    kill() { try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { } },
  };
  sandboxes.push(sb);
  try {
    let port = null;
    for (let i = 0; i < 60 && !port; i++) {
      await wait(250);
      const f = path.join(profile, 'DevToolsActivePort');
      if (fs.existsSync(f)) port = parseInt(read(f).split(/\r?\n/)[0], 10) || null;
    }
    if (!port) throw new Fatal(match + ': Edge 没开出 CDP 端口');
    let targets = [];
    for (let i = 0; i < 24; i++) {
      targets = await fetch('http://127.0.0.1:' + port + '/json/list').then((r) => r.json()).catch(() => []);
      if (targets.some((t) => t.type === 'page' && t.url.includes(match))) break;
      await wait(250);
    }
    const target = targets.find((t) => t.type === 'page' && t.url.includes(match));
    if (!target) throw new Fatal(match + ': 找不到沙盒页 target');
    sb.cdp = cdpClient(target.webSocketDebuggerUrl);
    await sb.cdp.opened;
    await sb.cdp.send('Runtime.enable');
    sb.evalJs = async (expression) => {
      const r = await sb.cdp.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (r.result && r.result.exceptionDetails)
        throw new Error('eval 异常: ' + JSON.stringify(r.result.exceptionDetails).slice(0, 220));
      return r.result && r.result.result ? r.result.result.value : undefined;
    };
    sb.until = async (expression, timeoutMs) => {
      const deadline = Date.now() + (timeoutMs || 15000);
      for (;;) {
        if (await sb.evalJs(expression)) return true;
        if (Date.now() > deadline) return false;
        await wait(150);
      }
    };
    return sb;
  } catch (error) { sb.kill(); throw error; }
}

// CDP 可信按键（Input.dispatchKeyEvent）——原生键盘行为只有可信事件才触发。
async function key(cdp, k) {
  const base = {
    key: k.key, code: k.code || '', windowsVirtualKeyCode: k.vk || 0,
    nativeVirtualKeyCode: k.vk || 0, modifiers: k.modifiers || 0,
  };
  const down = Object.assign({ type: 'keyDown' }, base);
  if (k.text !== undefined) { down.text = k.text; down.unmodifiedText = k.text; }
  await cdp.send('Input.dispatchKeyEvent', down);
  await cdp.send('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, base));
}
const VK = { ArrowDown: 40, ArrowUp: 38, Enter: 13, Escape: 27, Shift: 16, Alt: 18 };
async function typeText(cdp, text) {
  for (const ch of text) {
    const upper = ch.toUpperCase();
    const code = /[A-Z]/.test(upper) ? 'Key' + upper
      : /[0-9]/.test(ch) ? 'Digit' + ch
        : ch === '/' ? 'Slash' : ch === '-' ? 'Minus' : ch === '.' ? 'Period' : '';
    await key(cdp, { key: ch, code, vk: upper.charCodeAt(0), text: ch });
    await wait(45);   // typeahead 缓冲窗约 1s，45ms/字符稳稳落在同一串里
  }
}
async function setReducedMotion(cdp, value) {
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: value || '' }] });
}

// ---------------------------------------------------------------- D-面板沙盒
// 沙盒模型（假 state，首字母各异——typeahead 跳转可判定）：
const SANDBOX_MODELS = ['alpha/one', 'alpha/two', 'bravo/flash', 'charlie/plain', 'delta/other', 'echo/x'];
function panelState(uiMotion, posMs, model) {
  return {
    type: 'state', items: [], current: null, paused: false,
    playlist: { enabled: false, shuffle: false, interval: 600, ids: [] },
    settings: {
      fps: 30, clockHz: 30, musicTickMs: 250, pauseFullscreen: true, pauseMaximized: false,
      autostart: false, mediaKeys: true, lyrics: true, lyricTopmost: false, uiMotion: uiMotion,
      lyric: {
        layer: '', custom: false, exists: true, commandLine: null, template: false,
        ai: {
          active: 'magpie', providers: [{ id: 'magpie', name: 'Magpie 中转', keySet: false }],
          provider: { id: 'magpie', base: 'http://127.0.0.1:9/v1', model: model || '', models: SANDBOX_MODELS, keySet: false, keyRequired: false },
          hint: '', busy: false, status: '',
        },
        library: { entries: [] },
      },
    },
    status: { attached: true, surfaces: 1, render: '网页', error: '', title: null },
    folders: [], properties: { id: null, items: [], values: {} },
    lx: { folder: '', parked: '', scripts: [], core: true },
    music: {
      playing: true, paused: false, open: true, positionMs: posMs || 10000, durationMs: 120000,
      volume: 80, track: { id: 'click', name: '点击轨', singer: '本地' },
      queue: [{ id: 'click', name: '点击轨' }], index: 0, core: true, queueLabel: '',
    },
  };
}
const deliver = (sb, msg) => sb.evalJs('window.__deliver(' + JSON.stringify(msg) + '); true');
// 假内核回应：真程序里 llmModel 落盘后内核 SendState 重渲染整页（占位符随之消失）。
// 沙盒没有内核，这一步由 node 补上——测的仍是 app.js 自己的重渲染逻辑。
async function pushModel(sb, model) {
  await deliver(sb, panelState(true, 10000, model));
  await wait(300);
}

async function panelSandbox() {
  console.log('\n---- D-面板) 真 ui 三件 + chrome.webview 桩，CDP 可信按键/媒体模拟 ----');
  const dir = path.join(out, 'sandbox-panel');
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(root, 'm34-panel.html'), path.join(dir, 'm34-panel.html'));
  for (const f of ['index.html', 'app.js', 'style.css'])
    fs.copyFileSync(path.join(deploy, 'ui', f), path.join(dir, f));
  const sb = await launch(dir, 'm34-panel.html', 'm34-panel');
  try {
    if (!await sb.until('window.__loaded === true', 20000)) throw new Fatal('面板沙盒：真 index.html 没加载完');
    await sb.evalJs(`
      window.__sel = function () { return document.getElementById('llmModelSelect'); };
      window.__isOpen = function () { var el = window.__sel(); if (!el) return false;
        try { return el.matches(':open') || el.matches(':picker-open'); } catch (e) { return false; } };
      window.__info = function () {
        var el = window.__sel();
        var label = document.querySelector('label[for="llmModelSelect"]');
        var btn = document.getElementById('btnMotion');
        return {
          tag: el ? el.tagName : null, options: el ? el.querySelectorAll('option').length : -1,
          modelCount: el ? Array.prototype.filter.call(el.querySelectorAll('option'), function (o) { return o.value !== ''; }).length : -1,
          value: el ? el.value : null, name: el ? el.getAttribute('name') : null,
          dataLlm: el ? el.getAttribute('data-llm') : null, labelFor: !!label,
          trigger: el ? !!el.querySelector('button > selectedcontent') : false,
          note: (document.getElementById('llmModelNote') || {}).textContent || '',
          btnText: btn ? btn.textContent : null, btnAria: btn ? btn.getAttribute('aria-label') : null,
          btnPressed: btn ? btn.hasAttribute('aria-pressed') : null,
          motionOff: document.documentElement.classList.contains('motion-off'),
          errors: window.__errors.slice(),
        };
      };
      window.__effBg = function (el) {
        var chain = [];
        for (var n = el; n; n = n.parentElement) {
          var c = getComputedStyle(n).backgroundColor;
          var m = c.match(/rgba?\\(([^)]+)\\)/);
          if (m) { var p = m[1].split(',').map(parseFloat); var a = p.length > 3 ? p[3] : 1;
            if (a > 0) chain.push({ r: p[0], g: p[1], b: p[2], a: a }); if (a >= 1) break; }
        }
        var bg = { r: 255, g: 255, b: 255 };
        for (var i = chain.length - 1; i >= 0; i--) { var f = chain[i];
          bg = { r: f.r * f.a + bg.r * (1 - f.a), g: f.g * f.a + bg.g * (1 - f.a), b: f.b * f.a + bg.b * (1 - f.a) }; }
        return 'rgb(' + Math.round(bg.r) + ',' + Math.round(bg.g) + ',' + Math.round(bg.b) + ')';
      };
      true`);
    await deliver(sb, panelState(true));
    await sb.evalJs('document.querySelector(\'[data-view="settings"]\').click(); true');
    await wait(400);

    // P1 结构契约（原生化新判据，m33 改写登记的新增部分）
    let info = await sb.evalJs('window.__info()');
    check(info.errors.length === 0 && info.tag === 'SELECT' && info.modelCount === 6 && info.options === 7
      && info.labelFor && info.name === 'llmModel' && info.dataLlm === 'model'
      && info.trigger === true && info.note === '共 6 个模型' && info.value === '',
      'D-P1 真 select：SELECT/模型选项 6 条（另 1 条空值 disabled 占位，共 7）/label[for]/name=llmModel/'
      + 'data-llm=model/button>selectedcontent 触发器/小字「共 6 个模型」，boot 零报错',
      JSON.stringify(info).slice(0, 260));
    const placeholder = await sb.evalJs('(function(){ var o = window.__sel().querySelector("option"); return o.value === "" && o.disabled; })()');
    check(placeholder === true, 'D-P2 空值给 disabled 占位（选择模型）');

    // P3 可信按键：picker 开合（Alt+ArrowDown 开，Escape 关不改值）
    await sb.evalJs('window.__sel().focus(); true');
    await key(sb.cdp, { key: 'Shift', code: 'ShiftLeft', vk: VK.Shift });   // 键盘 modality，不动值
    await key(sb.cdp, { key: 'ArrowDown', code: 'ArrowDown', vk: VK.ArrowDown, modifiers: 1 });   // Alt+Down
    const opened = await sb.until('window.__isOpen()', 4000);
    check(opened, 'D-P3 CDP 可信 Alt+ArrowDown 打开原生 picker（:open 命中，top layer）');
    await key(sb.cdp, { key: 'Escape', code: 'Escape', vk: VK.Escape });
    await wait(300);
    info = await sb.evalJs('window.__info()');
    const closedNoChange = !await sb.evalJs('window.__isOpen()');
    check(closedNoChange && info.value === '' && info.modelCount === 6,
      'D-P4 Escape 关 picker：值不变、模型选项仍全 6 条（开合不折叠列表）',
      'open=' + !closedNoChange + ' value=' + info.value);

    // P5 键盘选择：开 → ArrowDown → Enter 提交（change 走 llmModel 落盘命令）。
    // 注意：Chromium base-select 按 Escape 关 picker 后焦点落回 body（浏览器原生行为），
    // 下一轮键盘操作前重新 focus——真用户也是点/Tab 回去再按。
    await sb.evalJs('window.__sel().focus(); true');
    const sentBefore = await sb.evalJs('window.__sent.length');
    await key(sb.cdp, { key: 'ArrowDown', code: 'ArrowDown', vk: VK.ArrowDown, modifiers: 1 });
    const opened2 = await sb.until('window.__isOpen()', 4000);
    await key(sb.cdp, { key: 'ArrowDown', code: 'ArrowDown', vk: VK.ArrowDown });
    await wait(150);
    await key(sb.cdp, { key: 'Enter', code: 'Enter', vk: VK.Enter });
    await wait(400);
    info = await sb.evalJs('window.__info()');
    const commits = await sb.evalJs('window.__sentSince(' + sentBefore + ').filter(function(m){ return m.cmd === "llmModel"; })');
    const picked = info.value;
    await pushModel(sb, picked);   // 假内核 SendState：选中后重渲染（占位符消失）
    info = await sb.evalJs('window.__info()');
    check(opened2 && !await sb.evalJs('window.__isOpen()') && SANDBOX_MODELS.includes(picked)
      && info.options === 6 && info.modelCount === 6 && commits.length >= 1
      && commits[commits.length - 1].model === picked,
      'D-P5 键盘选择：Alt+Down 开 → ArrowDown+Enter 选中即提交（cmd llmModel），内核 state 推回后'
      + '选项仍全 6 条、占位符消失（Bug1 等价强度新判据）',
      'value=' + picked + ' options=' + info.options + ' commits=' + JSON.stringify(commits));

    // P6 typeahead：closed select 直接打字跳转（多字符缓冲 accumulation 一并验）。
    // 每轮探针间隔 >1s：Chromium typeahead 缓冲窗约 1s，不等它重置会拼成 'ce' 匹配不到。
    await sb.evalJs('window.__sel().focus(); true');
    await typeText(sb.cdp, 'c');
    await wait(400);
    const ta1 = await sb.evalJs('window.__sel().value');
    await wait(1200);
    await sb.evalJs('window.__sel().focus(); true');
    await typeText(sb.cdp, 'e');
    await wait(400);
    const ta2 = await sb.evalJs('window.__sel().value');
    await wait(1200);
    await sb.evalJs('window.__sel().focus(); true');
    await typeText(sb.cdp, 'alpha/t');
    await wait(450);
    const ta3 = await sb.evalJs('window.__sel().value');
    const taCommits = await sb.evalJs('window.__sent.filter(function(m){ return m.cmd === "llmModel"; }).slice(-3).map(function(m){ return m.model; })');
    check(ta1 === 'charlie/plain' && ta2 === 'echo/x' && ta3 === 'alpha/two',
      'D-P6 原生 typeahead：单字符 c→charlie/plain、e→echo/x；多字符缓冲 alpha/t→alpha/two'
      + '（不是只认首字符 a→alpha/one）',
      'c=' + ta1 + ' e=' + ta2 + ' alpha/t=' + ta3 + ' commits=' + JSON.stringify(taCommits));
    await pushModel(sb, ta3);
    info = await sb.evalJs('window.__info()');
    check(info.options === 6 && info.modelCount === 6 && info.note === '共 6 个模型' && info.value === ta3,
      'D-P7 typeahead 换值后选项仍全 6 条、小字原样「共 6 个模型」（换值即提交，不用先清空）');

    // P8 OS 减弱轴（Emulation.setEmulatedMedia）：uiMotion 仍开，根类照样挂、按钮文案不变
    await setReducedMotion(sb.cdp, 'reduce');
    const osOff = await sb.until('document.documentElement.classList.contains("motion-off")', 4000);
    info = await sb.evalJs('window.__info()');
    check(osOff && info.btnText === '暂停动画' && info.btnPressed === false,
      'D-P8 OS 轴：prefers-reduced-motion=reduce → .motion-off 挂根（uiMotion 仍开，按钮文案仍'
      + '「暂停动画」——两条轴独立），无 aria-pressed');
    await setReducedMotion(sb.cdp, '');
    const osBack = await sb.until('!document.documentElement.classList.contains("motion-off")', 4000);
    check(osBack, 'D-P9 OS 轴恢复 no-preference → .motion-off 摘掉（matchMedia change 实时跟进）');

    // P10 用户轴：state.uiMotion=false → 根类 + 文案翻转；点按钮发 setting 命令
    await deliver(sb, panelState(false));
    await wait(300);
    info = await sb.evalJs('window.__info()');
    check(info.motionOff && info.btnText === '播放动画' && info.btnAria === '播放动画' && info.btnPressed === false,
      'D-P10 用户轴：uiMotion=false → .motion-off + 文案/aria-label「播放动画」（不加 aria-pressed）',
      JSON.stringify({ off: info.motionOff, text: info.btnText, aria: info.btnAria }));
    const sentBefore2 = await sb.evalJs('window.__sent.length');
    await sb.evalJs('document.getElementById("btnMotion").click(); true');
    await wait(200);
    const motionCmd = await sb.evalJs('window.__sentSince(' + sentBefore2 + ').filter(function(m){ return m.cmd === "setting" && m.key === "uiMotion"; })');
    check(motionCmd.length === 1 && motionCmd[0].value === true,
      'D-P11 点「播放动画」→ {cmd:setting, key:uiMotion, value:true}（ini 开关经内核，不是页面私改）',
      JSON.stringify(motionCmd));
    await deliver(sb, panelState(true));
    await wait(300);

    // P12 rAF 门控（music 视图）：开→连续插值；停→rAF 冻结但 tick 级位置照画
    await sb.evalJs('document.querySelector(\'[data-view="music"]\').click(); true');
    await deliver(sb, { type: 'musicTick', positionMs: 12000, playing: true, durationMs: 120000 });
    await wait(900);
    const raf1 = await sb.evalJs('window.__rafCount');
    await wait(700);
    const raf2 = await sb.evalJs('window.__rafCount');
    check(raf2 - raf1 > 10, 'D-P12 动效开：播放条 rAF 连续插值在跑（700ms 帧数增量 >10）',
      'delta=' + (raf2 - raf1));
    await deliver(sb, panelState(false, 12000));
    await wait(250);
    const raf3 = await sb.evalJs('window.__rafCount');
    await wait(800);
    const raf4 = await sb.evalJs('window.__rafCount');
    check(raf4 - raf3 <= 2, 'D-P13 动效停：rAF 插值循环不开（800ms 增量 ≤2，停在终态不留半截）',
      'delta=' + (raf4 - raf3));
    const fillBefore = await sb.evalJs('(document.getElementById("mFill")||{}).style ? document.getElementById("mFill").style.transform : ""');
    await deliver(sb, { type: 'musicTick', positionMs: 30000, playing: true, durationMs: 120000 });
    await wait(300);
    const fillAfter = await sb.evalJs('document.getElementById("mFill").style.transform');
    const nowText = await sb.evalJs('document.getElementById("mNow").textContent');
    check(fillBefore !== fillAfter && nowText === '0:30',
      'D-P14 动效停着位置退 tick 级：tick 到就画一次（scaleX 变了、时间 0:30）——必要信息不跟着停',
      fillBefore + ' -> ' + fillAfter + ' now=' + nowText);
    await setReducedMotion(sb.cdp, 'reduce');
    await deliver(sb, panelState(true, 30000));
    await wait(250);
    const raf5 = await sb.evalJs('window.__rafCount');
    await wait(800);
    const raf6 = await sb.evalJs('window.__rafCount');
    check(raf6 - raf5 <= 2, 'D-P15 OS 减弱轴同样停 rAF（uiMotion 开着也停——两条轴任何一条说停就停）',
      'delta=' + (raf6 - raf5));
    await setReducedMotion(sb.cdp, '');
    await wait(250);
    const raf7 = await sb.evalJs('window.__rafCount');
    await wait(700);
    const raf8 = await sb.evalJs('window.__rafCount');
    check(raf8 - raf7 > 10, 'D-P16 两轴都开回来 → rAF 恢复', 'delta=' + (raf8 - raf7));

    // P17 CSS.supports stub：运行时降级退系统下拉，不报错、契约不丢
    await sb.evalJs('document.querySelector(\'[data-view="settings"]\').click(); true');
    await wait(300);
    await sb.evalJs('window.__origSupports = CSS.supports.bind(CSS); CSS.supports = function () { return false; }; true');
    await deliver(sb, panelState(true));
    await wait(300);
    info = await sb.evalJs('window.__info()');
    check(info.trigger === false && info.tag === 'SELECT' && info.modelCount === 6 && info.errors.length === 0,
      'D-P17 CSS.supports stub=false：触发器不内嵌、退纯 select 系统下拉，模型 6 选项照在、零报错'
      + '（每次渲染时读，运行时降级立刻生效）',
      'trigger=' + info.trigger + ' models=' + info.modelCount + ' errors=' + info.errors.length);
    const degCommit = await sb.evalJs(`(function () {
      var el = window.__sel(); el.focus();
      el.value = 'delta/other';
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      var commits = window.__sent.filter(function (m) { return m.cmd === 'llmModel'; });
      var last = commits[commits.length - 1];
      return document.activeElement === el && last && last.model === 'delta/other';
    })()`);
    check(degCommit === true, 'D-P18 退化态可聚焦、换值即提交（键盘可达性不靠 base-select）');
    await sb.evalJs('CSS.supports = window.__origSupports; true');
    await deliver(sb, panelState(true));
    await wait(300);
    info = await sb.evalJs('window.__info()');
    check(info.trigger === true, 'D-P19 恢复 CSS.supports → 触发器回来（可逆，无缓存残留）');

    // P20 计算样式取证：目标尺寸 / 对比度 / 焦点环 / 色彩过渡仍在
    const metrics = await sb.evalJs(`(function () {
      var btn = document.getElementById('btnMotion');
      var el = window.__sel();
      var br = btn.getBoundingClientRect(), sr = el.getBoundingClientRect();
      var bs = getComputedStyle(btn), ss = getComputedStyle(el);
      var opt = el.querySelector('option:nth-child(2)');
      var os = getComputedStyle(opt);
      // --panel-2 是 hex，__contrast 只认 rgb()——挂个探针元素让浏览器解析成计算色
      var probe = document.createElement('div');
      probe.style.background = 'var(--panel-2)';
      document.body.appendChild(probe);
      var panel2 = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return {
        btnH: br.height, btnW: br.width, btnMinBlock: bs.minBlockSize,
        selH: sr.height,
        btnContrast: window.__contrast(bs.color, window.__effBg(btn)),
        selContrast: window.__contrast(ss.color, window.__effBg(el)),
        optContrast: window.__contrast(os.color, panel2),
        focusVisible: el.matches(':focus-visible'),
        outlineW: ss.outlineWidth, outlineStyle: ss.outlineStyle,
      };
    })()`);
    check(metrics.btnH >= 24 && metrics.btnW >= 24 && metrics.btnMinBlock === '28px' && metrics.selH >= 24,
      'D-P20 目标尺寸（WCAG 2.5.8 ≥24×24）：btnMotion ' + metrics.btnH.toFixed(1) + '×'
      + metrics.btnW.toFixed(1) + '（min-block-size 28px）、select 高 ' + metrics.selH.toFixed(1));
    check(metrics.btnContrast >= 4.5 && metrics.selContrast >= 4.5 && metrics.optContrast >= 4.5,
      'D-P21 文本对比 ≥4.5:1：按钮 ' + metrics.btnContrast.toFixed(2) + ' / select '
      + metrics.selContrast.toFixed(2) + ' / option-on-picker ' + metrics.optContrast.toFixed(2));
    check(metrics.focusVisible && metrics.outlineStyle !== 'none' && parseFloat(metrics.outlineW) >= 2,
      'D-P22 键盘焦点环：可信按键后 :focus-visible 命中，outline ' + metrics.outlineW + ' ' + metrics.outlineStyle);
    await deliver(sb, panelState(false));
    await wait(300);
    const trans = await sb.evalJs(`(function () {
      var btn = document.querySelector('.btn');
      var card = document.querySelector('.card');
      var toast = document.querySelector('.toast');
      var bs = getComputedStyle(btn);
      return {
        btn: bs.transitionProperty, btnDur: bs.transitionDuration,
        toast: toast ? getComputedStyle(toast).transitionProperty : '',
        card: card ? getComputedStyle(card).transitionProperty : '',
        motionOff: document.documentElement.classList.contains('motion-off'),
      };
    })()`);
    check(trans.motionOff && /background/.test(trans.btn) && /border-color/.test(trans.btn)
      && !/transform/.test(trans.btn) && /opacity/.test(trans.toast),
      'D-P23 动效停着色彩/边框/opacity 过渡仍在（.btn: ' + trans.btn + '；toast: ' + trans.toast
      + '），transform 不在——停的是位移不是颜色');
    await deliver(sb, panelState(true));
    info = await sb.evalJs('window.__info()');
    check(info.errors.length === 0, 'D-P24 面板沙盒全程零报错（error/unhandledrejection 全捕获）',
      JSON.stringify(info.errors));
  } finally {
    sb.kill();
    await wait(500);
  }
}

// ---------------------------------------------------------------- D-渲染器沙盒
async function rendererPhase(sb, ini, rm, ms) {
  await sb.evalJs('window.__motionIni = ' + (ini ? 1 : 0) + '; true');
  await setReducedMotion(sb.cdp, rm);
  await wait(ms || 1300);   // ack 周期 1s：等足一拍以上，lastAck 才是新轴状态下的回执
  return await sb.evalJs('window.__sampleSoon()');
}
async function rendererSandbox(tag, layerSrc) {
  const dir = path.join(out, 'sandbox-renderer', tag);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(root, 'm34-renderer.html'), path.join(dir, 'm34-renderer.html'));
  fs.copyFileSync(layerSrc, path.join(dir, 'layer.js'));
  const sb = await launch(dir, 'm34-renderer.html', 'm34-renderer');
  try {
    if (!await sb.until('window.__ready === true && !!window.penguinLyric', 20000))
      throw new Fatal(tag + ': 渲染器没就位');
    const lastAck = () => sb.evalJs('window.__acks.length ? window.__acks[window.__acks.length - 1] : null');
    const errors = () => sb.evalJs('window.__errors.slice()');

    const b1 = await rendererPhase(sb, 1, '', 1800);
    const a1 = await lastAck();
    check(b1.audio && b1.audio.mode === 'bands' && b1.audio.motion === 1 && b1.audio.renderPulse > 0
      && b1.strip > 500 && b1.text > 0 && a1 && a1.motion === 1 && (await errors()).length === 0,
      'D-R1[' + tag + '] 基线（两轴都开）：mode=bands、粒子柱在（strip=' + b1.strip + '）、'
      + 'renderPulse=' + (b1.audio && b1.audio.renderPulse) + '、ack motion=1',
      JSON.stringify({ strip: b1.strip, motion: b1.audio && b1.audio.motion, rp: b1.audio && b1.audio.renderPulse }));

    const b2 = await rendererPhase(sb, 0, '');
    const a2 = await lastAck();
    check(b2.strip === 0 && b2.audio.motion === 0 && b2.audio.renderPulse === 0
      && b2.text > 0 && b2.textSolid > 0 && a2.motion === 0,
      'D-R2[' + tag + '] ini 轴（motion=0）：粒子柱停（strip=0）、renderPulse=0、文字照常且已唱部分'
      + '全不透明（textSolid=' + b2.textSolid + '）、ack motion=0 进 drift',
      JSON.stringify({ strip: b2.strip, text: b2.text, solid: b2.textSolid, rp: b2.audio.renderPulse }));

    const b3 = await rendererPhase(sb, 1, '');
    check(b3.strip > 500 && b3.audio.motion === 1 && b3.audio.renderPulse > 0,
      'D-R3[' + tag + '] ini 轴恢复（motion=1）：粒子柱再现、脉冲回来（双向，不重启不重载）',
      'strip=' + b3.strip);

    const b4 = await rendererPhase(sb, 1, 'reduce');
    const a4 = await lastAck();
    check(b4.strip === 0 && b4.audio.motion === 0 && b4.audio.renderPulse === 0
      && b4.textSolid > 0 && a4.motion === 0,
      'D-R4[' + tag + '] OS 轴（prefers-reduced-motion=reduce，ini 仍 1）：同样停——两条轴各自独立生效',
      JSON.stringify({ strip: b4.strip, solid: b4.textSolid, ack: a4.motion }));
    const b4back = await rendererPhase(sb, 1, '');
    check(b4back.strip > 500 && b4back.audio.motion === 1,
      'D-R5[' + tag + '] OS 轴恢复：粒子柱再现（matchMedia 每帧实时读，CDP 媒体模拟立刻生效）');

    const b5a = await rendererPhase(sb, 0, 'reduce');
    const b5b = await rendererPhase(sb, 1, 'reduce');
    const b5c = await rendererPhase(sb, 1, '');
    check(b5a.audio.motion === 0 && b5b.audio.motion === 0 && b5b.strip === 0 && b5c.audio.motion === 1,
      'D-R6[' + tag + '] 两轴合成：都停=0；ini 开但 OS 仍减弱=0（任何一条说停就停）；都开=1',
      [b5a.audio.motion, b5b.audio.motion, b5c.audio.motion].join(','));

    // 换行终态：动效停着时投新行文档，新行必须直接以终态出现（无半截淡入）
    await sb.evalJs('window.__motionIni = 0; true');
    await wait(400);
    await sb.evalJs('window.__deliver({ type: "penguin-lyric", doc: window.__newLineDoc() }); true');
    await wait(600);
    const b6 = await sb.evalJs('window.__sampleSoon()');
    check(b6.textSolid > 50 && b6.strip === 0 && b6.audio.renderPulse === 0 && (await errors()).length === 0,
      'D-R7[' + tag + '] 换行终态：动效停着换行，新行已唱部分直接全不透明（textSolid=' + b6.textSolid
      + '，阈值 200 过半截淡入 alpha≈0.15–0.3 过不了）、粒子柱仍停、零报错');
    await sb.evalJs('window.__motionIni = 1; true');
  } finally {
    sb.kill();
    await wait(500);
  }
}
async function oldRendererSandbox() {
  const dir = path.join(out, 'sandbox-renderer', 'old');
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(root, 'm34-renderer.html'), path.join(dir, 'm34-renderer.html'));
  fs.copyFileSync(path.join(deploy, 'docs/samples/lyric-layer-minimal.js'), path.join(dir, 'layer.js'));
  const sb = await launch(dir, 'm34-renderer.html', 'm34-renderer');
  try {
    if (!await sb.until('window.__ready === true && !!window.penguinLyric', 20000))
      throw new Fatal('old: 渲染器没就位');
    await wait(1800);
    const r = await sb.evalJs(`(function () {
      var a = window.__acks.length ? window.__acks[window.__acks.length - 1] : null;
      return { errors: window.__errors.slice(), acks: window.__acks.length, ack: a,
        hasDoc: window.penguinLyric.hasDoc(), text: window.__textInk(8),
        audioApi: typeof window.penguinLyric.audio };
    })()`);
    check(r.errors.length === 0 && r.acks >= 1 && r.hasDoc && r.text > 0
      && /^penguin\.lyric\/1/.test(r.ack.version || ''),
      'D-R8[old] 老渲染器吃时钟 motion 字段零报错、ack 照旧、字照常画（只加不改）',
      'errors=' + r.errors.length + ' acks=' + r.acks + ' text=' + r.text);
    check(r.ack.motion === undefined && r.audioApi === 'undefined',
      'D-R9[old] 老渲染器 ack 不带 motion、无 audio()——内核 drift 不追加 motion=（可选字段语义）');
  } finally {
    sb.kill();
    await wait(500);
  }
}

// ---------------------------------------------------------------- R 真程序两跑
async function fakeServer(reply) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      seen.push({ method: req.method, url: req.url, body: text ? JSON.parse(text) : null });
      const answer = reply(seen[seen.length - 1]);
      res.writeHead(answer.status || 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(answer.json));
    });
  });
  const BAD_PORTS = new Set([1, 7, 9, 11, 13, 15, 17, 19, 20, 21, 22, 23, 25, 37, 42, 43, 53,
    69, 77, 79, 87, 95, 101, 102, 103, 104, 109, 110, 111, 113, 115, 117, 119, 123, 135, 137,
    139, 143, 161, 179, 389, 427, 465, 512, 513, 514, 515, 526, 530, 531, 532, 540, 548, 554,
    556, 563, 587, 601, 636, 989, 990, 993, 995, 1719, 1720, 1723, 2049, 3659, 4045, 5060,
    5061, 6000, 6566, 6665, 6666, 6667, 6668, 6669, 6697, 10080]);
  for (;;) {
    await new Promise((resolve, reject) => {
      server.once('error', reject);
      server.listen(0, '127.0.0.1', resolve);
    });
    if (!BAD_PORTS.has(server.address().port)) break;
    await new Promise((done) => server.close(done));
  }
  return {
    url: 'http://127.0.0.1:' + server.address().port,
    seen,
    close: () => new Promise((done) => server.close(done)),
  };
}

// 目录盾（lx/lyric/cache）：照 m22 的挪盘语义——整目录 rename 进 out/backup/，跑完 rename
// 放回；上轮崩在半路的备份先归位（冲突保留不删）。文件盾（ini/llm/db/baks）一律 lib 挪盘版。
const backup = path.join(out, 'backup');
function shieldDir(live, name) {
  const parked = path.join(backup, name);
  if (fs.existsSync(parked)) {
    fs.mkdirSync(live, { recursive: true });
    for (const n of fs.readdirSync(parked)) {
      if (!fs.existsSync(path.join(live, n))) fs.renameSync(path.join(parked, n), path.join(live, n));
      else console.log('note: 上轮备份冲突，保留 ' + path.join(parked, n) + '（不删，请人工核对）');
    }
    try { fs.rmdirSync(parked); } catch (e) { }
  }
  const existed = fs.existsSync(live);
  fs.mkdirSync(backup, { recursive: true });
  fs.mkdirSync(live, { recursive: true });
  fs.renameSync(live, parked);
  fs.mkdirSync(live, { recursive: true });
  return {
    restore() {
      for (const n of fs.readdirSync(live)) fs.rmSync(path.join(live, n), { recursive: true, force: true });
      if (existed) {
        for (const n of fs.readdirSync(parked)) fs.renameSync(path.join(parked, n), path.join(live, n));
        fs.rmSync(parked, { recursive: true, force: true });
      } else {
        fs.rmSync(parked, { recursive: true, force: true });
        try { fs.rmdirSync(live); } catch (e) { }
      }
    },
  };
}

const activeRuns = new Set();
async function run(tag, args, seconds) {
  const logFile = path.join(out, tag + '.log');
  fs.rmSync(logFile, { force: true });
  const child = spawn(exe, args.concat(['--no-tray', '--no-dialog', '--no-we-library', '--log', logFile]),
    { stdio: 'ignore' });
  activeRuns.add(child);
  console.log('  run ' + tag + ' (pid=' + child.pid + ', --seconds ' + seconds + ')...');
  await new Promise((resolve) => {
    let done = false;
    const finish = () => { if (!done) { done = true; resolve(); } };
    child.on('exit', finish);
    setTimeout(() => {
      if (!done) {
        console.log('note: ' + tag + ' 超时未退，taskkill 自己的 pid=' + child.pid);
        try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { }
      }
      finish();
    }, seconds * 1000 + 30000);
  });
  activeRuns.delete(child);
  await wait(1200);
  const log = read(logFile);
  if (/another instance is already running/.test(log))
    throw new Fatal('别的 penguin-wall 实例抢了互斥（用户开了程序？）——停止测试，请他托盘退出');
  return log;
}

const R_MODELS = ['vendor-a/model-one', 'vendor-a/model-two', 'vendor-b/flash-x',
  'vendor-b/flash-y', 'vendor-c/plain', 'vendor-d/other'];
const driftLines = (text) => text.match(/\d\d:\d\d:\d\d\.\d\d\d  music: page drift=[^\n]*/g) || [];
function driftMotionSeq(text) {
  const seq = [];
  for (const l of driftLines(text)) {
    const m = l.match(/motion=(\d)/);
    if (m) { const v = +m[1]; if (!seq.length || seq[seq.length - 1] !== v) seq.push(v); }
  }
  return seq;
}

const DRIVER_COMMON = `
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
  function setProvider(id) {
    var el = q('[data-llm="provider"]');
    if (!el) return false;
    el.value = id;
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  function noteText() { var el = q('.llm-note'); return el ? el.textContent : ''; }
  function modelNote() { var el = q('#llmModelNote'); return el ? el.textContent : ''; }
  function optionCount() { var el = q('#llmModelSelect'); return el ? el.querySelectorAll('option').length : -1; }
  function modelCount() {
    var el = q('#llmModelSelect');
    if (!el) return -1;
    return Array.prototype.filter.call(el.querySelectorAll('option'), function (o) { return o.value !== ''; }).length;
  }
  function selectModel(value) {
    var el = q('#llmModelSelect');
    if (!el) return false;
    el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
  }
  function motionState() {
    var btn = q('#btnMotion');
    return 'text=' + (btn ? btn.textContent : '?')
      + ' cls=' + (document.documentElement.classList.contains('motion-off') ? 1 : 0)
      + ' aria=' + (btn ? btn.getAttribute('aria-label') : '?')
      + ' pressed=' + (btn && btn.hasAttribute('aria-pressed') ? 1 : 0);
  }
  function click(sel) { var el = q(sel); if (!el || el.disabled) return false; el.click(); return true; }
  function openSettings() {
    var nav = q('[data-view="settings"]');
    if (nav && !q('.llm-fields')) nav.click();
    return !!q('.llm-fields');
  }
`;

async function realRuns() {
  console.log('\n---- R) 真程序两跑：假 6 模型 + 本地点击轨 + ui_motion 持久化 + drift 双向 ----');
  if (!fs.existsSync(ffmpeg)) throw new Fatal('找不到 ffmpeg（设 PENGUIN_FFMPEG）——点击轨造不出来');
  const wav = makeClickTrack(path.join(out, 'media'), 60);
  const wall = path.join(out, 'wall');
  fs.mkdirSync(wall, { recursive: true });
  fs.copyFileSync(path.join(root, 'm34-dark.html'), path.join(wall, 'm34-dark.html'));
  const pageWin = win(path.join(wall, 'm34-dark.html'));
  const wavWin = win(wav);
  console.log('fixture: ' + wav + ' (' + sizeOf(wav) + 'B, 60s 点击轨, ffmpeg 现造不入库); 壁纸 ' + pageWin);

  const server = await fakeServer((entry) => (/\/models$/.test(entry.url)
    ? { json: { object: 'list', data: R_MODELS.map((id) => ({ id })) } }
    : { status: 500, json: { error: { message: 'generation must not happen in m34' } } }));

  const drive1 = path.join(out, 'drive-r1.js');
  fs.writeFileSync(drive1, DRIVER_COMMON + `
  function refresh(attempt) {
    var n = noteText();
    if (n.indexOf('拿到 6') >= 0) {
      post('models note=' + n);
      setTimeout(function () {
        var el = q('#llmModelSelect');
        post('initial options=' + optionCount() + ' models=' + modelCount() + ' note=' + modelNote()
          + ' tag=' + (el ? el.tagName : '?') + ' value=' + (el ? el.value : '?'));
        // 选中一个完整 id（Bug1 等价强度）：内核 state 推回重渲染后必须仍全 6 条、占位符消失
        selectModel('vendor-b/flash-x');
        setTimeout(function () {
          post('selected options=' + optionCount() + ' models=' + modelCount() + ' note=' + modelNote()
            + ' value=' + (q('#llmModelSelect') || {}).value);
          motionSeq();
        }, 1500);
      }, 1200);
      return;
    }
    if (attempt >= 40) { post('models never arrived note=' + n); return; }
    click('[data-cmd="llmModels"]');
    setTimeout(function () { refresh(attempt + 1); }, 1500);
  }
  function motionSeq() {
    post('m0 ' + motionState());
    click('#btnMotion');                       // 暂停（ui_motion=0）
    setTimeout(function () {
      post('m1 ' + motionState());
      click('#btnMotion');                     // 恢复（ui_motion=1）
      setTimeout(function () {
        post('m2 ' + motionState());
        click('#btnMotion');                   // 再暂停收尾——给 R2 留持久化现场
        setTimeout(function () { post('m3 ' + motionState()); post('drive complete'); }, 6000);
      }, 6000);
    }, 6000);
  }
  setTimeout(function () {
    post('nav ' + openSettings());
    setTimeout(function () {
      post('provider ' + setProvider('magpie'));
      setTimeout(function () {
        post('base ' + setInput('base', ${JSON.stringify(server.url + '/v1')}));
        setTimeout(function () { refresh(0); }, 800);
      }, 800);
    }, 800);
  }, 2500);
})();
`, 'utf8');
  const drive2 = path.join(out, 'drive-r2.js');
  fs.writeFileSync(drive2, DRIVER_COMMON + `
  setTimeout(function () {
    post('boot ' + motionState());             // 重启后第一时间：记得暂停态吗？
    click('#btnMotion');                       // 恢复
    setTimeout(function () { post('after ' + motionState()); post('drive complete'); }, 8000);
  }, 5000);
})();
`, 'utf8');

  const ini = shieldIni();
  const llmShield = shieldLlm();
  const dbShield = shieldDb();
  const userBaks = shieldDataBaks(path.join(out, 'user-baks'));
  const lx = shieldDir(lxRoot, 'lx');
  const lyric = shieldDir(lyricRoot, 'lyric');
  const cache = shieldDir(dataDir + '/cache', 'cache');
  const writeIni = () => {
    const map = {
      lyrics: '1', lyric_layer: '', lyric_topmost: '0', media_keys: '0',
      pause_maximized: '0', pause_fullscreen: '0',
      clock_hz: '30', music_tick_ms: '250',
      folders: win(wall), ffmpeg_path: win(ffmpeg), audio_reactive: '1',
    };
    fs.writeFileSync(iniPath, Object.keys(map).map((k) => k + '=' + map[k]).join('\r\n') + '\r\n', 'utf8');
  };
  const MUSIC = ['--music', wavWin, '--music-volume', '0'];
  const PAGE = ['--file', pageWin];
  let r1Log = '', r2Log = '';
  try {
    // R1：模型 6 条 + 暂停→恢复→再暂停（drift 1→0→1→0），ini ui_motion=0 收尾
    writeIni();
    const shot1 = path.join(out, 'r1-motion.png');
    r1Log = await run('r1', PAGE.concat(MUSIC, ['--eval-file', drive1,
      '--ui-shot', win(shot1), '--ui-shot-at', '38', '--seconds', '42']), 42);
    check(/probe: nav true/.test(r1Log) && /probe: provider true/.test(r1Log)
      && /probe: models note=拿到 6 个模型/.test(r1Log),
      'R1-1 设置页打开、magpie 预设、假接口拿到 6 个模型（不打真网关）',
      line(r1Log, /probe: models note.*/));
    check(/probe: initial options=7 models=6 note=共 6 个模型 tag=SELECT value=/.test(r1Log),
      'R1-2 刷新后 select 模型全 6 条（空值另带 1 条 disabled 占位，共 7）+ 小字「共 6 个模型」+ 真 SELECT',
      line(r1Log, /probe: initial.*/));
    check(/probe: selected options=6 models=6 note=共 6 个模型 value=vendor-b\/flash-x/.test(r1Log),
      'R1-2b 选中完整 id 后仍全 6 条、占位符消失（Bug1 等价强度：选中不折叠列表）',
      line(r1Log, /probe: selected.*/));
    check(/probe: m0 text=暂停动画 cls=0 aria=暂停动画 pressed=0/.test(r1Log),
      'R1-3 初始态：按钮「暂停动画」、无 .motion-off、无 aria-pressed',
      line(r1Log, /probe: m0 .*/));
    check(/probe: m1 text=播放动画 cls=1 aria=播放动画 pressed=0/.test(r1Log),
      'R1-4 点一下→内核 SetUiMotion(false)→state 推回：文案「播放动画」+ .motion-off 挂根',
      line(r1Log, /probe: m1 .*/));
    check(/probe: m2 text=暂停动画 cls=0/.test(r1Log) && /probe: m3 text=播放动画 cls=1/.test(r1Log),
      'R1-5 再点恢复、再点暂停：文案/根类双向翻转（按钮不是摆设）',
      line(r1Log, /probe: m2 .*/) + ' | ' + line(r1Log, /probe: m3 .*/));
    const offCount = (r1Log.match(/ui: motion off \(ui_motion=0\)/g) || []).length;
    const onCount = (r1Log.match(/ui: motion on \(ui_motion=1\)/g) || []).length;
    check(offCount === 2 && onCount === 1,
      'R1-6 内核日志原文：ui: motion off (ui_motion=0) ×2 + on (ui_motion=1) ×1',
      'off=' + offCount + ' on=' + onCount);
    const seq1 = driftMotionSeq(r1Log);
    check(seq1.join(',') === '1,0,1,0',
      'R1-7 drift 日志 motion 双向传播：1→0→1→0（渲染器 ack 可选字段，内核只追加）',
      'seq=' + seq1.join(',') + ' 样例=' + line(r1Log, /music: page drift=[^\n]*motion=0[^\n]*/));
    check(/audio: ready file:[^\n]*@30fps/.test(r1Log)
      && /music: page drift=[^\n]*audio=bands/.test(r1Log),
      'R1-8 点击轨分析就绪、渲染器真在用音频（audio=bands）——motion 判据不是静态档空转',
      line(r1Log, /audio: ready[^\n]*/));
    const ini1 = read(iniPath);
    check(/^ui_motion=0$/m.test(ini1), 'R1-9 ini 落盘 ui_motion=0（Config.Set 真写，不是内存态）',
      line(ini1, /^ui_motion=.*/m));
    check(!/music: failed|audio: failed|tick handler failed|lyric: post failed/.test(r1Log)
      && /probe: drive complete/.test(r1Log),
      'R1-10 全程无 failed、驱动跑到底');
    check(fs.existsSync(shot1) && fs.statSync(shot1).size > 20000, 'R1-11 面板截图取证',
      fs.existsSync(shot1) ? Math.round(fs.statSync(shot1).size / 1024) + ' KB' : 'missing');
    const modelsCall = server.seen.find((one) => /\/models$/.test(one.url));
    check(!!modelsCall && !server.seen.some((one) => /\/chat\/completions$/.test(one.url)),
      'R1-12 只问了 /models，一条生成请求都没有（不烧 token）',
      server.seen.map((one) => one.url).join(','));

    // R2：不重写 ini——重启记得暂停态（持久化），点一下恢复（drift 0→1）
    r2Log = await run('r2', PAGE.concat(MUSIC, ['--eval-file', drive2, '--seconds', '20']), 20);
    check(/probe: boot text=播放动画 cls=1 aria=播放动画/.test(r2Log),
      'R2-1 重启记得：boot 即「播放动画」+ .motion-off（ini ui_motion=0 → Engine.UiMotion → state）',
      line(r2Log, /probe: boot .*/));
    check(/probe: after text=暂停动画 cls=0/.test(r2Log),
      'R2-2 点一下恢复：文案「暂停动画」、根类摘掉', line(r2Log, /probe: after .*/));
    const seq2 = driftMotionSeq(r2Log);
    check(seq2.join(',') === '0,1',
      'R2-3 drift 从 motion=0 起步（暂停态真传到了渲染器）→ 点击后 motion=1（恢复传播）',
      'seq=' + seq2.join(',') + ' 样例=' + line(r2Log, /music: page drift=[^\n]*motion=0[^\n]*/));
    check(/ui: motion on \(ui_motion=1\)/.test(r2Log) && /^ui_motion=1$/m.test(read(iniPath)),
      'R2-4 内核日志 on + ini ui_motion=1（恢复也落盘）', line(read(iniPath), /^ui_motion=.*/m));
    check(!/music: failed|audio: failed|tick handler failed|lyric: post failed/.test(r2Log)
      && /probe: drive complete/.test(r2Log),
      'R2-5 全程无 failed、驱动跑到底');
    const saved = fs.existsSync(jsonPath) ? JSON.parse(fs.readFileSync(jsonPath, 'utf8')) : null;
    const magpie = saved && saved.profiles && saved.profiles.magpie;
    check(!!magpie && Array.isArray(magpie.models) && magpie.models.length === 6
      && R_MODELS.every((m) => magpie.models.includes(m)),
      'R2-6 沙箱 llm.json magpie 档案存全 6 模型（测试写的是沙箱新库，用户档案盾外原样）',
      magpie && JSON.stringify(magpie.models));
  } finally {
    for (const child of activeRuns) {
      try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { }
    }
    await server.close();
    await wait(1500);
    for (let attempt = 0; attempt < 5; attempt++) {
      llmShield.restore();
      await wait(400);
      if (sha(jsonPath) === jsonHashBefore && sizeOf(keysPath) === keysBefore) break;
    }
    dbShield.restore();
    lx.restore();
    lyric.restore();
    cache.restore();
    ini.restore();
    userBaks.restore();
  }
}

// ---------------------------------------------------------------- 主流程
let fatalError = null;
try {
  staticChecks();
  if (dry) {
    console.log('\nDRY：静态定档完成，不起浏览器/真程序。');
  } else {
    await panelSandbox();
    console.log('\n---- D-渲染器) 假内核 30Hz 真频段，ini 轴 × OS 轴 × 像素终态 ----');
    await rendererSandbox('builtin', path.join(deploy, 'assets/lyric/lyric-layer.js'));
    await rendererSandbox('template', path.join(deploy, 'assets/lyric/layer-template.js'));
    await oldRendererSandbox();
    await realRuns();
  }
} catch (error) {
  if (error instanceof Fatal) { fatalError = error.message; console.log('\nFATAL ' + error.message); }
  else { fatalError = String(error && error.stack || error); console.log('\nERROR ' + fatalError); }
} finally {
  for (const sb of sandboxes) sb.kill();
  for (const child of activeRuns) {
    try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { }
  }
}

// 尽力清走本套自起的 Edge profile（crashpad 还握着就留着，out/ 已 gitignored；不碰用户浏览器）
await wait(1500);
for (const n of fs.readdirSync(out)) {
  if (n.startsWith('edge-profile-')) {
    try { fs.rmSync(path.join(out, n), { recursive: true, force: true }); } catch (e) { }
  }
}

// ---------------------------------------------------------------- Z 现场完整性
if (!dry) {
  console.log('\n---- Z) 现场完整性（用户数据零触碰） ----');
  const keysAfter = sizeOf(keysPath);
  check(keysBefore === 284 && keysAfter === 284, 'Z1 llm-keys.dat 未碰：284 → 284 字节（只 stat，不读内容）',
    keysBefore + ' -> ' + keysAfter);
  check(sha(jsonPath) === jsonHashBefore, 'Z2 用户 data\\llm.json 逐字节原样（active=magpie 双档案）',
    jsonHashBefore.slice(0, 12) + ' -> ' + sha(jsonPath).slice(0, 12));
  const iniNow = read(iniPath);
  check(sha(iniPath) === iniHashBefore
    && !/^(ui_motion|audio_reactive|clock_hz|music_tick_ms|lyric_topmost|folders)=/m.test(iniNow),
    'Z3 ini 逐字节还原，无 ui_motion/audio_reactive/clock_hz 等测试键',
    iniHashBefore.slice(0, 12) + ' -> ' + sha(iniPath).slice(0, 12));
  check(DB_FILES.every((f, i) => sha(f) === dbHashBefore[i]),
    'Z4 用户 core.db/-shm/-wal 逐字节还原（测试写的是沙箱新库）',
    DB_FILES.map((f, i) => (sha(f) === dbHashBefore[i] ? 'ok' : 'MISMATCH ' + f)).join(', '));
  const userSchemaAfter = userDbSchema();
  const tablesAfter = userSchemaAfter ? userSchemaAfter.tables : 0;
  check(userSchemaBefore && userSchemaAfter && userSchemaBefore.schema === userSchemaAfter.schema && tablesAfter === 9,
    'Z5 用户库 schema 逐条不变，9 张表完好（readOnly 查询）', 'tables=' + tablesAfter);
  const sameInventory = (a, b) => JSON.stringify(Object.keys(a).sort().map((k) => [k, a[k]]))
    === JSON.stringify(Object.keys(b).sort().map((k) => [k, b[k]]));
  const lyricAfter = inventory(lyricRoot);
  check(sameInventory(lyricBefore, lyricAfter) && Object.keys(lyricAfter).length === 6,
    'Z6 用户 lyric\\ 6 份原样（4 脚本 + library.json + .bak，size+mtime 全对）',
    Object.keys(lyricBefore).length + '->' + Object.keys(lyricAfter).length);
  check(sameInventory(lxBefore, inventory(lxRoot)), 'Z7 用户 lx\\ 原样');
  const baksNow = fs.existsSync(dataDir)
    ? fs.readdirSync(dataDir).filter((n) => /^penguin-wall\.ini\.bak-/.test(n)).sort() : [];
  check(JSON.stringify(baksNow) === JSON.stringify(baksBefore),
    'Z8 用户 ini 备份在位，测试迁移备份收走', baksNow.join(',') || '(无)');
  check(!userInstanceRunning(), 'Z9 无残留 penguin-wall.exe（自起进程 --seconds 自退）');
}

console.log('\n' + (fatalError ? 'ABORTED: ' + fatalError : (failures === 0 ? 'ALL PASS' : failures + ' FAILURE(S)'))
  + ' (' + (checks - failures) + '/' + checks + ')');
if (failed.length) { console.log('失败清单:'); for (const f of failed) console.log('  - ' + f); }
console.log('logs: ' + out);
process.exit(fatalError || failures > 0 ? 1 : 0);