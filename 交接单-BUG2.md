# 交接单 · Bug「双击应用壁纸，卡片状态变了但桌面画面没变」

- **范围**：仅分析与修改 C# 源码（`src/DesktopHost.cs`、`src/Surface.cs`、`src/Sources.cs`、`src/Engine.cs`）并产出本交接单；严格未执行 `git`、`build.cmd`、部署、启动 `penguin-wall.exe` 或运行测试套件（均交由 Alma 执行）。
- **约束遵守**：纯 C# 5 语法（已静态核对 `s9_violation=False`、`out_var=False`、`nameof=False`，无 `=>`、无 `?.`、无 `$"..."`、无元组解构）；零 npm 依赖；保留各文件既有换行风格；未改动 `docs/upgrade-plan.md`、`build.cmd`、`ui_theme` 或既有 DOM 选择器/日志契约。

---

## 一、根因判断

结合 17:36 日志（`engine: apply` → `pointer: forwarding mouse ...` → `web: file:///.../极光雪原/index.html`，期间无 `engine: rebuild` / `attach:` / `surface`）与对 WPF `HwndSource`、`Microsoft.Web.WebView2.Wpf.WebView2`（已用 `ildasm` 核实 IL）、`DesktopHost`、`Surface`、`Engine` 的源码分析，问题集中在**两条代码缺陷**与**一条可观测性缺口**：

1. **宿主与 Surface 存活健康检查过弱，复用失效或漂移的 `WorkerW` / `Surface` 时不会重建**：
   - `Engine.Housekeeping()`（`src/Engine.cs:1534` 原判断）只检查 `Native.IsWindow(_host)` 与 `DesktopHost.Progman == _progman`；`Engine.Apply()` 更是直接复用现有 `_surfaces` 调用 `ApplyAll()` → `surface.Load(source)`，完全不核查宿主的实时桌面树与渲染状态。
   - 在 Win11 26H1（Progman 子 `WorkerW` 布局）下，一旦出现 `WorkerW` 被 Explorer/DWM 隐藏（`IsWindowVisible(_host) == false`）或新建另一层 `WorkerW` 替换活跃壁纸层、或 `Surface` 句柄丢失 `WS_VISIBLE` / 被隐藏 / 脱离预期父窗口（`GA_PARENT` 漂移） / 矩形失效 / 屏幕数变化，`IsWindow(_host)` 仍为 `true`，导致双击应用壁纸继续把新内容挂进已看不见的旧壳里。
   - `DesktopHost.FindWorkerChildBehindDefView()`（`src/DesktopHost.cs:125`）原先只取紧邻 `SHELLDLL_DefView` 后的第一个 `WorkerW` 而未检查可见性。
2. **复用 `Surface`（已重设父级为 `WS_CHILD` 的 `HwndSource`）替换 `WebView2` 时，缺少跨步的布局/子窗口尺寸同步与 DWM 重绘闭环**：
   - `Surface.Load()` 销毁旧 `WallpaperSource`、清空 `_stage.Children` 后把新建 `WebView2` 加进既有 `_stage`（宿主为 `HwndSource`，无 WPF `Window`）。
   - 对 `Microsoft.Web.WebView2.Wpf.dll` 与 `PresentationFramework.dll` 的 IL 分析确认：`WebView2.OnWindowPositionChanged` 通过 `HwndHost.UpdateWindowPos()` → `CoreWebView2Controller.Bounds` + `NotifyParentWindowPositionChanged()` 同步子窗口；且 `EnsureCoreWebView2Async` 为异步初始化，初始化就绪与导航完成时原先没有主动触发 `UpdateLayout()` / `UpdateWindowPos()`，也没有校验并修正原生子窗口句柄尺寸/可见性、`CoreWebView2Controller.Bounds` / `IsVisible`、以及对 `Surface` / `_host` 执行 `SetWindowPos` + `RedrawWindow`。
   - 同时 `Initialise()` 与 `OnNavigationCompleted()` 在异步等待期间缺少 `_disposed` 守卫。
