# 歌词动画教程（自定义渲染器 · `penguin.lyric/1`）

歌词层不是「程序的某个皮肤」，而是**一段注入到壁纸页面里的普通 JS**。它自己建一层画面盖在页面最上面，内核只给它两样东西：**播放时钟**（频率 = ini `clock_hz`，默认 30 Hz，消息带 `clockHz` 字段）和**歌词文档**；M22 起时钟还可以搭车带**预分析的音频字段**（`bands/energy/beat/audioIndex`，见 5.7）。所以能画成什么样，基本只取决于你会不会画 canvas / DOM / WebGL。

- 想先跑起来：`docs/samples/lyric-sandbox.html` 打开就能看内置渲染器在动；
- 想抄一份能改的骨架：`docs/samples/lyric-layer-minimal.js`（比模板短一半，逐字弹跳）；
- 想抄一份「好看的成品」：`E:\penguin-wall2\assets\lyric\layer-template.js`（左下对齐 + 紫青扫光 + 翻译 + 行下进度条）。

---

## 1. 自由度：能到什么程度

### 1.1 能做的

歌词层是**同页、同 JS 上下文**注入的（`AddScriptToExecuteOnDocumentCreated`，在你的页面脚本之前执行），不是 iframe，也不是一个受限的「字幕控件」。也就是说：

- 可以画**满屏任意东西**：Canvas2D、WebGL、SVG、CSS 动画、DOM 元素、图片、视频帧、字体、滤镜、遮罩、混合模式。
- 可以做得比「一行字」大得多：整屏粒子、频谱环（M22 起有真频段数据可用，见 5.7；没有音频时也能用时间自己推假频谱）、镜头推拉、全屏背景大字、逐字弹跳/卡拉OK 波浪/跑马灯/歌词雨/3D 文字、把歌词当遮罩去切壁纸、按句切换整屏色调……
- 可以读壁纸自己的东西：`window.penguin`（参数）、页面 DOM、`localStorage`、同目录文件（`fetch`）。
- 可以同时开多层 canvas / 多个元素，自己管生命周期。

内置渲染器只是「满屏 canvas + 两行字 + 扫光」的最小样子；**它不是上限**。

### 1.2 做不到的（重要，先看这段）

| 想要 | 能不能 | 原因 |
|---|---|---|
| 拿到音频波形 / 麦克风 | ❌ | 壁纸页面是静音的（`--mute-audio`），声音在程序自己的 `MediaPlayer` 里，页面拿不到原始 PCM，也没有麦克风接口 |
| 拿到频谱 / 能量 / 鼓点 | ✅ M22 | **预分析**的真频段数据搭 `penguin-clock` 的车下发：`bands[8]`/`energy`/`beat`/`audioIndex`（见 5.7）。不是实时波形——歌开始播时边车用 ffmpeg 离线算一遍缓存起来，播放时按位置查表，seek/暂停天然对齐。没有 ffmpeg / 分析没就绪时退回词时间节拍（M21），再没有就静态 |
| 响应鼠标点击 | ⚠️ 默认不行 | 歌词层 `pointer-events:none`，不抢壁纸的点击；真鼠标只在页面把「弹窗/全屏」抬到图标层之上时才到页面（这套机制是给壁纸用的，别拿它当歌词交互） |
| 画到任务栏 / 桌面图标之上 | ❌ | 歌词层在壁纸窗口里，图标层在窗口之外。任务栏永远在最上 |
| 换一首歌时保留上一首的字做过渡 | ✅ | 文档会整份替换，但你可以把旧文档里的最后一两行留在自己的变量里继续画 |
| 一次覆盖多块屏幕 | ⚠️ | 每块屏幕各注入一份，互相不知道对方存在，没法让粒子从左边屏幕流到右边 |
| 依赖壁纸页面里的某个元素 | ⚠️ 小心 | 同一个渲染器会被注入到**任何**壁纸：一张图、一段 `<video>`、第三方工坊页面都可能有。别假设 `document.body` 里有什么，更别改别人的 DOM |

### 1.3 性能上的现实

满屏透明 canvas，1920×1080 在 125% 缩放下后备缓冲是 2400×1350。歌词场景的规矩：

- 一帧内**别 clear 整个屏幕再重绘所有东西**，除非内容真的满屏；能用局部 `clearRect` 就用局部的。
- 30 fps 对歌词足够（`if (t - last < 33) return;`）。
- 文字缓存：`ctx.measureText` 每帧对每个字调一次很贵，按行缓存宽度。
- `shadowBlur` / `filter` 只在关键字上开，不要整屏开。
- 想确认时间没跑偏，日志里看 `music: page drift=`（内核拿页面的回执和播放器比，±50 ms 内都算正常）。

---

## 2. 契约：必须保留的四件事

内核不关心你怎么画，只认这四条（缺一条就白屏或者日志会喊）：

1. **监听两条消息**：`penguin-clock`（播放位置，频率 = ini `clock_hz`，默认 30 Hz，消息带 `clockHz`；M22 起可选带音频字段，见 5.7；M34 起可选带 `motion`，见 5.8）和 `penguin-lyric`（整份文档，换歌/重挂载时重发）。来自 `window.chrome.webview` 的 `message` 事件。
2. **每秒回一条 `penguin-ack`**，至少带 `version` / `positionMs` / `seen`。内核拿它量「页面时间 vs 播放器时间」的漂移，也是判断「渲染器真的跑起来了」的唯一证据。可选字段 `audioMode`（5.7）与 `motion`（5.8）随 ack 上报，内核只在带了的时候追加进 drift 日志——只加不改，老渲染器不带也完全正常。
3. **暴露 `window.penguinLyric`**：`{ version, setDoc, setClock, position, hasDoc }`。
4. **`VERSION` 保持 `'penguin.lyric/1'`**。以后契约升级会换号，日志里 `lyric: page renderer <版本>` 会先把不匹配喊出来（现在只会记录，不阻断）。

