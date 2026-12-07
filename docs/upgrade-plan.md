# 企鹅壁纸 2 · 升级计划（v4.9）

> 本文档为 **v4.9 权威路线图**（2026-12-06 对齐 `d21cb8f`；v4.7 未单独发布，并入 v4.8）：**§3.4 三段已编码交付（真机与 BUG-007~010 待验见 [bugs.md](bugs.md)）** → **🔥 §3.4.5 音乐平台官方账号扫码登录与直链接入（最高优先，排在影视前）** → **🎬 §3.5 影视播放器栏目（第二优先，规格见 [video-player-plan.md](video-player-plan.md)）** → **📖 §3.6 阅读栏目（第三优先，规格见 [reader-plan.md](reader-plan.md)）**；影视与阅读共用影视 V1 建成的**共享规则底座**，侧边栏 6 栏目自定义显隐/排序随 V1 交付；原插件化扩展顺延 **§3.7**。
> - **缺陷追踪已分离**：软件 Bug 统一登记在 [bugs.md](bugs.md)，不再混入新功能升级计划。
> - 历史归档已收敛至 Git 历史（需回溯原文可用 `git show d3ff486:docs/upgrade-plan-v3-archived.md` / `git show d3ff486:docs/plan-v3-archived.md` / `git show d3ff486:docs/M25-plan.md`）。
> - 历史里程碑与验收台账：[PLAN.md](../PLAN.md) ｜ 架构决策与踩坑：[HANDOFF.md](../HANDOFF.md)

---

## 0. 当前基线（2026-12-06 · 最新提交 `d21cb8f`）

- **主干能力**：M0–M40 主干全部落地——桌面 `WorkerW` 底层渲染、视频双解码路 + `media-page` 出画修复（`6cbcca5`）、LX 沙箱音源（本地 + 在线 URL 导入）、五平台搜索/歌单/排行榜、离线音频分析与自动风格（M22/M23）、情绪画像两段式生成（M29）、置顶歌词层（M30）、逐字歌词（网易云 `yrc` + 汽水 KRC + 酷狗官方 KRC 解密 `d63dada` + QQ/酷我平台兜底）、P1 导出/`lyric_manual`、P2 单曲下载与本地同名歌词（`70ab976`）、M39 性能专项、M40 任务栏透明与桌面图标整理、M38 4 页透明霓虹面板（`443db3c`）、**§3.1 内测体验优化**（`bb31321`）、**§3.2 阶段 A–D**（`d3ff486`～`2cf9ce5`）、**§3.3 透明相框底板与真机修复**（`1f287dc`、`47ed749`、`5f37dca`）、**§3.4 前置修复与相框霓虹光雾**（`7768b69`、`dae7fad`）、**§3.4A/B/C 桌面收纳/灵动岛/桌面组件宿主**（`84f5fa9`、`5d9c52a`、`240f601`）及 **BUG-001~010 修复**（`671c514`、`ae8b1f9`、`a48cab6`、`d21cb8f`）。
- **自动化验收基线（数据截至 `dae7fad`，§3.4 之后未重跑）**：
  - 边车单测 `node --test --test-timeout=15000 core/test/*.test.mjs`：**211/211**（含 `s34-ghosting-and-neon-frame.test.mjs`）
  - 编译部署 `cmd /c build.cmd`：`BUILD OK` → `DEPLOYED -> E:\penguin-wall2\penguin-wall.exe`
  - 挂盾回归：`tests/m39/run.mjs` **44/44**、`tests/m40/run.mjs` **46/46**
- **运行时锁定**：面板锁定 **WebView2 Chromium 157**（无框架、零 npm 构建链）；C# 5（`csc.exe` 14.8 / .NET Framework 4.8）；Node 内置模块底座（含 `node:sqlite`）。

---

## 1. 总路线与当前推进顺序

> 阶段 A–D 与 §3.3 已完成 → **§3.4 桌面美化与图标整理深化（3.4A/B/C 已编码交付，真机与 BUG-007~010 待验）** → **🔥 §3.4.5 音乐平台官方账号扫码登录与直链接入（最高优先：先网易云，再按需 QQ 音乐，直连 `MusicEngine`）** → **🎬 §3.5 影视播放器栏目（第二优先，V1 同步建共享规则底座 + 侧边栏自定义显隐/排序，V1–V4 渐进交付）** → **📖 §3.6 阅读栏目（第三优先，R1–R4 复用底座）** → **§3.7 插件化扩展（音游模式 & 桌宠，后续插件形式推进）**。

