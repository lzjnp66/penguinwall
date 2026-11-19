# M25 实施方案 · 下发频率 + 播放条（落地前准备）

> 写于 M30 已落地但**未 commit**期间。本文档只做规划，不含任何已落地的实现改动。
> **背景更新（2026-11-18 晚）**：M30 验收首轮**已跑完且失败**——`E:\tools\media-test\m30\acceptance-run.log` 尾部 `12 FAILURE(S) (47/59)`。失败大头是 E5「找到面板窗口（标题「企鹅壁纸」）」定位失败，连锁 E6 / F1~F6；另有 B2（置顶关时歌词仍可见）、C7（重启后歌词仍浮在记事本上）两条真判据失败。**另一线程的工程师正在排查 M30**（m30 目录是他的现场，只读）。M25 编码继续冻结；本次只把 §8 决策定稿、并让验收脚本骨架与定稿对齐。
> 依据：`docs/upgrade-plan.md`（v2.5，§2.7 / §1 G12 / §3；原仓库外 `E:\deepseekworkspace\penguin-wall-upgrade-plan.md`，2026-11-18 移入仓库）、
> `docs/upgrade-plan-v1-archived.md`（v1 §6.2，行 637–653；§5.2/5.5/5.6 音频契约；行 983–1000 伪代码；原仓库外归档件同日移入；文档整理时已删除，原文取回：`git show 61b2b43:docs/upgrade-plan-v1-archived.md`）、
> 仓库 `HANDOFF.md` §5 第 2 项、`PLAN.md` 进度表后的路线句（PLAN 已拆分，不再按行号定位）。
> 文中行号以**当前工作区（含 M30 未提交改动）**为准；M30 commit 后可能漂移，动手时按函数名重新定位。

---

## 1. 需求原文摘录

### 1.1 v2.5 §2.7（M25 · 下发频率 + 播放条，1.5–2 天）

> `clock_hz` 默认 30（`Music.cs` 定时器 = `1000/clock_hz`）、`music_tick_ms` 默认 250、面板 `updateProgress()` 改 rAF 插值 + 进度条用 `transform: scaleX()`（不触发重排）；拖动/暂停/换歌不出现回跳。
> **验收**：10 s 内 `musicTick` ≈ 40；进度条与真实位置误差 < 50 ms；DevTools 一帧 < 2 ms；30/60 Hz 各跑一次；截图对比 1 Hz 与 4 Hz+插值。
> **旧版**：v1 §6.2（行 637–653）。

### 1.2 HANDOFF.md §5 第 2 项

> **2. M25 · 下发频率 + 播放条**（1.5–2 天）
> `clock_hz` 默认 30、`music_tick_ms` 默认 250、面板进度条改 rAF 插值 + `transform: scaleX()`（不触发重排）。
> *完成标准*：10 秒内 `musicTick` ≈ 40 条；进度条与真实位置误差 < 50 ms；DevTools 一帧 < 2 ms；30/60 Hz 各跑一次；1 Hz 与 4 Hz+插值两张截图对比。回滚：`clock_hz=25`、`music_tick_ms=1000`。

### 1.3 v1 §6.2 改法要点（行 637–653，细节权威来源）

- 新增 ini `clock_hz`，默认 **30**（可选 25/30/50/60）：`Music` 的定时器间隔 = `1000 / clock_hz`；音频分析帧率跟它一致（`audio.mjs` 接收 `fps` 参数，不再写死 25）；消息里带 `fps`/`clockHz`，页面用 `audioIndex`，不自己猜帧率。
  - **别和已有的 ini `fps` 搞混**：`fps`（`src/Engine.cs`）是**页面渲染帧率**，`clock_hz` 是**时钟消息频率**，两回事，键名分开。
- 面板新增 `music_tick_ms`，默认 **250 ms**（4 Hz）：`SendMusicTick` 按这个间隔发；位置插值放在页面——收到 tick 时记 `basePos + tickAt = performance.now()`，用 `requestAnimationFrame` 算 `pos = basePos + (now - tickAt)`，暂停/seek 立即吸附，不插值。
- 进度条改用 `transform`：`.bar-fill` 用 `transform: scaleX(ratio)`（`transform-origin:left`），滑块用 `translateX`，避免每帧改 `width/left` 触发重排；**时间文字最多 10 Hz 更新**。
- 正在播放页的**歌词高亮/自动滚动也吃同一条插值位置**，不再一秒一跳。
- 上限保护：`clock_hz` 每提高一档消息量线性增长（30 Hz × 8 段 ≈ 3 KB/s/屏，60 Hz 翻倍），默认 30 是手感和功耗的折中，60 留给"我就想最顺"。

### 1.4 目标与依赖（v2.5 §1 / §3）

