# 验收脚本（tests/）

> **贯穿规则：往后所有模块的验收脚本直接写进 `tests/mNN/`，不再留 `E:\tools\media-test\`。**
> 历史资产根 `E:\tools\media-test\` 的原件全部保留不动（只复制不移动），仅作历史档案与
> 音源脚本的回退查找点；新验收一律在本目录开工，产物进各套 `out/`（gitignored）。

M32 把七套历史验收（m10 / m14 / m16b / m18 / m19 / m26 / m28）与 m30 搬进入库，路径全部
配置化（`tests/lib/env.mjs` 统一入口），fixture 现造不入库，用户资产与密钥零入库。

## 怎么跑

```bat
build.cmd                       :: 先构建并部署到 PENGUIN_DEPLOY（默认 E:\penguin-wall2）
node tests\m31\run.mjs          :: Magpie 原生适配（假接口 + GUI 三跑 + 真网关 smoke，约 7 分钟含 300 秒真超时）
node tests\m16b\run.mjs         :: 再跑某一套验收（自包含的那套，随时可跑）
node tests\m28\run.mjs          :: 编码矩阵（fixture 缺了自动现造）
node tests\m30\run.mjs --dry    :: m30 静态自检（不动用户目录、不起程序）
```

- **只跑部署副本** `E:\penguin-wall2\penguin-wall.exe`，不跑 `bin\`（HANDOFF H1）。
- 跑前确认用户自己的实例已托盘退出：脚本会 `tasklist` 检查，**绝不杀用户进程**。
- 每套都是「备份 → 临时改 → 跑 → 原样放回」：ini / lx\ / lyric\ / data\llm* 全程shield，
  `data\llm-keys.dat` 只 stat 字节数不读内容（用户那份 284 字节），被覆盖就用
  `tests/lib/restore-llm-key.mjs` 还原；自起的进程（测试程序/记事本/白底窗/win 服务）自己关。
- 日志、截图、临时 fixture、运行时生成的驱动一律进 `tests/mNN/out/`（.gitignore 挡掉）；
  要入库的静态驱动与 fixture 生成代码留在套件目录。

## 逐套前置条件

| 套件 | 验什么 | 前置条件 | 自包含? |
| --- | --- | --- | --- |
| `m10` | 音源脚本管理 + 歌词渲染器注入 | 部署就绪；**使用者自备音源脚本**（`findLxSource`，缺则整套 SKIP）。不放歌，网络非硬前置 | 否（要音源脚本） |
| `m14` | AI 写动画整条链（假 OpenAI 接口） | 部署就绪；**部署 `lx\` 已装可用音源脚本 + 网络**（真放 `wy:347230` 取词）；LLM 接口是 127.0.0.1 假接口，不用真密钥 | 否 |
| `m31` | Magpie 原生适配（预设空 key 双路通、占位符 3425、超时默认 300/钳 600、超时不重试且文案人话） | 部署就绪；**GUI 三跑要网络 + 部署 `lx\` 音源脚本**（`--music-lx wy:347230` 取词，与 m16b 同路）；真网关 smoke 要本机 Magpie 网关在 3425（缺则如实 SKIP）；LLM 是 127.0.0.1 假接口，不用真密钥；约 7 分钟（含 300 秒真超时等待，不烧 token）；**真生成不跑** | 否（GUI 要网络取词） |
| `m16b` | AI 服务商/模型/DPAPI 密钥迁移 | 部署就绪即可。假接口只打 127.0.0.1，断言不依赖音乐/网络/音源脚本；`LEGACY_KEY`/`PANEL_KEY` 是测试自造假密钥（fixture，可入库） | **是** |
| `m18` | 动画库页（导入/绑定/默认/改名/整理） | 部署就绪；**部署 `lx\` 音源脚本 + 网络**（真放 `wy:347230` / `wy:186016`） | 否 |
| `m19` | AI 生成按歌命名/去重/重新生成 | 部署就绪；**部署 `lx\` 音源脚本 + 网络**；LLM 是假接口，`KEY` 为自造假密钥（fixture，可入库） | 否 |
| `m26` | 设置页 UI 重排（两种窗口尺寸） | 部署就绪；**使用者自备音源脚本**（`findLxSource`，缺则整套 SKIP）。不放歌 | 否（要音源脚本） |
| `m28` | 编码矩阵 + 面板 facts | 部署就绪；**ffmpeg/ffprobe**（fixture 现造与探测）；第 8 例大视频**使用者自备**（`PENGUIN_BIG_VIDEO`，缺则该例如实 SKIP，其余照跑） | 基本是（大视频例可选） |
| `m30` | 歌词置顶层（开关/穿透/让路） | 部署就绪；**使用者自备音源脚本 + 网络 + ffmpeg**；csc 可选（缺了 F 全屏组 SKIP）；约 5 分钟无人抢前台的桌面环境。详见 `m30/README.md` | 否 |

**音源脚本一个字节不入库**（常带卡密，HANDOFF D5）。`tests/lib/lx-source.mjs` 的
`findLxSource()` 查找顺序：① `PENGUIN_LX_SOURCE` 显式指定 → ② 历史资产根
`PENGUIN_MEDIA_TEST/m30/fixture/*music-source*.js` → ③ 部署 `lx\` 已启用的 `*.js`
（先复制到套件 `out/` 再用，收尾删除）。找不到 → 该套如实 `SKIP(未验证)`，不造假。
断言按「星海音乐源 v2.3.19」编写，换脚本时名称/版本/平台断言可能不适用。

## 环境变量覆盖表（tests/lib/env.mjs）

| 变量 | 默认 | 说明 |
| --- | --- | --- |
| `PENGUIN_DEPLOY` | `E:/penguin-wall2` | 部署目录（build.cmd 发布副本）。exe/ini/日志/lx/lyric/data 全从这里派生 |
| `PENGUIN_FFMPEG` | `E:/tools/ffmpeg` | **含 `bin/` 的目录**（ffmpeg.exe / ffprobe.exe 在其下） |
| `PENGUIN_NODE` | 正在跑脚本的 node | 子进程用的 node.exe（如 `E:/nodejs/node.exe`） |
| `PENGUIN_CSC` | `C:/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe` | 系统自带 C#5 编译器（m30 现场编 fullscreen.cs） |
| `PENGUIN_MEDIA_TEST` | `E:/tools/media-test` | 历史资产根，仅作音源脚本回退查找点 |
| `PENGUIN_BIG_VIDEO` | `D:/steam/.../Gargantua_BGM.mp4` | m28 第 8 例大视频（用户资产，不入库；缺则 SKIP） |
| `PENGUIN_LX_SOURCE` | （无） | 显式指定音源脚本 `.js` 路径；指定却不存在按缺前置 SKIP |
| `PENGUIN_LLM_BAK` | （无） | 显式指定用户原始密钥备份；不设则取 `data\penguin-wall.ini.bak-*` 里带 `llm_key` 行的**最旧**一份 |

## fixture 现造（大二进制不入仓库）

- **通用音视频**：`node tests/lib/make-media.mjs [输出目录]` → tone.mp3 / tone.ogg / bars.mp4
  （默认 `tests/out/media`）。需要 ffmpeg。
- **m28 编码矩阵**：`tests/m28/make-fixtures.mjs`（幂等）→ h264 / hevc8 / hevc10 / vp9-webm /
  av1 / vp9-mkv / broken / 「中文 空格.mp4」八份，造在 `tests/m28/out/fixtures/`。
  `run.mjs` 发现缺哪份自动补造，不用手动先跑。
- **大视频**（m28 第 8 例）：使用者自备，`PENGUIN_BIG_VIDEO` 指过去；不入库、缺则 SKIP。
- **音源脚本**：不现造、不入库，见上节 `findLxSource()`。
- **假密钥**：m16b 的 `LEGACY_KEY`/`PANEL_KEY`、m19 的 `KEY` 是测试自造的假密钥，只打
  127.0.0.1 假接口，属 fixture 可以入库——与用户真密钥无关。

## lib/ 公共库

| 文件 | 作用 |
| --- | --- |
| `env.mjs` | 路径配置统一入口（上表所有变量）；`suiteDir`/`outDir` 套件目录约定 |
| `ini.mjs` | `shieldIni()` ini 备份还原；`shieldLlm()` 密钥文件挪开/放回；`shieldDataBaks()`（H16）把用户真密钥备份挪出 `data\` 跑完放回（幂等，不删不读不打印） |
| `restore-llm-key.mjs` | 用户密钥库被测试覆盖时，走程序自己的 M16 迁移路径还原（`PENGUIN_LLM_BAK` 优先/否则最旧带 `llm_key` 的备份；全程不打印密钥） |
| `lx-source.mjs` | `findLxSource()` 音源脚本自备检测（见上） |
| `make-media.mjs` | 通用音视频 fixture 现造器 |

## 真跑记录（M32 入库轮）

| 套件 | 结果 | 日志 |
| --- | --- | --- |
| m28 | **ALL PASS 42/42**（fixture 八份现造；本机有自备大视频，第 8 例真跑） | `tests/m28/out/acceptance-run-m32.log` |
| m16b | **ALL PASS 43/43**；`llm-keys.dat` 跑前跑后均 284 字节，用户备份原样放回 | `tests/m16b/out/acceptance-run-m32.log` |

**M31 轮（2026-11-20，新规则首次适用：验收直接进 `tests/m31/`）：**

| 套件 | 结果 | 日志 |
| --- | --- | --- |
| m31 | **ALL PASS 48/48**（静态 7 + 边车直调 12 + 真网关 smoke 2 + GUI 三跑 23 + 现场完整性 4）；真网关 `test()` 895ms verified=true；`llm-keys.dat` 284→284，用户 `llm.json`/ini 逐字节还原；**真生成（174s+ 烧 token）未跑如实标注**；四轮定稿：首轮 45/48（测试侧断言）、第二轮 39/48（假接口撞 fetch 禁连端口 6666，已修）、第三轮 45/48（B 组 ~227s 被既有边车崩溃 bug 打断：流媒体上游 5XX → fallback.mjs ffmpeg 兜底 unhandled rejection → exit(1) 重启，非 M31 引入、未修，见 HANDOFF §4.5 第 8 条）、第四轮 48/48（B 组生成开始后经面板 toggle 暂停音乐避开崩溃、跑完恢复；详见 upgrade-plan §2.11 过程记录） | `tests/m31/out/acceptance-run-m31.log` |
| core 单测（回归） | **38/38**（`node --test core/test/*.test.mjs`，4 个测试文件，fail 0） | `tests/m31/out/regression-core-unit.log` |
| m16b（回归） | **ALL PASS 43/43**（本轮真跑核实，非沿用 M32 数字） | `tests/m16b/out/acceptance-run-m31.log` |
| m28（回归） | **ALL PASS 42/42**（本轮真跑核实，含自备大视频第 8 例；非沿用 M32 数字） | `tests/m28/out/acceptance-run-m31.log` |

**未真跑清单（前置不具备或本轮未安排，不写已验证）：**

- m10 / m26：需使用者自备音源脚本（`findLxSource`）；本轮只做了配置化与 `node --check`。
- m14 / m18 / m19：需部署 `lx\` 音源脚本 + 网络真放歌；本轮只做了配置化与 `node --check`。
- m30：需自备音源脚本 + 网络 + ffmpeg + 约 5 分钟稳定桌面；本轮 `--dry` 静态自检全过
  （语法/preflight/fixture 检测/PS1 解析），完整真跑未执行。历史真跑记录在
  `E:\tools\media-test\m30\acceptance-run*.log`（原件保留）。

## 红线（每轮验收都守）

- `lx\*.js` 音源脚本（常带卡密）、`data\llm-keys.dat` / `llm.json`、`penguin-wall.ini` 及
  `.bak-*`（含明文 key）、用户 `lyric\` AI 动画、用户壁纸、含隐私的真实截图：**一律不入库**。
- 不杀用户进程；只跑部署副本不跑 `bin\`；收尾 ini 无 `lyric_topmost`；自起进程自己关；
  `lx` / `lyric` / `ini.bak` 放回原位。
- 回滚 = 删 `tests/`（产品代码零改动）。