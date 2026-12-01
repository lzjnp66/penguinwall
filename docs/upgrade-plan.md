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
- **下一执行项（2026-11-30 定序，详见 §5.5.4）**：
  1. **P0 前置**：修 §5.3.1 壁纸卡死（`Resume()` 在 `!_ready` 静默早退）+ §5.3.2 切壁纸误注歌词层 +
     顺手核查 `core/api.mjs:235-240` 汽水增强漏写 `wordByWord` 的现存缺陷。
  2. **P1 最高 ROI**：歌词导出（`.lrc/.yrc/.json`）+ `lyric_manual` 独立表与防覆盖机制 + 手动导入外部 `.lrc/.yrc`。
  3. **P2**：单曲音频下载 + 本地播放自动加载同目录同名歌词。
  4. **P3**：内置轻量逐词打拍界面（待 M38 拆分后）。
  - 原计划「§13.8 无词兜底 / §13.4 鼓点对齐 / §13.7 非逐字增强 + M38 面板整理」顺延为 P3 之后。

---

## 1. 四阶段总路线（已拍板执行顺序）

> 先夯实性能底盘 → 再做轻量桌面整理与美化 → 再补齐歌词体验与面板结构 → 最后评估重型收纳盒。

| 阶段 | 模块 | 范围摘要 | 回滚开关 | 状态 |
|---|---|---|---|---|
| **阶段 1** | **M39 · 性能优化专项** | WebView2 真挂起 + 歌词画布空闲零重绘 + 后台轮询与隐藏面板停推 + 逐屏遮挡与电池/省电策略 + 量化验收 | `webview_suspend=0` / `panel_suspend=0` / `battery_mode=off` | **✅ 已交付（2026-11-28）** |
| **阶段 2** | **M40 · 任务栏透明与桌面图标整理** | 非注入 `SetWindowCompositionAttribute` 任务栏透明/磨砂 + 双击/热键显隐桌面图标 + 图标位置快照与恢复 | `taskbar_mode=off` / `--no-taskbar` / `desktop_dblclick_hide=0` / `desktop_icons_hotkey=off` / `icon_layout_auto_restore=0` | **✅ 已交付（2026-11-28）**；**任务栏真实透明于 2026-11-29 补修（C++/WinRT TAP，`ab39a89`）** |
| **阶段 3** | **歌词体验补齐 + M38 面板整理** | §13.8 无词歌曲兜底 → §13.4 鼓点对齐 → §13.7 非逐字增强；`MainWindow.cs`/`ui/app.js`/`style.css` 拆分与界面精修（注：`b2a678a` 已先移除 `ui_theme=v1` 旧皮）；内测反馈（AI 歌词成本与多版本、粒子线条可见度、切壁纸误注歌词缺陷、视频预览/拖放/热加载/倍速与受控音量） | 模块独立开关 / `git revert` | 📋 待排期（下一项） |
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
   - **酷狗 KRC 逐字源（2026-11-29 起调研｜2026-11-30 解密验证｜2026-12-01 已编码待交付）**：
     - **现状缺口**：`core/lyric-api.mjs` 的 `fetchLyric()` 原只处理 `wy`（网易云）和 `tx`（QQ），
       `kg` 直接落到 `return null` —— 酷狗歌曲的歌词全靠音源脚本，脚本没给就是"无词"或行级 LRC。
       而项目本身**已支持酷狗平台**（搜索/榜单/播放，`core/charts.mjs` 用 `mobilecdn.kugou.com`），
       `hash` 字段现成（`charts.mjs:112-113` 已大写化），接入成本低。
     - **❌ 用户给的第三方站点已失效**：`https://yy1.zddy.top/api/kugou_get_grc.php?hash=<hash>`
       实测（2026-11-29 23:10，用真实榜单 hash `FB6C0A7EC637ECFA8438A4B4475F0170`）**返回空**。
       不要依赖第三方代理，稳定性不可控。
     - **✅ 酷狗官方两段式接口可用（实测通过）**：
       1. `http://krcs.kugou.com/search?ver=1&man=yes&client=mobi&keyword=&duration=<DURATION_MS>&hash=<HASH>`
          → `candidates[0]` 里有 `id`（如 `857594445`）与 `accesskey`（32 位十六进制）；
       2. `http://lyrics.kugou.com/download?ver=1&client=pc&id=<id>&accesskey=<ak>&fmt=krc&charset=utf8`
          → JSON 的 `content` 字段是 **base64**（以 `lyrics.kugou.com` 为准）。
     - **✅ 解密已破（2026-11-30 实测通过，4 字节头 + XOR + zlib）**：
       - **更正：头是 4 字节（`krc1`），不是 5 字节。** 第 5 字节 `'8'` 是密文首字节：
         `0x38 ^ 0x40('@') = 0x78`，正好是 zlib 头。按 4 跳是对的，按 5 跳会报 `incorrect header check`。
       - **完整流程（4 步）**：`base64 解码` → 丢掉前 4 字节 → 逐字节 XOR 16 字节密钥
         `40 47 61 77 5E 32 74 47 51 36 31 2D CE D2 6E 69`（循环使用）→ `zlib.inflateSync` → UTF-8 解码去 BOM。
       - **明文与翻译**：`[ti:]/[ar:]/[offset:]` 与可选 `[language:<base64>]` 内嵌翻译；正文为
         `[行起点ms,行时长ms]<字起点ms,字时长ms,0>字...`，字偏移相对行起点，组内多字按码点均分并保证单调递增。
     - **📄 GPL-3.0 洁净室约束**：仅采用上述协议事实与密钥常量，用 Node.js `node:zlib` + `Buffer` 独立重写，零第三方源码与依赖。
     - **实现落点**：
       - `core/lyric-api.mjs`：导出 `decryptKrc()`，并在 `fetchLyric()` 新增 `kg` 分支（KRC 解密校验失败或无逐字时自动回落 `fmt=lrc`）；
       - `core/lyric.mjs`：强化 `parseKrc()`（去 BOM、行内前导空格兼容、单调性钳制、`[language:]` 翻译提取）；
       - `core/api.mjs` / `core/index.mjs`：脚本仅返回行级 LRC 时升格尝试 KRC，解析失败安全回退 LRC；写 `wordSync: 'krc'`（优先级同 `yrc`，默认胜过汽水）；旧 `kg` 行级缓存单次升级并打 `kgKrcChecked: true`；
       - `src/Core.cs` / `src/Engine.cs`：透传 `&hash=` 与开关 `lyric_kg_krc`（默认开，`0` 时传 `--no-lyric-kg-krc`）；
       - `ui/app.js`：`lyricSourceBar()` 显示「酷狗逐字」。
     - **验收口径**：解出后必须与平台侧对照证明是真逐字（同一首歌的行数、每行字数、字时间单调递增），
       且写入 `wordSync: 'krc'` 让渲染器走逐字路径；解析失败必须退回行级 LRC 而不是整首无词。