3. **可观测性缺口**：
   - 既有日志只有 `engine: apply`、`pointer: forwarding`、`web: <uri>`，完全没有打印 `Surface` 实值状态（`hwnd/parent/vis/styleVis/hostVis/rect`）、`WebView2` 原生窗口与 `CoreWebView2Controller.Bounds/IsVisible/ParentWindow`，以及导航完成事件是否真正到达，导致无法直接从现场日志区分「`WorkerW` 被替换/隐藏」还是「新 `WebView2` 子窗口没同步尺寸或重绘」。

---

## 二、改动文件与具体变更点

### 1. `src/DesktopHost.cs`
- **`FindWorkerChildBehindDefView(progman, defView)`**（L125–141）：在 `SHELLDLL_DefView` 之后遍历最多 16 个 `WorkerW` 子窗口，优先返回可见（`Native.IsWindowVisible(cur)`）的 `WorkerW`，否则回退第一个；保留原兜底与警告日志。
- **新增 `IsHostHealthy(progman, host, expectVisible, out reason)`**（L143–192）：逐项校验 `progman` 有效性/未更换、`host` 有效性、若挂载时可见则当前仍可见（`host hidden`），以及 Win11 新布局/传统布局下当前活跃 `WorkerW` 是否仍是已挂载的 `_host`（`workerW changed`）。

### 2. `src/Surface.cs`
- **新增字段**（L25、L31）：`_visibleAtAttach`（记录 `Create()` 时窗口可见性）与 `EnsureSwapPresentation = true`（挂 `surface_health_check` 控制）。
- **新增 `IsHealthy(expectedHost, out reason)`**（L144–182）：检查 `_source.Handle` 有效、`GA_PARENT` 未偏离预期父窗口、`WS_VISIBLE` 未被清除、若初始可见则仍 `IsWindowVisible`、且窗口矩形宽高 `> 0`。
- **新增 `DescribeState()`**（L184–212）与 **`EnsurePresentation(reason)`**（L214–236）：输出 `hwnd/parent/vis/styleVis/hostVis/rect/susp`；切壁纸及源就绪时强制刷新 `_stage.UpdateLayout()`，对 `Surface` 补一次 `SetWindowPos(..., HWND_TOP, SWP_NOACTIVATE | SWP_SHOWWINDOW)` 并对 `Surface` 与 `_host` 执行 `RedrawWindow`。
- **更新 `Load(source)`**（L109–142）：接入 `_content.VisualReady` 回调、添加后执行 `_stage.UpdateLayout()`、`Start()` 后执行 `EnsurePresentation("load")` 并记录 `surface: load <Type> (<DescribeState>)`。

### 3. `src/Sources.cs`
- **`WallpaperSource`**（L29–35）：新增 `public Action<string> VisualReady;` 与 `RaiseVisualReady(string reason)`。
- **`WebViewSuspendHelper.SyncLayoutAndBounds(view, pixelWidth, pixelHeight, visible)`**（L625–699）：依次触发 `view.UpdateLayout()`、`view.UpdateWindowPos()`，检查并按需修复 `WebView2` 原生窗口句柄可见性/矩形及 `CoreWebView2Controller.Bounds` / `IsVisible`，调用 `NotifyParentWindowPositionChanged()` 与 `RedrawWindow`，返回诊断串。
- **`WebWallpaper`**（L737、L814–904、L1420–1425）：
  - 新增 `SyncLayoutOnReady = true`（挂 `surface_health_check` 控制）；
  - `Initialise()` 在关键 `await` 后与 `OnNavigationCompleted()` 入口增加 `if (_disposed) return;` 守卫；
  - `Initialise()` 就绪、`OnNavigationCompleted()` 导航成功、`Resume()` 恢复可见时调用 `SyncLayoutAndBounds` 并通知 `RaiseVisualReady`，打印 `web: layout ...` 与 `web: nav-ready ...` 诊断日志（原有 `web: <uri>` 行保持不变）。

