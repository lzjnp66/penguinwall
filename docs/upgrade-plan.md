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
| **阶段 3 后半** | **歌词补齐 + 结构拆分 + 易用性** | §13.8 无词兜底、§13.4 鼓点对齐、§13.7/13.9/13.10 歌词体验、开机自启与 `#btnPause` 语义修复、文件拆分、P3 打拍、壁纸库易用性 | 模块独立开关 / `git revert` | **📋 待排期（当前待办）** |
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

### 3.1 歌词体验补齐（§13.8 / §13.4 / §13.7 / §13.9 / §13.10）

1. **§13.8 无词歌曲兜底（高优）**：
   - `core/lyric-api.mjs` 补齐酷我等平台接口兜底；
   - 跨平台按「歌名 + 歌手 + ±5s 时长闸门」搜寻兜底（优先命中网易云可顺带拿 `yrc` 与翻译），无词写短周期负缓存；
   - 正在播放页增加 `±0.5s` `offsetMs` 快捷微调（注：手动导入 `.lrc/.yrc` 与 `lyric_manual` 已于 P1 `16857a8` 交付）。
2. **§13.4 鼓点节拍精准对齐**：
   - 先用已知节拍合成音轨实测「音频时间戳 → 下发 beat → 画面脉冲峰值」端到端偏移（先量后定阈值）；
   - 改造渲染侧非对称包络（Fast Attack 15–30ms / Slow Release 180–300ms）、分析侧多频段 Spectral Flux、内核实测校准 `audioLeadMs` 提前量。
3. **§13.7 非逐字增强**：
   - 优化 `core/qs-lyric.mjs` 行序/时间窗口匹配与整首对齐率门槛；按需调研 AMLL 等静态逐字库；
   - 为 `wordByWord=false` 歌曲设计行级质感动效（换行缓动与真实鼓点呼吸）。
4. **§13.9 粒子线条可见度调优（内测反馈）**：
   - 针对 `assets/lyric/layer-template.js` 与 AI 生成渲染器提示词，调优粒子与线条的线宽、透明度、对比度及音频驱动增益，确保在常见亮/暗壁纸下清晰可辨且不喧宾夺主。
5. **§13.10 AI 歌词动画成本治理与多版本保留（内测反馈）**：
   - **成本治理**：Pass 1/Pass 2 模型分档或轻量档、精简参考提示词上下文、优先「情绪画像驱动参数化模板（零 token）」按需再调 AI 定制，并在面板显示单次消耗预估；
   - **多版本保留**：修改 `src/LyricLibrary.cs` `GenerateFile()`（L506–550）原地覆写策略，改为自动编号新建版本（如 `歌名 (2).js`）并切换绑定，旧版完整保留在动画库供切回或手动删除。

### 3.2 面板与系统缺陷收尾 + 代码结构拆分（M38 遗留）

1. **顶栏 `#btnPause` 语义分离（高优）**：
   - 现状 `#btnPause` 触发 `Engine.SetPaused()` 会同时关壁纸渲染与暂停音乐，且在音乐页可见，与 `#mToggle`（音乐播放暂停）、`#btnMotion`（装饰动效暂停）混淆；
   - 修复：`#btnPause` 仅在「库」页可见，音乐页仅保留 `#mToggle` + `#btnMotion`；增加 ini `pause_stops_music`（默认 `1`，`0` 时只停壁纸渲染）。
2. **开机自启开关三处缺陷（`Settings.AutostartEnabled` / `SetAutostart` / `Program.cs`）**：
   - **读状态说真话**：校验注册表路径 `File.Exists` 且与当前 `Assembly.GetEntryAssembly().Location` 一致，不符时在 UI 标为「配置失效」并提供一键重写修复；
   - **写结果说真话**：`SetAutostart()` 返回 `bool`，`MainWindow.cs` 按真实结果 Toast（禁止写失败仍报「已设为开机自启」）；
   - **撞单实例静默退出**：带 `--tray`（或新增 `--silent-if-running`）撞 `Mutex` 时静默 `return 0`，不再弹出模态 MessageBox 卡死进程。