4. **§13.9 其他歌词体验（低优先级）**：
   - 置顶歌词层是否复用 `assets/lyric/shadow.js` 可读性阴影（保持开关独立）。
   - **粒子线条动画可见度调优（2026-11-30 内测反馈）**：针对歌词动画层（内置模板 `assets/lyric/layer-template.js` 与 AI 生成渲染器提示词）中粒子与线条不明显的问题，调优线宽、透明度、对比度与音频驱动增益，确保在常见亮/暗壁纸背景下清晰可辨且不喧宾夺主。
5. **§13.10 AI 歌词动画成本治理与多版本保留（2026-11-30 内测反馈）**：
   - **生成成本治理（「歌词有点贵了」）**：针对当前 M29 两段式 + 思考模型单首生成 token 消耗偏高（`MOOD_MAX_TOKENS=8000` / `llm_tokens=32000`、每次附带参考渲染器全文）的问题，规划 Pass 1/Pass 2 模型分档或独立轻量档、精简参考提示词上下文、以及「情绪画像驱动参数化模板（零 token）优先，用户按需再调 AI 定制」分层路线，并在面板显示单次消耗/预估。
   - **同一首歌多版本保留（「同一首歌歌词动画不要给我删掉」）**：修改 `src/LyricLibrary.cs` `GenerateFile()`（L506–550）当前对 `FindRegenerable(trackKey)` 原地 `File.WriteAllText` 覆写旧文件的策略；改为重新生成时新建版本文件（自动编号如 `歌名 (2).js`）、把当前歌曲绑定切换到新版，**旧版完整保留在动画库中供随时切回或手动移除**（与 `LyricLibrary.Remove` 不擅自删用户资产口径一致）。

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

