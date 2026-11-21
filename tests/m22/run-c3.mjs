// M22 C3 · 渲染器用上音频 + 文档口径验收（C1 边车 39 条在 run.mjs、C2 内核+像素在 run-c2.mjs）。
//
// 手法：
//   S 静态定档：映射/门限照 v1 §5.6 与 M21（energy→呼吸/缩放 2.2%/1.6%、bands→8 粒子柱
//     高度/色相、beat→0.34s 衰减击打；平滑渲染器侧 0.18s）、四档降级与 audioPending 清零、
//     契约 penguin.lyric/1 不升版本、ack 可选 audioMode 进 drift 日志（只加不改）、
//     两份教程字段齐全、25Hz 旧口径已对齐、core/llm.mjs 一个字节没碰（M24 边界）。
//   D 沙盒真跑：headless Edge（CDP 实时驱动，不用虚拟时间）加载真渲染器文件，假内核按
//     七个阶段喂字段：bands（真频段）→ pause（同帧冻结）→ beat（只有 beat）→ pending
//     （audioPending）→ nofields（--no-audio/老内核）→ nodoc（静态）→ restore（恢复）。
//     每档采 audio() 快照 + canvas alpha 像素计数（渲染器 draw 之后的 rAF 里采），
//     四档降级逐档断言；rAF 回调耗时 p95 作性能代理判据（<2ms，v1 §6.1 预算的自动化代理；
//     v1 §5.8 的 CPU 增量 <5% 无可靠自动化口径，与 M25 F 一样如实不验证）。
//     老渲染器（docs/samples/lyric-layer-minimal.js）同跑：吃新字段不报错、契约照旧。
//   Z 现场完整性：沙盒不碰用户数据，仍核 llm-keys.dat=284、llm.json/ini 哈希、无残留进程。
//
// 真程序侧的降级链日志原文（分析就绪/软关/硬关/无 ffmpeg）与像素判据在 run-c2.mjs
// （F/K/J/L/P 组），本套不重复起真 exe。beat-only 与 static 两档内核不会主动产出
// （AddFields 要么全字段要么 audioPending），由沙盒喂合成时钟验证渲染器侧行为——如实标注。
//
// 前置：先 build.cmd（部署副本的渲染器必须与仓库一致，脚本会哈希核对）；Edge（headless）。
// 跑法：node tests/m22/run-c3.mjs   （约 1 分钟；产物在 tests/m22/out/，gitignored）
//       node tests/m22/run-c3.mjs --dry   （只静态检查，不起浏览器）
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import {
  deploy, iniPath, dataDir, llmKeysPath as llmKeys, llmJsonPath as jsonPath,
  suiteDir, outDir, sizeOf,
} from '../lib/env.mjs';

