# 音乐中枢接入企鹅壁纸 2 · 计划书 v3（分模块执行）

**日期**：2026-11-14
**基线**：`penguin-wall2` @ `d9a8ee6`（源码 `E:\deepseekworkspace\penguin-wall2`，部署副本 `E:\penguin-wall2`）
**v3 变更**：不做 `scene.json`（v2 已定）；本轮改为**模块化推进**——一次只做一个模块，做完先验收再进下一个。每个模块产出一次 commit，可单独回滚。

---

## 进度

| # | 模块 | 状态 | 证据 |
|---|---|---|---|
| M0 | 页面探针工具 | ✅ 2026-11-14 | `E:\tools\dev-probes\probe-page.exe URL out.png 秒数`；出图 `E:\tools\media-test\probe-out.png`：视频帧 + 歌词层 + 时间 5.55s 同页；diag `readyState=4 paused=false currentTime=5.46 videoWidth=1280` |
| M1 | 音频与时钟 | ✅ 2026-11-14 | `E:\tools\media-test\m1-{mp3,flac,m4a,bad,ogg}.log`：`opened duration=00:00:30.07 / 00:00:30 / 00:00:30`，`tick position=` 每约 1.2 s 一行且 `playing=True`；坏路径与 ogg 均 `music: failed`，进程不崩 |
| M2 | 时钟通道 + 歌词层 | ✅ 2026-11-14 | `E:\tools\media-test\m2-long.log`：62 秒 15 次回执，`drift` 稳定 **0 / -1 ms**（首帧 -15 ms），远低于 100 ms 目标；`m2-lyric3.png` 在 8.23 s 停在第三句、点亮到约 2/3，上一句暗显；`--lyric-shot` 是新增的 DevTools 截图开关 |
| M3 | 页面内视频/图片渲染 | ✅ 2026-11-14 | 三张 DevTools 截图：`E:\tools\media-test\m3-video.png`（mp4 帧 + 歌词同页）、`m3-image.png`（图片 + 歌词）、`m3-inject.png`（第三方网页场景 + 歌词）；日志 `m3-video.log` / `m3-image.log` / `m3-inject.log` 有 `lyric: mode=media-page video|image` 与 `mode=inject-page`、`music: page drift` 稳定 **0 / -1 ms**，且**没有** `video: opened`（不再走 MediaElement）；顺带修掉 WebView2 线程上下文与 2 MB JSON 上限两个真 bug（见 §2 第 6、7 条）。`--lyrics` 是新增开关 |
| M4 | 边车骨架 | ✅ 2026-11-14 | `E:\tools\media-test\m4\core.log`：`core: node=… spawned pid=…` → `core: listening on 127.0.0.1:4680` → `core: ready {…}`；`/v1/health`、`/v1/now`、`/v1/tracks` 均 200（带 token），无 token 401；`taskkill /F` 掉 node 后 `core: exited (code=1) restarting in 1s`，**3 秒内**新 pid 起来并 ready（要求 10 秒内）；退出时 `core: stopped`、连接文件删除、node 进程不残留；强杀壁纸本体时边车 2.5 秒内自行退出（stdin EOF） |
| M5 | 代理与音源（代理 + 转码兜底） | ✅ 2026-11-14 | 三个 harness 全绿（`E:\tools\media-test\m5\`）：`proxy-test.mjs` 12/12 —— 上游认 Range 时原样 206、上游不认 Range 时**自己切片仍回 206 且字节一致**、`bytes=0-`、Referer 转发、无 token 401、ogg→WAV 后 Range 206 与缓存；`music-test.mjs` 10/10 —— 真壁纸播远端 mp3 走 `music: via proxy` → `music: opened duration=00:00:30.07`，ogg 先 `music: failed` 再 `music: fallback transcode` → `music: opened duration=00:00:30`，只失败一次；`seek-test.mjs` 5/5 —— 播放中跳到 20 s，位置 1.1 s → 20.0 s 并继续推进 |
| M5b | LX 音源沙箱 + `--music-lx` | ✅ 2026-11-14 | 真实星海脚本（LX 的 `user_api.json`）在沙箱里跑起来并报出 6 个源；`E:\tools\media-test\m5b\lx-fixture-test.mjs` **20/20** —— 脚本→`lx.request`→URL→`/proxy` 206 字节一致、lyric 原样透传、`require`/`process`/`fetch`/未声明域名全被挡（日志 `tried a blocked host`）、死循环 25.0 s 被杀且边车与另一支脚本照常工作、同文本脚本去重只起一个进程；`app-lx-test.mjs` **7/7** —— 真壁纸 `--music-lx test:1` → `music: lx test:1 -> http://127.0.0.1:…/file.mp3` → `music: via proxy` → `music: opened duration=00:00:03.05` → `music: tick position=00:00:01.19 playing=True`，退出后无 node 残留。星海本身仍取不到地址：它的后端 `yy.zddyr.top` 在本机被 DNS 拦（见 §2 第 17 条），代码侧已确认不是我们的问题 |
| M6 | 歌词解析（LRC/增强 LRC/VTT/YRC） | ✅ 2026-11-14 | `node --test core/test/` **9/9** —— LRC 多时间戳与 `offset`、增强 LRC 逐字、VTT 的 NOTE/标签/实体/行内时间戳、YRC 逐字相对与绝对两种写法的区分、翻译按时间匹配与按行序兜底、空/脏输入不抛；`E:\tools\media-test\m6\app-lyric-test.mjs` **6/6** —— 真壁纸 `--music-lx test:1 --lyrics` 拿到 `lyric: doc 7 lines, 92 words, 7 translated, format=lrc`，注入「池畔小记」场景页后截图（`m6\lyric-shot.png`）里能看到上一行灰字、当前行蓝光扫到一半、翻译行；同一个 ID 第二次请求 `cached: true` |
| M6b | 自定义歌词渲染器（换文件就换动画，改完不用重启） | ✅ 2026-11-14 | `E:\tools\media-test\m6b\app-layer-test.mjs` **10/10** —— `--lyric-layer` 指到模板就生效（日志 `lyric: layer …layer-custom.js (10735 bytes, 22:08:35)`、页面回报 `lyric: page renderer penguin.lyric/1`），截图 `m6b\layer-shot.png` 是左对齐 + 紫青渐变扫光 + 翻译在上 + 行下进度条，与内置居中扫光明显不同；**运行中改文件**（追加一行注释）后由面板 `retryAttach` 重建页面，日志出现第二条 `lyric: layer …layer-live.js (10792 bytes, 22:10:18)` 且新页面照样报同一契约版本——文件按 mtime/大小重读，不用重启壁纸 |
| M5c | 网络出口修复（DoH + 歌词兜底） | ✅ 2026-11-15 | `E:\tools\media-test\m7\doh-test.mjs` **6/6** —— 真星海脚本报出 6 个源、`wy` 拿到真地址（`http://m801.music.126.net/…mp3`）、`/proxy` 回 206 取到 65536 字节 `audio/mpeg`、`/v1/lyric` 出 46 行（`作词 : 黄家驹`）、`dohLookups: 1`（`yy.zddyr.top -> 154.219.110.116`）；`app-lx-real-test.mjs` **6/6** —— 真壁纸 `--music-lx wy:347230:320k --lyrics` 走完 `dns: … (DoH …)` → `music: lx wy:347230:320k -> http://m801…` → `music: via proxy` → `music: tick position=… playing=True` 连续 26 秒 → `lyric: doc 46 lines, 642 words, format=lrc`，页面回执 `page drift=-1ms`、`index` 走到 4；截图 `m7\app-lx-real.png` 是「池畔小记」场景页上的真歌词（上一行灰、当前行扫光）。**结论：星海不用修，只要修 DNS 就能用** |
| M7 | 面板音乐页（搜 → 播 → 下一首 → 拖进度） | ✅ 2026-11-15 | 边车 `E:/tools/media-test/m7/search-probe.mjs` **9/9** —— 真搜「海阔天空」回 5 首（id/歌名/歌手/时长都对）、同样的词第二次走缓存、空词与不支持的源各自报错、搜到的 id 直接能被 `/v1/lx/url` 换成真地址、无 token 401；面板 `panel-music-test.mjs` **16/16** —— 脚本驱动真面板：切到音乐页 → 搜出 20 首 → 点第一行 → `music: panel play wy:1357375695 海阔天空 - Beyond (index 0)` → 真地址 → `music: via proxy` → 进度条跟着走 → 拖到一半 `music: panel seek 119811ms` 且下一秒 `tick position=00:02:00.33` → 音量 45 → `music: panel next -> index 1` → 队列保持 20 首 → `lyric: doc 36 lines` 桌面歌词跟着换，截图 `m7\panel-music.png`（now-playing + 两条列表）；`panel-autonext-test.mjs` **9/9** —— **收起面板后** 跳到结尾 → `music: ended` → `music: auto next -> index 1` → 第二首（另一首 id）取址、开播、继续 tick。回归：`core/test` 9/9、m6 6/6、m6b 10/10 |
| M7b | 搜索选平台（五个平台 + 面板选择器） | ✅ 2026-11-15 | 边车 `E:/tools/media-test/m7/search-probe.mjs` **34/34** —— `/v1/search?platforms=1` 回 `wy,tx,kg,kw,mg` 五个（source+label，顺序稳定）；五个平台各真搜「海阔天空」`limit=5`：都回 5 首（`source`/`id`/`歌名`/`歌手` 齐全，`wy`/`tx`/`kg`/`kw` 时长 > 60000 ms，`mg` 平台不给时长）、`mg` 无视 pageSize 但被我们截到 3 首、同词第二次 `cached:true`、空词/`qs` 各自报错、无 token 401；取址：`wy`/`kg`/`kw` 的搜索 id 都能换成真地址（**酷狗必须把 id 也放进 `hash`**，只给 `id` 是「缺少 songmid 或 hash」），`tx`/`mg` 记为 INFO（脚本后端人机验证 / 取流失败，见 §2 第 25 条）。面板 `panel-platform-test.mjs` **13/13** —— 脚本驱动真面板：音乐页画出 5 个平台按钮（`probe: chips=5 wy,tx,kg,kw,mg 网易云/QQ 音乐/酷狗/酷我/咪咕`）→ 点「酷狗」→ `music: search "海阔天空" via kg` 回 20 首、提示写 `酷狗 · 找到 20 首` → 点第一行 `music: panel play kg:c41e80a…` → 真地址 → `music: via proxy` → 进度条跟走 → 切回网易云时结果清空（`switch cleared results=0 source=wy`），截图 `m7\panel-platforms.png`。回归：m7 音乐页 16/16、自动下一首 9/9、`core/test` 9/9 |
| M8 | 托盘 + 媒体键 | ✅ 2026-11-15 | `E:/tools/media-test/m8/harness-test.mjs` **7/7**（不依赖壁纸本体：用产品 `src/Hotkeys.cs` 起隐藏窗口，`MediaKey.exe` 注入 → 三个键的 `WM_HOTKEY` 全收到，注销后不再响应）；`hotkey-test.mjs` **17/17** —— `--tray` 启动（面板不在屏幕上）→ 托盘菜单建好、`tray: now 灰色轨迹 - Beyond`、媒体键注册 → 注入播放/暂停 → `music: hotkey pause` 且 `playing=False`、托盘按钮变「播放」→ 再按恢复 → 注入下一首 → `music: hotkey next -> index 1`、换成另一首（`32701152 -> 1357375695`）、托盘标签跟着换 → 上一首回 index 0 → **面板那把开关关掉后** `hotkey: media keys off (setting)`、再按键 4→4「一次都没触发」、歌继续放；`hotkey-off-test.mjs` **8/8** —— `--no-media-keys` 时 `hotkey: media keys off (--no-media-keys)`，注入两个键一次都没进日志、播放未受影响、托盘照常。视觉证据 `m8/settings-media-keys.png`（设置 → 音乐 → 媒体键开关 + 独占提示）。回归：core/test 9/9、m6b 10/10、m7 面板音乐页 16/16 |
| M9 | 参数系统 + 示范壁纸 | ✅ 2026-11-15 | `E:/tools/media-test/m9/props-test.mjs` **18/18** —— 真壁纸 + 真示范壁纸（`wallpapers\参数演示`）：启动就读 `wallpaper.json`（`props: 参数演示 declares 4 properties (speed,hue,glow,stars)`），页面回执 `props: page applied {"values":{"hue":200,...}}`；面板库页选中它后右侧出现 4 个控件（`probe: props controls=4 speed,hue,glow,stars`）→ 色相滑到 330 → `ui: property hue = 330` → `props: hue = 330 (surfaces=1)` → 页面回执里是 `"hue":330`；星点开关 → `props: stars = False`；值当场写进 ini（`props_c4a2c03f={"speed":1,"hue":330,"glow":0.6,"stars":false}`），**再启动一次**不用碰任何控件页面就是 330（回执直接带 `"hue":330,"stars":false`）；壁纸像素真的变了（桌面页截图 `props-default.png` → `props-changed.png`：均值 R 41→87、B 87→39），面板截图 `m9\props-panel.png`。回归：m7 音乐页 16/16、m7b 平台 13/13、core/test 9/9 |
| M3b | 透明覆盖层实验（结论：可行） | ✅ 2026-11-15 | `E:/tools/media-test/m3b/run.mjs` **三组实测**：同一窗口里 `MediaElement`（SMPTE 彩条 mp4）在下、覆盖层在上，<br>`none`（对照）→ 彩条 7/7、橙色标记 0 个；<br>`windowed`（普通 `WebView2` + `DefaultBackgroundColor=Transparent`）→ 彩条 **7/7 还在** + 覆盖层自己的橙色块与青色歌词都画出来了；<br>`composition`（`WebView2CompositionControl` 同设置）→ 同样 7/7 + 标记。页面自己出的 PNG 有 **93% 像素 alpha=0**，证明透明是 Chromium 真的合成的，不是巧合。截图 `m3b/shot-screen-{none,windowed,composition}.png`。**结论：WPF 视频上面盖一层透明 WebView2 在这台机器上可行，普通 windowed 控件就够，不需要合成控件** |
| M10 | 换音源的界面 + 歌词动画按钮 | ✅ 2026-11-15 | `E:/tools/media-test/m10/run.mjs` **37/37**（两段：音源脚本 / 歌词渲染器 + 桌面歌词开关）—— 真 exe + 真边车 + 你给的新脚本 `星海 v3.2.19`：面板「设置 → 音乐 → 音源脚本」点添加（`lx: added 星海音乐源.js from …xinghai-music-sourcev2.3.19.js`，名字取自脚本自己的 `@name`）→ 边车重启后报 `lx: 星海音乐源 ready, sources=wy,tx,kg,kw,mg,qs` → 面板这行变成 `v3.2.19 · ● 运行中 · kg/kw/mg/qs/tx/wy`；脚本目录就是程序自己的 `lx\`（`core: spawned pid=… lx=E:\penguin-wall2\lx`）；停用 → `星海音乐源.js parked -> 星海音乐源.js.off`、启用 → 改回来；移除 → `removed\星海音乐源.js`（文件还在，没删）；歌词：内置 → 选择文件 → 内置 → 用模板做一份，页面回执依次是 `lyric: page renderer penguin.lyric/1 → /1+my → /1 → /1+my`（自定义文件里改过 VERSION，所以能证明真的换了文件，不是只换了路径），ini 落到 `lyric_layer=E:\penguin-wall2\lyric\my-lyric-layer.js`；音乐页「桌面歌词」开关关掉 → `lyric: desktop lyrics off (panel)`、打开 → 重新注入并回执 renderer，ini 落 `lyrics=1`。截图 `m10/settings-sources.png`（脚本行 + 运行平台 + 三个按钮）、`m10/music-lyric.png`（音乐页 + 桌面歌词开关）。回归：m9 示范壁纸 12/12、m9 参数 18/18、m7b 平台 13/13 |
| M11 | 数据目录搬到程序文件夹 + 只用自己的音源 + 桌面歌词开关 | ✅ 2026-11-15 | 目录：`core: moved 3 item(s), removed %LOCALAPPDATA%\penguin-wall`，之后 `E:\penguin-wall2\{data,lx,lyric,tmp}` 是唯一的家（`data\core.db` 存在、`%LOCALAPPDATA%\penguin-wall` 不存在，m10 每段都断言这两条）；内置音源导入整块删掉（`core/index.mjs` 不再传 `importFile`、`core/lx.mjs` 不再读 `%APPDATA%\lx-music-desktop\…\user_api.json`，日志只剩 `lx: folder=<exe>\lx`），用户那份 `星海音乐源.js` 直接能跑（`lx: 星海音乐源 ready, sources=wy,tx,kg,kw,mg,qs`）；歌词开关：`E:/tools/media-test/m11/lyrics-on.mjs` **10/10** —— 真网络真脚本 `--music-lx wy:347230:320k`（**不加 `--lyrics`**）→ `lyric: asking wy:347230` → `lyric: doc 46 lines, 642 words, format=lrc` → 页面回执 `penguin.lyric/1`，`--lyric-shot` 抓到的桌面画面上真有歌词（`m11/default-on.png`）；`--no-lyrics` 同一首歌照放、日志一条 `lyric:` 都没有。回归：`core/test` 9/9、m6 6/6、m9 12/12 + 18/18、m10 37/37 |
| M12 | 两份教程（壁纸制作 / 歌词动画）+ 可跑示例 | ✅ 2026-11-15 | `docs/wallpaper-guide.md`、`docs/lyric-renderer-guide.md`（都由 `build.cmd` 拷到程序目录 `docs\`）；示例 `docs/samples/minimal-wallpaper/`（四个旋钮全用上）与 `docs/samples/lyric-layer-minimal.js`（逐字弹跳的最小渲染器）、`docs/samples/lyric-sandbox.html`（假内核沙盒，`?layer=&speed=`）。验证：`E:/tools/media-test/m13/docs-samples.mjs` **9/9** —— 示例壁纸在真程序里 `props: tutorial-sample declares 4 properties (hue,speed,stars,mood)`、`--prop hue=320 --prop stars=false` 到页面（`props: page applied {"hue":320,…}`）、`--lyric-shot` 出图；示例渲染器 `lyric: layer …lyric-layer-minimal.js (8398 bytes)` → `lyric: doc 46 lines` → `page renderer penguin.lyric/1` → 桌面截图 `m13/sample-layer.png` 上逐字扫光；沙盒用无头 Edge 跑通（渲染器 `penguin.lyric/1`、回执 3 条、画面有字）。顺手修了音乐页搜索框：输入框原来固定 150px，原生清除按钮停在框中间（`ui/style.css` `.search.wide input { flex: 1 1 auto }`），`m12/searchbox-shot.mjs` 截图确认 |
| M13 | 大模型写一版歌词动画（面板四格 + 生成并应用） | ✅ 2026-11-15 | 边车 `node --test core/test/` **17/17**（新增 8 项：地址归一化八种写法、去围栏、语法错、四个合同标记、超长歌词截断、真回环请求的 URL/`Bearer`/`model`/`max_tokens`、401 与语法错的可读报错、缺 key/缺模型在联网前就拒绝）；真程序 `E:/tools/media-test/m14/llm-animation.mjs` **26/26** —— 假 OpenAI 接口（回一份带 js 围栏的渲染器）：面板填四格 → `llm: asking fake-model at http://127.0.0.1:…/v1 ref=layer-template.js lyrics=46 lines` → 接口收到 `POST /v1/chat/completions` + `Bearer sk-test` + `model` + `stream:false` + `max_tokens=8000`，user message 里真有歌词文档（60 KB）、参考渲染器全文与「满屏大字」→ `llm: applied E:\penguin-wall2\lyric\ai-lyric-20261115-182718.js (7676 chars, 8397 bytes, 34ms)` → `lyric: renderer -> …ai-lyric-…js` → `lyric: layer …ai-lyric-…js (8397 bytes)` → 面板状态 `已换上 ai-lyric-…js（8.2 KB，0.0 s）`，保存的文件与模型答案逐字节一致（围栏已去掉），**日志里没有 key**；再启动一次 ini 仍指向它，桌面回执 `page drift=0ms`、截图 `m14/ai-layer.png` 真有字；错误路径（接口回 401）→ `llm: failed: 模型接口拒绝了这个 Key（HTTP 401）：invalid api key`、一条文件都没写、面板显示 `没成功：…`。面板截图 `m14/ai-block.png`。回归：core/test 17/17、m13 教程示例 9/9 |
| M14 | 音乐页：歌单与我的喜欢（+ QQ 换源的实情） | ✅ 2026-11-15 | 边车 `node --test core/test/` **23/23**（新增 6 项：链接解析、酷我明确报错、.lxmc gzip 解码、纯 JSON/裸数组、base64 套 gzip + 垃圾文件、存库带 count）；边车 `E:/tools/media-test/m15/playlists.mjs` **27/27**（真网络）—— QQ 手机上那个歌单链接 → `薛之谦 158 track(s)`（`tx:001Fk1hB2OWZYH`，`songmid`/时长都在）、网易云 → `华语经典100首 99 track(s)`（`/api/playlist/track/all` 已下线，改用 `trackIds` + 分批 `song/detail` 才拿得全）、酷狗 → `周杰伦出道26周年 194 track(s)`（id 就是脚本要的大写 hash）、酷我链接回「导出 .lxmc 再导入」、垃圾链接与空框各一句人话；`.lxmc` 导入附件那份 → `list__name_love` **26** 首（25 tx + 1 kw，`tx_` 前缀已拆掉）；存库 4 份带 count、按 id 打开、未知 id 404、删歌单生效；我的喜欢：加一首 → 1（`source` + 平台 id，直接能当队列）、重复加仍 1、重连还在、删掉回 0。真面板 `m15/playlists.mjs`（同一文件 B 段）**18/18** —— 切音乐页 → `no-side=true sideWidth=0 sideDisplay=none cols=3`（右侧预览真的不占位了）、三块列头（歌单/队列/我的喜欢）+ AI 按钮都在；搜「海阔天空」20 首 → 点第一行 → `music: panel play wy:1357375695 海阔天空 - Beyond (index 0)`；点心 → `favorites: added wy:1357375695`、页面 `favs=1 filled=1`；粘 QQ 链接 → `playlist: "薛之谦" -> 158 track(s)`；导入 .lxmc → `playlist: imported "list__name_love" -> 26 track(s)`、页面 `rows=26 title=list__name_love`、chips=2；点 chip 再打开 → `playlist: open "list__name_love" -> 26 track(s)`；音乐页 AI 按钮可点且**没有 key 时不联网**、ini 里那句 `llm_hint` 没被冲掉。截图 `m15/music-playlists.png`。回归：core/test 23/23、m11 10/10、m13 9/9、m14 26/26、m7 音乐页 16/16、m7 自动下一首 9/9、m12 搜索框正常 |
| M15 | 正在播放页（歌词）+ 排行榜换队列 + 歌单改名 + 换源只认同一首歌 | ✅ 2026-11-15 | 边车：`core/charts.mjs` 十份榜单（网易云 4 / QQ 3 / 酷狗 3，全部免 key），`/v1/charts`、`/v1/chart`，`POST /v1/playlists {action:rename}`。单测 `node --test core/test/` **27/27**（新增 4 项：榜单目录、名字表、不发请求的两条错误路径、renamePlaylist 只改名）。边车 `E:/tools/media-test/m16/player.mjs` **22/22**（真网络）：热歌榜 200 首、QQ 热歌 100 首（`topinfo.ListName`）、酷狗 TOP500 分页、酷我回人话、改名前后 26 首歌一首没少、空名 400、假 id 404。真面板同文件 **33/33**：点榜单 → `chart: "网易云热歌榜" -> 200 track(s)` → `music: panel play … (index 0 in "网易云热歌榜")`，页面跳「正在播放」`lines=80 on=1`、标签 `按「网易云热歌榜」播放 · 1 / 200`，点第 9 句 `music: panel seek 27270ms`，滚了一下歌词后 `back=true`（不拽回去）→ 点「回到正在唱的那句」`back=false on=yes`；点心 `favorites: added` 且页面那颗心就地变实心（`paintPlayerHeart`，不整页重画）；点「我的喜欢」那一行 → `(index 0 in "我的喜欢")`；✎ → 就地输入框 → Enter → `playlist: renamed … -> "测试改名"`。换源守卫实测：点 QQ 巅峰榜·热歌第一首 → `music: panel play tx:002lzYCa14usQ5 慌啥子嘛 (赵本山版)` → `failed: 后端失败: 触发人机验证` → `music: switch source tx -> wy:3451961424 ("慌啥子嘛")`，真放出来的还是原名（`SameSong` 只认同名：归一化去掉括号/标点/空格），搜不到就不放、日志 `music: switch source … skipped: 没有同一首歌（…）`；`PlayFromPanel` 收 `label` 并推回 `queueLabel`，队列标题显示「来自 X」。截图 `m16/player.png`、`m16/rename.png`。回归：m7 16/16 & 9/9、m11 10/10、m12 正常、m13 9/9、m14 26/26、m15 27/27 + 18/18 |
| M15.5 | 环境整理：部署目录可覆盖 | ✅ 2026-11-16 | `build.cmd` 里写死的 `set DEPLOY=E:\penguin-wall2` 改成 `if not defined PENGUIN_DEPLOY set PENGUIN_DEPLOY=E:\penguin-wall2` + `set DEPLOY=%PENGUIN_DEPLOY%`，换机器 `set PENGUIN_DEPLOY=D:\penguin-wall-2` 再跑就行（README「编译」段落写清楚了）；`.gitignore` 加 `data/`、`lyric/`——大模型档案/密钥库与歌词动画库都留在程序目录，别等误提交；基线复核 `node --test core/test/` **27/27**、`build.cmd` → `BUILD OK` + `DEPLOYED -> E:\penguin-wall2\penguin-wall.exe`（部署目录与 `bin\` 哈希一致） |
| M27 | 移除场景壁纸（WE `.pkg`） | ✅ 2026-11-16 | `Library.FromProject` 遇到 `type: scene` 或带 `scene.pkg` 的工程只记一行 `library: skipped scene <目录>` 就跳过；`BuildScene`/`FindScenePreview`/`Sources.SceneSource`/`GifDocument`/`ShortHash` 整块删掉（`WallpaperKind.Scene` 枚举留着读旧数据）。汇总行仍是 `23 wallpaper(s), 0 scene preview(s)`，另加 `library: skipped 15 scene project(s) - .pkg needs Wallpaper Engine itself`（本机 WE 工坊 14 个 + fixture 1 个）。升级前桌面正好是场景：`Library.LooksLikeScene` 认出 ini 里的 `current` → `library: saved wallpaper is a WE scene (no longer supported): …scene.pkg` → `library: scene fallback -> …`，新 id 写回 ini，面板 `ui: scene fallback notice` 后弹一次「场景壁纸已不支持，已切换到「…」」；面板去掉 `场景` 筛选 chip、场景预览分支与那句 pvHint。验收 `E:/tools/media-test/m17/m27.mjs` **20/20**（fixture 库 scene/video/web/image 各一；真实 `current=…431960\2950039964\scene.pkg`；回退到能播的那张且文件真的在；`#toast` 里真有那句话；筛选「视频」仍只出 10 张视频卡；第二次启动不再提示、直接从 ini 那张开始），日志 `m17/m27.log`、`m17/m27-second.log`。回滚：恢复扫描分支（枚举没删）；用户文件一个都没动 |
| M17 | 歌词动画库 + 按歌匹配 | ✅ 2026-11-16 | 新 `src/LyricLibrary.cs`（`lyric\library.json`：索引、命名去重、头部注释、绑定/默认/改名/移除/导入/重建，原子写 + `.bak`）、 新 `src/SongKey.cs`（把 `TitleKey` 从 MainWindow 抽出来，换源守卫和动画库共用）、 `Engine.SelectLyricLayer(path, why)`（跟 `_appliedLayer` 比，**只有变了才 `ApplyAll`**，日志 `layer kept` / `renderer ->`；关着桌面歌词只写 ini，日志 `renderer saved -> … nothing is rebuilt`）、 `MainWindow.SyncLyricLibrary` 挂在 `PlayTrack` 上、`UseDefaultRenderer`（「选择文件…」「用模板做一份」= 设默认动画，「内置」顺手清掉默认）、`LyricPayload` 多带 `library`（entries/matchedBy/currentId/defaultId）、命令行 `--no-lyric-library` 与 `--library-selftest <folder> <tracks.json>`。 **解析优先级**：`source:id` 精确绑定 → 歌名（归一化去括号/标点/空格，同名取最新且文件还在的那份）→ 默认动画 → 内置；文件被删就跳过并记一行 `is not on disk any more`。 **迁移**：ini 里原来那份 `lyric_layer` 自动登记成 legacy 条目并设为默认（`library: adopted … as the default animation`），升级后开箱行为不变；`lyric_library=0` / `--no-lyric-library` 一键回滚成"全局一份"。 验收 `E:/tools/media-test/m17/m17-selftest.mjs` **17/17**（纯逻辑，`--library-selftest`）：5 份动画 → 绑定命中、同名取最新、`（Live版）`归一化后同一首、无默认时回 `(builtin)`、指定默认后回 `(default) 默认动画.js`、绑定仍压过默认、索引带 sha256/size、`ai-lyric-…` 显示「未命名（2026-11-15 18:27）」、非法字符→下划线、`CON`→`_CON`、首尾空格与点去掉、已有同名→`(3)`、长标题截到 60 字、删掉文件后同名退到另一份。 真程序 `E:/tools/media-test/m17/m17-app.mjs` **21/21**（两首真歌，真网络）：`海阔天空 wy:347230` 命中绑定 `m17-test-A.js`、`晴天 wy:186016` 按歌名命中 `m17-test-B.js`、A→B→A 每次 `renderer ->`、第三首没绑定的歌落到 `(default)` 时 `layer kept`（**没有多余重载**）、删掉 B 的文件后 `is not on disk any more` 并退到默认、`--no-lyrics` 时切歌一条 `renderer ->` 都没有但 ini 仍写对、两张截图平均色 A 红 +11.9（A={32.1,57.1,66.5} B={24.6,61.5,70.3}）。 回归：`node --test core/test/` 27/27、m10 **37/37**（补了 `library.json` shield 与 `lyric_layer` 清空，否则上一轮的默认动画会插进渲染器序列）、m16 面板 **33/33**（跑完自动清库）。 回滚：`lyric_library=0`；文件都在地上，删 `library.json` 也只是重新扫一遍。|
| M21 | 节拍层：只靠词时间就能动 | ✅ 2026-11-16 | 不改内核、不碰音频：`assets/lyric/lyric-layer.js` 新增 `lineBeat(line, t)`——每个 `words[].start` 算一记击打（行首权重 1.0、句中 0.62），按 `BEAT_DECAY = 0.34 s` 指数衰减成 0..1 脉冲；映射到当前句涨缩 2.2%、句下一团青色光晕、`shadowBlur` 0.4→1.0×字号、唱到的字提亮，并导出 `window.penguinLyric.beat([seconds])` 给别的渲染器读。`assets/lyric/layer-template.js` 同一套 helper（涨缩 1.6%、行下进度条随字长高变亮）。教程新增 `docs/lyric-renderer-guide.md` §5.6，`docs/samples/lyric-layer-minimal.js` 头部注明"逐字弹跳就是节拍层的最小实现"。验收 `E:/tools/media-test/m17/m21.mjs` **14/14**（无头 Edge + `docs/samples/lyric-sandbox.html`）：内置渲染器 `penguin.lyric/1` 不变、`beat()` 30 秒扫样 `max=1` / `min≈2e-22` / 20 个峰、峰值后 0.5 s 内最低掉到 **0.29**（是衰减曲线不是硬切）、相隔 430 ms 的两帧像素确实不同；模板同样 `max=1`、20 个峰；**M21 之前的渲染器从 `git show HEAD:` 拿出来加载，`typeof beat === undefined`**（对照）。真程序（真网络真歌）：`--music-lx wy:347230:320k --lyric-layer assets/lyric/lyric-layer.js --lyric-shot` → `lyric: layer …lyric-layer.js (11368 bytes)`、`page renderer penguin.lyric/1`、`lyric: doc 46 lines, 642 words`、`page drift=-13/0/-1 ms`，桌面截图 `m17/beat2.png` 上能看到当前句的青色光晕与已唱部分高亮。回滚：只动渲染器文件，换回旧版/内置即可 |
| M16 | AI 服务商 / 模型 / 密钥 | ✅ 2026-11-16 | 新 `assets/llm-providers.json`（9 个预设：DeepSeek / OpenAI / Kimi / 智谱 / 通义兼容 / 硅基流动 / OpenRouter / 本地 Ollama / LM Studio，各带 `keyRequired` 与离线模型名，文件缺了就退回 `LlmConfig.BuiltInProviders` 常量表）；新 `src/SecretVault.cs`（`data\llm-keys.dat` = `PWKEY1` + `ProtectedData.Protect(json, "penguin-wall/llm-keys/v1", CurrentUser)`，原子写 + Hidden，解不开只记一行「要重填」、绝不退回明文）；新 `src/LlmConfig.cs`（`data\llm.json`：`version/active/profiles{base,model,label,models}`，`Providers()` = 目录 + custom/legacy 假条目，`Key/SetKey/ClearKey` 走密钥库，`MigrateFromIni()` 首次启动把 ini 的 `llm_base/llm_model/llm_key` 搬成 `legacy` 档案、ini 先备份成 `data\penguin-wall.ini.bak-<时间>` 再删掉 `llm_key=`）；`Settings.Remove()`；`build.cmd` 加 `/r:"%FW%\System.Security.dll"`。 边车：`core/llm.mjs` 加 `modelsUrlOf()`（`endpointOf()` 之后把 `/chat/completions` 换成 `/models`）、`listModels()`（15 s，认 `data[].id` / `models[].name` / `models:["a"]`，排序去重，失败回 `{models:[],warning}` 而不抛）、`test()`（先 `/models` 再 `max_tokens:1` 的 chat；401/403/404/429 走现成的 `upstreamError`，别的状态码降级成「接口可达，模型名未验证」）、`generate()` 在 `keyRequired:false` 时允许空 key 且**不发 Authorization 头**；`core/api.mjs` 加 `POST /v1/llm/models`、`POST /v1/llm/test`。 面板：AI 区块重排成 服务商下拉（有密钥的标「有密钥」）+ `刷新模型列表` + `测试连接`，模型名是 datalist（能挑能手打），接口/密钥/额外要求各一格，每格 change 就发对应命令（`llmProvider/llmModel/llmBase/llmKey/llmHint`，另有 `llmKeyClear/llmModels/llmTest`），密钥存下即清空输入框、placeholder 写「已保存 …后四位」；`lyricAi` 仍把这一页的值一次带上，音乐页那颗按钮只发命令、照旧用存好的那份。 验收 `E:/tools/media-test/m16b/run.mjs` **43/43**（迁移 → 选服务商 → 刷新模型列表 → 测试连接 → 生成 → 落盘事实 → 重启 → 无密钥的本地模式，日志 `sk-` 0 行，截图 `m16b/ai-block.png`）；单测 `node --test core/test/` **31/31**（+4：`modelsUrlOf` 四种写法、`/models` 三种形状、`keyRequired:false` 不发头、401 可读错误与 `max_tokens:1` 降级）。 回归全过：m14、m15、m16 面板、m10、m17、m21、m27、m28。 回滚：删 `data\llm.json` 与 `data\llm-keys.dat`，从 `data\penguin-wall.ini.bak-*` 把 `llm_key=` 抄回 ini（老版本只认 ini）。|
| M28 | 视频壁纸可播放：探测 + 两条解码路 + 原因卡 | ✅ 2026-11-16 | 新 `src/MediaProbe.cs`（ffprobe 读 codec/profile/pix_fmt/分辨率/时长/音轨/容器，按 路径+大小+mtime 缓存；读不出来时把 ffprobe 的第一句真话记成 `Damage`）、 `src/Sources.cs`：`VideoWallpaper` 的 `MediaFailed` 现在记 `video: failed <文件> hresult=0x… msg=… size=…` 并把失败交给引擎；新 `BrokenWallpaper`（原因卡：文件名、探测到的编码、两个解码器各自的原话、一句建议，底下垫壁纸自己的 `preview.jpg`）；`MediaPage` 生成的页面自带 `error`/`stalled` 上报（`penguin-media-error`）； `src/Engine.cs`：`BuildVideo` 三选一（歌词要页面 / 探测说系统解码器不解 vp9-av1-vp8 / 刚被拒过 → 网页引擎；否则 WPF）、`OnSourceFailed` + `RetryAfterFailure`（失败自动换另一条路再试一次，两条都不行换原因卡，显式 `apply` 会清零重试）、每个视频各自记两边的原因； `src/MainWindow.cs` 加 `probe` 命令（面板选中视频时问一次，回编码/时长/容器并把分辨率补进条目）、`ui/app.js` + `ui/style.css`（预览 `preload="metadata"`、失败把 `MediaError.code` 翻成人话并退回缩略图、facts 显示编码/时长/容器、提示条改成 `.media` 的兄弟以免被一起换掉）。 **这台机器实测的编码矩阵**（`E:/tools/media-test/m28/fixtures/`，ffmpeg 现造）：H.264 8-bit / HEVC 8-bit / HEVC 10-bit（yuv420p10le）/ 中文+空格路径 / 208 MB 工坊 1080p —— 系统解码器都能播（`video: opened 320x180`，桌面 `--snapshot` 抓到真帧，平均色 377.6 / 371.8）；**VP9 WebM 与 AV1 系统解码器解不了**，探测认出后直接进网页引擎、连一次失败都没有（页面截图 371.6 / 371.5）；容器损坏的 mp4：`probe failed … moov atom not found` → `video: failed … hresult=0x80070002 size=17301` → 自动换网页引擎 → `video: page failed … MEDIA_ERR 4 PipelineStatus::DEMUXER_ERROR_COULD_NOT_OPEN` → `video: both decoders refused` → `video: reason card`，桌面截图里是卡片（不是黑屏）；mkv（VP9）这台机器的 MF 反而能播，Chromium 打不开 mkv，所以它只在 WPF 那条路上跑；ini 的 `current` 指向已删文件时启动换成能播的壁纸、不弹原因卡。 **顺带查清的老问题**：同一个文件"有时能播有时不能"就是这两条路——开着桌面歌词的 mp4/webm 走 Chromium（能解 VP9/AV1），关着走 Media Foundation（解不了），所以以前关歌词就黑；现在两条路都试、也都说得出原因。用户工坊里 12 个视频（9 个 H.264 mp4 + 1 个 HEVC + 3 个在网页壁纸内部的 webm）全部能播，不需要转码。 验收 `E:/tools/media-test/m28/run.mjs` **42/42**（编码矩阵 10 项 + 面板 5 项，含"桌面截图不是黑屏"的像素断言）；回归：`node --test core/test/` 27/27、m10 **37/37**、m17 **21/21**、m16 面板 **33/33**、m21 **14/14**。 回滚：探测只读不写，两条路与原因卡没有开关（黑屏没有保留的意义）；真要回去就把 `BuildVideo` 换回"按扩展名二选一"。
| M16.5 | Magpie 聚合中转：一个地址一把 token 用上所有上游 | ✅ 2026-11-16 | 预设（`assets\llm-providers.json`，`LlmConfig` 内置兜底同步）加第一条 `{id:"magpie",name:"Magpie 聚合中转",base:"",keyRequired:true,note:"一个密钥 · 多个上游"}`，`LlmProvider.Note` 新字段进下拉；`ParseProviders` 允许空 base，`MigrateFromIni` 挑默认服务商时跳过空 base 的条目（**新装机器仍选 DeepSeek**，Magpie 只排第一等你填地址）。`core\llm.mjs`：导出 `describeUpstream()`（`200+{error}`、`error.type=upstream_error`、`error.code=model_not_found`、裸 404 各有说法，带 `kind`/`code`/`retryable`；401/403 不重试、也不误报成「模型不存在」）、`nextModel()`（先同厂商前缀、再任意、没得换回 null）、`generate()` 拆成 `generateOnce` + 重试循环（只重试一次；第二次失败把两个模型名写进错误），`test()` 的 `200+error` 也走同一套文案；`core\api.mjs` 的 502 里带上 `attempts`。`src\MainWindow.cs`：请求带 `models`（整份档案的模型列表）、`retry`（ini `llm_magpie_retry`，默认 1）、`provider`；成功后按 `usedModel` 改档案、`_llmModelEpoch++`、日志 `llm: model now … (was …, after retry)`、状态行「换了 X 重试成功；已换上 …」；base 空时给 Magpie 一句专门的提示。面板：新 `ui\llm-models.js`（`filterModels` 纯函数 + `LIMIT=200`，面板与单测共用这一份），模型格打字即过滤（空格分词、厂商前缀算名字）、只画前 200 条、下面一行「共 300 个模型，先列前 200 个——在模型格里继续输入可以缩小范围」/「匹配 3 / 300 个模型」，`modelEpoch` 变了模型格跟着换成新模型；`llm: retry` 只由边车写一条（`llm: retry <old> -> <new> after <code>`）。 **证据**：`E:/tools/media-test/m16.5/run.mjs` **43/43**（三次真程序：新装默认 DeepSeek、下拉第一条带「一个密钥 · 多个上游」、接口格子给 Magpie 地址的样子、密钥格子写「Magpie 的 token」、刷新回 300 个只画 200、`claude` 过滤剩 3 条、测试连接「可用（9 ms）」、生成并应用；`llm.json` 存全量 300 条且无密钥、DPAPI 库 268 字节 PWKEY1 密文、日志 `sk-` 0 行；重试：第一次 `200+upstream_error` → 换 `anthropic/claude-3-5-haiku` → 状态行「换了…重试成功」、日志正好一条 `llm: retry`、档案与模型格都切到新模型、新文件照常落盘；`llm_magpie_retry=0` → 只发一次、报「这个接口没有这个模型（HTTP 404，code=model_not_found）」、不改档案不落文件），截图 `m16.5/magpie-block.png`、`m16.5/retry-status.png`，完整输出 `m16.5/run.out`；单测 `node --test core/test/` **38/38**（+7：`describeUpstream` 五种包法、`nextModel` 选择规则、`200+error` 算失败、重试成功/关掉/无可换/两次都失败、`filterModels` 规则与 200 上限）。 回滚：删掉预设里那条与 `data\llm.json` 里的 magpie 档案（密钥库里那条留着无害）；`llm_magpie_retry=0` 关掉重试。 |
| M19 | AI 写的动画按歌入库：存成歌名、重写自己那份、给别的歌写也不打断桌面 | ✅ 2026-11-17 | `src\LyricLibrary.cs`：`LyricEntry.ScriptSha256`（正文哈希，文件头不算；`FillFileFacts` 一起算）、`ScriptHashOfFile` / `StripHeader` / `Sha256OfText` / `FindByScriptHash`（老条目没有 `scriptSha256` 就现算）、`FindRegenerable(trackKey)`（同一首歌里**文件还在、`source=ai`** 的那一份；索引里残留的「文件早没了」的老条目跳过——这一条是验收时真踩到的：老 `ai-lyric-*.js` 条目抢在前面，重新生成会另起一个 `(2)`）、`GenerateFile(title, track, script, hint, provider, model, prompt)`（文件名=歌名走 `FileNameFor`，同一首歌写回它自己那份，写入 `HeaderBlock(entry)+script`，`FillFileFacts` + `Save`，返回 null = 写不进去）。`src\MainWindow.cs`：`GenerateLyricAnimation` 变薄（真正干活的是 `StartGeneration(track, doc)`，记住 `_generatingTrack`）、`RegenerateForEntry(id)`（库里那条 → `TrackOfEntry` 按 `trackKeys[0]` 拆 `source`/`id` → 正在放的就是它就用内存里的词，否则 `Core.ResolveLyric` 取词，取不到给一句人话）、`OnAnimationResult` 重写落盘段（先查 `FindByScriptHash`：同内容就复用并 `Bind` 上这首歌；否则 `GenerateFile`；`IsSameSong(track, _now)` 才 `SetLyricLayer` + `llm: applied`，否则只入库 `llm: stored … not playing` 并保留桌面动画）。面板：`设置 → 歌词 → AI 写动画` 里多一行「这首歌现在用的是 **X.js**（AI 写的 · 模型名）」+「重写这一份」（`ui\app.js` 的 `ownAnimationHtml` / `aiEntryNow`，点击发 `{cmd:"libraryRegenerate", id}` 并顺手把格子里的接口/模型/密钥带上，和「生成并应用」一致），说明文字改成按歌名存。 **证据**：`E:/tools/media-test/m19/run.mjs` **49/49**（假 OpenAI 接口三种回答 + 真程序真边车；库里先清空再跑、跑完原样放回）：`library: generated 347230.js for "347230" (bound wy:347230)`、文件头 `// @penguin-layer name=347230`、索引 `source=ai`/`trackKeys`/`model`/`sha256≠scriptSha256`、ini `lyric_layer` 指过去、状态 `已换上 347230.js（8.7 KB，0.0 s）`；面板「重写这一份」→ 同一个文件被重写（`llm: applied` 两条、没有 `347230 (2).js`、内容是第二版）；换 `wy:186016` → `186016.js` 绑 B，两份并存；对不在放的 A 发 `libraryRegenerate` → `needs its own lyrics (wy:347230)` → `llm: stored … not playing`，这一段**没有 `llm: applied`**（桌面动画不被打断）、ini 仍指 B、mtime 与正文哈希都变了；同内容 → `library: same content, reusing 347230.js (bound wy:186016)`、不多写文件、那份同时绑两首歌；401 → 一句话原因、文件与索引都不动。截图 `m19/own-animation.png`，完整输出 `m19/run.out`、日志 `m19/run1.log`~`run3.log`。回归：`node --test core/test/` **38/38**、m14 **ALL PASS**、m16b **ALL PASS**、m16.5 **43/43**（这三条固定在 `lyric_library=0` 的老落盘路径上，按歌命名的链路由 m19 专测）。回滚：`lyric_library=0` 回到「时间戳文件、不带头、不绑歌」；`library.json` 删掉也只是按文件头重扫一遍。 |
| M18 | 面板「动画库」页：谁绑了哪份、默认是哪份，都能在这儿管 | ✅ 2026-11-17 | `src\MainWindow.cs`：命令分发加 `libraryBind / libraryUnbind / libraryDefault / libraryRename / libraryRemove / libraryImport / libraryRebuild / libraryOpenFolder`；新方法 `LibraryUsable()`（库没起来或 ini `lyric_library=0` 各给一句人话）、`AfterLibraryChange(why)`（先写日志再 `SyncLyricLibrary(_now)` + `SendState()`，所以正在放的那首当场换层、别的歌不动）、`BindLibraryEntry`（不带 trackKey = 正在放的这首歌）、`UnbindLibraryEntry`、`SetLibraryDefault`（空 id = 清默认回内置）、`RenameLibraryEntry`、`RemoveLibraryEntry`、`ImportLibraryEntry(path)`（给了 path 就跳过对话框，测试走这条）、`RebuildLibrary`（先记住默认文件名，重建后按文件名找回，日志 `library: rebuilt 2 -> 2 entries (default X.js)`）。`src\LyricLibrary.cs`：`PayloadForPanel` 每条多推 `hint/contract/sha256/scriptSha256/updatedAt`（面板才有哈希与时间可显示）。面板 `ui\app.js`：新视图 `lyrics`（左栏「音乐」「设置」之间一颗，`VIEW_META` 有它，搜索框显示与 `no-side` 跟着切）、`renderLyrics` / `lyricRowHtml`（当前 / 默认 / 文件不在了 三个角标 + 来源·模型·绑了几首·大小）/ `lyricDetailHtml`（键值表 + 可点掉的绑定 chip + 绑到这首歌 / 设默认 / 取消默认 / 让 AI 重写 / 移除 + 改名格）/ `lyricOwnBar`（正在播放页那行「这首歌的动画 X.js（按绑定）」+ 为这首歌写一版 + 换个默认），点击委托加 `[data-lyb]`，`#search` 的 placeholder 跟着视图换、`#lybRename` 的值在整页重渲染中保住；`ui\style.css` 一段 `.lyb-*` / `.own-anim`。 **证据**：`E:/tools/media-test/m18/run.mjs` **82/82**（四次真程序；开跑前把 `lyric\` 的 `.js` 与 `library.json*` 挪走，从空库起步，跑完原样放回）：导入两份（`library: imported m18-a.js from m18-a.js`，索引两条 `source=import`、不自动绑定不抢默认）→ 列表/详情/搜索过滤（`2 份动画 · 匹配 1`）→ 绑到正在放的这首歌（`library: bound m18-a.js to wy:347230` → `library: "347230" -> m18-a.js (bound wy:347230)` → `lyric: renderer -> …m18-a.js (bound wy:347230)`，面板「当前」角标 + `wy:347230 ×`）→ 换歌「取消默认」（`library: default cleared (built-in)` + `library: "186016" -> (builtin)`）→「设为默认动画」（`library: default -> m18-a.js` + `library: "186016" -> (default) m18-a.js`）→ 改名（`library: renamed m18-a.js -> m18-改名.js`，头里 `name=` 跟着改、正文一字未动、绑定与默认都还挂着）→ 整理索引（`library: rebuilt 2 -> 2 entries (default m18-改名.js)`）→ 解绑（`library: unbound m18-b.js from wy:186016`）→ 移除（`library: moved m18-改名.js -> removed\m18-改名.js`、索引剩一条、默认跟着没了、B 回 `(builtin)`）。截图 `m18/lyb-list.png`、`m18/lyb-default.png`、`m18/lyb-after.png`，日志 `m18/run1.log`~`run5.log`。回归：单测 **38/38**、m19 **49/49**、m14 **ALL PASS**、m16b **ALL PASS**、m16.5 **43/43**、m17 自检 **ALL OK**。回滚：面板只是 `library*` 命令的调用方，摘掉 `ui` 里那段与这几个命令就回到 M17 的「设置页一份」，数据格式没动。 顺带记两条：**①** 库里没有默认时，重启会把 ini 里那份（**哪怕它绑在某首歌上**）采纳成默认（`library: adopted …`，M17 的老规矩），面板如实显示「默认」——要不要改成「绑了歌的不当默认」是行为变更，留到后面单独立项；**②** 面板偶尔会自己重载一次（整页 DOM 空一瞬间），所以验收驱动每一步都要「等界面到位再断言」，不能靠固定延时。 |
| M26 | 设置页重排：音源脚本两行卡片、右侧预览键值两列、按钮/开关/焦点到位 | ✅ 2026-11-17 | 只动前端三份文件（`ui\app.js`、`ui\index.html`、`ui\style.css`），后端与命令一条没改。`ui\app.js`：`lxRowHtml` 从「一行名字 + 一长条 meta」改成两行卡片——`.lx-card-head`（`.lx-name` 省略号 + `.lx-ver` + `.lx-state on/warn/off` 状态点 + `.lx-chips` 平台 chip）与 `.lx-card-foot`（`.switch small` + `.lx-note` + danger 的「移除」），停用仍是 `.lx-row.off` 且 `[data-lx-toggle]` / `[data-lx-remove]` / `[data-lx-folder]` / `.lx-list` / `.lx-empty` 原样保留（m10 的驱动一行没改）；`lyricSourceBlock` 改成 `.block`：`.block-head`（标题 + 一句说明 + `?`）+ 一行 `.lx-sum`（`N 个启用 / M 个已装 · 文件夹`，路径 `midEllipsis()` 中间省略、`title` 里是全路径）+ `.lx-tools`（添加脚本 / 打开文件夹 / 刷新状态，与列表左对齐）+ `.lx-list`（限高自己滚）；新 `sectionHead()` / `moreHtml()`：七个分区统一「标题 + 一句 + ?」，四条长说明（媒体键独占、歌词渲染器、自己的动画、音源脚本的移除语义）收进 `?`；`renderSide`：`facts` 改成 `fact()` 生成的键值对，空值不说「—」而说原因（分辨率「还没读到（视频要等解码器探测完）」、大小「读不到文件大小」、编码「解码器没报编码」），位置行是 `.mono` + `midEllipsis` + 「在文件夹中显示」按钮，`#btnApply` 在这一张正是当前时 `hidden` 掉、换成 `#pvState` 徽标（仍保持 `disabled`，老驱动不会误点）；`renderContent` 按视图给 `#content` 加 `.settings`。`ui\index.html`：`.actions` 里加 `#pvState`。`ui\style.css`：`.section-head` / `.more`（`summary` 画成 `?` 圆点）、`.block` / `.lx-card-*` / `.lx-state{.on,.warn,.off}` / `.lx-chips`、`.facts` 换 `grid-template-columns: max-content minmax(0,1fr)` + `.dim` + `.loc`、`.state-badge`、`.mono`（Cascadia Mono + `tabular-nums`）、`:focus-visible` ring（4 条）、`.switch input{inset:-8px 0}` / `.switch.small input{inset:-10px 0}`（点击区 40px，视觉尺寸不变）、`.content.settings > .section{max-width:980px}`、`.content.settings .row .ctl .btn:not(.tiny){height:34px}`（与 select 同高）、`@media (max-width:1200px)`（`.app` 第三列 404 → 336、chips 换到第二行、`.lx-list` 限高 260）。 **证据**：`E:/tools/media-test/m26/run.mjs` **58/58**（真程序真边车，两次启动：1360×860 与 1080×680；`lx\` 里三份脚本——真星海（6 平台）、名字 68 字的、普通停用的）：点「应用到桌面」→ `probe: badge shown=已应用到桌面 h=36 applyShown=false applyDisabled=true`；`facts=类型 网页 来源 本地 分辨率 还没读到（视频要等解码器探测完） 大小 5 KB 位置 …在文件夹中显示`、`dims`/`bareDash=0`、`locMono="Cascadia Mono"`。设置页 `rows=HF,HF,HF`、`states=on,off,off`、`chips=6`（`kg/kw/mg/qs/tx/wy`）、`sum=1 个启用 / 3 个已装 · E:\penguin-wall2\lx`、`tools nb=3 which=add,openFolder,list align=146/146`、`doc=1348/1348 cardOver=0 chipsOver=0`、长名 `longScroll=975/611`、`sections=7 heads=7 mores=4 h3s=7`、`switch=40 smallSwitch=40 btn=34 select=34`、`tabular=tabular-nums`、`lxList=auto/340px`、`focusRules=4`、`tab n=37 focused=10/10 ordered=36/36 first=setFps`（`#btnApply` 与 `#pvState` 都不在 Tab 序列里，四个 `?` 进得去）。行为不变：`ui: lx toggle 星海音乐源.js -> false` → `off=3 count=0 个启用 / 3 个已装` → `-> true` → `on=1 chips=6 count=1`，`ui: lx list` 照发，工具栏三颗都在。窄窗 `side=336 content=644`、`doc=1068/1068 cardOver=0 chipsOver=0 align=138/138 switch=40 smallSwitch=40`、facts 同样无裸「—」。截图 `m26/settings-1360.png`（284 KB）、`m26/settings-1080.png`（216 KB），日志 `m26/run1360.log`、`m26/run1080.log`。回归：单测 **38/38**、m10 **37/37**（只把那条按老文案写死的断言从 `v3.2.19 · ● 运行中` 放宽成 `v3.2.19.*运行中`，DOM 选择器全部原样可用）、m16b **ALL PASS**、m19 **49/49**、m18 **82/82**、m14 **ALL PASS**、m16.5 **43/43**、m17 自检 **ALL OK**、m28 **ALL PASS**（`#pvFacts` 的新格式直接吃下了 `编码/时长/容器/位置` 那几条断言）。回滚：`git revert` 这一个提交即可——改的全是三份前端文件的渲染与样式，命令、数据格式、ini 键一个没动。 **顺带一条环境事故**：m19/m14/m16.5 的 `shieldLlm` 收尾时 `llm-keys.dat` 吃到 EPERM（程序刚退出，文件还被握着），用户的 DPAPI 密钥库被测试密钥覆盖；已用 `m26/restore-llm-key.mjs` 走程序自己的 M16 迁移路径还原（`llm: moved the key from penguin-wall.ini into data\llm-keys.dat` → `llm.json active=legacy`、`llm-keys.dat` 284 字节、ini 里没有 `llm_key`），`data\penguin-wall.ini.bak-20261117-205133` 原样保留。以后跑这三个用例前后都要看一眼 `llm-keys.dat` 的字节数。 |
| M30 | 歌词动画层置顶：透明悬浮层 + 面板/托盘一颗开关 | ✅ 2026-11-19 | 新 `src/LyricOverlay.cs`（`LyricOverlay` 管每屏一个 `LyricOverlayWindow`：`WindowStyle=None` + `AllowsTransparency=true` + `Topmost=true` + `ShowInTaskbar=false` + `ShowActivated=false`，承载 `WebView2CompositionControl`（`DefaultBackgroundColor=Transparent`）；`SourceInitialized` 里补 `WS_EX_TRANSPARENT \| WS_EX_NOACTIVATE \| WS_EX_TOOLWINDOW` 点击穿透，实测回读 `lyric: overlay styles=0x080800A8`（含 `WS_EX_TRANSPARENT 0x20`）；屏幕像素按 DPI 换算成 DIP 再定位（本机 125%）；渲染器取 `Lyrics.Script(_appliedLayer)` 内联进一次 `NavigateToString`（`</script` 转义成 `<\/script`），**不用** `AddScriptToExecuteOnDocumentCreatedAsync`（那会在每次换歌时叠第二份渲染器、两张 canvas 叠画）；与桌面页共用同一个 `WebWallpaper.Environment()`（同 webview2-data 同 flags，第二套 options 会被拒）；时钟/文档走现成的 `penguin-clock` / `penguin-lyric` 消息，渲染器分不出自己在桌面还是置顶层；隐藏用 `Hide()` 不用 opacity——collapse 合成控件本身试过会坏：初始化期被 collapse 后再可见就永不出画）； `src/Engine.cs`：`SetLyricTopmost(on)` 写 ini `lyric_topmost` 后建/拆覆盖层（**不重建桌面页面**——壁纸不重载、音乐不断），`RefreshOverlay()` 让覆盖层跟着桌面层的渲染器走 + 让路决策（`!_panelActive && !_suspended`，与 Surface 同一套全屏/锁屏 NotificationState），`SyncLyricDocToSurfaces()` **同一时刻只有一层画词**（覆盖层开着时桌面 surface 收空文档，日志 `lyric: desktop layer paused (overlay on)`；关掉立刻 `resumed` 并交还真文档），`OnMusicTick` 同一时钟喂覆盖层（无第二定时器、无多余 `/v1/lyric` 请求），`Start()` 按 ini 恢复（`lyric: overlay restored`），`Dispose` 清理； `src/MainWindow.cs`：`Activated/Deactivated → SetPanelActive`（面板在前台时覆盖层临时隐藏，2026-11-18 拍板）、`lyricTopmost` 命令 + `ToggleLyricTopmost(from)`（托盘与面板走同一个 Engine 方法，三处入口永远一致）+ Toast 文案写明「面板在前台时不显示，切到别的窗口才看得到」； `src/TrayIcon.cs`：「歌词置顶」勾选项（`CheckOnClick`，勾选态跟 `engine.LyricTopmost`）； `src/Options.cs`：`--no-lyric-topmost` 只强制本次运行、不写 ini； `src/Interop.cs`：补 `WS_EX_TRANSPARENT` 常量 + **修一个真 bug**——`SHQueryUserNotificationState` 原来 DllImport 到 `shcore.dll`（shcore 没有这个导出，marshaler 抛 `EntryPointNotFoundException` 被吞、`NotificationState()` 永远 -1，全屏/锁屏让路从来没触发过），改成 `shell32.dll`； `ui/app.js`：设置 → 歌词「歌词置顶」开关（长说明收进「?」）+ 音乐页横条同一颗开关。 **spike 结论**（`E:/tools/media-test/m30/spike/`）：分层窗口 `AllowsTransparency=true` + `WebView2CompositionControl` 能真透出**别的窗口**——下层纯色窗口原色 (255,0,170) 铺满覆盖层区域、黑色 **0.000%**、页面绿框绿字正常画；普通 `windowed` 控件同样可行；`DwmExtendFrameIntoClientArea(-1)` 那条 **40.87% 黑块**，排除。**选 composition 控件**。 **证据**：`E:/tools/media-test/m30/run.mjs` **ALL PASS (58/58)**，日志 `m30/acceptance-run-m30fix4.log`。关键 PASS 原文：`PASS E2 …分段真敲 48 行标记词，读回 384/384 uniq=48` `[{"tokens":"384/384","uniq":48,"frontFixes":0,"ms":43726,"shot":"183KB"}]`（记事本真敲不被覆盖层挡、不抢前台）；`PASS E3 歌词带高度真双击 → UIA 选中的词=点击行标记、选区矩形含点击 y、全程前台=记事本` `[{"sel":"e2ln30","click":"287,816","tokenOk":true,"rectOk":true,"fgOk":true}]`；`PASS F2 render off -> 全屏程序`、`PASS F3 [{"n":4,"maxGap":2037,"back":0,"playing":true}]`（让路期间音乐不断）、`PASS F4 lyric: overlay shown`。截图（都在 `E:/tools/media-test/m30/`）：`overlay-on.png`（177KB）、`overlay-off.png`（139KB）、`settings-on.png`（359KB）、`cycle-off.png`（243KB）、`desktop-layer-active.png`（1535KB）、`desktop-layer-paused.png`（1444KB）、`restored.png`（172KB）、`settings-restored.png`（358KB）、`notepad-typed.png`（183KB）、`focus-back.png`（163KB）、`fullscreen-back.png`（197KB）。回归：`node --test core/test/*.test.mjs` **38/38**、m10 **37/37**、m18 **82/82**、m19 **49/49**、m26 **58/58**、m28 **ALL PASS (42/42)**。 **未验证（四项，别写成已验证）**：① 真点开始菜单（E2b/E3b）② 锁屏让路 ③ 托盘菜单勾选态（验收跑 `--no-tray`）④ 多屏每屏一层（本机单屏）。 **过程中修的两个真问题**：① 产品 bug——`LyricOverlay._shown` 初值 `true` 把「构造期为焐热 WebView2 的物理 Show()」当成「引擎的显示决策」，首次 `SetVisible(true)` 因状态相同早退，**窗口显示着但决策日志永不打**；修法：加 `_decided` 标志，首次决策必定生效。② 验收假阴性——Win11 26H2（build 26300）**开始菜单已并入 `SearchHost`**，`StartMenuExperienceHost` 进程还在但无窗口，认进程名的旧断言在本构建永远失败；教训：shell 宿主进程名不是稳定判据。 **环境事故（照 M26 先例如实记）**：m19 的 `shieldLlm` 收尾吃 EPERM，`llm-keys.dat` 被测试密钥覆盖成 252 字节，已用 `m26/restore-llm-key.mjs` 走程序自己的 M16 迁移路径还原回 **284**，ini 无 `llm_key`，`data\penguin-wall.ini.bak-20261117-205133` 原样保留。 回滚：`lyric_topmost=0` 且不建窗口 = 等于没有这个功能；`git revert` 单个提交。 |