最小骨架（40 行，能跑）：

```js
(function () {
  var VERSION = 'penguin.lyric/1';
  var clock = { pos: 0, at: 0, playing: false, seen: false };
  var doc = null;

  function now() { return performance.now(); }
  function position() {
    if (!clock.seen || !clock.playing) return clock.pos;
    return clock.pos + (now() - clock.at);
  }
  function setClock(m) { clock.pos = m.positionMs || 0; clock.at = now(); clock.playing = !!m.playing; clock.seen = true; }
  function setDoc(next) { doc = (next && next.lines && next.lines.length) ? next : null; }

  var canvas, ctx;
  function mount() {
    canvas = document.createElement('canvas');
    canvas.style.cssText = 'position:fixed;left:0;top:0;width:100%;height:100%;pointer-events:none;z-index:2147483000';
    document.body.appendChild(canvas);
    ctx = canvas.getContext('2d');
    size();
    addEventListener('resize', size);
    requestAnimationFrame(draw);
  }
  function size() {
    var dpr = devicePixelRatio || 1;
    canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  function draw() {
    requestAnimationFrame(draw);
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    if (!doc) return;
    var t = position() / 1000;                        // 秒
    var index = -1;
    for (var i = doc.lines.length - 1; i >= 0; i--) { if (t >= doc.lines[i].start) { index = i; break; } }
    if (index < 0) return;
    ctx.font = '700 48px "Microsoft YaHei", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#8fe6ff';
    ctx.fillText(doc.lines[index].text, innerWidth / 2, innerHeight * 0.8);
  }

  if (window.chrome && window.chrome.webview) {
    window.chrome.webview.addEventListener('message', function (e) {
      var m = e.data;
      if (m && m.type === 'penguin-clock') setClock(m);
      else if (m && m.type === 'penguin-lyric') setDoc(m.doc);
    });
  }
  setInterval(function () {
    if (!window.chrome || !window.chrome.webview) return;
    window.chrome.webview.postMessage(JSON.stringify({
      type: 'penguin-ack', version: VERSION, positionMs: position(), seen: clock.seen
    }));
  }, 1000);
  window.penguinLyric = { version: VERSION, setClock: setClock, setDoc: setDoc, position: position,
                          hasDoc: function () { return !!doc; } };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
})();
```

---

## 3. 文档长什么样

```json
{
  "schema": "lyra.lyric.v1",
  "offsetMs": 0,
  "lines": [
    {
      "text": "夜色在窗上慢慢流",
      "start": 12.34,
      "end": 16.10,
      "translation": "optional",
      "words": [
        { "text": "夜", "start": 12.34, "end": 12.61 },
        { "text": "色", "start": 12.61, "end": 12.90 }
      ]
    }
  ],
  "source": { "providerId": "wy", "format": "lrc", "wordByWord": false }
}
```

| 字段 | 单位 | 说明 |
|---|---|---|
| `lines[].start` / `end` | **秒** | 行的时间（时钟那边是**毫秒**，两边别弄混） |
| `lines[].words[]` | 秒 | **恒非空**。逐行歌词源（普通 LRC）是按字数合成出来的，逐字歌词源（增强 LRC / VTT / QQ 逐字）是平台给的 |
| `lines[].translation` | — | 有翻译才有这个字段 |
| `offsetMs` | 毫秒 | 全局偏移。判定用的时间是 `t + offsetMs/1000`，所以**正数 = 歌词整体提前** |
| `source.wordByWord` | — | 平台是否真的给了字级时间；`false` 时你的逐字动画其实是「按字数均摊」，别做得太花 |

想知道你自己那首歌解析成什么样，可以直接问边车（`data\core.json` 里有端口和 token）：

```powershell
# 例：http://127.0.0.1:3205/v1/lyric?token=…&source=wy&id=347230
curl "http://127.0.0.1:<port>/v1/lyric?token=<token>&source=wy&id=347230"
```

拿到的 JSON 就是渲染器收到的 `doc`（字段一模一样），存下来当固定素材调动画最方便。

---

## 4. 时钟：怎么用才不漂

- 内核按 ini **`clock_hz`**（默认 **30 Hz**，白名单 25/30/50/60，非法值 warn 回落 30）推一次 `{positionMs, playing, durationMs, clockHz}`（30 Hz 即约 33 ms 一条，暂停/拖动时也推；M34 起还可选带 `motion`，见 5.8）。**频率别写死**——读消息里的 `clockHz`，页面永远不猜。
- 你**不要**自己用 `setInterval` 累加时间——一暂停、一拖进度就全歪。正确做法：收到就记下 `pos` 和当时的 `performance.now()`，之后用 `pos + (now - at)` 插值（见骨架的 `position()`）。
- 页面卡住（比如满屏粒子掉帧）时插值会继续走，恢复后下一拍就被纠正——这就是这套设计的价值。
- 回执里的 `positionMs` 要和 `position()` 同源，内核才量得准。

---

## 5. 逐字进度、几个能直接改的动画

### 5.1 卡拉OK 扫光（内置渲染器）

算出「唱到第几个字」，把唱过的宽度当裁剪区，再画一遍带渐变/发光的字：

