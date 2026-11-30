# M38h · bug 复述（只给现象与证据，根因与方案由反重力定）

运行实例：`E:\penguin-wall2\penguin-wall.exe`（pid 2792，2026-11-30 21:35:36 启动，M38g 编译后）
日志：`E:\penguin-wall2\penguin-wall.log`
分支：`feat/m38-panel`
会话边界：当前会话从第 **42820 行** `===== session 2026-11-30 21:35:36` 开始

---

## 0. 先更正我上一份报告的一个错误（M38g 已指出，我复核确认）

`bug-报告-M38g.md` 里我引的「无效那次」日志是 **2026-11-25 20:33:07 pid=19860** 那次会话的
（第 14744 行），跟 11-30 差 5 天。**反重力说的是对的**，我核了行号确认。
这也是为什么我下面所有证据都标了「本会话内」和行号基线。

---

## 1. 问题 1（白块 / 圆角）**已修复，实测通过**

- 日志：`useRgn=0 radPx=0 dwm=ok`，`ui: cicero-guard installed (pid=2792 hook=0x3FA803CB)`
- 全屏截图 `tests/m40/out/final-full.png` / `restored.png`：四角圆角正常、无白块、无实心钢蓝
- 此条无需再动。

---

## 2. 问题 2（双击换壁纸）**M38g 的修复未生效，且问题比原先判断的更大**

### 2.1 用户真实双击的完整证据（20 次，全部在本会话内）

用户 21:44:41 ~ 21:45:51 之间亲手双击卡片 **10 次**，C# 全局钩子全部记录到了：

```
21:44:41.952  icons: dblclick ignored (own window hit=240ADA cls=HwndWrapper[...])
21:45:36.719  icons: dblclick ignored (...)
21:45:37.600  icons: dblclick ignored (...)
21:45:38.680  icons: dblclick ignored (...)
21:45:40.045  icons: dblclick ignored (...)
21:45:46.653  icons: dblclick ignored (...)
21:45:47.491  icons: dblclick ignored (...)
21:45:48.393  icons: dblclick ignored (...)
21:45:49.562  icons: dblclick ignored (...)
21:45:51.485  icons: dblclick ignored (...)
```

同一段时间内：

- **`ui: dblclick apply`（M38g 新加的日志）：0 条**
- **`engine: apply`：0 条**
- 桌面壁纸画面没变

### 2.2 关键：`dblclick` 在 WebView2 里整体失灵，不只是卡片

我用 `SetCursorPos` + `mouse_event` 双击**标题栏**（`ui/app.js:3787` 的
`titlebar.addEventListener("dblclick")` → `send({cmd:"maximize"})`），结果：

- C# 钩子记录 `21:49:35.699 icons: dblclick ignored`（说明系统层面认出了双击）
- **没有任何 maximize 发生**，`IsZoomed(hwnd)=False`，窗口尺寸未变

**标题栏和卡片都收不到 dblclick** → 不是「单击重建 DOM 杀掉卡片节点」这一个原因能解释的。
M38g 对 `renderAll()` 的改动是必要的，但**不充分**。

### 2.3 已排除的假设（都验过，别重复走）

| 假设 | 排除依据 |
|---|---|
| 双击落在 panel 挂起状态 | 10 次双击全部落在 `panel active (suppressed=0)` 之后，前后都有 `panel dormant/suspended` 但没有夹在中间 |
| C# 钩子吞掉了鼠标消息 | `src/DesktopIcons.cs:805-812`，`ownHit` 分支只 `Log.Write` 然后 `return`，**不 SetWindowsHookEx 拦截、不改消息** |
| 单击重建整个列表 DOM（M38g 的判断） | 改动已生效（`view==="library"` 只切 `.card.selected` + `renderSide()`），但 dblclick 仍不触发；而且标题栏根本不涉及列表 DOM，同样失灵 |
| `renderSide()` / `updateStage()` / `applyProbe()` 重建 content | 三者都只改 `#side`/`#stage`，`$("content").innerHTML` 只有 `renderLibrary()` 一处写 |
| `applyState()` 无条件 `renderAll()` | 确实是（`ui/app.js:3281`），但本会话内双击前后**没有任何 state 推送日志**夹在中间，时间上对不上 |
| 卡片选中导致几何位移（第二击落空） | `.card` 与 `.card.selected` 都是 `border: 1px`（`ui/style.css:211-221`），只变颜色 + box-shadow，尺寸不变 |

### 2.4 需要你判断的点

1. 为什么 WebView2 的 `dblclick` 整体不工作（标题栏也失灵）？这是新引入的还是 M38 系列之前就有？
2. M38g 改的 `renderAll()` 行为是否保留、以及是否还需要别的改动？

---

## 3. 问题 3（蓝色跟随）**已答复用户，等你确认一个方向**

我已经如实回答用户：实心钢蓝是 DWM 强调色回退 bug（已修）；面板霓虹跟当前歌曲情绪色
（`--accent`/`--neon-a/b/c`），无歌回落 `#6f8fa8`，换壁纸不变；亚克力 tint 固定 `0x6614100D`。

**用户在你这轮的提问是「哈基米这个提议好」** —— 指的是你在交接单 §3.3 提的那条：
「没放歌时氛围色跟随当前壁纸主色变」。他认可这个方向。

请你按这个方向做，具体落点与回退开关你定。

---

## 4. 约束

- **只改源码 + 写 `交接单-M38h.md`**。不要 `git add/commit/push/branch`，不要跑 `build.cmd`，不要部署，不要跑测试套件，不要改 `docs/upgrade-plan.md`。
- 不要动 `#miniPlayer` / `.mini-player` 布局。
- 问题 2 如果一时定位不出根因，**写清楚你现在卡在哪、需要什么日志/什么实验**，不要猜着改。