### 4. `src/Engine.cs`
- **新增配置与回滚/兜底开关**（L50–51、L73–74、L227–228、L339–340）：
  - `surface_health_check`（默认 `1` / `true`）：开启宿主与 Surface 健康检测、`Surface.Load` 呈现刷新、以及 `WebWallpaper` 布局/边界同步；设为 `0` 可一键回退旧行为。
  - `apply_rebuild_surface`（默认 `0` / `false`）：切壁纸前逃生/排障开关；设为 `1` 时每次 `Apply()` 强制重建 `Surface` 与重挂桌面。
  - 启动策略日志 `engine: policy ...` 追加输出 `surface_health_check=... apply_rebuild_surface=...`。
- **`CheckDesktopSurfaceHealth(out reason)`**（L572–598）：联合检查 `DesktopHost.IsHostHealthy`、屏幕数量一致、以及每块 `Surface.IsHealthy`。
- **`Apply(id, persist)`**（L600–647）：在非预览/非 `--test-surface` 模式下，若 `ApplyRebuildSurface` 开启或健康检查失败（打 `engine: apply detected unhealthy surface (...), rebuilding`），直接走 `Rebuild()`；健康时走原复用路径并由 `ApplyAll()` 同步两个开关。
- **`Housekeeping()`**（L1542–1554）：在原 `_host` 句柄判活之后补充宿主/Surface 健康复检（3 秒退避防抖），异常时自动 `Rebuild()`（`housekeeping: desktop surface unhealthy (...), re-attaching`）。

---

## 三、ini 开关说明（回滚与逃生）

- `surface_health_check=0`：关闭本次新增的健康检测、换源重绘与 `WebView2` 边界同步逻辑，回退到改前行为。
- `apply_rebuild_surface=1`：若实机在极端 Win11 DWM 场景下复用同 `HwndSource` 仍偶现不刷新，可开启此项让每次 `Apply` 直接重建 `Surface`。

---

## 四、建议 Alma 执行的编译与自动化验证

1. **编译并部署**：
   - `cmd /c build.cmd`（核对 `BUILD OK` 与 `DEPLOYED`）
2. **边车单测**：
   - `node --test "core/test/*.test.mjs"`
3. **回归套件**（按 H31 纪律挂 `tests/lib/ini.mjs` 挪盘盾）：
   - `tests/m39/run.mjs --dry` 与 `tests/m39/run.mjs`
   - `tests/m26/run.mjs`（含点击应用按钮后状态切换）
   - `tests/m28/run.mjs`
   - `tests/m30/run.mjs`
   - `tests/m34/run.mjs`
   - `tests/m40/run.mjs`

---

## 五、真机手测 Checklist

1. **双击切壁纸实测（主桌面复现场景）**：
   - 打开面板，在「极光雪原」（web）、「参数演示」（web）、视频壁纸、图片壁纸之间连续双击切换 5 次以上；
   - 核对卡片高亮标记与桌面实际画面同步切换，不再出现「卡片变了但桌面画面没变」。
2. **日志诊断核对（`penguin-wall.log`）**：
   - 每次切换应看到：`engine: apply ...`、`surface: load ... (hwnd=... parent=... vis=1 styleVis=1 hostVis=1 rect=...)`、`web: layout hwnd=... hw=... hwVis=1 ctrl=... ctrlVis=True ...`、`web: nav-ready ...`；
   - 若复现时桌面宿主/Surface 曾被系统改写或隐藏，日志会明确出现 `engine: apply detected unhealthy surface (...), rebuilding` 或 `housekeeping: desktop surface unhealthy (...), re-attaching` 并自动自愈。
3. **最小化/托盘唤醒后切换**：
   - 面板收进托盘休眠（`ui: panel dormant`）后从托盘唤起，再次双击另一张壁纸，确认桌面画面与面板状态均正常更新；
   - 如仍发现极端场景下复用 `Surface` 不刷新，把现场 `penguin-wall.log` 中 `surface: load` / `web: layout` / `web: nav-ready` 三行回传分析，并可临时设 `apply_rebuild_surface=1` 验证对比。
