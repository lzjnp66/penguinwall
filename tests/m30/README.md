# M30 验收：歌词动画层置顶（按钮开关）

> 本目录是**入库的验收脚本**（M32 起验收资产进仓库，不再留 `E:\tools\media-test\`）。
> 脚本按任务书契约断言，字符串逐字对齐（`setLyricTopmost` / `lyricTopmost` / `lyric_topmost` /
> `--no-lyric-topmost` / `lyric: overlay …` 各条日志）。产物（截图/日志/backup/现编 harness）
> 一律进 `out/`（gitignored）。

## 怎么跑

```bat
node tests\m30\run.mjs          :: 完整验收（约 4–5 分钟，需要网络与自备音源脚本）
node tests\m30\run.mjs --dry    :: 只静态检查，不动用户目录、不起程序
```

**前置条件（缺了如实 SKIP / FATAL，不造假）：**

1. 部署目录已就位（先 `build.cmd`；默认 `E:\penguin-wall2`，`PENGUIN_DEPLOY` 可覆盖）。
2. **使用者自备音源脚本**（常带卡密，绝不入库）：设 `PENGUIN_LX_SOURCE=<脚本.js>`，或在部署
   `lx\` 放一个可用的 `.js`，或保留历史资产根 `PENGUIN_MEDIA_TEST/m30/fixture/` 里的副本。
   断言按「星海音乐源 v2.3.19」编写，换别的脚本时名称/版本/平台断言可能不适用。找不到整套 SKIP。
3. **网络**：能访问网易云（`wy:347230:320k` 真取址取词）。
4. ffmpeg（`PENGUIN_FFMPEG` 指含 `bin/` 的目录，默认 `E:\tools\ffmpeg`）：整屏截图与像素判据用。
5. 用户自己的实例已托盘退出（脚本跑前 `tasklist` 检查，**不杀用户进程**）。
6. 可选：系统自带 csc（`PENGUIN_CSC` 可覆盖）现场编 `fullscreen.cs`；缺了 F 组如实 SKIP。

环境变量总表见 [`tests/README.md`](../README.md)。

## 文件

| 文件 | 作用 |
| --- | --- |
| `run.mjs` | 主脚本：W 热身 → A 开 → B 对照+循环 → C 重启保持 → D 临时关 → E 前台/穿透/开始菜单 → F 全屏等效 |
| `overlay-drive.js` | run A 驱动：音乐页 `.lyric-bar` 点 `setLyricTopmost` → 设置页同源确认 → ui-shot 最后一步 |
| `cycle-drive.js` | run B 驱动：等 8s 对照截图拍完 → 开→关循环 |
| `restore-drive.js` | run C 驱动：重启后两处开关都应为开（只采证） |
| `b5e6-drive.js` | B5/E6 最小诊断驱动（不是验收主线，复现「开时记事本在前台」场景） |
| `win.mjs` / `win-server.ps1` | 窗口自动化：长驻 PowerShell（JSON 行协议），起自己的记事本并最大化、置前、`WindowFromPoint` 命中测试、UIA 读回 |
| `whitewin.ps1` | 备用白底窗：用户自己开着 Notepad（单实例复用、认领不到新进程）时用自起的白底 WinForms 窗代替，判据不变，报告如实注明 |
| `px.mjs` | 像素判据：ffmpeg 解 PNG→rgba，按「歌词带」区域统计白纸占比/粗笔画占比（不看整屏均值） |
| `fullscreen.cs` | 全屏让路等效手段：最小 D3D9 独占全屏设备（C#5），自带 `SHQueryUserNotificationState` 上报；run.mjs 验收时现场 csc 编到 `out/fullscreen.exe` |
| `verify-session.mjs` / `cleanup-notepad.mjs` | 记事本会话核验 / 一次性收尾（只动名字含 `e2ln` 的自己的标签，用户标签绝不碰） |
| `fixture/` | 只有说明（见 `fixture/README.md`）：音源脚本不入库，运行时 `findLxSource()` 自备检测 |
| `out/` | 运行时产物（gitignored）：截图、日志、`backup/`（lx/lyric/data-baks 暂存）、现编 harness |

三个驱动都是**独立 IIFE**，`wait/until/send/post` 各自重新定义（H18）；每步等界面到位再断言，
`step()` 返回 false 隔 0.9s 重跑、上限 40 次（H9 面板会自己重载一次）。

## 参数时机（写死，勿改）

`--eval-file` 启动后 **4s**；`--desktop-shot` 固定 **8s** 抓整屏且不退出；`--ui-shot` 拍完
**1.2s Shutdown()**（所以是驱动最后一步，H14）；`--ui-shot-at` 排在 `--desktop-shot` 之后；
`--seconds` 大于最晚一步。典型：`--eval-file overlay-drive.js --desktop-shot overlay-on.png
--ui-shot settings-on.png --ui-shot-at 12 --seconds 20`。**不用 `--ui-shot` 拍覆盖层**（只拍面板页面）。

**设计前提（不是 bug）**：面板在前台时覆盖层隐藏。每张「能看见歌词」的整屏截图都有自起的
记事本（最大化）在前台；node 侧等到 `lyric: overlay on`/`restored` 日志才把记事本置前。
热身跑（W）先把取址/歌词缓存焐热，保证 8s 固定截图时「有词可看」；A 跑若前提不满足
（on/doc 晚于截图窗口）自动重试一次，仍不满足就按实际 FAIL，不造假。

## 断言 ↔ 任务书（第 5 节「验收」）映射

- **W1–W4**：有词可看成立（`--music-lx wy:347230:320k` → `lyric: asking wy:347230` → `lyric: doc … lines …`）。
- **A1–A3**：面板点开关 → `overlay on`；那一刻面板在前台 → `hidden (panel active)`；记事本置前 → `overlay shown`。
- **A4/A5**：`overlay page ready`；`overlay styles=0x…`（8 位 hex，含 `0x20` WS_EX_TRANSPARENT）。
- **A6/B7/C4**：单层画词 `desktop layer paused (overlay on)` / 关掉 `desktop layer resumed`。
- **A7/B8**：开关期间无 surface 重建（`engine: rebuild` / `web: …(lyric layer)` 不再出现）。
- **A8/B9/F3**：`musicTick` 连续（`music: tick` 每秒一条，间隔≤3.5s、位置不回退）。
- **A9–A12/C3**：两处 `setLyricTopmost`（音乐页 `.lyric-bar`、设置页歌词分区）同源，状态从
  `state.settings.lyricTopmost` 回执；Toast 说清「面板在前台时不显示」。
- **A15/B12/C9/D4**：ini `lyric_topmost` 落盘；`--no-lyric-topmost` 临时关**不写 ini**（D1–D3）。
- **A16/B2/B3/C7/E8/F6**：像素判据——歌词带内白纸占比>45%（白底窗确实在前）且粗笔画占比
  开≥0.15%、关<0.08%、开/关差≥4 倍（`lyricInkOf` 只数横向≥3px 实心笔画，免疫记事本 ClearType
  fringe）。能区分「浮在记事本上」与「只在图标层下面」。深色主题退路：均匀深底+亮字占比。
- **C1/C2/C5/C6**：重启保持（ini=1 → 启动 `overlay restored`，先于任何 `overlay on`）。
- **C8**：`--lyric-shot` 桌面歌词页为空（对照 run B 的 `desktop-layer-active.png`）。
  注意 `Surface.CaptureLyric` 只对**网页壁纸**有效；当前壁纸不是网页时此条 SKIP(未验证)，
  单层画词的硬断言是日志那条（任务书：二选一，日志必须有）。网页壁纸时用渲染器描边色窄带
  （`#8fe6ff`/`#b6f0ff`）判据，极光免疫。