```js
var sung = 0;
for (var i = 0; i < line.words.length; i++) {
  var w = widths[i];
  if (t >= line.words[i].end) { sung += w; continue; }
  if (t > line.words[i].start) {
    sung += w * (t - line.words[i].start) / Math.max(0.001, line.words[i].end - line.words[i].start);
  }
  break;
}
ctx.save();
ctx.beginPath();
ctx.rect(left, baseY - size, sung, size * 2);
ctx.clip();
ctx.fillText(line.text, left, baseY);      // 只有左侧 sung 像素宽会被画出来
ctx.restore();
```

### 5.2 逐字弹跳（`docs/samples/lyric-layer-minimal.js`）

唱到的每个字在 220 ms 内做一次 `sin` 弹跳，弹完落回基线：

```js
var since = t - word.start;
var bounce = (t >= word.start) ? -Math.sin(Math.min(1, since / 0.22) * Math.PI) * size * 0.22 : 0;
ctx.fillText(word.text, x, baseY + bounce);
```

### 5.3 满屏关键词：把当前句放大到整屏

```js
// 背景大字（30% 透明度，整屏居中，随句子切换）
ctx.globalAlpha = 0.3;
ctx.font = '700 ' + Math.round(innerHeight * 0.42) + 'px "Microsoft YaHei", sans-serif';
ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
ctx.fillText(line.text, innerWidth / 2, innerHeight / 2);
ctx.globalAlpha = 1;
```

### 5.4 粒子 / 频谱环

思路：把每句的 `words[].start` 当节拍点，在节拍瞬间注入能量（比如每次换行 `energy = 1`），然后每帧 `energy *= 0.94` 衰减，用 `energy` 去驱动半径/粒子速度。这就是下面 5.6 的节拍层——**没有音频分析时的兜底**，「跟着句子呼吸」的效果在桌面上几乎看不出区别。M22 起有真频段可用（5.7）：`bands[8]` 直接驱动 8 个粒子的高度/色相，`energy` 驱动呼吸，比从词时间推出来的更贴音乐。

### 5.5 用 DOM + CSS 而不是 canvas

完全合法：建一个 `position:fixed` 的容器，句子里每个字一个 `<span>`，用 `transform` / `filter` / CSS 动画做效果，`opacity` 按唱到的比例算。适合做「歌词像弹幕飘过」「整屏文字排版」这类。注意 `pointer-events:none` 和 `z-index` 一样要自己设。

### 5.6 节拍层：只靠词时间也能动（M21）

不需要麦克风、不需要分析音频，`words[].start` 本身就是一张鼓点表——每个字开始唱的那一刻算一记击打：

```js
var BEAT_DECAY = 0.34;   // 秒：中文一句里相邻字大概这个间隔

function lineBeat(line, t) {
  var startedAt = -1, weight = 0;
  for (var i = 0; i < line.words.length; i++) {
    if (line.words[i].start > t) break;
    startedAt = line.words[i].start;
    weight = 0.62;                                   // 句中每个字
  }
  if (line.start <= t && (startedAt < 0 || line.start >= startedAt)) {
    startedAt = line.start; weight = 1;              // 行首最重
  }
  return startedAt < 0 ? 0 : weight * Math.exp(-(t - startedAt) / BEAT_DECAY);
}
```

得到的是 0..1 的脉冲：行首 1.0，然后按 0.34 秒的常数衰减，下一个字开始再抬起来。拿它去驱动字号、阴影、光晕、粒子速度都行，**别做成硬切**——衰减曲线才是"有节奏"和"在闪"的区别。

内置渲染器 `assets/lyric/lyric-layer.js` 和参考模板 `assets/lyric/layer-template.js` 都自带这一层，映射是：

| 脉冲 | 内置桌面歌词 | 模板（AI 起步用） |
|---|---|---|
| 当前句 | 涨缩 2.2%，字变亮一档 | 涨缩 1.6% |
| 阴影 | `shadowBlur` 0.4 → 1.0 × 字号 | 0.3 → 0.85 × 字号 |
| 扩散 | 句下一团 120 ms 淡出的青色光晕 | 行下进度条随字长高、变亮 |

两个文件都把脉冲开出来了，自己的渲染器也能读：

```js
var pulse = window.penguinLyric.beat();       // 当前时刻的 0..1
var at    = window.penguinLyric.beat(12.75);  // 第 12.75 秒的 0..1
```

**真音频已经来了（M22）**：`penguin-clock` 现在可选带 `bands`（8 段 0–255）、`energy`、`beat`、`audioIndex`，没就绪时带 `audioPending:true`。渲染器先看有没有这些字段，有就用真的，没有就退回上面的词时间节拍——**永远不要假设字段一定存在**，那台机器可能没装 ffmpeg。字段语义、默认映射与门限、降级链、性能预算见下一节 5.7。

### 5.7 音频字段（M22）：语义、映射、降级链、性能预算

**数据从哪来**：页面仍然静音，声音在程序自己的播放器里。歌开始播时边车（`core/audio.mjs`）用 ffmpeg 把**同一份音频字节**解成 8 kHz 单声道，8 个 biquad 带通逐帧算 RMS→dB→0–255，结果缓存进 `core.db` 的 `audio_analysis` 表；内核（`src/Audio.cs`）按播放位置查表，把当前帧**搭 `penguin-clock` 的车**下发。不新增消息类型、不新增定时器，`penguin.lyric/1` 契约不升版本——所有音频字段都是可选加字段，老渲染器不认识就忽略。

**字段表**（都在 `penguin-clock` 消息上，`musicTick` 面板推送同款）：

