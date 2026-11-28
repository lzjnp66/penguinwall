# 企鹅壁纸 2 · 升级计划（v4.0）

> 本文档为 **v4.0 精简权威版**（2026-11-28 整理）：聚焦当前基线、四阶段总路线、未完待办与工程铁律。
> - 旧版 **v3.18 原文**已逐字归档至 [docs/upgrade-plan-v3-archived.md](upgrade-plan-v3-archived.md)（含 v3.x 历史口径、§0.4 Magpie 连接档案与完整过程记录）。
> - 已交付里程碑的真实断言数、日志路径与回归记录见 [PLAN.md](../PLAN.md)。
> - 架构原因、踩坑与约束清单见 [HANDOFF.md](../HANDOFF.md)。

---

## 0. 当前基线（v1.2.2 · 2026-11-28）

- **主干版本**：M0–M37 与 M39 主干能力已落地（桌面 `WorkerW` 底层渲染、视频双解码路 + 原因卡、LX 沙箱音源、五平台搜索/歌单/排行榜、M22 离线音频分析、M23 自动风格、M24 外置提示词 + 重试、M29 情绪画像两段式生成、M20 动画缩略图、M30 置顶歌词层、M34 原生选择器与动效无障碍、M35 v2 视觉 token、M36 歌词阴影、M37 逐字歌词 + 汽水 KRC、M39 性能优化专项：WebView2 真挂起/画布空闲零重绘/后台轮询停推/逐屏遮挡与电池策略）。
- **单测基线**：`node --test core/test/` **148/148**；`cmd /c build.cmd` → `BUILD OK` + `DEPLOYED -> E:\penguin-wall2\penguin-wall.exe`。
- **面板运行时**：锁定 **WebView2 Chromium 157**，无框架、零 npm 构建链；C# 5（系统 `csc.exe` 14.8 / .NET Framework 4.8）。
- **下一执行项**：**阶段 2 · M40（任务栏透明与桌面图标整理）**。

---

## 1. 四阶段总路线（已拍板执行顺序）

> 先夯实性能底盘 → 再做轻量桌面整理与美化 → 再补齐歌词体验与面板结构 → 最后评估重型收纳盒。

| 阶段 | 模块 | 范围摘要 | 回滚开关 | 状态 |
|---|---|---|---|---|
| **阶段 1** | **M39 · 性能优化专项** | WebView2 真挂起 + 歌词画布空闲零重绘 + 后台轮询与隐藏面板停推 + 逐屏遮挡与电池/省电策略 + 量化验收 | `webview_suspend=0` / `panel_suspend=0` / `battery_mode=off` | **✅ 已交付（2026-11-28）** |
| **阶段 2** | **M40 · 任务栏透明与桌面图标整理** | 非注入 `SetWindowCompositionAttribute` 任务栏透明/磨砂 + 双击/热键显隐桌面图标 + 图标位置快照与恢复 | 退出自动还原 + 独立 ini 开关 | 📋 待排期（下一项） |
| **阶段 3** | **歌词体验补齐 + M38 面板整理** | §13.8 无词歌曲兜底 → §13.4 鼓点对齐 → §13.7 非逐字增强；`MainWindow.cs`/`ui/app.js`/`style.css` 拆分与界面精修（删 `ui_theme=v1` 须用户目检确认） | 模块独立开关 / `git revert` | 📋 待排期 |
| **阶段 4** | **独立桌面收纳盒（远期评估）** | 若轻整理仍不够，独立透明抽屉读写桌面文件夹（零 Explorer 注入）；需先评估日常体验再决定是否立项 | 关闭即恢复原生桌面图标 | 🔍 待评估 |

**架构底线**：模块化按需拉起、关闭即零开销（不开音乐不依赖高频音频/歌词循环；不开任务栏美化/桌面整理不挂全局 `SetWinEventHook` 或额外窗口）。

---

## 2. 阶段 1 · M39 · 性能优化专项（✅ 2026-11-28 已交付）

