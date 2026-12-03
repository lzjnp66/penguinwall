# 企鹅壁纸 2 · 升级计划（v4.6）

> 本文档为 **v4.6 权威路线图**（2026-12-03 对齐 `dae7fad`）：明确当前基线与 **§3.4 桌面美化与图标整理深化（经 `/grill-me` + `/plan` 对齐）** 的三段实施顺序。
> - **缺陷追踪已分离**：软件 Bug 统一登记在 [bugs.md](bugs.md)，不再混入新功能升级计划。
> - 历史归档已收敛至 Git 历史（需回溯原文可用 `git show d3ff486:docs/upgrade-plan-v3-archived.md` / `git show d3ff486:docs/plan-v3-archived.md` / `git show d3ff486:docs/M25-plan.md`）。
> - 历史里程碑与验收台账：[PLAN.md](../PLAN.md) ｜ 架构决策与踩坑：[HANDOFF.md](../HANDOFF.md)

---

## 0. 当前基线（2026-12-03 · 最新提交 `dae7fad`）

- **主干能力**：M0–M40 主干全部落地——桌面 `WorkerW` 底层渲染、视频双解码路 + `media-page` 出画修复（`6cbcca5`）、LX 沙箱音源（本地 + 在线 URL 导入）、五平台搜索/歌单/排行榜、离线音频分析与自动风格（M22/M23）、情绪画像两段式生成（M29）、置顶歌词层（M30）、逐字歌词（网易云 `yrc` + 汽水 KRC + 酷狗官方 KRC 解密 `d63dada` + QQ/酷我平台兜底）、P1 导出/`lyric_manual`、P2 单曲下载与本地同名歌词（`70ab976`）、M39 性能专项、M40 任务栏透明与桌面图标整理、M38 4 页透明霓虹面板（`443db3c`）、**§3.1 内测体验优化**（`bb31321`）、**§3.2 阶段 A–D**（`d3ff486`～`2cf9ce5`）、**§3.3 透明相框底板与真机修复**（`1f287dc`、`47ed749`、`5f37dca`）、**§3.4 前置修复与相框霓虹光雾**（`7768b69`：修复桌面横向残影与面板外框/圆角细节，新增 `panel_bg_mode=neon` 霓虹光雾流动模式；`dae7fad`：强制画布 100% 尺寸与 AI 歌词字号上限/安全边距防裁切）。
- **自动化验收基线**：
  - 边车单测 `node --test --test-timeout=15000 core/test/*.test.mjs`：**211/211**（含 `s34-ghosting-and-neon-frame.test.mjs`）
  - 编译部署 `cmd /c build.cmd`：`BUILD OK` → `DEPLOYED -> E:\penguin-wall2\penguin-wall.exe`
  - 挂盾回归：`tests/m39/run.mjs` **44/44**、`tests/m40/run.mjs` **46/46**
- **运行时锁定**：面板锁定 **WebView2 Chromium 157**（无框架、零 npm 构建链）；C# 5（`csc.exe` 14.8 / .NET Framework 4.8）；Node 内置模块底座（含 `node:sqlite`）。

---

## 1. 总路线与当前推进顺序

> 阶段 A–D 与 §3.3 已完成 → `7768b69` / `dae7fad` 完成横向残影修复、面板 UI 细节打磨、霓虹光雾流动与 AI 歌词字号/画布防裁切 → **§3.4 桌面美化与图标整理深化（分 3.4A → 3.4B → 3.4C 三段推进）** → **§3.5 插件化扩展（音游模式 & 桌宠，后续插件形式推进）**。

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
| **§3.4** | **桌面美化与图标整理深化** | 在 M40 简略版基础上深化桌面美化与图标整理能力（开工前先 `/grill-me` + `/plan`） | 独立开关 | **📋 下一项优先** |
| **§3.5** | **插件化扩展：音游模式 & 桌宠** | 将音游模式（原逐字时间轴打拍）与新点子「桌宠」作为插件化模块后续推进（立项前先 `/grill-me` + `/plan`） | 插件开关（关闭即零开销） | **🔍 后续规划** |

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

### 3.4 §3.4 桌面美化与图标整理深化（下一项优先 · 已完成 `/grill-me` 与 `/plan` 对齐）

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

### 3.5 §3.5 插件化扩展：音游模式 & 桌宠（后续规划）

> **推进约定**：后续将「音游模式」（原逐词打拍转型）与「桌宠」（用户新点子）作为**插件**形态接入；立项设计前先用 `/grill-me` 与 `/plan` 对齐插件机制、玩法、判定方式与入口形态。

- **音游模式**：基于现有 `lyra.lyric.v1` 逐字时间轴、`src/Music.cs` 高精度时钟、M22 `audio_analysis` 节拍数据与 P2 本地音频，评估可开关、关闭即零开销的轻量音游插件。
- **桌宠**：作为独立插件形态后续立项设计，保持未开启时零资源开销。

---

## 4. 硬纪律与工程约束（不可推翻）

1. **C# 5 编译器红线**：只用系统 `csc.exe` 14.8（.NET 4.8），禁止 `$"…"`、`?.`、`out var`、元组、表达体成员、`using` 声明。
2. **零 `npm install` 底座**：`core/` 只用 Node 内置模块（含 `node:sqlite`），`ui/` 手写原生 HTML/CSS/JS。
3. **浏览器基线**：面板锁定 **WebView2 Chromium 157**；改前端前先查 `modern-web-guidance`（`motion` / `branded-select-styling` 等），保留必要特性检测但不背旧浏览器 polyfill。
4. **🚨 H31 无盾不起 exe**：任何脚本或命令启动部署副本 `E:\penguin-wall2\penguin-wall.exe` 前，必须挂 `tests/lib/ini.mjs` 挪盘盾；检查互斥进程在沙盒下用 PowerShell `Get-Process`（禁用 `tasklist` 防挂起），绝不强杀用户实例。
5. **密钥零泄露**：永不读取、打印或写入 `data\llm-keys.dat` / `ini.bak-*` 明文（核验仅做 `stat` 字节数）；测试临时密钥跑完必须确认还原。
6. **证据诚实原则**：未测项（多屏硬件、真电池、真网络长时）必须显式标注「未验证」；严禁放宽产品判据凑通过。
7. **功能可回滚与零污染**：重要新特性必配 `ini` 开关可整块退回旧行为；用户目录 `lx\`、`lyric\`、`data\` 与个人配置零残留。
