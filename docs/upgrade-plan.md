# 企鹅壁纸 2 · 升级计划（v4.0）

> 本文档为 **v4.0 精简权威版**（2026-11-28 整理）：聚焦当前基线、四阶段总路线、未完待办与工程铁律。
> - 旧版 **v3.18 原文**已逐字归档至 [docs/upgrade-plan-v3-archived.md](upgrade-plan-v3-archived.md)（含 v3.x 历史口径、§0.4 Magpie 连接档案与完整过程记录）。
> - 已交付里程碑的真实断言数、日志路径与回归记录见 [PLAN.md](../PLAN.md)。
> - 架构原因、踩坑与约束清单见 [HANDOFF.md](../HANDOFF.md)。

---

## 0. 当前基线（v1.3.0 · 2026-11-29）

- **主干版本**：M0–M37、M39 与 M40 主干能力已落地（桌面 `WorkerW` 底层渲染、视频双解码路 + 原因卡、LX 沙箱音源、五平台搜索/歌单/排行榜、M22 离线音频分析、M23 自动风格、M24 外置提示词 + 重试、M29 情绪画像两段式生成、M20 动画缩略图、M30 置顶歌词层、M34 原生选择器与动效无障碍、M35 v2 视觉 token、M36 歌词阴影、M37 逐字歌词 + 汽水 KRC、M39 性能优化专项：WebView2 真挂起/画布空闲零重绘/后台轮询停推/逐屏遮挡与电池策略、M40 任务栏透明与桌面图标整理：非注入 WCA 样式守护/双击与热键显隐/跨进程坐标快照与拓扑恢复）。
- **单测基线**：`node --test core/test/` **148/148**；`cmd /c build.cmd` → `BUILD OK` + `DEPLOYED -> E:\penguin-wall2\penguin-wall.exe`。
- **面板运行时**：锁定 **WebView2 Chromium 157**，无框架、零 npm 构建链；C# 5（系统 `csc.exe` 14.8 / .NET Framework 4.8）。
- **下一执行项**：**阶段 3 · 歌词体验补齐（§13.8/§13.4/§13.7）+ M38 面板整理**。

---

## 1. 四阶段总路线（已拍板执行顺序）

> 先夯实性能底盘 → 再做轻量桌面整理与美化 → 再补齐歌词体验与面板结构 → 最后评估重型收纳盒。

| 阶段 | 模块 | 范围摘要 | 回滚开关 | 状态 |
|---|---|---|---|---|
| **阶段 1** | **M39 · 性能优化专项** | WebView2 真挂起 + 歌词画布空闲零重绘 + 后台轮询与隐藏面板停推 + 逐屏遮挡与电池/省电策略 + 量化验收 | `webview_suspend=0` / `panel_suspend=0` / `battery_mode=off` | **✅ 已交付（2026-11-28）** |
| **阶段 2** | **M40 · 任务栏透明与桌面图标整理** | 非注入 `SetWindowCompositionAttribute` 任务栏透明/磨砂 + 双击/热键显隐桌面图标 + 图标位置快照与恢复 | `taskbar_mode=off` / `--no-taskbar` / `desktop_dblclick_hide=0` / `desktop_icons_hotkey=off` / `icon_layout_auto_restore=0` | **✅ 已交付（2026-11-28）**；**任务栏真实透明于 2026-11-29 补修（C++/WinRT TAP，`ab39a89`）** |
| **阶段 3** | **歌词体验补齐 + M38 面板整理** | §13.8 无词歌曲兜底 → §13.4 鼓点对齐 → §13.7 非逐字增强；`MainWindow.cs`/`ui/app.js`/`style.css` 拆分与界面精修（注：`b2a678a` 已先移除 `ui_theme=v1` 旧皮） | 模块独立开关 / `git revert` | 📋 待排期（下一项） |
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

## 3. 阶段 2 · M40 · 任务栏透明与桌面图标整理（✅ 2026-11-28 已交付）

### 3.1 任务栏透明与美化

