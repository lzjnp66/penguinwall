# 壁纸制作教程（网页 / 图片 / 视频 / WE 工程）

这份文档写给「想给企鹅壁纸做一张壁纸」的人：从最小的一张网页壁纸，到声明可调参数、响应鼠标、把东西画到桌面图标上面。工程里已经有三张示范壁纸（`wallpapers\参数演示`、`全景视差`、`音频反应粒子`），可以对着抄。

---


> **本文对应 v1.1.3。** 前置依赖（Node.js / ffmpeg / WebView2）见仓库首页「系统要求」一节——
> 只做静态壁纸的话两者都不用装；要音频反应就得有 ffmpeg。

---
## 1. 五分钟：一张最小的网页壁纸

在程序自己的壁纸文件夹里建一个子文件夹：

```
E:\penguin-wall2\wallpapers\我的壁纸\
├─ project.json      ← 告诉库「这是个网页壁纸」
├─ index.html        ← 页面本身
└─ preview.png       ← 可选，库里的封面（没有的话程序会自己截一张）
```

`project.json`：

```json
{
  "type": "web",
  "file": "index.html",
  "title": "我的壁纸",
  "preview": "preview.png"
}
```

`index.html` 里就是一个普通网页，唯一要记住的两条：**body 不要有滚动条**，**用 `100%` 而不是固定像素**（屏幕尺寸由外面决定）。

```html
<!DOCTYPE html>
<html><head><meta charset="utf-8">
<style>html,body{margin:0;height:100%;background:#0b0d12;overflow:hidden}
canvas{position:fixed;inset:0;width:100%;height:100%}</style></head>
<body><canvas id="c"></canvas>
<script>
const ctx = document.getElementById('c').getContext('2d');
function size() { c.width = innerWidth * devicePixelRatio; c.height = innerHeight * devicePixelRatio;
                  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0); }
size(); addEventListener('resize', size);
(function draw(){ requestAnimationFrame(draw);
  ctx.fillStyle = '#0b0d12'; ctx.fillRect(0, 0, innerWidth, innerHeight);
  ctx.fillStyle = '#45e0c0'; ctx.beginPath();
  ctx.arc(innerWidth/2, innerHeight/2, 120 + 40*Math.sin(performance.now()/700), 0, 6.3); ctx.fill();
})();
</script></body></html>
```

然后打开面板左栏「库」，点一下「重新扫描」（或者重启程序），新的壁纸就出现在库里，点它就用上了。