### 2.1 背景与真实瓶颈

1. **WebView2 `Suspend()` 未停掉 Chromium 渲染**：`WebWallpaper`（`src/Sources.cs`）带 `--disable-backgrounding-occluded-windows --disable-renderer-backgrounding --disable-background-timer-throttling`，仅设 `Visibility.Collapsed` 不会停掉网页 rAF / WebGL / `<video>` 解码。
2. **歌词 Canvas 空转重绘**：`assets/lyric/lyric-layer.js` 与 `layer-template.js` 无论是否有歌词、是否处于暂停收敛态，都在 60–144Hz 连续 `requestAnimationFrame` 全屏 `clearRect`。
3. **后台无效轮询与隐藏面板推送**：
   - `Engine._cursor`（50ms）调用的 `WallpaperSource.SetParallax` 在当前全仓均为空虚方法，属于空转；
   - `Pointer._timer`（40ms）在 `_feeds.Count == 0` 时从未 `Stop()`；
   - `MainWindow` 收进托盘或最小化后，`_musicTimer`（250ms `musicTick`）与 `SendState`/`SendStatus` 仍持续向隐藏 WebView2 推送。
4. **多屏遮挡与电源策略**：`PauseOnMaximized` 仅做全局一刀切判断，缺按屏独立遮挡控制；缺电池/省电模式自动降载策略。

### 2.2 改造内容

1. **WebView2 真挂起（`Sources.cs` / `MainWindow.cs` / `LyricOverlay.cs`）**：
   - `WebWallpaper.Suspend()`：`Visibility.Collapsed` + `Pointer.Detach` +（当 `MediaPage`）暂停 `<video>` + `MemoryUsageTargetLevel = Low` + `await CoreWebView2.TrySuspendAsync()`（带代际计数器 `_suspendGen` 防快速 Suspend→Resume 竞态）；`Resume()` 立即 `Resume()`、`MemoryUsageTargetLevel = Normal`、恢复 `<video>` 并补推脏状态/时钟。
   - `MainWindow` 收进托盘或最小化：仅在**非自动化测试模式**（无 `--eval-file` / `--ui-shot` / `--shot`）下进入休眠，停 `_musicTimer`、将状态推送合并为脏标记（保留 `MusicStateChanged` 事件使托盘标题保持最新），2 秒宽限后挂起面板 `CoreWebView2`；`Raise()` / 恢复显示时立即唤醒并补推。
   - `LyricOverlay`（遵循 M30 规则：**绝不 Collapse `_view.Visibility`**）：隐藏时发一帧 `playing=false` 时钟使画布停转、停推 30Hz 时钟并将内存目标设为 `Low`；重现时恢复并补推最新文档与时钟。
2. **歌词层空闲零重绘（`lyric-layer.js` / `layer-template.js`）**：
   - 按需 `scheduleDraw()` 取代无条件自旋 `requestAnimationFrame`：`!doc` 时清屏一次即停循环；`!clock.playing` 且平滑能量/频带收敛（及模板换行动画结束）后停掉 rAF，忽略重复相同暂停帧。
   - 状态变化（`setDoc`、seek/恢复播放、窗口 `resize`、`prefers-reduced-motion` `change` 事件）立即唤醒，确保遵循 `modern-web-guidance`（`motion` 规则：关动画时重绘终态，不残留半透明中间帧）。
   - 保持 `penguin.lyric/1` 契约，只读附加 `window.penguinLyric.idleStats()` 返回 `{ raf, draws }`。
3. **后台轮询与推送治理（`Pointer.cs` / `Surface.cs` / `Engine.cs`）**：
   - `Pointer.Detach` 在 `_feeds.Count == 0` 时停掉 40ms `_timer`，有订阅时再启。
   - `WallpaperSource` 新增虚属性 `WantsParallax`（默认 `false`），`Engine._cursor` 仅在 `!_suspended` 且存在需视差表面时启动。