- **非注入 Win32 方案（`src/TaskbarStyle.cs`）**：通过 `SetWindowCompositionAttribute(WCA_ACCENT_POLICY)` 作用于 `Shell_TrayWnd` 与 `Shell_SecondaryTrayWnd`（`off`/`clear`/`blur`/`acrylic`），**零 Explorer DLL 注入**；`TaskbarStyle.Restore()` 按 `_wasActivated`/`hadHooks` 门控保证 `off` 态绝不误触系统任务栏、禁用或退出时还原并发送 `WM_THEMECHANGED`。
- **Win11 状态守护**：`taskbar_dynamic=1` 下通过 out-of-context `SetWinEventHook`（`WINEVENT_OUTOFCONTEXT | WINEVENT_SKIPOWNPROCESS`）与 500ms 守护定时器（锁屏停表）监测前景开始菜单/搜索宿主与每屏 ≥92% 最大化覆盖窗口，切换 `taskbar_max_mode`（`acrylic`/`default`/`keep`）；关闭即零钩子。
- **差异化联动（可选开关）**：`taskbar_tint` 支持 `off` / `mood`（复用 M29 情绪画像主色）/ `wallpaper`（壁纸主色采样缓存），并与 `0x78` 非零亚克力 alpha 及 ABGR 字节序合成。

### 3.2 桌面图标轻整理（严禁注入桌面图标列表进程）

- **明确排除路线**：不做 Fences / 传统桌面整理器式的跨进程 Hook/注入 `explorer.exe` `SysListView32`。
- **M40 核心交付（`src/DesktopIcons.cs` / `src/Hotkeys.cs`）**：复用 `DesktopHost.FindDefView` → `FindIconListView` 定位 `SysListView32`（`FolderView`）：
  1. 双击桌面空白（可选独立线程 `WH_MOUSE_LL` + 跨进程 `LVM_HITTEST` 验证空白点，退出发 `WM_QUIT` 净停）、独立全局热键（`IdDesktopIcons=14`，`Ctrl`/`Alt`/`Shift`/`Win` + `A-Z`/`0-9`/`F1-F12`）、设置面板与托盘菜单一键 `ShowWindow` 显隐（`desktop_icons_restore_on_exit=1` 退出还原）；
  2. 分辨率/显示器拓扑变化后的一键备份、恢复、删除快照与可选自动恢复（`icon_layout_auto_restore=1` 按 `DisplaySettingsChanged` 触发）：经 `VirtualAllocEx(..., PAGE_READWRITE)` 读回 `LVM_GETITEMTEXTW`/`LVM_GETITEMPOSITION`，恢复时检查 `LVS_AUTOARRANGE`、`WM_SETREDRAW` 批处理、`LVM_SETITEMPOSITION32` 并按同名排队匹配；索引懒创建落 `data\icon-layouts.json`（不存快照时不生成）。

### 3.3 回滚开关与验收结果（2026-11-28）