---


## 0. 需求定调（你这次说的两条）

| 需求 | 技术路线 | 结论 |
|---|---|---|
| **歌词要与场景壁纸同时渲染** | 场景 = 网页/WebGL 页面 → 歌词层和场景层**画在同一个 WebView2 页面的两层 canvas 上**，一个 `rAF` 驱动，零合成成本 | 无风险，M2 直接做 |
| **视频、图片上歌词要盖在上面** | 优先把视频/图片也**放进页面**（`<video>` / `<img>`），歌词就是页面里的上层 canvas，天然在上面；只有 Chromium 解不了的容器（mkv/avi/wmv）才回落到 WPF `MediaElement` + 透明覆盖层 | 本机壁纸库实测：视频只有 **mp4 ×9、webm ×3**，chromium 都能放 → **主路线 100% 覆盖**，透明层降级为可选 |

**顺带否掉的坑**：`E:\penguin-wall2\wallpapers\` 里放测试页跑了一次 `--desktop-shot`，整屏截图全被上层窗口挡住——**桌面截图不能用来验收壁纸页面**。所以第一个模块先做一个"页面探针"（M0），后面每个模块都用它出证据。

---

## 1. 环境（已完成，不再是待办）

| 项 | 版本 / 位置 | 状态 |
|---|---|---|
| ffmpeg + ffprobe | 6.1.1-essentials @ `E:\tools\ffmpeg\bin\` | ✅ 已验证 `-version`、PCM 输出字节数精确 |
| 测试音频 | 30 s 440 Hz @ `E:\tools\media-test\tone.{mp3,flac,m4a,ogg}` | ✅ ogg 是故意留的负例 |
| 测试视频 | 10 s 720p H.264+AAC @ `E:\tools\media-test\video-test\clip.mp4` | ✅ 用于 M3 |
| 解码探针 | `E:\tools\dev-probes\probe-mediaplayer.exe` | ✅ 已用于格式矩阵 |
| Node / npm | v26.13.0 @ `E:\nodejs` / 11.20.0（`node:sqlite` 实测可用） | ✅ |
| csc / .NET / WebView2 | 14.8.10001.0（C# 5）/ 4.8.1 / 157.0.4341.46 | ✅ |
| 不装 | Windows SDK（SMTC）、.NET SDK、pnpm、Electron、ffmpeg 上 PATH | 已在 v2 说明理由 |

---

## 2. 已实测的技术事实（后续模块都建在这上面）

1. `MediaPlayer`：wav / mp3 / flac / m4a 可播且时长准确；**ogg(Vorbis) 打不开**；`Position` 0.5 s 内推进 0.5005 s。
2. `MediaPlayer` 播 `http://` 可用；Media Foundation 发 `Range: bytes=0-`（UA `NSPlayer/12.00...`）→ **代理必须回 206**。
3. `ffmpeg -i x.flac -f s16le -ac 1 -ar 22050 -` 输出字节数与理论值一致 → 离线频谱可取数。
4. 壁纸 WebView2 环境带 `--mute-audio` → 网页里永远不出声，音频只能在 C#。
5. `Engine.ApplyAll` 给所有屏上同一张壁纸；一块表面只挂一个 `Visual`（图层要在源内部做）。
6. 桌面表面在 **WPF 消息循环之前** 就初始化 WebView2，那时线程上的 `SynchronizationContext` 只是基类 → `await` 续体落到线程池 → WebView2 报 `CoreWebView2Controller members can only be accessed from the UI thread`（内层 `E_NOINTERFACE`）。修法：初始化前显式装 `DispatcherSynchronizationContext`（`Sources.cs` 的 `WebWallpaper.Initialise`）。面板那条路不走这段，所以一直没事。
7. DevTools 整屏截图的 JSON 会超过 `JavaScriptSerializer` 默认 2 MB → 必须 `MaxJsonLength = int.MaxValue`，否则截 1080p 页面报"字符串的长度超过了 maxJsonLength"。
8. 歌词画布基线在屏高 80%，压到过第三方页面自己的底部控件（池畔小记的番茄钟条）；位置留成参数是 M9 的事。
9. `node:sqlite` 在 Node 26 上**不需要任何 flag**，也不用编译原生模块；建库开 WAL 即可。
10. 连接文件 `%LOCALAPPDATA%\penguin-wall\core.json`（`port/token/pid/startedAt`）由边车**先写临时文件再 rename**，内核这边永远不会读到半个文件；token 每次启动重生成，内核用 `HttpWebRequest` + `Proxy=null` 探活（系统代理不能碰 loopback）。
11. 边车靠**stdin EOF** 判断内核已死：内核重定向 stdin 但从不写入，进程一走管道就断，node 立刻退出——所以壁纸被强杀也不会留下孤儿 node 占着数据库和端口。
12. MediaPlayer 走我们的代理：它用 `Range: bytes=0-` 开流，代理回 206；30 秒的小文件拖动进度条时 MF 在**已开的流里**跳（不会重新发请求），位置确实从 1.1 s 跳到 20.0 s 并继续走。验证工具 `E:\tools\dev-probes\probe-mediaplayer.exe <url> [seekMs]`。
13. ogg 实测：`music: failed`（"安装的编码解码器不支持媒体文件格式"）→ `/fallback` 用 ffmpeg 转 44.1 kHz 16-bit WAV → `music: opened duration=00:00:30`，30 秒 ogg 转码约 0.6 秒，之后吃缓存。`ffmpeg` 不在 PATH 时要在 ini 里写 `ffmpeg_path=`。
14. 上游不认 Range（回 200 全量）时，代理自己跳过/截断再回 206，实测与本地切片逐字节一致——这是拖进度不卡的前提。
15. LX Music 的用户音源脚本**不在安装目录**，在 `%APPDATA%\lx-music-desktop\LxDatas\user_api.json`；`script` 字段以 `gz_` 开头 = base64 后接 **zlib deflate（不是 gzip）**，`zlib.inflateSync` 解得 20162 字节 JS（`gunzipSync`/`inflateRawSync` 都会失败，代码里三个都试一遍）。
16. LX 脚本的 API 面就 4 个入口：`lx.on(EVENT_NAMES.request, ({action,source,info}))`、`lx.send(EVENT_NAMES.inited,{status,sources})`、`lx.request(url,{method,timeout,headers},cb)`（`cb(err,{statusCode,headers,body})`，body 已是 JSON 对象）、可选 `lx.utils.buffer`。**脚本只负责"歌→地址"**：星海只提供 wy/tx/kg/kw/mg/qs 六个源的 `musicUrl`/`lyric`/`pic`，**不做搜索**——搜索是 LX 内核干的，所以 `musicInfo`（id/songmid/hash/name/singer/album/interval）必须由调用方给。
17. 星海音乐源 v3.2.18 的后端 `yy.zddyr.top` **在本机只是 DNS 被污染**（本地解析给 `::`/`0.0.0.0`，AliDNS 给 `154.219.110.116`）——**TCP/SNI 本身通**：`curl --resolve yy.zddyr.top:443:154.219.110.116` 回 200、`curl` 计时 62 ms。所以不需要代理，只要把解析修好（见第 19 条）。系统代理是 `ProxyEnable=0`、`HTTPS_PROXY` 空。
18. `JavaScriptSerializer.Deserialize<Dictionary<string,object>>` 拿到的 JSON 数组**不一定是 `object[]`**（可能是 `ArrayList`）。M6 第一版就靠 `raw is object[]` 数行数，结果边车明明回了 7 行、日志却写 `0 lines`——统计一律走 `AsArray()`（`object[]` / `IList` 都认）。
19. **DoH 出口**可行：`https://dns.alidns.com/resolve`（`accept: application/dns-json`）能拿到被污染的答案；只管换地址，TLS 仍用真实 hostname（SNI 不变），只污染 DNS 的过滤挡不住。策略是「先问系统、答案是黑洞才问 DoH」，`example.com` 这类照旧走系统（`dohLookups` 计数只增在真需要的域名上）。可用 `--doh` / ini `dns_doh=` / 环境变量 `PENGUIN_DOH` 换端点。
20. **这台机器上 IPv6 是半残的**：`dns.lookup(..., {all:true})` 常把 `2409:8c44:…` 排在 IPv4 前面，网易 CDN `m801.music.126.net` 走 IPv6 直接 `connect timeout`，同一 URL 用 `curl`（IPv4/Happy Eyeballs）1.03 s 回 200。代理/解析层因此**一律 IPv4 优先**，并且 node 要「全部地址」时把整张列表交回去，让它自己往下一个走。
21. **搜索不是音源脚本的事**：网易的 `music.163.com/api/search/get/web?s=&type=1&limit=&offset=` 不要 key、不要 cookie，返回的 `result.songs[].id` 正是星海 `wy` 能取址的 id，`duration` 是毫秒；实测把搜到的 id 直接丢给 `/v1/lx/url` 就出真地址。
22. `RegisterHotKey(hwnd, id, MOD_NOREPEAT, VK_MEDIA_*)` 在隐藏窗口上照样生效；注入的按键（`keybd_event`）也会触发 `WM_HOTKEY`，所以媒体键这件事可以自动化验证。注销要逐个 `UnregisterHotKey`，否则键一直归我们。
23. 星海声明了 `lyric` 动作，但**歌词是塞在取流响应里一起给的**（`extraCache.set(id, {lyric, cover})`，`action === 'lyric'` 只读这份缓存）；它的后端 `data.lrc` 恒为空 → `wy`/`kw` 有地址没词。平台自己的接口可以补：网易 `music.163.com/api/song/lyric?id=&lv=-1&tv=-1`、QQ `c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid=&format=json&nobase64=1`（后者返回体是 HTML 转义过的），两个都 200 且不需要 key。
24. **搜索能吃五个平台**（都免 key / cookie / 签名，实现 `core/search.mjs`）：
    - 网易 `wy` `music.163.com/api/search/get/web?s=&type=1&limit=&offset=0` → `result.songs[].id`，`duration` 毫秒。
    - QQ `tx` `c.y.qq.com/soso/fcgi-bin/client_search_cp?p=1&n=&w=&format=json`（Referer `y.qq.com`）→ `data.song.list[].songmid`，`interval` 秒。
    - 酷狗 `kg` `http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=&page=1&pagesize=` → `data.info[].hash`；**只能 http**（这台机器上 https 那个域名连不上），keyword 不编码结果会错乱。
    - 酷我 `kw` 老接口 `http://search.kuwo.cn/r.s?all=&ft=music&itemset=web_2013&client=kt&pn=0&rn=&rformat=json&encoding=utf8` → **单引号伪 JSON**，用 `'MUSICRID':'MUSIC_<rid>'` 定位记录块再按 key 取值；`www.kuwo.cn/api/www/search` 要 `kw_token`+csrf，取不到，已放弃。
    - 咪咕 `mg` `app.c.nf.migu.cn/MIGUM2.0/v1.0/content/search_all.do?ua=Android_migu&version=5.0.1&text=&pageNo=1&pageSize=&searchSwitch=`（Referer `m.music.migu.cn`）→ `songResultData.result[].copyrightId`，**不给时长**、**无视 pageSize**（自己按 limit 截断）。
    - 编码别写死：响应头 `charset=` 说了算（酷我/咪咕早先测到 GB18030，加了 `encoding=utf8` 后都是 UTF-8），`core/http.mjs` 默认读 `content-type` 的 charset，真要解 GB18030 用 `TextDecoder('gb18030')`。
    - 汽水 `qs` 没有公开搜索，不进列表。