- **E1**：点击穿透——鼠标划过置顶层 5 个点，`WindowFromPoint` 全落在下方白底窗
  （WS_EX_TRANSPARENT 让命中测试跳过置顶层，这正是「下方窗口仍能 hover」的机制）。
- **E2/E3**：输入穿透实证——分段真敲 48 行标记词 → UIA 读回 384/384 uniq=48 → Ctrl+Home →
  歌词带高度真双击 → 选中的词=点击行标记、选区矩形含点击 y、全程前台=记事本。
  Win11 记事本会恢复用户会话标签：必须 Ctrl+N 开新标签且 TabItem+1 才允许敲字，防污染。
- **E2b/E3b**：开始菜单真点——Win11 26H2 开始菜单并入 SearchHost、可点区域偏移，限时内未能
  可靠真点打开，如实 SKIP（不拿进程名/搜索页凑绿）；输入穿透已由 E1–E3 实证覆盖。
- **E5–E8**：面板置前 → `hidden (panel active)`（等 shown 之后**新出现**的那条，老行不算）；
  切回记事本 → `overlay shown`，`focus-back.png` 歌词回来。
- **F1–F6**：全屏让路等效手段（D3D9 独占全屏，`NotificationState=3` 自证成立后才断言）：
  `hidden (全屏程序)` + `render off -> 全屏程序` → 退出后 `overlay shown` + `render on` + 截图。

