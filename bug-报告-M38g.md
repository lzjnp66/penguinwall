# M38g · bug 复述（只给现象与证据，根因与方案由反重力定）

运行实例：`E:\penguin-wall2\penguin-wall.exe`（pid 27272，2026-11-30 20:46:54 启动）
日志：`E:\penguin-wall2\penguin-wall.log`
分支：`feat/m38-panel`（工作区 `E:\workspace\penguin-wall2`）

---

## 问题 1 · 窗口左上角一块白色直角区域，不是圆角、和内部蓝色卡片不对齐

> **⚠️ 21:13 已定位清楚，结论推翻前面的推测，请从这一条读起。**
>
> 那块白是 **penguin-wall 进程自己的一个 160×160 白底 layered 窗口**，不是别的程序：
>
> ```
> hwnd=1444418  pid=27272 (penguin-wall)  cls=CiceroUIWndFrame  title=CiceroUIWndFrame
> rect=20,20 160x160  style=9C000000  ex=08080088 (WS_EX_LAYERED|WS_EX_NOACTIVATE|…)
> vis=True
> ```
>
> 我发 `WM_CLOSE(0x0010)` 之后它 `vis=False rect=0,0 0x0`，**白块立刻消失，全屏截图恢复正常**（`tests/m40/out/after-kill.png`）。主进程 27272 没受影响，仍在跑。
>
> 这条窗口跟窗口位置是耦合的：我 20:57 把主窗 `SetWindowPos` 到 (20,20) 之后它才 `vis=True`；
> 之前它一直是 `vis=False rect=160,160 160x160`（20:41 首次枚举时就是隐藏态）。
>
> **所以这不是「圆的半径算错 / 卡片没对齐」的设计问题**，是有一个不该可见的窗口被显示出来了。
> 我要的答案是：这个 CiceroUIWndFrame(160×160) 是什么、什么时候被 Show 出来的、为什么是白底不透明、
> 以及怎么保证它不再出现。**根因和方案你定。**

原始现象记录如下（保留）：

**用户原话**：「图片箭头这里不是圆角也没有对齐」，箭头指向窗口左上角白色块与蓝色标题栏卡片的交界处。

**用户给的截图**：左侧一大块白色、右侧蓝色圆角卡片（标题栏「企鹅壁纸」那条），白块边缘是 90° 直角，压不进蓝色卡片的圆角。

**我的取证截图**（都在 `tests/m40/out/`）：

| 文件 | 说明 |
|---|---|
| `screen-moved.png` | 全屏截图，窗口被移到 (150,60) |
| `screen-moved-corner.png` | 上面那张左上角 2 倍放大 |
| `ui-print.png` | 同窗口 **PrintWindow(hwnd, hdc, 2)** 的结果 |
| `before-kill.png` / `before-kill-corner.png` | 关掉那个窗口**之前**的状态（白块在） |
| `after-kill.png` | 关掉**之后**（白块没了，圆角正常） |

**关键对照**：PrintWindow 抓出来的 `ui-print.png` **完全看不到这块白色**，左上角只有正常的圆角标题栏；
白块只出现在全屏截图（DWM 合成之后）里 —— 因为它是一个独立的 layered 窗口，不属于 DOM 渲染内容。

**当前窗口状态日志**（20:46:56 起，每次 init/size 都一致）：

```
ui: window transparent=1 layered=0 acrylic=acrylic dwmExt=ok wca=ok sbt=none (init)
ui: window shape round=1 inset=1 pad=0 cornerDip=20 useRgn=1 radPx=25 dwm=ok rgn=ok (init)
```

**尺寸环境**：显示器 1536×864（125% 缩放），窗口 1226×774。

**另外排除**（避免你走弯路）：截图里还有一块 (0,48) 212×150 的白是本机的 `SpeedBall.exe`（联想管家
LenovoTray.exe 拉起来的，提权，杀不掉），**跟本次问题无关，不用管它**。

---

## 问题 2 · 双击切换壁纸不生效，只有歌词层被重建

**ini 现状**：`lyrics=0`，但日志显示当时有音乐在播（`music: tick ... playing=True`）。

**复现**：开着音乐 → 在「壁纸」库页双击另一张视频壁纸卡片。

**日志对照（同一次运行，间隔 9 秒）**：

有效的一次（桌面换了）：

```
20:50:45.477  engine: apply d:\steam\...\2858284176\ingame.mp4
20:50:45.512  lyric: mode=media-page video d:\steam\...\ingame.mp4 (no lyrics, the page only decodes the video)
20:50:45.534  surface: load WebWallpaper (hwnd=2B097C parent=1054A vis=1 styleVis=1 hostVis=1 rect=1920x1080@0,0 susp=0)
20:50:45.761  video: page playing file:///E:/penguin-wall2/tmp/media-a06fb663.html 1920x1080 t=0.00 rs=4
```

无效的一次（桌面没变）：

```
20:50:54.393  engine: apply d:\steam\...\827148653\Gargantua_BGM.mp4
20:50:54.402  lyric: mode=media-page video d:\steam\...\Gargantua_BGM.mp4        ← 没有 "(no lyrics...)" 后缀
20:50:54.549  pointer: forwarding mouse to 1920x1080 surface (1536x864 dip)
20:50:54.549  web: file:///E:/penguin-wall2/tmp/media-96de4e28.html (lyric layer)   ← 走的是歌词层
20:50:54.610  lyric: page ready file:///E:/penguin-wall2/tmp/media-96de4e28.html (renderer injected)
```

无效那次**全程没有任何 `surface: load WebWallpaper`，也没有 `video: page playing`**。

需要补什么日志你说了算。

---

## 问题 3 · 面板那层蓝到底跟什么走（用户提问，需要如实回答）

用户在问：「蓝色是跟随变化的吗」。

已知（静态读码，未实测）：

- `ui/app.js` 的 `applyMoodAccent()` 从**当前播放歌曲的情绪画像** `palette[1]` 推导 `--accent` 与 `--neon-a/b/c`；无画像时 `removeProperty` 回落 `--accent-fallback: #6f8fa8`。
- `src/MainWindow.cs` 的 `BuildWindowAccentPolicy()` 里 WCA 亚克力 tint 是**写死**的 `0x6614100D`。

请回答：面板上看到的蓝是哪一层来的、跟着什么变、切歌会不会变、没歌时是什么色。
如果结论是「不该跟随」或「跟随得不彻底」，在交接单里写明你要怎么处理，我按你的结论回用户。

---

## 约束

- **只改源码 + 写 `交接单-M38g.md`**。不要 `git add/commit/push/branch`，不要跑 `build.cmd`，不要部署，不要跑测试套件，不要改 `docs/upgrade-plan.md`。
- 不要动 `#miniPlayer` / `.mini-player` 布局。
- 本轮不要求出完整方案，先把三个现象各自定位清楚，写进交接单。
