# 计划书 v3 归档（M0–M14 时代）

> 本文件是「音乐中枢接入企鹅壁纸 2 · 计划书 v3（分模块执行）」的原文归档：M0–M14 时代的旧计划书正文，逐字未动。
> 当前路线图见 [upgrade-plan.md](upgrade-plan.md)（v2.6）；里程碑与验收证据见仓库根 [PLAN.md](../PLAN.md)。
> 原「§7. 下一步」末尾的路线句与「当前进展」段是活内容，留在 PLAN.md，不在本归档内。

---

# 音乐中枢接入企鹅壁纸 2 · 计划书 v3（分模块执行）

**日期**：2026-11-14
**基线**：`penguin-wall2` @ `d9a8ee6`（源码 `E:\deepseekworkspace\penguin-wall2`，部署副本 `E:\penguin-wall2`）
**v3 变更**：不做 `scene.json`（v2 已定）；本轮改为**模块化推进**——一次只做一个模块，做完先验收再进下一个。每个模块产出一次 commit，可单独回滚。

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