25. **播放 id 的字段名各平台不同**：星海 `fetchMusicUrl` 取 `musicInfo.hash ?? songmid ?? id`，所以同一个 id 必须**在三个字段里都给**——酷狗只认 `hash`（只给 `id` → `后端失败: 缺少 songmid 或 hash`），QQ 认 `songmid`。实测 `wy`/`kg`/`kw` 的搜索结果都能换出真地址；`tx` 后端回「触发人机验证」、`mg` 后端「取流失败」（脚本自带后端的问题）——**搜得到、放不了**，要能放得换脚本或自己接官方接口。名字/歌手/时长（`name`/`singer`/`album`/`interval`）也一起送，酷我的取链后端按名字匹配。

26. **壁纸参数（M9）**：`wallpaper.json` 与页面同目录，`{"properties":[{key,label,type,min,max,step,default,options}]}`，`type` 取 `slider`/`toggle`/`select`/`text`。内核在 `Engine.ApplyAll` 里读它、把 ini 里存的值盖在默认值上（ini 键 `props_<FNV-1a(id)>` = 一个 JSON 对象），然后 `SetProperties` 发给每个面；网页源在 `NavigationCompleted` 之后才发（页面里的桥这时才在），页面侧 `window.penguin.properties` / `window.penguin.onProperty(fn)` / `penguin:prop` 事件三选一，收到后回一条 `penguin-props-ack` 给内核，日志里就是 `props: page applied {...}`——这是「值真进页面了」的唯一硬证据。单改一个旋钮走 `{cmd:"setProperty"}` → `Engine.SetProperty` → `surface.SetProperty`（只发一条 `penguin-prop`，不重载页面），失败（越界/未知键）会拒绝并回一条 toast。散装 html 的属性文件叫 `<名字>.wallpaper.json`，免得和页面自己要 fetch 的 json 撞名。
27. **透明 WebView2 盖在 WPF 视频上可行（M3b 实测）**：`WebView2.DefaultBackgroundColor = Color.Transparent` + 页面 `html,body{background:transparent}`，下面的 `MediaElement` 照样透出来（彩条 7/7 全在），上层页面的文字/图形也正常画；`WebView2CompositionControl` 同样可行但没必要。CDP 截页面得到的 PNG 93% 像素 alpha=0。注意：`EnsureCoreWebView2Async` 必须在事件循环起来之后调（构造里调会抛 `EnsureCoreWebView2Async cannot be used before the application's event loop has started running`）；在 UI 线程上 `.GetAwaiter().GetResult()` 等 CDP 回调会死锁。