3. **代码结构拆分与增量推送**：
   - 合并清洗 `ui/style.css`（消除旧规则与覆盖层冗余）；
   - `src/MainWindow.cs` 借 C# 5 `partial class` 按域拆分，`ui/app.js` 借 `MainWindow.Flatten()` 拆分并维持既有 DOM 选择器契约（`m18`/`m26`/`m34`/`m35`）与零 npm 构建链；
   - `SendState()` 按域增量拆包；
   - **带门禁收尾**：用户目检确认后单独 commit 清理 `ui_theme=v1` 残留。

### 3.3 P3 内置轻量逐词打拍界面（待代码拆分后）

- **前提**：待 `MainWindow.cs` / `ui/app.js` 拆分后作为独立模块（`ui/lyric-tap.js` + `MainWindow.LyricTap.cs`）开发；底层 `lyric_manual` 物理隔离（P1）与本地音频零卡顿音源（P2）已就绪。
- **形态**：轻量逐行跟唱打拍工作台（中英智能切词、行前 1.5s 起播、`0.75x/0.5x` 慢速、`Space` 点按/长按打拍、`Backspace` 撤销、`R` 重打、实时扫光预览、保存即调用 `POST /v1/lyric/manual`）。
- **已知技术坑**：`ui/app.js` `interpPos()` 需乘以 `speedRatio`（防变速锯齿误差）；打拍模式优先使用本地/已下载文件。

### 3.4 壁纸库易用性与壁纸播放控制（内测反馈）

1. **视频壁纸缩略图预览**：补齐 `src/Library.cs` / `src/Thumbs.cs` 裸视频无封面缺口，复用本机 `ffmpeg` 异步抽帧缓存至 `data\`（无 `ffmpeg` 时静默占位不阻塞扫库）。
2. **面板拖放导入**：`src/MainWindow.cs` 与 `ui/` 接入文件/文件夹拖放导入（经 WebView2 `AdditionalObjects`/`CoreWebView2File` 拿真实路径）。
3. **壁纸目录热加载**：`src/Library.cs` / `Engine.cs` 接入 `FileSystemWatcher`（防抖合并、忽略临时文件），退出或移除目录时完整释放 watcher。
4. **倍速播放与受控音量开关**：
   - 倍速同步支持 `<video>`（`playbackRate`）与 WPF `MediaElement`（`SpeedRatio`），按壁纸持久化；
   - **受控音量（修订 `HANDOFF.md` D4）**：强制遵守四条保护规则——① **默认静音**；② **仅主屏出声**；③ **播音乐时自动静音壁纸**（音乐停/暂停后按开关恢复）；④ **锁屏/全屏/遮挡挂起同步静音**，配 ini 回滚开关。

---

## 4. 硬纪律与工程约束（不可推翻）

1. **C# 5 编译器红线**：只用系统 `csc.exe` 14.8（.NET 4.8），禁止 `$"…"`、`?.`、`out var`、元组、表达体成员、`using` 声明。
2. **零 `npm install` 底座**：`core/` 只用 Node 内置模块（含 `node:sqlite`），`ui/` 手写原生 HTML/CSS/JS。
3. **浏览器基线**：面板锁定 **WebView2 Chromium 157**；改前端前先查 `modern-web-guidance`（`motion` / `branded-select-styling` 等），保留必要特性检测但不背旧浏览器 polyfill。
4. **🚨 H31 无盾不起 exe**：任何脚本或命令启动部署副本 `E:\penguin-wall2\penguin-wall.exe` 前，必须挂 `tests/lib/ini.mjs` 挪盘盾；检查互斥进程在沙盒下用 PowerShell `Get-Process`（禁用 `tasklist` 防挂起），绝不强杀用户实例。
5. **密钥零泄露**：永不读取、打印或写入 `data\llm-keys.dat` / `ini.bak-*` 明文（核验仅做 `stat` 字节数）；测试临时密钥跑完必须确认还原。
6. **证据诚实原则**：未测项（多屏硬件、真电池、真网络长时）必须显式标注「未验证」；严禁放宽产品判据凑通过。
7. **功能可回滚与零污染**：重要新特性必配 `ini` 开关可整块退回旧行为；用户目录 `lx\`、`lyric\`、`data\` 与个人配置零残留。