- **G12**：下发频率可配（默认 30 Hz），面板播放条 rAF 插值到视觉 60 fps。
- 路线：**M30 → M25 → M22** → M23 → M24 → M29 → M20。M25 的 `fps` 要跟 M22 的 `clock_hz` 对齐（§3 依赖列）；v1 §5.2 原文："分析帧率 = `clock_hz`……两边用同一个常数，页面不猜"。
- 互斥：`MainWindow.cs`（M22/M25/M29/M30 共同触碰）、`Music.cs`/`Sources.cs`（M22+M25 共同触碰，"连着做一个人收尾"）。
- 回滚：`clock_hz=25`、`music_tick_ms=1000`（即旧行为：25 Hz 时钟 + 1 Hz 面板推送）。

---

## 2. 现状代码盘点（只读核实，函数/行号级）

| 位置 | 现状 | M25 要动什么 |
| --- | --- | --- |
| `src/Music.cs` ctor（约 L36） | `_timer.Interval = TimeSpan.FromMilliseconds(40)` 写死 25 Hz，`DispatcherPriority.Background` | 间隔改 `1000.0 / clock_hz`，提供运行中改频方法 |
| `src/Music.cs` `Pump()`（约 L270） | 每 tick 发 `Tick(positionMs, playing, durationMs)` 事件；`_ticks % 25 == 0` 时写一行 `music: tick position=… playing=…`（注释"40 ms * 25 = 1 s"） | 日志模数改 `% _hz`，**保持 1 s 一条**（既有 mNN 验收与 M30 的 `tickContinuity` 都靠这条线） |
| `src/Engine.cs` ctor L54–56 | `Fps = config.GetInt("fps", options.Fps)`，clamp 12..144 | 旁边并列读 `ClockHz`；`OnMusicTick`（L89–94）本身不动 |
| `src/Engine.cs` `SetFps`（L943） | 写 ini + `ApplyAll()`（渲染帧率要重建表面） | 新增 `SetClockHz`：**不重建表面**，只改定时器与消息字段 |
| `src/Sources.cs` `WallpaperSource.SetClock`（L50） | 基类空虚方法 | 基类加 `ClockHz` 属性（Engine 赋值） |
| `src/Sources.cs` `WebWallpaper.SetClock`（L613）/`PostClock`（L622） | 门 `if (!_lyrics \|\| !_lyricReady) return;`；消息 `{type:"penguin-clock", positionMs(_round 0.1), playing, durationMs}`；注释"25 messages a second" | `PostClock` 加 `clockHz` 字段；注释改口径。**门不动**（M22 才改"歌词开或订阅音频"） |
| `src/Sources.cs` `OnAck`（L687–722） | 每秒收渲染器 `penguin-ack`，写 `music: page drift=…ms (… index=… lines=…)` | ack 带 `clocks`（累计收到的时钟帧数）时追加进 drift 日志——验收测桌面页实际帧率的唯一通路（§8.9 已定稿加，C1 实现；见 §4.3） |
| `src/LyricOverlay.cs`（M30 新文件，未跟踪） | `LyricOverlay.SetClock` 扇出到每屏 `LyricOverlayWindow.SetClock` → `PostClock()`，消息形状与 `Sources.cs` 完全一致 | `PostClock` 同样加 `clockHz`；加 `SetClockHz` 扇出。**必须等 M30 commit 之后再动** |
| `src/MainWindow.cs` `StartMusicTimer`（L1730–1738） | `Interval = TimeSpan.FromSeconds(1)` 写死；`HandleCommand "ready"`（L386）时启动 | 间隔读 ini `music_tick_ms`；改设置时运行中调整 |
| `src/MainWindow.cs` `SendMusicTick`（L1718–1728） | `{type:"musicTick", positionMs, durationMs, playing}` | 加 `clockHz`（诊断用）；发送逻辑不变 |
| `src/MainWindow.cs` `Setting()`（L660 起） | `case "fps"` → `_engine.SetFps`；M30 加了 `case "lyricTopmost"` | 加 `case "clockHz"` / `case "musicTickMs"` |
| `src/MainWindow.cs` `SendState` settings 字典（L2910–2919） | `settings["fps"]`…M30 加了 `settings["lyricTopmost"]`（L2918） | 加 `settings["clockHz"]`、`settings["musicTickMs"]` |
| `src/Options.cs` | M30 加了 `NoLyricTopmost` + `--no-lyric-topmost` | **M25 不碰**（§8.8 已定稿：不加 CLI 覆盖，验收走 shieldIni 临时 ini） |
| `ui/app.js` `updateProgress`（L1681–1700） | 直接 `fill.style.width = …%`、`knob.style.left = …%`，每 tick 改 `mNow` 文字 | 位置部分改 rAF 插值 + `transform`；文字 ≤10 Hz |
| `ui/app.js` `paintBar`（L1671–1679）/`bindBar`（L1644–1669） | 拖动时也改 width/left | 与 rAF 共用同一个 `paintPosition()` |
| `ui/app.js` `applyMusicTick`（L1736–1742） | `S.music.positionMs = tick.positionMs` → `updateProgress(); updateLyrics();` | 改为"记基准 + 确保 rAF 在跑"，不再直接摆位置 |
| `ui/app.js` `updateLyrics`（L1290–1307） | `activeLyricIndex(lines, S.music.positionMs)`，index 变了才动 DOM/滚动 | 改吃插值位置 `interpPos()`；既有 early-out 保证每帧调用开销可忽略 |
| `ui/app.js` `seekMs`（L1322）/bar `pointerup`（L1660） | 设 `S.music.positionMs` + 发 seek | 同时**立即重定插值基准**（吸附，不回跳） |
| `ui/app.js` 设置页 fps select（L668–670）/绑定（L761–762） | `[24,30,60]` 渲染帧率 | **不动**（§8.2 已定稿：设置页不暴露这两键，只走 ini） |
| `ui/style.css` `.bar-fill`（L623）/`.bar-knob`（L624–629） | `width:0` / `left:0`，无过渡 | `width:100% + transform:scaleX(0) + transform-origin:left`；knob `left:0 + translateX` |
| `assets/lyric/lyric-layer.js`（L18–38） | **已经**是 `clock.pos + (now() - clock.at)` 插值，频率无关 | 渲染器不用改算法；只有注释/文档里的"25 Hz"口径要改 |
| `core/llm.mjs` L27 | SYSTEM 提示词硬编码"内核每 25 Hz……报时间" | **M25 不动**（§8.4 已定稿：登记为 M24 债务；C3 commit 时必须同步写进 HANDOFF.md 的 M24 条目） |
| `README.md` L269/L308/L312/L321、`docs/lyric-renderer-guide.md` L3/51/166/344、`docs/samples/lyric-sandbox.html`（40 ms 推时钟）、`docs/samples/lyric-layer-minimal.js`、`assets/lyric/layer-template.js` L11 | 多处"25 Hz / 每秒一次 / 40 ms"口径 | 文档 commit 统一改（§6 C3） |

