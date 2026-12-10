# 企鹅壁纸 2 · 已知 Bug 追踪台账

> 本文档**专门记录与跟踪软件缺陷（Bug）**，与新功能路线图 [upgrade-plan.md](upgrade-plan.md) 职责分离：
> - **新功能 / 深化需求** → 走 `docs/upgrade-plan.md`
> - **故障 / 体验缺陷 / 回归问题** → 统一登记在本台账，按优先级修复并在验证后迁入「已修复归档」。

---

## 1. 待修复 Bug 清单

| 编号 | 模块 | 现象描述 | 预期行为 | 发现日期 | 状态 |
|---|---|---|---|---|---|
| **BUG-007** | §3.4B 顶部灵动岛 | 灵动岛来消息时的提示动效不够明显，存在感偏弱 | 新消息到达时增加更醒目的灵动弹出、呼吸微光或弹性脉冲过渡，一眼可察觉且不刺眼 | 2026-12-05 | 🟢 **已编码待验** |
| **BUG-008** | §3.4B 顶部灵动岛 | 当其他应用处于全屏状态（灵动岛隐身）时，来消息无法弹出提醒 | 应用全屏状态下收到微信等新消息时，灵动岛仍可临时置顶弹出提醒卡片，展示数秒或点击后自动退回隐身（且不抢前台焦点） | 2026-12-05 | 🟢 **已编码待验** |
| **BUG-009** | §3.4B 顶部灵动岛 | 灵动岛展开大岛中「常用应用」区域占位置过小，与下方文件中转搁板空间比例失衡 | 调整展开大岛布局，让「常用应用」区与「文件中转搁板」各占约一半空间，展示更均衡舒展 | 2026-12-05 | 🟢 **已编码待验** |
| **BUG-010** | §3.4B / §3.4A 常用应用 | 灵动岛与收纳体系中的「常用应用」列表不支持用户自行编辑 | 支持用户自定义添加、删除、排序或重置「常用应用」条目，并持久化保存 | 2026-12-05 | 🟢 **已编码待验** |
| **BUG-011** | §3.4B / §3.4A 灵动岛与收纳盒 | 从灵动岛和收纳盒里打开软件时，鼠标会不受控制且自动关闭壁纸软件，同时目标软件本身也打不开 | 点击灵动岛或收纳盒中的软件条目能正常启动目标软件，鼠标控制权正常且企鹅壁纸软件不自动退出 | 2026-12-06 | 🟢 **已编码待验** |
| **BUG-013** | §3.6 阅读器目录分页 | 搜索《夜无疆》目录只有 200 章，而原网站实际有 800 多章 | 支持完整拉取多页目录（提升页数上限、多页并发抓取与防重复/异常容错），800+ 章长篇书目不再被截断在 200 章 | 2026-12-10 | 🟢 **已编码待验** |
| **BUG-014** | §3.5 影视嗅探 / HLS 播放 | 播放部分线路时黑屏并报错 `HLS 播放失败：manifestParsingError`（`00:00 / 00:00`） | 嗅探器不把带 `.m3u8` 查询参数的解析页 HTML 误判为媒体流，代理与 `hls.js` 正常解析并起播 | 2026-12-10 | 🟢 **已编码待验** |
| **BUG-015** | §3.5 影视源过盾 / 人机验证 | 影视模块未接入手过人机验证（过盾）弹窗，且过盾检测不支持 HTTP 200 的 `<title>人机验证</title>` 拦截页（如 `kankanya.me`） | 影视发现/搜索/详情/调试器遇盾时与阅读器一致支持「点击过盾并重试」弹窗，且识别站内人机验证页并复用 Cookie/同内核代抓 | 2026-12-10 | 🟢 **已编码待验** |

---

## 2. 待修复详情与排查线索

> 说明：**BUG-002 ~ BUG-006** 已通过真机验收并迁入第 3 节「已修复归档」；**BUG-007 ~ BUG-010** 已完成编码改造，待编译部署与真机验收后迁入归档。