| 阶段 | 模块 | 核心内容 | 回滚开关 | 状态 |
|---|---|---|---|---|
| **阶段 1** | **M39 · 性能优化专项** | WebView2 真挂起、歌词画布空闲零重绘、后台轮询停推、逐屏遮挡与电源策略 | `webview_suspend=0` / `panel_suspend=0` / `battery_mode=off` | **✅ 已交付** |
| **阶段 2** | **M40 · 任务栏透明与桌面图标** | 非注入 WCA + WinRT TAP 任务栏透明/磨砂、双击/热键显隐图标、坐标快照与恢复 | `taskbar_mode=off` / `--no-taskbar` / `desktop_dblclick_hide=0` | **✅ 已交付** |
| **阶段 3 前半** | **M38 + P0–P2 + 酷狗 KRC + §3.1** | 4 页透明霓虹面板、导出/`lyric_manual`、单曲下载、酷狗 KRC、粒子可见度、0 Token 模板、多版本、缩略图、拖放、热加载、倍速与受控音量 | `lyric_manual_io=0` / `download_enabled=0` / `lyric_kg_krc=0` / `llm_mood_template_enabled=0` / `drag_drop_import=0` / `wallpaper_audio_enabled=0` | **✅ 已交付** |
| **阶段 A** | **内测 5+1 项热修（`d3ff486`）** | WPF 原生拖放接管、LX 音源在线 URL 导入、切歌 `_playGen` + `TimeSpan.Zero` 归零、AI 工作台 `lyricMoodTemplate` 路由与草稿同步、QQ/酷我跨平台歌词兜底、`ffprobe` 温和提示与 `<video>` 元数据回填 | `lx_url_import=0` / `drag_drop_import=0` | **✅ 已交付** |
| **阶段 B** | **文档瘦身与打包边界清理（`9412ab1`）** | 清理根目录 20 份旧交接单与 3 份旧归档、精简刷新 4 份活文档、`build.cmd` 同步 `使用说明.md`、`pack.py` 排除单测与研发计划并动态扫 `ui/` | `git revert` | **✅ 已交付** |
| **阶段 C** | **§3.2 前半：去重与开机自启（`f91bdd4`）** | 设置页/桌面页/音乐页单一入口收口（移除 `#setTaskbarMode` 与非工作台 `lyricAi`）、`#btnPause` 语义分离（`pause_stops_music` 默认 `0`）、开机自启 3 缺陷（路径校验/诚实 Toast/撞单实例静默退出） | `pause_stops_music=1` / `git revert` | **✅ 已交付** |
| **阶段 D** | **§3.2 后半：源码拆分与 CSS 清洗（`2cf9ce5`）** | `MainWindow.cs` 拆 8 个 C# 5 `partial class`、`ui/app.js` 拆 7 个 `ui/js/*.js` + `app.js` 并经 `Flatten()` 内联、`ui/style.css` 拍平 6 层覆盖（3052→2594 行）、增量 `statePatch` 推送 | `git revert` | **✅ 已交付** |
| **§3.3** | **透明相框底板、控件对齐 & 真机遗留 2 项修复（`1f287dc` / `47ed749` / `5f37dca`）** | 去中间层实现透明相框背景设置（不贴全透明/贴图/壁纸跟随/透明度/失焦暂停）、修复 AI 歌词早退挂载与切歌霓虹色恢复、修复桌面模式卡 DOM 脱树 | `panel_bg_mode=none` / `git revert` | **✅ 已交付** |
| **§3.4** | **桌面美化与图标整理深化** | 玻璃分类收纳（3.4A）、顶部灵动岛（3.4B）、桌面组件宿主与黑胶插件（3.4C） | `desktop_shelf_enabled=0` / `dynamic_island_enabled=0` | **🟢 已编码交付（真机/BUG-007~010 待验）** |
| **§3.4.5** | **音乐平台扫码登录与直链接入** | `core/` 新增扫码登录、DPAPI 加密态管理、个人歌单(前30首)/日推与权限内直链接口（阶段 1 网易云闭环；阶段 2 QQ 音乐待定），经 `proxy.mjs` 接入现有 `MusicEngine` | `music_account_enabled=0`（关闭即零请求） | **🟢 阶段 1 已编码待验（阶段 2 待定）** |
| **§3.5** | **影视播放器栏目** | 类开源阅读「企鹅影视源 JSON」规则引擎 + 严格静态白名单沙箱 + `hls.js`/m3u8 代理去广告 + WebView2 嗅探 + 面板/全屏/置顶小窗/桌面投放 + 灵动岛联动 + AI 写源；**V1 同步建共享规则底座与侧边栏显隐/排序** | `video_enabled=0`（引擎总闸；`nav_hidden` 仅隐藏栏目） | **🎬 第二优先** |
| **§3.6** | **阅读栏目** | 共享底座上的「企鹅书源 JSON」+ Legado 常见书源转换器 + 文字/漫画网络源 + 本地 TXT/EPUB/MD/PDF + 面板/摸鱼浮窗/灵动岛微读/桌面阅读小组件 + 离线/HTTP TTS 听书 + 净化/换源/章节缓存 | `reader_enabled=0`（引擎总闸） | **📖 第三优先** |
| **§3.7** | **插件化扩展：音游模式 & 桌宠** | 统一收口「桌面 → 组件」分形态宿主：`widgets/rhythm-engine/` 引擎底座 + 2 个标杆交互壁纸 + `widgets/penguin-pet/` 紧凑悬浮企鹅伴侣（P1–P3 规格见 [rhythm-pet-plan.md](rhythm-pet-plan.md)） | `rhythm_enabled=0` / `pet_enabled=0`（关闭即零开销） | **📐 规格已定稿（P1–P3）** |