#### 5.3.2 切换壁纸后未播音乐仍注入/残留歌词层，需开关置顶歌词才关闭（2026-11-30 内测反馈，高优）

- **用户现象**：切换壁纸后，在不开音乐的情况下壁纸页面也会注入/显示歌词层，必须开关一次「置顶歌词」才能关掉。
- **已核实的静态事实**：`src/Engine.cs:868-913` `BuildSource()` 仅判 `LyricsEnabled` 即向新壁纸注入歌词脚本或包 `media-page`，未区分当前是否处于音乐播放态或 `LyricTopmost` 单层画词态；而 `SetLyricTopmost()`（`src/Engine.cs:598-615`）开关时会向桌面页下发空文档，导致必须开关一次才能清掉。
- **修复方向**：对齐 §1 架构底线，未播音乐或已启用 `LyricTopmost` 置顶层时，新切壁纸不向桌面壁纸页注入/显示歌词层（或确保与当前播放/置顶状态严格同步、发空文档并停循环）；切歌、开/关桌面歌词与置顶歌词状态闭环一致。
- **验收口径**：未播音乐时连续切换图片/视频/网页壁纸均无歌词层残留或误注入；开/关置顶歌词后再切壁纸仍保持单层画词且不复发。

#### 5.3.3 双击应用壁纸"不生效"（2026-11-30 用户报，**现象待精确化，根因未定**）

- **用户原话**：「双击应用壁纸不生效」。
- **已核实的事实（截至 `3fc570b`）**：
  - 双击派发链路是通的：`ui/app.js:2961` 的 `document.addEventListener("dblclick")` 命中
    `[data-card]` 后 `send({cmd:"apply", id: card.dataset.card})`。
  - 日志确有 apply 记录，且新页面确实加载（`penguin-wall.log`，2026-11-30 17:35–17:36）：
    ```
    17:35:18.683  engine: apply d:\...\3799142774\index.html
    17:35:18.895  web: file:///d:/steam/.../3799142774/index.html
    17:36:00.551  engine: apply E:\penguin-wall2\wallpapers\雨窗城市\index.html
    17:36:00.742  web: file:///E:/penguin-wall2/wallpapers/雨窗城市/index.html
    17:36:08.441  engine: apply E:\penguin-wall2\wallpapers\极光雪原\index.html
    17:36:08.581  web: file:///E:/penguin-wall2/wallpapers/极光雪原/index.html
    ```
  - 这几次 apply 之后**没有** `engine: rebuild` / `attach:` / `surface \\.\DISPLAY1` 之类的行，
    即走的是既有 surface 换源（`surface.Load`），不是重建。
- **表现已确认为第 2 类（用户 2026-11-30 17:46 确认）**：
  > **卡片状态变了、但桌面画面没变。**
  即：双击派发链路与 UI 状态更新都正常，问题在「渲染层没有跟着换画面」这一环。
- **对应日志（`17:36:08` 那次，与用户操作时间吻合）**：
  ```
  17:36:08.441  engine: apply E:\penguin-wall2\wallpapers\极光雪原\index.html
  17:36:08.442  pointer: timer stopped (no active feeds)
  17:36:08.581  pointer: forwarding mouse to 1920x1080 surface (1536x864 dip)
  17:36:08.581  web: file:///E:/penguin-wall2/wallpapers/极光雪原/index.html
  17:36:09.246  ui: panel dormant (musicTick & pushes paused)
  17:36:10.885  ui: panel active (suppressed=0)
  ```
  可见：`engine: apply` 收到了、`web:` 行说明新页面对象也建了、`pointer: forwarding` 说明
  surface 也被认为在正常服务——**但用户看到桌面没变**。之后到 17:36:26 之间没有
  `engine: rebuild` / `attach:` / `surface \\.\DISPLAY1` 行。