> 只写了 `index.html` 却没写 `project.json` 的话，这个子文件夹**不会**被扫出来——库只认带清单的文件夹（这是最容易踩的一脚）。想偷懒，也可以把 `.html` 直接丢在 `wallpapers\` 根下，散装文件同样会被扫到。

---

## 2. 壁纸从哪里来

程序扫三个来源，合成一个库：

| 来源 | 位置 | 说明 |
|---|---|---|
| 本地 | `E:\penguin-wall2\wallpapers\` | 默认目录，`说明.txt` 也在里面 |
| 你加的文件夹 | 面板「设置 → 壁纸库 → 添加文件夹」 | 写进 ini 的 `folders=`（分号分隔），可以指向任何目录 |
| WE 库 | `steamapps\workshop\content\431960`、`projects\myprojects` | 自动找，读它的 `project.json` / 封面 |

每个来源里，下面的东西会被认成壁纸：

1. **带 `project.json` 的子文件夹**（一个工程）；
2. **散装媒体文件**直接放在这个目录里（`rain.mp4`、`wall.png`、`demo.html`…）；
3. 如果你「添加文件夹」指的那个目录**本身**就是一个工程（根上有 `project.json`），它也算一张。

支持的扩展名：

| 类型 | 扩展名 | 走哪条路 |
|---|---|---|
| 图片 | `.jpg .jpeg .png .bmp .webp .tif .tiff` | WPF 静态画（有桌面歌词时会被包进一个页面，见 3.2） |
| 视频 | `.mp4 .m4v .webm .ogv` | 两条解码路都行：有桌面歌词时用页面里的 `<video>`，探测出系统解码器不支持这个编码（VP9/AV1）时也用页面，其余用 WPF `MediaElement` |
| 视频（其他容器） | `.mkv .avi .mov .wmv` | 只能 WPF `MediaElement`，取决于系统解码器，这种**没有桌面歌词**；两个都不行要看原因卡 |
| 网页 | `.html .htm` | WebView2 |

`project.json` 的字段（就用到这几个）：

| 字段 | 作用 |
|---|---|
| `type` | `web` / `video` / `image`；写 `scene`（或目录里带 `scene.pkg`）表示这是 WE 场景工程——`.pkg` 只能由 Wallpaper Engine 自己渲染，程序直接跳过，不会进库 |
| `file` | 主文件，相对工程目录。不写就取目录里第一个能认的媒体文件 |
| `title` | 库里显示的名字，不写就用文件夹名 |
| `preview` | 封面图，不写就找 `preview.jpg/png`、`thumb.jpg`、`thumbnail.png`，还找不到就程序自己截 |

---

## 3. 页面跑在什么环境里（全是实测，不是猜）

### 3.1 视口与尺寸

页面铺满一整块屏幕，**视口单位 = 屏幕的 DIP**：1920×1080 的显示器在 125% 缩放下，`innerWidth/innerHeight` 是 1536×864。日志里能看到这一行：

```
pointer: forwarding mouse to 1920x1080 surface (1536x864 dip)
```

所以别写死像素，`100%` + 按 `innerWidth/innerHeight` 算。改分辨率、改缩放、换显示器都会重建表面（页面重新加载）。

### 3.2 网页壁纸和「有歌词的图片/视频」是同一种东西

开着桌面歌词时，图片/视频会被包进一个最小的页面（`<video>` / `<img>` 铺满），歌词层才有地方画；关掉歌词，它们才走 WPF 直接画。日志里区分得很清楚：

```
lyric: mode=inject-page  E:\penguin-wall2\wallpapers\雨窗城市\index.html   ← 网页壁纸，直接把歌词层注进去
lyric: mode=media-page   video E:\...\Gargantua.mp4                       ← 视频包成页面
video: probe E:\...\Gargantua.mp4 codec=h264 profile=Main pix_fmt=yuv420p 1920x1080 duration=107.96s … ← 这个文件到底是什么
video: mode=wpf E:\...\clip.mkv                                              ← 系统解码器那条路
video: failed … hresult=0xC00D11B1 msg=… size=…                              ← 解不了，hresult 才是真原因
video: media foundation refused …, retrying the same file in webview2         ← 换另一条路再试一次
video: both decoders refused … / video: reason card for …                     ← 两条都不行，桌面显示原因卡
```

对你的网页没有任何影响：注入的是独立的一段 JS，不改你的 DOM。

### 3.3 WebView2 的启动开关

程序给 WebView2 加了这几个参数，做壁纸时可以直接依赖：

```
--mute-audio                       页面永远静音（声音由程序自己的播放器出）
--allow-file-access-from-files     页面可以 fetch 同目录的文件（json / txt / 图片路径）
--autoplay-policy=no-user-gesture-required   视频、音频自动播
--disable-background-timer-throttling 等三个  页面在后台也不降频
```

实测：`--allow-file-access-from-files` 下 `fetch('data.json')` 成功；普通浏览器直接双击打开同一个页面会 `Failed to fetch`。所以参数、配置放同目录 JSON 里是可以的，但**自己用浏览器测的时候要带上同样的开关**（Edge：`msedge --allow-file-access-from-files index.html`）。

另外这些是被关掉的：右键菜单、DevTools（`F12`）、缩放（`Ctrl+滚轮`）、浏览器快捷键。页面里没有「刷新」这一说——改文件之后让程序重新建一次表面：

- 面板里换到别的壁纸再换回来；
- 面板「设置 → 桌面挂载 → 重试挂载」；
- 或者重启程序。

### 3.4 帧率

「设置 → 渲染 → 帧率上限」**只管 WPF 那条路**（图片、视频、降级渐变）。网页里的 `requestAnimationFrame` 由 Chromium 自己按显示器刷新率跑，不受 24/30/60 那个数字限制。想省电自己限帧：

```js
let last = 0;
function draw(t) {
  requestAnimationFrame(draw);
  if (t - last < 33) return;      // ≈30 fps
  last = t;
  // …
}
```

---

## 4. 鼠标

真实光标的位置由内核持续转发进页面，页面里收到的是**一套真实顺序的合成事件**：先 `pointerover/enter`、`pointermove`、`pointerdown`、`pointerup`，再对应的 `mouseover/move/down/up`，最后**一次** `click`（用 PointerEvent 派发，和 Chromium 自己的 `click` 一致）。按下和抬起不在同一个元素上就不算点击。

所以你写常规的 `pointerdown` / `click` 监听就行。三个细节：

- `setPointerCapture` / `releasePointerCapture` 被包了一层 try/catch，页面里调用不会因为合成 id 抛异常。
- 想轮询而不是监听事件：`window.wallpaperMouse.position()` → `{ x, y, buttons }`（CSS 像素；`buttons` 是 Win32 位掩码：1 左、2 右、4 中）。
- **页面拿不到键盘输入**：按键不会转发。

### 弹窗要压在桌面图标上面

壁纸窗口在桌面图标那一层下面，页面里弹个 `<dialog>` 会被图标盖住。桥会替你处理：它盯着 DOM，发现页面把「该在上面」的东西亮出来就通知内核，内核把整个表面临时抬到图标之上（这时合成光标停掉，真鼠标直接到页面，按钮能点），页面收起来后再放回去。

判定条件是这三条之一（实测能用）：

| 条件 | 细节 |
|---|---|
| `document.fullscreenElement` | 页面进了全屏 |
| `dialog[open]`、`[aria-modal=true]`、`[role=dialog]`、`[role=alertdialog]` | 且有面积、可见 |
| `position:fixed` 且 `z-index >= 500` 且面积 ≥ 视口 18% 的普通元素 | 自己搭的模态卡片 |

日志：`web: page wants the top layer for …` / `web: page left the top layer for …`。

---

## 5. 可调参数（面板右边那一列旋钮）

### 5.1 声明

壁纸目录里放一份 `wallpaper.json`（散装 `.html` 的话，名字要写成 `demo.wallpaper.json` 放在它旁边，避免和页面自己要读的 json 撞名）：

```json
{
  "properties": [
    { "key": "hue",   "label": "色相",   "type": "slider", "min": 0, "max": 360, "step": 1, "default": 190 },
    { "key": "speed", "label": "流速",   "type": "slider", "min": 0, "max": 3, "step": 0.05, "default": 1 },
    { "key": "stars", "label": "星点",   "type": "toggle", "default": true },
    { "key": "mood",  "label": "氛围",   "type": "select", "options": ["冷静", "温暖", "霓虹"], "default": "冷静" },
    { "key": "words", "label": "标题",   "type": "text",   "default": "晚安" }
  ]
}
```

| 字段 | 说明 |
|---|---|
| `key`（或 `id`） | 必填，页面里就按这个名字取值；同一个 key 写两次只有第一个生效 |
| `label` | 面板上显示的中文名，不写就等于 key |
| `type` | `slider`（`range`/`number` 同义）、`toggle`（`bool`/`checkbox`）、`select`（`choice`）、`text`，其他都按 `text` |
| `min` / `max` / `step` | 只对 slider 有意义，默认 0 / 1 / 0.01；`max < min` 会被掰回来 |
| `default` | 默认值，字符串写法，按类型转 |
| `options` | 只对 select 有意义 |

### 5.2 页面里怎么读

```js
window.penguin.get('hue')            // 当前值（还没收到时是 undefined）
window.penguin.properties            // 全部值的对象，随时可读
window.penguin.onProperty((key, value) => { … })   // 订阅；订阅时会先把已有的值回调一遍
addEventListener('penguin:prop', e => e.detail)    // 同样的事，CustomEvent 版本
```

页面先渲染、参数后到（内核在页面加载完成后才推），所以**默认值要自己写一份**，别指望一开始就有值：

```js
const value = { hue: 190, speed: 1, stars: true, mood: '冷静', words: '晚安' };
window.penguin && window.penguin.onProperty((k, v) => { value[k] = v; });
```

值的类型：slider → `number`（已按 `min..max` 夹过），toggle → `boolean`，select / text → `string`（不在 `options` 里的 select 值会被丢掉，保持旧值）。

完整例子见 `docs/samples/minimal-wallpaper/`（四个旋钮全用上了，拖一下就变色/变速/开关星点）。

### 5.3 值存在哪、怎么调

- 面板上的改动立刻生效，并写进 `E:\penguin-wall2\penguin-wall.ini`：`props_<FNV-1a(id)>=<json>`，下次启动就是这个样子。
- 调试时想临时盖掉：`penguin-wall.exe --prop hue=25 --prop stars=false`（只影响这一次运行，不写 ini）。
- 页面收到参数后会自己回一条回执，日志里是 `props: page applied {"values":{…}}`——**测试时靠它确认「值真到了页面」，而不是只看面板**。

---

## 5b. 音频反应（M22）：订阅预分析的频段/能量/节拍

页面仍然**永远静音**（`--mute-audio`），拿不到原始波形——但 M22 起可以拿到**预分析**的音频数据：歌开始播时边车用 ffmpeg 把同一份音频离线算成逐帧的 8 段能量 + 总能量 + 节拍标志，缓存起来；内核按播放位置查表，把当前帧搭 `penguin-clock` 的车发给**订阅了的页面**。seek 只是换索引、暂停发同一帧，对齐天然精确。

**订阅（必须先调，否则一条时钟都收不到）**：

```js
window.penguin.enableAudio();        // 幂等；桥可能比页面脚本晚到，可 setInterval 重试
// 最近一帧（订阅后随时可读；没收到过帧时是 null）：
window.penguin.audio;
// 每帧一个事件：
addEventListener('penguin:audio', function (e) { var frame = e.detail; /* … */ });
```

歌词渲染器**默认已订阅**（不用调）；普通网页壁纸不调 `enableAudio()` 就没有音频字段——这是省电设计，只有要的页面才发。

**帧字段**（`window.penguin.audio` / `penguin:audio` 的 detail / 原始 `penguin-clock` 消息三处同款）：

| 字段 | 类型/取值 | 语义 |
|---|---|---|
| `bands` | `number[8]` 各 **0–255**，没就绪时 `null` | 8 个对数频段（**60 Hz–4 kHz**）能量，低频在前 |
| `energy` | **0–255** | 全带总能量（0=静音，255=满刻度） |
| `beat` | `0`/`1` | 节拍标志（分析侧门限：低频超前 0.5s 均值 1.35 倍且距上次 ≥120ms） |
| `audioIndex` | ≥0 的整数 | 帧索引 = `floor(positionMs/1000 × 分析fps)`；seek 后立刻换新索引，暂停不变 |
| `audioPending` | `true`/`false` | 分析中/软关时为 `true`，此时**没有** bands/energy/beat/audioIndex，页面该走自己的兜底动画 |
| `positionMs` / `playing` / `clockHz` | 毫秒 / bool / 25·30·50·60 | 播放位置（唯一真相）、播放状态、时钟消息频率（ini `clock_hz`，默认 30；**别写死频率**） |

**降级链（四档，写壁纸时都要兜住）**：分析就绪（真频段）→ 只有 beat（节拍脉冲）→ 词时间/时间轴兜底（`audioPending` 或没有音频字段：没装 ffmpeg、分析中、ini `audio_reactive=0`）→ 静态（什么都没有）。**`audioPending` 期间不要沿用旧帧的音频值乱动**——内置歌词层的做法是收到 pending 先清零再退档。`--no-audio` 是硬关：连时钟都不发（门退回「仅歌词」），订阅了也收不到，壁纸用自己的时间轴动画即可。

**性能预算**：每帧约 100 字节、只在播放时发；4 分钟的歌 @30fps 帧数据 ≈72 KB（<100 KB）。页面侧目标 30fps 重绘、局部清屏、别整屏开 `shadowBlur/filter`（见第 6 节）。平滑放在页面侧（内核只给原始值）：指数平滑时间常数 0.18s 是内置歌词层的默认，可照抄。

**日志对照**：`audio: request … (fps 30)` → `audio: pending … (analyzing), beat layer only` → `audio: ready … @30fps`；没装 ffmpeg 只有 `audio: no ffmpeg, beat layer only`，不报错。歌词渲染器当前档位还会随 ack 进 drift 日志（`audio=bands/beat/words/static`）。

> 示范壁纸「音频反应粒子」用的是**自己离线算好的 FFT**（页面内数据），不依赖这条通道；想要「跟着正在放的任何一首歌」反应，用本节这套。

---

## 5c. 自动风格档（M23）：让内核按歌自己挑一张你的壁纸

当**当前这首没有专属动画**时，内核会按边车算出的 BPM / 能量 / 亮度，从你打过标记的库里挑一张对味的。
标记写在动画文件头（注意是 `//` 注释行，不是壁纸的 `project.json`）：