**架构底线**：模块化按需拉起、关闭即零开销（不开音乐不跑高频音频/歌词循环；不开任务栏美化/桌面整理不挂全局 `SetWinEventHook` 或额外窗口）。

---

## 2. 近期已交付模块速查（回滚开关与未验证边界）

| 模块 | 关键交付与提交 | 回滚开关 | 如实未验证边界（需真机/多屏环境） |
|---|---|---|---|
| **M39 性能专项** | WebView2 `TrySuspendAsync`、画布空闲停 rAF、`WantsParallax`/`Pointer.Detach` 停表、电源策略 | `webview_suspend=0`、`panel_suspend=0`、`battery_mode=off` | 真 Explorer 桌面 `WorkerW` 挂载态、物理多屏独立最大化遮挡、真实笔记本拔电源 |
| **M40 桌面与任务栏** | `TaskbarStyle.cs` 非注入 WCA + TAP、`DesktopIcons.cs` 显隐与坐标快照、`Hotkeys.cs` | `taskbar_mode=off`、`--no-taskbar`、`desktop_dblclick_hide=0`、`desktop_icons_hotkey=off`、`icon_layout_auto_restore=0` | 真桌面任务栏视觉与动态避让、真 `SysListView32` 显隐/双击/坐标恢复、物理多屏副屏 |
| **M38 + §3.1 体验** | 4 页情绪色霓虹透明面板（`443db3c`）、粒子可见度、0 Token 情绪模板、多版本保留、视频缩略图、目录热加载、倍速与受控音量（`bb31321`） | `llm_mood_template_enabled=0`、`lyric_keep_versions=0`、`video_thumbs=0`、`library_watch=0`、`wallpaper_audio_enabled=0` | 长期日常主观视觉目检、多屏受控音量切换 |
| **P0–P2 & 酷狗 KRC** | P0 看门狗+防误注+汽水 `wordByWord`、P1 导出/`lyric_manual`、P2 单曲下载与本地同名歌词（`70ab976`）、酷狗官方 KRC 解密（`d63dada`） | `lyric_manual_io=0`、`download_enabled=0`、`lyric_kg_krc=0`（`--no-lyric-kg-krc`） | 真机联网酷狗榜单 `krc` 解密命中验证 |
| **阶段 A 5+1 热修** | WPF 原生 `AllowDrop`/`PreviewDrop`、LX 在线导入、切歌归零与 `_playGen` 防串歌、AI 工作台 `lyricMoodTemplate` 与实时草稿、`lx.ask` 降级与 QQ/酷我跨平台歌词兜底、`ffprobe` 文案与 `<video>` 元数据回填（`d3ff486`） | `drag_drop_import=0`、`lx_url_import=0` | 真机透明窗口资源管理器拖放、联网 QQ 榜单《我不难过》/《99》桌面歌词动画实测 |

---

## 3. 阶段 C / D 与 §3.3 推进细则

### 3.1 阶段 C（§3.2 前半：面板去重与开机自启，经 `/grill-me` Q1–Q6 对齐）

1. **面板重复功能按键清理（单一入口原则）**：
   - 设置页撤除「桌面与任务栏」「AI 写动画」重复大块，仅保留低频配置（渲染/暂停规则/壁纸目录/音源脚本/歌词底层/开机自启）及跳转捷径；
   - 桌面页移除与顶部 4 张可视化卡片重复的 `#setTaskbarMode` 下拉框；
   - `lyricAi` 生成入口收口至「AI 工作台」，音乐库/正在播放/歌词动画库仅留跳转捷径。
2. **`#btnPause` 语义分离**：
   - `#btnPause` 仅在「壁纸库」页可见，音乐页仅保留 `#mToggle` + `#btnMotion`；新增 ini `pause_stops_music`（默认 `0` 仅停壁纸渲染，`1` 时同步暂停音乐）。
3. **开机自启开关三处缺陷（`Settings.AutostartEnabled` / `SetAutostart` / `Program.cs`）**：
   - 读状态校验注册表路径存在且与当前 exe 一致（不符时 UI 标为「配置失效」并提供一键修复）；
   - `SetAutostart()` 返回 `bool`，`MainWindow` 按真实结果 Toast；
   - 带 `--tray` / `--silent-if-running` 撞单实例 `Mutex` 时静默 `return 0`，不再弹模态 MessageBox。

### 3.2 阶段 D（§3.2 后半：结构拆分与 CSS 清洗，已交付）

- `src/MainWindow.cs` 借 C# 5 `partial class` 按域拆为 8 个文件（核心壳/`Commands`/`Music`/`Playback`/`Lx`/`Ai`/`LyricLibrary`/`State`，加上既有 `Usability`/`Download`/`LyricIO` 共 11 个 `MainWindow*.cs`），新增 `SendSettingsPatch`/`SendPlaylistPatch`/`SendLxPatch` 按域增量推送 `statePatch`，`Flatten()` 改为正则内联 `index.html` 声明的所有相对 `<script src="...">`；
- `ui/app.js` 按域拆分为 `ui/js/{core,views-library,views-desktop-ai,views-settings,views-music,views-player,views-lyrics}.js` + `ui/app.js`（全局 `PW` 命名空间，零 npm 构建链，新增 `applyStatePatch`）；
- 确定性合并清洗 `ui/style.css`（3,052 → 2,594 行，合并 `:root` tokens、`@media (max-width: 1200px)` 与 `@media (prefers-reduced-motion: no-preference)`，清除 300+ 条死覆写声明并经前后有效属性等价校验 0 差异）。