| 字段 | 类型/取值 | 语义 |
|---|---|---|
| `bands` | `number[8]`，各 **0–255** | 8 个对数频段（**60 Hz–4 kHz**，8 kHz 采样率的 Nyquist 收口）的能量，低频在前。0=静音（-60 dB 以下），255=满刻度 |
| `energy` | `number` **0–255** | 全带总能量（同一套 dB→0–255 归一化），驱动「呼吸」最省事 |
| `beat` | `0` 或 `1` | 节拍标志：低频能量超过前 0.5 s 均值 **1.35 倍**、且距上次 ≥**120 ms** 才置 1（分析侧门限，渲染器拿到的就是 0/1） |
| `audioIndex` | `number` ≥0 | 当前帧在分析结果里的索引 = `floor(positionMs/1000 × fps)`，**fps 是缓存行自己的分析帧率**（= 请求时的 `clock_hz`）。seek 后下一帧就是新位置的索引；暂停时索引不变 |
| `audioPending` | `true`（只在没结果时出现） | 分析中 / `audio_reactive=0` / 分析失败：**没有任何音频值**，页面退回词时间节拍层。带它时 `bands/energy/beat/audioIndex` 都不存在 |
| `clockHz` | `25/30/50/60` | 时钟消息频率（M25 起任何阶段都在）。**别用它当分析帧率**——改频过渡期缓存行可能还是旧 fps，对表一律用 `audioIndex` 与 `positionMs` 的关系 |
| `styleIntensity` | `number` **0.5–1.4**（M23 起，可选） | 分析驱动自动风格给这首歌定的强度乘数：内核按 BPM/能量/亮度挑了默认档后，把它搭在音频字段一起下发（只在分析就绪且有决定时出现）。内置渲染器把它乘在脉冲与粒子柱高度上；你的渲染器不认识就忽略（=1，原样）。`auto_style=0` / 分析没就绪 / 老内核都没有这个字段 |
| `motion` | `0` 或 `1`（M34 起，可选） | 用户「暂停动画」开关（ini `ui_motion`，默认 1）：标题栏按钮一点，内核不重建表面、不打断音乐，下一拍时钟就带上新的值。这是动效无障碍两条轴之一（另一条是系统 `prefers-reduced-motion`，页面自己读），语义与接法见 5.8。老内核没有这个字段（=1，原样） |

**订阅方式**：歌词渲染器**默认已订阅**（内核把「歌词开」就算订阅），什么都不用做就能收到音频字段。普通网页壁纸要自己调 `window.penguin.enableAudio()`（桥会暴露 `window.penguin.audio` 最近一帧与 `penguin:audio` 事件，细节见 `docs/wallpaper-guide.md` 的音频反应一节）。`--no-audio` 是硬关：不请求分析、不下发任何音频字段、连节拍层也不开，时钟门退回 M22 之前「仅歌词」；ini `audio_reactive=0` 是软关：时钟照发、帧帧 `audioPending:true`，页面走词时间节拍层。两种关法行为不同，别混。

**默认映射与门限**（v1 §5.6 定稿，内置渲染器与模板都已实现；内核只给原始值，**平滑与映射都在渲染器侧**，想改就改自己这份）：

| 原始字段 | 映射到 | 内置渲染器 | 模板 |
|---|---|---|---|
| `energy/255`（平滑后） | 呼吸/缩放 | 整句涨缩 **2.2%**（`1 + 0.022 × pulse`） | 涨缩 **1.6%** |
| `beat=1` | 一记击打 | 权重 **1.0**、按 **0.34 s** 指数衰减（与 M21 行首同一套门限，不是硬切） | 同 |
| 合成脉冲 `pulse = max(能量, beat 包络)` | 光晕/阴影/提亮 | 沿用 M21 门限：`pulse>0.01` 画句下光晕、`shadowBlur 0.4→1.0×字号`、`pulse>0.45` 字色提亮一档 | `pulse>0.5` 渐变换亮档、`shadowBlur 0.3→0.85×字号`、行下进度条长高变亮 |
| `bands[i]/255`（平滑后） | **8 个粒子柱的高度/色相** | 屏幕底部居中一条窄带：高度 = 值 × 0.05h，色相 **190°+16°×i**（低频青→高频紫），亮度/透明度随值 | 同，左对齐（与歌词同侧） |

平滑：能量与每段各用一个 **0.18 s** 时间常数的指数平滑（`AUDIO_SMOOTH`，渲染器侧默认，可调）；beat 包络按**位置时间**算——暂停时位置不走，包络不衰减，画面自然冻结。粒子柱只是 8 个 `fillRect`，**不开 `shadowBlur`/`filter`**。

**降级链（四档，每档都要能跑）**：

1. **分析就绪**（`bands+energy+beat` 全在）→ 真频段映射（上表）；
2. **只有 beat**（有 `beat` 没有 `bands/energy`）→ 只用节拍脉冲驱动呼吸/光晕，不画粒子柱；
3. **词时间节拍层**（`audioPending:true`，或压根没有音频字段：分析中/软关/`--no-audio`/老内核）→ 退回 5.6 的 `lineBeat()`。**`audioPending` 期间绝不沿用上一帧的音频值**——内置实现收到 pending 先把能量/频段/节拍全部清零再退档；
4. **静态**（没有歌词文档）→ 什么都不画。

内核侧每一步都有日志：`audio: request … (fps 30)` → `audio: pending … (analyzing), beat layer only` → `audio: ready … frames @30fps`；软关 `audio: off (audio_reactive=0), beat layer only`；硬关 `audio: off (--no-audio), analysis and beat layer disabled`；无 ffmpeg `audio: no ffmpeg, beat layer only`。渲染器侧当前档位随 `penguin-ack` 的可选字段 `audioMode`（`bands/beat/words/static`）上报，内核记进 drift 日志（`music: page drift=… audio=bands`）——排查「画面为什么没跟着音乐」先看这两个。

