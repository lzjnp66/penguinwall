// M35 · UI 视觉语言与控件层重做验收（权威规格 docs/ui-tokens-v2.md，零真 LLM）。
//
// 取证方式 = DOM + 计算样式断言为主；截图只作人工目检证据（不设像素阈值）。
//   S 静态定档：ui_theme 读取/白名单/推送链、v2 token 块逐值、v1 冻结（git diff 纯增量）、
//     混色纪律（只 in oklab，禁 oklch L / in oklch）、无浅色主题分支、动效门不回退、部署哈希。
//   D 沙盒（headless Edge + CDP，真 ui 三件 + chrome.webview 桩）：六个视图逐个扫
//     字号六档（禁半像素）/圆角五值/阴影收口（卡片 none）/目标尺寸 ≥24；token 对比度实测表；
//     可信 Tab 焦点环（outline-style/width/offset≥2）；accent 运行时三态（过线原值/
//     不足 oklab 提亮/无画像回落）+ accent-ink 自动选；ui_theme=v1 根类与 token 计算值真回旧皮；
//     行高/tabular-nums/M34 两轴动效不回退；每视图截图（人工目检）。
//   R 真程序三跑（全 lib 挪盘盾，H31）：ini ui_theme=v1 / 缺省 v2 / 非法值回落 v2+warn，
//     日志原文 + 面板根类 + token 计算值三重取证。
//   Z 现场：keys 284、llm.json/ini(396B a50fb66e)/core.db* 逐字节、9 表、love 26 首、
//     lyric 4 脚本 mtime 11月15/17、thumbs 空、lx 原样、无残留进程、盾账清空。
//
// 前置：先 build.cmd（S 逐文件哈希核对部署与仓库一致）；Edge（headless，PENGUIN_EDGE 可覆盖）。
// 不需要网络/音源脚本/ffmpeg，不打真网关，零 token。
// 跑法：E:\nodejs\node.exe tests/m35/run.mjs        （约 2.5 分钟；产物在 tests/m35/out/）
//       E:\nodejs\node.exe tests/m35/run.mjs --dry  （只静态定档，不起浏览器/真程序）
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execSync, execFileSync } from 'node:child_process';
import { DatabaseSync } from 'node:sqlite';
import { shieldIni, shieldLlm, shieldDb, shieldDataBaks } from '../lib/ini.mjs';
import {
  deploy, exe, iniPath, dataDir, llmKeysPath as keysPath, llmJsonPath as jsonPath,
  lyricRoot, lxRoot, suiteDir, outDir, sizeOf,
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

// ---------------------------------------------------------------- 跑前核验：不杀用户进程（H31：核互斥只用 tasklist）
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

// ---------------------------------------------------------------- 现场快照（只 stat/哈希，不打印密钥内容）
const keysBefore = sizeOf(keysPath);
const jsonHashBefore = sha(jsonPath);
const iniHashBefore = sha(iniPath);
const iniSizeBefore = sizeOf(iniPath);
const DB_FILES = ['core.db', 'core.db-shm', 'core.db-wal'].map((n) => dataDir + '/' + n);
const dbHashBefore = DB_FILES.map(sha);
function userDbSnapshot() {
  if (!fs.existsSync(dataDir + '/core.db')) return null;
  const db = new DatabaseSync(dataDir + '/core.db', { readOnly: true });
  try {
    const rows = db.prepare("select name, sql from sqlite_master where type='table' order by name").all();
    let love = -1;
    try {
      const pl = db.prepare('select id, name, tracks from saved_playlist').all();
      const row = pl.find((r) => String(r.id).indexOf('love') >= 0 || String(r.name).indexOf('love') >= 0);
      if (row) love = JSON.parse(row.tracks).length;
    } catch (e) { }
    return { tables: rows.length, schema: rows.map((r) => r.name + '|' + r.sql).join('\n'), love };
  } finally { db.close(); }
}
const userBefore = userDbSnapshot();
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
const thumbsDir = path.join(lyricRoot, 'thumbs');
const thumbsBefore = fs.existsSync(thumbsDir) ? fs.readdirSync(thumbsDir) : [];
const baksBefore = fs.existsSync(dataDir)
  ? fs.readdirSync(dataDir).filter((n) => /^penguin-wall\.ini\.bak-/.test(n)).sort() : [];
console.log('scene: llm-keys.dat=' + keysBefore + 'B (只 stat), ini=' + iniSizeBefore + 'B '
  + iniHashBefore.slice(0, 12) + ', 用户库 ' + (userBefore ? userBefore.tables : 0) + ' 张表 love='
  + (userBefore ? userBefore.love : '?') + ', lyric ' + Object.keys(lyricBefore).length + ' 份, thumbs '
  + thumbsBefore.length + ' 份');

// ---------------------------------------------------------------- S 静态定档
function staticChecks() {
  console.log('---- S) 静态定档：ui_theme 链 / v2 token 逐值 / v1 冻结 / 混色纪律 / 动效门 / 部署哈希 ----');
  const appSrc = read(path.join(repoRoot, 'ui/app.js'));
  const htmlSrc = read(path.join(repoRoot, 'ui/index.html'));
  const cssSrc = read(path.join(repoRoot, 'ui/style.css'));
  const engineSrc = read(path.join(repoRoot, 'src/Engine.cs'));
  const mainSrc = read(path.join(repoRoot, 'src/MainWindow.cs'));

  check(/UiTheme = NormalizeUiTheme\(config\.Get\("ui_theme", "v2"\)\)/.test(engineSrc)
    && /private static string NormalizeUiTheme\(string raw\)[\s\S]{0,320}raw == "v1" \|\| raw == "v2"[\s\S]{0,200}Log\.Write\("ui: warn ui_theme=" \+ raw \+ " not in whitelist v1\/v2, falling back to v2"\)/.test(engineSrc)
    && engineSrc.includes('Log.Write("ui: theme=" + UiTheme)')
    && /public string UiTheme \{ get; private set; \}/.test(engineSrc),
    'S1 Engine：ini ui_theme 缺省 v2、白名单 v1/v2、非法 warn 回落（照 NormalizeClockHz 风格）+ boot 日志');
  check(mainSrc.includes('settings["uiTheme"] = _engine.UiTheme;'),
    'S2 MainWindow：settings["uiTheme"] 随 state 推面板（照 uiMotion 同路）');
  check(/function applyTheme\(\)[\s\S]{0,400}classList\.toggle\("theme-v1"[\s\S]{0,120}classList\.toggle\("theme-v2"[\s\S]{0,120}setAttribute\("data-theme"/.test(appSrc)
    && appSrc.includes('uiTheme: "v2"')
    && /applyMotion\(\);[^\n]*\n\s*applyTheme\(\);/.test(appSrc)
    && /function uiTheme\(\) \{ return S\.settings\.uiTheme === "v1" \? "v1" : "v2"; \}/.test(appSrc),
    'S3 app.js：applyTheme 根类 theme-v1/v2 + data-theme，缺省 v2，随 state 到达（老内核无字段=v2）');
  check(/color-mix\(in oklab, " \+ raw \+ ", white " \+ pct \+ "%\)/.test(appSrc)
    && /contrastOf\(rgb, ACCENT_INK1\) < 4\.5/.test(appSrc)
    && appSrc.includes('palette[1]')
    && /--accent-ink/.test(appSrc)
    && /accentEntry\(\)[\s\S]{0,160}lyricEntry\(library\.currentId\) \|\| aiEntryNow\(\)/.test(appSrc),
    'S4 accent 运行时：当前歌曲画像 palette[1]、对 ink-1 ≥4.5 门、不足 color-mix(in oklab, raw, white N%) 逐级提亮、accent-ink 自动选');
  const v2Block = cssSrc.slice(cssSrc.indexOf(':root.theme-v2 {'));
  check(v2Block.includes('--ink-0: #0d1014;') && v2Block.includes('--ink-1: #14181d;')
    && v2Block.includes('--ink-2: #1b2026;') && v2Block.includes('--ink-3: #232a31;')
    && v2Block.includes('--line: rgba(255, 255, 255, 0.10);')
    && v2Block.includes('--line-strong: rgba(255, 255, 255, 0.20);')
    && v2Block.includes('--text-hi: #f0f4f7;') && v2Block.includes('--text: #c2ccd4;')
    && v2Block.includes('--text-dim: #95a0aa;') && v2Block.includes('--text-faint: #8a949e;')
    && v2Block.includes('--danger: #ff8a8a;') && v2Block.includes('--warn: #e8c07a;')
    && v2Block.includes('--ok: #8fd6a8;') && v2Block.includes('--accent-fallback: #6f8fa8;')
    && v2Block.includes('--radius: 10px;')
    && /--sp-1: 4px;[\s\S]{0,120}--sp-6: 32px;/.test(v2Block)
    && v2Block.includes('--r-card: 10px;') && v2Block.includes('--r-ctl: 6px;') && v2Block.includes('--r-chip: 4px;'),
    'S5 v2 token 块逐值照 docs/ui-tokens-v2.md（墨阶 4/线 2/文字 4/状态 3/accent-fallback/圆角三档/间距六档）');
  // 纪律检查只看代码不看注释（注释里提到 oklch/prefers-color-scheme 是说明文字，不是声明）
  const cssCode = cssSrc.replace(/\/\*[\s\S]*?\*\//g, '');
  const appCode = appSrc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/[^\n]*$/gm, '');
  const htmlCode = htmlSrc.replace(/<!--[\s\S]*?-->/g, '');
  check(!/in oklch/.test(cssCode) && !/oklch\(from/.test(cssCode)
    && !/in oklch/.test(appCode) && !/oklch\(from/.test(appCode),
    'S6 混色纪律：全 ui 代码无 in oklch（Chromium bug 565837690 品红）、无 oklch(from …) 直接改 L');
  check(!/prefers-color-scheme/.test(cssCode) && !/prefers-color-scheme/.test(appCode)
    && !/prefers-color-scheme/.test(htmlCode),
    'S7 不做浅色主题：ui 三件代码零 prefers-color-scheme 分支');
  // v1 冻结证明：当前 style.css 必须以「M35 之前那份」为逐字节前缀（纯追加，零删改）。
  // 基线取法：找到引入 M35 标记的那个 commit 就用它的父提交；还没提交就用 HEAD。
  let base = 'HEAD';
  try {
    const intro = execFileSync('git', ['log', '-1', '--format=%H', '-S', 'M35 · v2 token 层', '--', 'ui/style.css'],
      { cwd: repoRoot, encoding: 'utf8' }).trim();
    if (intro) base = intro + '^';
  } catch (e) { }
  const v1Baseline = execFileSync('git', ['show', base + ':ui/style.css'], { cwd: repoRoot, encoding: 'utf8' });
  check(cssSrc.startsWith(v1Baseline) && cssSrc.includes('M35 · v2 token 层') && cssSrc.length > v1Baseline.length,
    'S8 v1 冻结：ui/style.css = M35 前基线逐字节前缀 + 纯追加 v2 层（零删改行）',
    'baseline=' + base + ' ' + v1Baseline.length + 'B -> ' + cssSrc.length + 'B');
  check(htmlSrc.includes('<html lang="zh-CN" class="theme-v2">'),
    'S9 index.html 缺省挂 theme-v2（state 到达前也是新皮）');
  const motionBlock = cssCode.slice(cssCode.indexOf('@media (prefers-reduced-motion: no-preference)'));
  check(/:root\.theme-v2:not\(\.motion-off\) \.dot\.on \{ animation: pulse-v2/.test(motionBlock)
    && !/animation:\s*none/.test(cssCode) && !/animation-duration:\s*0\.01/.test(cssCode)
    && htmlSrc.includes('id="btnMotion"')
    && /:root\.theme-v2 :focus-visible \{[\s\S]{0,120}outline: 2px solid var\(--text-hi\);[\s\S]{0,60}outline-offset: 2px;/.test(cssSrc),
    'S10 M34 动效门不回退：v2 脉冲只在 no-preference+:not(.motion-off) 内、无 animation:none/0.01ms、'
    + '可见暂停按钮仍在；v2 焦点 outline 2px + offset 2px（不用 box-shadow 环）');
  for (const f of ['ui/app.js', 'ui/style.css', 'ui/index.html']) {
    check(sha(path.join(repoRoot, f)) === sha(path.join(deploy, f)),
      'S11 部署副本与仓库一致：' + f + '（不一致先 build.cmd，H28）',
      sha(path.join(repoRoot, f)).slice(0, 12) + ' / ' + sha(path.join(deploy, f)).slice(0, 12));
  }
  check(sha(path.join(repoRoot, 'bin/penguin-wall.exe')) === sha(exe),
    'S12 部署 exe 与 bin 一致（H28）',
    sha(exe).slice(0, 12));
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
    '--user-data-dir=' + profile, '--remote-debugging-port=0', '--window-size=1360,860',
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
    sb.shot = async (name) => {
      const r = await sb.cdp.send('Page.captureScreenshot', { format: 'png' });
      const file = path.join(out, 'shots', name + '.png');
      fs.mkdirSync(path.dirname(file), { recursive: true });
      if (r.result && r.result.data) fs.writeFileSync(file, Buffer.from(r.result.data, 'base64'));
      return file;
    };
    return sb;
  } catch (error) { sb.kill(); throw error; }
}

async function key(cdp, k) {
  const base = {
    key: k.key, code: k.code || '', windowsVirtualKeyCode: k.vk || 0,
    nativeVirtualKeyCode: k.vk || 0, modifiers: k.modifiers || 0,
  };
  await cdp.send('Input.dispatchKeyEvent', Object.assign({ type: 'keyDown' }, base));
  await cdp.send('Input.dispatchKeyEvent', Object.assign({ type: 'keyUp' }, base));
}
async function setReducedMotion(cdp, value) {
  await cdp.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: value || '' }] });
}

// ---------------------------------------------------------------- D 沙盒状态（假内核）
function panelState(opts) {
  opts = opts || {};
  const items = [
    { id: 'C:\\demo\\极光雪原', title: '极光雪原', kind: 'web', kindLabel: '网页', ext: 'HTML', origin: '本地', w: 0, h: 0, size: 12.4, thumb: null, src: null, folder: 'C:\\demo' },
    { id: 'C:\\demo\\深海光带', title: '深海光带', kind: 'video', kindLabel: '视频', ext: 'MP4', origin: '本地', w: 1920, h: 1080, size: 80.2, thumb: null, src: null, folder: 'C:\\demo' },
    { id: 'C:\\demo\\雨窗城市', title: '雨窗城市', kind: 'image', kindLabel: '图片', ext: 'JPG', origin: '本地', w: 3840, h: 2160, size: 5.1, thumb: null, src: null, folder: 'C:\\demo' },
  ];
  const entries = [
    {
      id: 'lq_a', file: '燃.js', songTitle: '燃', source: 'ai', model: 'fake-model',
      trackKeys: ['wy:347230'], current: true, sha256: 'a'.repeat(64), scriptSha256: 'b'.repeat(64),
      size: 12000, updatedAt: 1763000000000, hint: '', contract: 'penguin.lyric/1',
      mood: {
        label: '燃', valence: 0.48, arousal: 0.72,
        palette: ['#10233f', opts.palette1 || '#f45a28', '#f2f7ff'],
        sections: [{ name: '主歌', start: 0, end: 30, intensity: 0.4 }, { name: '副歌', start: 30, end: 60, intensity: 0.8 }],
        motifs: [{ keyword: '火', visual: '粒子上扬' }], source: 'pass1', basis: '测试画像',
      },
      moodAt: 1763000000000,
    },
    {
      id: 'lq_b', file: '怅.js', songTitle: '怅', source: 'import', trackKeys: [],
      sha256: 'c'.repeat(64), scriptSha256: 'd'.repeat(64), size: 8000, updatedAt: 1763000000000,
      hint: '', contract: 'penguin.lyric/1',
    },
  ];
  if (opts.noMood) { delete entries[0].mood; delete entries[0].moodAt; entries[0].current = false; }
  return {
    type: 'state', items, current: items[0].id, paused: false,
    playlist: { enabled: true, shuffle: false, interval: 600, ids: [items[0].id] },
    settings: {
      fps: 30, clockHz: 30, musicTickMs: 250, pauseFullscreen: true, pauseMaximized: false,
      autostart: false, mediaKeys: true, lyrics: true, lyricTopmost: false,
      uiMotion: opts.uiMotion !== false, uiTheme: opts.uiTheme || 'v2',
      lyric: {
        layer: '', custom: false, exists: true, commandLine: null, template: false,
        ai: {
          active: 'magpie', providers: [{ id: 'magpie', name: 'Magpie 中转', keySet: false }],
          provider: { id: 'magpie', base: 'http://127.0.0.1:9/v1', model: '', models: ['alpha/one', 'bravo/two'], keySet: false, keyRequired: false },
          hint: '', busy: false, status: '',
        },
        library: {
          enabled: true, folder: 'E:\\penguin-wall2\\lyric', entries, defaultId: '',
          currentId: opts.currentId === undefined ? 'lq_a' : opts.currentId, matchedBy: 'bound',
        },
      },
    },
    status: { attached: true, surfaces: 1, render: '网页', error: '', title: null },
    folders: [{ path: 'C:\\demo', origin: '本地' }],
    properties: {
      id: items[0].id,
      items: [
        { key: 'hue', label: '色相', type: 'slider', min: 0, max: 360, step: 1, default: 200 },
        { key: 'stars', label: '星点', type: 'toggle', default: true },
        { key: 'mode', label: '模式', type: 'select', options: ['a', 'b'], default: 'a' },
        { key: 'note', label: '备注', type: 'text', default: 'x' },
      ],
      values: { hue: 200, stars: true, mode: 'a', note: 'x' },
    },
    lx: {
      folder: 'E:\\penguin-wall2\\lx', parked: '',
      scripts: [{ file: '星海音乐源.js', name: '星海音乐源', version: '2.3.19', enabled: true }],
      core: true,
    },
    music: {
      playing: true, paused: false, open: true, positionMs: 10000, durationMs: 120000,
      volume: 80, track: { id: 'wy:347230', name: '燃', singer: '测试歌手', durationMs: 120000 },
      queue: [
        { id: 'wy:347230', name: '燃', singer: '测试歌手', durationMs: 120000 },
        { id: 'wy:186016', name: '怅', singer: '测试歌手', durationMs: 200000 },
      ],
      index: 0, core: true, queueLabel: '测试队列',
    },
  };
}
const deliver = (sb, msg) => sb.evalJs('window.__deliver(' + JSON.stringify(msg) + '); true');
const LX_STATE = {
  type: 'lxState',
  loaded: [{ name: '星海音乐源', version: '2.3.19', alive: true, sources: { wy: {}, tx: {}, kg: {}, kw: {}, mg: {}, qs: {} } }],
  error: '',
};
const LYRIC_DOC = {
  type: 'lyricDoc',
  doc: {
    lines: [
      { start: 0, text: '第一句歌词', translation: 'line one' },
      { start: 8000, text: '第二句歌词', translation: 'line two' },
      { start: 16000, text: '第三句歌词', translation: '' },
    ],
  },
};

// 页内扫描器：字号六档 / 圆角五值 / 阴影收口 / 目标尺寸（可见元素逐个计算样式）。
const SWEEP_FN = `
window.__sweep = function () {
  var FONT_OK = { '12px': 1, '13px': 1, '14px': 1, '16px': 1, '20px': 1, '26px': 1 };
  var R_OK = { '10px': 1, '6px': 1, '4px': 1, '999px': 1, '50%': 1, '0px': 1 };
  var out = { fonts: [], radii: [], shadows: [], targets: [], n: 0 };
  function vis(el) {
    if (el.closest('[hidden]')) return false;
    var r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    var cs = getComputedStyle(el);
    return cs.visibility !== 'hidden' && cs.display !== 'none';
  }
  function hasText(el) {
    for (var i = 0; i < el.childNodes.length; i++) {
      var n = el.childNodes[i];
      if (n.nodeType === 3 && n.textContent.trim()) return true;
    }
    return false;
  }
  function name(el) {
    return el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') +
      (el.className && typeof el.className === 'string' ? '.' + el.className.trim().split(/\\s+/).join('.') : '');
  }
  var all = document.querySelectorAll('body *');
  for (var i = 0; i < all.length; i++) {
    var el = all[i];
    if (!vis(el)) continue;
    out.n++;
    var cs = getComputedStyle(el);
    if (hasText(el) && !FONT_OK[cs.fontSize]) out.fonts.push(name(el) + '=' + cs.fontSize);
    var corners = [cs.borderTopLeftRadius, cs.borderTopRightRadius, cs.borderBottomLeftRadius, cs.borderBottomRightRadius];
    for (var j = 0; j < corners.length; j++) {
      if (!R_OK[corners[j]]) { out.radii.push(name(el) + '=' + corners[j]); break; }
    }
    if (cs.boxShadow !== 'none' && el.id !== 'toast' && !el.closest('.toast'))
      out.shadows.push(name(el) + '=' + cs.boxShadow.slice(0, 60));
    if (el.matches('button,input,select,summary,.card,.mrow,.add-item,.lline,.bar,.now-title,.rail-status,.lyb-row,[data-view],[data-card],[data-pl-add]')) {
      var r = el.getBoundingClientRect();
      if (r.width < 24 || r.height < 24) out.targets.push(name(el) + '=' + r.width.toFixed(1) + 'x' + r.height.toFixed(1));
    }
  }
  return out;
};
true`;

async function panelSandbox() {
  console.log('\n---- D) 沙盒：真 ui 三件 + 桩，六视图计算样式扫描 + accent 三态 + v1 回滚 + 焦点/动效 ----');
  const dir = path.join(out, 'sandbox-panel');
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(root, 'm35-panel.html'), path.join(dir, 'm35-panel.html'));
  for (const f of ['index.html', 'app.js', 'style.css'])
    fs.copyFileSync(path.join(deploy, 'ui', f), path.join(dir, f));
  const sb = await launch(dir, 'm35-panel.html', 'm35-panel');
  try {
    if (!await sb.until('window.__loaded === true', 20000)) throw new Fatal('面板沙盒：真 index.html 没加载完');
    await sb.evalJs(SWEEP_FN);
    await deliver(sb, panelState());
    await deliver(sb, LX_STATE);
    await deliver(sb, LYRIC_DOC);
    await deliver(sb, { type: 'musicPlaylists', playlists: [{ id: 'list__name_love', name: '我的喜欢', count: 26 }] });
    await deliver(sb, { type: 'musicFavorites', tracks: [{ id: 'wy:347230', name: '燃', singer: '测试歌手' }] });
    await wait(400);

    // 六个视图逐个扫（结构不动，只换皮——每个视图的可见文本/圆角/阴影/目标都要收口）
    const views = ['library', 'playlist', 'music', 'player', 'lyrics', 'settings'];
    for (const v of views) {
      await sb.evalJs('document.querySelector(\'[data-view="' + v + '"]\').click(); true');
      await wait(350);
      if (v === 'lyrics') {
        // 手改画像表单与改名输入框也要进字阶/圆角/目标尺寸扫描
        await sb.evalJs('(function(){ var b = document.querySelector(\'[data-lyb="mood-edit"]\'); if (b) b.click(); return true; })()');
        await wait(250);
      }
      const s = await sb.evalJs('window.__sweep()');
      check(s.fonts.length === 0,
        'D-' + v + '-1 字号六档 {12,13,14,16,20,26} 且无半像素（' + s.n + ' 个可见元素）',
        s.fonts.slice(0, 6).join(', '));
      check(s.radii.length === 0,
        'D-' + v + '-2 圆角 ∈ {10px,6px,4px,999px,50%,0}',
        s.radii.slice(0, 6).join(', '));
      check(s.shadows.length === 0,
        'D-' + v + '-3 阴影收口：除 toast 外全部 box-shadow:none（卡片一律 none）',
        s.shadows.slice(0, 4).join(', '));
      check(s.targets.length === 0,
        'D-' + v + '-4 目标尺寸：button/input/select/summary/可点元素两维 ≥24',
        s.targets.slice(0, 6).join(', '));
      const shot = await sb.shot('v2-' + v);
      if (v === 'library') check(fs.existsSync(shot) && fs.statSync(shot).size > 10000,
        'D-shot 截图取证（人工目检，不设像素阈值）：v2-library', Math.round(fs.statSync(shot).size / 1024) + 'KB');
    }

    // token 对比度实测表（正文四档 × ink-1/ink-2；状态色；accent fallback；焦点环色）
    await sb.evalJs('document.querySelector(\'[data-view="settings"]\').click(); true');
    await wait(300);
    const contrast = await sb.evalJs(`(function () {
      var c = window.__color, k = window.__contrast;
      var inks = { 'ink-1': c('var(--ink-1)'), 'ink-2': c('var(--ink-2)') };
      var rows = {};
      ['--text-hi', '--text', '--text-dim', '--text-faint', '--danger', '--warn', '--ok', '--accent-fallback'].forEach(function (t) {
        rows[t] = { fg: c('var(' + t + ')'), ink1: k(c('var(' + t + ')'), inks['ink-1']), ink2: k(c('var(' + t + ')'), inks['ink-2']) };
      });
      var btn = document.querySelector('.btn');
      var sel = document.querySelector('select');
      var opt = document.querySelector('.llm-model-select option:nth-child(2)');
      var probe = document.createElement('div'); probe.style.background = 'var(--panel-2)';
      document.body.appendChild(probe); var panel2 = getComputedStyle(probe).backgroundColor; probe.remove();
      return {
        rows: rows, inks: inks,
        focusRing: k(c('var(--text-hi)'), inks['ink-1']),
        btn: k(getComputedStyle(btn).color, window.__effBg(btn)),
        select: sel ? k(getComputedStyle(sel).color, window.__effBg(sel)) : -1,
        option: opt ? k(getComputedStyle(opt).color, panel2) : -1,
      };
    })()`);
    let table = '';
    let tokenOk = true;
    for (const [t, r] of Object.entries(contrast.rows)) {
      table += t + ' ' + r.fg + ' ink1=' + r.ink1.toFixed(2) + ' ink2=' + r.ink2.toFixed(2) + '; ';
      const need = t.startsWith('--text') || t === '--danger' || t === '--warn' || t === '--ok' || t === '--accent-fallback' ? 4.5 : 3;
      if (r.ink1 < need || r.ink2 < need) tokenOk = false;
    }
    console.log('  对比度实测表: ' + table);
    check(tokenOk, 'D-C1 正文/状态 token 对 ink-1 与 ink-2 全 ≥4.5（实测表见上）');
    check(contrast.focusRing >= 3 && contrast.btn >= 4.5 && contrast.select >= 4.5 && contrast.option >= 4.5,
      'D-C2 焦点环色 ≥3、真实控件文本 ≥4.5（btn/select/option-on-picker）',
      'ring=' + contrast.focusRing.toFixed(2) + ' btn=' + contrast.btn.toFixed(2)
      + ' select=' + contrast.select.toFixed(2) + ' option=' + contrast.option.toFixed(2));

    // 行高 / tabular-nums（.times/.mrow .dur 只在音乐视图，先切过去再量）
    await sb.evalJs('document.querySelector(\'[data-view="music"]\').click(); true');
    await wait(300);
    const typo = await sb.evalJs(`(function () {
      function ratio(el) { var cs = getComputedStyle(el); return parseFloat(cs.lineHeight) / parseFloat(cs.fontSize); }
      var times = document.querySelector('.times');
      var dur = document.querySelector('.mrow .dur');
      var idx = document.querySelector('.mrow .idx');
      return {
        body: ratio(document.body),
        btn: ratio(document.querySelector('.btn')),
        h1: ratio(document.querySelector('.titles h1')),
        tabular: [times, dur, idx].map(function (el) { return el ? getComputedStyle(el).fontVariantNumeric : 'missing'; }),
      };
    })()`);
    check(Math.abs(typo.body - 1.6) <= 0.02 && Math.abs(typo.btn - 1.2) <= 0.02,
      'D-T1 行高：正文 1.6 / 单行控件 1.2（±0.02）', 'body=' + typo.body.toFixed(3) + ' btn=' + typo.btn.toFixed(3));
    check(typo.tabular.every((v) => v.indexOf('tabular-nums') >= 0),
      'D-T2 数字等宽：时间/时长/序号 font-variant-numeric=tabular-nums', typo.tabular.join(','));
    check(Math.abs(typo.h1 - 1.35) <= 0.02, 'D-T3 标题行高 1.35（±0.02）', typo.h1.toFixed(3));

    // 焦点：把顺序导航起点重置到文档头（body 临时 tabindex=-1 聚焦），可信 Tab 落到首个控件
    await sb.evalJs('document.body.tabIndex = -1; document.body.focus(); true');
    await key(sb.cdp, { key: 'Tab', code: 'Tab', vk: 9 });
    await wait(200);
    const focus = await sb.evalJs(`(function () {
      var el = document.activeElement;
      var cs = getComputedStyle(el);
      return { tag: el.tagName, cls: el.className, style: cs.outlineStyle, width: parseFloat(cs.outlineWidth),
        offset: parseFloat(cs.outlineOffset), visible: el.matches(':focus-visible') };
    })()`);
    check(focus.visible && focus.style !== 'none' && focus.width >= 2 && focus.offset >= 2,
      'D-F1 可信 Tab 首个控件：:focus-visible 命中，outline ' + focus.width + 'px ' + focus.style
      + ' offset ' + focus.offset + 'px（≥2，不用 box-shadow 环）',
      JSON.stringify(focus));

    // accent 三态：过线原值 / 不足 oklab 提亮 / 无画像回落
    const accentA = await sb.evalJs(`(function () {
      var root = document.documentElement;
      var acc = window.__color('var(--accent)');
      return { inline: root.style.getPropertyValue('--accent'), raw: root.style.getPropertyValue('--accent-raw'),
        ink: root.style.getPropertyValue('--accent-ink'), computed: acc,
        contrast: window.__contrast(acc, window.__color('var(--ink-1)')),
        inkContrast: window.__contrast(window.__color('var(--accent-ink)'), acc) };
    })()`);
    check(accentA.raw === '#f45a28' && accentA.inline === '#f45a28' && accentA.contrast >= 4.5
      && accentA.ink === '#0d1014' && accentA.inkContrast >= 4.5,
      'D-A1 accent=画像 palette[1] #f45a28 过线原值（对 ink-1 ' + accentA.contrast.toFixed(2)
      + '），accent-ink 自动选深墨（' + accentA.inkContrast.toFixed(2) + '）',
      JSON.stringify(accentA));
    await deliver(sb, panelState({ palette1: '#1f4f8f' }));
    await wait(300);
    const accentB = await sb.evalJs(`(function () {
      var root = document.documentElement;
      var acc = window.__color('var(--accent)');
      var p = window.__rgb(acc);
      return { inline: root.style.getPropertyValue('--accent'), computed: acc,
        contrast: window.__contrast(acc, window.__color('var(--ink-1)')),
        blueDominant: p.b > p.r, inkContrast: window.__contrast(window.__color('var(--accent-ink)'), acc) };
    })()`);
    check(/^color-mix\(in oklab, #1f4f8f, white \d+%\)$/.test(accentB.inline) && accentB.contrast >= 4.5
      && accentB.blueDominant && accentB.inkContrast >= 4.5,
      'D-A2 暗画像 #1f4f8f 不足 4.5 → color-mix(in oklab, …, white N%) 提亮到过线（'
      + accentB.contrast.toFixed(2) + '），色相仍是蓝（b>r，没出品红）',
      JSON.stringify(accentB));
    await deliver(sb, panelState({ currentId: '', noMood: true }));
    await wait(300);
    const accentC = await sb.evalJs(`(function () {
      var root = document.documentElement;
      var acc = window.__color('var(--accent)');
      return { inline: root.style.getPropertyValue('--accent'), computed: acc,
        contrast: window.__contrast(acc, window.__color('var(--ink-1)')) };
    })()`);
    check(accentC.inline === '' && accentC.computed === 'rgb(111, 143, 168)' && accentC.contrast >= 4.5,
      'D-A3 无画像回落 --accent-fallback #6f8fa8（对 ink-1 ' + accentC.contrast.toFixed(2) + '，不假装有情绪）',
      JSON.stringify(accentC));
    await deliver(sb, panelState());
    await sb.evalJs('document.querySelector(\'[data-view="library"]\').click(); true');   // .card 只在库视图
    await wait(300);

    // ui_theme=v1 回旧皮：根类 + token 计算值真的变成 v1 值（不是只换个类名）
    await deliver(sb, panelState({ uiTheme: 'v1' }));
    await wait(300);
    const v1 = await sb.evalJs(`(function () {
      var root = document.documentElement;
      var p = document.querySelector('.titles p');
      var card = document.querySelector('.card');
      return {
        cls1: root.classList.contains('theme-v1'), cls2: root.classList.contains('theme-v2'),
        attr: root.getAttribute('data-theme'),
        panel: window.__color('var(--panel)'), accent: window.__color('var(--accent)'),
        bg: window.__color('var(--bg)'), radius: getComputedStyle(card).borderTopLeftRadius,
        pFont: getComputedStyle(p).fontSize,
        accentInline: root.style.getPropertyValue('--accent'),
      };
    })()`);
    check(v1.cls1 && !v1.cls2 && v1.attr === 'v1'
      && v1.panel === 'rgb(19, 23, 32)' && v1.accent === 'rgb(69, 224, 192)' && v1.bg === 'rgb(11, 13, 18)'
      && v1.radius === '12px' && v1.pFont === '12.5px' && v1.accentInline === '',
      'D-V1 ui_theme=v1 真回旧皮：根类 theme-v1 + --panel=#131720/--accent=#45e0c0/--bg=#0b0d12、'
      + '卡片圆角 12px、半像素 12.5px 回来（v1 冻结值逐项命中）',
      JSON.stringify(v1));
    const shotV1 = await sb.shot('v1-library');
    check(fs.existsSync(shotV1) && fs.statSync(shotV1).size > 10000,
      'D-shot v1 旧皮截图（人工目检对照）', Math.round(fs.statSync(shotV1).size / 1024) + 'KB');
    await deliver(sb, panelState({ uiTheme: 'v2' }));
    await wait(300);
    const v2back = await sb.evalJs(`(function () {
      var root = document.documentElement;
      var card = document.querySelector('.card');
      var p = document.querySelector('.titles p');
      return { cls2: root.classList.contains('theme-v2'), attr: root.getAttribute('data-theme'),
        panel: window.__color('var(--panel)'), radius: getComputedStyle(card).borderTopLeftRadius,
        pFont: getComputedStyle(p).fontSize };
    })()`);
    check(v2back.cls2 && v2back.attr === 'v2' && v2back.panel === 'rgb(20, 24, 29)'
      && v2back.radius === '10px' && v2back.pFont === '12px',
      'D-V2 切回 v2：--panel=#14181d、卡片 10px、字号 12px（双向可逆）', JSON.stringify(v2back));
    await deliver(sb, panelState({ uiTheme: 'banana' }));
    await wait(300);
    const banana = await sb.evalJs('document.documentElement.classList.contains("theme-v2") && document.documentElement.getAttribute("data-theme")');
    check(banana === 'v2', 'D-V3 页面侧防御：非 v1 一律按 v2（内核白名单回落之外的第二道）', banana);
    await deliver(sb, panelState());
    await wait(300);

    // M34 动效两轴不回退（v2 皮之下）
    await deliver(sb, panelState({ uiMotion: false }));
    await wait(300);
    const motionOff = await sb.evalJs(`(function () {
      var btn = document.getElementById('btnMotion');
      var b = document.querySelector('.btn');
      var cs = getComputedStyle(b);
      return { off: document.documentElement.classList.contains('motion-off'), text: btn.textContent,
        trans: cs.transitionProperty, toast: getComputedStyle(document.getElementById('toast')).transitionProperty };
    })()`);
    check(motionOff.off && motionOff.text === '播放动画' && /background/.test(motionOff.trans)
      && /border-color/.test(motionOff.trans) && !/transform/.test(motionOff.trans)
      && /opacity/.test(motionOff.toast),
      'D-M1 用户轴：uiMotion=false → .motion-off + 按钮「播放动画」，色彩/边框/opacity 过渡保留、位移不在',
      JSON.stringify(motionOff));
    await setReducedMotion(sb.cdp, 'reduce');
    await deliver(sb, panelState());
    await wait(300);
    const osOff = await sb.evalJs('document.documentElement.classList.contains("motion-off") && document.getElementById("btnMotion").textContent');
    check(osOff === '暂停动画', 'D-M2 OS 轴：prefers-reduced-motion=reduce → .motion-off（uiMotion 仍开，按钮文案不变，两轴独立）', osOff);
    await setReducedMotion(sb.cdp, '');
    await wait(300);
    const osBack = await sb.evalJs('!document.documentElement.classList.contains("motion-off")');
    check(osBack, 'D-M3 OS 轴恢复 → .motion-off 摘掉');

    const errors = await sb.evalJs('window.__errors.slice()');
    check(errors.length === 0, 'D-E1 沙盒全程零报错（error/unhandledrejection 全捕获）', JSON.stringify(errors));
  } finally {
    sb.kill();
    await wait(500);
  }
}

// ---------------------------------------------------------------- R 真程序三跑（全盾，H31）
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

const DRIVE = `
(function () {
  var post = function (t) { window.chrome.webview.postMessage(JSON.stringify({ cmd: 'log', text: 'probe: ' + t })); };
  function color(expr) {
    var probe = document.createElement('div');
    probe.style.color = expr;
    document.body.appendChild(probe);
    var v = getComputedStyle(probe).color;
    probe.remove();
    return v;
  }
  function snap(tag) {
    var root = document.documentElement;
    var p = document.querySelector('.titles p');
    var card = document.querySelector('.card');
    post(tag + ' cls=' + (root.classList.contains('theme-v1') ? 'v1' : (root.classList.contains('theme-v2') ? 'v2' : '?'))
      + ' attr=' + root.getAttribute('data-theme')
      + ' panel=' + color('var(--panel)')
      + ' accent=' + color('var(--accent)')
      + ' bg=' + color('var(--bg)')
      + ' pfont=' + (p ? getComputedStyle(p).fontSize : '?')
      + ' card=' + (card ? getComputedStyle(card).borderTopLeftRadius : '?')
      + ' motion=' + (document.getElementById('btnMotion') ? document.getElementById('btnMotion').textContent : '?'));
  }
  setTimeout(function () { snap('boot'); }, 3000);
  setTimeout(function () { snap('late'); post('drive complete'); }, 9000);
})();
`;

async function realRuns() {
  console.log('\n---- R) 真程序三跑：ui_theme=v1 / 缺省 v2 / 非法回落（全 lib 挪盘盾，H31）----');
  const wall = path.join(out, 'wall');
  fs.mkdirSync(wall, { recursive: true });
  fs.writeFileSync(path.join(wall, 'm35-dark.html'),
    '<!doctype html><meta charset="utf-8"><title>m35 dark</title>'
    + '<body style="margin:0;background:#0d1014;height:100vh"></body>', 'utf8');
  const pageWin = win(path.join(wall, 'm35-dark.html'));
  const drive = path.join(out, 'drive-r.js');
  fs.writeFileSync(drive, DRIVE, 'utf8');

  const ini = shieldIni();
  const llmShield = shieldLlm();
  const dbShield = shieldDb();
  const userBaks = shieldDataBaks(path.join(out, 'user-baks'));
  const lx = shieldDir(lxRoot, 'lx');
  const lyric = shieldDir(lyricRoot, 'lyric');
  const cache = shieldDir(dataDir + '/cache', 'cache');
  const writeIni = (theme) => {
    const map = {
      lyrics: '1', lyric_layer: '', lyric_topmost: '0', media_keys: '0',
      pause_maximized: '0', pause_fullscreen: '0',
      window_width: '1360', window_height: '860',
      folders: win(wall),
    };
    if (theme !== null) map.ui_theme = theme;
    fs.writeFileSync(iniPath, Object.keys(map).map((k) => k + '=' + map[k]).join('\r\n') + '\r\n', 'utf8');
  };
  const PAGE = ['--file', pageWin, '--eval-file', drive];
  try {
    // R1：ui_theme=v1 → 旧皮（token 计算值逐项是 v1 冻结值）
    writeIni('v1');
    const shot1 = path.join(out, 'r1-v1.png');
    const r1 = await run('r1', PAGE.concat(['--ui-shot', win(shot1), '--ui-shot-at', '12', '--seconds', '15']), 15);
    check(/ui: theme=v1/.test(r1), 'R1-1 内核日志原文 ui: theme=v1', line(r1, /ui: theme=.*/));
    check(/probe: boot cls=v1 attr=v1 panel=rgb\(19, 23, 32\) accent=rgb\(69, 224, 192\) bg=rgb\(11, 13, 18\) pfont=12\.5px card=12px/.test(r1),
      'R1-2 真程序 v1 旧皮：根类 theme-v1 + --panel=#131720/--accent=#45e0c0/--bg=#0b0d12 + 12.5px/12px 冻结值',
      line(r1, /probe: boot .*/));
    check(/probe: drive complete/.test(r1) && !/tick handler failed|ui: send failed/.test(r1),
      'R1-3 驱动跑到底、无 failed');
    check(fs.existsSync(shot1) && fs.statSync(shot1).size > 20000, 'R1-4 v1 面板截图（人工目检）',
      fs.existsSync(shot1) ? Math.round(fs.statSync(shot1).size / 1024) + 'KB' : 'missing');

    // R2：ini 无 ui_theme → 缺省 v2（accent 无画像回落石板蓝）
    writeIni(null);
    const shot2 = path.join(out, 'r2-v2.png');
    const r2 = await run('r2', PAGE.concat(['--ui-shot', win(shot2), '--ui-shot-at', '12', '--seconds', '15']), 15);
    check(/ui: theme=v2/.test(r2) && !/ui: warn ui_theme/.test(r2),
      'R2-1 缺省 v2：日志 ui: theme=v2 且无 warn（键不存在不是非法值）', line(r2, /ui: theme=.*/));
    check(/probe: boot cls=v2 attr=v2 panel=rgb\(20, 24, 29\) accent=rgb\(111, 143, 168\) bg=rgb\(13, 16, 20\) pfont=12px card=10px/.test(r2),
      'R2-2 真程序 v2 新皮：--panel=#14181d/--bg=#0d1014、无画像 accent 回落 #6f8fa8、12px/10px',
      line(r2, /probe: boot .*/));
    check(/probe: drive complete/.test(r2) && fs.existsSync(shot2) && fs.statSync(shot2).size > 20000,
      'R2-3 驱动跑到底 + v2 面板截图（人工目检）',
      fs.existsSync(shot2) ? Math.round(fs.statSync(shot2).size / 1024) + 'KB' : 'missing');

    // R3：ui_theme=banana → warn 回落 v2
    writeIni('banana');
    const r3 = await run('r3', PAGE.concat(['--seconds', '15']), 15);
    check(/ui: warn ui_theme=banana not in whitelist v1\/v2, falling back to v2/.test(r3),
      'R3-1 非法值 warn 原文（点名被拒值与回落值）', line(r3, /ui: warn ui_theme=.*/));
    check(/ui: theme=v2/.test(r3)
      && /probe: boot cls=v2 attr=v2 panel=rgb\(20, 24, 29\)/.test(r3),
      'R3-2 回落后真是 v2：日志 theme=v2 + 根类 + token 计算值', line(r3, /probe: boot .*/));
    check(/probe: drive complete/.test(r3), 'R3-3 驱动跑到底');
  } finally {
    for (const child of activeRuns) {
      try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { }
    }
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

await wait(1500);
for (const n of fs.readdirSync(out)) {
  if (n.startsWith('edge-profile-')) {
    try { fs.rmSync(path.join(out, n), { recursive: true, force: true }); } catch (e) { }
  }
}

// ---------------------------------------------------------------- Z 现场完整性
if (!dry) {
  console.log('\n---- Z) 现场完整性（用户数据零触碰）----');
  const keysAfter = sizeOf(keysPath);
  check(keysBefore === 284 && keysAfter === 284, 'Z1 llm-keys.dat 未碰：284 → 284 字节（只 stat，不读内容）',
    keysBefore + ' -> ' + keysAfter);
  check(sha(jsonPath) === jsonHashBefore, 'Z2 用户 data\\llm.json 逐字节原样',
    jsonHashBefore.slice(0, 12) + ' -> ' + sha(jsonPath).slice(0, 12));
  const iniNow = read(iniPath);
  check(sha(iniPath) === iniHashBefore && sizeOf(iniPath) === iniSizeBefore && !/^ui_theme=/m.test(iniNow),
    'Z3 ini 逐字节还原（396B a50fb66e 基线），用户真 ini 无 ui_theme 测试键',
    iniSizeBefore + 'B ' + iniHashBefore.slice(0, 12) + ' -> ' + sizeOf(iniPath) + 'B ' + sha(iniPath).slice(0, 12));
  check(DB_FILES.every((f, i) => sha(f) === dbHashBefore[i]),
    'Z4 用户 core.db/-shm/-wal 逐字节还原（测试写的是沙箱新库）',
    DB_FILES.map((f, i) => (sha(f) === dbHashBefore[i] ? 'ok' : 'MISMATCH ' + f)).join(', '));
  const userAfter = userDbSnapshot();
  check(userBefore && userAfter && userBefore.schema === userAfter.schema && userAfter.tables === 9,
    'Z5 用户库 schema 逐条不变，9 张表完好（readOnly）', 'tables=' + (userAfter ? userAfter.tables : 0));
  check(userBefore && userAfter && userBefore.love === 26 && userAfter.love === 26,
    'Z6 歌单 list__name_love 26 首（saved_playlist.tracks JSON，readOnly）',
    (userBefore ? userBefore.love : '?') + ' -> ' + (userAfter ? userAfter.love : '?'));
  const sameInventory = (a, b) => JSON.stringify(Object.keys(a).sort().map((k) => [k, a[k]]))
    === JSON.stringify(Object.keys(b).sort().map((k) => [k, b[k]]));
  const lyricAfter = inventory(lyricRoot);
  const scripts = Object.keys(lyricAfter).filter((n) => /\.js$/.test(n));
  const scriptDates = scripts.map((n) => {
    const d = new Date(fs.statSync(path.join(lyricRoot, n)).mtimeMs);
    return (d.getMonth() + 1) + '/' + d.getDate();
  });
  check(sameInventory(lyricBefore, lyricAfter) && scripts.length === 4
    && scriptDates.every((d) => d === '11/15' || d === '11/17'),
    'Z7 用户 lyric\\ 原样：4 份原脚本 mtime 11月15/17 + library.json/.bak（size+mtime 全对）',
    scripts.length + ' 份 ' + scriptDates.join(','));
  const thumbsAfter = fs.existsSync(thumbsDir) ? fs.readdirSync(thumbsDir) : [];
  check(thumbsBefore.length === 0 && thumbsAfter.length === 0,
    'Z8 lyric\\thumbs\\ 保持空（测试没往用户库留缩略图）', thumbsBefore.length + ' -> ' + thumbsAfter.length);
  check(sameInventory(lxBefore, inventory(lxRoot)), 'Z9 用户 lx\\ 原样');
  const baksNow = fs.existsSync(dataDir)
    ? fs.readdirSync(dataDir).filter((n) => /^penguin-wall\.ini\.bak-/.test(n)).sort() : [];
  check(JSON.stringify(baksNow) === JSON.stringify(baksBefore),
    'Z10 用户 ini 备份在位，测试迁移备份收走', baksNow.join(',') || '(无)');
  check(!userInstanceRunning(), 'Z11 无残留 penguin-wall.exe（tasklist 核，自起进程 --seconds 自退）');
  const manifest = read(path.join(repoRoot, 'tests/out/shield-parked/manifest.json'));
  check(!manifest || JSON.parse(manifest).entries.length === 0, 'Z12 盾账清空（shield-parked manifest 无遗留）',
    manifest || '(empty)');
}

console.log('\n' + (fatalError ? 'ABORTED: ' + fatalError : (failures === 0 ? 'ALL PASS' : failures + ' FAILURE(S)'))
  + ' (' + (checks - failures) + '/' + checks + ')');
if (failed.length) { console.log('失败清单:'); for (const f of failed) console.log('  - ' + f); }
console.log('logs: ' + out);
process.exit(fatalError || failures ? 1 : 0);