### 3.3 透明相框底板重构、控件对齐 & AI 歌词通道修复（音游上位 · 先搞定 UI 与已实锤 Bug）

> **推进约定**：开工前先用 `/plan` 与 `/grill-me` 拷问并制定方案。

1. **透明相框底板 + 半透明质感小框（方案 A 演进）**：
   - **去中间层**：去掉 `.rail` / `.main` / `.side` 多余中间大块暗底板，窗口默认以 `AllowsTransparency=true` + 关闭整窗 WCA 启动（原整窗亚克力留作 `ini` 回滚开关）；
   - **透明相框背板槽（`.frame-bg`）**：不贴背景时**全透明**（空白处直接透出桌面，仅留外周与分区框线）；贴入本地图片或壁纸库封面时作为**透明相框背景**（零重启实时切换、支持底图透明度调节），此时小方框的 `backdrop-filter: blur(...)` 对贴图产生真光学毛玻璃；
   - **待 `/grill-me` 拍板细节**：① 空白处鼠标接住 vs 穿透；② 裸文字（标题/计数/空态）归位或阴影兜底；③ 纯透明态与贴图态小方框不透明度是否分档；④ 壁纸库联动/动态图帧（绑定 M39 失焦暂停）。
2. **开关与按钮视觉对齐**：
   - 排查并统一修复 UI 各页 `.switch`、图标按钮与胶囊按钮的视觉对齐与基线偏移问题。
3. **AI 歌词渲染器 `chrome.webview` 消息通道兼容与沙盒修复（基础通道已于 `1f287dc` 交付）**：
   - 已修复提示词 `assets/prompts/lyric-animation.md`、`COMPACT_SKELETON`、内核 `MessageEvent` 转发与 `lyric-sandbox.html` 竞态，缩略图预览（`海屿你.js` / `我不难过.js`）已正常出图（`thumbs\index.json` 全 `error: ""`）。
4. **真机遗留问题排查与修复（已于 `47ed749` 修复）**：
   - **① `海屿你.js` / `我不难过.js` 真桌面使用问题**：已修复早期歌词脚本挂载竞态（延迟至 DOM 就绪）；
   - **② 切换歌曲时 UI 霓虹光颜色变化**：已修复切歌时的情绪色取色与同步。

### 3.4 §3.4 桌面美化与图标整理深化（已编码交付 · 真机与 BUG-007~010 待验）

> **推进约定**：M40 任务栏美化能力维持现状，全部精力聚焦于「**玻璃分类收纳 + 顶部玻璃灵动岛 + 桌面组件插件宿主/黑胶唱片**」，分 **§3.4A → §3.4B → §3.4C** 三段逐个真机验手感推进；全部独立开关、关闭即零开销。既有缺陷（含通知遮挡）已独立迁至 [bugs.md](bugs.md) 跟踪。

- **前置已交付（`7768b69` / `dae7fad`）**：
  - ✅ 桌面横向残影修复（`shadow.js` / `clearRect` 守卫）、透明相框「霓虹光雾流动」模式（`panel_bg_mode=neon`）、面板外框/音乐库内层圆角与子标签对齐打磨、AI 歌词字号上限与画布安全边距防裁切。
- **混合双容器架构**：
  - **玻璃分类收纳（§3.4A）& 顶部灵动岛（§3.4B）→ 纯 WPF GPU 透明层**：小入口窗 + 单实例预分配透明铺展画布内纯 GPU `RenderTransform`/`Opacity` 60fps 动画（绝不逐帧改窗口宽高防闪烁），原生支持 `DragDrop.DoDragDrop(DataFormats.FileDrop)`；
  - **桌面小组件（§3.4C）→ `widgets/<name>/` HTML/CSS/JS 插件 + 透明 `WebView2CompositionControl` 按需加载**（关闭全部组件零进程零开销）。