- **独立开关与回滚（默认全关，零开销）**：`taskbar_mode=off`、`taskbar_dynamic=1`、`taskbar_max_mode=acrylic`、`taskbar_tint=off`、`desktop_dblclick_hide=0`、`desktop_icons_hotkey=off`、`icon_layout_auto_restore=0`、`desktop_icons_restore_on_exit=1`；CLI `--no-taskbar`（硬关任务栏样式）与 `--m40-selftest`（在 `Mutex` 前运行结构体偏移与真 WCA 自测）。
- **已验证结果**：`tests/m40/run.mjs` 首跑 **38/39**（抓出 `TaskbarStyle.Restore()` 在 `WinSta0\exebox` 隔离桌面有活跃钩子但无 `Shell_TrayWnd` 时漏打 `taskbar: restored (0 taskbar(s))` 且 `off` 态多扫任务栏的边界问题），修复并重编部署后重跑 **ALL PASS (39/39)**（`tests/m40/out/acceptance-run-m40-r2.log`）：静态定档 `16/16`、无头 Edge `1360×860`/`1080×680` 设置第 7 分区与 `label[for]`/`role=switch` 无障碍 `5/5`、真程序 `--m40-selftest` `19/19` + 默认零开销/非法值 warn/钩子与热键生命周期/GUI 面板写入 `7/7`、现场零污染 `11/11`（`data\icon-layouts.json` 未残留）；回归：`core/test/` **148/148**、`m39 --dry` **23/23**、`m30 --dry` PASS（7 文件语法 OK）、`m16b` **43/43**、`m34` **82/87**（环境与基线 5 项同 M39：`Progman=0`/332B/baseline ini）、`m35 --dry` **7/14**（M35 前既有提交 `b2a678a` 删旧皮与 `0a96bf0` 精简说明所致，`ui/style.css`/`ui/index.html` 本轮零改动）。
- **如实未验证**：① 真 Explorer 桌面下任务栏实际透明/亚克力视觉与动态避让/微染效果（当前 `WinSta0\exebox` 隔离桌面 `Shell_TrayWnd=0`）；② 真桌面 `SysListView32` 图标实际显隐、双击桌面空白处触发与图标坐标快照/恢复效果（`Progman=0` / `SysListView32=0`）；③ 物理多显示器副屏任务栏 `Shell_SecondaryTrayWnd` 与拓扑变化自动恢复。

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
   - **酷狗 KRC 逐字源（2026-11-29 实测记录，用户提供线索）**：
     - **现状缺口**：`core/lyric-api.mjs` 的 `fetchLyric()` **只处理 `wy`（网易云）和 `tx`（QQ）**，
       `kg` 直接落到 `return null` —— 酷狗歌曲的歌词全靠音源脚本，脚本没给就是"无词"。
       而项目本身**已支持酷狗平台**（搜索/榜单/播放，`core/charts.mjs` 用 `mobilecdn.kugou.com`），
       `hash` 字段现成（`charts.mjs:112-113` 已大写化），接入成本低。
     - **❌ 用户给的第三方站点已失效**：`https://yy1.zddy.top/api/kugou_get_grc.php?hash=<hash>`
       实测（2026-11-29 23:10，用真实榜单 hash `FB6C0A7EC637ECFA8438A4B4475F0170`）**返回空**。
       不要依赖第三方代理，稳定性不可控。
     - **✅ 酷狗官方两段式接口可用（实测通过）**：
       1. `http://krcs.kugou.com/search?ver=1&man=yes&client=mobi&keyword=&duration=&hash=<HASH>`
          → `candidates[0]` 里有 `id`（如 `857594445`）与 `accesskey`（32 位十六进制）；
       2. `http://krcs.kugou.com/download?ver=1&client=pc&id=<id>&accesskey=<ak>&fmt=krc&charset=utf8`
          → JSON 的 `content` 字段是 **base64**，解码后头 5 字节为 **`krc18`**（注意：不是常见的 `krc1` 4 字节）。
       实测两段都返回 200，数据 4001 字节，说明链路通。
     - **⚠️ 未解决：解密**。KRC 内容是加密的。用公开的 16 字节 XOR 密钥
       `40 47 61 77 5E 32 74 47 51 36 31 2D CE D2 6E 69`（偏移 4 / 5 都试过）
       **解不出可读文本**，XOR 后再 `zlib.decompress` 报 `incorrect header check`。
       判断这套密钥/流程对应的是**旧版 KRC**，`krc18` 是新的加密方案。
       下一步：查开源实现（如 AMLL / krc-decoder 类项目）对新版 KRC 的处理，或抓酷狗客户端解密逻辑。
       **在解开之前不要写代码**——避免又拿错误算法去套。
     - **验收口径**：解出后必须与平台侧对照证明是真逐字（同一首歌的行数、每行字数、字时间单调递增），
       且写入 `wordSync: 'krc'` 让渲染器走逐字路径；解析失败必须退回行级 LRC 而不是整首无词。
4. **§13.9 其他歌词体验（低优先级）**：置顶歌词层是否复用 `assets/lyric/shadow.js` 可读性阴影（保持开关独立）。

---

## 5. 阶段 3 后半 · M38 · 面板视觉与结构整理（待排期）

> 基于 2026-11-27 实图与源码审阅结论（参见会话交互概念稿与 `docs/ui-tokens-v2.md`）：

### 5.1 视觉与交互整理