- **不予记录方案**：按 2026-11-30 定的分工，根因与修法由反重力（哈基米）负责，
  本节只保留现象与证据。

#### 5.3.4 双击切换【图片】壁纸：卡片显示已切换，但桌面画面没变（2026-12-01 李先生实测，**根因未定，待取证**）

- **用户现象（2026-12-01 李先生实测）**：双击切换【图片】壁纸时，面板卡片显示已切换，但桌面画面没变。
- **已核实的日志事实（`E:\penguin-wall2\penguin-wall.log`，2026-12-01 18:46:49–18:47:08）**：
  - `18:46:49.466` 启动时生效壁纸为视频 `d:\steam\steamapps\workshop\content\431960\2858284176\ingame.mp4`
    （`media-page`：`file:///E:/penguin-wall2/tmp/media-a06fb663.html`，`hwnd=407E2`，`video: page playing ... 1920x1080 t=0.00 rs=4`）。
  - `18:46:55` 与 `18:47:02` 连续两次双击同一张 PNG（`E:\penguin-wall2\wallpapers\e60db52591969420faf05f23399a42b3.png`），
    日志均完整记录了双击派发、引擎应用与 surface 加载：
    ```
    18:46:55.157  ui: ui: dblclick apply E:\penguin-wall2\wallpapers\e60db52591969420faf05f23399a42b3.png (detail=2)
    18:46:55.158  engine: apply E:\penguin-wall2\wallpapers\e60db52591969420faf05f23399a42b3.png
    18:46:55.191  pointer: timer stopped (no active feeds)
    18:46:55.220  surface: load ImageWallpaper (hwnd=30796 parent=20658 vis=1 styleVis=1 hostVis=1 rect=1920x1080@0,0 susp=0)
    18:46:55.249  ui: ui: accent source=fallback
    18:46:55.335  ui: ui: accent source=wallpaper hex=#8c97ab neon=#4281f5
    18:47:02.462  ui: ui: dblclick apply E:\penguin-wall2\wallpapers\e60db52591969420faf05f23399a42b3.png (detail=2)
    18:47:02.463  engine: apply E:\penguin-wall2\wallpapers\e60db52591969420faf05f23399a42b3.png
    18:47:02.482  surface: load ImageWallpaper (hwnd=30796 parent=20658 vis=1 styleVis=1 hostVis=1 rect=1920x1080@0,0 susp=0)
    ```
  - 期间无 `engine: rebuild`、`attach:`、`surface: dispose content failed` 等异常或重建日志；
    `18:46:55.335` 面板主色从 `#2c3122` 更新为 `#8c97ab`，说明该 PNG 可读且 UI 侧已切换。
- **日志判定结论（能否从日志证实）**：
  - **仅凭当前日志只能部分佐证，无法直接证实「桌面画面没变」**：
    - 可证实：UI 双击派发、面板主色切换、`engine: apply`、`surface: load ImageWallpaper` 均已正常执行，
      且 `hwnd=30796 parent=20658 vis=1 styleVis=1 hostVis=1 rect=1920x1080@0,0 susp=0` 状态正常；
      7 秒后再次双击同一张 PNG 符合首次未生效后重试的操作特征。
    - 不可证实：`ImageWallpaper` 构造（`src/Sources.cs:181-221`）与 `Surface.Load` / `EnsurePresentation`
      （`src/Surface.cs:115-142, 214-237`）均无图像解码、画面提交或窗口叠放日志，
      无法从日志判断桌面实际呈现的是旧画面、黑屏，还是被残留窗口遮挡。
