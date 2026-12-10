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
| **BUG-012** | 阅读器书源调试器 & 影视源调试器 | 阅读器书源调试器与影视源调试器均疑似不工作 | 两个调试器各步骤均可正常触发执行并输出调试结果与日志 | 2026-12-10 | 🟢 **已编码待验** |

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

### BUG-012 · 阅读器书源调试器与影视源调试器均疑似不工作

- **用户反馈**：阅读器书源调试器与影视源调试器均疑似不工作。
- **已实证根因**：
  - [app.js](file:///e:/workspace/penguin-wall2/ui/app.js#L187-L195) 全局 `document.addEventListener("click", ...)` 在分发给 `PW.handleVideoClick` / `PW.handleReaderClick` 之前，使用了一串硬编码的 `event.target.closest("...")` 选择器白名单，未命中直接 `return`；
  - 该白名单遗漏了阅读器工作台/调试器（`[data-rdstudio-action]`、`[data-rdstudio-allow-host]`、`[data-rdstudio-aimode]`）、影视工作台/调试器（`[data-studio-action]`、`[data-studio-allow-host]`、`[data-studio-aimode]`、`[data-video-edit]`）以及同类点击属性（`[data-video-overlay]`、`[data-video-set]`、`[data-rd-para]`），导致真机点击按钮时事件在顶层即被丢弃；此前单测绕过 `app.js` 直接调用 `handle*StudioClick`，未能覆盖该链路；
  - 此外 `runDebug()` 在草稿 JSON 语法错误时缺少 `toast` 提示，且 `/v1/reader/debug` / `/v1/video/debug` 异步调用缺少 `.catch` 兜底（若发生异常会卡在 `debugBusy = true`）。
- **修复要点**：
  - [app.js](file:///e:/workspace/penguin-wall2/ui/app.js#L188)：补全 `event.target.closest(...)` 点击白名单，纳入上述全部工作台、调试器及同类遗漏属性；
  - [views-reader-studio.js](file:///e:/workspace/penguin-wall2/ui/js/views-reader-studio.js#L281-L345)、[views-video-studio.js](file:///e:/workspace/penguin-wall2/ui/js/views-video-studio.js#L167-L226)：`runDebug()` 增加 JSON 解析失败 `toast(..., "warn")` 提示与 `.catch(...)` 异常兜底（复位 `debugBusy = false` 并写入错误日志）；
  - [bug-012.test.mjs](file:///e:/workspace/penguin-wall2/core/test/bug-012.test.mjs)：新增 `app.js` click 委托静态完整性审计与端到端沙盒回归测试。
- **验收判据**：在控制面板「阅读 → 写源工作台」与「影视 → 写源工作台」（及影视源列表「编辑/调试」）点击「开始调试」、白名单一键加入、AI 模式切换等按钮时，均可正常发起 `/v1/reader/debug` 与 `/v1/video/debug` 请求并返回每步解析结果与日志，异常时不卡死。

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