---

## 3. 模块总表

顺序即执行顺序。**每个模块单独验收、单独 commit**，验收不过不许进下一个。

| # | 模块 | 工期 | 依赖 | 一句话产出 |
|---|---|---|---|---|
| M0 | 页面探针工具 | 0.5 天 | — | 能给任意壁纸页面出"真实渲染"截图，作为后续所有验收的证据源 |
| M1 | 音频与时钟 | 2 天 | — | C# 能播歌，`Position` 稳定，日志有 duration 与漂移 |
| M2 | 时钟通道 + 歌词层 | 2 天 | M0 M1 | 桌面出现跟着音乐走的歌词（与场景同页两层 canvas） |
| M3 | 页面内视频/图片渲染 | 1–2 天 | M2 | 视频/图片壁纸上也有歌词，且不用透明层 |
| M4 | 边车骨架 + 连接文件 | 1–2 天 | — | Core 起得来、被 kill 能自愈、`/v1/now` 有响应 |
| M5 | 代理与音源 | 2–3 天 | M4 | 真直链能播、拖进度、ogg 自动转码兜底 |
| M5c | 网络出口修复 | 0.5 天 | M5b | 被本地 DNS 污染的域名能用；音源不给词时从平台接口补 |
| M6 | 歌词解析流水线 | 1–2 天 | M4 | LRC/VTT/YRC → `LyricDoc`，有 `node --test` |
| M7 | 面板音乐页 | 2–3 天 | M4 M5 M5c | 面板里能搜、能播、能拖进度 |
| M8 | 托盘 + 媒体键 | 0.5–1 天 | M7 | 不用开面板也能控 |
| M9 | 参数系统 + 示范壁纸 | 1–2 周 | M3 | `wallpaper.json` 出控件；2 个 WebGL 示范壁纸 |
| M3b | 透明覆盖层实验（**可选**） | 0.5 天 | M3 | 只在"必须用 WPF 解码 mkv 且还要歌词"时才做 |