const root = suiteDir(import.meta.url);
const repoRoot = path.resolve(root, '..', '..');
const out = outDir(import.meta.url);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const read = (f) => (fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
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
const keysBefore = sizeOf(llmKeys);
const jsonHashBefore = sha(jsonPath);
const iniHashBefore = sha(iniPath);

// ---------------------------------------------------------------- S 静态定档
function staticChecks() {
  console.log('---- S) 静态定档：映射/门限/契约/文档口径 ----');
  const builtin = read(path.join(repoRoot, 'assets/lyric/lyric-layer.js'));
  const template = read(path.join(repoRoot, 'assets/lyric/layer-template.js'));
  const sources = read(path.join(repoRoot, 'src/Sources.cs'));
  const guide = read(path.join(repoRoot, 'docs/lyric-renderer-guide.md'));
  const wguide = read(path.join(repoRoot, 'docs/wallpaper-guide.md'));

  // 映射照 v1 §5.6：energy→呼吸/缩放、bands→8 粒子高度/色相；门限沿用 M21（不是自创）。
  const barsBody = (src) => {
    const i = src.indexOf('function drawAudioBars');
    return i < 0 ? '' : src.slice(i, src.indexOf('\n  }', i));
  };
  check(/audioPulse\(t\) : lineBeat\(line, t\)/.test(builtin)
    && /1 \+ 0\.022 \* pulse/.test(builtin) && /BEAT_DECAY = 0\.34/.test(builtin)
    && /BEAT_LINE_WEIGHT = 1\.0/.test(builtin) && /BEAT_WORD_WEIGHT = 0\.62/.test(builtin),
    'S1 内置映射与门限照 v1/M21：energy→呼吸（涨缩 2.2%）、beat→0.34s 衰减（权重 1.0/0.62），words 档退 lineBeat');
  check(/AUDIO_BAR_HUE0 = 190/.test(builtin) && /AUDIO_BAR_HUE_STEP = 16/.test(builtin)
    && /for \(var i = 0; i < 8; i\+\+\)/.test(barsBody(builtin))
    && !/shadowBlur|filter/.test(barsBody(builtin)),
    'S2 bands→8 粒子柱高度/色相（190°起每段+16°），只 fillRect 不开 shadowBlur/filter（v1 §5.6 映射 + §6.1 预算）');
  check(/AUDIO_SMOOTH = 0\.18/.test(builtin) && /1 - Math\.exp\(-Math\.min\(0\.1/.test(builtin)
    && /Math\.max\(audio\.energy, env\)/.test(builtin),
    'S3 平滑在渲染器侧（0.18s 时间常数），脉冲=max(能量, beat 包络) 与 M21 同量纲共用门限');
  check(/audioPulse\(t\) : lineBeat\(line, t\)/.test(template)
    && /1 \+ 0\.016 \* pulse/.test(template) && /BEAT_DECAY = 0\.34/.test(template)
    && /AUDIO_SMOOTH = 0\.18/.test(template) && /AUDIO_BAR_HUE0 = 190/.test(template)
    && !/shadowBlur|filter/.test(barsBody(template)),
    'S4 模板同一套映射（涨缩门限用模板自己的 1.6%），粒子柱同样零阴影');
  for (const [name, src] of [['内置', builtin], ['模板', template]]) {
    check(/var VERSION = 'penguin\.lyric\/1'/.test(src)
      && /audio: function \(\)/.test(src)
      && /if \(message\.audioPending\) \{ resetAudio\(\)/.test(src)
      && /audioMode: audio\.mode/.test(src),
      'S5 ' + name + '：契约 penguin.lyric/1 不升版本、audio() 只读快照、audioPending 先清零再退档、ack 带可选 audioMode');
  }
  check(/audioMode = " audio=" \+ Convert\.ToString/.test(sources)
    && /offset=\{9\}\{10\}\{11\}/.test(sources)
    && /if \(!lyricLive && !audioLive\) return;/.test(sources),
    'S6 内核 OnAck 只在渲染器带了 audioMode 才追加（只加不改）；SetClock 门仍是 C2 的「歌词 OR 订阅」');
  const fields = ['bands', 'energy', 'beat', 'audioIndex', 'audioPending', 'clockHz'];
  check(fields.every((f) => guide.includes(f))
    && /降级/.test(guide) && /性能预算/.test(guide) && /0\.34/.test(guide) && /2\.2%/.test(guide),
    'S7 歌词教程六字段齐全 + 降级链 + 性能预算 + 映射门限数值');
  check(fields.every((f) => wguide.includes(f))
    && /enableAudio/.test(wguide) && /penguin:audio/.test(wguide) && /penguin\.audio/.test(wguide)
    && /降级/.test(wguide) && /性能预算/.test(wguide),
    'S8 壁纸教程六字段齐全 + enableAudio()/penguin.audio/penguin:audio 订阅三件套 + 降级链 + 性能预算');
  const aligned = [
    'docs/lyric-renderer-guide.md', 'docs/wallpaper-guide.md',
    'assets/lyric/layer-template.js', 'docs/samples/lyric-layer-minimal.js', 'docs/samples/lyric-sandbox.html',
  ];
  const stale = aligned.filter((f) => /25 ?Hz|每秒 25 次|每 40 ?ms/.test(read(path.join(repoRoot, f))));
  check(stale.length === 0, 'S9 教程/模板/示例的「25 Hz / 40 ms」旧口径已对齐 clock_hz（llm.mjs 不在本轮范围）',
    stale.length ? '残留: ' + stale.join(', ') : '5 个文件全清');
  const llmHead = execFileSync('git', ['show', 'HEAD:core/llm.mjs'], { cwd: repoRoot, encoding: 'utf8' });
  check(read(path.join(repoRoot, 'core/llm.mjs')) === llmHead,
    'S10 core/llm.mjs 与 HEAD 逐字节一致（{{clockHz}} 注入仍归 M24，本轮不碰）');
  check(/export function makeEnergyTrack/.test(read(path.join(repoRoot, 'tests/lib/make-media.mjs')))
    && /P5 像素随能量变化/.test(read(path.join(root, 'run-c2.mjs')))
    && !/skip\('真程序④/.test(read(path.join(root, 'run-c2.mjs'))),
    'S11 像素判据已进 run-c2（P 组，原 SKIP 移除）；能量起伏轨现造器在 tests/lib');
  // 部署副本必须与仓库一致（assets 靠 build 拷贝）
  for (const f of ['assets/lyric/lyric-layer.js', 'assets/lyric/layer-template.js']) {
    check(sha(path.join(repoRoot, f)) === sha(path.join(deploy, f)),
      'S12 部署副本与仓库一致：' + f + '（不一致先 build.cmd）');
  }
}

// ---------------------------------------------------------------- D 沙盒（headless Edge + CDP）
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

async function sandboxRun(tag, layerSrc, layerName) {
  const dir = path.join(out, 'sandbox-c3', tag);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(path.join(root, 'm22-renderer.html'), path.join(dir, 'm22-renderer.html'));
  fs.copyFileSync(layerSrc, path.join(dir, layerName));
  // 每轮唯一目录：上一轮 Edge 的 crashpad 可能还握着旧 profile 的文件（EPERM），不删旧的
  const profile = path.join(out, 'edge-profile-' + tag + '-' + Date.now());
  const pageUrl = 'file:///' + path.join(dir, 'm22-renderer.html').replace(/\\/g, '/') + '?layer=' + layerName;
  const child = spawn(edge, [
    '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
    '--disable-extensions', '--mute-audio', '--allow-file-access-from-files',
    '--user-data-dir=' + profile, '--remote-debugging-port=0', '--window-size=1280,720',
    pageUrl,
  ], { stdio: 'ignore' });
  const kill = () => { try { execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' }); } catch (e) { } };
  try {
    // DevToolsActivePort 文件第一行是端口（--remote-debugging-port=0 时系统分配）
    let port = null;
    for (let i = 0; i < 60 && !port; i++) {
      await wait(250);
      const f = path.join(profile, 'DevToolsActivePort');
      if (fs.existsSync(f)) port = parseInt(read(f).split(/\r?\n/)[0], 10) || null;
    }
    if (!port) throw new Fatal(tag + ': Edge 没开出 CDP 端口');
    let targets = [];
    for (let i = 0; i < 20; i++) {
      targets = await fetch('http://127.0.0.1:' + port + '/json/list').then((r) => r.json()).catch(() => []);
      if (targets.some((t) => t.type === 'page' && t.url.includes('m22-renderer'))) break;
      await wait(250);
    }
    const target = targets.find((t) => t.type === 'page' && t.url.includes('m22-renderer'));
    if (!target) throw new Fatal(tag + ': 找不到沙盒页 target');
    const cdp = cdpClient(target.webSocketDebuggerUrl);
    await cdp.opened;
    await cdp.send('Runtime.enable');
    const evalJs = async (expression) => {
      const r = await cdp.send('Runtime.evaluate', { expression, returnByValue: true });
      return r.result && r.result.result ? r.result.result.value : undefined;
    };
    let title = '';
    const deadline = Date.now() + 60000;
    while (Date.now() < deadline) {
      title = await evalJs('document.title');
      if (title === 'M22-DONE') break;
      await wait(500);
    }
    if (title !== 'M22-DONE') throw new Fatal(tag + ': 沙盒 60s 没跑完（title=' + title + '）');
    const text = await evalJs("document.getElementById('m22-result').textContent");
    cdp.close();
    const result = JSON.parse(text);
    fs.writeFileSync(path.join(out, 'c3-sandbox-' + tag + '.json'), JSON.stringify(result, null, 2));
    return result;
  } finally {
    kill();
    await wait(600);
  }
}

function tierChecks(tag, r) {
  const p = r.phases;
  const near = (v, want, tol) => typeof v === 'number' && Math.abs(v - want) <= tol;
  check(r.errors.length === 0 && r.acks >= 5 && r.version === 'penguin.lyric/1' && r.audioApi === true,
    'D1[' + tag + '] 全程零报错、ack 照常、契约 penguin.lyric/1、audio() 快照在',
    'errors=' + r.errors.length + ' acks=' + r.acks + ' version=' + r.version);
  check(p.bands.mode === 'bands' && near(p.bands.energyLast, 220, 15) && p.bands.stripMax > 500
    && p.bands.pulseMax > 0.5 && p.bands.bandsLast && near(p.bands.bandsLast[0], 220, 15),
    'D2[' + tag + '] 档1 分析就绪：mode=bands、energy 收敛到 220±15、粒子柱出现、脉冲>0.5',
    JSON.stringify({ mode: p.bands.mode, e: p.bands.energyLast, strip: p.bands.stripMax, pulse: p.bands.pulseMax }));
  check(p.pause.energyMax - p.pause.energyMin <= 2
    && Math.abs(p.pause.stripLast - p.pause.stripFirst) <= 20
    && p.pause.indexFirst === p.pause.indexLast,
    'D3[' + tag + '] 暂停冻结：同帧下发时能量极差≤2、粒子柱像素不变、audioIndex 冻结',
    JSON.stringify({ eSpread: p.pause.energyMax - p.pause.energyMin, strip: [p.pause.stripFirst, p.pause.stripLast], ai: [p.pause.indexFirst, p.pause.indexLast] }));
  check(p.beat.mode === 'beat' && p.beat.stripMax === 0 && p.beat.pulseMax > 0.5 && p.beat.energyLast === 0,
    'D4[' + tag + '] 档2 只有 beat：mode=beat、节拍脉冲还在、粒子柱消失、energy=0',
    JSON.stringify({ mode: p.beat.mode, strip: p.beat.stripMax, pulse: p.beat.pulseMax }));
  check(p.pending.mode === 'words' && p.pending.pending === true && p.pending.energyLast === 0
    && p.pending.stripMax === 0 && p.pending.beatApiMax > 0.05,
    'D5[' + tag + '] 档3 audioPending：退词时间档、旧音频值清零、粒子柱不画、词脉冲>0（pending 期间不乱动）',
    JSON.stringify({ mode: p.pending.mode, e: p.pending.energyLast, strip: p.pending.stripMax, wordPulse: p.pending.beatApiMax }));
  check(p.nofields.mode === 'words' && p.nofields.pending === false && p.nofields.stripMax === 0
    && p.nofields.beatApiMax > 0.05,
    'D6[' + tag + '] 无音频字段（--no-audio/老内核）：词时间档、非 pending、词脉冲>0',
    JSON.stringify({ mode: p.nofields.mode, pending: p.nofields.pending, wordPulse: p.nofields.beatApiMax }));
  check(p.nodoc.mode === 'static' && p.nodoc.fullMax === 0,
    'D7[' + tag + '] 档4 静态：没有文档整帧全透明（mode=static）',
    JSON.stringify({ mode: p.nodoc.mode, fullMax: p.nodoc.fullMax }));
  check(p.restore.mode === 'bands' && p.restore.stripMax > 500,
    'D8[' + tag + '] 恢复：文档+真频段回来，档位升回 bands、粒子柱再现',
    JSON.stringify({ mode: p.restore.mode, strip: p.restore.stripMax }));
  check(r.raf.n > 100 && r.raf.p95 < 2,
    'D9[' + tag + '] 性能代理：rAF 回调（含 draw）p95 < 2ms（headless 实时测；v1 §5.8 CPU 增量<5% 无自动化口径，不验证）',
    JSON.stringify(r.raf));
  check(r.ackAudioMode === 'bands',
    'D10[' + tag + '] ack 的可选 audioMode 随阶段走（末阶段 restore=bands）', 'audioMode=' + r.ackAudioMode);
}

async function dynamicChecks() {
  console.log('\n---- D) 沙盒真跑：四档降级 / 暂停冻结 / 老渲染器（headless Edge + CDP） ----');
  if (!edge) throw new Fatal('找不到 Edge（设 PENGUIN_EDGE）');
  const jobs = [
    ['builtin', path.join(deploy, 'assets/lyric/lyric-layer.js'), 'lyric-layer.js'],
    ['template', path.join(deploy, 'assets/lyric/layer-template.js'), 'layer-template.js'],
  ];
  for (const [tag, src, name] of jobs) {
    const r = await sandboxRun(tag, src, name);
    console.log('  sandbox ' + tag + ': ' + JSON.stringify({
      version: r.version, errors: r.errors.length, acks: r.acks,
      modes: Object.keys(r.phases).map((k) => k + '=' + r.phases[k].mode).join(' '),
      rafP95: r.raf.p95,
    }));
    tierChecks(tag, r);
  }
  // 老渲染器对照：吃新字段不报错、契约照旧、没有 audio()（M21 之前的文件从部署样本取）
  const old = await sandboxRun('old', path.join(deploy, 'docs/samples/lyric-layer-minimal.js'), 'lyric-layer-minimal.js');
  console.log('  sandbox old: ' + JSON.stringify({ version: old.version, errors: old.errors.length, acks: old.acks, audioApi: old.audioApi }));
  check(old.errors.length === 0 && old.acks >= 5 && /^penguin\.lyric\/1/.test(old.version || '')
    && old.audioApi === false && old.ackAudioMode === undefined,
    'D11[old] 老渲染器吃 bands/energy/beat/audioIndex/audioPending 新字段零报错、ack 照旧、无 audio()（只加不改）',
    'errors=' + old.errors.length + ' acks=' + old.acks + ' version=' + old.version);
  check(old.phases.bands.fullMax > 0,
    'D12[old] 老渲染器画面照常（新字段不认识就忽略，字还在画）', 'fullMax=' + old.phases.bands.fullMax);
}

// ---------------------------------------------------------------- 主流程
let fatalError = null;
try {
  staticChecks();
  if (dry) {
    console.log('\nDRY：静态检查完成，不起浏览器。');
  } else {
    await dynamicChecks();
  }
} catch (error) {
  if (error instanceof Fatal) { fatalError = error.message; console.log('\nFATAL ' + error.message); }
  else { fatalError = String(error && error.stack || error); console.log('\nERROR ' + fatalError); }
}

// 尽力清走本套自起的 Edge profile（crashpad 还握着就留着，out/ 已 gitignored；不碰用户浏览器）
await wait(1500);
for (const n of fs.readdirSync(out)) {
  if (n.startsWith('edge-profile-')) {
    try { fs.rmSync(path.join(out, n), { recursive: true, force: true }); } catch (e) { }
  }
}

// ---------------------------------------------------------------- Z 现场完整性
console.log('\n---- Z) 现场完整性（沙盒不碰用户数据，仍核一遍） ----');
check(keysBefore === 284 && sizeOf(llmKeys) === 284, 'Z1 llm-keys.dat 未碰：284 → 284 字节（只 stat）', keysBefore + ' -> ' + sizeOf(llmKeys));
check(sha(jsonPath) === jsonHashBefore, 'Z2 用户 data\\llm.json 逐字节原样（active=magpie 双档案，H22）');
check(sha(iniPath) === iniHashBefore, 'Z3 ini 逐字节原样（沙盒不起真 exe，不写 ini）');
let residual = '';
try { residual = execFileSync('tasklist', ['/FI', 'IMAGENAME eq penguin-wall.exe', '/NH'], { encoding: 'utf8' }); } catch (e) { }
check(!/penguin-wall\.exe/i.test(residual), 'Z4 无残留 penguin-wall.exe（本套不起真 exe）');

console.log('\n' + (fatalError ? 'ABORTED: ' + fatalError : (failures === 0 ? 'ALL PASS' : failures + ' FAILURE(S)'))
  + ' (' + (checks - failures) + '/' + checks + ')');
if (failed.length) { console.log('失败清单:'); for (const f of failed) console.log('  - ' + f); }
console.log('logs: ' + out);
process.exit(fatalError || failures > 0 ? 1 : 0);