---

## 3. 与 M30 未提交改动的重叠点 & 衔接

### 3.1 重叠矩阵（实测 `git diff`，M30 共 +183/-6 行、6 个跟踪文件 + 1 个新文件）

| 文件 | M30 未提交改动落点 | M25 落点 | 冲突程度 |
| --- | --- | --- | --- |
| `ui/app.js` | **L34 `S.settings` 默认对象同一行**加 `lyricTopmost:false`；bindSettings 里 mediaKeys 之后插绑定（~L770）；音乐页 lyric-bar 区 `bindBar(); updateProgress();` 紧前插开关绑定（~L1577） | L34 同一行加 `clockHz/musicTickMs` 默认值；fps 绑定后插两颗 select 绑定；**重写 bindBar/paintBar/updateProgress 本体** | **高**：同一行 + 相邻 hunk，并行必花 |
| `src/MainWindow.cs` | `Setting()` 加 `case "lyricTopmost"`（"lyrics" 之后）；settings 字典 L2918；ctor Activated/Deactivated；ToggleLyricTopmost/NotifyLyricTopmost 新方法 | `Setting()` 加两个 case（"fps" 之后）；settings 字典 L2910 后；StartMusicTimer/SendMusicTick（L1718–1738，M30 未碰） | **中**：同函数不同分支、字典相邻行 |
| `src/Engine.cs` | ctor 前加字段；`OnMusicTick` 加 overlay 一行；`Start()` 加恢复块；**`ApplyAll()` 尾部改 SyncLyricDocToSurfaces/RefreshOverlay**；新增 M30 方法区 | ctor Fps 旁读 ClockHz；SetFps 旁加 SetClockHz；**ApplyAll/CreateSurface 给 source 赋 ClockHz** | **中**：ApplyAll 同函数 |
| `src/Options.cs` | `NoLyricTopmost` 字段 + Parse 链一行 | 不碰（§8.8 已定稿不加 CLI） | 无 |
| `src/LyricOverlay.cs` | M30 全新文件（untracked） | PostClock 加 clockHz、加 SetClockHz | **依赖**：文件归属 M30 的 commit，M25 不能先动 |
| `src/Interop.cs`、`src/TrayIcon.cs` | M30 独占 | M25 不碰 | 无 |
| `src/Music.cs`、`src/Sources.cs`、`ui/style.css` | M30 未碰（干净） | M25 主战场 | 无（但 M22 后续也碰 Music/Sources，按规矩连着收尾） |

### 3.2 衔接步骤（顺序不可换）