4. **逐屏遮挡与电池/省电策略（`Interop.cs` / `Engine.cs` / `Options.cs`）**：
   - `PauseOnMaximized` 升级为逐屏判定（每块 `Surface` 独立评估是否被前景最大化窗口覆盖 ≥92%）。
   - `Interop.cs` 接入 `GetSystemPowerStatus`；支持 ini `battery_mode`：
     - `saver`（默认）：仅系统开启「省电模式」（`SystemStatusFlag & 1`）时自动暂停；
     - `battery`：未插电用电池（`ACLineStatus == 0`）即自动暂停；
     - `off`：关闭电源策略。
     - 提供测试辅助 `--simulate-power <saver|battery|ac>` 验证策略分支。

### 2.3 回滚开关与验收结果（2026-11-28）

- **回滚开关**（`penguin-wall.ini`）：`webview_suspend=0`（跳过 `TrySuspendAsync` 与内存降级）、`panel_suspend=0`（面板隐藏不停推不挂起）、`battery_mode=off`（关闭电源自动暂停）。
- **已验证结果**（`tests/m39/run.mjs` 首跑 `38/44` 修 H36 `Controller.IsVisible` 等问题后重跑 **ALL PASS 44/44**，`tests/m39/out/acceptance-run-m39-r2.log`）：
  - Headless Edge CDP（`12/12`）实证内置与模板两套渲染器「暂停收敛后 rAF 停止、1 秒 30Hz 重复时钟 **0 次重绘**（`builtin 76->76` / `template 78->78`）、paused seek 唤醒、无词静态 **0 次重绘**（`ink=0`）、`prefers-reduced-motion` 切换即刻唤醒重绘终态」；
  - 挪盘盾真 exe（`9/9`）实证 `web: suspended (trySuspend=True)`、`ui: panel dormant (musicTick & pushes paused)`、`ui: panel suspended (trySuspend=True)`、`cursor: timer idle`、`pointer: timer stopped (no active feeds)`、13 进程 WorkingSet（active `772.8 MB` → `--paused` `669.7 MB` / `--tray` `691.5 MB`）、`webview_suspend=0`/`panel_suspend=0` 回滚、`battery_mode` 三档与非法值 warn；
  - 回归与现场：`core/test/` **148/148**、`m30 --dry` PASS、`m16b` **43/43**、`m22/run-c3` **39/40**（Z1 332B vs 硬编码 284B）、`m34` **82/87**（`Progman=0` / 332B / baseline ini）、`m28` **12/42**（`Progman=0`）；用户资产零污染。
- **如实未验证**：① 真 Explorer 桌面 `WorkerW` `SetParent` 挂载态（当前运行环境 `WinSta0\exebox` 无 `Progman=0`，改走 `--test-surface`）；② 物理多屏独立最大化遮挡；③ 真实笔记本拔电源硬件触发（策略已通过 `--simulate-power` 验证）。

---

## 3. 阶段 2 · M40 · 任务栏透明与桌面图标整理（待排期）

### 3.1 任务栏透明与美化

- **非注入 Win32 方案**：通过 `SetWindowCompositionAttribute(WCA_ACCENT_POLICY)` 作用于 `Shell_TrayWnd` 与 `Shell_SecondaryTrayWnd`，**严禁 DLL 注入 Explorer**，关闭功能或退出程序即一键还原系统默认。
- **Win11 状态守护**：针对 Win11 XAML 任务栏反复刷回底色的问题，做基于窗口状态的轻量切换（桌面态透明 → 前景最大化窗口/开始菜单切亚克力或默认），复用 `Engine` 窗口状态能力（按需使用 `SetWinEventHook`）。
- **差异化联动（可选开关）**：支持将 M29 歌曲情绪色或当前壁纸主色微染色到任务栏亚克力。

### 3.2 桌面图标轻整理（严禁注入桌面图标列表进程）