1. **去“盒子套盒子”**：音乐页收拢为「顶部搜索与平台 → 单张可切换发现条（榜单/歌单/导入） → 7:5 主列表 + 右侧歌词情绪控制卡」；动画库改为画廊优先（16:9 大预览舞台 + 情绪色板与分段强度在前，SHA256/契约放折叠 `<details>`）。
2. **克制材质与情绪氛围顶光**：坚持卡片零阴影（`box-shadow: none`）+ 中性墨阶，增加 1px 顶部微高光与主区左上角 ~5%–9% 歌曲情绪顶光；状态色（`--ok` 柔和翠绿）与情绪色彻底解耦，清掉 `ui/app.js` 遗留薄荷绿内联样式与空 `tagf` 胶囊。
3. **控件语义分离 + 迷你播放栏**：壁纸轮换控制仅放「库」页；全局底部新增 ~56px 迷你播放栏（切歌 / 进度丝带 / 桌面歌词与置顶开关，进「正在播放」页自动隐藏）；「正在播放」双栏沉浸化；设置页全宽化（去右侧壁纸预览）+ 库页占位图标改矢量纹理 + 网页壁纸事实文案纠偏。
   - **🚧 2026-11-29 用户实测确认的语义混淆（必修）**：顶栏 `#btnPause`（`.tools` 里那个圆形暂停键）实际发 `{cmd:"pause"}` →
     `MainWindow.cs:631` → `Engine.SetPaused()`，一次做两件事：`UserPaused=true` **停掉整个壁纸渲染**（桌面变空）
     + `Music.Pause()` **顺带停音乐**（`src/Engine.cs:1066-1076`，注释原文 "A deliberate pause stops the music too"）。
     但它在音乐页/正在播放页同样可见，用户自然当成「暂停音乐」按下去，结果壁纸被关、桌面空了。
     同一屏还有 `#btnMotion`（暂停装饰动效，不停音乐）和 `#mToggle`（真·音乐播放暂停）——**三个暂停语义挤在一起**。
     修复方向：`#btnPause` 移出音乐页整条链路（只在「库」页出现，与壁纸轮换控制同域），
     音乐页仅保留 `#mToggle` + `#btnMotion`；并把 `SetPaused` 的"顺便停音乐"改为可配置（默认停，ini `pause_stops_music=0` 时只停壁纸渲染）。
4. **🚧 带门禁收尾**：**用户目检认可 v2 后**再单独 commit 删掉 `ui_theme=v1` 旧皮及分支代码，不可自行跳过门禁。
5. **开机自启开关（功能已有，需修准确性 —— 2026-11-29 用户提出）**：
   - **现状（已交付，无需重做）**：`Settings.AutostartEnabled()` / `Settings.SetAutostart()`
     读写 `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` 的 `PenguinWall` 值，
     写入内容为 `"<exe 完整路径>" --tray`（`--tray` 实测有效，启动即进托盘）；
     设置页已有开关 `setAutostart`（`ui/app.js:820`），命令 `{cmd:"setting", key:"autostart"}` →
     `MainWindow.cs:1001` → `Settings.SetAutostart()`，状态经 `settings["autostart"]` 回推（`MainWindow.cs:3963`）。
   - **缺陷 1（必修为「说真话」）**：`AutostartEnabled()` 只判 `!string.IsNullOrEmpty(v)`，
     **不校验注册表里的路径是否还存在、是否指向当前 exe**。用户把程序目录挪走后，
     开机不会启动，开关却仍显示「已开启」——静默撒谎。
     修法：读取时解析路径，`File.Exists` 不成立或与 `Assembly.GetEntryAssembly().Location` 不一致时，
     视为「配置失效」并在 UI 上给出可点的一键修复（重写为当前路径），而不是简单显示 off。
   - **缺陷 2（必修）**：`SetAutostart()` 捕获异常只 `Log.Write`，而 `MainWindow.cs:1003`
     **无条件** `Toast("已设为开机自启")`。组策略锁 `Run` 键或权限不足时，用户看到成功提示但实际没写进去。
     修法：`SetAutostart` 返回 `bool`，Toast 按真实结果分支，失败给出原因与替代方案（计划任务 / 启动文件夹）。
   - **缺陷 3（必修，已实测复现）**：`--tray` 只设 `StartHidden`（`src/Options.cs:97`），
     **不代表 `NoDialog`**（那是独立的 `--no-dialog`，`Options.cs:98`）。
     撞单实例 `Mutex` 时 `src/Program.cs:50-63` 会弹模态 MessageBox「企鹅壁纸已经在运行了」，
     **进程挂在那儿等人点 OK**。2026-11-29 实测日志：
     ```
     22:54:38.379  penguin-wall2 start pid=19620 args=--tray integrity=2000
     22:54:38.379  another instance is already running
     ```
     进程随后以 22 MB 常驻直到被手动关掉 —— 登录自启 + 用户又点一次图标就会撞出这个卡住的弹窗。
     修法：撞单实例且带 `--tray`（或新增 `--silent-if-running`）时静默 `return 0`，不弹窗；
     只有交互式手动启动才提示。
   - **验收**：开关写入后 `reg query` 内容逐字核对；挪走目录再启动，UI 显示「失效」而非「已开启」；
     模拟写失败（只读键）时 Toast 不得报成功。