1. **等 M30 返工完成**。首轮验收已跑完且失败（`12 FAILURE(S) (47/59)`：E5 面板窗口定位失败连锁 E6/F1~F6，另有 B2/C7 两条真判据失败），另一线程的工程师正在排查（m30 目录是他的现场，只读）。期间不编译、不部署、不动那 7 个脏文件——本次准备阶段的全部约束。
2. M30 收尾三件套复核（`node --test core/test/` 38/38、`cmd //c build.cmd` → BUILD OK + DEPLOYED、真程序），把 **7 个文件一次 commit**（含新文件 `src/LyricOverlay.cs`），commit 消息带验收证据（冒烟 63/63、m30/run.mjs 结果、截图路径），同步 `PLAN.md`/`README.md` 的 M30 行。
3. `git status --short` 确认干净。
4. M25 在干净基线上按 §6 的 C1→C2→C3 开工；每个 commit 独立可编译可部署、单独三件套。
5. 若 M30 验收 FAIL 需要返工：M25 继续等（`MainWindow.cs`/`app.js` 互斥），**不开并行线**。
6. M25 完成后接 M22：M22 直接消费 §4 契约（`ClockHz` 属性、`clockHz` 字段、`fps` 参数形状都已就位），`Music.cs`/`Sources.cs` 由同一个人连着收尾。

---

## 4. fps / clock_hz 契约设计（现在就定形，M22 直接接）

### 4.1 三个频率，三个键，互不混用

| 概念 | ini 键 | 默认 | 取值 | 归属 |
| --- | --- | --- | --- | --- |
| 页面**渲染**帧率 | `fps`（已有） | 30 | 12..144 clamp | `Engine.Fps` / `SetFps`，**M25 不动** |
| **时钟消息**频率（内核→壁纸页/置顶层） | `clock_hz`（新增） | **30** | 白名单 {25, 30, 50, 60}，非法值回 30 并记一条 warn 日志（§8.1 已定稿） | `Engine.ClockHz` / `SetClockHz` → `MusicEngine` 定时器 |
| **面板位置推送**间隔 | `music_tick_ms`（新增） | **250**（4 Hz） | 100..1000 clamp（回滚值 1000；§8.3 已定稿） | `MainWindow._musicTimer` |

- `clock_hz=25` + `music_tick_ms=1000` = 完整旧行为（回滚路径）。
- 面板视觉 60 fps 由页面 rAF 插值达成，**与 `music_tick_ms` 解耦**：tick 只给基准，不给帧率。
- **不加 CLI 覆盖**（§8.8 已定稿）：验收三档（默认 30 / 60Hz / 回滚 25+1000）全部走 shieldIni 临时 ini，跑完还原并摘测试键——不新增产品表面积，既有 ini 屏蔽机制够用。

### 4.2 内核侧接口形状（C# 5）

```csharp
// Engine.cs —— 与 Fps 并列
public int ClockHz { get; private set; }          // ctor: ini clock_hz → 白名单校验 → 默认 30
public void SetClockHz(int hz)                    // 校验 → Config.Set/Save → Music.SetClockHz(hz)
                                                  // → 各 surface.ClockHz / _overlay.SetClockHz(hz)
                                                  // 日志 music: clock_hz=60；不 ApplyAll、不重建表面

// Music.cs —— MusicEngine
public void SetClockHz(int hz)                    // _timer.Interval = TimeSpan.FromMilliseconds(1000.0 / hz)
                                                  // _hz = hz（Pump 日志模数 _ticks % _hz，保持 1 s 一条）

// Sources.cs —— WallpaperSource 基类
public int ClockHz { get; set; }                  // Engine 在 CreateSurface/ApplyAll 与 SetClockHz 时赋值

// LyricOverlay.cs —— M30 commit 之后
public void SetClockHz(int hz)                    // 扇出到每窗 _clockHz 字段，PostClock 用
```

### 4.3 下发协议字段（向后兼容，只加不改）

**`penguin-clock`（内核→壁纸页/置顶层，`Sources.PostClock` 与 `LyricOverlayWindow.PostClock` 两处同形状）：**

```jsonc
{
  "type": "penguin-clock",
  "positionMs": 12345.6,        // 不变（round 0.1）
  "playing": true,              // 不变
  "durationMs": 240000.0,       // 不变
  "clockHz": 30,                // M25 新增：本时钟的标称频率；页面不猜帧率
  // ---- 以下为 M22 预留的可选字段，M25 不发、渲染器不认识就忽略 ----
  "bands": [0,0,0,0,0,0,0,0],   // M22：8 段对数频段 0..255
  "energy": 0,                  // M22：全带能量 0..255
  "beat": 0,                    // M22：节拍标志 0/1
  "audioIndex": 370,            // M22：floor(positionMs / 1000 * fps)，内核用分析 fps 算好，seek 天然对齐
  "audioPending": true          // M22：分析未就绪时 true，页面据此走 M21 节拍层
}
```

**`musicTick`（内核→面板，`SendMusicTick`）：**

```jsonc
{ "type": "musicTick", "positionMs": …, "durationMs": …, "playing": …,
  "clockHz": 30 }               // M25 新增，诊断/显示用；面板插值不依赖它
```

**`penguin-ack`（渲染器→内核，每秒一条，契约 `penguin.lyric/1` 版本号不变）：**

