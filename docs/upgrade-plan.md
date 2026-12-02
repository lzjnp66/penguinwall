# 企鹅壁纸 2 · 升级计划（v4.1）

> 本文档为 **v4.1 精简权威版**（2026-12-01 对齐 `d63dada` 整理）：清理已交付与重复段落，聚焦当前基线、未完待办与工程铁律。
> - 旧版 v3.x 原文归档：[docs/upgrade-plan-v3-archived.md](upgrade-plan-v3-archived.md)
> - 历史里程碑与验收记录：[PLAN.md](../PLAN.md) ｜ 架构决策与踩坑：[HANDOFF.md](../HANDOFF.md)

---

## 0. 当前基线（2026-12-01 · 最新提交 `d63dada`）

- **主干能力**：M0–M40 主干全部落地——桌面 `WorkerW` 底层渲染、视频双解码路 + `media-page` 出画修复（`3fc570b` / `6cbcca5`）、LX 沙箱音源、五平台搜索/歌单/排行榜、离线音频分析与自动风格（M22/M23）、情绪画像两段式生成（M29）、置顶歌词层（M30）、逐字歌词（网易云 `yrc` + 汽水 KRC + 酷狗官方两段式 KRC 解密 `d63dada`）、P1 歌词导出/`lyric_manual`/外部导入（`16857a8`）、P2 单曲音频下载与本地同目录歌词加载（`70ab976`）、M39 性能优化专项、M40 任务栏透明（含 C++/WinRT TAP `ab39a89`）与桌面图标整理、M38 面板 4 页重设计主体（`443db3c`：情绪色霓虹渐变 + 真透明 WCA 亚克力 + 同心圆角）。
- **自动化验收基线**：
  - 边车单测 `node --test core/test/*.test.mjs`：**177/177**
  - 编译部署 `cmd /c build.cmd`：`BUILD OK` → `DEPLOYED -> E:\penguin-wall2\penguin-wall.exe`
  - 挂盾回归：`tests/m39/run.mjs` **44/44**、`tests/m40/run.mjs` **39/39**
- **运行时锁定**：面板锁定 **WebView2 Chromium 157**（无框架、零 npm 构建链）；C# 5（`csc.exe` 14.8 / .NET Framework 4.8）；Node 内置模块底座（含 `node:sqlite`）。

---

## 1. 四阶段总路线

> 先夯实性能底盘 → 再做桌面整理与面板重塑 → 再补齐歌词体验与代码拆分 → 最后评估重型收纳盒。

| 阶段 | 模块 | 核心内容 | 回滚开关 | 状态 |
|---|---|---|---|---|
| **阶段 1** | **M39 · 性能优化专项** | WebView2 真挂起、歌词画布空闲零重绘、后台轮询与隐藏面板停推、逐屏遮挡与电源策略 | `webview_suspend=0` / `panel_suspend=0` / `battery_mode=off` | **✅ 已交付** |
| **阶段 2** | **M40 · 任务栏透明与桌面图标整理** | 非注入 WCA + WinRT TAP 任务栏透明/磨砂、双击/热键显隐图标、跨进程坐标快照与恢复 | `taskbar_mode=off` / `--no-taskbar` / `desktop_dblclick_hide=0` / `desktop_icons_hotkey=off` | **✅ 已交付** |
| **阶段 3 前半** | **M38 面板重设计 + P0–P2 + 酷狗 KRC** | 4 页情绪色霓虹面板、P0 壁纸卡死/误注歌词修复、P1 导出与 `lyric_manual`、P2 单曲下载、酷狗官方 KRC | `lyric_manual_io=0` / `download_enabled=0` / `lyric_kg_krc=0` / `lyric_qs=0` | **✅ 主体已交付** |
| **阶段 3 后半** | **歌词体验调优 + 面板去重拆分 + 易用性 + 音游评估** | §13.9 粒子线条可见度、§13.10 AI 成本治理与多版本保留、开机自启与 `#btnPause`/重复按键清理、文件拆分、壁纸库易用性、逐字时间轴转音游探索 | 模块独立开关 / `git revert` | **📋 待排期（当前待办）** |
| **阶段 4** | **独立桌面收纳盒** | 独立透明抽屉读写桌面文件夹（零 Explorer 注入），视日常体验决定是否立项 | 关闭即恢复原生桌面图标 | **🔍 远期评估** |

**架构底线**：模块化按需拉起、关闭即零开销（不开音乐不跑高频音频/歌词循环；不开任务栏美化/桌面整理不挂全局 `SetWinEventHook` 或额外窗口）。

---

## 2. 近期已交付模块速查（回滚开关与未验证边界）