- **明确排除路线**：不做 Fences / 传统桌面整理器式的跨进程 Hook/注入 `explorer.exe` `SysListView32`。
- **M40 核心交付**：复用 `DesktopHost` 已定位的 `SHELLDLL_DefView` → `SysListView32`：
  1. 双击桌面空白处 / 全局热键一键显隐桌面图标；
  2. 分辨率或显示器拓扑变化后的一键备份/恢复图标坐标快照（`LVM_GETITEMPOSITION` / `LVM_SETITEMPOSITION`）。

---

## 4. 阶段 3 前半 · 歌词体验剩余项（待排期）

> **§13.5 / §13.6 已于 2026-11-26 交付**：网易云 yrc 逐字 + 汽水 KRC 逐字增强（`lyric_qs=0` 默认关）+ 非逐字整行点亮。以下为剩余未做项：

1. **§13.8 无词歌曲兜底（优先）**：
   - `core/lyric-api.mjs` 补齐酷我等平台接口兜底；
   - 跨平台按「歌名 + 歌手 + ±5s 时长闸门」搜寻兜底（优先命中网易云可顺带拿 `yrc` 逐字与翻译）；无词写入短周期负缓存；
   - 允许用户手动导入/粘贴 LRC 并存为 `wordSync: 'manual'`，正在播放页提供 `±0.5s` `offsetMs` 快捷微调。
2. **§13.4 鼓点节拍精准对齐**：
   - 先造已知节拍合成音轨实测「音频时间戳 → 下发 beat → 画面脉冲峰值」端到端偏移（先量后定阈值，不拍脑袋）；
   - 再改渲染侧非对称包络（Fast Attack 15–30ms / Slow Release 180–300ms）、分析侧多频段 Spectral Flux、内核实测校准 `audioLeadMs` 提前量。
3. **§13.7 非逐字增强与外部逐字源**：
   - 优化 `core/qs-lyric.mjs` 行序/时间窗口匹配与整首对齐率门槛；按需调研 AMLL 等公开静态逐字库；
   - 为 `wordByWord=false` 歌曲设计专用的行级质感动效（换行缓动与真实鼓点呼吸）。
4. **§13.9 其他歌词体验（低优先级）**：置顶歌词层是否复用 `assets/lyric/shadow.js` 可读性阴影（保持开关独立）。

---

## 5. 阶段 3 后半 · M38 · 面板视觉与结构整理（待排期）

> 基于 2026-11-27 实图与源码审阅结论（参见会话交互概念稿与 `docs/ui-tokens-v2.md`）：

### 5.1 视觉与交互整理

1. **去“盒子套盒子”**：音乐页收拢为「顶部搜索与平台 → 单张可切换发现条（榜单/歌单/导入） → 7:5 主列表 + 右侧歌词情绪控制卡」；动画库改为画廊优先（16:9 大预览舞台 + 情绪色板与分段强度在前，SHA256/契约放折叠 `<details>`）。
2. **克制材质与情绪氛围顶光**：坚持卡片零阴影（`box-shadow: none`）+ 中性墨阶，增加 1px 顶部微高光与主区左上角 ~5%–9% 歌曲情绪顶光；状态色（`--ok` 柔和翠绿）与情绪色彻底解耦，清掉 `ui/app.js` 遗留薄荷绿内联样式与空 `tagf` 胶囊。
3. **控件语义分离 + 迷你播放栏**：壁纸轮换控制仅放「库」页；全局底部新增 ~56px 迷你播放栏（切歌 / 进度丝带 / 桌面歌词与置顶开关，进「正在播放」页自动隐藏）；「正在播放」双栏沉浸化；设置页全宽化（去右侧壁纸预览）+ 库页占位图标改矢量纹理 + 网页壁纸事实文案纠偏。
4. **🚧 带门禁收尾**：**用户目检认可 v2 后**再单独 commit 删掉 `ui_theme=v1` 旧皮及分支代码，不可自行跳过门禁。

### 5.2 代码结构与推送治理