**最小可用** = M0+M1+M2+M3（约 5–6 天）→ 桌面有歌词、视频图片也盖得住。
**能用** = 再加 M4–M7（约 2 周）→ 能搜能播能拖。

---

## 4. 模块定义（做的时候照这个走）

### M0 · 页面探针工具（0.5 天）

**为什么**：桌面截图会被上层窗口挡住，DevTools 截图才能看到壁纸页面真实渲染。面板已经有同款实现（`MainWindow.CapturePage`，`CallDevToolsProtocolMethodAsync("Page.captureScreenshot")`），抄它。
**做什么**：`E:\tools\dev-probes\probe-page`（不放进仓库）：一个隐藏 WPF 窗口 + WebView2，加载传入 URL，等 N 秒后 DevTools 截图存 PNG，命令行 `probe-page <url> <png> [秒]`。
**验收**：对 `E:\tools\media-test\video-test\index.html` 出一张 PNG，图里能同时看到**视频画面帧 + 歌词层高亮文字 + 底部时间在走**。
**风险**：WebView2 在某些会话下要 GPU 才能出帧；出不来就加 `--disable-gpu` 对照一次。

### M1 · 音频与时钟（2 天）

**文件**：☆`src/Music.cs`；★`src/Engine.cs`、`src/Options.cs`、`src/Program.cs`、`src/Settings.cs`。
**要点**：`MediaPlayer` 单实例；`Open/Play/Pause/Seek/Volume`；`DispatcherTimer` 33 ms 取 `Position`；`MediaOpened/MediaFailed/MediaEnded` 写日志；`--music <file|url>`；ini `music_volume`；暂停策略与音频解耦（全屏游戏不停音乐）。
**验收**：
```bat
build.cmd
E:\penguin-wall2\penguin-wall.exe --tray --no-dialog --music E:\tools\media-test\tone.mp3 ^
  --seconds 20 --log E:\deepseekworkspace\m1.log
```
日志有 `music: opened ... duration=00:00:30`、`music: tick position=..`；换成 flac/m4a 各一次；喂一个坏路径 → `music: failed ...` 且不崩。
**回滚**：这些改动都在新文件 + 少量接线，`git revert` 单个 commit 即可。