```jsonc
{ "type": "penguin-ack", "positionMs": …, "seen": true, "version": "penguin.lyric/1",
  "clocks": 300 }               // 可选新增（§8.9 已定稿加，C1 实现）：累计收到的 penguin-clock 条数。
                                // OnAck 发现该字段时把它追加进 music: page drift 日志（clocks=300），
                                // 验收据此测"桌面页 10 s 实际收到 ≈300/600 帧"。老渲染器不带，不影响。
```

**面板设置协议：** `SendState` 的 `settings` 加 `clockHz`（int）、`musicTickMs`（int）；前端 `{cmd:"setting", key:"clockHz"|"musicTickMs", value:N}`，走既有 `Setting()` 分发。

### 4.4 M22 侧契约（M25 只定形状，不实现）

- 边车 `core/audio.mjs`：`analyse({trackKey, url, durationMs, fps})` —— **`fps` 参数 = 内核请求时的 `ClockHz`**，不再写死 25（v1 §6.2 原文要求）。
- 路由（沿用 v1 §5.4 形状）：
  - `POST /v1/audio/analyse {trackKey, url, durationMs, fps, force?}` → `{ok, status:"analyzing"|"ready"}`
  - `GET /v1/audio/analysis?track=source:id` → `{ready, status, frames, fps, bands, version, data(base64)}`
- 缓存表 `audio_analysis`（v1 §5.3 schema 已含 `fps integer not null` 列）：**缓存行的 `fps` ≠ 当前 `clock_hz` 时作废重析**（M25 把默认从 25 提到 30，M22 落地时旧缓存自然失效，无需迁移）。
- 内核 `src/Audio.cs`（M22 新建）：`Request(trackKey, url, durationMs)` 内部带 `fps = Engine.ClockHz`；`FrameAt(positionMs)` 用**缓存行自己的 fps** 算索引；`SetClockHz` 改频后由 M22 决定是否触发重析（契约上允许）。
- `SetClock` 的门（`!_lyrics || !_lyricReady`）**M25 不动**，M22 按 v1 §5.5 改成"歌词开或页面订阅音频"。
- 降级链不变：分析就绪 → 只有 beat → M21 词时间节拍层 → 静态。`clockHz` 字段任何阶段都在，页面永远不猜频率。
- 提示词：M24 外置模板用 `{{clockHz}}` 占位符由内核注入实际值（v1 §6.1）；M25 期间 `core/llm.mjs` L27 的"每 25 Hz"失真是**已登记的 M24 债务**（§8.4 已定稿不动；C3 commit 时同步写进 HANDOFF.md 的 M24 条目，见 §8.4 债务登记）。

---

## 5. 播放条：UI 落点（ui/app.js）与 C# 数据通路

### 5.1 数据通路（一条线，不新增定时器）

```
MediaPlayer.Position（唯一真相，Music.cs Pump 按 clock_hz 采样）
  ├─→ Engine.OnMusicTick ─→ Surface.SetClock ─→ WebWallpaper.PostClock（penguin-clock + clockHz）
  │                      └─→ LyricOverlay.SetClock（M30，同形状）
  └─→ MainWindow._musicTimer（music_tick_ms，独立 DispatcherTimer）
        └─→ SendMusicTick（musicTick + clockHz）─→ app.js applyMusicTick
              └─→ 记基准 tickBase{pos, at=performance.now(), playing}
                    └─→ rAF 循环 interpPos() = playing ? pos + (now - at) : pos
                          ├─→ paintPosition()：fill.transform=scaleX(ratio)、knob.transform=translateX(px)
                          ├─→ mNow 时间文字（≤10 Hz：floor(pos/100) 变了才写）
                          └─→ updateLyrics()：activeLyricIndex(lines, interpPos())（index 变了才动 DOM）
```

与 `assets/lyric/lyric-layer.js` 的 `position()` 是**同一套插值算法**（v2.5 §2.10 第 3 条"和桌面层、播放页同一套"的延续）。

### 5.2 app.js 改动清单（函数/字段级，ES5：var + function）