```js
// @penguin-layer tier=lively
```

三档的判定条件（`core/autostyle.mjs`，阈值是写死的常数）：

| tier | 条件 | 典型歌 |
| --- | --- | --- |
| `lively` | BPM ≥ **128** 且平均能量 ≥ **110**（0–255） | 燃、快 |
| `calm` | 0 < BPM < **90**，**或**平均能量 < **55** | 慢歌、安静 |
| `steady` | 其余 | 不快不慢 |

**没有任何节拍被检出时（BPM=0）永远不会判成 `lively`**——不猜。

挑中之后会下发一个**强度系数**给你：基底 0.6 / 1.0 / 1.3，`brightness ≥ 0.40` 加 0.1、`< 0.20` 减 0.1，
**钳制在 [0.5, 1.4]**，保留两位小数。渲染器读 `styleIntensity` 自行决定幅度（建议按它缩放缩放/位移，别缩放字号）。

优先级与例外（都实测过）：

- **有专属绑定或打了 `title` 的条目永不参与自动挑**——你明确指定的永远赢。
- `styleIntensity` **只在真的应用了才发**；没应用时不下发，渲染器不能拿它当「有人在用我」。
- 关掉：ini `auto_style=0`，回到「没有专属动画就用内置渲染器」。

---
## 6. 性能清单