### M2 · 时钟通道 + 歌词层（2 天）

**文件**：☆`src/LyricLayer.cs`、`assets/lyric/demo.html`；★`src/Engine.cs`、`src/Surface.cs`、`src/Sources.cs`、`build.cmd`。
**要点**：歌词源内部是一个 WebView2，页面里两层 canvas（背景层先用渐变占位，歌词层画逐字高亮）；C# 每 40 ms 发 `{"type":"penguin-clock","positionMs":..,"durationMs":..,"playing":..}`；页面用 `performance.now()` 插值、绝不累加；页面每秒回执 `penguin-ack` 供漂移统计。
**验收**：`probe-page` 截图看到歌词随拍走；日志 `music: page drift=..ms` 60 秒内 |max| < 100 ms；`--seconds 40` 自动退出无残留。

### M3 · 页面内视频/图片渲染（1–2 天）

**文件**：☆`src/Lyrics.cs`（读注入脚本、生成临时 HTML）；★`src/Sources.cs`（`WebWallpaper` 增加注入脚本 + 时钟通道 + 截图）、`src/Engine.cs`（`BuildSource`，按模式选源）、`src/Surface.cs`、`src/Options.cs`；删 `src/LyricLayer.cs`（能力并入 `WebWallpaper`，不再需要第二个 Web 宿主）。
**要点**：mp4/m4v/webm/ogv → `<video autoplay loop muted playsinline>`；jpg/jpeg/png/webp/gif/bmp → `<img>`；两者都是 `object-fit:cover` 的临时页，注入同一个 `lyric-layer.js`，歌词 canvas 自然在上层。网页壁纸直接注入，不换页。Chromium 解不了的容器（mkv/avi/wmv）仍走 WPF `MediaElement`，不叠歌词（要歌词就上 M3b）。
**验收**：库内真实 mp4 + 一张图片 + 第三方网页场景各跑一次 `--lyrics --music .. --lyric-shot out.png`，DevTools 截图看到画面 + 歌词，日志有 `lyric: mode=...`、`music: page drift` 稳定在毫秒级，且不再出现 `video: opened`。
**回滚**：判定集中在 `Engine.BuildSource`；不加 `--lyrics` 即完全回到旧路径（已回归验证：视频仍走 MediaElement、网页仍正常加载）。

### M4 · 边车骨架（1–2 天）

**文件**：☆`core/index.mjs`、`core/api.mjs`、`core/store.mjs`、`src/Core.cs`；★`src/Engine.cs`、`src/Options.cs`、`build.cmd`。
**要点**：HTTP 端口 0 → 系统分配；连接文件 `%LOCALAPPDATA%\penguin-wall\core.json`（port/token/pid，临时文件 + rename 原子发布）；`node:sqlite` 存曲目（`track/playlist/lyric/state/meta`，WAL）；token 每轮生成，除 `/v1/health` 外都要带；C# 侧 1 Hz 健康检查、崩溃 1→2→4→8→16→30 s 退避重启、稳定 30 s 后复位，退出只杀自己拉起的 pid；node 侧靠 stdin EOF 自杀，防止孤儿。
**验收**：`curl /v1/now` 有 JSON；任务管理器里 kill 掉 node → 日志 `core: exited (code=..) restarting in 1s`，10 秒内恢复；强杀壁纸本体不留 node 进程。
**回滚**：`--no-core` 或 ini `core_enabled=0` 即完全不启动边车（已验证 0 行 core 日志）。

### M5 · 代理与音源（2–3 天）

**文件**：☆`core/proxy.mjs`、`core/fallback.mjs`；★`core/index.mjs`、`core/api.mjs`、`src/Music.cs`、`src/Core.cs`（ffmpeg 路径）、`src/Engine.cs`（接线）。
**要点**：`/proxy?u=` 直通 Range 与重定向、补 UA/Referer，上游不认 Range 就自己切片并仍回 206/`Content-Range`；`/fallback?u=` 用 ffmpeg 转 16-bit WAV（44.1 kHz 立体声）并按 Range 提供，结果缓存到 `%LOCALAPPDATA%\penguin-wall\cache\audio`；C# 侧远端曲目一律先转成 loopback 代理地址，边车没起来就先等 6 秒再直连；`MediaFailed` 只在**第一次**失败时换兜底地址，避免循环。
**验收**：`proxy-test.mjs`（Range/206/切片/Referer/token/兜底/Range+缓存）、`music-test.mjs`（真壁纸 → 代理 → 播放；ogg → 转码 → 播放）、`seek-test.mjs`（播放中跳 20 s）。
**待办**：无（LX 脚本沙箱已单独做完，见 M5b）。
**回滚**：`--no-core` 后远端曲目退回直连（日志 `music: no proxy after 6s`）。

### M5b · LX 音源（1–2 天）

**文件**：☆`core/lx.mjs`（主进程侧：读脚本、起进程、转请求、超时）、☆`core/lx-host.mjs`（一支脚本 = 一个进程 = 一个 `vm` 上下文）；★`core/api.mjs`（`/v1/lx/sources|url|lyric|pic`）、`core/index.mjs`（`--lx-import` / `--lx-folder`）、`src/Core.cs`（`ResolveLx` → `/v1/lx/url`，404 `pending` 时重试到 20 s）、`src/Options.cs` + `src/Engine.cs`（`--music-lx 源:ID[:音质]`）。
**要点**：直接吃 LX 已经装好的脚本（`%APPDATA%\lx-music-desktop\LxDatas\user_api.json`，`gz_` 解压）＋ 自己 `%LOCALAPPDATA%\penguin-wall\lx\*.js` 任意投放；沙箱里只有 `lx` + console + 定时器 + `URL/TextEncoder/atob` 等，**没有** `require`/`process`/`fetch`/`fs`；脚本的每个请求回到父进程代发，白名单 = 脚本自己写死的域名 + 回环；挂载时同步跑脚本，10 s 超时砍死；单个询问 25 s 无响应就杀进程；同文本脚本去重；子进程随父进程 `disconnect` 退出，边车退出时也主动停。
**验收**：`E:\tools\media-test\m5b\lx-fixture-test.mjs` 20/20、`app-lx-test.mjs` 7/7（见进度表）；真实星海脚本能加载并报 6 个源。
**已知限制**：`--music-lx` 只按 ID 取地址，够"能直接用"，但没有搜索/歌单（那是 M7 面板的事）；星海当前因后端 DNS 被拦而拿不到地址（§2 第 17 条），换一支不依赖自家服务器的脚本或修网络即可，代码不用改。

### M6 · 歌词解析（1–2 天）