### 5.2 代码结构与推送治理

1. **合并清洗 `ui/style.css`**（消除旧 v1 规则与 `:root` 覆盖层并存导致的冗余，瘦身 ~40%）。
2. **拆分巨型单文件**：`src/MainWindow.cs` 借 C# 5 `partial class` 按域拆成多个 `.cs` 文件；`ui/app.js` 借 `MainWindow.Flatten()` 拆为清晰模块 + 设置页声明式字段表（保持零 npm 构建链与既有 `m18`/`m26`/`m34`/`m35` DOM 选择器契约）。
3. **增量状态推送**：`SendState()` 按域拆包，配合 M39 窗口休眠治理减少全量 DOM 重建。

### 5.3 待修缺陷登记

#### 5.3.1 重启后缩小窗口 + 右键托盘图标 → 壁纸卡死不再播放（2026-11-29 用户实测，**根因未定**）

**复现步骤**（用户原话顺序）：
1. 让「鼠标垫」那张壁纸处于生效状态；
2. **重启软件**（完整退出再启动）；
3. **缩小软件窗口**（最小化或改小，待确认具体动作）；
4. **右键点击任务栏右侧的托盘图标**（只弹出菜单，**不点任何菜单项**）；
5. → 该壁纸**卡住不再播放**（画面冻结，不恢复）。

**用户环境**：Win11 26100，`webview_suspend=1`、`battery_mode=saver`、`taskbar_mode=clear`（当日日志）。

**壁纸类型已确认（2026-11-29 23:07 用户提供截图）**：`Kuroha Moment鼠标垫` 是 **WE 工坊的 MP4 视频**
（`d:\steam\steamapps\workshop\content\431960\3541112453\kuroha3.mp4`，H264 Main yuv420p，2560×1440，20 秒），
走 `mode=media-page video` → `WebWallpaper` 且 **`MediaPage=true`**（`src/Engine.cs:958`）。
→ **不是 web 页壁纸**；「鼠标垫」只是壁纸名字（画面是桌面鼠标垫俯视图），**不代表跟随鼠标**，
所以早先「Pointer 未重挂导致定住」的假设不成立，已从主候选降级。

**已核实的事实（静态阅读，非假设）**：
- 挂起统一由 `Engine.Evaluate()` 每秒一次的 `_housekeeping` 驱动（`src/Engine.cs:1360-1386`），
  逐屏 `surface.Suspend()/Resume()` 的切换判定本身是状态对比，逻辑闭合（`src/Engine.cs:1487-1506`）。
- 视频壁纸（`MediaPage=true`）挂起时脚本 `v.pause()` 再 `TrySuspendAsync()`；
  恢复时 `core.Resume()` + `MemoryUsageTargetLevel=Normal` + 脚本 `v.play()`
  （`src/Sources.cs:1041-1085` / `1099-1133`）。