- 按 `devicePixelRatio` 设 canvas 尺寸，然后用 `ctx.setTransform(dpr,0,0,dpr,0,0)`；之后所有坐标都写 CSS 像素。
- 一帧里别创建对象数组（`map`/闭包）——粒子、文本缓存提前建好。
- 大量静态内容先画进 `OffscreenCanvas` / 另一个 canvas，每帧只 `drawImage`。
- 文字用 `fillText` 时注意 `shadowBlur` 很贵，能不用就不用（内置歌词层只在扫光那一小段开）。
- WebGL：`getContext('webgl2')` 拿不到就退 Canvas2D（本机 WebView2 是支持的，示范壁纸「全景视差」就是单个 fragment shader）。
- 满屏渐变 / 径向渐变每帧新建也会掉帧；能复用就复用，或者用一张预渲染的贴图。
- 屏幕越大越贵：1920×1080 在 125% 缩放下已经是 2400×1350 的后备缓冲。

卡不卡自己量：`performance.now()` 记每帧间隔，超过 33 ms 的帧算一次掉帧，写进标题或日志都行。

---

## 7. 调试手段

| 手段 | 用途 |
|---|---|
| `E:\penguin-wall2\penguin-wall.log` | 程序日志，追加写。看 `library:`、`web:`、`props:`、`lyric:` 这几类行 |
| 面板「重试挂载」 | 不重启程序，重建所有表面（改完 html 最快的一招） |
| `penguin-wall.exe --file <index.html>` | 只放这一张，别的都不管 |
| `--lyric-shot <png>` | **用 DevTools 协议截这一页**（名字是历史遗留，任何网页壁纸都能截）。网页壁纸截图只认它 |
| `--snapshot <png>` | 截桌面渲染面，只对 WPF 面（图片/视频）有效，网页壁纸抓不到 |
| `--desktop-shot <png>` | 截整屏，会被别的窗口挡住，一般不用 |
| `--prop k=v` | 临时改参数，比拖面板快 |
| 浏览器 + `--allow-file-access-from-files` | 先在没有程序的浏览器里把页面调通（没有 `window.penguin` 时记得留默认值） |