**只读快照**：内置渲染器与模板都暴露 `window.penguinLyric.audio()` → `{mode, pending, audioIndex, energy, bands, pulse, intensity, motion, renderPulse}`（energy/bands 是平滑后的 0–255，pulse 是当前合成脉冲 0..1；`intensity` 是 M23 的风格强度乘数；`motion` 是 M34 两条动效轴合成后的 0/1；`renderPulse` 是 M34 **门控后真正画出去的脉冲**——动效停着时它必须是 0，`pulse` 则照常报合成值，两个数分开才能验「动效真的停了」而不是「音乐分析停了」）。自测和验收靠它，自己的渲染器也可以照这个套路开一个。快照只加字段不改旧字段。

**性能预算**（v1 §5.8/§6.1，写渲染器时照着守）：

- 时钟消息 30 Hz（可配 25/50/60），每帧音频字段约 **100 字节**；4 分钟的歌 @30 fps ≈ 7200 帧 × 10 字节 ≈ **72 KB**（单曲帧数据 < 100 KB）。
- 目标 **30 fps** 重绘足够（`if (t - last < 33) return;`）；别假设 60 Hz 数据。
- 局部清屏、文字宽度按行缓存、`shadowBlur`/`filter` 只在关键字上开、粒子柱这类满屏元素用裸 `fillRect`。
- 验收口径：30 Hz 消息 + 页面重绘的 **CPU 增量 < 5%**、播放不卡（真机实测项）；自动化代理判据是渲染器 rAF 回调（含 draw）**p95 < 2 ms**（`tests/m22/run-c3.mjs` 沙盒实测）。
- 只在播放时发音频字段；暂停时内核继续发同一帧（`playing:false`），冻结与否由页面决定——内置实现选择冻结。

### 5.9 歌词可读性：描边 + 阴影（v1.1.2，底衬已回滚）

**症状**：亮壁纸（白描、浅色插画、亮视频）上歌词整行看不见。
**根因**：没人给字加保护——白字直接压在壁纸上。实测白底上文字带亮度 252.6/255，白字对比度 **1.0:1**。

#### 先试过底衬，被否了

| 版本 | 做法 | 结果 |
| --- | --- | --- |
| v1.1.0 | 内置渲染器里画渐变 | **没用**——用户是注入模式 + AI 动画层，不走内置渲染器 |
| v1.1.1 | 注入脚本最前一段插入 `#penguin-scrim` | 技术生效（6.10:1），但**观感不行**：一大块渐变压在动态壁纸上像块黑板，用户要求回滚 |
| v1.1.2 | **描边 + 阴影** | 跟着每个字走，不占画面，不受歌词位置变化影响 |

#### 现在怎么做：改 canvas 的 `fillText` 原型

注入脚本在 `document created` 时改一次原型（`src/Sources.cs` 的 `LyricOutline`）：

```js
var fill = P.fillText, stroke = P.strokeText;
P.fillText = function (t, x, y, m) {
  var size = parseFloat(this.font) || 16;
  this.save();
  this.lineJoin = "round";
  this.strokeStyle = "rgba(0,0,0,0.88)";
  this.lineWidth = Math.max(2, size * 0.16) * 2;   // 描边两侧各一半
  stroke.call(this, t, x, y, m);
  this.shadowColor = "rgba(0,0,0,0.55)";
  this.shadowBlur = size * 0.30;
  this.shadowOffsetY = size * 0.05;
  fill.call(this, t, x, y, m);
  this.restore();
};
```

**为什么改原型而不是改渲染器**：注入模式下页面是壁纸页，内置渲染器和 AI 生成的动画层都往这个页面画字。
改一次 `CanvasRenderingContext2D.prototype.fillText`，两种渲染器一起受益，**一行渲染器代码都不用动**。

#### 实测（`tests/m36/outline.mjs`，12/12）

白底上画白字，量文字带里「暗像素（黑边）」与「亮像素（字心）」的占比（合成到白底后）：

| | 暗像素（黑边） | 亮像素（字心） |
| --- | --- | --- |
| 无描边（对照） | **0 %**（白底白字，看不见） | 100 % |
| 有描边 | **15.15 %** | 82.7 %（字心仍是白的） |

#### 描边颜色会跟着字色反着来（v1.1.3）

写死黑边在**深色字**上是灾难——深蓝字压在黑底上，再描一圈黑，等于越描越看不见（实测踩过）。
所以先读 `fillStyle` 算相对亮度：**亮字给黑边（.88）、暗字给白边（.88）**，阴影同理。

#### 可调参数（ini，改完切歌或换壁纸生效）

| 键 | 默认 | 范围 | 说明 |
| --- | --- | --- | --- |
| `lyric_outline` | `1` | 0/1 | 总开关 |
| `lyric_outline_width` | `16` | 4–40 | 描边粗细（占字号百分比） |
| `lyric_outline_color` | `auto` | auto/dark/light | auto 跟字色反着来；dark 恒黑边；light 恒白边 |

非法值会写 warn 并回落 `auto`。

#### 关掉它

ini **`lyric_outline=0`**。
### 位置：注入脚本的最前一段（不是内置渲染器里）

这条踩过两次坑，写下来免得再走：

1. **第一版加在内置渲染器**（`lyric-layer.js` 自己画渐变）→ 只有用内置渲染器的人受益。
2. **第二版加在覆盖层页面**（`LyricOverlay` 的 HTML）→ 只对 `lyric_topmost=1` 生效。
3. **正确位置**：`src/Sources.cs` 的 `LyricScrim`，作为 `AddScriptToExecuteOnDocumentCreatedAsync` 的**最前一段**。
   注入模式（`lyric_topmost=0`，默认）下页面是用户/WE 的壁纸页，**所有渲染器**（内置的、AI 生成的）
   都是往这个页面里塞一个 canvas——只有这一层能同时罩住它们。