## 本机做不到 / 不做的（脚本会打印 SKIP(未验证)，不造假）

1. **真锁屏**（`hidden (锁屏)`，QUNS_NOT_PRESENT）：不锁用户会话，只能代码审阅。
2. **托盘菜单「歌词置顶」勾选态**：验收跑 `--no-tray`，托盘交互无法可靠自动化，只能代码审阅。
3. **多屏每屏一个覆盖层**：本机单屏，多屏分支只能代码审阅。
4. **全屏独占**：没有真游戏，用 D3D9 独占设备等效。若本机建不出设备、或 fullscreen optimizations
   把它变成 composed flip（`NotificationState≠3`），F 整组 SKIP 并写明原因；**绝不**把
   `QUNS_BUSY(2)` 之类冒充成 3。
5. **C8 像素**：依赖当前壁纸恰好是网页页（见上）。

## 收尾纪律（全部在 run.mjs 的 finally 里，不靠人记）

- `lx\`、`lyric\` 整体改名挪到 `out/backup/`，跑完清掉测试造的再原样放回（上轮崩在半路会先归位）。
- `data\penguin-wall.ini.bak-*` 挪出 `data\` 跑完放回（幂等：上轮遗留先归位；来历不明的遗留文件
  绝不删）；**不删、不读、不打印**（回滚用，含明文密钥）。
- ini 用 `shieldIni()`（`tests/lib/ini.mjs`）备份还原，摘掉 `llm_base/llm_model/llm_key` 三行；
  确保 `lyric_topmost` 不留在用户 ini。临时键：`lyrics=1 lyric_layer= media_keys=0 pause_maximized=0
  pause_fullscreen=1 window_width=1360 window_height=860`。
- 跑前跑后都看 `data\llm-keys.dat` **字节数**（用户那份 284，只 stat 不读内容）；变了就用
  `tests/lib/restore-llm-key.mjs` 还原（`PENGUIN_LLM_BAK` 优先，否则取带 `llm_key` 行的最旧备份）。
- `findLxSource()` 若复制过音源脚本到 `out/`，收尾即删（卡密不留痕）。
- 自起的 notepad 自己关（WM_CLOSE，不走就 taskkill **自己认领的 pid**）；备用白底窗、win 服务、
  全屏 harness、超时的测试程序 likewise 全是自己的子进程。**不碰用户任何进程/文件。**

## 静态自检（M32 搬运轮做过）

- `node --check`：run.mjs / win.mjs / px.mjs / cleanup-notepad.mjs / verify-session.mjs / 四个 drive 全过。
- `node tests/m30/run.mjs --dry` 全过（preflight + 语法 + fixture 检测）。
- PowerShell Parser::ParseFile：win-server.ps1 / whitewin.ps1 全过（UTF-8 **带 BOM**，
  PS 5.1 无 BOM 会按 GBK 读中文注释导致解析错——已踩过并修掉）。
- **完整真跑未在本轮执行**：需要使用者自备音源脚本 + 网络 + 约 5 分钟无人抢前台的桌面环境。
  历史真跑记录在 `E:\tools\media-test\m30\`（原件保留）；本轮只验证了搬运后的静态可运行性。