### BUG-007 · 灵动岛来消息动效不够明显

- **用户反馈**：灵动岛收到新消息时的弹出与视觉反馈偏平淡，在桌面或顶部边栏容易被忽略。
- **关联文件（供定位参考）**：
  - [DynamicIslandWindow.cs](file:///e:/workspace/penguin-wall2/src/DynamicIslandWindow.cs)（`ShowNotification`、`_notifyBanner`、`_compactShell` 动画与微光表现）
- **验收判据**：新消息到达时，胶囊/展开态具备清晰可辨的弹性缩放/滑入/微光脉冲提示，60fps 流畅无卡顿，且兼顾「动画开关 / 减弱动态效果」门控。

### BUG-008 · 应用全屏状态下，来消息无法弹出提醒

- **用户反馈**：当有应用全屏运行（灵动岛进入 `Hidden` 隐身态）时，微信等来新消息不会弹出提醒。
- **关联文件（供定位参考）**：
  - [DynamicIsland.cs](file:///e:/workspace/penguin-wall2/src/DynamicIsland.cs)（`OnNotificationArrived`、`SyncMode`、全屏隐身判定）
  - [DynamicIslandWindow.cs](file:///e:/workspace/penguin-wall2/src/DynamicIslandWindow.cs)（`_notifyPeekTimer`、`WS_EX_NOACTIVATE`、`Topmost`）
- **验收判据**：在全屏视频/全屏应用/全屏游戏状态下开启消息监听后，收到新消息时灵动岛能不抢焦点临时置顶弹出提醒，超时或处理后自动恢复隐身态（需评估是否提供全屏免打扰/允许弹出独立开关）。

### BUG-009 · 灵动岛常用应用占位置太小（应与文件中转搁板各占一半）

- **用户反馈**：展开大岛中「常用应用」仅占中间一行很窄的区域，而文件中转搁板占比过大，希望两者各占约一半空间。
- **关联文件（供定位参考）**：
  - [DynamicIslandWindow.cs](file:///e:/workspace/penguin-wall2/src/DynamicIslandWindow.cs)（`DynamicIslandPolicy.StageWidth` / `StageHeight`、展开大岛网格行高与左右/上下分栏排版）
- **验收判据**：展开大岛中「常用应用」区与「文件中转搁板」空间占比大致对半，常用应用图标排布清晰好点且不挤压中转搁板拖入拖出体验。

### BUG-010 · 常用应用不支持编辑

- **用户反馈**：当前灵动岛与收纳体系里的「常用应用」无法由用户自行增删或调整顺序。
- **关联文件（供定位参考）**：
  - [DesktopShelfStore.cs](file:///e:/workspace/penguin-wall2/src/DesktopShelfStore.cs)、[DesktopShelf.cs](file:///e:/workspace/penguin-wall2/src/DesktopShelf.cs)（`GetQuickItems` 与持久化字段）
  - [MainWindow.Commands.cs](file:///e:/workspace/penguin-wall2/src/MainWindow.Commands.cs)、[views-desktop-ai.js](file:///e:/workspace/penguin-wall2/ui/js/views-desktop-ai.js)
- **验收判据**：用户可在控制面板（或直接交互）自由添加、移除、排序常用应用，重启后持久化保留，且仍严格遵守纯路径引用不移动原文件原则。

### BUG-011 · 从灵动岛和收纳盒打开软件导致鼠标失控、壁纸软件自动关闭且目标软件打不开

- **用户反馈**：从灵动岛和收纳盒里打开软件时，鼠标会不受控制且会自动关闭壁纸软件，而且目标软件还打不开。
- **已实证根因**：
  - `Native.OpenPath` 原先在主进程 UI 线程内同步调用 `shell32.dll!ShellExecute`（以及 `RevealInExplorer` / `IslandNotifications` 的 `UseShellExecute = true`），解析 `.lnk` 时在 `penguin-wall.exe` 进程内加载第三方外壳扩展，Windows 应用程序事件日志实证在 `360ZipExt64.dll` 触发 `0xc0000005` 访问违例与 `ntdll.dll` 触发 `0xc0000374` 堆损坏，绕过 `try/catch` 直接崩溃退出且无法拉起目标软件；
  - 崩溃瞬间 WER 冻结全进程线程（含 `DesktopIcons` 的 `WH_MOUSE_LL` 低级鼠标钩子线程）采集转储，叠加 6px 拖拽误触发与收起/关闭动画未禁用 `IsHitTestVisible`、缺少双击去抖，造成鼠标全局失控。
- **修复要点**：
  - [Interop.cs](file:///e:/workspace/penguin-wall2/src/Interop.cs)：删除进程内 `ShellExecute` 声明，`OpenPath` 与 `RevealInExplorer` 统一改为 `UseShellExecute = false` 进程外经 `explorer.exe` 拉起（`.exe` / `cmd.exe /d /c start ""` 进程外兜底），并增加路径规范化、引号/盘符根转义防护与 `450ms` 同路径去抖；
  - [IslandNotifications.cs](file:///e:/workspace/penguin-wall2/src/IslandNotifications.cs)：移除 `UseShellExecute = true`，统一走 `Native.OpenPath`；
  - [DesktopShelfWindows.cs](file:///e:/workspace/penguin-wall2/src/DesktopShelfWindows.cs)、[DynamicIslandWindow.cs](file:///e:/workspace/penguin-wall2/src/DynamicIslandWindow.cs)：拖出阈值由 6px 提升至 12px（`144.0`），在收起/关闭动画启动时立即禁用 `IsHitTestVisible` 并清理磁贴按压状态，先收起再异步进程外拉起。
- **验收判据**：从灵动岛与收纳盒点击（含快速双击）打开任意已配置软件（`.exe` / `.lnk` / 目录 / 文档）时，目标软件正常拉起，鼠标指针与输入控制完全正常，壁纸软件不崩溃、不触发异常退出。

### BUG-013 · 阅读器长篇目录被截断为 200 章（《夜无疆》原站 800+ 章）

- **用户反馈**：搜索并打开《夜无疆》目录时只有 200 章，但原网站实际有 800 多章。
- **已实证根因**：
  - [reader.mjs](file:///e:/workspace/penguin-wall2/core/reader.mjs#L45) 原硬编码 `const MAX_TOC_PAGES = 10;`；苦读书（`kudushu.json`）等书源采用移动端分页目录（每页 20 章），`10 × 20 = 200` 章即被截断；
  - `extractTocPages` 此前仅把 `toc.nextPage` 当单字符串处理，未过滤 `javascript:`/`#` 等伪链接、未剥离 `#hash` 判重，也不支持多页数组并发抓取与后续页抖动容错，且 `detail()` 后接续 `toc()` 无短时缓存会重复抓全目录；
  - [views-reader.js](file:///e:/workspace/penguin-wall2/ui/js/views-reader.js#L399) 详情页目录网格硬编码 `chs.slice(0, 120)`，前端亦截断在 120 章。
- **修复要点**：
  - [reader.mjs](file:///e:/workspace/penguin-wall2/core/reader.mjs)：将 `MAX_TOC_PAGES` 提升至 `200`（支持 `toc.maxPages` 覆盖、封顶 `500`）；升级 `extractTocPagesWithMeta` 支持单链串行与多页数组 `TOC_CONCURRENCY = 4` 并发抓取、过滤伪链接与 `#hash`、按章节 URL 去重、空页/回环自动停机、后续页重试 1 次及温和截断返回 `tocTruncated`；新增 5 分钟短时内存目录缓存（源变更时失效）；
  - [api.mjs](file:///e:/workspace/penguin-wall2/core/api.mjs#L1456-L1462)：`/v1/reader/toc` 透传 `refresh=1` 强制刷新参数；
  - [views-reader.js](file:///e:/workspace/penguin-wall2/ui/js/views-reader.js#L395-L402)：移除 `chs.slice(0, 120)` 截断并展示 `（已加载部分）` 提示；
  - [bug-013.test.mjs](file:///e:/workspace/penguin-wall2/core/test/bug-013.test.mjs)：新增 45 页 900 章单链分页、多页数组并发、`#hash`/回环去重、抖动重试与温和截断、目录缓存与静态契约回归测试。
- **验收判据**：《夜无疆》等 800+ 章多页目录书目在详情页与阅读抽屉均可完整抓取并展示全部章节（不因 10 页或 120 章截断），翻页死循环仍有安全上限与去重保护。

### BUG-014 · 影视播放报错 `HLS 播放失败：manifestParsingError`

- **用户反馈**：播放影视剧集时黑屏（`00:00 / 00:00`），播放器底部报错 `HLS 播放失败：manifestParsingError`。
- **已实证线索（`penguin-wall.log`）**：
  - `20:53:00.417 video: sniff hit https://jx.lxyy.club/index.php?url=https://jimaoys94.com/public/playback/.../smart.m3u8 (source time1080-tv)`
  - 源匹配正则 `\\.(?:m3u8|mp4)(?:\\?|$)` 命中了**解析页 URL 的查询参数尾部**（`?url=https://.../smart.m3u8`），导致 [VideoSniffer.cs](file:///e:/workspace/penguin-wall2/src/VideoSniffer.cs) 将解析页 HTML 本身当作 `.m3u8` 媒体流截获返回；随后 `hls.js` 把 HTML 文档当成 M3U8 清单解析，触发 `manifestParsingError`。
  - 关联文件：[VideoSniffer.cs](file:///e:/workspace/penguin-wall2/src/VideoSniffer.cs)（`WebResourceRequested` / 路径 vs 查询串匹配及 `Content-Type` 校验）、[video-proxy.mjs](file:///e:/workspace/penguin-wall2/core/video-proxy.mjs)、[views-video-player.js](file:///e:/workspace/penguin-wall2/ui/js/views-video-player.js)。
- **修复要点**：
  - [VideoSniffer.cs](file:///e:/workspace/penguin-wall2/src/VideoSniffer.cs)：新增 `StripQueryAndFragment`、`IsMediaContentType`、`IsDisallowedContentType`、`IsNonMediaResourceContext`、`IsSamePageWithoutFragment`，使 `MatchesMediaUrl` 仅匹配 URL 路径部分（忽略 `?query`/`#fragment`）并拦截 `text/html` / `json` / `js` 等非媒体 MIME；允许域名的嗅探命中统一收口到 `WebResourceResponseReceived`（校验 `GET`、2xx/304 状态码、非初始解析页及 `Content-Type`）并携带 `ContentType`；
  - [MainWindow.Video.cs](file:///e:/workspace/penguin-wall2/src/MainWindow.Video.cs)：`SendVideoSniffResult` 透传 `contentType`；
  - [video-proxy.mjs](file:///e:/workspace/penguin-wall2/core/video-proxy.mjs)、[api.mjs](file:///e:/workspace/penguin-wall2/core/api.mjs)：新增 `isM3u8Url` 仅按 `pathname` 匹配 `.m3u8`（`createSession` / `handle` 兼容 `contentType` 含 `mpegurl` 的动态 PHP 播放地址），且 `handleWithTransport` 仅在真实 `#EXTM3U` 响应时才进入 `rewriteM3u8`；
  - [video-studio.mjs](file:///e:/workspace/penguin-wall2/core/video-studio.mjs)：写源调试 `m3u8-check` 仅对 `#EXTM3U` 正文执行改写，真实 `.m3u8` 路径返回 HTML 时给出 `warn` 日志；
  - [views-video-player.js](file:///e:/workspace/penguin-wall2/ui/js/views-video-player.js)：`/v1/video/session` 透传 `contentType`，并将 `manifestParsingError` 转为可读中文提示；
  - [bug-014.test.mjs](file:///e:/workspace/penguin-wall2/core/test/bug-014.test.mjs)：覆盖代理/API/调试器/前端沙盒与 C# 静态契约回归测试。
- **验收判据**：嗅探仅匹配 URL 路径部分（或结合资源请求类型/响应 `Content-Type` 校验非 `text/html`），不再把 `?url=...m3u8` 解析页误判为媒体流；同类线路可正常嗅探到真实媒体流并顺利起播。

### BUG-015 · 影视模块未接入手过人机验证（过盾）且不识别 HTTP 200 人机验证页

- **用户反馈**：测试 `https://www.kankanya.me/` 写影视源时返回 `<title>人机验证</title>`，软件阅读器已有手动过盾机制，但影视模块无法弹窗手过人机验证。
- **已实证线索**：
  - [webview-fetch.mjs](file:///e:/workspace/penguin-wall2/core/webview-fetch.mjs) 与 [ReaderWebViewBridge.cs](file:///e:/workspace/penguin-wall2/src/ReaderWebViewBridge.cs) 目前仅接入 [reader.mjs](file:///e:/workspace/penguin-wall2/core/reader.mjs)、[reader-studio.mjs](file:///e:/workspace/penguin-wall2/core/reader-studio.mjs) 与 [views-reader.js](file:///e:/workspace/penguin-wall2/ui/js/views-reader.js)；影视侧 [video.mjs](file:///e:/workspace/penguin-wall2/core/video.mjs)、[video-studio.mjs](file:///e:/workspace/penguin-wall2/core/video-studio.mjs) 与 [views-video.js](file:///e:/workspace/penguin-wall2/ui/js/views-video.js) 仍只走 `fetchAllowed`，未接 `CF_CHALLENGE` 协议与「点击过盾并重试」交互。
  - [webview-fetch.mjs](file:///e:/workspace/penguin-wall2/core/webview-fetch.mjs#L59-L80) 中 `isCloudflareChallenge` 仅拦截 HTTP `403/503/429` 且带 `Cloudflare` 特征的响应，未覆盖 HTTP `200` 返回 `<title>人机验证</title>` 等站内人机验证拦截页。
- **修复要点**：
  - [webview-fetch.mjs](file:///e:/workspace/penguin-wall2/core/webview-fetch.mjs)、[ReaderWebViewBridge.cs](file:///e:/workspace/penguin-wall2/src/ReaderWebViewBridge.cs)：双端同构新增 `TITLE_TAG_RE` / `HUMAN_VERIFY_TITLE_RE` 与 HTML `Content-Type` 校验，支持识别 HTTP `200`/`403`/`503`/`429` 返回的 `<title>人机验证</title>` 等站内人机验证拦截页（同时保留 HTTP `200` Cloudflare `Just a moment...` 为负样本不误判），扩展常见验证码静态资源域，并在 `ShowInteractiveShieldOnUiAsync` 的 `probeScript` 中同步拦截验证标题防止弹窗误判秒关；
  - [Engine.cs](file:///e:/workspace/penguin-wall2/src/Engine.cs)、[Core.cs](file:///e:/workspace/penguin-wall2/src/Core.cs)、[MainWindow.Video.cs](file:///e:/workspace/penguin-wall2/src/MainWindow.Video.cs)、[index.mjs](file:///e:/workspace/penguin-wall2/core/index.mjs)：将 `ReaderWebViewBridge` 启动条件扩展为 `ReaderEnabled || VideoEnabled`（`video_enabled` 热切换亦同步桥状态），使影视与阅读器共享同一回环桥与 WebView2 Cookie/TLS；
  - [video.mjs](file:///e:/workspace/penguin-wall2/core/video.mjs)、[video-studio.mjs](file:///e:/workspace/penguin-wall2/core/video-studio.mjs)、[api.mjs](file:///e:/workspace/penguin-wall2/core/api.mjs)：`requestSource` / `pingSource` / `search` / `createVideoDebugger` 接入 `webviewBridge.fetchWithShield` 与 `CF_CHALLENGE`（多源并发 `search` 传 `interactive: false`，发现/详情传 `interactive: true`），新增 `video.openShield` 与 `POST /v1/video/shield` 路由，`sendVideoError` 支持返回 403 `cfChallenge` JSON；
  - [views-video.js](file:///e:/workspace/penguin-wall2/ui/js/views-video.js)、[views-video-studio.js](file:///e:/workspace/penguin-wall2/ui/js/views-video-studio.js)：发现/聚合搜索/详情/影视源卡片/写源工作台全链路接入「点击过盾并重试」「网页过盾」交互并复用 `ui/app.js` 既有委托属性，两文件均控制在 `850` 行内；
  - [bug-015.test.mjs](file:///e:/workspace/penguin-wall2/core/test/bug-015.test.mjs)：覆盖 HTTP 200 人机验证识别、影视前后台过盾与 API、写源调试器恢复、前端沙盒交互及 C# 5 静态契约。
- **验收判据**：影视发现/搜索/详情/写源调试器遇到 Cloudflare 盾或 HTTP 200 `<title>人机验证</title>` 页面时，均能返回待过盾状态并支持点击弹窗由用户手过验证后自动重抓。

---

## 3. 已修复归档（近期）

| 编号 | 模块 | 问题描述 | 修复提交 | 状态 |
|---|---|---|---|---|
| **BUG-000a** | 歌词渲染层 | 桌面运行状态下屏幕中央出现连续横向栅栏/拖尾状残影 | `7768b69` | ✅ 已修复 |
| **BUG-000b** | 面板 UI | 主窗口外框右上角/左下角边框线断裂、音乐库内层列表缺圆角、子标签行位置偏上 | `7768b69` | ✅ 已修复 |
| **BUG-000c** | AI 歌词动画排版 | AI 生成歌词动画字号过大（演职员/长行）与超屏裁切问题 | `dae7fad` | ✅ 已修复 |
| **BUG-001** | 弹窗 / 通知层级 | 软件报错弹窗与提示通知被主控制面板遮挡（已通过 `Dialogs.cs` `MB_TOPMOST`/`IWin32Window` 置顶与 Owner 绑定、托盘告警兜底及 `.toast` 高层级修复） | `671c514` | ✅ 已修复 |
| **BUG-002** | §3.4A 玻璃收纳盒 | 玻璃收纳盒展开 / 收起动画节奏过快（已延长至 260–420ms 含子项交错入场与 60fps GPU 合成） | `ae8b1f9` | ✅ 已修复 |
| **BUG-003** | §3.4A / §3.4B 滚动条 | 收纳盒与灵动岛 `ScrollViewer` 使用系统默认亮色宽滚动条（已替换为 7px 无箭头暗色半透明玻璃细滚动条） | `ae8b1f9` | ✅ 已修复 |
| **BUG-004** | §3.4A / §3.4B 清晰度 | 收纳盒与灵动岛在高 DPI 下文字、描边与图标发虚（已分离光晕层、启用 Display 文本模式并升级 `SHIL_JUMBO`/`EXTRALARGE`） | `ae8b1f9` | ✅ 已修复 |
| **BUG-005** | §3.4A / §3.4B UI 交互 | 一级入口形态、自适应扇形展开与灵动岛大卡片视觉重做（已完成纯图标总入口、5 象限扇形展开、4 动画二级分类及灵动岛大卡片中转搁板） | `ae8b1f9` | ✅ 已修复 |
| **BUG-006** | §3.4B 顶部灵动岛 | 灵动岛缺少微信等消息提醒能力（已支持微信 3.x/4.x `Weixin.exe` 多路监听、隐私遮罩、点击拉起窗口与零开销开关） | `ae8b1f9` / `a48cab6` | ✅ 已修复 |
| **BUG-012** | 阅读器 & 影视源调试器 | 写源工作台与调试器点击按钮无响应（已补全 `ui/app.js` 全局 click `closest(...)` 白名单，并加固 `runDebug()` JSON 校验提示与 `.catch` 兜底） | `508f6c4` | ✅ 已修复 |