```js
// 先挂底衬，渲染器的 canvas 随后挂进 body → DOM 顺序天然把画面压在底衬上面
// 所以这里**故意不设 z-index**
d.style.cssText = "position:fixed;left:0;right:0;bottom:0;height:48%;pointer-events:none;"
  + "background:linear-gradient(to top,rgba(0,0,0,.62) 0%,rgba(0,0,0,.56) 55%,rgba(0,0,0,0) 100%)";
```

#### 浓度是反推的，不是拍的

正文基线在画面 `h*0.80`。白字要 ≥4.5:1，合成亮度得 ≤120/255，那处 alpha 就得 **≥0.53**。
所以渐变必须在**文字带就到位**，不能只在最底部变暗——第一版 0.55 一直压到底，文字处其实只有 0.32，
实测 **4.41:1** 不合格。

现在：底部 0.62、55% 处 0.56、顶边 0。实测（`tests/m36`）：

| | 上半个画面 | 文字带 | 纯底衬区 | 白字对比度 |
| --- | --- | --- | --- | --- |
| 没有底衬 | 255 | 252.6 | 255 | **1.0 : 1** |
| 现在 | 255 | **108.9** | 底衬 0.62 | **6.10 : 1** |

#### 关掉它

ini **`lyric_scrim=0`**（内置渲染器、AI 动画层、覆盖层三种情况一起生效）。
没有歌词时覆盖层整体 `Hide()`，不会在桌面上留一条永久黑带。
### 5.10 逐字精度：`source.wordByWord`（2026-11-26）

文档里的 `source.wordByWord` 说明 `words[]` 是什么东西：

| 值 | `words[]` 的来历 | 允许怎么做 |
|---|---|---|
| `true` | 平台/唱片给的逐字轨（网易云 yrc、汽水 KRC） | 字级扫光、逐字出现都行 |
| `false` | 行内**按字数均分**出来的假时间 | **不许做字级扫光**；整行点亮 / 整行淡入 |

理由：均分时间和真实唱法没关系，做逐字看起来就是「扫光跟唱对不上」，比整行亮更难看。
内置渲染器已经这么处理（`wordSweep`，`assets/lyric/lyric-layer.js`）；AI 生成的动画层照同一条判据
（提示词 `assets/prompts/lyric-animation.md` 里已写死）。

### 5.8 动效暂停与系统减弱动态（M34）：两条轴，任何一条说停就停

canvas 里的动画是 JS 驱动的，CSS 媒体查询管不到——渲染器要**自己**读两条轴：

1. **系统「减弱动态效果」**：`window.matchMedia('(prefers-reduced-motion: reduce)')`，**每帧实时读**（系统设置一变立刻生效，别只在加载时缓存一次）。
2. **用户「暂停动画」按钮**：标题栏那颗可见按钮（所有视图都在，文案在「暂停动画/播放动画」之间切换），状态落 ini **`ui_motion`**（默认 1，与 `audio_reactive` 是两个开关：后者关的是整条音频反应链，前者只关装饰动效）。内核把它搭在 `penguin-clock` 的可选字段 **`motion`**（0/1）下发——点按钮不重建表面、不重载页面、音乐不断，下一拍时钟就带上。老内核没有这个字段，按 1（开）处理。

内置渲染器与模板的合成逻辑就一行：`motionOn() = motionIni && !matchMedia('(prefers-reduced-motion: reduce)').matches`。

**停什么、留什么**（WCAG 2.2.2 + motion 指南的口径）：

- **停**：装饰性持续动画——粒子柱、呼吸缩放、beat 击打、光晕脉冲。内置实现把合成脉冲直接归零（`pulse = 0`），粒子柱整条不画。
- **留**：歌词文字、已唱高亮、翻译——这些是**必要内容**，照常画，而且停在**终态**（已唱部分全不透明，不留半截淡入）。换行也一样：动效停着时新行直接以终态出现。
- **验**：`audio()` 快照的 `motion`（两条轴合成后的 0/1）与 `renderPulse`（门控后真正画出去的脉冲，停着时必须 0）；ack 的可选字段 `motion` 随每秒回执上报，内核记进 drift 日志（`music: page drift=… motion=0`）——排查「为什么画面不动了」先看这条，再分清是用户按了暂停还是系统开了减弱。

契约不升版本：`motion`/`renderPulse` 都是可选加字段，老渲染器不认识 `motion` 就忽略（画面照常动，不算坏），不带 ack `motion` 内核也不追加日志。你自己写渲染器时照抄上面那一行合成逻辑即可。

顺带一句（壁纸侧的同一开关）：WPF 图片壁纸的慢推与渐变壁纸的呼吸也归这颗按钮管（`ui_motion` && 系统 `ClientAreaAnimation`——后者就是 Chromium 映射 `prefers-reduced-motion` 的同一个 OS 设置）；**视频与网页内容本身不门**——那是内容，不是装饰。

---

## 6. 装上、换掉、什么时候生效

三种装法，任选：

