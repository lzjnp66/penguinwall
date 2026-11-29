# 企鹅壁纸 2 · Penguin Wall

把图片、视频、网页壁纸贴到 **Windows 桌面图标层下面**，带上你 Wallpaper Engine 的创意工坊壁纸、一个播放列表，还有一套会跟着歌走的歌词动画。

![控制面板](docs/img/panel-v2.png)

<p align="center"><sub>控制面板（v2 皮）· 左：壁纸库　右上：实时候选预览　右下：类型/来源/位置与「已应用到桌面」</sub></p>

**[⬇ 下载最新版](https://gitee.com/lzjisyyds/penguin-wall/releases)** · 解压到**普通文件夹**直接双击 `penguin-wall.exe`，无需安装、无需管理员。

---

## 它做什么

| | |
|---|---|
| **真桌面层** | 每块屏一个隐藏宿主窗口，`SetParent` 进 Explorer 的 `WorkerW`——壁纸在图标**下面**，不是盖在上面。点图标、拖文件都正常。 |
| **三种壁纸** | 网页（HTML/CSS/JS，能吃 Canvas/WebGL）、视频、图片。**Wallpaper Engine 的「场景」不渲染**——只放它自带的 `preview.gif`/`preview.jpg` 当预览，原因见下面「壁纸类型」。 |
| **直接读 WE 库** | 自动扫 Steam 创意工坊（AppID `431960`）和你自己的 `projects\myprojects`，订阅的壁纸不用重新导入。 |
| **六张内置动态壁纸** | 首次启动自动铺好，装完就有东西看。 |
| **播放列表** | 按顺序或随机轮换、到点自动换；关掉面板它照样跑，退出才停。 |
| **歌词层** | 内置渲染器 + 可替换的自定义动画层；一键置顶到所有窗口之上（背景透明、点击穿透）。 |
| **AI 写歌词动画** | 两段式：先出**情绪画像**（label / arousal / palette / 分段强度），再把画像注入提示词写动画脚本。每首歌的配色跟着歌的情绪走。 |
| **音频反应** | 歌一开始，边车用 ffmpeg 离线分析（8kHz 单声道 → 8 段对数频带 + 能量 + 节拍 + BPM），渲染器按 `bands/energy/beat` 真实起伏；也能据此自动选风格档。 |
| **动画库缩略图** | 库里每份动画自动拍一张缩略图（隐藏页渲染 + 截图），脚本改了自动重拍，丢了自动补。 |
| **嘴不吵的界面** | 中性墨阶外壳，强调色让给当前歌曲的情绪色；字阶/圆角/焦点/对比度都是写死的可测值；`prefers-reduced-motion` 分类型处理，并有一颗可见的「暂停动效」按钮。 |

---

## 下载与安装

**最新版**：[Releases](https://github.com/lzjnp66/penguinwall/releases) → 下载 `penguin-wall2-v1.3.0.zip`（约 2.1 MB）。

1. 解压到**任意普通文件夹**（例：`D:\penguin-wall2\`）。
   - ⚠️ **不要**解压到带「低完整性」标签的沙箱目录（某些安全软件/沙箱的下载区）。那种目录里 Windows 会拒绝把壁纸贴到桌面，程序会弹窗告诉你换个位置跑。
2. 双击 `penguin-wall.exe`：控制面板弹出，壁纸同时出现在桌面图标层下面。
3. 关掉面板 ≠ 退出——壁纸继续跑，托盘图标可以叫回面板；要退出用托盘菜单的「退出」。

## 系统要求

| | |
|---|---|
| 系统 | Windows 10 / 11 x64（WPF + WebView2） |
| .NET Framework | 4.8（Win10 1803+ / Win11 自带） |
| WebView2 运行时 | Win11 自带；Win10 若未装，装 [Evergreen Runtime](https://developer.microsoft.com/microsoft-edge/webview2/) |
| **Node.js** | **音乐、歌词、AI 写动画需要**。在 `PATH` 里，或在 `penguin-wall.ini` 写 `core_node=<node.exe 完整路径>`。不装也能用壁纸部分。 |
| ffmpeg（可选） | 音频分析（频段/节拍/BPM）需要。在 `PATH` 里或 ini 写 `ffmpeg_path=<ffmpeg.exe 完整路径>`。没有就退化成纯时钟动画。 |

> 只想要壁纸、不要音乐和 AI？上面 Node 与 ffmpeg 都可以不装。

## 命令行（给测试和自动化用）

```text
penguin-wall.exe --window              预览窗口模式，不接管桌面
                 --paused              启动即暂停
                 --file <壁纸路径>     直接指定一张壁纸
                 --music-lx <wy:id>    自动播放某首歌
                 --ui-shot <png>       到点截面板（配 --ui-shot-at / --seconds）
                 --library-selftest <目录> <tracks.json>   纯逻辑自检，不开窗
```

---
## 快速开始

1. 程序在 `E:\penguin-wall2\`（**必须在普通目录里**，见下面「为什么挂不上桌面」）。
2. 双击 `penguin-wall.exe`：控制面板弹出，壁纸同时出现在桌面图标层下面。
3. 关掉面板 ≠ 退出：壁纸继续跑，图标在托盘里，双击托盘图标可以叫回面板。
4. 把图片 / 视频 / HTML 丢进 `E:\penguin-wall2\wallpapers\`，或在设置里「添加文件夹」，再点「重新扫描」。

想自己做壁纸或者自己写歌词动画，看这两份教程（`docs\` 也由 `build.cmd` 一起拷到程序目录）：

- [`docs/wallpaper-guide.md`](docs/wallpaper-guide.md) —— 壁纸制作教程：最小网页壁纸、`project.json` / `wallpaper.json` 字段、参数系统、鼠标、弹窗压过桌面图标、调试手段与常见毛病。
- [`docs/lyric-renderer-guide.md`](docs/lyric-renderer-guide.md) —— 歌词动画教程：`penguin.lyric/1` 契约、文档结构、时钟怎么用、能画到什么程度（以及「拿不到音频波形」这件事）、`docs\samples\lyric-sandbox.html` 离线调动画。

窗口可以**拖四边/四角缩放**（WebView2 是原生子窗口，四周留了 6px 让边缘可命中），尺寸记在 `penguin-wall.ini` 里，最小 1080×680；启动时会自动收进当前屏幕的可用区域，不会顶到屏幕外。标题栏右上三个按钮是 HTML 画的：最小化、最大化 / 还原、关闭（关闭＝收进托盘，不是退出）。

首次启动会自动建 `wallpapers\`（里面已带六张内置动态壁纸，其中「参数演示 · 极光」演示参数系统）和 `penguin-wall.ini`（记住当前壁纸和各项设置）。

---

## 界面

**库**：壁纸卡片墙，可按 视频 / 网页 / 图片 筛选、按名字搜索。卡片角上标类型，正在用的那张带「正在使用」徽标和描边。点卡片在右侧看详情——视频会**当场播放**、网页会**当场渲染**。详情是键值两列（类型 / 来源 / 分辨率 / 大小，视频再加编码 · 时长 · 容器 / 位置），读不到的值不留一个「—」，而是写清为什么（比如分辨率给的是「还没读到（视频要等解码器探测完）」）；位置用等宽字体、太长中间省略，旁边一颗「在文件夹中显示」。这张正好是桌面在用的那张时，「应用到桌面」按钮换成「● 已应用到桌面」徽标，不再是灰按钮。

**参数**：壁纸可以自己声明旋钮。同目录放一份 `wallpaper.json`：

```json
{ "properties": [
    { "key": "speed", "label": "流速", "type": "slider", "min": 0, "max": 3, "step": 0.05, "default": 1 },
    { "key": "hue",   "label": "色相", "type": "slider", "min": 0, "max": 360, "step": 1, "default": 200 },
    { "key": "glow",  "label": "辉光", "type": "slider", "min": 0, "max": 1, "step": 0.01, "default": 0.6 },
    { "key": "stars", "label": "星点", "type": "toggle", "default": true } ] }
```

选中这张壁纸时，右侧详情里就多出一块「参数」，`slider` / `toggle` / `select` / `text` 四种控件自动生成；拖一下桌面**立刻**变（不重载页面），值写进 ini，下次启动还是你调过的样子。页面侧读值有三种方式，用哪个都行：

```js
window.penguin.properties.hue              // 当前值
window.penguin.onProperty(function (key, value) { ... });   // 订阅（会先把已有的值回调一遍）
window.addEventListener('penguin:prop', function (e) { ... });  // 或者听事件
```

没有 `wallpaper.json` 的壁纸就没有「参数」这一块，什么都不影响。安装目录里带了一张示范壁纸「参数演示 · 极光」（`wallpapers\参数演示\`，四个旋钮都能当场看出变化），抄它最快——壁纸内容本身不进代码仓库（`.gitignore` 里有 `wallpapers/`），所以源码树下要自己建一份。

**播放列表**：勾「启用」后按 `N 分钟` 自动换，可「随机」，可上移下移、立即显示、移出列表；列表为空时「下一张」会在整个库里轮换。

**设置**：
| 项 | 说明 |
| --- | --- |
| 帧率上限 | 24 / 30 / 60。动态壁纸 30 帧足够 |
| 全屏程序在跑时暂停 | 独占全屏游戏 / 播放器时停渲染，切回来自动恢复（默认开） |
| 窗口最大化时暂停 | 按**每块显示器独立判定**前景最大化窗口是否覆盖该屏（≥92% 面积即暂停该屏），默认**关** |
| 添加文件夹 / 重新扫描 | 壁纸来源管理 |
| 开机自动启动 | 写 `HKCU\...\Run`，以 `--tray` 静默启动，只留托盘 |
| 打开日志 / 退出 | 排错和真正退出 |

七个分区（渲染 / 什么时候不画 / 壁纸库 / 音乐 / 歌词 / 系统 / 桌面与任务栏）用的是同一套**卡片头**：标题 + 一句说明 + 一个「?」（长说明点开才看，默认只留一句）。其中第 7 分区提供任务栏透明模式/动态避让/微染、双击桌面空白与全局热键显隐桌面图标，以及多拓扑图标坐标快照的保存/恢复/删除与自动恢复。一行里的控件同高（按钮和下拉框都是 34px），开关看着是 24px 高、点得到的范围有 40px；键盘 Tab 走一遍每一步都有 focus ring；路径、版本号、计数用等宽字体。**窗口窄到 1080 时**右侧预览收到 336 宽，设置卡片自己封顶 980、左右留白对称，脚本卡片的平台 chips 换到名字下面一整行，长名字仍是一行省略号而不是撑破卡片。

**换音源**：`设置 → 音乐 → 音源脚本`。脚本就是 LX 那种 `*.js`（`globalThis.lx` 那套契约），放在**程序自己的 `lx` 文件夹**里（`E:\penguin-wall2\lx`，不在 C 盘）：

- 「添加脚本…」选一个 `.js`，按脚本自己头部的 `@name` 存进来（比如 `星海音乐源.js`），边车随即重启重载；
- 一个脚本是一张**两行卡片**：第一行名字 + 版本 + 状态点（`运行中` / `没在跑` / `已停用`）+ 它**实际报出来的平台**（`kg kw mg qs tx wy`，脚本多长也不换行）；第二行开关 + 「移除」；
- 卡片上方一行汇总「N 个启用 / M 个已装 · 文件夹路径」，再上面一条工具栏（添加脚本 / 打开文件夹 / 刷新状态）与下面的列表左对齐；脚本多时列表自己滚；
- 边车要几秒才报出平台，页面会自己每 2.5 秒问一次（最多 40 秒），不用手点；
- 开关 = 把 `x.js` 改名 `x.js.off`（加载器只认 `*.js`，所以这就是停用）；「移除」= 挪进 `lx\removed`，**不删文件**——脚本里常带卡密，删了就找不回来；
- 只用这里的脚本：**不再读** LX 自己的 `%APPDATA%\lx-music-desktop\LxDatas\user_api.json`，也不会起两个进程重复占平台。想用 LX 里那份脚本，把它复制到 `lx\` 就行。

换脚本要重载边车（约 2–5 秒），正在放的歌和歌词不受影响。

**歌词动画库（一首歌一份动画）**：`设置 → 歌词 → 歌词渲染器` 管的其实是 `lyric\` 这个文件夹和里面的索引 `library.json`。渲染器就是一份 `.js`（契约 `penguin.lyric/1`，怎么写见 `assets\lyric\layer-template.js` 里的注释），**文件名就是歌名**（`lyric\海阔天空.js`），同名自动加 `(2)`、`(3)`。放歌时按这个顺序挑一份注入：

| 顺序 | 怎么算命中 | 日志里写的是 |
| --- | --- | --- |
| 1 | 库里这条绑定了这首歌（`source:id`，比如 `wy:347230`） | `bound wy:347230` |
| 2 | 文件名/头部注释里的歌名和这首歌归一化后一样（同名多份取最新的） | `title` |
| 3 | 库里的"默认动画"（面板「选择文件…」或「用模板做一份」设的那份） | `default` |
| 4 | 都没有 → 内置 `assets\lyric\lyric-layer.js` | `builtin` |

- 归一化 = 去掉括号里的尾巴（`（Live版）`、`【…】`）、标点、空格、大小写，和换源守卫用的是同一份规则（`src/SongKey.cs`）。
- **只在渲染器真的变了才重建页面**：整张专辑共用默认动画时，换歌不会有任何闪动（日志 `lyric: layer kept …`）。换歌时听到的"闪一下"只发生在动画真的换了的那一次。
- 升级上来第一次启动，ini 里原来那套 `lyric_layer=` 指向的文件会被登记成"默认动画"（日志 `library: adopted …`），所以**开箱行为和以前一样**（所有歌一套），再逐首绑定。
- 桌面歌词关着的时候只把选择写进 ini（日志 `lyric: renderer saved -> … (desktop lyrics are off, nothing is rebuilt)`），不重建页面。
- 文件被删了不崩：那一份跳过、退回同名的另一份或默认动画，日志 `library: … is not on disk any more, skipping it`。
- 「内置」这个选项会同时清掉默认动画（`library: default cleared`），否则下一首歌又会挑回原来那份。
- 想回滚整套行为：ini 写 `lyric_library=0`（或命令行 `--no-lyric-library`），就退回"全局一份 `lyric_layer`"的老路子。
- 动画文件头部可以写自描述注释，索引丢了能靠它重建，看起来也清楚（值里允许空格，只按第一个 `=` 切）：

```js
// @penguin-layer name=海阔天空
// @penguin-layer artist=Beyond
// @penguin-layer track=wy:347230
// @penguin-layer contract=penguin.lyric/1
// @penguin-layer source=ai
```

**动画库页（左栏「动画库」）**：`lyric\` 里那些动画文件的一张清单 —— 和设置页那份「歌词渲染器」管的是同一套东西，只是这里能逐份管。左列是每一份动画（文件名、来源/模型、绑了几首、大小，右边角标标着「当前 / 默认 / 文件不在了」），右边是选中那份的详情：文件、歌名、来源、大小与时间、文件哈希 / 正文哈希、契约、风格、「正在放」这句是**怎么匹配上的**（按绑定 / 按歌名 / 默认动画 / 内置）、默认是不是它、以及它绑着哪几首歌（每颗都能点 × 解绑）。

- 「导入…」把外面的 `.js` 拷进 `lyric\`（名字取文件头 `name=`，没有就用文件名）；「整理索引」= 按文件夹里的 `*.js` 重扫（条目 id 会重排，默认动画按文件名找回来，日志 `library: rebuilt 2 -> 2 entries (default m18-改名.js)`）。
- 选中一份之后：**绑到正在放的这首歌**（`library: bound m18-a.js to wy:347230`，详情里立刻多出可点掉的 `wy:347230 ×`）、**设为默认动画 / 取消默认**（`library: default -> m18-a.js`、`library: default cleared (built-in)`）、**改名**（文件跟着改名、头部 `name=` 跟着改：`library: renamed m18-a.js -> m18-改名.js`）、**移除**（挪进 `lyric\removed\`，不删文件：`library: removed …`）；AI 写的那份还多一颗「让 AI 重写这一份」。
- **正在播放页**多一行「这首歌的动画 `X.js`（按绑定 / 默认动画 / 内置）」+「为这首歌写一版」+「换个默认」，不用回设置页。
- 搜索框按文件名 / 歌名 / 歌手 / 模型 / 绑定的歌过滤；提示语跟着视图换（库页「搜索壁纸…」，这一页「搜索动画（文件名/歌名/绑定）…」）。
- 改完立刻生效：正在放的那首跟着换层（`lyric: renderer -> …`），别的歌不动。

**桌面歌词开关**：在**音乐页**（正在播放下面）那条「桌面歌词」上。默认就是开的——放一首歌，歌词自己叠到壁纸底部；关掉之后壁纸页面上不再注入歌词层（ini `lyrics=0`），下次启动还是关着。命令行 `--lyrics` / `--no-lyrics` 是这一次运行的强制开关。

**歌词置顶（M30）**：`设置 → 歌词` 里一颗「歌词置顶」开关（音乐页横条与托盘菜单「歌词置顶」是同一颗，三处改的都是 ini `lyric_topmost`）。开着时歌词动画悬浮到**所有窗口之上**：每屏一个透明分层窗口（`AllowsTransparency` + `Topmost` + `WebView2CompositionControl`），加 `WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW`——点击穿透、不抢焦点、不进任务栏，鼠标划过去不挡下面的窗口。渲染器、时钟、歌词文档与桌面层是**同一份**（跟着动画库按歌换），不参与壁纸切换。**同一时刻只有一层画词**：开着时桌面壁纸层收空文档不再画词（页面不重建、音乐不断，日志 `lyric: desktop layer paused (overlay on)`），关掉立刻交还。让路规则：全屏独占程序在跑时自动隐藏、退出后自动回来（实测）；锁屏走同一套检测（未实测）；**面板自己在前台时也临时隐藏**——所以开完开关在面板上看不到它，切到别的窗口才看得到（开关旁的提示写的就是这句）。重启后状态保持；`--no-lyric-topmost` 是这一次运行的临时关，不写 ini。未验证四项：真点开始菜单、锁屏让路、托盘菜单勾选态（验收跑 `--no-tray`）、多屏每屏一层（本机单屏）。

**让大模型写一版动画**：`设置 → 歌词 → AI 写动画`。先选**服务商**（DeepSeek / OpenAI / Kimi / 智谱 / 通义兼容 / 硅基流动 / OpenRouter / 本地 Ollama / LM Studio / 自定义接口，预设随程序走：`assets\llm-providers.json`）：「刷新模型列表」去问接口的 `GET <base>/models` 把真实模型名拉下来（也能手打），「测试连接」先确认 `/models` 通、再发一次 `max_tokens:1` 的小请求验证模型名（成功显示「可用（23 ms）：deepseek-chat」，模型不收 `max_tokens:1` 时只报「接口可达，模型名未验证」）。填好**密钥**（本地接口可以留空）和想加风格的「额外要求」，然后按「生成并应用」。任何 OpenAI 兼容的 `/chat/completions` 都行：`https://api.deepseek.com/v1`、`https://api.openai.com/v1`、本地 ollama 的 `http://127.0.0.1:11434/v1` 都是这个形状。发过去的是**这首歌的歌词文档**（最多 120 行）+ **现在生效的那份渲染器全文**（没有自定义过就是 `assets\lyric\layer-template.js`）+ 歌名与那句话，没有别的。
回来的东西先去掉 ```js 围栏、用 `vm` 编译一次（语法错就整单失败，不会把坏脚本存下来），再查 `penguinLyric` / `penguin-clock` / `penguin-ack` / `penguin-lyric` 四个合同标记（缺了只提示，照样给你看），然后**存成 `lyric\歌名.js`**（和库里其他文件同一套命名，同名才加 `(2)`）、登记进动画库并**绑定到生成时那首歌**（日志 `library: generated 海阔天空.js for "海阔天空" (bound wy:…)`），再立刻换上。所以同一首歌再点一次是**就地重写它自己那份**（日志 `llm: applied …`，不会多出一个 `(2)`），放别的歌时各自那份不会互相顶掉；面板上那行「这首歌现在用的是 `…js`（AI 写的 · 模型名）」旁边有颗「重写这一份」，**为不在放的歌重写**也行：内核自己用 `source:id` 去 `/v1/lyric` 取词（有缓存就直接回），写完只入库、不打断桌面上的动画（状态行「已存进动画库：…（放到《歌名》时自动用上）」、日志 `llm: stored … not playing`）。模型这一次回来的正文和库里某份**一模一样**时不再写第二份，直接把那首歌也绑到同一份上（日志 `library: same content, reusing …`）——一首动画两首歌用。库关着（ini `lyric_library=0`）时还是老样子：时间戳文件名、不带头、谁也不绑。
**密钥怎么存**：存下之后输入框立刻清空，placeholder 写「已保存 …后四位」，旁边一颗「清除」。真正的内容在 `data\llm-keys.dat`——`PWKEY1` 魔数 + Windows DPAPI（`ProtectedData.Protect`，entropy `penguin-wall/llm-keys/v1`，`CurrentUser`）加密的 JSON，**换 Windows 账号或换机器解不开是预期行为**（面板提示「密钥需要重新输入」，重填一次就行），不会退回明文；每个服务商各存各的。`data\llm.json` 只放「当前是哪个服务商、接口、模型、上次拉到的模型列表」（可读、无密钥）。**面板永远只拿到「有没有密钥」和末四位**，key 只在「内核 → 边车」那一次回环请求里出现，不进日志。
**用一个聚合中转（Magpie）**：服务商下拉第一项是「Magpie 聚合中转 · 一个密钥 · 多个上游」——它自己不连模型，只是把你各家订阅（OpenAI / Anthropic / Google / DeepSeek…）的 key 收在它那边，对外只留一个 OpenAI 兼容入口。所以这里**接口填中转地址**（自建就照格子里那个样子写，比如 `http://127.0.0.1:3425/v1`——示例，以你网关实际端口为准；预设里留空等你填，新装的机器默认仍然选 DeepSeek），**密钥填中转的 token**（上游的 key 只放在中转里，这台机器上就一把；**网关处于本机免 key 信任状态时密钥留空也能直接用**——M31 起预设 `keyRequired:false`，选预设填地址即可，不必绕「自定义接口」）。「刷新模型列表」会把中转背后所有模型拉下来（常常几百条，名字带厂商前缀）：`data\llm.json` 存全量，面板只画前 200 条，**在模型格里打字就是过滤**——空格分开的每个词都要命中，`claude`、`anthropic/`、`gemini 2.5` 都行，下面那行小字跟着写「匹配 3 / 300 个模型」；格子里已经是某个**完整模型名**（不分大小写）时算「已选中」不算搜索——下拉仍列全部模型、小字写「共 300 个模型」，不用先清空就能直接切到别的模型（m33 修复：此前选中后下拉只剩它自己那 1 条，切不动）。中转把上游的错误包一层时也看得懂：`200 + {error}`、`error.type=upstream_error`、`error.code=model_not_found` 各有各的说法，钥匙不对（401/403）不会被误报成「模型不存在」。某个模型这会儿不可用（上游欠费、限流、下架）时**自动换同一份列表里的下一个再试一次**（优先同一厂商前缀），日志 `llm: retry anthropic/claude-3-5-sonnet -> anthropic/claude-3-5-haiku after upstream_error`，成功后面板的模型格与 `data\llm.json` 都跟着换成新的那个，状态行写「换了 X 重试成功」；第二次还失败就照旧报错，并把两个模型名写进那句话里。不想让它换：ini 里 `llm_magpie_retry=0`。
**从老版本升级**：第一次启动时 `data\llm.json` 还不存在、而 ini 里有 `llm_base`/`llm_model`/`llm_key`，就先复制一份 `data\penguin-wall.ini.bak-<时间>`，把它们搬成一个叫「原来的接口」的服务商档案（key 进密钥库），**确认密钥库写成功之后**才把 ini 的 `llm_key=` 删掉（日志 `llm: moved the key from penguin-wall.ini into data\llm-keys.dat`）。密钥库那一刻写不进去（磁盘满 / 文件被占用 / 权限）时**ini 原样保留、不建 `llm.json`**，面板给一行警告写明原因，修好后重启自动再试——绝不凭猜测删掉那份唯一的明文密钥（m33 修复）；面板存密钥/清除密钥遇到写失败也会当面说「密钥没保存上 / 密钥没删掉」，不再假装「已保存 / 已清除」。回滚：删掉 `data\llm.json` 与 `data\llm-keys.dat`，把备份里的 `llm_key=` 抄回 ini，老版本照旧只认 ini。
其它可调项仍在 ini：`llm_hint`、`llm_tokens`（**默认 32000**，M29 收尾第三步 8000→16000、**第四步补修 16000→32000**：带画像 Pass 2 完整脚本 ~22k chars 撞 8000 正文 token 上限被截断，`finish=length` 实证；该网关 max_tokens 记在正文上、reasoning 另计；钳制 256..32000 不动，`core/llm.mjs` 与内核 ini 默认两处同步）、`llm_temperature100`（默认 80 = 0.8）、`llm_timeout`（秒，M31 起默认 300、边车钳 5..600——锚是 qwen3.8-flash 实测单次 174.6s，约 1.7 倍余量；**超时不触发换模型重试**，错误文案会建议调大它或换更快的模型；M29 两段式串行两发，带画像的 Pass 2 更慢时可调大到 600）、`llm_magpie_retry`（默认 1 = 模型挂了换下一个再试一次，只对可重试错误；超时不算）、**`llm_mood_pass`**（M29 情绪画像两段式：默认 1=开，Pass 1 出画像进库 + Pass 2 带画像写动画；**=0 回单段**——只发一次请求、条目不带画像，M24 行为原样）、**`llm_prompt`**（M24 提示词版本：默认空=外置模板 `assets\prompts\lyric-animation.md`，当前 **animation-v3**（长度预算：目标 ≤12000 字符、硬上限 16000）；**`=animation-v2` 回退归档旧模板** `assets\prompts\lyric-animation-v2.md`（M29 收尾第四步起，版本头一致才认）；**`=animation-v1` 回内置旧提示词**，回滚开关，日志 `llm: prompt builtin`；改外置 md 即改提示词，按 mtime 重读不用重启）；`llm_base`/`llm_model` 已经搬进 `data\llm.json` 的档案里，ini 里那两行只在迁移之前有意义。请求由边车发出去，面板是 `file://` 页面，不碰 CORS、也不该拿着 key。**H27 起 chat（生成与情绪画像）走 `node:http/https`**：超时完全由 `llm_timeout` 说话（连接/等响应头/收正文一个整体计时器），不再有原生 fetch（undici）自带的隐式 300s headersTimeout——以前非流式响应超过 300s 必被它先掐断，`llm_timeout=600` 形同虚设；现在 600 真能用满。`/models` 与「测试连接」仍是固定短超时（≤60s/30s）的 fetch 快请求，远够不着那层隐式上限，不受影响。**模型使用建议（M29 收尾第四步实测）**：Pass 2 写动画推荐 flash 类模型（如 Magpie 网关的 `bailian-token-plan/deepseek-v4.1-flash-1017`）——token 速率约 4 倍于重推理模型（完整生成 68.5s vs >600s），配 animation-v3 长度预算能产出 ≤12000 字符的完整合格脚本；**但该上游把 max_tokens 记在 reasoning+正文合计上，必须配 `llm_tokens=32000`**——默认 16000 会被默认思考吃光额度、回 502 空回复（「the whole output spent on reasoning」）。**第四步补修已把两处默认都提到位**：`llm_tokens` 默认 32000（`core/llm.mjs` 与内核 ini 默认同步）、`MOOD_MAX_TOKENS` 2000→8000（Pass 1 画像同样会被思考吃光额度）。换模型仍建议先小发验证。不同上游的 max_tokens 口径可能不同（qwen 经同网关是记正文、reasoning 另计），换模型先小发验证。本建议不改任何用户配置。

托盘菜单：**音乐**（当前曲名 / 播放·暂停 / 上一首 / 下一首）/ 暂停·继续渲染 / 下一张 / 打开壁纸文件夹 / 退出。左键或双击图标叫回面板；菜单每次打开前都会按正在放的东西刷新一遍标签。

**媒体键**：默认由企鹅壁纸接管键盘上的播放/暂停、上一首、下一首（`RegisterHotKey`，面板关着也有效，正好配托盘）。这是**独占**的——接管期间网易云、Spotify 之类拿不到这几个键，所以「设置 → 音乐 → 媒体键控制音乐」可以关掉，关掉即刻把键还给系统（写回 ini 的 `media_keys=0`）；`--no-media-keys` 是同一件事的临时开关。

**时钟频率与播放条（M25，ini-only）**：两个高级调参键写在 exe 旁的 `penguin-wall.ini` 里，**面板设置页不暴露、也没有命令行覆盖**——要改就改 ini：

| ini 键 | 默认 | 取值 | 管什么 |
| --- | --- | --- | --- |
| `clock_hz` | 30 | **白名单 25/30/50/60**，非法值记一条 warn 回落 30 | 内核→壁纸页/置顶层的**时钟消息**频率（`penguin-clock` 带 `clockHz`）。别和 `fps` 搞混——`fps` 是页面渲染帧率。改频不重建壁纸表面、不断音乐。时钟用专用线程 + 高分辨率 waitable timer 实现（Win11 24H2 的 `WM_TIMER` 被量化到 15.625ms 网格、`timeBeginPeriod` 失效，`DispatcherTimer` 到不了 30/60Hz——见 HANDOFF H24） |
| `music_tick_ms` | 250 | clamp **100..1000** | 内核→面板的**位置推送**间隔（`musicTick`）。面板视觉流畅由页面 rAF 插值达成，与它解耦；tick 只给基准。100ms 端在 Win11 24H2 上被量化到约 109.4ms（这条定时器仍走 DispatcherTimer） |

回滚旧行为：`clock_hz=25` + `music_tick_ms=1000`（25Hz 时钟 + 1Hz 面板推送）；播放条插值本身没有开关，要整个回退就 `git revert b84fcfb`（纯前端）。

**音频反应（M22）**：

| ini 键 | 默认 | 取值 | 管什么 |
| --- | --- | --- | --- |
| `audio_reactive` | 1 | 0/1 | 音频分析总开关（软关）。`=0`：不请求分析、不下发音频字段，但时钟照发、帧帧 `audioPending:true`，歌词层退词时间节拍（M21）。边车与内核都读它 |
| `audio_analyse_limit` | 480 | 秒，0=整首 | 只分析前 N 秒（默认 8 分钟），避免长音频把边车占住；超出部分按最后一帧 + 节拍层 |

命令行 **`--no-audio`** 是硬关：不请求分析、不下发任何音频字段、**连节拍层也不开**，时钟门退回 M22 之前「仅歌词」（歌词关着的订阅页一条时钟都收不到），并透传给边车。**与 `audio_reactive=0` 行为不同**：软关保留时钟 + 节拍层，硬关全关。分析需要 ffmpeg（`ffmpeg_path`），没有只记一行 `audio: no ffmpeg, beat layer only`，不报错不崩。分析帧率 = 请求时的 `clock_hz`；改频后缓存行 fps 不符即作废重析，过渡期旧行按自己的 fps 服务（`audioIndex` 永远对得上位置）。

**分析驱动自动风格（M23）**：ini **`auto_style`**（默认 1=开）。`=0` 整块关掉：分析照常（M22 音频字段不受影响），但 GET analysis 不带 `autoStyle`、内核不挑候选、tick 不发 `styleIntensity`、条目 `audioReactive` 不写——回 M23 之前行为。v1 未定开关，按项目「能整块关掉」纪律新增。

**动效无障碍（M34）**：ini **`ui_motion`**（默认 1=开）。`=0` 暂停装饰动效：桌面歌词层粒子柱/呼吸缩放/beat 击打/光晕脉冲、面板位移类动画与播放条 rAF 插值（位置退 tick 级更新，必要信息不跟着停）、WPF 图片壁纸慢推与渐变壁纸呼吸。**标题栏「暂停动画/播放动画」按钮写的就是它**（所有视图可见，重启记得）；改 ini 与点按钮等效。与 `audio_reactive` 是**两个开关**：后者关整条音频反应链（分析/频段/节拍层），前者只停装饰动效，音乐播放、歌词文字与已唱高亮不受影响。系统「减弱动态效果」（`prefers-reduced-motion`）是另一条轴——**任何一条说停就停**，按钮恢复不了系统减弱；WPF 侧读的是同一个 OS 设置（`SystemParameters.ClientAreaAnimation`）。色彩/边框/opacity 过渡永远保留；停时元素停在终态（全不透明）。视频/网页内容本身不门（内容非装饰）。渲染器契约新增可选字段 `motion`（时钟）与 `motion`/`renderPulse`（ack/audio() 快照），见 `docs/lyric-renderer-guide.md` 5.8。

**UI 主题（M35）**：ini **`ui_theme`**（缺省 **`v2`**＝新皮；**`v1`**＝回旧皮）。只接受 `v1`/`v2` 两个值，**非法值记一条 warn 回落 `v2`**（日志 `ui: warn ui_theme=<值> not in whitelist v1/v2, falling back to v2`，照 `clock_hz` 白名单同款风格）。内核启动读一次（`Engine.UiTheme`），随 state 推 `settings.uiTheme`，页面给根元素挂 `theme-v1`/`theme-v2` 类（并写 `data-theme`），CSS 据此分两套 token。**v1 是冻结的旧皮**（荧光薄荷 `#45e0c0`、`--radius:12px`、半像素字阶那套），不再维护；v2 是中性墨阶新皮（见 `docs/ui-tokens-v2.md`）。**开关只切配色/字阶/圆角这层皮**，控件结构（原生 select、M34 动效规则、卡片去阴影）两套一致、不回滚。改 ini 后重启生效。**不做浅色主题**。🚧 旧皮要等用户目检认可 v2 之后才删（单独一个 commit），认可前不删。

**性能与电源回滚开关（M39，ini-only）**：

| ini 键 | 默认 | 取值 | 管什么 |
| --- | --- | --- | --- |
| `webview_suspend` | 1 | 0 / 1 | 壁纸暂停或被遮挡时真挂起桌面 WebView2（停 `<video>` + `MemoryUsageTargetLevel.Low` + `TrySuspendAsync`）；`=0` 回退仅设不可见 |
| `panel_suspend` | 1 | 0 / 1 | 控制面板收进托盘或最小化后停 250ms `musicTick` 并将推送合并为脏标记，2s 后挂起面板 WebView2（托盘标题事件保留）；`=0` 退回旧轮询模式 |
| `battery_mode` | `saver` | `saver` / `battery` / `off` | `saver` 仅在系统开启省电模式时自动暂停壁纸与置顶词；`battery` 拔电用电池即暂停；`off` 关闭电源策略（非法值 warn 回 fallback `saver`） |

**任务栏透明与桌面图标整理（M40，默认全关即零开销）**：

| ini 键 | 默认 | 取值 | 管什么 |
| --- | --- | --- | --- |
| `taskbar_mode` | `off` | `off` / `clear` / `blur` / `acrylic` | 非注入 Win32 `SetWindowCompositionAttribute` 任务栏样式（`=off` 零钩子且不触碰系统任务栏；退出或关闭即还原） |
| `taskbar_dynamic` | `1` | `0` / `1` | 开始菜单/搜索在前台或当前屏被最大化窗口覆盖 ≥92% 时动态切换任务栏样式（仅在激活时挂 out-of-context WinEvent 钩子） |
| `taskbar_max_mode` | `acrylic` | `acrylic` / `default` / `keep` | 动态避让时的回退样式（亚克力 / 系统默认 / 保持原样） |
| `taskbar_tint` | `off` | `off` / `mood` / `wallpaper` | 亚克力/半透明背景微染取色来源（关闭 / 当前曲情绪主色 / 当前壁纸采样主色） |
| `desktop_dblclick_hide` | `0` | `0` / `1` | 独立线程 `WH_MOUSE_LL` + `LVM_HITTEST` 检测双击桌面空白处一键显隐桌面图标（非注入 `explorer.exe`） |
| `desktop_icons_hotkey` | `off` | `off` / `Ctrl+Alt+...` 等 | 全局显隐桌面图标快捷键（如 `Ctrl+Alt+I`） |
| `icon_layout_auto_restore` | `0` | `0` / `1` | 分辨率/显示器拓扑变化（`DisplaySettingsChanged`）时自动按当前拓扑匹配并恢复 `data\icon-layouts.json` 快照 |
| `desktop_icons_restore_on_exit` | `1` | `0` / `1` | 退出程序时若曾隐藏桌面图标则自动恢复显示 |

---

## 壁纸类型

| 类型 | 能不能跑 | 说明 |
| --- | --- | --- |
| 视频（MP4 / WebM / MKV …） | ✅ | 先用网页引擎（Chromium）试，再交给系统解码器 `MediaElement`；两个都不行会显示原因卡，不会是黑屏（见下） |
| 网页（HTML） | ✅ | 整页跑在 WebView2 里，CSS 动画 / Canvas / WebGL 都行 |
| 图片（JPG / PNG / BMP / WebP / TIF） | ✅ | 加一层很慢的推拉，避免桌面像死图 |
| **场景（`.pkg`）** | ⚠️ 只能放预览 | 见下 |

### 视频播不了的时候（M28）

同一个文件在不同电脑上可能一个能放一个不能——解码器是系统的事，不是文件的事。所以这里不再"猜"，而是**两条路依次试 + 失败必须说出原因**：

1. **先问文件是什么**：探测走 ffprobe（用 ini 里 `ffmpeg_path` 旁边的 `ffprobe.exe`，或 `ffprobe_path=` 直接指），日志一行 `video: probe <文件> codec=… profile=… pix_fmt=… 1920x1080 duration=… audio=… container=… size=…`；面板「详情」里的**编码 / 时长 / 容器**就是它，分辨率也靠它补（以前视频这一格是「—」）。
2. **两条路**：
   - 网页引擎（WebView2 里的 Chromium）：能解 VP9 / AV1 / WebM，`.mp4 .m4v .webm .ogv` 都能往里塞。桌面歌词开着时视频本来就在这层页面上，所以这条路是现成的；关着歌词也会走它——**只要探测出系统解码器根本不解这个编码**（vp9 / av1 / vp8），省掉一次注定失败的黑屏。
   - 系统解码器（WPF `MediaElement` → Media Foundation）：mkv/avi/mov/wmv 只能走这里，能不能放取决于装了哪些解码器（H.264 的 mp4 最稳）。
3. **第一次失败**：日志 `video: failed <文件> hresult=0xC00D11B1 msg=… size=…`（以前只写一句本地化的中文消息，看不出是哪类失败），然后**自动拿同一个文件换另一条路再试一次**，日志 `video: media foundation refused … retrying the same file in webview2`。
4. **两条都不行**：桌面换成**原因卡**——文件名、探测到的编码、两个解码器各自的原话、一句建议（常见的就是换 H.264 的 mp4，或 `ffmpeg -i in.webm -c:v libx264 -pix_fmt yuv420p out.mp4` 转一份）。日志 `video: both decoders refused …`。
5. **面板预览**同理：视频预览用 `preload="metadata"`，播不了就把 `MediaError.code` 翻成人话（"解码失败（编码不支持或文件损坏）"），并退回缩略图，不再是黑块。

想单独确认一个文件，最省事的是 `ffprobe -v error -show_entries stream=codec_name,profile,pix_fmt -of json 文件`。ffprobe 不是必需的：找不到它就只能靠运行时结果（照样有 hresult 与原因卡），只是面板里的编码会显示「没有探测（找不到 ffprobe）」。

### 网页壁纸的鼠标互动

桌面壁纸层在图标后面，收不到真实鼠标消息。所以内核以 25 Hz 轮询 `GetCursorPos` + 三个按键状态（`Pointer.cs`），把坐标和按键边沿 `PostWebMessageAsJson` 送进页面；每个文档创建时注入一段 bridge 脚本（`Sources.cs` 里的 `Bridge`），把它重新派发成**真实鼠标会产生的整串事件**：先 `pointerdown` 再 `mousedown`，`pointermove` / `mousemove`，`pointerup` / `mouseup`，最后只补一次 `click`（Chromium 的 click 本身就是 PointerEvent，两种都派会跑两遍）。工坊里那些按 `pointerdown` / `pointermove` 写的互动壁纸（比如荷塘观鱼：点水面投鱼食）不需要改一行代码就能用。

- 坐标换算：屏幕物理像素 → 该显示器的 DIP → 页面 CSS 像素（页面和桌面分辨率按 125% 缩放时也对得上）
- 悬停在元素之间切换时补 `pointerover` / `pointerenter` / `pointerout` / `pointerleave`，页面靠 hover 才出现的控件也能出来
- `setPointerCapture` 对合成 pointerId 会抛异常，bridge 把它兜住，页面自己的拖拽逻辑不会中断
- 另外暴露了 `window.wallpaperMouse.position()` 供页面主动查询
- 页面切到后台（壁纸暂停 / 被全屏程序遮挡）时自动 detach，不再推送
- **没有**实现的：键盘输入、滚轮、多点触控 —— 这些 WE 有，这里暂时没有

### 页面自己的界面会浮到图标上面

壁纸层在桌面图标窗口**下面**，所以网页壁纸弹出的 `<dialog>`、模态卡片、全屏层会被桌面图标盖住（荷塘观鱼的「POND JOURNAL」排行榜就是这样）。bridge 会盯着 DOM：只要页面出现需要置顶的东西——`<dialog open>`、`[aria-modal]` / `[role=dialog]`、或者 `position: fixed` + `z-index ≥ 500` 且覆盖屏幕 18% 以上的元素、`document.fullscreenElement`——就通知内核，内核把这块屏幕的表面 `SetParent` 到 `Progman` 并置顶，**临时盖住桌面图标**，直到页面收回为止（`Surface.SetAboveIcons`）。

- 抬起来的那段时间页面收到的是**真实鼠标**（点对话框里的按钮、拖滑块都正常），所以合成光标推送同时停掉，避免一套事件两条来源
- 界面收起来后表面回到 `WorkerW` 里，图标照旧；换壁纸 / 暂停 / 退出时也会先归位
- 判定是通用的，不针对某张壁纸：工坊里任何用 `<dialog>` 或 div 模态的面板都适用


### 场景（.pkg）为什么不再显示

`.pkg` 是 Wallpaper Engine 自己的引擎产物：里面是它编译好的着色器、粒子系统、材质和场景图，只有 WE 的 DirectX 引擎能解释；换个程序想"播放"它，等于重写 WE 的整套特效管线。

以前的做法是拿**作者随包发布的预览图**顶上去（多数是 `preview.gif`）。实践下来这是错的：预览的机位、缩放和运动跟真场景常常对不上，静态预览更是"点了没反应"，库里因此多出一堆点开没用的卡片。所以现在**扫描时直接跳过场景工程**，日志留一行 `library: skipped scene <目录>`，汇总行 `N wallpaper(s), 0 scene preview(s)` 和 `library: skipped N scene project(s)` 可以对照。

如果升级前桌面正好是场景壁纸，启动时会自动换成第一张能播的壁纸，面板弹一句「场景壁纸已不支持，已切换到…」，并把 ini 里的 `current` 改成新那张。用户文件一个都不动，WE 的工程和工坊内容照旧躺在原处。


| 类型 | 认什么 | 怎么渲染 |
| --- | --- | --- |
| 图片 | `.jpg .jpeg .png .bmp .webp .tif .tiff` | WPF `Image` + 70 秒一轮的极慢推拉 |
| 视频 | `.mp4 .m4v .webm .mkv .avi .mov .wmv` | 静音循环。`.mp4/.m4v/.webm/.ogv` 且有桌面歌词、或探测出系统解码器不支持这个编码时，交给网页引擎（Chromium）播；其余走 WPF `MediaElement`（Media Foundation）。任一路失败会再试另一路，都不行换成原因卡 |
| 网页 | `.html` / `index.html` | WebView2（系统自带 Edge 运行时），CSS/Canvas/WebGL 都能跑 |
| WE 工程 | 文件夹里有 `project.json` | 读 `title`/`file`/`preview`；`type: scene`（或带 `scene.pkg`）的工程**不收录**，见上一节 |

自带三张动态壁纸（全部离线 Canvas，不联网、无外部资源）：`极光雪原`、`深海光带`、`雨窗城市`。

---

## 架构

```
penguin-wall2/
  build.cmd              用系统自带 csc.exe 编译（不需要 .NET SDK）
  src/
    Program.cs           入口、单实例、命令行参数、截图/自测开关
    MainWindow.cs        控制面板窗口（WebView2 承载 ui/）+ postMessage 协议
    TrayIcon.cs          托盘
    Icons.cs             运行时画的应用图标
    Engine.cs            每屏一块表面 + 库 + 播放列表 + 暂停策略 + 守夜定时器
    Surface.cs           一块屏幕的渲染窗口（HwndSource），页面要置顶时抬到图标之上
    DesktopHost.cs       找 WorkerW、SetParent、失败原因翻译成人话
    Sources.cs           图片 / 视频 / 网页 / 场景预览 / 兜底渐变，含注入给网页的鼠标 bridge 与参数通道
    Pointer.cs           全局光标轮询 → 把鼠标位置和按键送进网页壁纸
    Library.cs           扫描目录、解析 project.json、找 Steam 工坊与工程
    Properties.cs        读 wallpaper.json 的旋钮声明、取值校验与类型转换
    Playlist.cs          轮换顺序、随机、间隔
    Thumbs.cs            预览图 → JPEG data URI
    Settings.cs          ini 读写 + 开机自启
    Interop.cs           Win32 / DWM / 完整性级别
    Music.cs             单实例 MediaPlayer：音频与时钟真值（网页那边永远静音）
    Lyrics.cs            选歌词渲染器（内置或自定义，按修改时间重读）、把视频/图片包成临时页、占位歌词文档
    LyricLibrary.cs      动画库：library.json、命名/去重、按歌解析、绑定/默认/改名/移除/导入、头部注释
    SongKey.cs           「同一首歌」的归一化（换源守卫和动画库共用）
    LlmConfig.cs         AI 服务商 / 模型 / 密钥：data\llm.json、预设目录、旧 ini 迁移
    SecretVault.cs       密钥库 data\llm-keys.dat（PWKEY1 + DPAPI，解不开就要重填；写失败如实上报，迁移/面板据此决定删不删另一份）
    Core.cs              Node 边车守护：拉起、1 Hz 探活、退避重启、退出清理
  core/                  Node 边车（只用内置模块，不需要 npm install）
    index.mjs            启动、写连接文件、优雅退出
    api.mjs              /v1/health /v1/now /v1/tracks /proxy /fallback /v1/lx/* /v1/lyric /v1/llm/animation
                         /v1/llm/models /v1/llm/test
                         /v1/charts /v1/chart /v1/playlists /v1/favorites，token 校验 + CORS
    store.mjs            node:sqlite 建库（track / playlist / lyric / state）
    charts.mjs           三个平台的排行榜（网易云 4 份、QQ 3 份、酷狗 3 份），榜单 id 写死，名字优先用接口的
    lyric.mjs            LRC / 增强 LRC / WebVTT / QQ 逐字 → 统一的 LyricDoc（逐行源自动合成逐字）
    proxy.mjs            给 MediaPlayer 的流代理：Range/206、UA/Referer、上游不认 Range 自己切片
    fallback.mjs         Media Foundation 解不了的（ogg 等）用 ffmpeg 转 16-bit WAV，带缓存
    lx.mjs               LX 音源：读 LX 已装好的脚本、一支脚本一个子进程、拷发网络请求、超时
    lx-host.mjs          沙箱：vm 里只给 lx API + 少量标准对象，没有 require/process/fetch/fs
    resolve.mjs          DNS：先问系统，答案是 0.0.0.0/:: 才走 DoH（只换地址，SNI 不变），IPv4 优先
    lyric-api.mjs        音源自己不给词时问平台接口（网易/QQ，无需 key），结果进同一条解析+缓存
    llm.mjs              大模型那一步：拼提示词（歌词 + 参考渲染器）、OpenAI 兼容 fetch、去围栏、语法检查；
                         还有 /models 列表与测试连接（keyRequired:false 时连 Authorization 头都不发）
  assets/llm-providers.json  服务商预设（id/name/base/keyRequired/离线模型名）；文件缺了就退回 LlmConfig 里的常量表
  assets/lyric/
    lyric-layer.js       内置歌词层：居中扫光、上一行/翻译行
    layer-template.js    自定义渲染器模板：复制一份改，用 --lyric-layer 指过去
    demo.html            歌词层演示页（--lyric-demo）
  ui/
    index.html           面板骨架（标题栏 + 左导航 + 主区 + 右侧详情）
    style.css            深色主题
    app.js               五个页面（库 / 播放列表 / 音乐 / 正在播放 / 设置）的渲染与交互，和后端全部走 JSON 消息
    llm-models.js        「AI 写动画」的模型名过滤（纯函数，无 DOM：面板与单测共用这一份；完整模型 id = 已选中返回全列表，部分词才收窄）
  wallpapers/            三张内置壁纸（index.html + project.json + preview.png）
```

**面板 ↔ 内核协议**（`window.chrome.webview.postMessage`）：

```
前端 → 后端  {cmd:ready} {cmd:apply,id} {cmd:next} {cmd:prev} {cmd:pause,value}
             {cmd:settings...} {cmd:playlist,enabled,shuffle,interval,ids[]}
             {cmd:rescan} {cmd:retryAttach} {cmd:addFolder} {cmd:openFolder,path}
             {cmd:music,action,...} 搜索 / 播放 / 暂停 / 上一首 / 下一首 / 拖进度 / 音量 / 平台列表 /
                                     歌单（resolve·import·open·remove·rename）/ 我的喜欢 / 排行榜（charts·chart）
                                     play 带 queue + index + label：那份列表就是顺序播放的队列
             {cmd:llmConfig,base,model,key,hint} 一次存「AI 写动画」那几格（空值 = 不改）
             {cmd:llmProvider,provider} {cmd:llmBase,base} {cmd:llmModel,model} {cmd:llmHint,hint}
             {cmd:llmKey,key} {cmd:llmKeyClear} 每格各自落盘（key 进 data\llm-keys.dat）
             {cmd:llmModels} 刷新模型列表  {cmd:llmTest} 测试连接
             {cmd:lyricAi,provider,base,model,key,hint,songName,songSinger} 存完就发给大模型
             {cmd:drag} {cmd:minimize} {cmd:maximize} {cmd:close} {cmd:quit}
后端 → 前端  {type:state,...}  全量状态（库 / 当前 / 播放列表 / 设置 / 状态 / 音乐）
             {type:status,...} 渲染状态（每 1 秒内的变化才推）
             {type:thumb,id,thumb} 缩略图按需异步补上，先出卡片不卡界面
             {type:musicState,...} 当前曲 / 队列 / 位置 / 音量（换歌、暂停、拖完才推）
             {type:musicTick,...}  默认每 250ms 一次（ini music_tick_ms，clamp 100..1000；M25 起），带位置/播放状态/clockHz；
                                   M22 起可选带音频字段 bands[8]/energy/beat/audioIndex（分析就绪）或 audioPending:true；
                                   页面拿它当插值基准，rAF 画播放条（不是每条 tick 摆一次）
             {type:musicSearch,...} 搜索结果（同名时可带 error）
             {type:musicPlatforms,...} 能搜哪几个平台（`[{source,label}]`，页面画出那排按钮）
             {type:musicPlaylist,...} 解析/导入好的歌单（`{playlist:{id,name,tracks,count}}`，同名可带 error）
             {type:musicPlaylists,...} 我的歌单 chips（rename 之后也推这一条）
             {type:musicFavorites,...} 我的喜欢
             {type:musicCharts,...} 排行榜目录（`[{source,id,name}]`）
             {type:musicChart,...} 取到的一份榜单（`{chart:{id,name,source,tracks,count}}`，失败带 error）
             {type:lyricDoc,doc} 这首歌的 LyraDoc（和桌面那层同一份，面板的歌词页照它高亮）
             {type:toast,text,level}
```

**挂载**：先按 Win11 新布局找 `Progman` 的 `WorkerW` 子窗口；找不到才给 `Progman` 发 `0x052C` 让 Explorer 生出旧布局的顶层 `WorkerW`。**新布局下不发这条消息**——实测每发一次 Explorer 就会多生一个 `WorkerW`，宿主句柄跟着变，画面会被换到新层上闪一下。

**省电**：守夜定时器 1 秒一次，只做四件事：宿主窗口是否还在、要不要重挂、要不要暂停、播放列表到点没有。暂停 = `MediaElement.Pause()` + Storyboard 暂停 + WebView2 `Collapsed`，画面定格不产帧。

**边车（Node）**：`core/` 是一个独立的 node 进程，由 `src/Core.cs` 拉起。端口由系统分配，写进程序旁边的 `data\core.json`（port/token/pid，token 每轮新生成），除 `/v1/health` 外都要带 `?token=`。内核每秒探活一次，进程没了按 1→2→4→8→16→30 秒退避重启；壁纸被强杀时 node 靠 stdin EOF 自己退出，不留孤儿。找不到 node 时只写一行日志（在 `penguin-wall.ini` 里设 `core_node=<node.exe 路径>` 可指定），壁纸本身照常工作，`--no-core` 或 `core_enabled=0` 可整块关掉。

**数据放在哪**：全都在 exe 旁边的文件夹里，一个字节都不写 C 盘（`--portable` 意义上的默认行为）：

| 位置 | 装什么 |
| --- | --- |
| `data\` | `core.json`（边车端口/token）、`core.db`（sqlite：曲目/队列/歌词/状态 + M22 的 `audio_analysis` 音频分析缓存）、`cache\audio`（ffmpeg 转码结果） |
| `lx\` | 音源脚本 `*.js`；停用的 `*.js.off`；「移除」挪进的 `removed\` |
| `lyric\` | 歌词动画：一份 `.js` 一个动画，文件名就是歌名；`library.json` 是索引（绑定/默认/元信息）；「移除」只挪进 `removed\`，不删文件 |
| `tmp\` | 只有包页面/截图这类临时文件，正常路径根本不产生 |

旧版本（把东西放在 `%LOCALAPPDATA%\penguin-wall`）留下的 `core.db`、`cache`、`lx`、`lyric` 会在启动时自动搬到新位置，搬完把空目录删掉；所以升级只丢一次目录，脚本和缓存都还在。

**音频怎么走**：本地文件直接交给 `MediaPlayer`；远端地址一律先换成 `127.0.0.1` 上的 `/proxy?u=`——那样才有 `Range`/206（拖进度靠它）和补齐的 UA/Referer。`MediaPlayer` 打不开的格式（实测 ogg）会先报一次 `music: failed`，随后 `/fallback?u=` 用 ffmpeg 转成 16-bit WAV 再播，转换结果缓存在 `data\cache\audio`。ffmpeg 不在 PATH 时在 ini 里写 `ffmpeg_path=E:\tools\ffmpeg\bin\ffmpeg.exe`。

**LX 音源**：直接吃 LX Music 那种音源脚本，但不用它那个客户端、也不读它的配置。脚本就一份来源：程序自己的 `lx\*.js`（放什么就是什么，也认 `gz_` = base64 + **zlib deflate** 那种存法）。每支脚本跑在**自己的 node 子进程 + 一个 `vm` 上下文**里：只看得见 `lx`（`on`/`send`/`request`/`EVENT_NAMES`/`env`/`utils.buffer`）、console、定时器和 `URL`/`TextEncoder`/`atob` 这一档标准对象，**没有** `require`、`process`、`fetch`、`fs`；它发的每个请求都回到边车代发，白名单就是脚本里自己写死的域名加回环地址，别的域名直接拒（日志 `lx: … tried a blocked host`）。挂载时脚本同步跑、10 秒跑不完就砍；单次询问 25 秒没回应就杀进程重来，不拖累边车；内容完全相同的脚本只起一个进程。

**DNS 出口**：本机把 `yy.zddyr.top`（星海后端）解析成 `0.0.0.0`，但那个地址本身是通的——所以 `core/resolve.mjs` 先问系统，只有答案全是黑洞（或没有答案）时才用 DNS-over-HTTPS 再问一次（默认 `dns.alidns.com`，可用 ini 的 `dns_doh=`（或环境变量 `PENGUIN_DOH`）换，直接跑边车时是 `--doh`），**只换地址，TLS 的 hostname 不变**，只污染 DNS 的过滤拦不住。/v1/health 的 `dns` 字段能看 `dohLookups` 次数。顺手把 IPv4 排在前面：这台机器去某些 CDN 的 IPv6 是不通的，代理超时就出在这里。ffmpeg 转码那条路不自己解析域名，直接走回环代理。

对外路由：`/v1/search?source=&q=&limit=` 搜歌（音源脚本不做搜索，这一层直接问平台，回的是能直接喂 `--music-lx` 的 id；`source` 默认 `wy`，可选 `wy` 网易云 / `tx` QQ 音乐 / `kg` 酷狗 / `kw` 酷我 / `mg` 咪咕），`/v1/search?platforms=1` 只要平台列表（`[{source,label}]`，面板的选择器就靠它），`/v1/lx/sources` 看加载了哪些脚本和它们支持的平台，`/v1/lx/url?source=&id=[&quality=]`、`/v1/lx/lyric`、`/v1/lx/pic` 拿地址/歌词/封面；脚本还没报到（比如刚启动）时回 404 + `pending: true`，内核会等到 20 秒。`POST /v1/llm/models` 收 `{base,key?,keyRequired}`，回 `{models:[…],warning?,ms}`——拿不到列表不算错，原因写在 `warning` 里（预设模型名照常可用）；`POST /v1/llm/test` 收 `{base,key?,keyRequired,model}`，回 `{ok,verified,latencyMs,model,modelCount}`，401/403/404/429 回 502 + 一句人话，模型不收 `max_tokens:1` 时 `verified:false` + 「接口可达，模型名未验证」；这两个路由跟 `/v1/llm/animation` 一样，`keyRequired:false`（本地 Ollama / LM Studio / Magpie 预设，M31 起）时没有 key 就不发 `Authorization` 头。`POST /v1/llm/animation` 是大模型那一步：收 `{base,key,model,lyrics,reference,hint,…}`，还可以带 `models:[…]`（同一份档案的模型列表）和 `retry`（默认开）——某个模型回的错误可重试（`model_not_found`、上游 429/5xx、`error.type=upstream_error`，包括被包在 `200 + {error}` 里的那种）时，它换列表里的下一个模型再发一次，回 `{script,warnings,usage,retried,usedModel,attempts,ms}`（`usedModel` 是最终真用的那个名字，`attempts` 是换掉的那个的说辞）；`retry:false` 就一次定输赢。key 只在这次回环请求里出现，不落日志。`GET /v1/charts` 列出十份榜单（`[{source,id,name}]`：网易云 4、QQ 3、酷狗 3），`GET /v1/chart?source=&id=[&limit=]` 把一份榜单取成曲子列表（网易云的榜单本身就是歌单，走同一套解析；QQ 走 v8 toplist；酷狗走 mobilecdn 的 `rank/song` 分页，名字从 `rank/list` 找），认不出的平台回 400 + 一句人话。`GET /v1/playlist/resolve?url=` 把歌单链接解析成曲子列表，`POST /v1/playlist/import` 收 `{name,data}`（base64 的 `.lxmc`/`.json`）解 gzip，两者都会先把结果存进 sqlite 再回 `{playlist:{id,name,source,tracks,count}}`；`GET|POST /v1/playlists`（`?id=` 取单个歌单、`{action:'remove',id}` 删、`{action:'rename',id,name}` 只改名，空名 400、没这个 id 404）与 `GET|POST /v1/favorites`（`{action:'add'|'remove',track}`，主键是 `source:id`）管「我的歌单」与「我的喜欢」，回来的曲子已经是能直接播的形状（`source` + 平台 id）。命令行用 `--music-lx wy:347230:320k` 直接出声，音源与 ID 就是 LX 里那份脚本能认的值。取址时同一个 id 会在 `id`/`songmid`/`hash` 三个字段里各给一份——脚本按 `hash ?? songmid ?? id` 取值，酷狗只认 `hash`。

一个实情：本机装的「星海音乐源 v3.2.18」能正常加载（`sources=wy,tx,kg,kw,mg,qs`），但它自己的后端 `yy.zddyr.top` 在这台机器上被 DNS 挡了（解析到 `0.0.0.0`，按 IP 直连也超时），所以它现在对任何请求都回自己的那句「获取服务器令牌失败，请检查网络后重试」——日志里原样带着这句，说明脚本在沙箱里没问题，缺的是网络。修好 DNS/代理，或换一支不依赖自家服务器的脚本，代码不用改。

**面板音乐页**（左栏「音乐」）：最上一排是**平台选择器**（网易云 / QQ 音乐 / 酷狗 / 酷我 / 咪咕，列表由边车的 `/v1/search?platforms=1` 给，不写死在页面里），然后是一排**排行榜**（当前平台的那几份：网易云热歌/新歌/飙升/原创、QQ 巅峰榜·热歌/流行指数/飙升、酷狗 TOP500/飙升/新歌；点一个就把它整份换成队列并从第一首放起，边车路由 `/v1/charts`、`/v1/chart`，都是免 key 的公开接口）+ 搜索框 + 正在放的一首 + 一条「桌面歌词 / AI 歌词动画」横条 + 一行歌单（粘链接 / 导入 `.lxmc`）+ 已存歌单 chips + **三列**（搜索结果或摊开的那个歌单 / 顺序播放 / 我的喜欢）。进入这一页，右边的壁纸预览整块收起来（`ui/app.js` 给 `.app` 加 `no-side`），内容区吃满整行——歌单、队列、收藏三份列表比预览有用。**歌单**：粘一个网易云 / QQ 音乐 / 酷狗的歌单链接按「解析歌单」，或者在 LX 里把歌单导出成 `.lxmc` 再按「导入 .lxmc…」；解析出来的歌单进左栏，同时存进 `data\core.db`（`saved_playlist` 表），所以那排 chips 下次启动还在——点名字再打开、点 ✎ 就地改名（回车或 ✓ 保存、Esc 放弃，只改名字不动 id，歌一首不少）、点 × 从列表里移掉（不动文件）。酷我的歌单改版后要浏览器 cookie，这里直接提示「导出 .lxmc 再导入」，不假装能取。**我的喜欢**：每行尾巴一颗心，存的是 `source` + 平台 id（`favorite` 表），点一下就按这份列表放，加了心的行空心变实心。搜索走边车的 `/v1/search`（这五个平台都不需要 key、cookie 或签名），点一行就放——id 交给已装的 LX 脚本换成地址，地址再走 `/proxy` 交给 `MediaPlayer`，所以拖进度、转码兜底、桌面歌词全都照旧生效。**能搜到什么和能放下什么是两件事**：五个平台都能搜出结果，但星海自带的取流后端目前只对网易云、酷狗、酷我有效（QQ 回「触发人机验证」、咪咕「取流失败」，那是脚本后端的问题，面板会把原话提示出来）；取不到地址时面板会**自动换源**——拿歌名去别的平台搜，但**只认同名的那一首**（名字归一化：去空格标点、去掉括号里的「Live 版」之类，归一化后必须完全一样），搜不到就不放、提示「取不到地址」（候选顺序 `wy,kw,kg,tx`，跳过刚失败的那个源，最多两次）。日志是 `music: switch source tx -> kw:…`，没换成功是 `music: switch source tx -> kw skipped: 没有同一首歌（…）`。这条守卫是为了**不偷偷换歌**：顺序播放时一首歌失败，绝不能变成另一首。这是面板自己的兜底，不是 LX 在换源，`auto_switch_source=0` 可以关掉。**顺序播放只有一份列表**：第三列标题就写着它现在放的是谁（`来自 网易云热歌榜` / `来自 我的喜欢` / `来自 搜索结果`），点任何一行都是「把这一整列当队列」送给内核，内核记住 `queueLabel` 跟着推回来；自动下一首只在这份列表里走，播歌单的时候不会串到别人的歌。队列由内核保存（不是页面），因此**收起面板后一首放完会自动开下一首**；页面默认每 250ms 收一条 `musicTick` 当插值基准（ini `music_tick_ms`），播放条由 rAF 插值 + `transform:scaleX` 平滑推进（M25），不整页重渲染。`--music` / `--music-lx` 起的播放也算一条单曲队列，所以面板一打开就能看到它在放什么。

**正在播放页**（点正在放的那首歌的封面 / 标题，或音乐页 transport 上的「歌词 ›」）：左边大封面，右边标题 / 歌手 / 专辑 / 来源标签 /「按「X」播放 · 第几首 / 共几首」/ 可拖的进度条 / 上一首·暂停·下一首·音量·心·AI 写动画·「‹ 歌单与队列」，下面整份歌词按播放位置高亮并自动居中（和桌面那层同一个算法：`t = 位置 + offset`，取最后一个 `start <= t` 的行），**点一句就跳到那句**。这份歌词文档由内核推给页面（`{type:lyricDoc,doc}`，就是桌面那层那份 LyraDoc），所以**桌面歌词关掉时面板也有词**。自己用滚轮翻到别处时不会被拽回去，底部给一颗「回到正在唱的那句」；换歌自动恢复跟随。这一页同样把右栏预览收起来（`no-side`），左栏高亮的还是「音乐」。

**歌词**：歌词层**默认就开着**——放歌（面板点一首，或命令行 `--music-lx`）桌面底部就有歌词，不用加参数；`--no-lyrics` 或音乐页那条「桌面歌词」开关可以关掉。音源脚本能顺手给 `lyric` 就用它的（星海把歌词塞在取流响应里，而它的后端常常不给，这时边车改问平台自己的歌词接口：网易、QQ，都不需要 key，`/v1/lyric` 的 `from` 字段会写 `script` 还是 `platform`），拿到文本后边车把 LRC / 增强 LRC / WebVTT / QQ 逐字四种写法解析成一份文档（`schema: lyra.lyric.v1`，每行都带逐字时间轴，逐行的源按字数加标点停顿合成），翻译行按时间对上就往里塞，然后缓存在 sqlite 的 `lyric` 表里（同一个 ID 第二次直接命中，`?refresh=1` 强制重取）。拿到文档的内核按 ini `clock_hz` 推时钟（M25 起默认 **30 Hz**，白名单 25/30/50/60，非法值 warn 回落 30；消息带 `clockHz`，页面不猜频率）、每秒收一次页面回执，页面照着文档自己扫光；重建挂载后文档会自动补发，不会再退回内置那 10 句演示词。

**自定义歌词动画**：歌词层就是一份注入到页面里的 js，换掉它等于换掉整层动画。`assets/lyric/layer-template.js` 是一份带注释的完整模板（左对齐、紫青渐变扫光、翻译在上、行下进度条），复制一份改，然后：

```
penguin-wall.ini:  lyric_layer=E:\my\layer.js
或命令行:          penguin-wall.exe --lyrics --lyric-layer E:\my\layer.js ...
```

**改完不用重启**——渲染器按 (路径, 修改时间, 大小) 缓存，换壁纸、面板点「重试挂载」或下次启动就会读新文件；日志里两行可以对照：`lyric: layer <路径> (<字节>, <修改时间>)` 和页面自己报的 `lyric: page renderer penguin.lyric/1`。契约 `penguin.lyric/1` 只有四条：监听 `penguin-clock`（时钟频率由 ini `clock_hz` 配置，M25 起默认 30 Hz；消息带 `clockHz` 字段，别写死频率；**M22 起可选带音频字段** `bands[8]`/`energy`/`beat`/`audioIndex`——8 段 0–255 对数频段 60Hz–4kHz、总能量 0–255、节拍 0/1、帧索引=floor(positionMs/1000×分析fps)；没就绪时改带 `audioPending:true`，页面退词时间节拍层）和 `penguin-lyric`（整份文档）、每秒回一条 `penguin-ack`（带 `positionMs`/`seen`/`version`，M25 起可选带 `clocks`——累计收到的时钟条数，M22 起可选带 `audioMode`——渲染器当前降级档位 bands/beat/words/static，内核都记进 drift 日志供测实收帧率与降级档）、暴露 `window.penguinLyric.setDoc/setClock/position/hasDoc`、文档按 `lines[].words[]` 画（时间单位是秒）。新字段都是**只加不改**，老渲染器不认识就忽略，契约版本不升。以后契约升级只换版本号，内核记录但不阻断；自定义文件读不出来会自动回落内置渲染器并记一行日志。

---

## 编译

```bat
build.cmd
```

产物 `bin\penguin-wall.exe`，依赖只有 exe 同目录的三个 WebView2 dll（`lib\` 里有，build 自动拷），不需要 .NET SDK，不需要安装任何东西。

**编译完会自动部署**：`build.cmd` 最后把 exe、dll、`ui\`、`runtimes\`、`wallpapers\`、`README.md` 复制到部署目录（默认 `E:\penguin-wall2`），打印 `DEPLOYED -> ...`。部署目录可以覆盖，换台机器不用改脚本：

```bat
set PENGUIN_DEPLOY=D:\penguin-wall-2
build.cmd
```

> ⚠️ **运行 `E:\penguin-wall2\penguin-wall.exe`，不要运行 `bin\` 里那一份。** 源码目录 `E:\deepseekworkspace` 带低完整性标签，在那儿编译/运行的 exe 也跟着变成低完整性，挂不上桌面。从 `bin\` 启动时程序只会弹一个提示框告诉你该双击哪个文件，然后退出。

仓库里**不含 `wallpapers\`**（壁纸素材不随源码上传，`.gitignore` 里排掉了）：克隆下来是空库，程序启动会自己建目录。把图片 / HTML / 视频丢进去，或在设置里「添加文件夹」指向 Wallpaper Engine 的 `workshop\content\431960`，库里就有内容了。

**接手继续开发**：先读仓库根目录的 `HANDOFF.md` —— 目标与完成度、架构、每个技术决策的原因、踩过的坑与未修复项、下一步待办（含验收标准）、本地运行与发布，都在那儿；`PLAN.md` 是按模块逐条的开发记录与证据。

> 面板的 HTML/CSS/JS 在启动时被合成**单个文档**写到 `%TEMP%\penguin-wall\`，用随机文件名打开。这么做是因为 WebView2 会缓存 `file://` 文档（连 query 都忽略），否则改了界面看不到变化。

---

## 验收跑法（tests/）

验收脚本已入库（M32）：**往后所有模块的验收脚本直接写进 `tests/mNN/`，不再留 `E:\tools\media-test\`**（历史原件保留作档案）。跑法：

```bat
build.cmd                       :: 先构建并部署（只跑部署副本，不跑 bin\）
node tests\m16b\run.mjs         :: 自包含的一套：假 OpenAI 接口，不依赖音乐/网络/音源脚本
node tests\m28\run.mjs          :: 编码矩阵：需要 ffmpeg，fixture 缺了自动现造
node tests\m25\run.mjs          :: 下发频率 + 播放条：需自备音源脚本 + 网络，约 6 分钟（最终 57/57，F CPU 增量 1 SKIP）
node tests\m22\run.mjs          :: 音频反应 C1：边车分析+缓存（本地合成音轨，不起 GUI，约 30 秒）
node tests\m22\run-c2.mjs       :: 音频反应 C2+像素：真 exe 十跑（含软关退档实证与像素随能量变化），约 5.5 分钟，不打网络音源
node tests\m22\run-c3.mjs       :: 音频反应 C3：渲染器四档降级沙盒（headless Edge，约 1 分钟）
node tests\m23\run.mjs          :: 分析驱动自动风格：真 exe + 本地合成三轨（lively/calm/steady），约 5 分钟，不打网络音源
node tests\m24\run.mjs          :: 提示词外置 + 失败重试：假 OpenAI + 沙箱真边车 + 真 exe GUI 四跑，零 token（要 ffmpeg；R 组要音源脚本 + 网络取词）
node tests\m24\run.mjs --dry    :: m24 静态自检（不动用户目录、不起程序）
node tests\m33\run.mjs          :: 模型选择器选中后仍列全部（M34 改写版 20 条，假接口 6 模型，约 1 分钟，零 token）
node tests\m34\run.mjs          :: 模型选择器原生化 + 动效无障碍（87 条：CDP 可信按键沙盒 + 真程序两跑，要 Edge + ffmpeg，约 3 分钟，零 token）
node tests\m34\run.mjs --dry    :: m34 静态定档（不起浏览器/真程序，含部署哈希核对）
node tests\m30\run.mjs --dry    :: 歌词置顶：静态自检（完整跑需自备音源脚本 + 网络）
node tests\m39\run.mjs          :: M39 性能优化专项（S 静态 13 + D headless Edge 画布零重绘 12 + R 真程序挂起/睡眠/策略 9 + Z 现场 10 = 44 条）
node tests\m39\run.mjs --dry    :: m39 静态定档（不起浏览器/真程序，含部署 SHA-256 核对）
node tests\m40\run.mjs          :: M40 任务栏透明与桌面图标整理（S 16 + D 无头 Edge 5 + R --m40-selftest/钩子/GUI 7 + Z 现场 11 = 39 条）
node tests\m40\run.mjs --dry    :: m40 静态定档（不起浏览器/真程序，含部署 SHA-256 核对）
```

- 各套前置条件（哪些要 ffmpeg、哪些要使用者自备音源脚本、哪些要网络、哪些自包含）、环境变量覆盖表（`PENGUIN_DEPLOY` / `PENGUIN_FFMPEG` / `PENGUIN_LX_SOURCE` 等）、fixture 现造方法，全在 **[`tests/README.md`](tests/README.md)**。
- 音源脚本常带卡密、用户密钥/壁纸/AI 动画含隐私，**一律不入库**；需要音源的套件运行时自备检测，缺了如实 SKIP。日志/截图等产物进 `tests/mNN/out/`（gitignored）。
- M32 入库轮真跑：**m28 ALL PASS 42/42**、**m16b ALL PASS 43/43**（`llm-keys.dat` 跑前跑后均 284 字节，用户资产原样放回）；其余套件该轮只做配置化与静态检查，未真跑的不写已验证。

---

## 命令行参数

日常双击即可，下面是调试和自测用的：

| 参数 | 作用 |
| --- | --- |
| `--tray` | 静默启动（开机自启用这个），只有托盘 |
| `--file <路径>` | 直接播放这一张 |
| `--fps N` | 帧率上限 |
| `--paused` | 启动即暂停 |
| `--seconds N` | N 秒后自动退出 |
| `--ui-shot <png>` | 用 DevTools 协议截面板本身（最可靠，不需要窗口在最前） |
| `--ui-shot-at N` | 截图在第几秒拍（默认 5 秒；测面板上点出来的状态时用） |
| `--shot <png>` | 抓面板窗口所在的屏幕区域 |
| `--desktop-shot <png>` | 抓整个虚拟屏幕（配 `--tray` 看桌面效果） |
| `--snapshot <png>` | 6 秒后把桌面渲染面抓成 PNG（WPF 内容，网页壁纸抓不到属正常） |
| `--eval-file <js>` | 在面板里执行一段 JS，用来测协议 |
| `--music <文件或URL>` | 用桌面之下的音频播放器播这个歌（网页壁纸永远静音，声音只能从这里出） |
| `--music-volume N` | 音乐音量 0–100（先开 2–3 试声音） |
| `--music-lx 源:ID[:音质]` | 让 LX 音源脚本自己去解析这首歌的地址再播，例如 `--music-lx wy:347230:320k`（音质默认 320k） |
| `--lyrics` | 这一次运行强制叠歌词层（默认就开着；网页壁纸直接注入，视频/图片包成同页播放） |
| `--no-lyrics` | 这一次运行不叠歌词层（面板上那个开关写的是 ini `lyrics=`，两个都别加就是 ini 说了算） |
| `--lyric-layer <js>` | 钉死这一份渲染器（相对路径以 exe 目录为准，也可以写在 ini 的 `lyric_layer=`）。钉住之后动画库不抢，日志 `lyric: layer pinned by --lyric-layer` |
| `--no-lyric-topmost` | 这一次运行不建置顶歌词层（ini `lyric_topmost=` 不动；面板/托盘那颗开关写的才是 ini） |
| `--no-lyric-library` | 关掉按歌匹配，退回"全局一份"（等于 ini `lyric_library=0`） |
| `--library-selftest <folder> <tracks.json>` | 不开窗口：把这几首歌的解析结果和几个名字的命名结果打到日志（`library: "海阔天空" -> 海阔天空.js (bound wy:347230)`），用来验证优先级 |
| `--prop 键=值` | 临时盖掉壁纸的一个参数（可重复），只影响这次运行，不写 ini |
| `--lyric-demo` | 用内置演示页看歌词层本身 |
| `--lyric-shot <png>` | 8 秒后用 DevTools 协议把歌词页截成 PNG（桌面上看不出来的靠它） |
| `--no-audio` | 硬关音频反应（M22）：不请求分析、不下发音频字段、连节拍层也不开，时钟门退回「仅歌词」；透传给边车。与 ini `audio_reactive=0`（软关，保留时钟+节拍层）行为不同 |
| `--no-core` | 不启动 Node 边车 |
| `--no-media-keys` | 不抢媒体键（等同 ini 里 `media_keys=0`），照常播放 |
| `--no-tray` / `--no-dialog` / `--no-we-library` | 关托盘 / 关弹窗 / 不扫 WE 库 |
| `--simulate-power <saver\|battery\|ac>` | 模拟系统省电/电池/插电状态（测试用，不写 ini） |
| `--test-surface` | 无 `Progman` 隔离桌面下保活测试表面（测试用） |
| `--no-taskbar` | 本次运行硬关任务栏透明样式与 WinEvent 钩子（不改 ini） |
| `--m40-selftest` | 在单实例互斥锁之前运行 M40 结构体偏移/真实 WCA/ABGR/热键/布局存储自测并退出 |

---

## 这次验证到什么程度

| 项 | 证据 |
| --- | --- |
| 挂到桌面（新布局） | `attach: new layout, WorkerW child of Progman = 20860` → `adopt: ok, child=50842 host=20860 rect=0,0 1920x1080`，同一进程内不再反复重建 |
| 视频壁纸在桌面上**真的出画** | `--snapshot` 抓桌面渲染面，得到 Gargantua 的真实视频帧（`snapshot -> desk-video.png 1536x864`） |
| 网页壁纸在桌面上真的出画 | 整屏截图里桌面区域出现「雨窗城市」的虚焦光斑；面板里的 iframe 预览渲染出「极光雪原」 |
| WE 工坊库接入 | `library: 16 wallpaper(s), 20 scene project(s) skipped`，16 张里 12 张来自 `workshop\content\431960`，卡片封面是工坊自带的 `preview.jpg` |
| 面板 = 真实 HTML（不是死图） | CDP 截图 `docs/img/panel-v2.png`：库、缩略图、视频在右侧**实时播放**、标题栏、筛选计数全在 |
| 面板 → 内核协议 | `--eval-file` 发 `apply` / `playlist` / `setting`：日志出现 `engine: apply <mp4>`、`ui: playlist ids=3`，ini 里 `playlist=...`、`fps=60`、`pause_maximized=1` 全部落盘 |
| 播放列表到点换图 | 间隔 30 秒跑 42 秒：`20:11:33 playlist: rotating to gargantua...` → `engine: apply ...Gargantua_BGM.mp4` |
| 面板上换音源 / 换歌词动画 | `E:/tools/media-test/m10/run.mjs` **37/37**：装真脚本（v3.2.19）→ `lx: 星海音乐源 ready, sources=wy,tx,kg,kw,mg,qs` → 面板 `● 运行中`；停用/启用只改文件名、移除只挪进 `lx\removed`；歌词渲染器在 内置 → 自定义 → 内置 → 模板 之间切换，页面回执依次 `penguin.lyric/1 → /1+my → /1 → /1+my`；音乐页「桌面歌词」开关关掉 → `lyric: desktop lyrics off (panel)`、打开 → 重新注入并回执 renderer，ini 落 `lyrics=1`；`lx`/`lyric`/`data` 全在程序文件夹里，`%LOCALAPPDATA%\penguin-wall` 不再出现。截图 `m10/settings-sources.png`、`m10/music-lyric.png` |
| 放一首歌桌面就有歌词 | `E:/tools/media-test/m11/lyrics-on.mjs` **10/10**：真网络真脚本 `--music-lx wy:347230:320k`（**不加 `--lyrics`**）→ `lyric: asking wy:347230` → `lyric: doc 46 lines, 642 words, format=lrc` → 页面回执 `penguin.lyric/1`，`--lyric-shot` 抓到的画面上真的有两行歌词（`m11/default-on.png`）；加 `--no-lyrics` 同一首歌照放，日志里一条 `lyric:` 都没有 |
| 让大模型写一版歌词动画 | `E:/tools/media-test/m14/llm-animation.mjs` **26/26**（假 OpenAI 接口，真程序真边车）：面板填四格 → `llm: asking fake-model at http://127.0.0.1:…/v1 ref=…（当时生效的那份渲染器）lyrics=46 lines` → 接口收到 `POST /v1/chat/completions` + `Bearer` + `stream:false` + `max_tokens=8000`，提示词里真有歌词文档、参考渲染器全文和「满屏大字」→ `llm: applied E:\penguin-wall2\lyric\ai-lyric-…js (8397 bytes)` → `lyric: renderer -> …` → `lyric: layer …ai-lyric-…js`，面板状态 `已换上 ai-lyric-…js（8.2 KB，0.0 s）`，存下来的文件就是模型答案（围栏已去）、**日志里没有 key**；再启动一次 ini 仍指向它、桌面回执 `page drift=0ms`（`m14/ai-layer.png`）；接口回 401 时只留一行 `llm: failed: 模型接口拒绝了这个 Key（HTTP 401）`、一个文件都不写。面板截图 `m14/ai-block.png`；单测 `node --test core/test/` **17/17** |
| AI 服务商 / 模型 / 密钥（M16） | `E:/tools/media-test/m16b/run.mjs` **43/43**（假 OpenAI 接口同时给 `/models` 和 `/chat/completions`，真程序真边车）：首次启动就把 ini 的三行 `llm_*` 迁成「原来的接口」档案——`data\penguin-wall.ini.bak-…` 里还有原文、ini 里 `llm_key=` 消失、日志 `llm: moved the key from penguin-wall.ini into data\llm-keys.dat`；面板选「自定义接口」→ 填接口/模型/密钥/额外要求 → 「刷新模型列表」`拿到 2 个模型`（datalist 里真是 `panel-model,panel-model-2`）→ 「测试连接」`可用（7 ms）：panel-model` → 「生成并应用」`已换上 ai-lyric-…js`；假接口侧看到 `GET /v1/models` 与 `POST /v1/chat/completions`，`Authorization` 是刚存的那把、`model` 是选中的那个；落盘事实——`data\llm.json` 的 `custom` 档案带 base/model/上次的模型列表且全文没有密钥，`data\llm-keys.dat` 是 `PWKEY1` 开头的 300 字节密文、**全文找不到 `sk-`**，ini 里没有 `llm_key=`，日志里 `sk-` **0 行**；重启一次面板仍 `已保存 …ghij`、provider/base/model 都对，再生成一次用的是从 DPAPI 解出来的密钥；点「清除」→ placeholder 变「本地接口可以留空」→ **没有密钥也能生成**，假接口确认那次请求没有 `Authorization` 头（本地 Ollama / LM Studio 这条路）。重排后的那一块见 `m16b/ai-block.png`：服务商下拉 + 刷新/测试 + 模型 datalist（能挑能手打）+ 接口 + 密钥（已保存 + 清除）+ 额外要求 + 生成并应用。单测 `node --test core/test/` **31/31**（新增 4 项：`modelsUrlOf` 四种 base 写法、`/models` 三种返回形状、`keyRequired:false` 不发 Authorization、401 的一句话错误与 `max_tokens:1` 降级）。回归：m14 AI 整条链、m15 歌单、m16 正在播放页、m10 音源、m17（自检 + 真程序）、m21、m27、m28 **全部 ALL PASS** |
| AI 写的动画按歌入库（M19） | `E:/tools/media-test/m19/run.mjs` **49/49**（假 OpenAI 接口三种回答 + 真程序真边车；开跑前把 `lyric\` 里的 `.js` 与 `library.json*` 整体挪进 `m19/fixture/`，跑完原样放回，所以库里真是一张白纸）：放 `wy:347230` → 面板「生成并应用」→ `library: generated 347230.js for "347230" (bound wy:347230)`、文件第一行 `// @penguin-layer name=347230`、`library.json` 那条 `source=ai`/`trackKeys=["wy:347230"]`/`model=m19-model`/`sha256≠scriptSha256`（头部不算进正文哈希）、ini `lyric_layer` 指过去、状态 `已换上 347230.js（8.7 KB，0.0 s）`；面板那行「这首歌现在用的是 **347230.js**（AI 写的 · m19-model）」+「重写这一份」（截图 `m19/own-animation.png`）按一下 → **再一次写到同一个文件**（`llm: applied` 两条、没有 `347230 (2).js`、文件里是第二次那版）；换 `wy:186016` 生成 → 另一份 `186016.js` 绑 `wy:186016`，两份并存；对**不在放的** `wy:347230` 发 `{cmd:"libraryRegenerate"}` → `library: regenerate "347230" needs its own lyrics (wy:347230)` → `llm: stored … not playing`，这一段日志里**一条 `llm: applied` 都没有**（桌面动画不被打断）、文件 mtime 与正文哈希都变了、ini 仍指着 B；再让假接口把 A 现在的正文原样回一次 → `library: same content, reusing 347230.js (bound wy:186016)`、一个文件都没多写、索引条目数不变、那份同时绑两首歌（`["wy:347230","wy:186016"]`）；401 → `没成功：模型接口拒绝了这个 Key（HTTP 401）：invalid api key`，文件与索引一个字都没动。回归：m14 **ALL PASS**（那条固定在 `lyric_library=0` 的老落盘路径上跑）、m16b **ALL PASS**、m16.5 **43/43**、单测 **38/38** |
| 面板「动画库」页（M18） | `E:/tools/media-test/m18/run.mjs` **82/82**（真程序真边车，四次启动；开跑前把 `lyric\` 里的 `.js` 与 `library.json*` 整体挪进 `m18/fixture/`，跑完原样放回，所以是从空库开始）：左栏「动画库」点得开（`probe: nav true`）、页头 `动画库`、搜索框提示语跟着换成「搜索动画（文件名/歌名/绑定）…」、空库有话说；导入两份 → `library: imported m18-a.js from m18-a.js`、列表两行、详情「来源 = 导入的」+ 文件哈希/正文哈希、索引里两条 `source=import` 且**不自动绑定、不抢默认**；搜索 `b` → 只剩一行、页头 `2 份动画 · 匹配 1`，清空回两行（`m18/lyb-list.png`）；放 `wy:347230` 按「绑到正在放的这首歌」→ `library: bound m18-a.js to wy:347230` → `library: "347230" -> m18-a.js (bound wy:347230)` → `lyric: renderer -> …m18-a.js (bound wy:347230)`，面板打「当前」、详情里挂出可点掉的 `wy:347230 ×`、页头 `正在放：347230 · 按绑定`；换 `wy:186016`（B 没有专属动画）「取消默认」→ `library: default cleared (built-in)` + `library: "186016" -> (builtin)`，「设为默认动画」→ `library: default -> m18-a.js` + `library: "186016" -> (default) m18-a.js` + `lyric: renderer -> …m18-a.js (default)`（`m18/lyb-default.png`）；改名 → `library: renamed m18-a.js -> m18-改名.js`、旧文件没了、新文件第一行 `// @penguin-layer name=m18-改名`、正文一字未动、绑定与默认都还挂着；「整理索引」→ `library: rebuilt 2 -> 2 entries (default m18-改名.js)`（默认按文件名找回来）；给 b 绑 B → `library: bound m18-b.js to wy:186016`，点 × 解绑 → `library: unbound m18-b.js from wy:186016` + `library: "186016" -> (default) m18-改名.js`；移除改名那份 → `library: moved m18-改名.js -> removed\m18-改名.js` + `library: removed …`、索引只剩一条、默认跟着没了、B 回到 `(builtin)`、提示「文件没删，随时能捞回来」（`m18/lyb-after.png`）。回归：单测 **38/38**、m19 **49/49**、m14 **ALL PASS**、m16b **ALL PASS**、m16.5 **43/43**、m17 自检 **ALL OK** |
| 设置页重排 + 右侧预览（M26） | `E:/tools/media-test/m26/run.mjs` **58/58**（真程序真边车，两次启动：1360×860 与 1080×680；`lx\` 里三份脚本——一份真星海、一份名字长到 68 字的、一份普通停用的）：库里挑一张不是当前的 → 点「应用到桌面」→ `probe: badge shown=已应用到桌面 h=36 applyShown=false applyDisabled=true`，按钮换成徽标；预览详情 `facts=类型 网页 来源 本地 分辨率 还没读到（视频要等解码器探测完） 大小 5 KB 位置 …在文件夹中显示`，**没有裸的「—」**、位置是 `Cascadia Mono`、旁边有「在文件夹中显示」（`dims`/`bareDash` 都数出来）。设置页 `rows=HF,HF,HF`（每个脚本都是「头 + 脚」两行）、三张卡 `states=on,off,off`、真脚本 `chips=6`（`kg/kw/mg/qs/tx/wy`）、摘要 `1 个启用 / 3 个已装 · E:\penguin-wall2\lx` 在一行、工具栏三颗按钮 `add,openFolder,list` 与列表**左对齐**（`align=146/146`）；整页 `doc=1348/1348` 无横向滚动，`cardOver=0 chipsOver=0`，超长名 `longScroll=975/611`（被省略号收住而不是撑破）；`sections=7 heads=7 mores=4 h3s=7`（统一卡片头 + 「?」）、`switch=40 smallSwitch=40`（点击区 ≥40px）、`btn=34 select=34`（同高）、`tabular=tabular-nums`、`lxList=auto/340px`（列表自己滚）、`focusRules=4`；Tab 顺序 `n=37 focused=10/10 ordered=36/36 first=setFps`，藏起来的按钮和徽标都不在序列里、四个「?」进得去。行为不变：`ui: lx toggle 星海音乐源.js -> false` → `off=3 count=0 个启用 / 3 个已装` → `-> true` → `on=1 chips=6 count=1`，`ui: lx list` 照发。窄窗 `side=336 content=644`、`doc=1068/1068`、`cardOver=0 chipsOver=0`、`align=138/138`、`switch=40 smallSwitch=40`、facts 同样没有裸「—」。截图 `m26/settings-1360.png`（284 KB）、`m26/settings-1080.png`（216 KB）。回归：单测 **38/38**、m10 **37/37**（唯一改动是那条按老文案写死的断言）、m16b **ALL PASS**、m19 **49/49**、m18 **82/82**、m14 **ALL PASS**、m16.5 **43/43**、m17 自检 **ALL OK**、m28 **ALL PASS** |
| 歌词层置顶（M30） | `E:/tools/media-test/m30/run.mjs` **ALL PASS (58/58)**（真程序真边车，日志 `m30/acceptance-run-m30fix4.log`）：面板开关开 → `lyric: overlay on` → `lyric: overlay shown`，覆盖层扩展样式实测 `lyric: overlay styles=0x080800A8`（含 `WS_EX_TRANSPARENT 0x20`）；桌面层同时 `lyric: desktop layer paused (overlay on)`（同一时刻只有一层画词）。**点击穿透真敲**——记事本分段真敲 48 行标记词，读回 `384/384 uniq=48`（`PASS E2 … [{"tokens":"384/384","uniq":48,"frontFixes":0,"ms":43726,"shot":"183KB"}]`）；**歌词带高度真双击** → UIA 选中的词=点击行标记、选区矩形含点击 y、全程前台=记事本（`PASS E3 … [{"sel":"e2ln30","click":"287,816","tokenOk":true,"rectOk":true,"fgOk":true}]`）。全屏程序 → `PASS F2 render off -> 全屏程序`，让路期间音乐不断（`PASS F3 [{"n":4,"maxGap":2037,"back":0,"playing":true}]`），退出全屏 `PASS F4 lyric: overlay shown` 回来；关掉 → `lyric: overlay off`、桌面层 `resumed` 接回真歌词；重启按 ini 恢复（`lyric: overlay restored`）。截图（都在 `E:/tools/media-test/m30/`）：`overlay-on.png` 177KB、`overlay-off.png` 139KB、`settings-on.png` 359KB、`cycle-off.png` 243KB、`desktop-layer-active.png` 1535KB、`desktop-layer-paused.png` 1444KB、`restored.png` 172KB、`settings-restored.png` 358KB、`notepad-typed.png` 183KB、`focus-back.png` 163KB、`fullscreen-back.png` 197KB。回归：单测 **38/38**、m10 **37/37**、m18 **82/82**、m19 **49/49**、m26 **58/58**、m28 **ALL PASS (42/42)**。**未验证四项**：真点开始菜单（E2b/E3b）、锁屏让路、托盘菜单勾选态（验收跑 `--no-tray`）、多屏每屏一层（本机单屏） |
| 验收资产入库（M32） | commit `a0285b1`（38 files changed, 6209 insertions(+)，**产品代码零改动**）：八套验收脚本（m10 m14 m16b m18 m19 m26 m28 m30）进仓库 `tests/`，`tests/lib/env.mjs` 统一读 8 个环境变量并给本机默认值（`PENGUIN_DEPLOY`/`PENGUIN_FFMPEG` 等），大 fixture 现造（`tests/m28/make-fixtures.mjs` 补上原来漏掉的 `f-vp9.mkv`，字节与原件一致）。入库轮真跑两套自包含：`tests/m28/run.mjs` **ALL PASS (42/42)**（日志 `tests/m28/out/acceptance-run-m32.log`）、`tests/m16b/run.mjs` **ALL PASS (43/43)**（日志 `tests/m16b/out/acceptance-run-m32.log`；关键原文 `PASS data\llm-keys.dat starts with PWKEY1 [300 bytes]`、`PASS llm_key is gone from penguin-wall.ini`、`PASS the panel key never reached the log`、`PASS the local request sent no Authorization header`）。其余六套只做配置化与静态检查（m30 `node --check` 30 个 js/mjs、两份 ps1 `Parser::ParseFile`、`--dry` 全过；m10/m26 要使用者自备音源脚本，m14/m18/m19 要部署 `lx\` + 网络，m30 还要 ffmpeg + 约 5 分钟无人抢前台的桌面，详见 [`tests/README.md`](tests/README.md)），**未真跑的不写已验证**。安全：用户资产与密钥零入库——真密钥在内存比对 36 个入库文件**零命中**、禁类扩展名文件 0 个、`git check-ignore` 双向验证（9 条产物全挡、20 条代码全放行）；现场 `llm-keys.dat` **284 → 284**（测试密文由 `putBack` 自动还原）、用户备份原位、`E:\tools\media-test\` 原件全部保留未动（回退底牌，清理待定）。过程中修一个**测试侧** bug：`--file` 必须传反斜杠路径，否则 `Engine.Find()` 按库条目 Id 匹配不上会退回默认壁纸，m28 大视频两条断言假失败（首跑 40/42 → 修后 42/42，产品未改）。回滚：删 `tests/` 即可，纯增量 |
| Magpie 原生适配（M31） | `tests/m31/run.mjs` **ALL PASS (48/48)**（日志 `tests/m31/out/acceptance-run-m31.log`；假接口 + 真程序 GUI 三跑 + 边车直调 + 真网关 smoke）：**A** 选预设「Magpie 聚合中转」+ 填地址 + **空 key**——活 DOM 占位符 `http://127.0.0.1:3425/v1（示例，以你网关实际端口为准）`、「测试连接」`可用（12 ms）：magpie-m1`、「AI 写动画」`已换上 ai-lyric-….js`，`/models` 与 chat 都**没有 Authorization 头**，日志 `llm: provider magpie keyRequired=False key=none`，`llm.json` 落 magpie 档案（不绕 custom）；**C** 对照组第一发 429 → `llm: retry magpie-m1 -> magpie-m2` 换模型重试成功（重试机制是好的）；**B** ini 不放 `llm_timeout`（吃 C# 默认 300）+ 假接口挂死 → 300 秒后 `没成功：这个模型想了 300 秒还没写完…可以在 penguin-wall.ini 里调大 llm_timeout（最高 600 秒），或换个更快的模型`，**生成请求只发了一发**（max_tokens:1 的测试 ping 不计）、全程无 `llm: retry`（B 组生成开始后经面板 toggle 暂停音乐、跑完恢复，避开既有边车崩溃 bug——流媒体上游 5XX 时 `core/fallback.mjs` ffmpeg 兜底 unhandled rejection 致 exit(1) 重启，HANDOFF §4.5 第 8 条，非 M31 引入、未修）。边车直调（计时器捕获）证默认 300000 / 999000→钳 600000 / 1000→钳 5000 各只试一次、`retryable:false`、文案正确；真网关 `test()` 无 key 打 127.0.0.1:3425 **895ms verified=true**。**真生成（174s+ 烧 token）未跑如实标注**。现场：`llm-keys.dat` 284→284、用户 `llm.json` 与 ini 逐字节还原、`lyric`/`lx` 清单不变。回归：单测 **38/38**、m16b **43/43**、m28 **42/42**；m10/m18/m19/m26/m30 未跑（前置见 `tests/README.md`）。回滚：magpie 两处 `keyRequired:true` / `llm_timeout=180` / 钳制上限回 300 / 原占位符 |
| 下发频率 + 播放条（M25） | `tests/m25/run.mjs` **ALL PASS 57/57，1 SKIP**（F CPU 增量无可靠自动化口径，如实未验证；日志 `tests/m25/out/acceptance-run-c2.log`；C1 `8a7d959` + C2 `b84fcfb`）：`clock_hz` 白名单 25/30/50/60 默认 30、非法 warn 回落；`music_tick_ms` 默认 250 clamp 100..1000；A3 10s `musicTick` **40 条/10040ms**；**A4 面板侧插值误差 err95=16.4ms / errMax=17.8ms**（门槛 <50）；**A5 rAF 回调内 JS 耗时 paint95=0.1ms / paintMax=0.5ms**（门槛 <2）；D1 拖动 / D2 暂停（frozen=true spread=0）/ D3 歌词点击 seek / D4 换歌（reset=true）**回跳全为 0**；**30/60Hz 各跑一次**：桌面 ack `clocks` 斜率 30 档 **28.4Hz**、60 档 **58.7Hz**（60 档 ticks=40、err95=16.4、paint95=0.2），回滚档（25+1000）ticks=10、clocks 22.7Hz；老渲染器兼容实测无报错（`clockHz`/`clocks` 只加不改）。E 截图四张（`tests/m25/out/e-default-ui.png` 227KB、`e-rollback-ui.png` 227KB、`e-default-desktop.png` 772KB、`e-rollback-desktop.png` 783KB，E1–E4 全 PASS）是**保守对照**：回滚档只降基准更新频率，**插值仍然开着**——不是「关掉插值的对比」，真实差异被低估而非高估（1Hz 基准下 err95 仍 16.2ms），视觉对比留人工。**环境发现 H24**：Win11 24H2 `WM_TIMER` 量化 15.625ms 且 `timeBeginPeriod` 失效，`DispatcherTimer` 永远到不了 30/60Hz（以前的 25Hz 也没真到过）——C1 用专用线程 + 高分辨率 waitable timer 解决，实测桌面实收 30 档 28.7 / 60 档 59.2 / 25 档 23.9。回归（C1/C2 两轮均真跑）：单测 **39/39**、m16b **43/43**、m28 **42/42**、m33 **27/27**；`llm-keys.dat` 284→284、用户 `llm.json`/ini 逐字节原样。回滚：ini `clock_hz=25`、`music_tick_ms=1000`；手感单独 `git revert b84fcfb` |
| 真频段音频反应（M22） | m22 三段 **C1 `tests/m22/run.mjs` 39/39 + C2 `tests/m22/run-c2.mjs` ALL PASS 61/61（0 SKIP）+ C3 `tests/m22/run-c3.mjs` ALL PASS 40/40 = 140/140**（日志 `tests/m22/out/acceptance-run-m22-c{1,2,3}.log`；C1 `542bda0` + C2 `dc539cd` + C3 本次提交）。边车 ffmpeg 离线分析（8kHz 单声道 → 8 段 60Hz–4kHz + energy + beat + BPM，`audio_analysis` 缓存 fps 不符即作废重析）→ 内核按 `clock_hz` 搭 `penguin-clock`/`musicTick` 同频下发 → 内置/模板渲染器四档降级（bands→beat→words→static）。**真程序实测**：30s≈900 帧（clocks 斜率 30.0Hz）、seek 60s 后 audioIndex=1838 跟上、暂停 2.4s 窗 ai/e 极差 0、**像素随能量变化**（能量起伏轨响/轻两跑：响段粒子柱彩色像素 **26120** vs 轻段 **0**，整帧通道差>24 像素 **3.51%**，drift `audio=bands`）；桌面层/置顶层/面板 tick **三处同源**（暂停窗逐值相等）；改频 30→60 边车重析 5700 帧 @60fps 过渡不漂移；**两开关差异**：`--no-audio` 硬关订阅页 0 帧时钟（连节拍层也不开）vs `audio_reactive=0` 软关 630 帧 audioPending（K5 软关+内置渲染器 drift `audio=words` 实证退档）；无 ffmpeg 只记 `audio: no ffmpeg, beat layer only` 不崩；老渲染器吃新字段零报错（契约 `penguin.lyric/1` 不升版本）；沙盒 rAF 回调 p95 0.3ms（内置）/0.4ms（模板）< 2ms。**CPU 增量 <5% 无可靠自动化口径，如实未验证**；本轮全用本地合成音轨（不打网络音源）。回归（C3 轮真跑）：单测 **48/48**（+9 音频）、m16b **43/43**、m28 **42/42**、m33 **27/27**、m25 **57/57，1 SKIP**（第一遍 55/57 是已登记的 clocks 死时间测量伪影，第二遍全绿，见 `tests/README.md`）；`llm-keys.dat` 284→284、用户 `llm.json`/ini 逐字节原样、core.db 既有 8 张表完好。回滚：ini `audio_reactive=0` / `--no-audio`；渲染器单独换回旧版即可 |
| 分析驱动自动风格（M23） | `tests/m23/run.mjs` **ALL PASS 60/60**（S 静态 8 + B 真边车 7 + R 真程序 37 + Z 现场 8；日志 `tests/m23/out/acceptance-run-m23.log`）：三条本地合成轨落三档——bpm 138/energy 211/brightness 0.431→lively 强度 1.4、energy 39.6→calm 0.5、bpm 112/energy 155.5→steady 1.0；日志写清判断依据、条目 `audioReactive` 落盘、面板详情「风格档/音频强度」+ own bar「自动风格」徽标、桌面探针逐帧对表 bad=0；**优先级保护专门断言**（bound/title 档 siSeen=0、日志 `skipped (matched by bound, binding/title priority protected)`、带 tier 但有绑定的条目既不被挑也不当候选）；`auto_style=0` 字段消失回旧行为、老渲染器零报错、`--no-audio` 连分析都没有。回归：单测 69/69（+21）、m16b 43/43、m28 42/42、m33 27/27、m22 C1/C2/C3 39/61/40、m25 57/57 1 SKIP（第一遍 54/57、第二遍 55/57 死时间伪影，第三遍全绿，判据未改）。**未验证**：CPU 增量 <5%（无自动化口径）、真网络歌曲长时听感、多屏 |
| AI 提示词外置 + 失败重试（M24） | `tests/m24/run.mjs` **ALL PASS 64/64**（S 静态 14 + B 真边车 27 + R 真程序 14 + Z 现场 9；日志 `tests/m24/out/acceptance-run-m24.log`；假 OpenAI 接口 + 沙箱真边车 + 真 exe GUI 四跑，**不打真网关、不跑真生成、零 token**）。三条关键证据：**① 失败重试**——一次语法错触发重试并最终落盘（B4 恰好两次请求、第二次带「上次的问题：」+ 错误原文、system/user 与第一次逐字相同；R2 真程序链路重试后 `已换上 347230.js`）；契约缺 3 标记也重试、**第二次仍失败才报失败**（B5 恰好两次、不无限重试）；缺 1 标记不重试（B6）。**② `{{clockHz}}` 注入真值**——30/60 两档线上提示词都是实际频率（B1c/B2，非法 45 回落 30 B3，R1b/R4 真程序），还掉横跨 M25→M22→M23 的「每 25 Hz」口径债务；音频就绪喂真摘要（B9 bpm=138、352 chars ≤2KB）、没就绪不编数字（B10/R1c）。**③ 日志无 key**——边车 + 真程序四跑日志全量硬断言（B11/R5，39790 chars）。回滚实证：`llm_prompt=animation-v1` 回内置旧提示词（B7/R3，`llm: prompt builtin` + 条目 prompt=animation-v1）、模板文件缺失自动回内置（B8）。回归（本轮真跑）：单测 **69/69**、m16b **43/43**、m14 **26/26**、m19 **49/49**、lib 自测（`tests/lib/restore-llm-key.selftest.mjs`）**27/27**（日志见 [`tests/README.md`](tests/README.md) M24 轮表）；**其余套件（m10/m18/m22/m23/m25/m26/m28/m30/m31/m33）按约定留到 M24→M29→M20 收尾统一跑**——不是漏跑。**未跑**：真生成（烧 token，约定不跑）、CPU 增量（无自动化口径）。现场：`llm-keys.dat` 284→284、用户 `llm.json`（active=magpie 双档案）/ini/core.db* 逐字节原样、`lyric\` 6 份原位、无残留进程。回滚：ini `llm_prompt=animation-v1` 或删外置 md（自动回内置）；整块 `git revert` |
| 预览缩略图与维护（M20 + 收尾） | ✅ **已交付（2026-11-25）**：动画库每份脚本自动拍缩略图（隐藏 WebView2 走 `docs/samples/lyric-sandbox.html?layer=…` + CDP 顶层截图）→ `lyric\thumbs\<id>.png`；`thumbs\index.json` 记 sha256，**内容变自动重拍**、**丢图自愈补拍**、**失败显式**（`thumbState=failed` + 「预览失败」徽标，不留半截图）；行头像位与详情都显示预览；ini **`lyric_thumbs=0`** 关闭回滚；全程 async 不阻塞播放。`tests/m20` **41/41**（零 token） |
| 情绪画像 + 两段式生成（M29 C1+C2 + 收尾第一至八步） | ✅ **已交付（2026-11-24）：主观记录获用户确认，验收全部达成**。历史：🚧 **H27 已修、收尾第四步已跑（2026-11-24）：换 flash 模型 `bailian-token-plan/deepseek-v4.1-flash-1017`（GET /models 核对真实 id，裸 id 不在列表）+ 提示词 animation-v3 长度预算（≤12000 字符/硬 16000，v2 归档可经 `llm_prompt=animation-v2` 回退，硬契约一条未丢、配色分离不退回）——600s 时间瓶颈被换模型解决（Pass 2 ~74s vs qwen >600s，token 速率 ~4×），但该上游 max_tokens 记 reasoning+正文合计、默认思考吃光 16000 额度 → 两发 502 空回复仍无产物（Pass 1 2000 档同病退启发式，HANDOFF §4.5 第 17 条）；余量 1 发定性 32000 档已验成立：68.5s finish=stop 8423 chars 完整合格脚本（reasoning 13207+正文 3141，palette/强度/MOOD 头全命中）。真套件 16/23，像素/落库/H1/H2/H3 未达成，「5 首主观」实际 0 首——仍未标 ✅，剩 MOOD_MAX_TOKENS 提档/reasoning 降档（待批）+ llm_tokens=32000（ini 可配已验）+ 复跑 4 发（需预算）**。回归 core **123/123**（+4）、m29 **69/69**、m24 **64/64**、m19 **49/49**、m31 **48/48**、wait-window **16/16**；现场 keys 284→284、ini 396B sha a50fb66e 逐字节、llm.json 506B 双档案（用户配置零触碰）、9 表 26 首、无残留。以下为历史记录（第二步：配色分离提示词起效，真画像色相差 [0]175.0°/[1]171.8°/[2]176.9° 全 ≥60°；Pass 2 三次输出 ~22–23k chars 全截断，真套件 13/22；H27 修复真生成成立 299.5s/536.7s 完整响应；回归 core 115/115）：假模型 `tests/m29/run.mjs` **ALL PASS 69/69**（S11+B26+R23+Z9，含 Pass 2 注入断言：画像四字段原样进 user message / 五条要求 / `// MOOD:` 头真值 / 无画像不注入 / system 原样）+ core 单测 **106/106**；回归链（C2 收尾轮真跑，日志尾实测）m16b **43/43**、m24 **64/64**、m14 **26/26**、**m19 41/49（8 FAIL——套件 behavior 队列未给 M29 Pass 1 留位错位，非产品回归证据，修套件+复跑归收尾轮，不写通过）**。**真生成 4 发实测**（`tests/m29/run-real.mjs`，真 Magpie 网关 qwen3.8-flash，预算恰好 4 发无重试）：燃 `wy:347230` / 悲 `wy:65538` 的 Pass 1 两发都 `finish=stop source=pass1`（63.2s label=燃 arousal=0.72 / 35.9s label=怅 arousal=0.26，arousal 差 0.46>0.4）；**Pass 2 两发都在 ~302s 死于 `Headers Timeout Error`，无产物**——根因 H27：Node fetch（undici）headersTimeout 默认 300s 先于 `llm_timeout=600` 的 AbortSignal 触发（网关非流式响应头等模型写完才发），M31 上限 300→600 对 >300s 非流式是死代码（HANDOFF §4.5 第 12 条，归下一轮修 + 复跑，需用户批准预算）。**主副歌截图像素断言、跨首截图色相、产物落库未跑到，不写已验证**；套件 15/21（含 Z8 测试口径误报已修：程序自有 lx `.cache` mtime 刷新，sha 与源一致）。2 首口径：v1「5 首主观记录」只计划 2 首（token/时间成本用户已知情）、因 H27 实际 0 首完成。现场：keys 284→284、llm.json/ini/core.db* 逐字节、9 张表、lyric\ 6 份逐 sha256 原位零污染、无残留进程。回滚：ini `llm_mood_pass=0` 回单段 / `llm_prompt=animation-v1`；整块 `git revert` |
| 模型选择器原生化 + 动效无障碍（M34） | `tests/m34/run.mjs` **ALL PASS 87/87**（S 静态 19 + D 面板沙盒 24 + D 渲染器沙盒 16 + R 真程序两跑 19 + Z 现场 9；日志 `tests/m34/out/full-run-2.log`）。模型格换原生 `<select>` + `appearance:base-select` 全定制：点开即见**全部**模型（选项与当前值无关，选中后不再只剩 1 条——`ui/llm-models.js` 整个退役，Bug1 结构性不可能）、换值即提交、picker 浮在 top layer、键盘方向键/Enter/typeahead 真可信事件验（CDP `Input.dispatchKeyEvent`）；不支持 base-select 优雅退化不报错。标题栏可见「暂停动画/播放动画」按钮 + ini `ui_motion`：一点即停装饰动效（歌词层粒子柱/呼吸/beat、面板位移类动画与播放条插值、**WPF 图片慢推/渐变呼吸——扩围已批准**），音乐不断、歌词文字照常、元素停终态；系统「减弱动态效果」另一条轴，任何一条说停就停；色彩/边框/opacity 过渡保留。真程序 drift `motion=1→0→1→0` 与重启 `0→1` 记得暂停态，ini 持久化两跑实证。第一遍 76/86 的 10 条失败全是测试侧口径/时序，未放宽产品判据（H28/H29）。回归逐个真跑：core **104/104**（106−2 filterModels 退役）、m33 改写版 **20/20**、m16b **43/43**、m24 **64/64**、m22 C1 **39/39** / C2 **61/61** / C3 **40/40**、m26 **58/58**（首跑 56/58 定论为驱动脆弱非产品回归：旧 NodeList 连点只有首卡真被点中且首卡恰是当前壁纸，修驱动每轮重查后全绿）、m28 **42/42**（预防性；首跑 29/42 的 13 FAIL 全派生自套件前置缺口 no ffprobe，测试侧补 `ffmpeg_path` 后全绿）。**m19/m29/m31 未跑**（归 M29 收尾，驱动适配未真验如实标注）；真生成/CPU 增量未跑。现场：keys 284→284、llm.json/ini/core.db+wal 逐字节、9 张表 26 首歌单、lyric 6 份原位、无残留进程。回滚：`git revert` 本提交；`ui_motion` 置回默认 1 |
| 正在播放页（歌词）+ 排行榜 + 歌单改名 | `E:/tools/media-test/m16/player.mjs` **22/22 + 33/33 + 2 张截图**：边车侧真网络——`/v1/charts` 十份（网易云 4 / QQ 3 / 酷狗 3）、网易云热歌榜 `网易云热歌榜 200 track(s)`（`wy:chart:3778678`，id 全是数字）、QQ 巅峰榜·热歌 `100 track(s)`（名字来自 `topinfo.ListName`，`songmid` + 时长 + 歌手都在）、酷狗 TOP500 分页翻过 100 首（id 是 32 位大写 hash）、酷我榜单回「现在有网易云、QQ 音乐、酷狗」、没 id 回 400；改名：`.lxmc` 导入后 `{action:rename}` → 名字前后空格去掉、列表和 sqlite 都变了、同 id 的 26 首歌一首没少、空名 400「歌单名不能是空的」、假 id 404「这个歌单不在了」。真面板——音乐页出现 4 个榜单 chip → 点「网易云热歌榜」→ `chart: load wy:3778678` → `chart: "网易云热歌榜" -> 200 track(s)` → `music: panel play wy:1973665667 海屿你 - 马也_Crabbit (index 0 in "网易云热歌榜")`，页面自动跳到 `正在播放`：`lines=80 on=1`（整份词都在、当前行高亮）、标签 `网易云 / 按「网易云热歌榜」播放 · 1 / 200`、大封面 + 进度条（`progress=yes`）+ 心 + AI 按钮 + 返回都在，左栏仍高亮「音乐」、右栏预览 `display:none`；点第 9 句 → `music: panel seek 27270ms` 且高亮换到那句；自己滚一下歌词 → 自动跟随暂停并冒出「回到正在唱的那句”，点它 `back=false on=yes` 恢复；点心 → `favorites: added`、播放页那颗心立刻实心；回音乐页点「我的喜欢」里那一行 → `music: panel play wy:… (index 0 in "我的喜欢")`、页面标签变成 `按「我的喜欢」播放 · 1 / 1`；歌单 chips 上 ✎ → 就地输入框（旧名字在里面）→ Enter → `playlist: renamed lx:love:… -> "测试改名"`、chip 上就是新名字、输入框消失。截图 `m16/player.png`、`m16/rename.png`。单测 `node --test core/test/` **27/27**（新增 4 项：榜单目录十份不重、名字表查得到/查不到回空串、没 id 与不认识的平台都不发请求、`renamePlaylist` 只改名字不动 id 与歌）。**QQ 榜单**：切到 QQ 音乐 → 3 个榜单 chip → 点「QQ 巅峰榜·热歌」→ `chart: "巅峰榜·热歌" -> 100 track(s)` → `music: panel play tx:002lzYCa14usQ5 慌啥子嘛 (赵本山版) (index 0 in "巅峰榜·热歌")` → 星海后端回 `failed: 后端失败: 触发人机验证` → `music: switch source tx -> wy:3451961424 ("慌啥子嘛")`，放出来的还是原名 `慌啥子嘛 (赵本山版)`（归一化后同名才算「同一首歌」）。回归：m11 10/10、m12 搜索框正常、m13 9/9、m14 26/26、m15 27/27 + 18/18、m7 音乐页 16/16、m7 自动下一首 9/9 |
| 歌单与我的喜欢（音乐页） | `E:/tools/media-test/m15/playlists.mjs` **27/27 + 18/18**：边车侧真网络——QQ 手机分享链接 → `薛之谦 158 track(s)`、网易云 → `华语经典100首 99 track(s)`、酷狗 → `周杰伦出道26周年 194 track(s)`、酷我回「导出 .lxmc 再导入」、垃圾链接 / 空框各一句人话；附件那份 `.lxmc` → `list__name_love` **26** 首（25 tx + 1 kw）；存库带 count、按 id 打开、未知 id 404、删歌单生效；我的喜欢加/重复加/删都按预期。真面板——切音乐页 `no-side=true sideWidth=0 sideDisplay=none cols=3`，点心 → `favorites: added wy:1357375695`、粘 QQ 链接 → `playlist: "薛之谦" -> 158 track(s)`、导入 `.lxmc` → `playlist: imported "list__name_love" -> 26 track(s)` 且页面 `rows=26 title=list__name_love chips=2`；音乐页 AI 按钮在、没有 key 时不联网、ini 里 `llm_hint` 没被冲掉。截图 `m15/music-playlists.png` |
| 失败有话说 | `SetParent` 返回 5 时按进程完整性级别给出「程序在低完整性目录里」这类可执行建议，并每 5 秒自动重试 |

**没验证的**：托盘菜单用鼠标逐项点击（M8 只验到「菜单建起来、标签跟着换、动作走的是同一条命令」，点击本身是 WinForms 的事）、开机自启重启后的实际表现、多显示器（本机单屏）、4K 屏下的长时间稳定性、WE `scene` 类型（不支持）。

---

## 为什么挂不上桌面：低完整性目录

`SetParent` 一直返回错误 5（拒绝访问），先看 exe 放在哪个目录：

```
> icacls E:\deepseekworkspace
  ... Mandatory Label\Low Mandatory Level:(OI)(CI)(NW)
```

带**低完整性（Low IL）**标签的目录里编译/运行的 exe 也是 Low IL，而 explorer 是 Medium IL，UIPI 会拒绝跨进程 `SetParent`。现象就是日志里一句 `adopt: SetParent refused, err=5`、桌面上什么都没有。

**对策**：把整个程序目录放到普通位置运行（现在是 `E:\penguin-wall2`，`build.cmd` 会自动部署）。面板设置页会显示挂载状态和失败原因，点「重试挂载」不用重启。

低完整性进程也**没法让外壳替它拉起一份正常副本**：`Process.Start(UseShellExecute = true)` 只是继承自己的低令牌，`explorer.exe <路径>` 和 `Shell.Application` 的 `ShellExecute` 都被 UIPI 拦下且不报错（都实测过）。所以低完整性那一份只做一件事——弹出提示，写明该运行哪个文件。

---

## 已知限制

- **场景（`.pkg`）不是真渲染**：只播放作者随包发布的 `preview.gif` / `preview.jpg`。真渲染要重写 WE 的着色器与粒子管线，见上面「场景（.pkg）为什么只能放预览」。
- **网页壁纸拿不到键盘和滚轮**：鼠标位置与左/右/中键有，键盘、滚轮、触控没有。
- 多屏只支持「所有屏幕同一张壁纸」，但 `pause_maximized` 已支持按每块屏幕独立判定遮挡；`battery_mode` 支持省电/电池自动暂停，暂无低画质档位。
- 工坊只读：不会下载/订阅，只扫描本机已经装好的内容。
- 没有 `preview.jpg` 的**本地视频**只能显示占位图（工坊项目和图片都正常）。选中后右侧仍然实时播放。
- **没有实时频谱**：`MediaPlayer` 交不出 PCM。要做音频可视化只有两种路——示范壁纸「音频反应粒子」那种离线做法（`make-ana.mjs` 先把一段鼓点算成 600 帧频谱，页面按周期播），或者换成 WASAPI 环回采集（另一条管线，没做）。
- 换音源时边车要重启（2–5 秒），这段时间搜索和取址会短暂报「边车正在重启」。
- 参数面板只认**自己那套 `wallpaper.json`**，Wallpaper Engine 项目里的 `general.properties` 仍然忽略。
- 「WPF 解码的视频 + 歌词」还没接：实验已经证明透明覆盖层可行（见 `PLAN.md` M3b），但视频源还没加那层，所以 mkv/avi/wmv 上暂时没有歌词。
- 不支持自动更新、没有安装包；升级就是换掉这个文件夹里的 exe 和 ui。

---

## 更新日志

**M40（2026-11-28）** 任务栏透明与桌面图标整理

- **非注入任务栏透明/磨砂**：基于 `SetWindowCompositionAttribute(WCA_ACCENT_POLICY)` 适配 `Shell_TrayWnd` / `Shell_SecondaryTrayWnd`（`off`/`clear`/`blur`/`acrylic`），通过 out-of-context `SetWinEventHook` 与锁屏停表守护在开始菜单/搜索/全屏遮挡（≥92%）时动态切换 `taskbar_max_mode`（`acrylic`/`default`/`keep`），支持 `mood`/`wallpaper` 主色微染；关闭或退出自动还原且 `off` 态零接触系统任务栏。
- **非注入桌面图标轻整理**：定位 `SHELLDLL_DefView` → `SysListView32` 实现设置页/托盘一键显隐、可选独立线程 `WH_MOUSE_LL` + `LVM_HITTEST` 双击桌面空白显隐与独立全局热键（`Ctrl`/`Alt`/`Shift`/`Win` + `A-Z`/`0-9`/`F1-F12`）；跨进程 `VirtualAllocEx(..., PAGE_READWRITE)` 读写图标坐标按屏幕拓扑懒存 `data\icon-layouts.json`，支持同名排队恢复、`LVS_AUTOARRANGE` 防护及分辨率变化自动恢复。
- **默认零开销与回滚**：功能默认全关（`taskbar_mode=off` / `desktop_dblclick_hide=0` / `desktop_icons_hotkey=off` / `icon_layout_auto_restore=0`），零额外钩子/线程且不产生多余数据文件；提供 CLI `--no-taskbar` 与 `--m40-selftest`。

**v1.3.0（2026-11-29）** 任务栏透明真的透出来了

- **Win11 任务栏透明（重点修复）**：上一版任务栏只是"看起来设了"，实际被 Explorer 的 XAML 底板
  （`BackgroundFill` / `BackgroundStroke`）盖住。这一版接入 XAML Diagnostics TAP，把底板透明度置 0，
  底层模糊/亚克力/微染才真正透出来。**实测**：底板消失后壁纸直接透到任务栏，图标/搜索框/天气保持清晰。
- **为什么这版才成**：TAP 是加载进 `explorer.exe` 的原生组件，早先用 zig/mingw 手写 WinRT 接口，
  ABI 跟 XAML 调度器对不上，`TryEnqueue` 返回成功但 XAML 线程随后崩 `0xc0000005`，**连带 Explorer 重启**。
  改用官方 C++/WinRT 投影（MSVC 编译）后彻底解决，`lastHr=0x00000000`、`dq=1`、连续实测 Explorer 零崩溃。
- **透明不再依赖注入**：只用官方 `InitializeXamlDiagnosticsEx` 挂载 + 属性置 0，退出/关闭时自动还原；
  `taskbar_mode=off` 下零挂接、零后台开销。
- 若你的系统是 Win10 或 Build < 22621，功能自动不启用，行为与上一版一致。

**M39（2026-11-28）** 性能优化专项 + 升级文档整理 v4.0

- **WebView2 真挂起**：壁纸暂停/被遮挡时停掉 `<video>`、将内存目标降至 `Low` 并调用 `TrySuspendAsync()`；控制面板收进托盘/最小化后停止 250ms `musicTick` 与推送轮询、保留托盘曲目更新，2s 宽限后自动挂起（修复隐藏窗口下 `CoreWebView2Controller.IsVisible` 失步导致的 `0x8007139F` 异常）；置顶歌词层隐藏时同步降内存并停推时钟。
- **歌词画布空闲零重绘**：内置与模板歌词渲染器改为按需 `scheduleDraw()`——无歌词清屏一次即停、暂停且动画收敛后停止 `requestAnimationFrame`，30Hz 重复时钟消息下 0 次重绘；支持监听 `prefers-reduced-motion` 切换即刻唤醒重绘终态。
- **后台轮询与电源策略**：无鼠标订阅时停掉 40ms/50ms 空转轮询；`pause_maximized` 升级为逐屏最大化遮挡判定；新增 `battery_mode`（`saver` 默认 / `battery` / `off`）、`webview_suspend`、`panel_suspend` 回滚开关。
- **文档路线整理**：`docs/upgrade-plan.md` 精简为 v4.0 四阶段权威路线（v3.18 原文逐字归档至 `docs/upgrade-plan-v3-archived.md`）。

**v1.2.2（2026-11-27）** 按歌记住播放平台

- 同一首歌在不同平台是**不同版本**（时长、编曲、歌词都可能不一样）。手动在「正在播放」页换了平台之后，
  这个选择会**按「歌名 + 歌手」记住**（存 `data\source_prefs.json`），以后放这首自动走那个平台。
- 那家没有这首 / 名字对不上 → **回落到你点的那首照常播放**，不会因为偏好卡住。
- 判定"同一首"复用现有的 `SameSong`，不会切到同名的别的歌。
- 计划文档新增 §13.8：**根本没有歌词的歌**（与"没有逐字"是两件事）待处理，附三条可行路径与验收口径。

**v1.2.1（2026-11-26）** 歌词可读性：**每个字垫一层柔和阴影**

- 白字压白壁纸看不清（v1.1.2 的描边在 `c6ecafe` 回滚后一直没人兜底）。现在给每个字垫**阴影**，
  不是硬描边：亮字配深影、暗字配浅影，<16px 不动。注入链排在渲染器前面，内置渲染器与 AI 动画层一起吃。
- **强度可调**：设置 → 歌词 → 「歌词阴影」开关 + 0–100 滑块（ini `lyric_shadow` / `lyric_shadow_strength`），
  拖完立刻重建歌词页，不用重启。
- 实测（白字压纯白底 40px）：强度 0 → 最暗像素 189（几乎没影）；70 → 110；100 → 84。
- **已知差异（有意留着）**：开「歌词置顶」时歌词画在独立的顶层窗口，那条链**没有**打这个补丁——
  所以置顶时看到的是 AI 动画层自己画的彩色光晕，不置顶时是这层黑阴影。两者都算"能看清"，
  只是观感不同；想统一再说。

**v1.2.0（2026-11-26）** 主题：**歌词逐字对上了 **（+ 界面去掉说明文字）

- **逐字歌词（核心）**：以前 `words[]` 全是「按字数均分」的假时间——平台只给了行级 LRC。
  现在两条真逐字源：
  - **网易云 yrc**：同一接口加 `yv=-1` 就能拿到，实测覆盖率 3/14；
  - **汽水（Qishui）KRC**：官方 h5 接口免签名，明文逐字，实测再补 5 首（**且必须同版本**：时长差 >5 秒一律不用，
    跨版本的节奏套过来只会更歪）。
  - 优先级：**有 yrc 用 yrc → 没有才用汽水 → 再不行平台行级**。汽水是可选增强（ini `lyric_qs`，默认关；
    首次每首多 5–6 秒，之后缓存）。
  - **没有逐字就不做字级扫光**：整行点亮，不拿假时间骗眼睛（`source.wordByWord=false`）。
- **歌词换源**（正在播放页）：`自动 / 只平台 / 汽水`，还能粘汽水分享链接或 track id 指定某一首；
  设置里另有「默认歌词源」。换源一定重新取，不吃缓存。
- **播放平台**：正在播放页可以手动选从网易云 / QQ / 酷狗 / 酷我 / 咪咕 哪家放，认准同一首歌才切。
- **界面**：页面上的长句说明全部下架（页头副标题、设置页十几条、小节副标题），改成悬停提示，
  说明统一写进仓库根目录 **`使用说明.md`**；删掉说明后留下的空白也一并收掉。
- **退出前清空歌词画布**：不再把最后一帧留在桌面上。

**已知问题（如实写）**：
- **没有逐字歌词的歌仍未解决**：那 6 首左右（网易云无 yrc、汽水又对不上版本）行内仍是均分。
  以后怎么走写在 `docs/upgrade-plan.md` §13.7（更多源 / 更严的版本判定 / 人声分离 + 强制对齐）。
- **歌词可读性没有兜底**：v1.1.2 的描边在 `c6ecafe` 整体回滚，M36 还没做。**白字压白壁纸会看不清**
  （深色壁纸不受影响）。相关验收 `tests/m36/outline.mjs` 已退役，别再以为它在。

**v1.1.3（2026-11-25）**

- **描边颜色改成跟字色反着来**：v1.1.2 写死黑边，碰到深色歌词（深蓝压在黑底上）等于又糊一层黑。现在先读 `fillStyle` 算亮度，**亮字给黑边、暗字给白边**，阴影同理。
- 描边粗细与颜色策略可调：ini `lyric_outline_width`（4–40，默认 16）、`lyric_outline_color`（`auto`/`dark`/`light`）。改完切歌或换壁纸生效。

**v1.1.2（2026-11-25）**

- **底衬回滚，改成给字描边 + 阴影**：底衬虽然把对比度拉到 6.10:1，但一大块渐变压在动态壁纸上像块黑板，观感不行。现在改的是 canvas 的 `fillText` 原型——描边跟着每个字走，不占画面，也不受歌词位置变化影响。实测白底上白字从「0% 可见」变成 **15.15% 黑边 + 字心仍白**。开关 `lyric_outline=0`。
- 因为改的是原型，**内置渲染器和 AI 生成的动画层一起生效**，渲染器代码零改动。

**v1.1.1（2026-11-25）**

- **字幕底衬换到正确的位置**：v1.1.0 把它加在内置渲染器里，但默认是**注入模式**（`lyric_topmost=0`），而且用户多半用的是 AI 生成的动画层——那条路根本不经过内置渲染器，所以没起作用。现在做成**注入脚本的最前一段**，内置渲染器和 AI 动画层一起罩住；覆盖层模式也有一份。实测亮背景下白字对比度 **1.0:1 → 6.10:1**，上半个画面不受影响。开关 `lyric_scrim=0`。
- **修正仓库首页的一处错误声明**：之前写成「也支持 Wallpaper Engine 的 `project.json` 场景」，实际**场景不渲染**（`src/Library.cs`：Scenes are no longer scanned，只放它自带的 `preview.gif`/`preview.jpg`）。

**v1.1.0（2026-11-25）**

- **字幕底衬**：内置渲染器在文字带后面垫一层竖向渐变，只盖下半屏。亮视频壁纸上白字对背景的对比度从 **1.0:1 提到 6.08:1**（实测，见 `tests/m36`）。开关：`window.__penguinScrim = false`。
- **壁纸教程补全**：新增 §5c 自动风格档（`tier=` 标记、BPM 128 / 能量 110 / 55 三档判定、强度 0.5–1.4 钳制）与 §11 ini 速查（`core_node` / `ffmpeg_path` / `clock_hz` / `auto_style` / `lyric_thumbs` / `ui_theme`）。
- 仓库首页重做：截图、下载入口、系统要求、命令行速查。

**v1.0.0（2026-11-25）** 首个公开版本。

- 桌面层壁纸（网页 / 视频 / 图片）、六张内置动态壁纸、播放列表轮换、歌词层置顶。
- 直接读 Wallpaper Engine 创意工坊库（431960），订阅的壁纸不用重新导入。
- 音频分析驱动的频段 / 节拍反应与自动风格档（ffmpeg）。
- AI 写歌词动画改为两段式：先出情绪画像，再把画像注入提示词写动画脚本；配色随歌曲情绪走。
- 动画库自动缩略图：sha256 失效自动重拍、失败有可见标记、丢图自愈补拍。
- 面板换中性墨阶皮肤（v2），强调色取自当前歌曲的情绪色；ini `ui_theme=v1` 可回旧皮。
- 模型选择器改用原生 `<select>`；`prefers-reduced-motion` 分类型处理，并保留一颗可见的「暂停动效」按钮。

> **v1.1.x 已撤回（2026-11-25）**：v1.1.0–v1.1.4 尝试过三种歌词可读性方案（底衬 / 注入层底衬 / 描边+阴影），
> 均判定观感不合格，**软件已回滚到 v1.0 的渲染行为**。这个问题转入新阶段正式设计（见 `docs/upgrade-plan.md` §12）。
> 上面更新日志里 v1.1.x 的条目保留作历史记录，**不代表当前版本行为**。
