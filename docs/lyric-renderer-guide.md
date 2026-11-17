# 歌词动画教程（自定义渲染器 · `penguin.lyric/1`）

歌词层不是「程序的某个皮肤」，而是**一段注入到壁纸页面里的普通 JS**。它自己建一层画面盖在页面最上面，内核只给它两样东西：**播放时钟**（25 Hz）和**歌词文档**。所以能画成什么样，基本只取决于你会不会画 canvas / DOM / WebGL。

- 想先跑起来：`docs/samples/lyric-sandbox.html` 打开就能看内置渲染器在动；
- 想抄一份能改的骨架：`docs/samples/lyric-layer-minimal.js`（比模板短一半，逐字弹跳）；
- 想抄一份「好看的成品」：`E:\penguin-wall2\assets\lyric\layer-template.js`（左下对齐 + 紫青扫光 + 翻译 + 行下进度条）。

---

## 1. 自由度：能到什么程度

### 1.1 能做的

歌词层是**同页、同 JS 上下文**注入的（`AddScriptToExecuteOnDocumentCreated`，在你的页面脚本之前执行），不是 iframe，也不是一个受限的「字幕控件」。也就是说：

- 可以画**满屏任意东西**：Canvas2D、WebGL、SVG、CSS 动画、DOM 元素、图片、视频帧、字体、滤镜、遮罩、混合模式。
- 可以做得比「一行字」大得多：整屏粒子、频谱环（用时间自己推出来的假频谱）、镜头推拉、全屏背景大字、逐字弹跳/卡拉OK 波浪/跑马灯/歌词雨/3D 文字、把歌词当遮罩去切壁纸、按句切换整屏色调……
- 可以读壁纸自己的东西：`window.penguin`（参数）、页面 DOM、`localStorage`、同目录文件（`fetch`）。
- 可以同时开多层 canvas / 多个元素，自己管生命周期。

内置渲染器只是「满屏 canvas + 两行字 + 扫光」的最小样子；**它不是上限**。

### 1.2 做不到的（重要，先看这段）

| 想要 | 能不能 | 原因 |
|---|---|---|
| 拿到音频波形 / 频谱 / 鼓点 | ❌ | 壁纸页面是静音的（`--mute-audio`），声音在程序自己的 `MediaPlayer` 里，两条路不通。想要「跟着节奏」，只能从时间轴推（把 `words[].start` 当节拍），或者让壁纸用预计算数据（示范壁纸「音频反应粒子」就是离线算好 FFT 再放进页面） |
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

1. **监听两条消息**：`penguin-clock`（25 Hz 的播放位置）和 `penguin-lyric`（整份文档，换歌/重挂载时重发）。来自 `window.chrome.webview` 的 `message` 事件。
2. **每秒回一条 `penguin-ack`**，至少带 `version` / `positionMs` / `seen`。内核拿它量「页面时间 vs 播放器时间」的漂移，也是判断「渲染器真的跑起来了」的唯一证据。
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

- 内核 **25 Hz** 推一次 `{positionMs, playing, durationMs}`（40 ms 一条，暂停/拖动时也推）。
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

思路：把每句的 `words[].start` 当节拍点，在节拍瞬间注入能量（比如每次换行 `energy = 1`），然后每帧 `energy *= 0.94` 衰减，用 `energy` 去驱动半径/粒子速度。这就是下面 5.6 的节拍层，内置渲染器已经这么做了：**没有真实频谱**，但「跟着句子呼吸」的效果在桌面上几乎看不出区别。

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

**换成真音频以后怎么办**：内核在 M22 会给 `penguin-clock` 增加可选的 `bands`（8 段 0–255）、`energy`、`beat`、`audioIndex`。渲染器先看有没有这些字段，有就用真的，没有就退回上面的词时间节拍——**永远不要假设字段一定存在**，那台机器可能没装 ffmpeg。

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

`docs/samples/lyric-sandbox.html` 是假内核：它装上 `chrome.webview` 的桩，每 40 ms 推一条时钟，加载完推一份假歌词（四行、带翻译），并把页面的回执数显示在左上角。用 Edge 直接打开：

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

**歌词层就是一张自己开的满屏画布，内核每秒 25 次告诉你「现在唱到第几毫秒」、整份歌词带逐字时间。** 想满屏怎么画都行；真正拿不到的只有「音频波形」和「鼠标点击」这两样。
