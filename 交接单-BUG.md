# 交接单 · Bug 1 & Bug 2 根因定位与修复（`7dd3726` 回归）

- **范围**：仅修改源码（`src/Engine.cs`、`src/Sources.cs`）并输出本交接单；未执行 `git`、`build.cmd`、部署、启动 `penguin-wall.exe` 或运行测试套件。
- **语法/依赖约束**：纯 C# 5 语法（无 `$"..."`、`?.`、`out var`、元组解构、`=>`）、零 npm 依赖。

---

## 一、根因判断（基于 `627bb1c..7dd3726` 与源码核查）

### 1. Bug 1：不开音乐切视频壁纸黑屏
1. **视频解码路径被「是否注歌词」绑死**：
   - `7dd3726` 为修 §5.3.2，在未播音乐时把 `wantDesktopLyrics` 设为 `false`，但 `Engine.BuildVideo()`（`src/Engine.cs:1029-1030`）里的 `preferPage = pageOk && (wantLyrics || NoDecoder(facts) || _pageFallback.Contains(id))` 依赖 `wantLyrics` 把 H.264 MP4（如 `kuroha3.mp4`）送进 Chromium 媒体页。
   - 一旦 `wantLyrics=false`，所有 Chromium 可解的 H.264/MP4 全部改道走 `VideoWallpaper`（WPF `MediaElement` / `mode=wpf`）。
2. **WPF `MediaElement` 在 `WorkerW` 子窗口静默黑屏**：
   - 日志实证 `kuroha3.mp4`（2560×1440 H.264 `audio=none`）触发了 `video: opened`，说明 Media Foundation 读到了元数据，但渲染层面未出画（也未触发 `MediaFailed`，所以不会自动切回 Chromium）。
   - 同时 `VideoWallpaper` 仅在构造时 `Start()` 调一次 `Play()`，`MediaOpened` 回调未补调 `Play()`，也没有位置停滞回退检测。

### 2. Bug 2：视频壁纸卡死在 `play:5.019`、`Resume()` 救不活
1. **看门狗首次采样把 `_watchdogRecoveries` 清零**：
   - `WebWallpaper.TickWatchdog()` 在第一次采样时 `_watchdogLastTime == -1` 落进 `else` 分支并清零 `_watchdogRecoveries`，导致日志永远是 `recoveries=0`，无法升级恢复策略也无法进入冷却退避。
2. **假播放态下 `Resume()` 全是空操作**：
   - 日志证据 `state=play:5.019`、`wasSuspended=False`、`coreSuspended=False` 说明底层 Chromium 没被 `TrySuspendAsync` 挂起、`ctrl.IsVisible` 为真、且 `<video>` 自身属性 `v.paused === false`，只是视频解码/DWM 合成帧流停摆。
   - 此时 `Resume("watchdog-freeze")` 既不调 `core.Resume()`，发的 `v.play()` 对 `paused===false` 的 `<video>` 也是 No-Op，导致连续重挂无效、永远停在 `5.019`。
3. **可疑退出日志 `lyric: post failed ... 无法访问已释放的对象`**：
   - 关闭应用时 WPF 先销毁子 `WebView2`，随后 `Engine.Dispose()` 无条件调用 `ApplyLyricDoc(EmptyLyric())`，向未注歌词的 `media-page` 投递消息时触发 `ObjectDisposedException`。

---

## 二、改动文件与具体变更点

### 1. `src/Engine.cs`
- **新增配置与回滚开关 `video_prefer_page`**（默认 `auto`，白名单 `auto` / `1` / `0`，记录于启动日志 `engine: policy ... video_prefer_page=...`）：
  - `auto`（默认）：只要非 `--no-lyrics` 命令行模式，`ShouldPreferVideoPage()` 返回 `true`，保持与 `7dd3726` 之前一致的「Chromium `media-page` 优先解码视频」策略，同时 `wantLyrics=false` 时不注入歌词脚本（`media-page video ... (no lyrics, the page only decodes the video)`）；带 `--no-lyrics` 时保留既有 `mode=wpf` 路径（兼容 `tests/m28/run.mjs` 编码矩阵）。
  - `video_prefer_page=0`：一键回滚为强制仅在有歌词/缺系统解码器/回退时才进媒体页。
  - `video_prefer_page=1`：强制所有 Chromium 支持格式始终优先走媒体页。
- **优化 `Engine.Dispose()`**：仅当 `_desktopLyricsInjected || _overlay != null` 时才在退出前下发 `EmptyLyric()` 与等待 160ms。