| 模块 | 关键交付与提交 | 回滚开关 | 如实未验证边界（需真机/多屏环境） |
|---|---|---|---|
| **M39 性能专项** | WebView2 `TrySuspendAsync`、`lyric-layer.js`/`layer-template.js` 空闲停 rAF、`WantsParallax`/`Pointer.Detach` 停表、`GetSystemPowerStatus` 电源策略 | `webview_suspend=0`、`panel_suspend=0`、`battery_mode=off` | 真 Explorer 桌面 `WorkerW` 挂载态、物理多屏独立最大化遮挡、真实笔记本拔电源硬件触发 |
| **M40 桌面与任务栏** | `TaskbarStyle.cs` 非注入 WCA + TAP（`ab39a89`）、`DesktopIcons.cs` 显隐与坐标快照、`Hotkeys.cs` | `taskbar_mode=off`、`--no-taskbar`、`desktop_dblclick_hide=0`、`desktop_icons_hotkey=off`、`icon_layout_auto_restore=0` | 真桌面任务栏视觉与动态避让、真 `SysListView32` 显隐/双击/坐标恢复、物理多屏副屏任务栏 |
| **M38 面板重设计** | 4 页结构、情绪色驱动霓虹渐变（不固定紫粉、卡片保持零阴影）、真透明 WCA 亚克力、同心圆角（`443db3c`） | 保留既有 DOM 契约；待用户目检确认后单独清理 `ui_theme=v1` 残留 | 长期日常主观视觉目检 |
| **P0–P2 & 修复** | P0 看门狗+防误注歌词+汽水 `wordByWord`（`7dd3726`）、WorkerW 漂移双击修复（`00cf894`）、图片切壁纸走 `media-page`（`6cbcca5`）、P1 导出/`lyric_manual`/导入（`16857a8`）、P2 单曲下载与本地同名歌词（`70ab976`） | `lyric_manual_io=0`、`download_enabled=0` | — |
| **酷狗 KRC 逐字** | 洁净室独立重写 4 字节 `krc1` 头 + 16 字节 XOR + `zlib.inflateSync`；两段式接口 + `fmt=lrc` 自动降级 + `[language:]` 翻译（`d63dada`） | `lyric_kg_krc=0`（传 `--no-lyric-kg-krc`） | 真机联网播放酷狗榜单验证 `lyric: platform api hit for kg`、面板「酷狗逐字」与二次缓存 |

---

## 3. 当前未完待办（按建议优先级）

### 3.1 内测体验优化（歌词动画与壁纸库易用性）— ✅ 代码已实现（待打包实测交付）

1. **§13.9 粒子线条可见度调优（✅ 已实现）**：
   - `assets/lyric/layer-template.js`：预分配 16 枚背景星尘粒子池（M39 空闲停表）、底部 8 段频谱柱加高增亮并配 `1.5px` 暗对比外框 + 双层平滑音频波浪线、歌词下进度条加粗配暗底槽与渐变，兼顾亮/暗壁纸；
   - `assets/lyric/lyric-layer.js`：底部频谱柱同步提亮增高并配暗对比边框；
   - `assets/prompts/lyric-animation.md`：在保持 `version: animation-v3` 下新增亮/暗壁纸通用粒子线条可见度约束（线宽 ≥ `2–3.5px`、不透明度 `0.55–0.90`、暗对比描边/外晕、粒子 `2.5–5px`）。
2. **§13.10 AI 歌词动画成本治理与多版本保留（✅ 已实现）**：
   - **成本治理**：Pass 1/Pass 2 模型分档（`LlmProfile.MoodModel` / `llm_mood_model`）、`core/llm.mjs` 精简参考骨架 `compactReference`（默认开，`llm_compact_ref=0` 回退全文）、新增 `core/mood-template.mjs` + `/v1/llm/mood-template` 零 token 情绪参数化模板生成（`llm_mood_template_enabled=0` 回滚），并在面板实时显示单次消耗预估与上次实耗；
   - **多版本保留**：`src/LyricLibrary.cs` `GenerateFile()` 默认 `keepVersions=true`（`lyric_keep_versions=0` 回滚原地覆写），重新生成新建编号版本（如 `歌名 (2).js`）并切换绑定、`Bind()` 自动互斥解绑旧版，旧版完整保留在动画库供随时切回或手动移除。