小技巧：`--eval-file` 可以在**面板**里执行一段 JS，配合 `chrome.webview.postMessage({cmd:"log",text:"…"})` 把驱动脚本的每一步写进日志——M9 的参数测试就是这么做的。壁纸页面自己的 `console.log` 看不到（DevTools 是关的），要留证据就写进标题、画到画布上，或者用页面自己上报的方式。

---

## 8. 常见毛病

| 现象 | 原因 / 解法 |
|---|---|
| 库里看不到我的壁纸 | 子文件夹没带 `project.json`；或者还没「重新扫描」；或者文件扩展名不在支持列表里 |
| 页面一片白/黑 | 用相对路径引了别的文件但目录不对；或者脚本报错（页面上没有 DevTools，先在浏览器里跑一遍） |
| 点击没反应 | 监听的是 `click` 但元素在 `pointerdown` 时已经被换掉；或者你用了 `pointer-events:none`；或者按下和抬起不在同一元素上（拖动不算点击） |
| 弹窗/卡片被桌面图标盖住 | 用 `<dialog>`（或 `role="dialog"`；或者 `position:fixed` + `z-index ≥ 500` + 面积 ≥ 视口 18%），桥会自动把它抬到图标上面 |
| 声音不响 | 网页壁纸永远静音（`--mute-audio`），音乐走程序自己的播放器（`--music` / 面板音乐页） |
| 改了文件没生效 | WebView2 会缓存 `file://` 文档，必须重建表面：换壁纸、重试挂载或重启 |
| 想 `fetch` 同目录 json 失败 | 你的测试环境没带 `--allow-file-access-from-files`；程序里是带的 |
| 拖参数没反应 | 先看日志有没有 `props: page applied`。没有 = 页面没拿到；有 = 拿到了但你没接住（`onProperty` 在 `load` 之前订阅才不漏） |