**🔴 静态审查已发现一处确定性缺陷（新增，2026-11-29 23:08 补记）**：
`WebWallpaper.Resume()` 开头是
```csharp
_visible = true;
_suspendGen++;
if (!_ready) return;          // ← 早退，后面全部跳过
```
`_ready == false`（页面尚未初始化完成）时**直接 return**，于是
`WebViewSuspendHelper.SetVisible(_view, true)`、`Pointer.Attach(...)`、`v.play()`
**一个都不执行**，而 `_visible` 已经被改成 true —— 之后任何「需要恢复」的判定都不会再触发，
页面 `CoreWebView2Controller.IsVisible` 可能停在 false 且无人纠正 → **画面永久冻结**。
这条与用户「**必须先重启软件**」的前置条件吻合：只有重启后页面还没 `_ready` 的那个窗口期才会踩到。
（`Suspend()` 本身在 `!_ready` 时也不会真正挂起，所以问题在「恢复路径掉状态」，不在「挂起」。）

**待取证（下一步，先量后改）**：
- 让用户按五步复现一次，取 `E:\penguin-wall2\penguin-wall.log`，grep：
  `web: suspended` / `web: resumed` / `web: suspend failed` / `web: ` / `pointer:` /
  `housekeeping:` / `engine: paused` / `surface`（覆盖完整复现时间窗）。
- 判据：「有 suspended 无 resumed」→ 路径 2/3；「有 resumed 但画面不动」→ 看 `Resume()` 是否早退
  （当前日志未打印 `_ready` 与 `wasSuspended` 实值，需反重力补日志后再判）。

**候选路径（重排后，均为假设）**：
1. **`Resume()` 在 `!_ready` 时早退**（上面那条确定性缺陷，**优先级最高**）—— 恢复动作整段被跳过，
   且 `_visible` 已被置 true 导致后续不再重试。
2. **WebView2 停在悬挂态**：`TrySuspendAsync` 成功但 `Resume()` 的 `wasSuspended` 判定与实际不同步
   （`_isSuspended || core.IsSuspended`），导致 `core.Resume()` 被跳过，页面 rAF/定时器永久停摆。
3. **`QUNS_NOT_PRESENT` 误判为锁屏**：托盘菜单弹出期间若 `SHQueryUserNotificationState` 返回 4，
   `Evaluate()` 会以「锁屏」为由全局挂起（`src/Engine.cs:1464-1473`）；若恢复被阻塞则表现为永久冻结。
4. ~~Pointer 未重挂~~ ——**已排除**（视频壁纸不依赖鼠标跟随；`Resume` 里 `Pointer.Attach` 只是顺带）。

**需要补的日志（当前缺失，需反重力加，否则无法判 2/3）**：
- `Evaluate()` 每次 `globalSuspend` 的**来源**与 `NotificationState` 取值；
- `WebWallpaper.Resume()` 进入时的 `_ready`、`wasSuspended`、`core.IsSuspended` 实值（早退一定要打日志，
  现在早退是静默的）；
- `Suspend()/Resume()` 的触发者（面板活动 / 遮挡 / 锁屏 / 用户暂停）。

**修复方向（先修第 1 条，它本身就该修，且不依赖根因确认）**：
- **必须**：`Resume()` 的 `if (!_ready) return;` 早退前，先把 `WebViewSuspendHelper.SetVisible(_view, true)` 做完
  （或改成「先恢复可见性，再判 `_ready` 决定是否发页面脚本」），确保控制器的可见状态永远与应用状态一致；
  早退时打一行日志说明被跳过。
- 无论根因是哪条，都该加**冻结看门狗**：`MediaPage` 定时读 `video.currentTime`（页面未就绪/无 video 时跳过），
  连续 N 秒（建议 5）不推进且未处于用户暂停/锁屏态 → 记 `freeze detected` 并自动重挂（`Resume()` 全流程）。
- 恢复路径应幂等：任何一次 `Resume()` 都要保证「可见 + 未悬挂 + 播放脚本已发」三件事全部达成，
  不能因为某个前置条件不满足就整体跳过。

**验收口径**：按上述五步复现 3 次，壁纸均恢复正常播放且日志无 `freeze detected`；
若复现不出来，用 `tests/` 里合成视频壁纸脚本化复现（页面延迟就绪 + 立即 Suspend/Resume 的竞态）；
回归 `m39`（含 `--dry`）、`m40`（39 条）、`core/test` 148 条不变；用户现场 ini/密钥/资料零污染。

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