### 2. `src/Sources.cs`
- **加固 `VideoWallpaper`（WPF `MediaElement` 路径兜底）**：
  - `MediaOpened` 若处于播放态补调一次 `_media.Play()`；
  - 新增 4 秒单次停滞检测 `_stallTimer`（`StartStallCheck` / `StopStallCheck`）：若 `MediaOpened` 后 4 秒 `_media.Position` 仍 `< 50ms`，记录 `video: wpf opened but stalled at 0ms ..., falling back` 并触发 `RaiseFailed(...)`，自动走 `Engine.OnSourceFailed` 回退到 Chromium `media-page`（`video_prefer_page=0` 或 `--no-lyrics` 下也不再静默黑屏）。
- **修复 `WebWallpaper` 看门狗与三级递进恢复**：
  - `WebViewSuspendHelper` 抽取 `ControllerOf()` 并新增 `BounceVisible(WebView2)`（执行一次 `ctrl.IsVisible = false; ctrl.IsVisible = true;` 刷新 WebView2 合成器帧驱动）。
  - `WebWallpaper.Environment()` 禁用特征追加 `BackgroundVideoTrackOptimization`，避免后台窗口静音视频轨被 Chromium 主动停帧。
  - `WebWallpaper.Post()` 单独捕获 `ObjectDisposedException`，置 `_disposed = true` 并停看门狗，消除退出时的误导报错日志。
  - `TickWatchdog()` 探测脚本补充 `rs`/`ns`/`df(totalVideoFrames)` 诊断字段；修复首次基线采样（`!isPaused && _watchdogLastTime < 0`）不再清零 `_watchdogRecoveries`；真正推进后打 `video: freeze recovered`。
  - `TriggerFreezeRecovery(core)` 改为三级递进：
    - **L1（`attempt == 1`）**：`Resume("watchdog-freeze-L1")` + `BounceVisible` + JS `pause() -> currentTime +0.05s -> play()`；
    - **L2（`attempt == 2`）**：`Resume("watchdog-freeze-L2")` + `BounceVisible` + JS 原地 `v.load()` 并在 `loadeddata` 还原 `currentTime` 后 `play()`；
    - **L3（`attempt >= 3`）**：`BounceVisible` + `core.Reload()` 整页强恢复，并附带 20s / 60s 冷却避免反复重载。

---

## 三、建议 Alma 执行的编译与自动化验证

1. **编译并部署**：
   - `cmd /c build.cmd`
2. **边车单测**：
   - `node --test core/test/`（或按 Node 24 通配写法 `node --test "core/test/*.test.mjs"`）
3. **回归套件**（挂 `tests/lib/ini.mjs` 挪盘盾）：
   - `tests/m39/run.mjs --dry`（核 C# 5 语法门禁与部署一致）& `tests/m39/run.mjs`
   - `tests/m28/run.mjs`（验证 `--no-lyrics` 下 `mode=wpf` 与 `--lyrics` 下 `media-page` 均不回归）
   - `tests/m40/run.mjs`
   - `tests/m30/run.mjs`
   - `tests/m22/run-c2.mjs` & `tests/m22/run-c3.mjs`
   - `tests/m34/run.mjs`

---

## 四、真机手测清单

1. **Bug 1 验证**：
   - 不放任何音乐（保持「桌面歌词：开」），依次切换到 `kuroha3.mp4`、`ETHEREAL BLOSSOM_1.mp4` 及图片/网页壁纸。
   - 预期：所有视频正常出画、不黑屏；日志对视频打 `lyric: mode=media-page video ... (no lyrics, the page only decodes the video)`，切壁纸不出现 Demo 歌词残影。
   - 回滚测试：在 `penguin-wall.ini` 设 `video_prefer_page=0` 切到 `kuroha3.mp4`，若走 WPF 卡在 0ms 应在 4 秒后自动记录 `stalled at 0ms ... falling back` 并切到网页引擎出画。
2. **Bug 2 验证**：
   - 让视频壁纸持续运行一段时间，并再测「重启 → 缩小窗口 → 右键托盘不点项」。
   - 预期：视频持续播放不卡死；若偶发 Chromium 停帧，5 秒内触发 `video: freeze detected (... rs=.. ns=.. df=.. attempt=1)` 并经 L1/L2/L3 自动恢复（随后打印 `video: freeze recovered`）。
3. **退出日志验证**：
   - 未放音乐状态下右键托盘「退出」，核对 `penguin-wall.log` 末尾不再出现 `lyric: post failed ... 无法访问已释放的对象`。