- **分三段实施细则**：
  1. **§3.4A · 玻璃分类收纳入口与 4 种 60fps 展开动画（首批实施）**：
     - **纯路径引用 + 文件夹直连**：持久化于 `data\desktop-shelf.json`，绝不移动/删除磁盘原文件；提供「一键扫描桌面自动分组」（应用/文档/媒体/文件夹，空组不建）并提示一键隐藏原生桌面图标（关闭收纳自动恢复）；
     - **入口形态与层级**：桌面可任意拖动的小玻璃入口（2×2 真实图标微缩预览），Owner 绑 `DefView`/`Progman` 免疫 `Win+D` 且普通窗口可盖住（支持单分组图钉常开）；
     - **4 种单入口可配展开动画**：`card`（就地玻璃面板，默认，靠边自动换象限）/ `center`（居中玻璃展台）/ `strip`（条状抽屉拉伸）/ `radial`（径向/扇形弹出，靠边切向内扇弧）；
     - **面板与开关**：面板「桌面」页内新增 `.desk-subtabs`（默认 `taskbar` 保持 M40 零退化；`shelf` 页提供总开关、扫描、建组、直连、动画切换与预览）；ini 回滚开关 `desktop_shelf_enabled`（默认 `0`）、`desktop_shelf_locked`、`desktop_shelf_mood_accent`、`desktop_shelf_opacity`。
  2. **§3.4B · 顶部玻璃灵动岛与文件临时中转搁板**：
     - **三态弹性形态**：全屏游戏/锁屏自动隐身；主屏存在最大化窗口时自动缩成 `8~12px` 贴顶微光胶囊防挡标签页；常态显示时钟 + 迷你封面/律动条；
     - **展开大岛**：悬停/点击弹性撑开为音乐控制 + 快捷分类入口/图标显隐 + **文件临时中转搁板**（原生 `CF_HDROP` 拖入暂存并直接拖出到外部软件）；回滚开关 `dynamic_island_enabled`（默认 `0`）。
  3. **§3.4C · 桌面组件插件宿主与黑胶唱片标杆组件**：
     - **`widgets/` 热插拔体系**：`build.cmd` 同步拷贝 `widgets\`，以 `widget.json` 声明尺寸与能力，内核按需宿住透明 WebView2 并推送音乐/情绪色/动效开关；
     - **首批测试组件 `widgets/vinyl-record/`**：黑胶唱片玻璃卡（旋转黑胶 + 专辑封面 + 唱针动画 + 切歌/暂停 + 情绪色霓虹微光，暂停/全屏零绘制）。

### 3.4.5 §3.4.5 音乐平台官方账号扫码登录与直链接入（🟢 阶段 1 网易云 + 阶段 2 QQ 音乐均已编码待真机验收）

> **核心思路**：在 `core/` 边车内直接实现音乐平台的扫码登录、账号态管理与音频直链获取，经现有 `core/proxy.mjs` 无缝喂给 `MusicEngine`（`src/Music.cs`），**100% 复用现有高精度逐字歌词时钟、`Audio.cs` 音频律动/自动风格与面板播放队列**，不另起播放器内核。

- **阶段 1 · 网易云音乐闭环 + 二维码渲染修复（已编码待真机验收）**：
  1. **二维码灰块渲染 Bug 修复**：定位 `ui/style.css` 全局 `svg { stroke: currentColor; stroke-width: 1.7 }` 被 41×41 `viewBox` 的 `.ma-qr-box svg` 继承导致黑色模块被粗灰描边糊住；已在 `core/qr.mjs` 输出 `stroke="none"` 且在 `.ma-qr-box svg` 显式清零 `stroke`/`stroke-width`。
  2. **取址优先级与 30s 试听兜底**：默认 `account_first`（可配 `account_first` / `lx_first` / `account_only`）；无完整版权或返回 30s 试听片段时自动回退 LX 音源与跨平台 `TrySwitchSource`；全无完整版则播放 30s 试听并弹 Toast + 正在播放页「30s 试听」徽标。
  3. **只读曲库边界**：仅同步用户歌单（含「我喜欢的音乐」置顶心标）与每日推荐；不拉云盘、不做反向写回平台（收藏仍存本地 SQLite）。
  4. **下载路径隔离**：账号直链仅服务在线播放，`src/MainWindow.Download.cs` 单曲下载保持只走 LX 音源不变。
  5. **默认音质**：在线播放默认 `exhigh`（320k），设置与账号弹窗支持切换 `standard` / `exhigh` / `lossless` / `hires`（按权益向下匹配，不支持容器自动走既有 ffmpeg `fallback`）。
  6. **UI 布局**：音乐页顶部右侧展示网易云与 QQ 音乐双平台状态胶囊（点击打开原生 `<dialog>` 多平台切换扫码/账号弹窗），发现区提供「网易云曲库」「QQ 曲库」子标签（每日推荐 + 刷新 + 云端歌单芯片），与本地 SQLite「我的歌单」分离。
  7. **零 LX 纯账号闭环**：无 LX 脚本时 `lx.ask()` 不再挂 `pending: true` 阻塞 20s，`/v1/lyric` 放行零脚本直落平台官方 `yrc`/平台歌词，实现零音源脚本纯账号听歌+歌词。
  8. **懒验证与开关零开销**：`music_account_enabled` 默认 `1`（关闭后隐藏全部入口且零请求）；已登录状态在首次进音乐页或首次播放 `wy`/`tx` 曲目时懒注入并校验，冷启动零外部账号请求；登录过期自动清对应平台凭证、弹 Toast 并回退 LX。
  9. **前 30 首截断与内存缓存**：单个云端歌单**仅拉取前 30 首**保证秒开；歌单列表/歌单前 30 首/日推仅内存缓存 8 分钟，不入 SQLite，配手动刷新按钮穿透缓存。
  10. **凭证安全与本地二维码**：双平台 Cookie 由 C# 端 Windows DPAPI (`CurrentUser`) 加密存于 `data\music-accounts.dat`（绝不明文落盘、不打日志、不下发前端 DOM）；网易云/微信兜底二维码由 `core/qr.mjs` 本地纯 JS 生成白底 SVG，QQ/微信扫码图片转内存 `data:image/png;base64`，弹窗底部含折叠「高级：手动粘贴 Cookie（密码框）」应急入口。

- **阶段 2 · QQ 音乐双通道闭环（已编码待真机验收）**：
  - **边车服务（`core/qq-account.mjs` + `/v1/account/tx/*`）**：零 npm 实现 QQ 扫码（`ptqrshow` / `ptqrlogin` `hash33` + `OAuth2 authorize` + `QQConnectLogin.LoginServer`）与微信扫码（`wx48db31d50e334801` + `lp.open.weixin.qq.com` + `music.login.LoginServer`）双通道；支持 `fcg_get_profile_homepage` 校验、`我喜欢`（置顶）+ 自建 + 收藏歌单（前 30 首截断 + 8 分钟内存缓存）、`music.recommend.TrackRelationServer` 每日推荐、`vkey.GetVkeyServer/CgiGetVkey` 直链解析（`RS01`/`F000`/`M800`/`M500`/`C400` 音质降级与 `RS02`/`O400`/`C200`/`if_trial` 30s 试听识别）。
  - **内核与面板集成**：`src/MainWindow.MusicAccount.cs`、`src/MainWindow.Playback.cs`、`src/MainWindow.Commands.cs` 与 `ui/js/views-music-account.js` 已按平台泛化支持 `"wy"` / `"tx"`；`ui/js/views-player.js` 展示「QQ 音乐直链」徽标。

### 3.5 §3.5 影视播放器栏目（🎬 第二优先 · 已完成 `/grill-me` 对齐，V1 开工前 `/plan`）

> 详细规格（架构、源 JSON 草案、规则语法、白名单执行点、代理/嗅探时序、数据表、ini 键、逐阶段验收判据）：
> [video-player-plan.md](video-player-plan.md)。本节只列拍板结论与阶段划分。

- **拍板结论（14 项）**：
  1. **源协议**：借鉴开源阅读（Legado）范式的专属「企鹅影视源 JSON」，支持单条/批量/粘贴/URL 订阅导入、分组、启停、测速、导出。
  2. **规则引擎**：JSONPath + 正则 + 轻量 HTML/CSS 选择器 + 内嵌 `@js:`/`<js>` 沙箱脚本（零第三方 npm 解析库）。
  3. **动态站兜底**：源标 `sniff: true` 时，由内核拉起隐藏 WebView2 拦截真实 `.m3u8/.mp4` 并带出 `Referer`/`Cookie`/`UA`，用完即毁。
  4. **沙箱隔离**：沿用 `lx.mjs` + `lx-host.mjs`（独立子进程 + `vm`，禁 `fs`/`process`/`require`/`fetch`，超时强杀重启）。
  5. **网络边界**：**纯严格静态白名单** `allowedHosts`（支持 `*.domain`，通配符不匹配私网 IP），覆盖规则请求、`@js:`、嗅探导航与子资源、媒体流代理（含 302）；越界即拦并明确提示被拦域名，不做一键放行弹窗。
  6. **播放内核**：WebView2 `<video>` + 静态内嵌单文件 `ui/vendor/hls.min.js` + Node 会话代理（m3u8 改写、防盗链请求头、DISCONTINUITY/规则去广告）+ 外部播放器（PotPlayer/MPV）兜底。
  7. **窗口形态**：面板内播 + 全屏 + 独立置顶小窗 + 一键投放到桌面壁纸层（关原壁纸层、默认主屏可选屏、其余屏释放省 GPU、退出恢复）。
  8. **节能暂停**：桌面投放沿用 `PauseOnFullscreen`（全屏游戏暂停），忽略 `PauseOnMaximized`（普通最大化不暂停）。
  9. **全栈联动**：播影视自动暂停音乐并收起桌面歌词；面板藏托盘时非小窗/非投放自动暂停释放解码；桌面投放同步挂入灵动岛 + 托盘 + 全局热键遥控。
  10. **核心观影**：发现分类、并发聚合搜索、详情多线路选集、换源同进度续播、播放历史进度记忆、追剧收藏、倍速、自动连播、画面比例、快捷键。
  11. **进阶特性**：m3u8 去插播广告、按剧片头片尾跳过、外挂字幕（源自带 + 本地 `.srt`/`.vtt`，字号/偏移）、弹幕；**不做离线下载/缓存**。
  12. **弹幕双通道**：优先源自带（受 `allowedHosts` 约束）+ 设置可选第三方接口（默认关闭，零隐式外连），桌面投放同步支持字幕与弹幕。
  13. **写源工具**：面板内置可视化源规则编辑器 + 分步调试日志器（高亮被拦域名）+ 接入现有 LLM 配置的 AI 辅助写/修源。
  14. **合规底线**：零内置第三方影视源，仅随包附带规范文档与 `example.com` 示例模板。
  15. **共享规则底座（影视 V1 建，阅读复用）**：`core/rule-engine.mjs`（JSONPath / 正则 / 轻量 CSS / `{{var}}` / `##替换##` / `||`）+ `core/rule-host.mjs`（子进程 `vm` 沙箱 + `pw.*` API）+ 统一 `allowedHosts` 校验 + 共享源管理/调试器/AI 写源；业务 Schema 分为 `penguin.video.source/1` 与 `penguin.book.source/1`。
  16. **侧边栏自定义**：壁纸 / 音乐 / 影视 / 阅读 / 桌面 / AI 工作台 6 个平级栏目，全部支持自定义显隐与排序（ini `nav_order` / `nav_hidden`，防呆至少保留 1 个可见栏目，左下角设置入口永不隐藏），收紧导航项垂直间距适配 680px 小窗。
- **分四阶段推进（每段独立验收，全部挂 `video_*` 开关，懒启动零开销）**：
  1. **V1 核心观影闭环**：共享规则底座（`rule-engine.mjs` + `rule-host.mjs`）+ 侧边栏 6 栏显隐与排序 + 严格白名单 + m3u8 代理/去广告 + `hls.js` + 「影视」栏目（发现/聚合搜索/详情选集/换源续播/历史收藏/基础播放控制）。
  2. **V2 解析与观影增强**：隐藏 WebView2 嗅探 + 外挂字幕 + 双通道弹幕 + 片头片尾跳过 + 外部播放器兜底。
  3. **V3 企鹅特色联动**：独立置顶小窗 + 桌面投放（关原壁纸/选屏/退出恢复）+ 音乐互斥 + 灵动岛/托盘/热键遥控。
  4. **V4 写源工作台**：源规则编辑器 + 分步调试日志 + AI 辅助生成/修复源 JSON。

### 3.6 §3.6 阅读栏目（📖 第三优先 · 已完成 `/grill-me` 对齐，R1 开工前 `/plan`）

> 详细规格（架构、企鹅书源 JSON 草案、Legado 转换映射表、本地格式解析、四种阅读形态、TTS 与音乐联动、数据表、ini 键、逐阶段验收判据）：
> [reader-plan.md](reader-plan.md)。本节只列拍板结论与阶段划分。

- **拍板结论**：
  1. **书源与共享底座**：直接复用影视 V1 建成的共享规则底座（`penguin.book.source/1`）+ Legado 常见书源自动导入转换器（JSON/CSS/正则类自动转；Rhino/`Jsoup`/`java.*`/`@XPath:` 等复杂规则标为「需改写」并可交 AI 改写）；零内置源。
  2. **内容覆盖**：网络文字小说 + 漫画图片源（条漫瀑布流 / 单双页翻页 / 缩放）；本地 TXT（BOM / UTF-8 / GBK 自动识别 + 智能分章）/ EPUB（零 npm 手写 ZIP 解包）/ Markdown / PDF（WebView2 原生查看）。
  3. **网络边界**：与影视共用纯严格静态 `allowedHosts` 白名单红线；Legado 转换器导入时自动提取 `bookSourceUrl` 主域与规则内静态域名预填入 `allowedHosts` 供确认；运行时全链路（抓章、漫画图床、302 跳转）越界即拦，不做弹窗放行。
  4. **四种阅读形态**：主面板/全屏 + 独立透明摸鱼浮窗（可调透明度/纯字悬浮/鼠标移开半透明）+ 顶部灵动岛单行微读 + 复用 §3.4C `widgets/` 宿主的桌面阅读小组件；预留全局老板键（Hotkeys 15–17）一键秒藏并停 TTS。
  5. **听书（TTS）与联动**：默认 Windows 本地离线语音（`System.Speech`，零外网）+ 可选自定义 HTTP TTS 接口（默认关，零隐式外连）；静默阅读不打扰音乐；开启听书时与影视互斥，音乐可选「暂停」或「压低当背景乐」，灵动岛同步朗读控制。
  6. **进阶取舍**：只做正文净化替换规则（可导 Legado `replaceRule` JSON）、一键换源同章智能匹配续读、章节文本缓存（仅缓文本，不缓漫画大图）；不做 WebDAV、划线批注导出、AI 阅读助手。
- **分四阶段推进（每段独立验收，全部挂 `reader_*` 开关，懒启动零开销）**：
  1. **R1 文字阅读闭环**：企鹅书源（复用底座）+ Legado 转换器 + 本地 TXT/EPUB/MD + 书架/发现/聚合搜索/目录排版翻页/进度 + 净化/换源/章节文本缓存。
  2. **R2 漫画、PDF 与听书**：漫画图源与条漫/单双页视图 + 本地 PDF + 离线/自定义 HTTP TTS + 音乐暂停/压低与影视互斥联动。
  3. **R3 摸鱼形态与桌面融合**：透明摸鱼浮窗 + 老板键 + 灵动岛单行微读与朗读控制 + `widgets/reader/` 桌面阅读小组件。
  4. **R4 写源工作台接入**：书源/漫画源接入共享源管理器与分步调试器 + Legado 复杂规则一键 AI 改写。

### 3.7 §3.7 插件化扩展：音游引擎 & 企鹅桌宠（📐 规格已定稿 · P1–P3 渐进交付）

> 详细规格（统一 `widget.json` `kind` 扩展、`window.penguinRhythm` 协议、`WH_KEYBOARD_LL` 按需钩子、四级自动生谱降级链、紧凑型桌宠动态穿透、SQLite 懒建表、热键 21–22 分配与 P1–P3 验收判据）：
> [rhythm-pet-plan.md](rhythm-pet-plan.md)。本节只列拍板结论与阶段划分。

- **拍板结论**：
  1. **统一入口，分形态宿主**：UI 全部收口在「桌面 → 组件」子页（不新增侧边栏或多余子标签），扩展 `widgets/<id>/widget.json` 的 `kind`（`widget` / `engine` / `pet`）分发至对应宿主，全部默认关闭（关闭即零进程、零钩子、零建表）。
  2. **音游引擎与玩法解耦**：`widgets/rhythm-engine/` 提供毫秒级时钟插值（游玩态升 60Hz）、四级自动生谱（自定义 `.pwrhythm.json` → `lyra.lyric.v1` → M22 `audio_analysis` → 实时频谱兜底）、按需 `WH_KEYBOARD_LL` 输入转发、SQLite 成绩存档与事件广播；具体玩法由声明 `capabilities: ["rhythm"]` 的交互壁纸 JS 自行实现。
  3. **游玩态防误触与全栈联动**：热键 `Alt+R`（ID `21`）或灵动岛显式进退游玩态，进入时按需隐藏桌面图标（不覆盖 §3.4A 收纳态）、暂停影视/听书并支持桌面抬升或独立全屏舞台窗切换。
  4. **企鹅伴侣桌宠**：`widgets/penguin-pet/` 采用紧凑型透明 Topmost 悬浮窗 + 动态命中区 `WS_EX_TRANSPARENT` 穿透（支持穿透锁定热键 ID `22`），实现拖拽轻抛重力、任务栏吸附、音乐律动、订阅 `PluginEventBus` 为音游 Perfect/Combo 加油打气；V1 采用 PNG 序列帧（抽象 `PetRenderer` 预留 Live2D），P3 复用现有 AI 工作台 LLM 通道短句对话并预留本地 `sfx`/阅读 `tts` 语音槽位。
  5. **技术栈与 Rust 边界**：主体严格沿用纯 C# 5 + 零 `npm install` + WebView2 Chromium 157；P1/P2 不绑定 Rust 构建链，P3 按需评估独立预构建 Rust WASM 节拍分析增强。
- **分三阶段推进（每段独立验收，默认关闭零开销）**：
  1. **P1 音游引擎底座与标杆 1**：`PluginEventBus` + `RhythmInputHook` + `RhythmEngine` + `core/rhythm.mjs` + 标杆壁纸 `wallpapers/音游-霓虹轨道/`（4K 下落轨道 + Offset 微调 + 成绩存档）。
  2. **P2 桌宠宿主与标杆 2**：`DesktopPetStore/Window/Host` + 企鹅序列帧状态机与物理交互 + 音游打气联动 + 标杆壁纸 `wallpapers/音游-歌词律动/`（逐字缩圈气泡）。
  3. **P3 AI 气泡对话与扩展**：`/v1/llm/pet-chat` 短句气泡 + `.pwrhythm.json` 与皮肤热导入 + 语音槽位（`sfx`/`tts`）+ Rust WASM 节拍分析增强评估。

---

## 4. 硬纪律与工程约束（不可推翻）

1. **C# 5 编译器红线**：只用系统 `csc.exe` 14.8（.NET 4.8），禁止 `$"…"`、`?.`、`out var`、元组、表达体成员、`using` 声明。
2. **零 `npm install` 底座**：`core/` 只用 Node 内置模块（含 `node:sqlite`），`ui/` 手写原生 HTML/CSS/JS。
3. **浏览器基线**：面板锁定 **WebView2 Chromium 157**；改前端前先查 `modern-web-guidance`（`motion` / `branded-select-styling` 等），保留必要特性检测但不背旧浏览器 polyfill。
4. **🚨 H31 无盾不起 exe**：任何脚本或命令启动部署副本 `E:\penguin-wall2\penguin-wall.exe` 前，必须挂 `tests/lib/ini.mjs` 挪盘盾；检查互斥进程在沙盒下用 PowerShell `Get-Process`（禁用 `tasklist` 防挂起），绝不强杀用户实例。
5. **密钥零泄露**：永不读取、打印或写入 `data\llm-keys.dat` / `ini.bak-*` 明文（核验仅做 `stat` 字节数）；测试临时密钥跑完必须确认还原。
6. **证据诚实原则**：未测项（多屏硬件、真电池、真网络长时）必须显式标注「未验证」；严禁放宽产品判据凑通过。
7. **功能可回滚与零污染**：重要新特性必配 `ini` 开关可整块退回旧行为；用户目录 `lx\`、`lyric\`、`video\`、`books\`、`data\` 与个人配置零残留。
8. **唯一获批的第三方前端文件**：`ui/vendor/hls.min.js`（锁定版本、Apache-2.0、附 LICENSE、零 npm），升级需单独评审；其余前端代码仍手写原生。
9. **影视/阅读网络红线**：一切出网（规则/`@js:`/嗅探/代理/弹幕/漫画图床/HTTP TTS）必须过所属源 `allowedHosts` 或用户显式填写的接口；私网/回环地址仅字面量写进白名单才放行，通配符不匹配私网 IP；软件零内置第三方影视源、书源与漫画源。