3. **视频壁纸缩略图预览（✅ 已实现）**：`src/Thumbs.cs` 与 `src/Engine.cs` 复用本机 `ffmpeg` 后台异步抽帧缓存至 `data\thumbs\`（`video_thumbs=0` 回滚仅读伴生封面），无 `ffmpeg` 时静默占位不阻塞扫库。
4. **面板拖放导入（✅ 已实现）**：`src/MainWindow.cs`、`src/MainWindow.Usability.cs` 与 `ui/` 接入文件/文件夹拖放导入（经 WebView2 `postMessageWithAdditionalObjects` / `CoreWebView2File` 拿真实路径，`drag_drop_import=0` 回滚）。
5. **壁纸目录热加载（✅ 已实现）**：新增 `src/LibraryWatcher.cs` 接入 `FileSystemWatcher`（450ms 防抖合并、过滤临时文件、`library_watch=0` 回滚），当前壁纸修改/删除自动重载，退出或刷新目录完整释放 watcher。
6. **倍速播放与受控音量开关（✅ 已实现）**：
   - 倍速同步支持 Chromium `<video>`（`playbackRate`）与 WPF `MediaElement`（`SpeedRatio`），按壁纸持久化（`vpref_<hash>`）；
   - **受控音量（修订 `HANDOFF.md` D4）**：强制遵守四条保护规则——① **默认静音**；② **仅主屏出声**；③ **播音乐时自动静音壁纸**（音乐停/暂停后按开关恢复）；④ **锁屏/全屏/遮挡挂起同步静音**，配 `wallpaper_audio_enabled=0` 回滚开关（恢复全局 `--mute-audio`）。

### 3.2 面板按键去重与系统缺陷收尾 + 代码结构拆分（M38 遗留）

> **推进约定（用户明确要求）**：开工前建议先用 `/plan` 规划并配合 `/grill-me` 拷问对齐去重范围与入口归属，再动手改代码。

1. **面板重复功能按键清理与 `#btnPause` 语义分离（高优）**：
   - **重复按键去重**：当前面板存在不少功能按键在「设置页」与「前台项目页」重复出现的问题；结合 4 页结构统一梳理入口归属，移除重复控件，保持单一清晰的操作入口；
   - **`#btnPause` 语义分离**：`#btnPause` 触发 `Engine.SetPaused()` 会同时关壁纸渲染与暂停音乐，且在音乐页可见，与 `#mToggle`（音乐播放暂停）、`#btnMotion`（装饰动效暂停）混淆；改为 `#btnPause` 仅在「库」页可见，音乐页仅保留 `#mToggle` + `#btnMotion`，并增加 ini `pause_stops_music`（默认 `1`，`0` 时只停壁纸渲染）。
2. **开机自启开关三处缺陷（`Settings.AutostartEnabled` / `SetAutostart` / `Program.cs`）**：
   - **读状态说真话**：校验注册表路径 `File.Exists` 且与当前 `Assembly.GetEntryAssembly().Location` 一致，不符时在 UI 标为「配置失效」并提供一键重写修复；
   - **写结果说真话**：`SetAutostart()` 返回 `bool`，`MainWindow.cs` 按真实结果 Toast（禁止写失败仍报「已设为开机自启」）；
   - **撞单实例静默退出**：带 `--tray`（或新增 `--silent-if-running`）撞 `Mutex` 时静默 `return 0`，不再弹出模态 MessageBox 卡死进程。
3. **代码结构拆分与增量推送**：
   - 合并清洗 `ui/style.css`（消除旧规则与覆盖层冗余）；
   - `src/MainWindow.cs` 借 C# 5 `partial class` 按域拆分，`ui/app.js` 借 `MainWindow.Flatten()` 拆分并维持既有 DOM 选择器契约（`m18`/`m26`/`m34`/`m35`）与零 npm 构建链；
   - `SendState()` 按域增量拆包；
   - **带门禁收尾**：用户目检确认后单独 commit 清理 `ui_theme=v1` 残留。

### 3.3 音游模式探索（原 P3 逐词打拍转型）

> **推进约定（用户明确要求）**：立项设计前先用 `/plan` 与 `/grill-me` 拷问对齐具体玩法、判定方式与入口形态，再进入开发。

- **转型背景**：目前网易云 `yrc`、酷狗官方 `krc`（`d63dada`）与汽水 `qs` 已覆盖主流逐字歌词，不再额外开发面向手动制词的「轻量逐词打拍编辑器」，考虑将原 P3 方向**转为音游玩法**。
- **可复用底座**：现有 `lyra.lyric.v1` 逐字时间轴、`src/Music.cs` 高精度时钟、M22 `audio_analysis` 节拍/频段数据，以及 P2 本地低延迟音频。
- **待立项设计**：具体判定/按键交互、谱面生成（基于逐字字时或音频节拍）与独立入口形式（待代码拆分后评估设计，保持可开关、关闭即零开销）。

---

## 4. 硬纪律与工程约束（不可推翻）

1. **C# 5 编译器红线**：只用系统 `csc.exe` 14.8（.NET 4.8），禁止 `$"…"`、`?.`、`out var`、元组、表达体成员、`using` 声明。
2. **零 `npm install` 底座**：`core/` 只用 Node 内置模块（含 `node:sqlite`），`ui/` 手写原生 HTML/CSS/JS。
3. **浏览器基线**：面板锁定 **WebView2 Chromium 157**；改前端前先查 `modern-web-guidance`（`motion` / `branded-select-styling` 等），保留必要特性检测但不背旧浏览器 polyfill。
4. **🚨 H31 无盾不起 exe**：任何脚本或命令启动部署副本 `E:\penguin-wall2\penguin-wall.exe` 前，必须挂 `tests/lib/ini.mjs` 挪盘盾；检查互斥进程在沙盒下用 PowerShell `Get-Process`（禁用 `tasklist` 防挂起），绝不强杀用户实例。
5. **密钥零泄露**：永不读取、打印或写入 `data\llm-keys.dat` / `ini.bak-*` 明文（核验仅做 `stat` 字节数）；测试临时密钥跑完必须确认还原。
6. **证据诚实原则**：未测项（多屏硬件、真电池、真网络长时）必须显式标注「未验证」；严禁放宽产品判据凑通过。
7. **功能可回滚与零污染**：重要新特性必配 `ini` 开关可整块退回旧行为；用户目录 `lx\`、`lyric\`、`data\` 与个人配置零残留。