- **根因**：**待取证**（不猜测根因）。
- **需补充的日志 / 取证项（补齐后方可定性）**：
  1. **`ImageWallpaper` 解码与渲染尺寸**（`src/Sources.cs`）：记录图片路径、`BitmapImage` 解码后 `PixelWidth × PixelHeight`、`_canvas`/`Image` 尺寸及异常。
  2. **旧壁纸释放与旧 HWND 清理状态**（`src/Surface.cs` / `src/Sources.cs`）：`Surface.Load` 释放上一个 `_content`（本例为 `WebWallpaper`，其 WebView2 内容子窗 `hwnd=407E2`；Surface 宿主为 `hwnd=30796`）时，记录旧源类型、`Dispose()` 完成情况及旧句柄是否仍存在/可见。
  3. **`EnsurePresentation("load")` 与桌面宿主 Z-order 实值**（`src/Surface.cs`）：记录 `EnsurePresentation("load")` 是否进入、`SetWindowPos`/`RedrawWindow` 返回值，以及 `_host` 下子窗口的 Z-order 与可见状态。
  4. **复现对照证据**：复现时附桌面实际画面截图，并对照「视频壁纸 → 图片壁纸」与「图片壁纸 → 另一张图片壁纸」两条路径的上述日志差异。

### 5.4 壁纸库易用性与壁纸播放控制（2026-11-30 内测反馈）