**文件**：☆`core/lyric.mjs`、☆`core/test/lyric.test.mjs`；★`core/api.mjs`（`/v1/lyric`）、`src/Core.cs`（`ResolveLyric`）、`src/Engine.cs`（`ApplyLyricDoc`）、`src/Sources.cs`（`WallpaperSource.SetLyric` → `WebWallpaper._lyricDoc`）、`src/Surface.cs`（转发）。
**要点**：LRC（多时间戳、`[offset:]`）/ 增强 LRC（`<mm:ss.xx>` 逐字）/ WebVTT（NOTE、标签、实体、行内时间戳）/ QQ 风格 `[start,dur](start,dur,0)字`（逐字时间用相对行首还是绝对，靠"第一个字是否早于行首"判定）→ 统一 `LyricDoc`：`lines[].words[]` **恒非空**（逐行源按字数+标点合成），行尾 = 下一行开始，翻译按时间 ±0.4 s 匹配、匹配不到按行序兜底；边车把文档缓存在 `lyric` 表（键 `lx:源:ID`），`?refresh=1` 强制重取，第二次请求 `cached: true`。C# 侧在 `--music-lx` 解析出地址的**同时**要歌词，两条路互不等待；文档到了就发给所有屏，`ApplyAll` 重建页面后自动补发。
**验收**：`node --test core/test/` 9/9；端到端见进度表（截图 `E:\tools\media-test\m6\lyric-shot.png`）。
**回滚**：不传 `--music-lx` 时页面仍用内置 demo 文档，M2/M3 行为不变；歌词取不到时推空文档清屏，不回落到 demo 词。

### M6b · 自定义歌词渲染器（0.5–1 天）

**文件**：☆`assets/lyric/layer-template.js`（带注释的完整模板，可直接复制改）；★`src/Lyrics.cs`（按 路径+mtime+大小 缓存重读、相对路径以 exe 目录为准、读不出来回落内置）、`src/Options.cs`（`--lyric-layer`）、`src/Engine.cs`（命令行优先，其次 ini `lyric_layer`）、`src/Sources.cs`（页面回报契约版本）、`assets/lyric/lyric-layer.js`（ack 加 `version`）。
**契约 `penguin.lyric/1`**：注入的脚本要监听 `penguin-clock`（25 Hz）与 `penguin-lyric`（整份文档），每秒回一条 `penguin-ack`（带 `positionMs`/`seen`/`version`），并暴露 `window.penguinLyric.setDoc/setClock/position/hasDoc`；文档 `schema=lyra.lyric.v1`，`lines[].words[]` 恒非空。
**更新方式**：文件按 (路径, mtime, 大小) 缓存，改完在**下一次建页面**时生效——换壁纸、面板「重试挂载」或下次启动，不用重启进程；日志两行可对照：`lyric: layer <路径> (<字节>, <时间>)` 与 `lyric: page renderer <版本>`。契约升级只换版本号，内核记录但不阻断（不匹配会先在日志里喊出来）。
**验收**：`E:\tools\media-test\m6b\app-layer-test.mjs` 10/10（含运行中改文件 → 面板重挂载 → 读新文件）。
**回滚**：不写 ini/命令行即内置渲染器；自定义文件读不出来时自动回落内置并记一行 `cannot read the custom renderer`。

### M7 · 面板音乐页（2–3 天）· ✅ 2026-11-15

**文件**：`ui/index.html`、`ui/app.js`、`ui/style.css`、`src/MainWindow.cs`、`src/Core.cs`、`core/search.mjs`、`core/http.mjs`。
**要点**：侧栏 `data-view="music"`；搜索/结果/队列/当前曲/进度/音量；`{cmd:"music",action:...}`；`musicState` 全量 + `musicTick` 1 Hz，避免整页重渲染。
**做法**：搜索这一层必须自己补——音源脚本只认 id（见 §2 第 21 条），所以边车多一个 `/v1/search`（网易，无需 key，缓存 5 分钟），面板拿到的 id 与 `--music-lx wy:<id>` 完全一致。**队列放在内核**（`MainWindow._queue`）而不是页面里：一首放完由 `Music.Ended` 推进，所以面板收起来照样开下一首；页面只负责画。面板播放同时会去要一次歌词文档，桌面歌词跟着换（只在 `--lyrics` 时）。`musicTick` 每秒只带位置/时长/播放态，进度条直接改宽度，不重渲染整页；拖进度是 `pointerdown/move/up` 算比例再发 `seek`。
**M7b 补的**：平台从「只有网易」扩到五个（QQ/酷狗/酷我/咪咕，见 §2 第 24 条）；平台表放在边车，`/v1/search?platforms=1` 给面板下拉，页面里的那一排按钮完全由它渲染（不写死）。取址时同一个 id 塞进 `id`/`songmid`/`hash` 三个字段并把 `name`/`singer`/`album`/`interval` 一起送（§2 第 25 条），否则酷狗一律「缺少 songmid 或 hash」。切平台会清空上一个平台的结果列表。
**验收**：面板里搜→播→下一首→拖进度；关掉面板桌面继续放。（证据见进度表 M7 行）

### M8 · 托盘 + 媒体键（0.5–1 天）· ✅ 2026-11-15

**文件**：`src/Hotkeys.cs`（新）、`src/TrayIcon.cs`、`src/MainWindow.cs`、`src/Options.cs`、`ui/app.js`。
**要点**：`RegisterHotKey` 绑 `VK_MEDIA_*`，设置里可关（会抢别的播放器，要提示）。
**做法**：热键挂在面板窗口上（它整个会话都在，关闭只是隐藏），`WM_HOTKEY` 从 `WndProc` 进；`MOD_NOREPEAT` 保证按住只算一次；三个键共用一套动作（`ToggleMusic`/`NextTrack`/`PreviousTrack`），托盘、面板、热键三条入口走同一条路径，日志都写 `music: <hotkey|tray|panel> …`。托盘菜单加了音乐一段（曲名/播放暂停/上一首/下一首），打开菜单前刷新；`MusicStateChanged` 让标签跟着歌走。开关写回 ini `media_keys`；`--no-media-keys` 供临时关闭（测试也用它）。
**验收**：媒体键生效；关掉开关后恢复交给系统。（证据见进度表 M8 行）

### M9 · 参数系统 + 示范壁纸（✅ 2026-11-15）

**文件**：☆`src/Properties.cs`、`wallpapers/参数演示/`（`wallpaper.json` + `project.json` + `index.html`）、`E:/tools/media-test/m9/`；★`src/Sources.cs`（`WallpaperSource.SetProperties/SetProperty`、桥、`CapturePng` 改看 `_pageReady`）、`src/Surface.cs`、`src/Engine.cs`、`src/MainWindow.cs`、`ui/app.js`、`ui/index.html`、`ui/style.css`。
**要点**：`wallpaper.json` 里 `properties` 描述旋钮（`slider`/`toggle`/`select`/`text`），内核读它 → 面板右侧「参数」自动出控件 → 拖一下 `{cmd:"setProperty"}` → 页面即时变 + 值进 ini。示范壁纸目录要带 `project.json`（`{"type":"web","file":"index.html"}`），否则库不认这个子文件夹——这是踩过的坑。
**做法**：值有三处落脚——内核内存（`Engine._propValues`，`ApplyAll` 时按 ini 覆盖默认值再推给每个面）、页面（注入桥暴露 `window.penguin.properties` / `onProperty`，收到后回 `penguin-props-ack`）、ini（`props_<FNV-1a(id)>` 一个 JSON 对象，`Config.Save()`）。面板只在拖动时发（90 ms 防抖），页面本来就跟手，所以不做节流以外的优化；`propertyState` 只回传值，不重画整页。
**验收**：见进度表 M9 行（18/18）。示范壁纸共三张：极光丝带（Canvas 2D）、全景视差（WebGL 单 fragment shader：fbm 山脊 + 月色 + 水面 + 鼠标视差）、音频反应粒子（Canvas 2D + `make-ana.mjs` 离线 FFT 出 600 帧频谱）；后两张由 `E:/tools/media-test/m9/demo-wallpapers-test.mjs` **12/12** 验收（`--prop hue=25` 后桌面像素 R 70→90、B 102→67；粒子的色相/数量/灵敏度都能从像素上量出来），截图 `m9/demo-parallax-probe.png`、`m9/demo-particles-probe.png`。`--prop key=value`（可重复）是这轮新增的调试参数：只覆盖本次运行，不写 ini。
**注意**：`wallpapers/` 在 `.gitignore` 里（壁纸内容不随仓库分发），所以 `wallpapers/参数演示/` 是本地文件、由 `build.cmd` 拷到部署目录；换机器要从部署目录抄回来。子文件夹要带 `project.json` 才会被库认出来。
**验收**：拖 slider 桌面立刻变；重启后保留；低端机 30 fps。

### M10 · 换音源的界面 + 歌词动画按钮（✅ 2026-11-15）

**问题**：换音源只能手动把 `*.js` 丢进目录；歌词动画的 `lyric_layer=` 写在 ini 里，面板上没有入口；桌面歌词原来只能靠命令行 `--lyrics`。
**文件**：☆`src/LxScripts.cs`；★`src/Core.cs`（`Restart`/`RestartNow`/`LxSources`/`LxFolder`）、`src/MainWindow.cs`（`LxPayload`/`LxCommand`/`AddLxScript`/`SetLxScript`/`RemoveLxScript`/`LyricPayload`/`PickLyricLayer`/`NewLyricLayerFromTemplate`/`ResolveLyrics`）、`src/Lyrics.cs`（`BuiltInPath`/`TemplatePath`/`Resolve` 公开）、`src/Engine.cs`（`SetLyricLayer`/`SetLyrics`/`LyricsEnabled`）、`core/index.mjs` + `core/lx.mjs`、`ui/app.js`、`ui/style.css`。
**要点**：所有操作都落在文件上，没碰边车的数据库——添加 = 复制进来并按脚本自己的 `@name` 命名；停用 = `x.js` 改名 `x.js.off`（加载器只认 `*.js`）；移除 = 挪进 `lx\removed`，**不删**（脚本里常带卡密）。任何改动都 `CoreSidecar.Restart()`：边车只在启动时读脚本，重启是唯一的重载手段，`RestartNow` 走监督线程、不进退避。
**做法**：面板「设置 → 音乐 → 音源脚本」列出脚本（名字/版本/运行平台/开关/移除），边车的回答是异步的，所以页面按**名字 + 版本**合并，只要还有启用的脚本没报运行中，页面每 2.5 秒问一次 `/v1/lx/sources`（最多 40 秒）。歌词那边：「设置 → 歌词 → 歌词渲染器」下拉内置/自定义，「选择文件…」直接写 `lyric_layer=`，「用模板做一份」把 `assets\lyric\layer-template.js` 复制到程序自己的 `lyric\my-lyric-layer.js` 并设为当前（`--no-dialog` 时不弹编辑器）；`Engine.SetLyricLayer` 写 ini 后立刻 `ApplyAll()` 重建每个表面，页面拿到的是新注入的渲染器。桌面歌词的总开关放在**音乐页**（正在播放下面那一条）：`SetLyrics` 写 ini `lyrics=` + `ApplyAll()`，日志 `lyric: desktop lyrics on|off (panel)`；打开时如果已经有歌在放，顺手 `ResolveLyrics` 把歌词补上。
**验收**：见进度表 M10 行（37/37）。
**注意**：`AddLxScript`/`PickLyricLayer` 都接受一个 `path` 参数跳过文件对话框——那是给测试用的后门，面板永远不传；`--ui-shot` 拍完 1.2 秒就退出，所以截图必须排在驱动脚本最后一步。

### M11 · 数据目录跟着程序走 + 只用自己的音源 + 桌面歌词开关（✅ 2026-11-15）

**问题**：数据库、转码缓存、音源脚本、歌词渲染器全在 `%LOCALAPPDATA%\penguin-wall`（C 盘），程序是绿色的却把「家」放在系统盘；边车还会去读 LX Music 自己那份 `user_api.json`，等于自带了一份用户不一定想要的音源；放歌之后桌面上没有歌词，面板上也找不到开关。
**文件**：☆`src/Core.cs`（`Root`/`Folder()`/`LxFolder`/`LyricFolder`/`TempFolder`/`AudioCacheFolder`/`AdoptLegacyFolder`）；★`core/index.mjs`（`--db`/`--cache`/`--lx-folder`，不再传 `importFile`）、`core/lx.mjs`（删掉 `importFile` 与 user_api.json 分支）、`src/LxScripts.cs`、`src/MainWindow.cs`、`src/Lyrics.cs`、`src/Sources.cs`、`src/Engine.cs`、`src/Options.cs`（`--no-lyrics`）、`ui/app.js`、`ui/style.css`。
**做法**：所有路径都从 `AppDomain.CurrentDomain.BaseDirectory` 推出来——`data\`（core.json/core.db/cache\audio）、`lx\`、`lyric\`、`tmp\`，spawn 边车时把 `--db`/`--cache`/`--lx-folder` 明确传过去，边车自己不再拼任何系统路径。第一次启动 `AdoptLegacyFolder()` 把旧目录里的 `core.db(-wal/-shm)`、`cache`、`lx\*.js|*.off|removed`、`lyric\*` 搬过来（同盘改名，不复制），旧 `core.json` 直接删，全空了才删目录。内置导入整块拆掉：`createLx({ folder, … })` 只读 `lx\`，日志一行 `lx: folder=<exe>\lx`，一支脚本都没有时提示去面板加。歌词开关进 `Engine.LyricsEnabled`（`--no-lyrics` > `--lyrics` > ini `lyrics`，默认 **开**），所有建表面的地方都看它，改了就重建。
**验收**：见进度表 M11 行（m11 10/10 + m10 37/37 + core/test 9/9）。
**注意**：`lx\.cache`（脚本副本）在搬迁时直接丢掉，边车下次启动会自己重建；`%TEMP%\penguin-wall` 里以前留下的 `media-*.html` 也一并清掉了，正常路径根本不产生临时文件。

### M13 · 大模型写一版歌词动画（✅ 2026-11-15）

**问题**：换一套歌词动画要么会写 JS，要么得有一份现成的渲染器；用户想要「把歌词和动画文件发给大模型，它写一版，存下来并换上」。
**文件**：☆`core/llm.mjs`（新增）；★`core/api.mjs`（`POST /v1/llm/animation` + `readJson`）、`core/index.mjs`、`core/test/llm.test.mjs`（新增）、`src/Core.cs`（`Post`/`GenerateAnimation`/`AnimationTimeoutMs`）、`src/Engine.cs`（`LyricDoc`）、`src/MainWindow.cs`（`llmConfig`/`lyricAi`、`LlmPayload`/`SaveLlmConfig`/`GenerateLyricAnimation`/`OnAnimationResult`）、`ui/app.js`、`ui/style.css`。
**做法**：面板「设置 → 歌词 → AI 写动画」四格（接口/模型/API Key/额外要求）+ 一个「生成并应用」。按下去那一刻，内核把**当前歌词文档**（最多 120 行）、**当前生效的渲染器全文**（没有自定义就用 `assets\lyric\layer-template.js`）、歌名和那句话一起 POST 给边车；边车按 OpenAI 兼容格式发 `POST <base>/v1/chat/completions`（`base` 可写不带 `/v1`、带 `/v1`、或直接写到 `/chat/completions`），非流式、`max_tokens` 8000，180 秒超时。回来的内容去掉 ```js 围栏 → `vm.Script` 编译一次（只编译不执行，语法错就整单失败）→ 检查 `penguinLyric`/`penguin-clock`/`penguin-ack`/`penguin-lyric` 四个合同标记（缺了只记 warning，照样给用户看）→ 存成 `lyric\ai-lyric-YYYYMMDD-HHMMSS.js`（不覆盖旧的）→ `Engine.SetLyricLayer(file)` 写 ini 并立刻重建表面。Key 明文存 ini（`llm_key`），不进日志、不回页面（页面只知道 `keySet: true`）。
**验收**：见进度表 M13 行（m14 26/26 + core/test 17/17）。
**注意**：面板设置页原来没有输入框，现在有了，而状态推送会重渲染整页——所以四格的值存在 JS 草稿里（`llmDraft`），重渲染按草稿还原并把焦点/光标放回去，`change` 时才落盘。`--lyric-layer` 在命令行上压过 ini，这种情况下生成的脚本要下次启动才上桌面（会额外 toast 一句）。