---

## 9. 参考实现

| 壁纸 | 位置 | 能抄什么 |
|---|---|---|
| 参数演示 · 极光 | `wallpapers\参数演示\` | `wallpaper.json` 四种类型齐全，页面侧 `penguin.onProperty` 的写法 |
| 全景视差 | `wallpapers\全景视差\` | WebGL 单 shader 画山脊/水面/月色 + 鼠标视差 + 参数（深度/流速/色相/层数） |
| 音频反应粒子 | `wallpapers\音频反应粒子\` | 预计算 FFT 频谱做「音频反应」（页面拿不到原始波形；M22 起另有预分析频段通道可订阅，见 5b）、粒子性能取舍 |

> `wallpapers/` 不进 git 仓库（素材不随源码分发），所以换机器时要么把壁纸文件夹一起拷走，要么从部署目录抄回来。

---

## 10. 页面拿不到什么（先知道，省得白写）

- **原始音频波形/麦克风**：页面永远静音，拿不到 PCM。但 M22 起有**预分析的频段/能量/节拍**可订阅（`enableAudio()`，见 5b）；不订阅或没装 ffmpeg 时，「音频反应」靠预计算数据（示范壁纸的做法）或从时间推。
- **键盘输入**：不转发。
- **多显示器**：一块屏幕一个表面，页面不知道自己在第几块屏。本机单屏，多屏未验证。
- **窗口/进程能力**：纯网页环境，没有 Node、没有 `require`、不能读写任意文件（`file://` 只能读同目录并 fetch）。

---

## 11. ini 速查（`penguin-wall.ini`，在程序目录里）

改完**重启程序**生效。程序写回 ini 时会保留你手写的键，不会被抹掉。

| 键 | 默认 | 作用 |
| --- | --- | --- |
| `core_node` | 空 | `node.exe` 完整路径。不在 PATH 时必填（音乐/歌词/AI 需要） |
| `ffmpeg_path` | 空 | `ffmpeg.exe` 完整路径。音频分析用，缺了就退化成纯时钟动画 |
| `clock_hz` | `30` | 时钟频率，白名单 **25 / 30 / 50 / 60**，非法值回落 30 |
| `audio_reactive` | 开 | 音频反应总开关；`0` 关（`--no-audio` 是本次启动硬关） |
| `auto_style` | 开 | 自动挑风格档（见 §5c）；`0` 关 |
| `fps` | `30` | **只影响 WPF 那条路**（图片/视频/降级渐变），网页壁纸看页面自己的 rAF |
| `lyric_outline` | 开 | 歌词描边 + 阴影（亮壁纸上白字看不清时用）；`0` 关。内置渲染器与 AI 动画层一起生效 |
| `lyric_outline_width` | `16` | 描边粗细（占字号百分比，4–40） |
| `lyric_outline_color` | `auto` | `auto` 跟字色反着来 / `dark` 黑边 / `light` 白边 |
| `lyric_thumbs` | 开 | 动画库自动缩略图（隐藏页渲染+截图）；`0` 关，已有图不删 |
| `ui_theme` | `v2` | 面板皮肤：`v2` 新墨阶皮 / `v1` 旧皮（回滚用） |
| `llm_*` | — | 模型、网关、超时、提示词版本、情绪画像开关等，见 `README.md` |

> `lyric/` 里是你做的动画，`data/` 里是配置和密钥，`webview2-data/` 是浏览器缓存。
> 前两个别删（`data/` 删了要重新配）；`webview2-data/` 删了会重建，只是下次启动慢一点。