1. **视频壁纸预览（缩略图抽帧缓存）**：补齐 `src/Library.cs:229-231` 与 `src/Thumbs.cs` 仅读伴生 `preview.jpg`/`thumb.jpg`、裸视频无封面的缺口；复用本机 `ffmpeg` 异步抽帧（按路径+大小+mtime 缓存至 `data\` 缩略图目录），无 `ffmpeg` 时降级占位图且不阻塞扫库。
2. **面板拖放导入文件**：在 `src/MainWindow.cs` 与 `ui/` 接入文件/文件夹拖放导入（经 WebView2 `AdditionalObjects`/`CoreWebView2File` 或 WPF 侧拿到真实本机路径），支持将视频/图片/网页工程目录直接拖入壁纸库。
3. **壁纸目录热加载**：在 `src/Library.cs` / `Engine.cs` 接入 `FileSystemWatcher`（防抖合并事件、忽略临时文件）监听已配置壁纸目录的增删改，自动刷新库并在当前壁纸文件变更时支持热重载；遵循 §1 架构底线，退出或移除目录时完整释放 watcher。
4. **壁纸播放微调（倍速播放 + 受控音量开关）**：
   - **倍速播放**：视频壁纸同步支持 Chromium `<video>`（`playbackRate`）与 WPF `MediaElement`（`SpeedRatio`），面板提供常用倍速挡位（如 `0.5x / 0.75x / 1x / 1.25x / 1.5x / 2x`）并按壁纸持久化。
   - **音量开关（修订 `HANDOFF.md` D4 静音约束，已拍板保护规则）**：放开 D4「壁纸永远静音」为可控开关，强制遵守四条保护规则——① **默认静音**；② **仅主屏出声**（防多屏叠音）；③ **播放音乐时自动静音壁纸**（不与 `Music.cs` 抢通道，音乐停/暂停后按开关恢复）；④ **锁屏/全屏/遮挡挂起同步静音**，并配 ini 回滚开关。

### 5.5 歌词导出 / 音频下载 / 逐词打拍（2026-11-30 反重力 CLI 技术评估，**方案已定、未开工**）

> 来源：Herdr `hc:t8` 会话，Antigravity CLI 1.5.20（`Orchestrator · Gemini 4 Neon`），只读评估未改代码。
> 结论：两项功能均可行，但**优先级差距大**；按下面 P1→P2→P3 推进，不要打包成一次大改。

#### 5.5.1 歌词导出（P1，极高可行性、近乎零风险）

- **现状（已具备）**：`core/store.mjs:45-49` 的 `lyric` 表已按 `lx:<source>:<id>` 缓存结构化 `lyra.lyric.v1` 文档
  （`offsetMs`、`lines[].{text,start,end,words[],translation}`、`source`）；正在播放页持有同一份 `lyricDoc`。
- **缺口**：只存解析后的 doc，**不保留上游原始字符串**（`core/api.mjs:245`），但时间轴与翻译完整，
  导出时用当前 track 的 name/singer/album 补标签头即可无损还原。
- **目标格式**：标准行级 `.lrc`（可选含翻译与 `[ti:]/[ar:]/[al:]/[offset:]`）、增强逐字 `.lrc`（`[mm:ss.xx]<mm:ss.xx>字`）、
  网易云逐字 `.yrc`（`[行起点ms,行时长ms](字起点ms,字时长ms,0)字`）、原始结构 `.json`（供无损再导入）。
- **落点**：`core/lyric.mjs` 新增 `serializeLrc / serializeEnhancedLrc / serializeYrc`；`core/api.mjs` 新增 `GET /v1/lyric/export`；
  `src/Core.cs` 封装；`src/MainWindow.cs`（建议抽 `MainWindow.Download.cs` partial，`build.cmd` 通配 `src\*.cs` 自动编译）
  加 `lyricExport` 命令 + `WF.SaveFileDialog` + Windows 非法文件名清洗 + `(2)` 防覆盖；`ui/app.js`/`style.css` 在
  正在播放页（`app.js:1408-1489`）加入口。
- **铁律**：导出文本由边车返回、**C# 侧写盘**，不让边车拥有任意路径写权限。

#### 5.5.2 音频下载（P2，高可行性，重点在防盗链与合规边界）

- **可复用底座**：`core/api.mjs:90-114` `/v1/lx/url` 已支持 `quality`（默认 320k，档位来自 `core/lx.mjs:69-80` 的
  `lx.sources()`）；`core/proxy.mjs:107-138` 已封装 302 跟踪、UA/Referer 透传、DoH 回退；
  `src/Music.cs:105` 的 `Music.Target` 已是当前曲直链。
- **推荐传输架构**：C# 弹 `SaveFileDialog`（或按配置写入 `<exe>\downloads\`）→ 走边车 `/proxy?u=<url>`
  用 `HttpWebRequest` 流式拉取 → 写 `.part` → 完成后原子 `File.Move`。
  **禁止在 WebView2 前端用 `<a download>`**（丢 DoH、丢 Referer、受 file:// CORS 限制）。
- **四个必须处理的风险**：
  1. **直链数分钟即过期** → 下载前校验 `Content-Type`（拒 `text/*`、`application/json`）+ 前 16 字节魔数
     （ID3 / FF FB / fLaC / OggS / ftyp / RIFF），失败自动重调一次 `/v1/lx/url`。
  2. **真实格式与扩展名不符** → 综合 `Content-Type` + 魔数 + URL 后缀推断，**不要硬写 `.mp3`**。
  3. **音源脚本封卡密风控** → **只做单曲手动下载**，明确不做歌单/榜单批量，并发锁 1。
  4. **本地播放不读同目录歌词**（`src/MainWindow.cs:1777-1785` `source == "file"` 直接 return）→
     顺带补齐同目录同名 `.lrc/.yrc` 自动加载，才算闭环，也为 P3 慢速打拍提供零卡顿本地音源。
- 回滚开关：ini `download_enabled`（默认开）/ 关闭后命令不可用。

#### 5.5.3 逐词逐字打拍（P3，技术可行但交互密集，放在 M38 拆分之后）

- **有利条件**：`core/lyric.mjs:52-71` 的 `lyra.lyric.v1` + `assets/lyric/lyric-layer.js:458-470` 已原生按
  `lines[].words[].{start,end}` 做逐字扫光；`src/Music.cs:140-195` 高精度时钟；WPF `MediaPlayer.SpeedRatio`
  可做慢速跟唱；`core/audio.mjs`/`src/Audio.cs` 已有能量与鼓点缓存可二期复用。
- **产品形态（收敛，不要做重型波形编辑器，前端会膨胀 1500–2500 行）**：轻量「逐行跟唱打拍工作台」——
  载入歌词或粘贴纯文本 → 中英智能切词（中文按字、英文按词、标点附前字）→ 选定行从行前 1.5s 起播
  → `0.75x/0.5x` 慢速 + 点击/按住空格打拍（点按闭合上一字，按住-松开记录长拖音）→ Backspace 撤销回退 1.5s、
  R 重打本行 → 实时扫光预览 → 一键应用/导出。

##### 🔴 P3 前置：手工成果必须与自动缓存彻底隔离（否则必被覆盖）

**现状 `core/api.mjs:153-167` 及上下游确定会冲掉手工成果，共 5 条覆写/丢失路径。**
因此**不要在 `wordSync` 上再加枚举值了事**，改为：

- `core/store.mjs` 新增**独立表** `lyric_manual(track_id, title_key, doc, updated_at)`，与自动抓取表 `lyric` 物理隔离；
- `core/api.mjs`：`/v1/lyric` 读取时 manual 优先；新增 `POST /v1/lyric/manual`（保存前校验单调性）与
  `POST /v1/lyric/manual/reset`（恢复自动源）；
- `core/lyric.mjs`：新增 `normalizeManualDoc()`——保证 `word.start < word.end`、时间单调递增、
  行首尾对齐、**`line.text === words.map(w=>w.text).join('')` 严格相等**（否则 `lyric-layer.js:461-470`
  按字宽累加做 `ctx.clip()` 会扫光错位）；
- **必须同时写 `doc.source.wordSync = 'manual'` 与 `doc.source.wordByWord = true`** ——
  `lyric-layer.js:114` 判据是 `wordByWord !== false`，只写 `wordSync` 会让手工成果在桌面**退化成整行亮**；
- `src/Music.cs` 新增 `SetSpeed(double)` 包装 `_player.SpeedRatio` 并暴露属性；
- 打拍期临时加密 `musicTick`（50–60ms）、禁止自动切下一首、拦截全局 Escape（`app.js:3003-3008` 会触发 `renderAll()`）
  与 Space、草稿防丢暂存；保存后即时 `ApplyLyricDoc` + `SendLyricDoc`，并同步备份 `.yrc` 到
  `<exe>\data\lyrics-manual\` 防库损；
- 测试 `core/test/lyric-route.test.mjs` 钉死：`qsVersion` 升级、`qs=off/auto`、`refresh=1`、`qsRetry`
  **均不可覆盖手工逐字**。

##### 打拍的两个已定位技术坑

1. **`ui/app.js:1912` `interpPos()` 按 1.0x 线性外推**，开 `0.5x/0.75x` 时每个 250ms tick 会产生
   最高 60–125ms 锯齿误差 → 插值必须乘 `speedRatio`。
2. **远程流媒体频繁小步 Seek + 变速易缓冲卡顿**（VBR MP3 尤甚）→ 打拍模式优先用本地/已下载缓冲文件。

##### 顺带发现的现存缺陷（P0 顺手核查）

`core/api.mjs:235-240` 汽水 KRC 增强成功后**只写了 `wordSync='qs'`，没写 `wordByWord`** ——
可能导致部分歌曲逐字不生效。修复时一并补上并回归。

#### 5.5.4 优先级结论（采纳）

| 优先级 | 内容 | 理由 |
|---|---|---|
| **P0（前置）** | 先清 §5.3.1 壁纸卡死 + §5.3.2 切壁纸误注歌词，顺手核查汽水 `wordByWord` 标记 | 稳定性缺陷优先；且避免在 `MainWindow.cs`(4202 行)/`ui/app.js`(3121 行) 拆分前继续堆高交互逻辑 |
| **P1（最高 ROI）** | 歌词导出 + `lyric_manual` 独立存储/防覆盖 + **手动导入外部 `.lrc/.yrc`** | 改动小、零版权风险；内置打拍器上线前，用户可先用外部工具做好再导入，**立刻解决当前痛点** |
| **P2** | 单曲音频下载 + 本地播放自动加载同目录同名歌词 | 底座现成、实用度高；为 P3 提供零卡顿本地音源，形成闭环 |
| **P3** | 内置轻量逐词打拍界面 | 待 M38 拆分后作为独立模块（`ui/lyric-tap.js` + `MainWindow.LyricTap.cs`）开发，复用 P1 存储与 P2 本地音频 |

---

## 5.6 M38 面板视觉参考（2026-11-30 用户提供）

> **参考图**：`.shots/ui-ref-auradesk.jpg`（106 KB，已入库；`.gitignore` 已加例外，**不进发布包**）
> 参考对象是第三方产品 **AuraDesk v1.4.2**（"Wallpaper & Music Aesthetic Hub"）的界面截图。

### 5.6.1 参考图的可取之处（与 M38 §5.1 方向一致的）

1. **左侧固定导航栏，四个主域**：`Wallpaper Hub & Playlists` / `Music Library & Lyrics` /
   `Desktop Aesthetics Settings` / `AI Workbench`。
   → 对应本项目 §5.1 的「去盒子套盒子」：把散落的功能收拢到 4 个一级域，每个域只留自己的东西。
2. **顶部一条全局搜索**，占满中间宽度，右侧才是账号/状态。
   → 本项目已有同样的 `.search` + `statusDot`，可保持。
3. **内容区用「分类 chip 行」做切换**（All / Audio-Reactive / Synthwave / Cinematic / Lo-Fi / Fantasy），
   而不是再叠一层卡片。
   → 对应 §5.1「单张可切换发现条」，但**这是本项目还没做的**，可直接借鉴这个形态。
4. **卡片只在 hover/选中时才浮出操作**（心/下载 + 一句 `APPLY TO DESKTOP`），静止时干净。
   → 对应本项目「克制材质、卡片零阴影」，且能减少信息噪声。
5. **底部一条 ~72px 常驻迷你播放栏**：左曲目 + 中控制与进度波形 + 右音量/歌词/设置。
   → **正是 §5.1 第 3 条规划的「迷你播放栏」**，这张图给了明确的布局与尺寸参考。

### 5.6.2 颜色方向（2026-11-30 用户追加指示，**覆盖本节初版**）

> 初版我写的是「不引入紫粉霓虹渐变」。**用户随后明确改口，以本条为准。**

**用户原话**：「颜色这块不要死板，他的霓虹渐变我很喜欢，搭配上我们的情绪色主调进行渐变会有意想不到的效果吧」

**定下的方向**：
1. **霓虹渐变要借鉴** —— 参考图那套高饱和、带发光质感的渐变，是本项目视觉上缺的东西。
2. **与情绪色主调结合成渐变** —— 不是二选一，而是让**情绪色充当渐变的主色调来源**，
   霓虹质感负责饱和度与发光；换歌 → 情绪色变 → 整条渐变跟着变。
3. **不要死板** —— 明令禁止把参考图的紫粉配色直接搬成固定色板。

**边界（保留的约束）**：
- 情绪色仍是 hue 来源，渐变从它出发**向邻近色相展开**，不固定色值。
- 霓虹感靠高饱和 + 发光质感实现，**不等于给内容卡片加 `box-shadow`**（卡片零阴影这条仍守，
  发光应做在氛围层/舞台层，而非卡片本体）。
- 中性墨阶外壳保留；霓虹只用于需要氛围的位置（预览舞台、迷你播放栏、卡片 hover 态等）。
- **不推倒** `M35 v2` token 体系，在其上扩展渐变能力。

**仍不照搬**：
- `WALLPAPER SYNC ON` 这类模糊开关 → 本项目要求语义明确、可 ini 回滚。
- `PRO` 付费标识 / 账号体系 → 与本地工具定位无关。

**交接要求**：实现方需在交接单里说明「渐变是怎么从情绪色推导出来的」（哪个变量、什么算法），
以便后续调整与验收。

### 5.6.3 落地要求

- **形态借鉴 + 渐变扩展**：照 §5.6.1 的**信息架构与布局**改；颜色按 §5.6.2 新方向——
  在现有 v2 token 之上扩展「情绪色驱动的霓虹渐变」，不推倒重建、不固定紫粉色板。
- 尺寸参考：左导航 ~230px、底部播放栏 ~72px、内容区卡片保持 16:9。
- 不引入任何 npm 构建链、不换框架（仍 `ui/index.html` + `app.js` + `style.css` 三文件 + `Flatten()` 内联）。
- 保持既有 `m18`/`m26`/`m34`/`m35` DOM 选择器契约，否则四套验收会挂。
- 🚧 门禁不变：**用户目检认可 v2 后**才单独 commit 删 `ui_theme=v1` 残留（§5.1 第 4 条）。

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