| 方式 | 写法 |
|---|---|
| 面板（推荐） | 设置 → 歌词 → 歌词渲染器 → 「选择文件…」；想从模板起步就点「用模板做一份」，它会在 `E:\penguin-wall2\lyric\` 下复制一份 `my-lyric-layer.js` 并设为当前 |
| ini | `E:\penguin-wall2\penguin-wall.ini` 里写 `lyric_layer=E:\my\layer.js`（相对路径以 exe 目录为准） |
| 命令行 | `penguin-wall.exe --lyric-layer E:\my\layer.js`（优先于 ini，只影响这次运行） |

**从 M17 起，渲染器是一首歌一份的**：`lyric\` 就是动画库，文件名 = 歌名（`lyric\海阔天空.js`，同名自动 `(2)`），索引是 `lyric\library.json`。放歌时按「绑定 `source:id` → 同名 → 默认动画 → 内置」挑一份注入，只有真的换了才重建页面。所以：

- 想给某一首专用：把文件命名成那首歌的名字就行；同名不同版本会共用同一份（有意的）。
- 想一劳永逸用在所有歌：面板「选择文件…」（或「用模板做一份」）会把它设成**默认动画**。
- 文件头写自描述注释，索引丢了也能重建，看起来也清楚：

```js
// @penguin-layer name=海阔天空
// @penguin-layer artist=Beyond
// @penguin-layer track=wy:347230
// @penguin-layer contract=penguin.lyric/1
```

想回到"全局一份"的老行为：ini 写 `lyric_library=0`（或 `--no-lyric-library`）；命令行 `--lyric-layer` 会钉死这一份，动画库不抢。

生效时机：

- **换上/换掉 = 立刻**：面板里一改就重建所有表面重新注入（画面会闪一下）。
- **改文件内容 = 下一次建页面**：渲染器按（路径, 修改时间, 大小）缓存，改完存盘后换壁纸 / 点「重试挂载」/ 重启就生效，**不用重启程序**。
- 日志里永远有这两行可以对：

```
lyric: layer E:\penguin-wall2\lyric\my-lyric-layer.js (10738 bytes, 17:17:27)
lyric: page renderer penguin.lyric/1+my for file:///E:/penguin-wall2/wallpapers/…
```

第二行是**页面自己报回来的版本号**——改了 `VERSION` 就能确认跑的真是你这份文件（例子见 `E:/tools/media-test/m10/`，它把版本改成 `penguin.lyric/1+my` 来证明换的是文件而不只是路径）。

文件读不出来（语法错、路径不存在）时：回落到内置渲染器，日志 `lyric: cannot read the custom renderer …` 或 `lyric: no renderer`。

---

## 6b. 让大模型先写一版（不想自己写就从这里起步）

面板 `设置 → 歌词 → AI 写动画`，选服务商、挑模型、填密钥（本地接口可以留空），再按「生成并应用」：

| 格子 | 填什么 |
|---|---|
| 服务商 | DeepSeek / OpenAI / Kimi / 智谱 / 通义兼容 / 硅基流动 / OpenRouter / 本地 Ollama / LM Studio / 自定义接口；`刷新模型列表` 问一次 `GET <base>/models` 把真实模型名拉下来，`测试连接` 先看接口通不通再验模型名。这些存进 `data\llm.json`（可读、无密钥） |
| 接口 | 选了服务商就自动带出来；「自定义接口」自己填。任何 OpenAI 兼容的 `/chat/completions`：`https://api.deepseek.com/v1`、`https://api.openai.com/v1`、本地 ollama 的 `http://127.0.0.1:11434/v1`。不带 `/v1`、带 `/v1`、直接写到 `/chat/completions` 都认 |
| 模型 | 下拉里挑（刷新过就是接口给的真实列表，也可以手打）。本地接口没有默认值，自己填 `qwen2.5:7b` 这类 |
| 密钥 | 存进 `data\llm-keys.dat`（`PWKEY1` + Windows DPAPI，按服务商分开存），**不进日志、不回传给页面**，面板只知道「有没有」和末四位；输入框留空表示「不改」，旁边有「清除」。本地 Ollama / LM Studio 可以留空 |
| 额外要求 | 一句话，例：`满屏大字 + 霓虹扫光，安静的段落静止`。空着就交给模型自由发挥 |

按下去之后发生的事：先把**这首歌的歌词文档**（最多 120 行）、**现在生效的那份渲染器全文**（没自定义过就是 `assets\lyric\layer-template.js`）、歌名和那句话一起发给边车 → 边车 `POST <接口>/v1/chat/completions`（非流式，`max_tokens` 8000，180 秒超时）→ 回来的内容去掉 ```js 围栏 → `vm` 编译一次（语法错就整单失败）→ 查 `penguinLyric`/`penguin-clock`/`penguin-ack`/`penguin-lyric` 四个合同标记（缺了只是 warning）→ **存成 `lyric\歌名.js`**（第一行是 `// @penguin-layer name=… track=…`，索引丢了也能靠它重建绑定）→ 登记进动画库并绑到这首歌 → 写上 `lyric_layer=` 并立刻重建表面。

想让它更像你想要的样子：**先把自己的渲染器选成当前**，模型就是「照着这份改」。同一首歌再点一次是**就地重写它自己那份**（不产生 `歌名 (2).js`）；面板上「这首歌现在用的是 `…js`（AI 写的 · 模型名）」旁边那颗「重写这一份」可以为**不在放的歌**重写：内核自己按 `source:id` 去 `/v1/lyric` 取词，写完只入库、不打断桌面上的动画。模型这次回来的正文如果和库里某份完全一样，就只把这首歌绑上去，不再写第二份。日志对照：

```
llm: asking deepseek-chat at https://api.deepseek.com/v1 ref=layer-template.js lyrics=46 lines
library: generated 海阔天空.js for "海阔天空" (bound wy:347230)
llm: applied E:\penguin-wall2\lyric\海阔天空.js (9321 chars, 10112 bytes, 28140ms, model=deepseek-chat)
lyric: layer E:\penguin-wall2\lyric\海阔天空.js (10112 bytes, 18:30:12)
lyric: page renderer penguin.lyric/1 for file:///…
```