| 新增/改动 | 内容 |
| --- | --- |
| 新增模块级 `tickBase = {pos:0, at:0, playing:false, seen:false}` | tick 基准；`nowMs()` = performance.now 回落 Date.now |
| 新增 `interpPos()` | `seen ? (playing ? pos + (nowMs()-at) : pos) : 0`，clamp 到 [0, duration] |
| 新增 `paintPosition(posMs)` | 唯一画条函数：`fill.style.transform = "scaleX("+ratio+")"`；`knob.style.transform = "translateX("+Math.round(ratio*barWidth)+"px)"`；barWidth 在 render/resize 时缓存，不每帧 gBCR |
| 新增 `progressLoop()` + `ensureProgressLoop()` | rAF 循环：view 离开 music/player 或 `document.hidden` 自停（rafId=0）；`!musicDragging` 时 paintPosition(interpPos())；updateLyrics()；时间文字 ≤10 Hz。**每帧经全局 requestAnimationFrame 重新请求**（验收驱动可包一层量耗时） |
| 改 `applyMusicTick` | 更新 S.music 三字段（保留 4 Hz 权威值供其他消费方）→ 重定 tickBase → ensureProgressLoop()；不再直接摆位置 |
| 改 `applyMusicState` | 换歌/暂停/seek 的权威快照：重定 tickBase（吸附）；换歌清 dragging（既有逻辑保留） |
| 改 `seekMs` / bar `pointerup` | 发 seek 的同时 `tickBase.pos = 目标ms; tickBase.at = nowMs()`——**立即吸附，等内核 tick 期间不回跳** |
| 改 `paintBar(ratio)`（拖动中） | 转调 `paintPosition(ratio * musicDuration())`，与 rAF 同一支画笔 |
| 改 `updateProgress()` | 保留非位置职责（mDur、播放钮图标）+ 立即对齐一次；位置交给 paintPosition(interpPos()) |
| 改 `updateLyrics` | `activeLyricIndex(lines, interpPos())`；既有 `index === lyricShown` early-out 不动（每帧调用便宜） |
| 改 `S.settings` 默认（L34） | 加 `clockHz: 30, musicTickMs: 250`（**与 M30 的 lyricTopmost 同一行，必须在 M30 commit 后改**） |
| 设置页 | **不动**（§8.2 已定稿 ini-only）：不加 select、不加绑定。`S.settings` 默认值与 `SendState` 字段照加（协议/诊断用，不上设置页） |

### 5.3 style.css 改动

```css
.bar-fill { /* width:0 改 */ width:100%; transform:scaleX(0); transform-origin:left center; will-change:transform; }
.bar-knob { /* left 保持 0，位置全走 */ transform:translateX(0); will-change:transform; }
```

渐变随 scaleX 拉伸是 v1 指定做法的已知代价（可接受）；`will-change` 提升合成层，每帧零重排。

### 5.4 不回跳的三条保证（验收 D 组对着测）

1. **拖动**：dragging 期间 rAF 不画（既有 `musicDragging` 门），松手瞬间基准吸附到目标。
2. **暂停**：`playing:false` 的 tick/state 到达即冻结在权威位置；插值项归零。
3. **换歌**：`applyMusicState` 换歌分支重定基准 + 清 dragging；旧歌的在途 tick 不会把新歌拉回去（基准以最新权威消息为准）。

---

## 6. Commit 划分（3 个，每个独立可编译可部署）

| # | 边界 | 文件 | 验证 |
| --- | --- | --- | --- |
| **C1 `M25a: clock_hz + music_tick_ms 内核下发频率`** | 内核与协议全落地：ini 白名单校验（不加 CLI，§8.8）、Music 定时器、Engine.ClockHz/SetClockHz、Sources/LyricOverlay 的 clockHz 字段、MainWindow 定时器/Setting/SendState/musicTick 字段、ack clocks 透传（§8.9 已定稿加）。**面板仍是旧 width 渲染**——4 Hz 跳但功能正确，中间态可部署 | `src/Music.cs` `src/Engine.cs` `src/Sources.cs` `src/LyricOverlay.cs` `src/MainWindow.cs` | 三件套 + 回归 m10/m11/m17/m21/m30（时钟契约只加字段；`music: tick` 1 s 口径不变） |
| **C2 `M25b: 面板 rAF 插值 + transform 播放条`** | 手感落地：app.js 插值/画笔/歌词同频、style.css transform（设置页不动，§8.2 已定稿 ini-only）。C1 的协议字段在此被消费 | `ui/app.js` `ui/style.css` | 三件套 + **m25/run.mjs 完整验收** + 回归 m18/m26（面板渲染）；注意 H6：改 ui 必须重新 build.cmd 才生效 |
| **C3 `M25c: 文档与频率口径对齐`** | 文字与事实一致：README（L269 协议表 musicTick 频率、L308"每秒一条"、L312/321"25 Hz"、ini 表加两键）、docs/lyric-renderer-guide.md（L3/51/166/344）、docs/samples/lyric-sandbox.html（40 ms→33 ms 或可配）、lyric-layer-minimal.js 与 layer-template.js 注释、PLAN.md 模块行+证据+回滚；**`core/llm.mjs` 不进任何 commit**（§8.4 已定稿留 M24），但 **commit 时必须把已知偏差同步写进 HANDOFF.md 的 M24 条目**（见 §8.4 债务登记） | `README.md` `PLAN.md` `HANDOFF.md`（M24 条目） `docs/*` `assets/lyric/layer-template.js`（注释） | 三件套（llm.mjs 不动，无需加跑 m14/m16 系） |