1. **合并清洗 `ui/style.css`**（消除旧 v1 规则与 `:root` 覆盖层并存导致的冗余，瘦身 ~40%）。
2. **拆分巨型单文件**：`src/MainWindow.cs` 借 C# 5 `partial class` 按域拆成多个 `.cs` 文件；`ui/app.js` 借 `MainWindow.Flatten()` 拆为清晰模块 + 设置页声明式字段表（保持零 npm 构建链与既有 `m18`/`m26`/`m34`/`m35` DOM 选择器契约）。
3. **增量状态推送**：`SendState()` 按域拆包，配合 M39 窗口休眠治理减少全量 DOM 重建。

---

## 6. 已交付里程碑速查（M0–M37）

| 范围 | 内容摘要 | 权威证据 |
|---|---|---|
| M0–M15 | 桌面宿主、音频播放器、时钟/歌词通道、Node 边车、代理与转码兜底、LX 沙箱、四格式歌词解析、DoH、音乐/歌单/排行榜/正在播放页、托盘媒体键、参数系统 | [PLAN.md](../PLAN.md) |
| M15.5–M19 | 可覆盖部署目录、AI 服务商/DPAPI 密钥库、Magpie 中转适配、动画库与按歌匹配/重写/复用 | [PLAN.md](../PLAN.md) |
| M26–M32 | 设置页卡片重排、移除 WE `.pkg` 场景、视频双解码路 + 原因卡、`LyricOverlay` 置顶歌词层、Magpie 原生适配、八套测试资产入库 | [PLAN.md](../PLAN.md) |
| M20–M25 | 缩略图快照自愈、词时间节拍层、M22 离线音频分析与四档降级、M23 自动风格、M24 外置提示词与重试、M25 高精度时钟与 rAF 播放条 | [PLAN.md](../PLAN.md) |
| M29 | 情绪画像两段式生成（C1+C2 + H27 传输层 + H32 CLI 修复 + 真实色相差与主观验收） | [PLAN.md](../PLAN.md) |
| M34–M37 | 原生 `<select base-select>` + 动效无障碍、UI v2 token 与 M35 对比度收口、M36 柔和歌词阴影、M37 网易云 yrc + 汽水 KRC 逐字 | [PLAN.md](../PLAN.md) |

---

## 7. 硬纪律与工程约束（不可推翻）

1. **C# 5 编译器红线**：只用系统 `csc.exe` 14.8（.NET 4.8），禁止 `$"…"`、`?.`、`out var`、元组、表达体成员、`using` 声明。
2. **零 `npm install` 底座**：`core/` 只用 Node 内置模块（含 `node:sqlite`），`ui/` 手写原生 HTML/CSS/JS。
3. **浏览器基线**：面板锁定 **WebView2 Chromium 157**；先查 `modern-web-guidance`（`motion` / `branded-select-styling` 等）再改前端代码，保留必要特性检测但不背旧浏览器 polyfill。
4. **🚨 H31 无盾不起 exe**：任何脚本或命令启动部署副本 `E:\penguin-wall2\penguin-wall.exe` 前，必须挂 `tests/lib/ini.mjs` 挪盘盾（`shieldIni`/`shieldLlm`/`shieldDb`/`shieldDataBaks`）；检查互斥用 `tasklist`，绝不杀用户实例。
5. **密钥零泄露**：永不读取、打印或写入 `data\llm-keys.dat` / `ini.bak-*` 明文（核验仅做 `stat` 字节数）；测试临时密钥跑完必须确认还原。
6. **证据诚实原则**：未测项（多屏硬件、真电池、真网络长时）必须显式标注「未验证」；首跑失败与定位后重跑通过均如实记入 `PLAN.md` 与 `tests/README.md`，严禁放宽产品判据凑通过。
7. **功能可回滚与零污染**：重要新特性必配 `ini` 开关可整块退回旧行为；用户目录 `lx\`、`lyric\`、`data\` 与个人配置零残留。