为**别的歌**重写时最后两行换成 `llm: stored … (…, not playing)`，桌面那份不动。库关着（ini `lyric_library=0`）时还是老样子：`lyric\ai-lyric-YYYYMMDD-HHMMSS.js`、不带头、谁也绑不上。

失败了就一行 `llm: failed: …`（Key 不对是 `模型接口拒绝了这个 Key（HTTP 401）`，脚本有问题只会是 `语法错误`，不会留下坏文件）。ini 里另有 `llm_tokens`（默认 8000）、`llm_temperature100`（默认 80 = 0.8）、`llm_timeout`（秒，默认 180）。

> 模型给的是**起点**不是终点：它写的通常是「能跑、够看」，还没到你自己抠一个通宵的水平。上手路径建议是：先用它生成一版 → 从 `docs/samples/lyric-sandbox.html?layer=../../lyric/海阔天空.js` 打开看 → 再按第 5 节那几段配方改自己想要的细节。文件名里如果有空格或中文，`layer=` 记得做 URL 编码。

---

## 7. 离线开发：不用挂在桌面上调

`docs/samples/lyric-sandbox.html` 是假内核：它装上 `chrome.webview` 的桩，每 33 ms 推一条时钟（30 Hz，与内核默认 `clock_hz=30` 一致，消息带 `clockHz`），加载完推一份假歌词（四行、带翻译），并把页面的回执数显示在左上角。沙盒**不推音频字段**——渲染器在这里走词时间节拍档；真频段效果要挂到真程序里看（5.7）。用 Edge 直接打开：

```
docs\samples\lyric-sandbox.html                              ← 内置渲染器
docs\samples\lyric-sandbox.html?layer=lyric-layer-minimal.js  ← 示例渲染器（相对本文件）
docs\samples\lyric-sandbox.html?layer=..\..\my-layer.js&speed=0.5   ← 你的文件，时间放慢一半
```

左上角那块小面板会显示：**渲染器版本**（应该等于你文件里的 `VERSION`）、当前行号、回执条数。全都能涨起来，就说明契约接对了；画不出来就看那里——「没拿到文档」= 你没监听 `penguin-lyric` 或者版本号不对。

> 沙盒里 `?layer=` 用相对路径（相对 `lyric-sandbox.html`）。绝对路径在 `file://` 下会被浏览器拦，别浪费时间。

---

## 8. 挂到桌面上看真效果

```powershell
# 1) 先确认有歌在放（真网络，星海脚本）
E:\penguin-wall2\penguin-wall.exe --music-lx wy:347230:320k --music-volume 0 --seconds 26 `
    --lyric-layer E:\penguin-wall2\lyric\my-lyric-layer.js --lyric-shot E:\tmp\my-layer.png
```

看日志里有这几行就对了：

```
lyric: layer E:\penguin-wall2\lyric\my-lyric-layer.js (… bytes, …)
lyric: mode=inject-page E:\penguin-wall2\wallpapers\雨窗城市\index.html
web: file:///…/index.html (lyric layer)
lyric: page ready … (renderer injected)
lyric: asking wy:347230
lyric: doc 46 lines, 642 words, 0 translated, format=lrc
lyric: page renderer penguin.lyric/1 for …
music: page drift=+3ms (page=… clock=… playing=True …)
```

`--lyric-shot` 出的 PNG 就是页面的真实画面（桌面上看不出来的效果靠它）；漂移那行能看出你的渲染器有没有拖慢时钟。

---

## 9. 排查表

| 现象 | 大概率原因 |
|---|---|
| 一片空白，日志里没有 `page renderer` | 没监听 `penguin-clock` / `penguin-lyric`；或者渲染器在 `chrome.webview` 还没就绪时就去监听（要在脚本执行时就注册） |
| 有回执但没字 | `hasDoc()` 一直 false：`setDoc` 里把空文档当成了「有」；或者只读了 `doc.lines` 却没读 `words`（`words` 可能为空数组的源不存在，但要防 `undefined`） |
| 字的位置偏了 | 忘了乘 `devicePixelRatio`（用 `setTransform` 一次性解决），或者用了固定像素 |
| 时间越放越歪 | 用 `setInterval` 自己累加；改成插值（第 4 节） |
| 每帧都闪一下 | `clearRect` 之后立刻 return，或者状态（`globalAlpha`/`shadowBlur`/`clip`）没恢复就进下一帧 |
| 被壁纸自己的东西盖住 | `z-index` 太小；内置用的是 `2147483000` |
| 整个桌面变黑 | 你画了不透明底（`fillRect` 满屏不透明）；歌词层要透明，只画字/光 |
| 点了壁纸就没反应 | 你把 `pointer-events` 设成 `auto` 了 |
| 换文件没生效 | 只改了文件没重建页面；或者你在 ini/命令行 里指的还是旧路径：看第一行 `lyric: layer <路径>` |
| 版本号对不上 | `lyric: page renderer` 打的是实跑的那个文件的版本——不是 `penguin.lyric/1` 就说明加载的是别的文件 |

---

## 10. 一句话总结

**歌词层就是一张自己开的满屏画布，内核按 `clock_hz`（默认每秒 30 次）告诉你「现在唱到第几毫秒」、整份歌词带逐字时间，M22 起还搭车带预分析的频段/能量/节拍（5.7）。** 想满屏怎么画都行；真正拿不到的只有「原始音频波形/麦克风」和「鼠标点击」这两样。