- 每个 commit 消息写断言数/日志行/截图路径/单测数（HANDOFF §7.8 规矩）；`git status --short` 干净才进下一个。
- C1/C2 拆开的好处：内核频率改动（M22 的依赖面）先单独可回滚；面板手感改动纯前端、`git revert` 即回。**已定稿按 3 个 commit 走（§8.10），不合并**——守住"一次一个模块、单独 commit、单独验收"的既有规矩。
- 回滚开关不依赖 revert：`clock_hz=25`、`music_tick_ms=1000` 即旧行为。

---

## 7. 验收脚本骨架（已产出，未执行）

- 位置与风格：**`E:\tools\media-test\m25\run.mjs` + `E:\tools\media-test\m25\m25-drive.js`**（照 M30 惯例：验收脚本不在仓库里，在 `E:/tools/media-test/mNN/`；Node ESM、真 exe + 真边车 + `--eval-file` 面板驱动 + 日志断言 + `--dry` 静态模式 + shieldIni/shieldDir 收尾纪律）。
- **本次只写骨架，绝对没有执行**（连 `--dry` 也没跑；仅做 `node --check` 语法解析，不运行任何代码）。正式执行安排在 M25 C2 落地、build.cmd 部署之后，且确认没有别的实例在跑（H5，不杀用户进程）。
- 断言 ↔ 需求映射：
  - W 热身：`--music-lx wy:347230:320k --music-volume 0`（fixture 正式跑前从 `m30/fixture/` 复制星海脚本到 `m25/fixture/`）。
  - A 默认档（30 Hz / 250 ms，shieldIni 临时 ini）：A1 日志 `music: clock_hz=30`；A2 `music: panel tick_ms=250`；A3 驱动 10 s `musicTick` 计数 36..44（≈40）；A4 **面板侧**插值误差 p95 < 50 ms（§8.5：内核侧误差只记录、不判定）；A5 **rAF 回调内 JS 耗时** p95 < 2 ms（§8.6：DevTools 全帧耗时只作参考记录）；A6 `music: tick` 1 s 线连续（回归）；A7 桌面页 ack `clocks` 10 s 增量 ≈300（§8.9 已定稿加；**待 C1 实现 clocks 后可测**，未实现前如实 SKIP）。
  - B 60 Hz 档：shieldIni 写 `clock_hz=60`（无 CLI，§8.8）；B1 日志；B2 musicTick 仍 ≈40（面板频率与时钟解耦）；B3 读 ack `clocks` 增量 ≈600 判定桌面实收帧率（前置条件：C1 实现 clocks）；B4 播放不卡（tick 连续、无 failed）。
  - C 回滚档：shieldIni 写 `clock_hz=25` + `music_tick_ms=1000`；C1 ticks ≈10/10 s；C2 旧行为无报错。
  - D 交互：拖动 seek / 暂停冻结 / 歌词行点击 seek / 换歌——驱动采位置序列，断言无回跳（>250 ms 的倒退只允许出现在显式 seek 之后）。
  - E 截图：默认档与回滚档各一张 `--ui-shot`（H14：驱动最后一步）+ `--desktop-shot`；KB>20；对照用回滚档 `clock_hz=25` + `music_tick_ms=1000`（§8.7 已定稿：**不新增 debug 键**，插值仍然开着，属**保守对照**——真实差异被低估而非高估，报告须如实注明）；视觉对比留人工。
  - F CPU 增量：无法可靠自动化就 `SKIP(未验证)` 如实标注（照 m30 纪律）。DevTools 全帧耗时不作判据（§8.6），只作参考记录（人工 Performance trace 截图留证）。