### M14 · 音乐页换成「歌单 + 我的喜欢」（✅ 2026-11-15）

**问题**：音乐页只有「搜一次看一次」，想听一张歌单只能一首一首点；没有收藏；右栏那块壁纸预览在音乐页纯属浪费地方。
**文件**：☆`core/playlists.mjs`（新增）、`core/test/playlists.test.mjs`（新增）；★`core/store.mjs`（`saved_playlist`/`favorite` 两张表 + 六个方法）、`core/api.mjs`（`/v1/playlist/resolve|import`、`/v1/playlists`、`/v1/favorites`）、`core/index.mjs`、`src/Core.cs`（`GetJson`/`PostJson`）、`src/MainWindow.cs`（`ResolvePlaylist`/`ImportPlaylist`/`OpenSavedPlaylist`/`RemoveSavedPlaylist`/`LoadSavedPlaylists`/`LoadFavorites`/`ToggleFavorite` + `PlayAt` → `PlayTrack` → `TrySwitchSource`）、`ui/app.js`、`ui/style.css`、`README.md`。
**做法**：链接解析在边车（网易云 `api/v6/playlist/detail` + `song/detail` 补全、QQ `fcg_ucc_getcdinfo_byids_cp.fcg`、酷狗 `mobilecdn` 两段式），认 `wy:/tx:/kg:` 短写、手机分享的 `i2.y.qq.com/…playlist.html?id=`、`/ryqq/playlist/`、`kugou.com/yy/special/single/`、`m.kugou.com/plist/list/`；酷我要浏览器 cookie，直接告诉用户去 LX 导出 `.lxmc`。`.lxmc` 就是 gzip 过的 JSON（也认没压缩的 `.json` 和裸数组），文件在面板里读、base64 交给边车解 gzip，`tx_`/`kw_` 前缀拆成 `source` + 平台 id。解析/导入的结果一律先存 sqlite 再回页面，所以「我的歌单」chips 下次启动还在；每行尾巴一颗心，存的是 `source` + 平台 id（不是表的主键），点一下就能当队列放。音乐页进入时先问两条列表，边车还没起来就先空着，等 `musicState.core` 变真再问一遍（`listsAsked` 在 core 关掉时复位）。
**验收**：见进度表 M14 行（m15 27/27 + 18/18 + core/test 23/23）。
**注意**：这台机器上 QQ 歌单能列出 158 首，但**取址仍然被上游挡**（脚本后端回 403 人机验证），所以点 QQ 那行会走「换源播放」兜底（ini `auto_switch_source` 默认开，最多换两次，候选顺序 `wy,kw,kg,tx`，日志 `music: switch source tx -> kw:…`）。`SaveLlmConfig` 只在消息真的带 `hint` 键时才写 ini，否则保留原来那句——音乐页那个 AI 按钮只发命令，靠的就是这条。

### M15 · 正在播放页 + 排行榜 + 歌单改名（✅ 2026-11-15）

要做的事（用户的原话分两条）：点歌曲要跳到一个「播放页面」看歌词；歌单要能改名；再加各大平台排行榜按钮，点一下直接换掉队列；
顺序播放的语义要分清——放歌单 / 我的喜欢时不能串到别处的歌，换源也不能偷偷换成别的歌。

**怎么做**

- **正在播放页**：`ui/app.js` 新增 `player` 视图（`VIEW_META.player`、左栏仍高亮「音乐」、`no-side` 复用）。
  内核把这首歌的 LyraDoc 直接推页面（`{type:lyricDoc,doc}`，就是桌面那层那份），面板自己按 `t = 位置 + offset`
  找当前行、自动滚到中间；点一句是 `music.seek`。桌面歌词关掉时面板照样有词（不再受 `lyrics=1` 影响）。
- **滚动**：整页不再跟着滚——`.player` 是定高一屏，只有 `.lyrics` 自己滚（原来歌词盒子不是滚动容器、又带
  `overscroll-behavior: contain`，滚轮事件链不到 `.content`，等于滚不动）；用户手动滚过就停止自动居中，
  底部浮出「回到正在唱的那句」，换歌自动恢复。
- **排行榜**：`core/charts.mjs` 写死十份榜单 id（这些 id 十年没变过，比多打一次「榜单列表」可靠），网易云的榜单
  本身就是歌单（复用 `loadNetease`），QQ 走 v8 toplist（`songlist[].data`），酷狗走 mobilecdn `rank/song` 分页 +
  `rank/list` 找名字。点一个 chip → `{cmd:music,action:chart}` → 内核 `_queue = tracks; _queueLabel = name;`
  → `PlayAt(0)` → `musicChart` 让页面跳播放页。
- **顺序播放的语义**：点任何一行都是「把这一整列当队列」，页面多送一个 `label`（`我的喜欢` / 歌单名 / `搜索结果`），
  内核存进 `_queueLabel` 并在 `musicState` 里推回来；第三列标题写着「来自 X」，auto-next 只在这份列表里走。
- **换源守卫**：`SameSong()` + `TitleKey()`——归一化（小写、去掉括号/【】内容、去掉标点空格）后必须完全一样，
  搜不到就不放并弹「取不到地址」（不再「第一个结果就放」）。
- **歌单改名**：chips 上的 ✎ 就地变输入框（回车 / ✓ 保存、Esc 放弃），`POST /v1/playlists {action:rename}`
  只 update `name`，id 和歌一首不动（所以六万首的歌单照样按原 id 重开）。

**验收**：见进度表 M15 行（m16 22/22 + 33/33 + core/test 27/27）。

### M3b · 透明覆盖层实验（✅ 2026-11-15）

**问题**：视频只能由 WPF 解码（mkv/avi/wmv 这类 Media Foundation 能开、Chromium 开不了的容器）时，歌词层还能不能盖上去——即「一个表面里 WPF 视频 + 透明 WebView2」到底行不行。
**做法**：`E:	ools\media-test\m3b\harness.cs`（不进仓库）：一个 960×540 无边框窗口，`MediaElement` 铺满放 SMPTE 彩条 mp4，上面盖一层页面（透明的 html/body + 橙色标记块 + 青色歌词）；三种模式只改覆盖层：无覆盖、`WebView2`、`WebView2CompositionControl`。等 7 秒后同时抓屏幕、`PrintWindow(PW_RENDERFULLCONTENT)`、以及页面自己的 CDP PNG。
**验收**：`run.mjs` 用 ffmpeg 解 PNG 数像素——对照组彩条 7/7 且没有橙色块；两种覆盖层都是**彩条 7/7 还在 + 橙色块和歌词都画出来**；页面 PNG 93% 像素 alpha=0。
**结论**：**可行，而且用普通 `WebView2`（不用合成控件）就够**。所以「mkv 要歌词」不再是死路，真要做就是给 `VideoWallpaper` 加一层透明 `WebView2`（约 1 天）。两个坑记在 §2 第 27 条。

---

## 5. 工作方式（按你的要求：分步、分模块）

1. **一次只做一个模块**，做完先给你验收证据（截图/日志片段），你点头再进下一个。
2. **每个模块一个 commit**，消息前缀 `M1:` / `M2:` …，方便单独回滚。
3. 每次提交前的**回归三件套**：`build.cmd` 通过、`probe-page` 出图正常、连续播放 10 分钟无崩溃。
4. 模块内如果出现"必须改架构"的发现，先停下来告诉你，不擅自扩大范围。
5. 不碰与本模块无关的文件；`ui/`、`src/` 之外的临时产物一律放 `E:\tools`，不进仓库。

---

## 6. 风险与对策（按模块归属）

| 模块 | 风险 | 对策 |
|---|---|---|
| M0 | WebView2 在隐藏窗口里不出帧 | 显式 `EnsureCoreWebView2Async` + 等 `NavigationCompleted` + 必要时 `--disable-gpu` 对照 |
| M1 | 某些音源地址 302/无 Range | 先只确认本地文件与 HTTP 直链；复杂情况留到 M5 的代理 |
| M2 | 页面自己累加时间导致漂移 | 页面只插值；C# seek/换歌立刻重发；`penguin-ack` 量化漂移 |
| M3 | 某张视频页面里放不出来（编码怪异） | 判定失败回落 WPF 路径（无歌词），日志写清楚原因 |
| M4 | 边车端口/杀进程处理不当 | 端口 0 系统分配；只杀自己启动的 pid；连接文件退出即删 |
| M5 | LX 脚本卡死拖垮边车 | 每脚本独立进程 + 超时 + 内存上限 |
| M6 | 逐字合成质量 | 先按字数均分 + 标点停顿，后面再上静音检测 |

---

## 7. 下一步

M0 → M6b 已完成：网页/视频/图片壁纸都能挂歌词（时钟 1 ms 级），边车起得来、被杀能自愈、退出不留孤儿，远端曲目能走代理播、ogg 能转码兜底、播放中能拖进度，**LX 音源脚本能在沙箱里跑起来并经 `--music-lx` 直接出声**，**真歌词从音源解析成文档一路画到桌面上**，**歌词动画换成自己的 js 就换一套、改完不用重启**。

M5c 接着把「星海到底能不能用」这件事查到底并解决了：`yy.zddyr.top` 只是**本机 DNS 被污染**（TCP/SNI 到真实地址 62 ms 就回 200），所以边车加了一层 DoH 出口——先问系统、答案是 `0.0.0.0`/`::` 才去问 `dns.alidns.com`，TLS 仍带真 hostname，于是**星海原样可用**：真地址、真播放、真歌词，全链路有日志与截图为证。顺带查到两件事：这台机器的 IPv6 半残（CDN 走 IPv6 必超时，已改成 IPv4 优先 + 整张地址表交给 node 自己挑）；星海的 `lyric` 其实是它后端不给的字段，所以歌词改成「脚本没有就问平台接口」（网易/QQ 两个无需 key 的接口）。

M7 把音乐搬进了面板：搜索（边车补的 `/v1/search`，id 与 `--music-lx` 一致）→ 点一行就放（LX 取址 → 代理 → MediaPlayer）→ 拖进度 → 音量 → 队列自动往下走；队列放在内核里，所以**面板收起来一首放完仍会开下一首**，面板上的歌词也跟着换。截图 `E:/tools/media-test/m7/panel-music.png`，日志 `panel-music.log` / `panel-autonext.log`。

M8 把「不用开面板也能控」补上了：托盘菜单有了音乐一段（曲名/播放暂停/上一首/下一首），键盘上的媒体键默认由壁纸接管（独占，设置里可关，关掉立刻还给系统）。证据：`E:/tools/media-test/m8/hotkey.log`、`hotkey-off.log`、`settings-media-keys.png`。

剩三件事要你定：**①下一步模块**——M9（参数系统 + 示范壁纸）还是 M3b（透明覆盖层实验）；**②要不要把歌词兜底与搜索再扩到酷我/咪咕**（要各自的接口，目前只有网易云）；**③歌词动画的下一步**——A（把字号/位置/配色做成 ini 参数）和 C（大模型出演出剧本，架在 `doc.style` 上）。

再往后这一段（M15 之后的路线图在 `docs/upgrade-plan.md`，现在是 v2.6；原仓库外 `penguin-wall-upgrade-plan.md` 已于 2026-11-18 移入仓库，老路径只留指针 stub）：M16 服务商/密钥 → M16.5 Magpie 中转 → M19 按歌入库 → M18 动画库页 → M26 设置页重排 → **M30 歌词动画层置顶都已交付**，剩下的按顺序是 **M25 → M22 → M23 → M24 → M29 → M20**，一次一个模块、单独 commit、单独验收。

**当前进展（2026-11-19）**：**M30 返工通过验收并入库**——`E:/tools/media-test/m30/run.mjs` **ALL PASS (58/58)**（日志 `m30/acceptance-run-m30fix4.log`；首轮 47/59 未过，返工后全绿），7 个产品文件 + 4 份文档一次 commit；过程中修的两个真问题与环境事故见上面 M30 行与 HANDOFF.md H20/H21；**未验证四项**（真点开始菜单 E2b/E3b、锁屏让路、托盘勾选态、多屏每屏一层）如实记在 M30 行里。**M25 编码冻结解除、可在干净基线上按 C1→C2→C3 开工**：实施方案见 **`docs/M25-plan.md`**（函数/行号级现状盘点、逐文件改动清单、与 M30 重叠矩阵与衔接顺序、fps/clock_hz/music_tick_ms 三键契约、C1/C2/C3 划分；文中行号以当时含 M30 未提交改动的工作区为准，M30 已入库，开工前按函数名重新定位），**10 项设计决策已定稿**（2026-11-18，李先生授权 Alma 拍板），M22 契约前置定形（`penguin-clock` 加 `clockHz`、分析 `fps` 跟 `clock_hz`、缓存 fps 不符即作废重析）；验收脚本骨架在仓库外 **`E:\tools\media-test\m25\`**（`run.mjs` / `m25-drive.js`，按 M30 惯例不入仓库，仅 `node --check` 语法解析、未执行）。不开并行线。**M24 有一条频率口径债务**：`core/llm.mjs` L27 硬编码「每 25 Hz」与 M25 后的实际 `clock_hz` 不符，归 M24 外置时以 `{{clockHz}}` 注入修正，M25 C3 commit 时须同步写进 HANDOFF.md 的 M24 条目。详见更新计划 v2.6 **§2.7 / §3**。