- 收尾纪律（照 m30）：shieldIni 备份还原 + 摘掉 `clock_hz`/`music_tick_ms` 测试键；`lx\`/`lyric\` 整体挪 `m25/backup/` 跑完放回；`data\penguin-wall.ini.bak-*` 挪出放回（不读不打印）；`llm-keys.dat` 字节数前后核对；`--no-tray --no-dialog`；只杀自己起的 pid；面板驱动独立 IIFE、helper 自带（H18）、等界面到位再断言（H9）。
- M25 验收**不需要**前台窗口判据（不抢前台、不起记事本）——比 m30 简单，`win.mjs`/`px.mjs` 都不复用。

---

## 8. 已定稿（2026-11-18，李先生授权 Alma 拍板）

以下 10 项决策**全部定稿、照抄执行**，不再是"待拍板"。每项：结论 + 一句理由。

| # | 结论 | 理由 |
| --- | --- | --- |
| 8.1 | **`clock_hz` 用白名单**：只接受 25/30/50/60，默认 30；非法值回落 30 并记一条 warn 日志 | 档位可预期，验收矩阵固定，避免任意值带来的未测组合 |
| 8.2 | **设置页不暴露这两个键**，只走 ini（不加 select、不加绑定；SendState 协议字段照加，供诊断） | M26 刚把设置页重排过，这是高级调参项，不该给普通用户增加认知负担 |
| 8.3 | **`music_tick_ms` 默认 250，clamp 到 100..1000** | 下限 100 留调参余量，上限 1000 正好是回滚档（1Hz），默认保守 |
| 8.4 | **`core/llm.mjs` L27 硬编码「每 25 Hz」M25 不动**，登记为 M24 的债务（见下方债务登记，C3 commit 时必须同步进 HANDOFF.md） | llm.mjs 是 M24/M29 的互斥文件，现在伸手会制造新的并行冲突 |
| 8.5 | **「位置误差<50ms」判据测面板侧**：|画出的位置 − (最新 tick + 本地流逝)| 的 p95；内核侧误差只记录、不判定 | 需求本质是播放条手感，用户看到的就是面板 |
| 8.6 | **「一帧<2ms」指 rAF 回调内的 JS 耗时**（用包 rAF 的方式量）；DevTools 全帧耗时只作参考记录，不作判定 | JS 耗时是我们能控的量，全帧受 GPU/合成/其他进程干扰，不该当硬判据 |
| 8.7 | **1Hz 对比截图不新增 debug 键**：用回滚档 `clock_hz=25` + `music_tick_ms=1000` 截图作对照，报告**如实注明插值仍然开着**，因此是保守对照（真实差异被低估而非高估） | 不为一次截图给产品加调试表面积 |
| 8.8 | **不加 `--clock-hz` / `--music-tick-ms` CLI 覆盖**：沿用现有 shieldIni 机制写临时 ini 跑三档（默认 30 / 60Hz / 回滚 25+1000），跑完还原并摘测试键 | 不新增产品表面积，验收已有 ini 屏蔽机制，够用 |
| 8.9 | **`penguin-ack` 加可选 `clocks` 计数字段**（累计收到的 penguin-clock 条数，OnAck 有则追加进 drift 日志；契约版本不变）。**这是 M25 编码期（C1）的改动，本次只写进方案与脚本预期，不实现** | 一个字段换 60Hz 档桌面侧实收帧率可测，否则那档只能 SKIP，验收完整性不划算 |
| 8.10 | **M25 拆 3 个 commit**：C1 内核频率 / C2 面板手感 / C3 文档口径（见 §6，不合并） | 守住"一次一个模块、单独 commit、单独验收"的既有规矩 |

### 8.4 附带：M24 债务登记（已知偏差，不得丢失）

- **偏差内容**：M25 交付后，`core/llm.mjs` L27 的 SYSTEM 提示词仍硬编码「内核每 25 Hz」，与实际 `clock_hz`（默认 30，可配 25/50/60）不符——**提示词口径与实际 clock_hz 不符**，失真窗口横跨 M25→M22→M23，直到 M24 外置模板用 `{{clockHz}}` 注入实际值才消除。
- **归属**：登记为 **M24 的债务**（llm.mjs 是 M24/M29 互斥文件，M25 不伸手）。
- **硬性要求**：**C3 commit 时必须把这条偏差同步写进 `HANDOFF.md` 的 M24 条目**（写清：llm.mjs L27「每 25 Hz」与 clock_hz 不符，M24 外置时以 `{{clockHz}}` 修正），别让它跨模块丢失。
- 本次准备阶段**不改 HANDOFF.md**（本轮可写文件只有本文档与 m25 的两个脚本）。

---

## 9. 回归风险与纪律清单

1. **`music: tick` 日志必须保持 1 s 一条**（模数随 hz 变）：m10/m11/m17/m21/m30 的连续性与位置断言都解析这条线；改成每 tick 一条会刷屏并破坏既有验收。
2. **`penguin.lyric/1` 契约不升版本**：clockHz/bands 等都是可选加字段，老渲染器（含用户库里 AI 生成的旧动画）忽略即可；内置 `lyric-layer.js` 插值算法频率无关，不用改。
3. **C# 5**（D2/H7）：无 `$"…"`、`?.`、`out var`、元组；JSON 用 `System.Web.Script.Serialization`；`File` 属性遮蔽记得 `System.IO.File.*`。
4. **H6**：改 `ui/` 必须重新 `build.cmd`（面板文件是构建时拷贝的）；**H4**：`src/*.cs` 是 CRLF、`ui/*`/`docs/*.md` 是 LF，补丁先归一化。
5. **H5**：验收/部署前确认用户实例已托盘退出，不杀用户进程；**H15/H16**：llm-keys.dat 字节数核对、ini.bak 挪移纪律照 m30。
6. `SetClockHz` **不触发 ApplyAll**（与 SetFps 不同）：改频不该重建壁纸页面、不该打断音乐——M30 验收刚证明"开关期间无 surface 重建"，M25 不能开倒车。
7. 置顶层（M30）与桌面层吃同一条时钟：clockHz 字段两处 PostClock 必须同步加，否则置顶层页面猜频率——这是 M30 commit 后第一件衔接事。
8. 本文档与验收骨架均为**新增文件**，未触碰 7 个脏文件、未编译、未部署、未动 git 状态。