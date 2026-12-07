# 企鹅壁纸 2 · 交接文档（HANDOFF）

> 写于 2026-11-17，对应仓库 `main` 的 `M26` 提交；2026-11-19 补记 M30（歌词层置顶）交付，见 §1.2、§4 H20/H21、§5 第 1 项；2026-11-20 补记 M32（验收资产入库）交付，见 §1.2、§2.5、§5 第 0 项、§6.4；同日补记 M31（Magpie 原生适配）交付，见 §1.2、§5 第 2 项、§6.3；同日再补记 M31 收尾修复（`restore-llm-key.mjs` 档案保全 H22、`shieldLlm` 加固、用户 Magpie 配置按预设恢复），见 §4 H22、§4.5 第 8/9 条；同日再补记 m33 两个 bug 修复（Bug1 模型下拉选中后只剩 1 条，见 §4 H23，验收 `tests/m33/run.mjs` 27/27；Bug2 密钥迁移先确认 vault 写成功再删 ini，见 §4.5 第 9 条已修 + 第 10 条新发现，验收 `tests/m33/vault-fault.mjs` 39/39）；2026-11-21 补记 M25（下发频率 + 播放条）交付，见 §1.2、§4 H24、§5 第 3 项、§6.3（C1 `8a7d959` + C2 `b84fcfb` + C3 文档提交，验收 `tests/m25/run.mjs` **57/57，1 SKIP**；M24 频率口径债务登记在 §5 第 6 项）；同日补记 **M22（音频分析 + 同频分发 + 渲染器用上音频）交付**，见 §1.2、§2.2（`Audio.cs`）、§2.3（`audio.mjs`）、§4.5 第 11 条（m25 套件 clocks 死时间测量伪影登记）、§5 第 4 项、§6.3（`audio_reactive`/`audio_analyse_limit`/`--no-audio`）——C1 `542bda0` + C2 `dc539cd` + C3 本次提交，验收 m22 三段 **C1 39/39 + C2 61/61 + C3 40/40 = 140/140**（C2 最终重跑含 K5/K6 软关渲染器退档实证与 P 组像素 8 项，原 SKIP 转 PASS；K5 drift `audio=words` 有日志原文）；教程/模板/示例的 25Hz 旧口径已对齐 clock_hz，`llm.mjs` 注入仍归 M24（§5 第 6 项）；同日补记 **M23（分析驱动自动风格）交付**，见 §1.2、§4 H25（bound/title 档 tick 泄漏 styleIntensity，R3 专门断言抓住并已修）、§5 第 5 项、§6.3（`auto_style`）——本次 `M23:` 提交，验收 `tests/m23/run.mjs` **ALL PASS 60/60**（S 静态 8 + B 真边车 7 + R 真程序 37 + Z 现场 8）；**M23/M20 转必做**（用户「可选我要全做了」）；2026-11-22 补记 **M24（提示词外置 + 失败重试）交付**，见 §1.2、§2.3（`llm.mjs` 条目）、§5 第 6 项（✅ 债务已还）、§6.3（`llm_prompt`）——本次 `M24:` 提交，验收 `tests/m24/run.mjs` **ALL PASS 64/64**（S14+B27+R14+Z9，假 OpenAI + 沙箱真边车 + 真 exe GUI 四跑，零 token）；`{{clockHz}}` 注入还掉 M25 起的「每 25 Hz」口径债务；回归本轮真跑单测 69/69、m16b 43/43、m14 26/26、m19 49/49、lib 自测（`restore-llm-key.selftest.mjs`）27/27（见 `tests/README.md` M24 轮表），**其余套件按约定留到 M24→M29→M20 收尾统一跑**（用户已同意的测试口径）；收尾修 `shieldLlm`/`restore-llm-key.mjs` 两个 Windows 隐藏文件 latent bug（见 §5 第 6 项）。2026-11-22 补记 M29 C1+C2（情绪画像 + 两段式）代码交付（本次 `M29:` C2 提交，见 §1.2、§2.3、§5 第 7 项）：假模型 69/69 + core 106/106，驱动补齐入库；**真生成验收被新发现的 H27 阻塞**（undici headersTimeout 300s 先于 llm_timeout 触发，Pass 2 两发 ~302s 失败，见 §4.4 H27 / §4.5 第 12 条），未标 ✅。2026-11-23 补记 **M29 收尾第一步（H27 传输层修复 + m19 假服务器按内容分派）交付**（本次 `H27:` 提交，见 §4.4 H27 已修 + H30 新坑、§4.5 第 12 条已修、§5 第 7 项）：chat 改 `transportJson`（node:http/https，`stream:false` 与 JSON 形状不变，假服务器零改动），`llm_timeout=600` 实测真生效（305s 延迟响应头成功，`tests/m31/h27.mjs` **31/31**）；m19 位置队列改按请求内容分派复跑 **49/49**（产品判据一字未动）；回归真跑 core **114/114**（+10）、m29 **69/69**、m24 **64/64**、m31 **48/48**、m16b **43/43**。**真生成复跑是收尾第二步（另派，本轮未跑），M29 仍 🚧**。2026-11-23 再补记 **M29 收尾第二步（真生成 4 发复跑 + 色相提示词）已跑**（本次 `M29:` 提交，见 §4.4 **H31 新坑（无盾不起 exe 铁律）**、§4.5 第 13/14 条新发现、§5 第 7 项、§7 第 9 条）：Pass 1 提示词加「配色分离」硬约束后真模型两首主色真正分开（palette 色相差 **[0]175.0°/[1]171.8°/[2]176.9° 全 ≥60°**，判据一字未动）；H27 修复在真生成上成立（Pass 2 首发 299.5s/536.7s 都拿到完整响应）；**但 Pass 2 两首都没写出合格脚本**（三次输出 ~22–23k chars 全「Unexpected end of input」，疑似 max_tokens=8000 正文截断、Pass 2 无 finish_reason 诊断日志定性证据不足；悲另撞内核 660s 等待窗），像素/落库断言未达成，真套件 **13/22**，arousal 差 0.36<0.4 本轮也未达成，「5 首主观」实际 0 首完成——**M29 仍 🚧**。剩余顺序 **M29 收尾第五步（token 额度口径修 + 复跑，需用户批准预算；第四步换 flash 模型 + v3 长度约束已跑：600s 瓶颈解决、新瓶颈 reasoning 吃光 max_tokens，32000 档已验成立）→ M20（1 天）→ M35**。2026-11-24 补记 **M29 收尾第四步（换 flash 模型 + 提示词长度约束）已跑**（本次 `M29:` 提交，见 §4.5 第 16 条定性结论 + 第 17 条新坑、§5 第 7 项）：GET /models 核对真实 id `bailian-token-plan/deepseek-v4.1-flash-1017`（裸 id 不在列表）；animation-v3 长度预算（≤12000/硬 16000）+ v2 归档回退；run-real 4 发证实 **600s 时间瓶颈被换模型解决**（~74s vs >600s）但该上游 max_tokens 记 reasoning+正文合计、默认思考吃光 16000 额度 → 502 空回复无产物（Pass 1 2000 档同病）；余量 1 发定性 **32000 档 68.5s 产出 8423 chars 完整合格脚本**（修法①成立）；M29 仍 🚧，剩 MOOD_MAX_TOKENS 提档/reasoning 降档（待批）+ 复跑 4 发（需预算）。项目全程由一个人 + AI 结对推进，这份文档是"蒸馏版"：**为什么这么做**和**踩过什么坑**在代码里读不出来，都在这。
>
> 读完想接着干，先看第 5 节（待办）。要跑起来，看第 6 节。

---

## 1. 项目目标与当前完成度

### 1.1 这个项目是什么

Windows 桌面动态壁纸（Wallpaper Engine 的轻量替代）：**一个真正的控制面板 + 一个只管渲染的内核**。

- 面板是 WebView2 里的 HTML/CSS（React 之类的框架一个都没用，手写 DOM），承载库 / 播放列表 / 音乐 / 正在播放 / 动画库 / 设置六个视图。
- 内核每块屏一个 `HwndSource`，`SetParent` 进 Explorer 的 `WorkerW`，画面在桌面**图标下面**。
- 直接读本机 Wallpaper Engine 库（Steam 创意工坊 `431960` + 自建工程），图片 / 视频 / 网页壁纸能放，`.pkg` 场景只放预览。
- 音乐中枢：Node 边车（`core/`）跑 LX 音源脚本取歌址 → 流代理 → `MediaPlayer` 出声；歌词解析成统一文档画到桌面和面板上；可以让大模型照着一首歌的歌词写一版歌词动画。

当前版本号只是提交历史里的里程碑编号（M0 → M30），没有语义化版本。**发布包**是"把 `E:\penguin-wall2` 整个文件夹压一下"，没有安装包、没有自动更新。

### 1.2 已经能用的（真机验过，有日志与截图）

| 能力 | 状态 | 证据在哪 |
| --- | --- | --- |
| 挂桌面（Win11 26H1 新布局：WorkerW 是 Progman 的子窗口） | ✅ | `attach: new layout, WorkerW child of Progman = …`、`adopt: ok` |
| 图片 / 视频 / 网页 / WE 工坊 / 自建工程 | ✅ | 库扫描日志、右侧实时预览 |
| 视频两条解码路（Chromium → Media Foundation）+ 原因卡 | ✅ | `m28/run.mjs` 42/42 |
| 参数系统（`wallpaper.json` → 面板旋钮 → 页面收值） | ✅ | 内置「参数演示 · 极光」壁纸 |
| 播放列表（顺序 / 随机 / 间隔 / 面板关着也换） | ✅ | `playlist: rotating to …` |
| 托盘 + 媒体键（独占，可关） | ✅ | m8 日志 |
| LX 音源脚本（程序自己的 `lx\*.js`，沙箱 vm 里跑） | ✅ | `m10/run.mjs` 37/37 |
| 音乐页：五平台搜索、播放、队列、歌单、喜欢、十份排行榜 | ✅ | `m16/player.mjs`、`m15/playlists.mjs` |
| 桌面歌词 + 播放页整份歌词（点一句跳那句） | ✅ | `m11/lyrics-on.mjs` 10/10 |
| 自定义歌词渲染器（`penguin.lyric/1`，改完存盘自动重读） | ✅ | m10、m17 |
| 动画库（一首歌一份动画：绑定 / 默认 / 改名 / 移除 / 导入 / 整理） | ✅ | `m18/run.mjs` 82/82 |
| AI 写一版动画（服务商 / 模型 / DPAPI 密钥 / Magpie 中转） | ✅ | `m14`、`m16b` 43/43、`m16.5` 43/43 |
| AI 写的动画按歌入库（同名重写、同内容复用、非当前歌只入库） | ✅ | `m19/run.mjs` **49/49**（H27 轮 2026-11-23 真跑复绿，日志 `tests/m19/out/acceptance-run-h27.log`；M29 C2 轮的 41/49 系套件 behavior 位置队列未给 Pass 1 留位错位，非产品回归——本轮假服务器改**按请求内容分派**结构性修复，产品判据一字未动，见 §5 第 7 项与 `tests/README.md` 变更登记） |
| 设置页重排（两行卡片的音源脚本、键值两列的预览、窄窗适配） | ✅ | `m26/run.mjs` 58/58 |
| 歌词层置顶（透明悬浮层、点击穿透、全屏/面板让路、单层画词、ini `lyric_topmost` 记住） | ✅ | `m30/run.mjs` **ALL PASS (58/58)**，日志 `m30/acceptance-run-m30fix4.log`；未验证四项见 §5 第 1 项 |
| Magpie 原生适配（预设 magpie 空 key 直接可用、占位符 3425、超时默认 300/上限 600、超时不重试且文案人话） | ✅ | `tests/m31/run.mjs` **ALL PASS (48/48)**（日志 `tests/m31/out/acceptance-run-m31.log`）：GUI 真程序预设空 key「测试连接」+「AI 写动画」双通、429 换模型重试对照组、300 秒真超时生成只发一发不重试、真网关 `test()` 895ms verified=true；真生成（174s+ 烧 token）未跑如实标注；回归单测 38/38、m16b 43/43、m28 42/42 |
| 验收资产入库（八套验收脚本进仓库 `tests/`，路径配置化 + fixture 现造，用户资产与密钥零入库） | ✅ | M32 入库轮真跑：`tests/m28/run.mjs` **ALL PASS (42/42)** + `tests/m16b/run.mjs` **ALL PASS (43/43)**（日志分别在 `tests/m28/out/acceptance-run-m32.log`、`tests/m16b/out/acceptance-run-m32.log`）；其余六套只做配置化与静态检查，前置见 `tests/README.md` 与 §5 第 0 项 |
| 时钟频率与播放条手感（M25：`clock_hz` 白名单 25/30/50/60 默认 30、`music_tick_ms` 默认 250 clamp 100..1000、面板 rAF 插值 + `transform:scaleX` 播放条，拖动/暂停/seek/换歌不回跳；ini-only 不上设置页） | ✅ | `tests/m25/run.mjs` **ALL PASS 57/57，1 SKIP**（F CPU 增量无可靠自动化口径，如实未验证；日志 `tests/m25/out/acceptance-run-c2.log`）：A4 err95=16.4ms/errMax=17.8ms（<50，面板侧）、A5 paint95=0.1ms/paintMax=0.5ms（<2，rAF 回调内 JS）、D1–D4 不回跳、30/60Hz 各跑一次（桌面 clocks 28.4/58.7Hz）、E 保守对照四张截图；C1 `8a7d959` + C2 `b84fcfb`，详见 `PLAN.md` M25 行与 §5 第 3 项；时钟实现为什么重写见 H24 |
| 真频段音频反应（M22：边车 ffmpeg 离线分析 8 段能量/energy/beat/BPM，搭 `penguin-clock` 同频下发，内置/模板渲染器四档降级 bands→beat→words→static，`audio_reactive=0` 软关 / `--no-audio` 硬关） | ✅ | m22 三段 **C1 39/39 + C2 61/61（0 SKIP）+ C3 40/40 = 140/140**（日志 `tests/m22/out/acceptance-run-m22-c{1,2,3}.log`）：真程序 30s≈900 帧（clocks 30.0Hz）、seek 60s ai=1838 跟上、暂停 ai/e 极差 0、**像素随能量变化**（响段粒子柱彩色像素 26120 vs 轻段 0、整帧差 3.51%，drift `audio=bands`）；桌面/置顶层/面板三处同源；改频 30→60 缓存作废重析过渡不漂移；K5 软关+内置渲染器 drift `audio=words` 实证退档；两开关差异（硬关订阅页 0 帧时钟 vs 软关 630 帧 audioPending）；老渲染器零报错（契约不升版本）；C1 `542bda0` + C2 `dc539cd` + C3 本次提交，详见 `PLAN.md` M22 行与 §5 第 4 项；**CPU 增量 <5% 无自动化口径如实未验证** |
| 分析驱动自动风格（M23：BPM/能量/亮度挑 tier 候选与强度——lively=bpm≥128 且 energy≥110、calm=(0<bpm<90) 或 energy<55、其余 steady，基础 0.6/1.0/1.3 + 亮度修正钳 [0.5,1.4]；绑定/歌名优先级绝不抢；ini `auto_style` 默认开） | ✅ | `tests/m23/run.mjs` **ALL PASS 60/60**（S 静态 8 + B 真边车 7 + R 真程序 37 + Z 现场 8，日志 `tests/m23/out/acceptance-run-m23.log`）：三条合成轨落三档（lively 1.4 / calm 0.5 / steady 1.0）、优先级保护专门断言（bound/title siSeen=0 + skipped 日志 + 有绑定条目不当候选）、auto_style=0 回旧行为、老渲染器零报错、--no-audio 连分析都没有；回归单测 69/69（+21）、m16b 43/43、m28 42/42、m33 27/27、m22 39/61/40、m25 57/57 1 SKIP（第三遍全绿，死时间伪影，判据未改）；详见 `PLAN.md` M23 行与 §5 第 5 项 |
| AI 提示词外置 + 失败重试（M24：`assets/prompts/lyric-animation.md` animation-v2 八段结构 + 性能预算 30fps/常驻/多屏/125%/每帧≤2ms，`{{clockHz}}`/`{{hasAudio}}`/`{{audioSummary}}` 注入真值、音频摘要没就绪不编数字，读不到回内置 v1，语法错/缺≥2 标记重试一次，ini `llm_prompt=animation-v1` 回滚） | ✅ | `tests/m24/run.mjs` **ALL PASS 64/64**（S14+B27+R14+Z9，日志 `tests/m24/out/acceptance-run-m24.log`；假 OpenAI + 沙箱真边车 + 真 exe GUI 四跑，零 token）：语法错重试落盘（B4/R2 `已换上 347230.js`）、缺 3 标记重试后仍失败才报失败（B5 恰好两次）、v1 回滚（B7/R3）、文件缺失回内置 + builtin 日志（B8）、clockHz 30/60 真值不是 25（B1c/B2/R1b/R4）、音频就绪真摘要 bpm=138/352chars（B9）、日志无 key 硬断言（B11/R5）；**L27「每 25 Hz」债务已还**；回归单测 69/69、m16b 43/43、m14 26/26、m19 49/49、lib 自测（`restore-llm-key.selftest.mjs`）27/27，其余按约定留收尾；详见 `PLAN.md` M24 行与 §5 第 6 项 |
| 情绪画像 + 两段式生成（M29 C1+C2：Pass 1 画像进库可显示/可手改/可重新分析，Pass 2 画像原样注入提示词 + `// MOOD:` 头 + 外置模板六行对照表，`llm_mood_pass=0` 回单段） | ✅ **已交付（2026-11-24 第八步：主观记录获用户确认「我觉得可以了」）**；历史：🚧 代码交付、**H27 已修且真生成复跑已跑（2026-11-23 收尾第二步）**：色相提示词起效（画像层色相差全 ≥60°）、Pass 2 两首无合格产物（疑似截断 + 内核 660s 窗，§4.5 第 13/14 条），像素/落库未达成，**仍未标 ✅** | 假模型 `tests/m29/run.mjs` **ALL PASS 69/69**（S11+B26+R23+Z9，含 C2 注入断言）+ core 单测 **106/106**；真生成 4 发实测：Pass 1 两发 `finish=stop source=pass1`（燃 63.2s / 怅 35.9s，arousal 差 0.46>0.4），**Pass 2 两发 ~302s 死于 undici headersTimeout（H27，`llm_timeout=600` 不生效）**——主副歌像素/跨首截图色相/产物落库未跑到，不写已验证；回归链（C2 收尾轮真跑）m16b 43/43、m24 64/64、m14 26/26、**m19 41/49（8 FAIL：套件 behavior 队列未给 Pass 1 留位错位，非产品回归证据——H27 轮已修套件并复跑 49/49）**；详见 `PLAN.md` M29 行与 §5 第 7 项。**H27 收尾第一步（2026-11-23，本次 `H27:` 提交）**：chat 传输层改 `transportJson`（node:http/https，`stream:false` 与 JSON 形状不变，假服务器零改动），`llm_timeout=600` 真生效（305s 延迟响应头实测成功，见 §4.4 H27 与 `tests/m31/h27.mjs`）；m19 假服务器改按请求内容分派复跑 **49/49**；回归真跑 core **114/114**（+10 传输层）、m29 假模型 **69/69**、m24 **64/64**、m31 **48/48**（含 300s 真超时走新传输）、m16b **43/43**；**真生成未复跑（另派），M29 仍不标 ✅**。**收尾第二步（2026-11-23，本次 `M29:` 提交）**：MOOD_SYSTEM 加配色分离硬约束（主色按 arousal/valence 落色相区、强调色环形差 ≥90°、basis 写明主色色相），真 Pass 1 两首合格（燃 47.1s label=燃 arousal=0.68 palette=[#e8561a,#1f4f8f,#f2f7ff] / 怅 52.5s label=怅 arousal=0.32 palette=[#5c7f94,#c97b3f,#f5f2ec]），**palette 色相差 [0]175.0°/[1]171.8°/[2]176.9° 全 ≥60°（判据一字未动，提示词起效有 basis 原文证据）**；H27 修复真生成成立（Pass 2 首发 299.5s/536.7s 完整响应）；**Pass 2 三次输出 ~22–23k chars 全「Unexpected end of input」无产物**（疑似 max_tokens=8000 截断，Pass 2 无 diag 日志不猜死；悲重试撞内核 660s 窗「边车没有响应（ready）」，边车没崩）；真套件 **13/22**（计划 4 发实际 6 发含 2 发产品质量重试，B2/G-b 抓住）；arousal 差 0.36<0.4 本轮未达成；像素/落库/H1 截图未跑到；「5 首主观」实际 0 首；回归 core **115/115**（+1）、m29 **69/69**、m19 **49/49**、m24 **64/64**；现场 keys 284→284、ini 396B sha a50fb66e 前后一致、9 表 26 首、lyric 原位、无残留。**M29 仍 🚧，剩 Pass 2 截断定性/修 + 再复跑（需预算）**。**收尾第四步（2026-11-24，本次 `M29:` 提交）**：李先生拍板换 flash 模型 + 长度约束——GET /models 核对真实 id `bailian-token-plan/deepseek-v4.1-flash-1017`（裸 id 不在列表）；提示词 animation-v3 加长度预算（≤12000/硬 16000），v2 原样归档可经 `llm_prompt=animation-v2` 回退（core 单测 +4=123/123）。run-real 4 发：**600s 时间瓶颈被换模型解决**（Pass 2 ~74s 跑完 16000 额度，qwen 同档 >600s），**但该上游 max_tokens 记 reasoning+正文合计，默认思考吃光额度 → 两发 502 空回复无产物**（Pass 1 2000 档同病退启发式，§4.5 第 17 条新坑）；余量 1 发改作定性（直连单发 max_tokens=32000）：**68.5s finish=stop 8423 chars 完整合格脚本**（reasoning 13207+正文 3141，palette/强度/MOOD 头全命中）——修法①对 Pass 2 成立。真套件 16/23，像素/落库/H1/H2/H3 未达成，「5 首主观」实际 0 首，**M29 仍 🚧**；回归 core 123/123、m29 69/69、m24 64/64、m19 49/49、m31 48/48、wait-window 16/16，m22 渲染零改动按条件不跑；现场 keys 284→284、ini 396B sha a50fb66e 逐字节、9 表 26 首、lyric 6 份原位、无残留。**第四步补修已落地（2026-11-24 晚）**：`llm_tokens` 默认 16000→32000（`core/llm.mjs` + `MainWindow.cs` 两处同步）、`MOOD_MAX_TOKENS` 2000→8000，依据是 32000 档定性实测 68.5s/8423 chars 完整合格脚本；core 4 条 + m29 套件 2 条断言随定档改值（钳制上下限判据一字未动），回归 core **123/123**、m29 **69/69**（首跑 67/69，2 条写死 16000 的断言对齐后复跑）、m24 **64/64**、m19 **49/49**、m31 **48/48**。**第五步已跑（2026-11-24 晚）：真生成首次成功**——燃 13.0KB/98.7s、悲 11.7KB/113.6s 各恰好 2 请求，落库 d/e/f 全过、**H2 色相 ≥60° 与 H3 arousal 差 0.44>0.4 首次达成**；但**截图跑没用上绑定档**（缺 `(bound wy:` 绑定档行、出现 `lyric: asking` 又要去生成），像素 h/j 与 H1 是拿无效截图算的数，**不能当产品结论**；产物随盾归位丢失 → 已在 run-real 加**生成后立刻留档 out/products/**。**剩：定性并修截图跑绑定 → 重跑测量（需新预算 4 发重生成）**。**第六步已跑（2026-11-24 深夜，本次 `M29:` 提交）：截图测量路径定性为产品 bug 并修（H32）**——CLI 自动播放从不走 SyncLyricLibrary，SeedQueueFromOptions 补一行修复；`lyric: asking` 读法纠正（取词零 token，不是生成）；新零 token 入口 `tests/m29/shot-path.mjs` **23/23**（假产物+绑定库，bound 行/零 LLM/两 seek 复用/像素指纹全过）；留档改动核实 5/5；**像素 h/j 与 H1 仍需新预算 4 发重生成才能验（§4.5 第 18 条），M29 仍 🚧** |
| 模型选择器原生化 + 动效无障碍（M34：原生 select + base-select 全定制选项恒全列表、可见「暂停动画」按钮 + ini `ui_motion` + reduced-motion 分类型分治、WPF 慢推/呼吸门扩围已批准） | ✅ 2026-11-23 交付 | `tests/m34/run.mjs` **ALL PASS 87/87**（S19+D 面板 24+D 渲染器 16+R19+Z9，日志 `tests/m34/out/full-run-2.log`；第一遍 76/86 的 10 条失败全是测试侧口径/时序，未放宽产品判据）；m33 改写版 **20/20** 承接 Bug1 等价强度（`ui/llm-models.js` 退役，filterModels 单测 106→104）。回归逐个真跑：core **104/104**、m16b **43/43**、m24 **64/64**、m22 C1 **39/39** / C2 **61/61** / C3 **40/40**、m26 **58/58**（首跑 56/58 定论为驱动脆弱：旧 NodeList 连点只有首卡真被点中且首卡恰是当前壁纸，探针实证 first=current=参数演示，修驱动每轮重查 + 补 shieldDb/shieldLlm，非产品回归）、m28 **42/42**（预防性：Sources/Surface 动了但 m28 无图片/渐变直接断言；首跑 29/42 的 13 FAIL 全派生自套件前置缺口 no ffprobe，测试侧 ensure ffmpeg_path 后全绿）。**m19/m29/m31 未跑**（归 M29 收尾，setInput 适配未真验如实标注）。H28（部署落后须重 build 核哈希）/H29（base-select 原生键盘行为）见 §4；判据/驱动变更登记见 `tests/README.md`；详见 `PLAN.md` M34 行与 §5 第 9 项 |

**当前基线**：单测 `node --test \"core/test/*.test.mjs\"` **128/128**（M38 起 +5 路由级：yrc 优先/缓存只问一次/无 yrc 也只问一次/老缓存升级/重问失败留旧词；并注明 Node 24 不认 `core/test/` 带斜杠目录参数）（M29 收尾第四步 +4 v3 长度预算/归档回退断言，2026-11-24 真跑；此前 119/119 = 第三步 +4 maxTokens/pass2 diag；再前 115/115 = 第二步 +1 配色分离提示词断言）（m33 Bug1 起 39，M22 C1 起 +9 音频，M23 起 +21 autostyle，M29 C1 起 +25 mood，H26 +5，M29 C2 起 +7 Pass2 注入；M34 退役 2 条 filterModels 单测（106−2）——`ui/llm-models.js` 随模型格原生化整个删除，判据对象消失，退役不是放宽，见 `tests/README.md` M34 判据变更登记；**H27 起 +10 传输层单测（`llm-transport.test.mjs`），2026-11-23 H27 轮真跑**）；`cmd //c build.cmd` → `BUILD OK` + `DEPLOYED`；上面那些 mNN 假模型验收 **全部 ALL PASS**（M29 真生成验收除外——H27 传输层已修（2026-11-23，见 §4.4 H27），真生成复跑另派未跑；**m19 在 M29 C2 收尾轮的 41/49（8 FAIL）已定性为套件 behavior 位置队列未给 M29 Pass 1 留位错位，H27 轮改按请求内容分派后复跑 49/49，产品判据一字未动，见 §5 第 7 项与 `tests/README.md` 变更登记**；M32 起脚本以仓库 `tests/` 为准，历史原件在 `E:/tools/media-test/`，见 §2.5；m25 套件有一条已登记的测量伪影缺陷，见 §4.5 第 11 条）。

### 1.3 半成品与已知缺口

- **音频可视化没有实时波形**：`MediaPlayer` 交不出 PCM（见第 3 节 D6）。M22 起有**预分析的真频段**（边车 ffmpeg 离线算 8 段能量/energy/beat，搭 `penguin-clock` 下发，见 §1.2 与 `docs/lyric-renderer-guide.md` 5.7）；没有 ffmpeg/分析没就绪时退回"只用词时间"的节拍层（M21），再没有就静态。示范壁纸「音频反应粒子」仍是页面内离线 FFT 的老做法。
- **WPF 解码的视频（mkv/avi/wmv）上还没有歌词**：透明覆盖层实验做通了（`PLAN.md` 的 M3b），但没接到播放链上。
- **`.pkg` 场景壁纸**：只放作者随包的 `preview.gif/jpg`，不是真渲染。
- **多屏只有一个策略**："所有屏幕同一张壁纸"，没有按屏分设、没有电池策略。
- **验收脚本已入库（M32，2026-11-20，`a0285b1`）**：曾经的「交接最大单点风险」已解除——仓库 `tests/` 为准（八套），开发机 `E:/tools/media-test/` 是历史原件（回退底牌，清理待定），见第 5 节第 0 项与 §2.5。未入库的套件（m3b–m9、m11–m13、m15、m16、m16.5、m17 等）仍只在开发机上。
- 场景（`.pkg`）之外还有一批未实现的规划项，见第 5 节。

---

## 2. 架构与关键文件说明

### 2.1 进程与目录

```
penguin-wall.exe            ← 主进程（WPF，.NET Framework 4.8，C# 5 语法）
 ├── 面板窗口（MainWindow）  ← WebView2 加载 ui/runtime-*.html（由 ui/index.html 复制而来）
 ├── 每屏一个 Surface      ← HwndSource，SetParent 到 WorkerW，画面在图标下面
 ├── 托盘（TrayIcon）+ 媒体键（Hotkeys，RegisterHotKey）
 └── Node 边车（core/index.mjs）  ← 由 Core.cs 拉起，端口/token 写在 data\core.json
      └── 每支 LX 音源脚本一个 vm 子上下文（lx.mjs + lx-host.mjs）
```

数据全部在**程序旁边**，不在 `%LOCALAPPDATA%`：

```
<exe>\penguin-wall.ini     设置（fps、暂停策略、窗口尺寸、当前壁纸、lyric_layer、lyrics、folders …）
<exe>\data\core.db         边车的 node:sqlite（meta / track / playlist / playlist_track / lyric / saved_playlist / favorite / state 八张表）
<exe>\data\core.json       边车连接信息（port / token / pid，每轮新 token）
<exe>\data\llm.json        AI 服务商档案（**不含密钥**）
<exe>\data\llm-keys.dat    密钥库（PWKEY1 + DPAPI 密文）
<exe>\data\penguin-wall.ini.bak-*   旧 ini 迁移时的回滚备份（**里面可能含明文 llm_key**，别删、别打印）
<exe>\lx\                  音源脚本（*.js 启用，*.js.off 停用，removed\ 是"已移除"）
<exe>\lyric\               歌词动画（*.js）+ library.json 索引 + removed\
<exe>\wallpapers\          内置壁纸
```

### 2.2 源码文件职责（`src/`，C# 5）

| 文件 | 职责 | 改它之前要知道 |
| --- | --- | --- |
| `Program.cs` | 入口、单实例互斥（`Global\PenguinWall2.SingleInstance`）、命令行参数、截图/自测 | 截图类参数是测试的唯一入口，别删 |
| `MainWindow.cs` | 面板窗口（WebView2 宿住）+ **全部 `cmd` 协议分发** + 状态推送 | 最大的一个文件（近 3000 行）；`SendState()` 是全量重推，面板靠它重渲染 |
| `Engine.cs` | 每屏一块表面、库、播放列表、暂停策略、守夜定时器、当前壁纸 | `Start()` 里 `Options.File ?? Config.Get("current")` 决定开机放哪张 |
| `Surface.cs` | 一块屏的渲染窗口（HwndSource）、页面要置顶时抬到图标之上 | 透明/置顶相关的坑都在这里 |
| `DesktopHost.cs` | 找 WorkerW、SetParent、把失败原因翻译成人话 | Win11 26H1 的布局与旧版不同（见第 4 节 H1） |
| `Sources.cs` | 图片 / 视频 / 网页 / 兜底渐变；注入给网页的鼠标 bridge 与参数通道 | 网页壁纸静音的硬约束在这里 |
| `Pointer.cs` | 全局光标轮询 → 鼠标位置/按键送进页面 | 只有鼠标，没有键盘/滚轮 |
| `Library.cs` | 扫目录、解析 `project.json`、找 Steam 工坊与工程 | 子文件夹没有 `project.json` 就扫不出来 |
| `MediaProbe.cs` | ffprobe 读编码/分辨率/时长/容器，按 路径+大小+mtime 缓存 | 视频"能不能播"的判据 |
| `Music.cs` | 单实例 `MediaPlayer`：出声与时钟真值 | 只认一个实例，换歌是换 `MediaPlayer.Source`；M25 起时钟是专用线程 + 高分辨率 waitable timer（H24） |
| `Audio.cs` | M22 音频反应内核半边：请求边车分析（fps=ClockHz）、轮询缓存帧、`FrameAt` 按**缓存行自己的 fps** 查表、`AddFields` 是桌面层/置顶层/面板 tick 三处共用的唯一下发出口；`SetClockHz` 改频触发重析；`--no-audio` 硬关（连节拍层也不开）vs `audio_reactive=0` 软关（帧帧 audioPending） | 换歌清空旧帧；位置是唯一真相（seek 换索引、暂停发同一帧）；降级链每步留日志 |
| `Lyrics.cs` | 选歌词渲染器、把视频/图片包成带歌词的临时页、占位歌词文档 | 渲染器按 mtime 重读 |
| `LyricLibrary.cs` | 动画库：`library.json`、命名去重、按歌解析、绑定/默认/改名/移除/导入 | 头部注释 `// @penguin-layer name=…` 是身份 |
| `LlmConfig.cs` | 服务商/模型/密钥档案、预设目录、旧 ini 迁移 | 迁移只在 `llm.json` **不存在**时发生 |
| `SecretVault.cs` | `data\llm-keys.dat`（PWKEY1 + DPAPI） | 换个 Windows 账户/机器就解不开，面板会让人重填 |
| `Core.cs` | Node 边车守护：拉起、1 Hz 探活、1→2→4→8→16→30 秒退避重启 | 壁纸被强杀时 node 靠 stdin EOF 自己退出 |
| `LxScripts.cs` | 面板那套"文件操作即全部操作"（add / off / remove / list） | 只改文件，不碰边车数据库 |
| `SongKey.cs` | 「同一首歌」归一化（换源守卫与动画库共用） | 改这里同时影响换源与按歌匹配 |
| `Relocate.cs` | 检测"自己在低完整性目录里"，并找出应该运行的那一份部署副本 | 低完整性进程既 SetParent 不了、也起不了正常副本，只能告诉用户跑哪个 |
| `Settings.cs` `Playlist.cs` `Properties.cs` `Thumbs.cs` `Icons.cs` `TrayIcon.cs` `Hotkeys.cs` `Interop.cs` `Log.cs` `Options.cs` | ini 读写与开机自启 / 轮换顺序 / `wallpaper.json` 旋钮 / 预览图 data URI / 运行时画图标 / 托盘 / `RegisterHotKey` / Win32+DWM / 日志 / 命令行参数 | 见 README 的文件表 |

### 2.3 边车（`core/`，纯 ESM，**不需要 npm install**）

`index.mjs`（启动/退出）→ `api.mjs`（HTTP 路由 + token 校验）→ 各功能模块：

- `lx.mjs` + `lx-host.mjs`：读 `lx\*.js`，一支脚本一个 vm 子上下文（只给 lx API + 少量标准对象，**没有 require/process/fetch/fs**）。
- `resolve.mjs`：DNS。先问系统，答案是 `0.0.0.0`/`::` 才去 `dns.alidns.com`（DoH，只换地址、SNI 不变），IPv4 优先。
- `proxy.mjs`：给 `MediaPlayer` 的流代理（Range/206、UA/Referer、上游不认 Range 自己切片）。
- `fallback.mjs`：MF 解不了的（ogg 等）用 ffmpeg 转 16-bit WAV，带缓存。
- `lyric.mjs`：LRC / 增强 LRC / WebVTT / QQ 逐字 → 统一 `LyricDoc`（逐行源自动合成逐字）。
- `lyric-api.mjs`：音源自己不给词时问平台接口（网易/QQ，免 key）。
- `search.mjs` / `charts.mjs` / `playlists.mjs` / `store.mjs`：五平台搜索、十份榜单、歌单解析与入库、sqlite。
- `llm.mjs`：拼提示词（歌词文档 + 参考渲染器全文 + 歌名 + 额外要求）、OpenAI 兼容请求、去围栏、语法检查；另有 `/v1/llm/models`、`/v1/llm/test`。**H27 起 chat（生成）走导出的 `transportJson`（node:http/https，按 endpoint 协议选模块）**：`stream:false` 与响应 JSON 形状不变，超时完全由 `llm_timeout` 说话（连接/等响应头/收正文一个整体 timer，到点 `request.destroy()` 并以 `name='AbortError'` 拒绝 → M31 超时分支照走），不再有 undici 的隐式 300s headersTimeout；`agent:false` 一次性连接 + 单一 `finish()` 收口（清 timer + 销毁请求，无悬挂句柄、无二次 reject）。`GET /models` 与 `test()` 的 ping 仍是 fetch——固定短超时（2–60s / 30s）的快请求，远够不着 300s 那层，不构成 H27 风险（理由写在文件头注释）。**M24 起提示词外置**：`assets/prompts/lyric-animation.md`（`version:` 头，按 mtime 重读），`{{clockHz}}`/`{{hasAudio}}`/`{{audioSummary}}` 由边车渲染真值（clockHz 来自内核请求 = 实际 `clock_hz`，音频摘要来自 M22 分析缓存，没就绪不编数字）；读不到文件回内置 v1（SYSTEM 常量原样保留，老行为不变），日志 `llm: prompt <version|builtin>`；ini `llm_prompt=animation-v1` 回滚。**语法错或契约缺 ≥2 标记自动重试一次**（同一提示词 + 「上次的问题：…」+ 上次输出截断，最多一次，第二次仍失败才报失败；与 M16.5 换模型重试是两层，质量失败不换模型）。原 L27「每 25 Hz」硬编码债务已还（§5 第 6 项）。
- `audio.mjs`（M22）：离线音频分析——ffmpeg 解成 8kHz 单声道 → 8 个 biquad 带通 RMS→dB→0–255（频段 60Hz–4kHz，Nyquist 收口）+ 全带 energy + beat（低频超前 0.5s 均值 1.35 倍且距上次 ≥120ms）+ BPM；每帧 10 字节 `[8 bands, energy, beat]` 缓存进 `core.db` 的 `audio_analysis` 表（按 track_key，本地文件带 sha256+mtime 指纹，**fps 与 clock_hz 不符即作废重析**）；路由 `POST /v1/audio/analyse`、`GET /v1/audio/analysis`；开关 ini `audio_reactive` / `--no-audio`，无 ffmpeg 只记 `audio: no ffmpeg, beat layer only`。
- `autostyle.mjs`（M23）：分析驱动自动风格纯函数（`pickStyle`/`featuresFromFrames`/`autoStyleForRow`，零 npm 依赖）——lively=bpm≥128 且 energy≥110；calm=(0<bpm<90) 或 energy<55；其余 steady；基础强度 0.6/1.0/1.3，亮度≥0.40 +0.1、<0.20 −0.1，钳 [0.5,1.4]（**门限是 M23 轮决策**，v1 §5.10 只给方向；亮度照 v1 §6.6「8 段里高频 3 段的能量占比」；bpm=0 不猜 lively）。`audio.mjs` 在 GET analysis 就绪时附 `autoStyle`（ini `auto_style` 默认开，=0 字段消失）。
- `mood.mjs`（M29 C1）：Pass 1 情绪画像——`buildMoodMessages`（画像提示词，要求没音频按歌词估并写明依据 `basis`、有音频用真摘要不编数字）、`validateMood`（label/valence·arousal 0–1/palette 恰好 3 色/sections 时间单调不重叠·intensity 0–1/motifs 非空，兼容 v1 别名 from/to/label）、`parseMoodJson`（去围栏 + 配平括号收口）、`heuristicMood`（有真分析用 BPM/能量/亮度算 arousal·valence、没音频按歌词关键词估，都写明依据）、`createMood`（`POST /v1/llm/mood`，`max_tokens=2000`——原 600 在真网关下正文 JSON 截断，H26 证据与修法；**任何失败只发一次请求后退启发式**，日志原文 `mood: fallback heuristic`，不重试不烧 token；每次有响应落诊断日志 `mood: pass1 diag finish=… usage=…` + `mood: pass1 raw(Nch): …` 脱敏截断原文，定性截断/混入/格式/校验用）。复用 `llm.mjs` 的 `endpointOf/lyricText/audioSummaryOf/transportJson`（H27 起 Pass 1 与 Pass 2 同走 node:http/https——它也是受 llm_timeout 控制的非流式 chat），零 npm 依赖。**Pass 2 带画像写渲染器已交付（C2）**：内核 `BeginAnimation` 把确认过的画像（Pass 1 新分析/缓存复用/手改）随请求 `mood` 字段交给边车（日志 `mood: pass2 with profile (label=…)`），`llm.mjs` `moodUsable`（label/palette 3 色/sections/motifs 四样缺一不可）+ `moodPromptBlock` 把画像 JSON **原样**注入 user message 的「已确认的情绪设定，必须遵守」段（v1 五条要求 + 首行 `// MOOD:` 头要求）；「情绪 → 视觉」六行对照表在外置模板 `assets/prompts/lyric-animation.md`「情绪画像（Pass 2，可选）」段。没有/不合格画像整段不出现，M24 单段行为原样（`llm_mood_pass=0` 回滚不受影响）。**M29 收尾第二步（2026-11-23）起 MOOD_SYSTEM 带「配色分离」硬约束**：主色色相按 arousal/valence 落情绪区（高唤起暖区/低唤起冷区）、强调色与主色环形差 ≥90°、basis 写明主色色相度数——真模型两首 palette 色相差从 0.5° 拉到 175.0°（判据 ≥60° 一字未动，见 §5 第 7 项）。
- `test/`：`node --test` 的 115 项纯逻辑测试（M29 收尾第二步 +1 配色分离提示词断言）（m33 Bug1 起 39，M22 C1 起 +9 音频，M23 起 +21 autostyle，M29 C1 起 +25 mood，H26 修复 +5，M29 C2 起 +7 Pass2 注入；M34 退役 2 条 filterModels 单测，106−2；H27 起 +10 传输层：`llm-transport.test.mjs`，协议选模块 = 无证书结构断言必跑 + openssl 运行时自签回环 TLS 子断言〔证书生成在 os.tmpdir、跑完即删，仓库零 `.key`/`.crt`；openssl 缺失如实跳过 TLS 子断言并标注原因，结构断言照跑〕）。

### 2.4 面板（`ui/`）

- `index.html`：标题栏 + 左导航 + 主区 `#content` + 右栏 `#side`（预览详情）。
- `app.js`：单文件、ES5 风格（`var` + `function`），六个视图的渲染函数 + 事件委托（`data-view` / `data-card` / `data-cmd` / `data-lx` / `data-lyb` …）。**所有后端交互都是 `postMessage({cmd:…})`**。
- `style.css`：深色主题；变量在 `:root`；`.app` 是三列栅格（88px / 1fr / 404px，窄窗 336px）。
- `llm-models.js`：模型名过滤纯函数，面板与单测共用。

**协议**：前端 → `{cmd:…}`，后端 → `{type:state|status|thumb|musicState|musicTick|musicSearch|…}`。完整清单见 `README.md` 的「面板 ↔ 内核协议」。

### 2.5 测试资产（**仓库内 `tests/` 为准**，M32 起）

M32（2026-11-20，`a0285b1`）把八套验收脚本搬进了仓库，**往后以仓库 `tests/` 为准，新模块的验收脚本直接写进 `tests/mNN/`，不再留仓库外**：

```
tests/
  README.md           各套前置条件、环境变量覆盖表、fixture 现造方法
  lib/                env.mjs（8 个环境变量：PENGUIN_DEPLOY/PENGUIN_FFMPEG/PENGUIN_NODE/PENGUIN_CSC/
                      PENGUIN_MEDIA_TEST/PENGUIN_BIG_VIDEO/PENGUIN_LX_SOURCE/PENGUIN_LLM_BAK，带本机默认值）
                      ini.mjs（shieldIni/shieldLlm + 新增 shieldDataBaks）、restore-llm-key.mjs、
                      lx-source.mjs（音源脚本自备检测）、make-media.mjs（fixture 现造）
  m10 m14 m16b m18 m19 m26 m28 m30/   八套：run.mjs（断言）+ *-drive.js（面板驱动）+ fixture 生成代码
                      日志/截图产物进 out/（gitignored）；大二进制 fixture 不入库，脚本现造
```

开发机 `E:/tools/media-test/` 是**历史原件**（M32 只复制不移动，全部保留未动，作回退底牌，清理待定）：

```
E:/tools/media-test/
  m3b m4 m5 m5b m6 m6b m7 m8 m9 m10 m11 m12 m13 m14 m15 m16 m16.5 m16b m18 m19 m26 m28/
  m17/                动画库与节拍层：m17-selftest.mjs（自检）、m17-app.mjs、m21.mjs、m27.mjs
  m25/                M25 验收骨架（未执行；M25 开工时按新规则搬进仓库 tests/m25/）
  m30/                M30 验收原件与 spike
  release/            发布打包与下载页
```

未入库的套件（m3b–m9、m11–m13、m15、m16、m16.5、m17 等）仍只在开发机上。套路写在 `README.md` 的验证表与 `PLAN.md` 的模块行里；**怎么用**见第 6.4 节与 `tests/README.md`。

---

## 3. 技术决策及原因

> 格式：**决定** → 为什么 → 试过什么不行。

**D1. 面板用 WebView2 + 手写 HTML，不用 WPF 控件、不上框架**
WPF 画这种卡片墙太费事；WebView2 与 WE 用 CEF 是同一个思路。不上 React 是因为构建链要 npm + 打包，而这个项目刻意做到"**不需要 npm install**"（边车只用 node 内置模块）。

**D2. C# 5 + 系统自带 `csc.exe`，不用 .NET SDK**
开发机没有 .NET SDK，只有 `%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe`（14.8，C# 5）。所以：
- **不能用** `$"…"` 插值、`?.`、`out var`、元组、自动属性初始化器、`async/await` 语法糖之外的新东西；JSON 用 `System.Web.Script.Serialization`。
- 装 SDK 是可行的，但会引入"机器相关"的构建依赖；现状是"任何一台 Windows 都能编"。
- 代价：字符串拼接到处是 `+`，别看着别扭就"顺手现代化"，那会直接编不过。

**D3. 画面在图标**下面**：SetParent 进 WorkerW**
这是"真桌面壁纸"的唯一稳妥做法。`Surface` 用 `HwndSource` 建窗口再 SetParent。**目录必须在普通位置**（低完整性会 SetParent 失败，见 H1）。低完整性进程也没法让外壳帮忙拉起正常副本（`ShellExecute`/`explorer.exe <path>` 都被 UIPI 拦且不报错，都实测过），所以 `bin\` 里那份只做一件事：弹窗告诉你该运行哪个文件。

**D4. 网页壁纸受控静音（§3.1 修订：可控但默认静音），声音中心仍是 `Music.cs`**
原方案为"网页里一旦允许出声，多屏会叠、暂停策略对不上、和 `MediaPlayer` 抢设备，故全进程 `--mute-audio`"。§3.1 放开为单壁纸**受控音量开关**（配 `wallpaper_audio_enabled=0` 一键回滚至 `--mute-audio`），并强制执行四条硬件/逻辑门控（`Engine.SyncWallpaperAudio` + `WebWallpaper` + `VideoWallpaper`）：① **默认静音**（`CoreWebView2.IsMuted=true` 在 `Navigate` 前即锁死，每张壁纸默认 `audio=false`）；② **仅主屏出声**（副屏始终静音防叠音）；③ **播音乐时自动静音壁纸**（订阅 `MusicEngine.PlayingChanged`，音乐开播瞬时静音、暂停/停播自动恢复）；④ **锁屏/全屏/遮挡挂起同步静音**。`MediaPlayer` 仍是音乐唯一时钟真值，页面通过 `penguin-clock` 对齐时间（`t = 位置 + offset`）。

**D5. 音源脚本只在程序自己的 `lx\` 里，不读 LX 的 `user_api.json`**
LX 的 `user_api.json` 是"脚本管理器"的产物，读它要兼容两种格式、还要处理用户改过的状态，且与 LX 同时运行时两边都占平台。M11 起**只认 `lx\*.js`**：一个脚本一个文件，停用 = 改名 `.js.off`，移除 = 挪进 `removed\`（**永不删文件**——脚本里常带卡密）。

**D6. 没有实时频谱，因为 `MediaPlayer` 交不出 PCM**
试过 `MediaPlayer` 的各种回调，拿不到 PCM；要真频谱只有 WASAPI 环回采集（另一条管线，未做）或离线分析。

**D7. 视频有两条解码路，都失败才显示原因卡**
本机 **Media Foundation 不解 VP9/AV1**，而 **WebView2(Chromium) 不解 mkv**。所以视频先交给页面（Chromium），失败再交系统解码器（WPF `MediaElement`），两条都不行就画一张"原因卡"写明 hresult / 缺解码器，**不能黑屏**。判断"这条能不能解"靠 `MediaProbe.cs` 的 ffprobe 结果。

**D8. 流代理必须支持 Range**
`MediaPlayer` 拖进度要 206；上游不认 Range 时自己切片（`proxy.mjs`）。没有这条，拖进度会卡死或重头放。

**D9. DNS 只在自己的结果被污染时才走 DoH**
星海那套 CDN 的域名在本机被 DNS 污染（系统解析给 `0.0.0.0`）。**不是整套走代理，而是"只换地址、SNI 不变"**：先问系统，只有答案是 `0.0.0.0`/`::` 才去 `dns.alidns.com`，并且 IPv4 优先（这台机器 IPv6 半残，走 IPv6 必超时）。

**D10. 密钥进 DPAPI，ini 里只留非机密项**
`llm_key` 迁进 `data\llm-keys.dat`（`PWKEY1` + DPAPI），ini 里的那一行删掉，迁之前把整个 ini 备份成 `data\penguin-wall.ini.bak-<时间>`。**备份里含明文 `llm_key`**——这是刻意的，用来回滚；但也意味着它**不能进 git、不能贴日志、不能打印**。

**D11. 歌词动画"一首歌一份"，文件名就是歌名**
M17 起：`lyric\歌名.js`，文件头 `// @penguin-layer name=歌名`，索引 `lyric\library.json`。优先级：绑定 > 歌名 > 默认 > 内置。AI 生成的也走同一条路（M19）：同内容复用、同一首歌重写自己那份、给别的歌写只入库不动桌面。

**D12. 不做 `scene.json`（WE 场景的转换格式）**
试过解析 WE 的场景（`.pkg`），那是着色器 + 粒子管线，重写成本远超收益。现在扫描时直接跳过并写一行日志（M27）。

**D13. 测试用"真程序 + 真边车 + 截图"，不用单元测试冒充**
面板/边车这类东西，单测只能测纯函数（38 项）。真正的验收是 `E:/tools/media-test/mNN/run.mjs`：起真 exe、用 `--eval-file` 注入驱动、看日志与截图。**代价是慢**（一套 1–4 分钟），所以只在提交前跑。

---

## 4. 踩过的坑与已知 bug

### 4.1 环境坑（这台开发机）

- **H1. 源码目录带 Low IL → SetParent 返回 5**。`E:\deepseekworkspace` 有 `Low Mandatory Level` 标签，在它下面编译/运行的 exe 也是 Low IL，而 explorer 是 Medium IL，UIPI 拒绝跨进程 SetParent（日志 `adopt: SetParent refused, err=5`）。**对策**：`build.cmd` 把产物部署到普通目录（默认 `E:\penguin-wall2`，可用 `PENGUIN_DEPLOY` 覆盖），**跑部署那份，不要跑 `bin\`**。
- **H2. Win11 26H1 的桌面布局变了**：壁纸层是 **Progman 的子 WorkerW**，不是早年那个"兄弟 WorkerW"。找 0x052C 的老办法在这台机器上会让 WorkerW **越清越多**（每个 explorer 重启都多一层）。现在的做法见 `DesktopHost.cs`，日志有 `attach: new layout, WorkerW child of Progman = …`。
- **H3. bash 是 Cygwin 精简 dash**：没有 `sleep`/`seq`/`which`；`rm -rf` 被策略拒（用 node 的 `fs.rmSync` 代替）；python heredoc 不可靠（改用 `write_file` 写 `.mjs` 再 `node` 跑）。
- **H4. 换行符混着用**：`src/*.cs`、`core/api.mjs` 是 **CRLF**；`ui/*`、`README.md`、`PLAN.md`、`docs/*.md`、`src/LyricLibrary.cs` 是 **LF**。批量打补丁时先归一化再写回，否则 git diff 会变成整个文件。
- **H5. 单实例互斥**：`Global\PenguinWall2.SingleInstance`。用户自己开着实例时，`build.cmd` 覆盖 exe 会 `DEPLOY FAILED`（`bin\` 仍然是好的），起第二个进程会被互斥挡住。**不要杀用户的进程**，让他托盘退出。

### 4.2 构建与部署坑

- **H6. 改 `ui/` 必须重新 `build.cmd`**：`ui/app.js` 等是 build 时**拷到部署目录**的，只改源码跑的还是旧面板。
- **H7. `csc` 是 C# 5**：一句 `$"{x}"` 就让整个构建挂掉，错误信息还不在第一行。`out var`、`?.`、元组同理。
- **H8. 部署偶尔 `DEPLOY FAILED` 但 `bin\` 是好的**：说明 exe 或某个 dll 被占用。日志里的 `BUILD OK` 才是编译成功的判据。

### 4.3 运行时坑

- **H9. 面板会自己重载一次**（整页 DOM 空约 1 秒，随后 bootstrap 再问一遍歌单/榜单）。所有面板驱动必须"等界面到位再断言"，不能靠固定延时。
- **H10. 媒体键是独占的**：`RegisterHotKey` 一旦接管，网易云/Spotify 就拿不到播放键。所以做成了可关（ini `media_keys=0`）。
- **H11. 退出 = 桌面恢复静态壁纸**：壁纸层是主进程的子窗口，进程一退就没了。所以"关面板"不等于"退出"（关面板 = 收进托盘）。
- **H12. QQ 音源的取流被上游拦**：后端回 `upstream 403 人机验证`；LX 里 `music_url` 的 tx 行全是 kwplay 链接、改源表 0 行。**这是脚本后端的问题**，面板会把原话提示出来，并自动换源（只认同名的那首，见 H13）。
- **H13. 换源只认"同一首歌"**：顺序播放时一首失败绝不能悄悄换成另一首。归一化（去空格标点、去掉"Live 版"之类）后必须完全一样，否则不放并提示"取不到地址"。

### 4.4 测试坑（会浪费你一天的那些）

**H33（2026-11-25 M20 轮发现并修）真 WebView2 里 `chrome.webview` 是只读访问器**：探针实测 `desc:{get:true,set:false}`，
    沙盒页里 `window.chrome.webview = {桩}` 在 sloppy 模式下**被静默吞掉**（赋值后 `after:false`），渲染器永远等不到消息、
    页面永远「没就绪」——表现为「隐藏页一直不就绪」而不报错，极易误判成产品没接上。
    **修法**：注入脚本在页面脚本之前 `Object.defineProperty(window.chrome, "webview", {value:桩, writable:true, configurable:true})`，
    **不改沙盒文件本身**（它是 m22 C3 共用样本）。**排查提示**：凡「隐藏页桩不生效」，先查这个属性的可写性。


- **H14. `--ui-shot` 拍完约 1.2 秒就 `Shutdown()`**：截图必须是驱动脚本的**最后一步**，之后的东西一律不执行。
- **H15. `shieldLlm()` 收尾可能吃 EPERM**（程序刚退出、文件还被握着），表现为 `data\llm-keys.dat` 里只剩测试密钥——**用户的 key 被覆盖了**。恢复脚本：`tests/lib/restore-llm-key.mjs`（M32 起入库；历史原件 `E:/tools/media-test/m26/restore-llm-key.mjs`，走程序自己的 ini 迁移路，不打印密钥；**H22 起档案保全，不再抹 `llm.json`，`shieldLlm` 本身也已加固**）。每跑一次带 `shieldLlm` 的用例前后都看一眼 `llm-keys.dat` 的字节数。**M24 交叉登记（2026-11-22）**：M24 定位到 **Windows 隐藏文件 + `TRUNCATE_EXISTING` 是 EPERM 的根因**——`SecretVault` 给 `llm-keys.dat` 加 Hidden 属性，`shieldLlm.restore` 的 `writeFileSync(...,'w')` 截断隐藏文件吃 `ERROR_ACCESS_DENIED`（EPERM，重试无效），`restore-llm-key.mjs` 的 `copyFileSync` 覆盖隐藏残留同坑；**已修**（先删再写/先删再拷 + `attrib +H` 补回隐藏属性，lib 自测 18/27→27/27 复绿，**见 §5 第 6 项**）。与本条历史 EPERM **疑似同一根因**：原记录猜测「程序刚退出、文件还被握着」，历史现场无法复现核验，不过度断言完全等同；`shieldLlm.restore` 这条路径已修。另如实记：M24 轮过程中一次 EPERM 曾使密钥库暂为 268B 测试库，**已从 `.rescue` 逐字节还原 284B 并补 Hidden 属性、rescue 已删**，最终 Z1 实证 284→284。
- **H16. `data\penguin-wall.ini.bak-*` 会干扰 m16b**：那条断言读 `backupFiles[0]`，用户真机留下的**真密钥备份**排在前面就 FAIL。跑前把它挪出 `data\`，跑完放回（别删，那是回滚用的）。
- **H17. 库目录要整体当 fixture**：`lyric\*.js` 与 `library.json*` 挪进 `mNN/fixture/` 再跑，否则老条目会抢戏（`Rebuild()` 按文件头重建绑定）。
- **H18. 驱动脚本是独立 IIFE，helper 不共享**：漏一个 `until()` 就是 `ReferenceError`，现象只是"日志里少了 probe 行"，看起来像"面板没这个开关"。写完先确认 `wait/until/send/post` 都在自己文件里。
- **H19. `data-lx-toggle` 的值是文件名**：停用/启用时在 `x.js` 与 `x.js.off` 之间变；列表还按"启用优先"重排。驱动里要用前缀选择器 `[data-lx-toggle^="名字"]`，别按位置点。
- **H20. 置顶层的「物理 Show」不是「显示决策」（M30 产品 bug，已修）**：`LyricOverlay` 构造期为焐热 WebView2 会把每屏窗口物理 `Show()` 一次（`Loaded` 才会触发），`_shown` 初值 `true` 把这次物理显示当成了引擎的显示决策——首次 `SetVisible(true)` 因 `visible == _shown` 早退，**窗口显示着但 `lyric: overlay shown` 决策日志永不打**，验收看起来像功能没生效。修法：加 `_decided` 标志，首次决策必定生效（`src/LyricOverlay.cs`）。教训：窗口的物理可见性与引擎的显示决策是两个状态，别共用一个 bool。
- **H21. Win11 26H2 的开始菜单已并入 `SearchHost`（M30 验收假阴性）**：build 26300 上 `StartMenuExperienceHost` 进程还在但**没有窗口**，开始菜单的真窗口属于 `SearchHost`——认进程名的旧断言在本构建永远失败，看起来像"覆盖层挡住了开始菜单"，其实是断言找错了进程。教训：**shell 宿主进程名不是稳定判据**，判窗口/前台，别认进程名。真点开始菜单（E2b/E3b）目前列为未验证项。
- **H22. `restore-llm-key.mjs` 走 M16 迁移路径会重建 `llm.json`、抹掉非 legacy 档案（测试工具数据丢失 bug，已修）**：M30 收尾还原密钥时，这个工具让程序自己走 ini→vault 迁移，而迁移路径会**重建整个 `llm.json`**（只写 legacy 一个档案）——密钥回来了，用户的 Magpie custom 档案与 active 选择被一并抹掉（2026-11-19 事故，2026-11-20 收尾轮独立核实：部署只剩 legacy，`savedAt 2026-11-19 21:25:04`；`E:\_rename-safety\llm.json.bak` 是切换前的，也没有 custom）。**修法**：迁移前把 `llm.json` 原样快照，迁移完成后把快照的 profiles/active 合并回去（快照优先）——**只让密钥库被修复，档案一个不动**；迁移没成功就把快照原样放回，失败的还原不许顺手抹配置。回归用例 `tests/lib/restore-llm-key.selftest.mjs`（沙箱部署 + 假密钥：legacy+magpie 双档案、active 不变、逐字段核对、DPAPI 解出假密钥证明密钥库正确还原、连跑两遍幂等，**ALL PASS 27/27**）。连带加固 `shieldLlm()`（同事故的另一半）：挪走前读不出原件**当场抛错**（旧版记 `saved=null` 继续跑，收尾会把用户原件当「本来就没有」删掉）；收尾写回重试 6 次 + 逐字节校验，仍失败落 `.rescue` 救援副本并大声 FAIL，`restore()` 返回布尔。教训：**「走程序自己的路径」不等于「只改你想改的那份」**——迁移路径的副作用面要整个审一遍。另：沙箱 exe 不能放 `E:\workspace` 下（Low IL 自检拒跑，H1），自测把沙箱放系统临时目录、全绿自动清走。

- **H23. 把「已选中的值」当「正在输入的搜索词」，模型下拉选中后只剩 1 条（M16.5 产品 bug，m33 已修）**：`ui/app.js` 把 `llmDraft.model`（模型格的当前值）当 query 传给 `filterModels`，规则是「空格分词、每词都要出现在模型名里」——一旦选中某个模型，query 就等于那个完整模型 id，只匹配它自己，下拉永远只剩 1 条（用户截图实证：Magpie 网关返回 6 个模型，小字「拿到 6 个模型」却「匹配 1 / 6 个模型」），用户除非先手动清空否则切不到别的模型。`filterModels` 本身没错（空 query 返回全部），错在把「值」与「搜索词」两种语义混用。**修法**：规则落在纯函数层 `ui/llm-models.js`（面板与单测共用一份，别只改 app.js 造成两边跑偏）——query 去首尾空格后与列表里某个 id 完全相等（不分大小写）= 已选中，返回完整列表；部分匹配（正在打字）仍收窄；面板小字在命中数 == 总数时用「共 N 个模型」，不再显示「匹配 6 / 6」。验收 `tests/m33/run.mjs` **27/27**（GUI 真程序 + 假接口 6 模型：选中完整 id 后 datalist 仍 6 条、部分词仍收窄 2 条、直接切另一个 id 成功），单测 **39/39**（+1）。教训：**同一个输入框既当「值」又当「搜索词」时，纯函数层要区分这两种语义**，别指望调用方自觉。另记一条测试侧教训：面板驱动「正在打字」只发 `input` 不发 `change`——`change` 会把半截词提交成模型名，内核把手打名字并进列表（`ModelChoices`），断言场景就不再是「打字中」（m33 首轮两条假失败即此因，修驱动后全绿）。

- **H24. Win11 24H2 上 `WM_TIMER` 量化到 15.625ms 网格，且不再受 `timeBeginPeriod` 抬升（M25 重大环境发现，C1 已绕开）**：空进程探针实证——`timeBeginPeriod(1)` 返回 0（成功）但**实际无效**，`DispatcherTimer`/`WM_TIMER` 的回调仍落在 15.625ms 的整数倍上。后果：**`DispatcherTimer` 永远到不了 30/60 Hz**（按网格推算：33.3ms 落到 46.875ms ≈ 21.3Hz、16.7ms 落到 31.25ms = 32Hz）——**项目一直以为在跑的 25 Hz 时钟（40ms 间隔）也从未真到过 25**（40ms 落到 46.875ms ≈ 21.3Hz）。面板侧 250ms/1000ms 恰好是 15.625 的整数倍（16×/64×），所以这个坑一直没暴露；`music_tick_ms` 下限 100ms 端会被量化到 109.4ms（≈91 条/10s，而不是 100 条）。**解法（M25 C1 `8a7d959` 的 `Music.cs` 时钟重写）**：专用线程 + 高分辨率 waitable timer（`CreateWaitableTimerExW` + `CREATE_WAITABLE_TIMER_HIGH_RESOLUTION`，Win10 1803+；失败回落普通 waitable timer）+ `BeginInvoke(Normal)` 把 Pump 派回 dispatcher 线程（线程只发信号，Pump 仍在 UI 线程跑），周期**向下取整**抵消 BeginInvoke 调度延迟，**零全局副作用**（不动系统定时器分辨率，不影响别的进程功耗）。实测桌面实收：**30 档 28.7 / 60 档 59.2 / 25 档 23.9 Hz**。教训：**在这台机器上别用 `DispatcherTimer`/`Thread.Sleep` 承诺任何高于 ~64Hz 网格对齐的频率**；要高频就走高分辨率 waitable timer，且验收要测「实收频率」（ack `clocks` 计数斜率），不能只看设定值。
- **H25. 边车建议一到就发，bound/title 档的 tick 泄漏 `styleIntensity`（M23 产品 bug，R3 专门断言抓住，已修）**：`Audio.cs` 的 `AddFields` 原先只要 `_style != null` 就发 `styleIntensity`——但 GET analysis 附带的 `autoStyle` 是**建议**不是**决定**：绑定/歌名档命中时 `TryAutoStyle` 不挑候选，桌面 tick 却照样带 si=0.5，渲染器会把强度乘到绑定动画上，破坏「绑定/歌名绝不抢」的承诺。**修法**：`Audio.cs` 加 `_styleApplied`/`SetStyleApplied`，`AddFields` 改 `if (_style != null && _styleApplied)`；`MainWindow.TryAutoStyle` 真挑中候选才开、bound/title 分支显式关；换歌/Dispose 重置。证据（m23 R3）：bound/title 档 `siSeen=0`、日志 `skipped (matched by bound, binding/title priority protected)`、打了 tier 但有绑定的条目不被写 `audioReactive`。教训：**「建议到了」≠「决定应用了」，协议字段要按应用状态发，不能按数据到达发**；优先级保护要写专门断言，别指望「代码看起来会先返回」。
- **H26. M29 Pass 1 画像 JSON 在真模型下老是不合格、全退启发式（M29 前置缺陷，2026-11-23 已修）**：真网关 qwen3.8-flash 跑燃 `wy:347230` / 悲 `wy:65538`，两首都 `mood: pass1 failed: 画像 JSON 不合格` 退启发式——情绪画像等于没真用上模型。**先拿证据再定性**：给 `core/mood.mjs` 加诊断日志（每次有响应都落 `mood: pass1 diag finish=<finish_reason> contentChars=N reasoningChars=N usage=<JSON>` + `mood: pass1 raw(Nch): <脱敏截断原文，头700+尾500>`；key 绝不进日志），用 `tests/m29/pass1-diag.mjs` 发 2 发诊断弹：**燃** `finish=length`，content 1236 字符在 `motifs[1].visual` 处截断，usage `completion=2189 = reasoning 1587 + 正文 602`；**悲** `finish=length`，content 1181 字符在 `avoid[3]` 处截断，`completion=2333 = reasoning 1731 + 正文 602`。**定性：正文 JSON 被 max_tokens 截断**——不是 reasoning 混入（reasoning 单独在 `message.reasoning_content`）、不是格式不符（截断前都是合法 JSON）、不是校验器过严。该网关把 `max_tokens` 记在**正文**上（reasoning 另计，所以 completion 总数能超 600），而模型爱写两空格缩进的漂亮 JSON，整首曲的完整画像（6–9 段 + 2–5 母题 + avoid + basis）要 ~700–900 正文 token，600 差一口气，两首都恰好停在 602 正文 token。上轮「reasoning 吃光 600」的假设不准确：reasoning 不占正文额度，是 600 对 JSON 本身不够。**修法**：`MOOD_MAX_TOKENS` 600→**2000**（完整画像估算的 ~2–3 倍余量），提示词改「JSON ≤1500 token、尽量紧凑」；不动 reasoning 参数（边车不发它，截断与 reasoning 无关）、不换模型（画像判断本身合格）、不放宽 v1 字段约束。`max_tokens` 是上限不是消耗，不多烧 token。**修后真模型验证 2 发都合格**：燃 `finish=stop` label=燃 arousal=0.74、11 段 6 母题、`source=pass1`（33.3s）；悲 `finish=stop` label=怅 arousal=0.22、6 段 6 母题、`source=pass1`（28.0s）。本轮合计 4 发（诊断 2 + 验证 2，harness 预算闸 ≤5）。证据原文在 `tests/m29/out/pass1-diag-round1.log` / `pass1-verify-round1.log`（gitignored）。教训：**模型输出不合格时先把原始响应 + finish_reason + usage 落日志再定性**——「JSON 不合格」可能是截断/混入/格式/校验四种根因，修法完全不同；没有原文就别猜。

- **H27. `llm_timeout>300` 在非流式 chat 上是死代码——Node fetch（undici）自带 300s headersTimeout 先于 AbortSignal 触发（M29 C2 收尾真生成实测发现，2026-11-22；✅ 2026-11-23 已修，本次 `H27:` 提交）**：【发现证据（保留原文）】真生成验收（`tests/m29/run-real.mjs`，沙箱 ini 已设 `llm_timeout=600`）悲/燃两首的 Pass 2 **都在 ~302s 死于 `Headers Timeout Error`**：燃 21:18:02 asking → 21:23:05 failed（302.3s）、怅 21:23:55 asking → 21:28:57 failed（302.1s），面板「没成功：连不上模型接口 …：Headers Timeout Error」。两首 Pass 1 都正常（63.2s/35.9s，`finish=stop source=pass1`）。**根因**：`core/llm.mjs` chat 路径 `stream:false` + 原生 `fetch`，超时只靠 `AbortSignal`（=llm_timeout）；但 Node fetch 底层 undici 的 **headersTimeout 默认 300s** 独立于 AbortSignal——网关非流式时**响应头要等模型写完才发**，超过 300s 的请求先被 undici 掐断，`llm_timeout=600` 根本轮不到生效。**M31 把钳制上限 300→600 的提升对 >300s 的非流式响应是死代码**（M31 锚 174.6s、H26 验证 28–33s 都在 300s 内，所以一直没暴露；带画像的 Pass 2 提示词更长、reasoning 更重，实测 >300s 才撞上）。**连带**：该错误 `name != 'AbortError'`（是 `TypeError: fetch failed`，cause 为 HeadersTimeoutError），落进「连不上模型接口」分支——M31 的超时人话文案与 `retryable:false` 语义也没走到。证据：`tests/m29/out/real-gen-{ran,bei}.log`、`real-console.log`、`real-summary.json`（gitignored）。
  **【修法（2026-11-23）】**：`core/llm.mjs` 新导出 **`transportJson(url, {method, headers, body, timeoutMs})`**，用 **`node:http`/`node:https` 按 endpoint 协议选模块**（magpie 回环网关是 http，公网服务商是 https）；`generateOnce`（Pass 2）与 `mood.mjs` Pass 1（同受 llm_timeout 控制的非流式 chat）都改走它。**不改 `stream:false`、不改响应 JSON 形状**——这是决定性取舍：所有假模型服务器（m19/m24/m29/m31 等）都按非流式 `choices` JSON 应答，改 `stream:true`+SSE 要把全套假服务器重写、测试面炸开；node:http/https 把 undici 整个从 chat 请求路径上摘掉而**假服务器一个都不用动**，零 npm 依赖（`process.getBuiltinModule('undici')` 实测不可用，没走那条）。**超时怎么生效**：一个整体 `setTimeout(fn, timeoutMs)` 覆盖连接/等响应头/收正文全程（node:http 客户端没有隐式 headersTimeout），到点 `request.destroy()` 并以 **`name='AbortError'`** 拒绝——与 fetch AbortSignal 同一识别口径，`generateOnce` 的 M31 超时分支（人话文案 + `kind='timeout'` + `retryable:false` 不重试）与 mood 的「超时（…s 没回话）」退启发式**原样照走**；响应解析、`upstreamError`、质量重试、换模型逻辑一行没动。timer 用全局 setTimeout 注册是刻意的——m31 的计时器捕获探针靠它读钳制值。**句柄怎么清**：`agent:false` 一次性连接；成功/超时/出错都走同一个 `finish()` 收口（清 timer + `request.destroy()`），`settled` 门保证后续 error/aborted 事件不二次 reject。**`GET /models` 与 `test()` ping 保留 fetch**：固定短超时（2–60s / 30s）的快请求，远小于 undici 300s headersTimeout，那层永远不可能先触发，不构成 H27 风险（理由写在 llm.mjs 文件头，不留没解释的不一致）。
  **【证明口径与验收】**：「>300s 隐式上限已消失」用**一次真等待**证明（N=1，不是 300s×N）：`tests/m31/h27.mjs` **T1** 假服务器故意延迟**响应头 305s**（> undici 隐式上限 300s）+ `timeoutMs=600000` → 沙箱真边车（部署副本）**305.0s 后 HTTP 200 拿到 733 字符脚本、恰好一发**（T1a–T1e）；旧传输同场景已实测必死 ~302s（上方发现证据），undici 那层不可配——同场景由死变活就是上限消失的直接证据。短尺度参数化用例证「超时值完全由 llm_timeout 说话」：T2 挂死接口 5s 档 **5020ms** 触发、文案「想了 5 秒还没写完…llm_timeout…更快的模型」、`kind=timeout`/`retryable:false`/恰好一次尝试、**绝不落「连不上模型接口」**、服务端看到 socket close；T3 mood 慢响应头 1.2s 成功 source=pass1、挂死 5s 退启发式「超时（5s 没回话）」只发一次。单测 `core/test/llm-transport.test.mjs` **10 条**：计时器捕获证 **999000→600000ms 真被注册成整体超时 timer**（600 能用满的钳制端证据）、**fetch 间谍零调用**证 chat/mood 路径离开 undici、无证书结构断言 + openssl 运行时自签回环 TLS 证协议选模块（见下「夹具纪律」）、`process.getActiveResourcesInfo()` 无残留 Socket + unhandledRejection 计数 0 证句柄收口。**h27 套件 ALL PASS 31/31**（S7+T2×7+T3×4+T1×5+T4×4+Z4，日志 `tests/m31/out/acceptance-run-h27-final.log`，EXIT=0；沙箱边车 + 127.0.0.1 假接口，不起 exe、零 token、不写用户目录）。回归（本轮逐个真跑）：core **114/114**、m19 **49/49**（套件同轮修，见 §5 第 7 项）、m29 假模型 **69/69**、m24 **64/64**、m31 **48/48**（GUI B 组 300s 真超时走新传输、文案/单发/无 retry 照过——M31 语义端到端不回归）、m16b **43/43**。**真生成 4 发复跑归收尾第二步（另派，需用户批准预算），本轮未跑不写已验证**。教训：**给 fetch 设 AbortSignal 超时 ≠ 端到端超时生效**——undici 还有 headersTimeout/bodyTimeout 两层默认 300s；长请求验收必须真跑到那个时长才算验过。
  **【夹具纪律（收尾提交轮，用户拍板）】**：上一轮的自签夹具 `core/test/fixtures/h27-localhost.{crt,key}` **已删、不入库**——「零密钥入库」铁律不给测试自签证书留例外：仓库里出现任何 `.key` 都会触发密钥扫描器、也让纪律出现口子。改两层：① **无证书结构断言必跑**（间谍替换 node:http/https 的 `request`，https URL→node:https、http URL→node:http，打回环 1 端口必拒连，只证模块选择）；② 回环 TLS 子断言用 **openssl 运行时生成自签证书**到 `os.tmpdir`（仓库外、`-days 1`、跑完整目录删除，私钥与 openssl stderr 全程不打印不落日志）。**openssl 可用已实测**：`/ucrt64/bin/openssl`，OpenSSL 3.5.9（Git 自带 `/usr/bin/openssl.exe` 是第二来源）；**openssl 不可用时跳过 TLS 子断言并 `t.diagnostic` 如实标注原因**，结构断言照跑，不让整条测试失败、不静默放宽——最小 PATH（只剩 node + system32）模拟缺失实测：传输层 10/10 过、跳过标注如实出现。临时证书在仓库外生成，`.gitignore` 无需新增条目也不会漏进版本库（`tests/**/out/` 原有忽略照旧）。改后 core 重跑 **114/114**（skipped 0，TLS 子断言真跑；本机 `E:\nodejs\node.exe` v26.13.0 跑 `node --test core/test/` 原命令）、h27 重跑 **ALL PASS 31/31**（`tests/m31/out/acceptance-run-h27-commit.log`，H27_EXIT=0，T1 实测 305.0s/733 字符/恰好一发）。after 快照与 before 基线逐字段一致（keys 284→284、llm.json 506B 双档案、9 表/26 首 readOnly、lyric/lx/ini.bak 原位、盾 manifest 空、各套件本地备份全空、无残留进程；ini 实测 396B，sha 与基线及 h27-final 日志一致——431B 是 M34 轮旧值，非本轮改动，详见 tests/README.md H27 节）。

- **H28. build.cmd 是增量拷贝，部署副本会落后于仓库——验收前必须重 build + 核哈希（M34 收尾轮实测发现）**：`build.cmd` 用 `xcopy /y /e` 把 `ui/`、`assets/`、`docs/` 等拷进 `bin\` 再拷进部署目录——**只覆盖同名文件，不删除已退役的文件，也不会在你改了源码但没重 build 时更新部署**。M34 收尾轮开跑前实测：仓库 `assets/lyric/lyric-layer.js` sha256 前 12 位 `d5cdbffc47c6` vs 部署 `ca8482776b5f` = **STALE**（上一轮 build 早于 renderPulse 两处编辑）——不重 build 就跑套件，测的是旧渲染器，「全绿」也是假绿。另注意退役文件（如 `ui/llm-models.js`）xcopy 不会从部署删，要人工核对部署侧没有残留引用。**纪律：跑任何套件前先 `cmd //c build.cmd` 拿到 BUILD OK + DEPLOYED，再逐文件核部署 ui/assets 哈希与仓库一致**（m34 S12 已把这条做成断言，六个文件逐一核）。
- **H29. Chromium base-select 的两个原生键盘行为，验收驱动要顺着来（M34 沙盒实测，不是产品 bug）**：① **Escape 关 picker 后焦点落回 `<body>`**（不是落回 select）——下一轮可信按键前必须重新 `el.focus()`，否则按键全打在 body 上，现象是「键盘选择没反应」，看起来像产品坏了其实是驱动丢了焦点；② **typeahead 缓冲窗约 1s**——两次独立打字探针间隔 <1s 会拼成一串（'c' 后 350ms 打 'e' 变成 'ce'，匹配不到任何选项，值停在原地），探针之间等 >1s 让缓冲重置；多字符跳转（'alpha/t'→alpha/two）则要在窗内连续打（45ms/字符）。另：空值时 select 带一条 disabled 占位 option，**总 option 数 = 模型数 + 1**，判「选项仍全部」要数模型 option（value 非空）不是总数（m33/m34 判据变更登记见 `tests/README.md`）。
- **H30. 验收侧三条 H27 轮实测教训（2026-11-23，测试纪律，不是产品 bug）**：① **套件并行跑会让「现场完整性」快照失真**——h27 首轮与 m19/m29 GUI 链并行，开跑快照撞上别套的盾挂着（ini 被挪走读成 absent）、exe 在跑，Z 组 4 条全是假失败（T 组产品证明不受影响）；修法是 h27 加 preflight `tasklist` 守卫（有人在用就退出）+ **带现场断言的套件一律串行跑**，单独重跑 31/31。② **跨组扫全量日志会把别组的预期失败算进来**——h27 T1d 断言「日志无 llm: failed」扫到了 T2 故意超时的那条预期失败；修法是记组起点 `t1LogFrom`，只扫本组窗口（`Headers Timeout` 这种任何组都不该出现的才全局扫）。③ **H27 的坑验收脚本自己也会踩**：套件用原生 fetch 调边车、而边车 >300s 才回话时，套件→边车这一跳同样被 undici headersTimeout 掐死——h27 套件的 `call()` 也走 `transportJson`（timeoutMs 615000）。教训：**「现场没被碰过」类断言的前提是现场安静**；长请求链上每一跳都要查隐式超时，不只产品那一跳。

- **H31. 没挂 ini 盾就起部署副本，程序退出时把用户真 ini 改写了（2026-11-23 事故，🚨 第一条铁律）**：M34 收尾的 before/after 快照里 ini 都是 **431B / sha `2efd60e1e8fd…`**；H27 基线（12:58:23Z）已是 **396B / sha `a50fb66ebfc9…`**，且 H27 前后逐字节一致 → 变更发生在 **12:41–12:58Z** 窗口。`build.cmd` 零处引用 ini（grep 证实），不是构建改的。当前 ini 呈现**真程序退出保存状态**的痕迹（`window_maximized=1`、`window_width=1130`、`current=极光雪原`、`llm_hint` 空）——判断：**有人没挂盾就起了部署副本 `E:\penguin-wall2\penguin-wall.exe`**（哪怕只是「起来看一眼」「核单实例互斥」），程序退出时把界面状态写回了用户真 ini。431B 那份无副本留存，原值无法重建。**用户数据未丢**（歌单 26 首、keys 284、lyric 全在），受影响的是界面状态类设置。**铁律：任何情况下不得在未挂 ini 盾（`shieldIni()`，lib 挪盘版）的情况下启动部署副本**——「起来看一眼」也不行；**核单实例互斥用 `tasklist /FI "IMAGENAME eq penguin-wall.exe"`，不许用启动程序的方式核**。ini 当前基线以 **396B / sha `a50fb66ebfc9…`** 为准（别再拿 431B 当基线）。已登记 §7 约束清单与 `tests/README.md` 红线。教训：**部署副本是「真程序 + 真用户数据」，不是沙箱**——任何一次无盾启动都是一次对用户配置的写操作。

- **H32. 截图测量路径：CLI 自动播放从不走动画库匹配，绑定档永远不应用（2026-11-24 收尾第六步定性并修，产品 bug，本次 `M29:` 提交）**：M29 第五步真生成成功后，截图跑（`--music-lx wy:347230:320k`）量到的全是内置渲染器——`SyncLyricLibrary` 只被 `PlayTrack`/`AfterLibraryChange`/`RebuildLibrary` 调用，`SeedQueueFromOptions` 把 CLI 曲目塞进队列（`_now=track`）却从不触发库匹配，`Engine.cs` 的 `--music-lx` 分支直接 `Music.Open`+`ResolveLyric` 绕开 PlayTrack。沙箱没被重建（shieldDir 套件级只建一次）、`library.json` 绑定键 `wy:347230` 与 CLI 参数对得上（TrackKey 不含 quality 后缀）——工装假设的产品意图成立，产品没执行。**修法**：`SeedQueueFromOptions` 末尾补 `SyncLyricLibrary(track)`（构造期安全：ApplyAll 空转、SendState 有 _uiReady 守卫、--lyric-layer 钉住优先照旧）。**两条教训**：① 生成跑日志里的 `(bound wy:` 出自 `library: generated …`（生成完成消息），**不是匹配行**——「生成跑有 bound 行」证明不了匹配链路好，对照日志要认准日志签名；② `lyric: asking` 是取歌词文本（Engine.cs:316 → /v1/lyric，零 token），**不是「又要去生成」**，生成签名是 `llm: asking`/`mood: pass1 asking`——第五步把它读成生成是误判，任何正常播放都会出现它。验证入口 `tests/m29/shot-path.mjs`（零 token，假产物+绑定库，23/23，含标记色像素指纹与两 seek 位置复用断言），测量路径再坏立刻能发现。第五步像素 h/j 与 H1 的 9 条失败数字全是无效测量，**不许当产品结论引用**。
- **H33. 歌词的「逐字」一直是编的：平台只被问了行级 LRC（2026-11-26 定性，同日修）**：页面 `words[]` 的时间是按字数**均分**出来的，不是唱片给的。证据：`作词 : 黄家驹` 8 个字摊在 0–1s，步长 0.4/0.2/0.067 全等分；`/v1/lyric` 日志 `from: platform`，而 `core/lyric-api.mjs` 只请求了 `lv=-1&tv=-1`。**所以任何「让逐字更准」的活——重分配、人声分离、平滑——都是在假数据上加层**；人声分离最多给「有没有在唱」，给不了「第几个字」。**真正的修法：向平台要 yrc**（同接口 `yv=-1`，格式 `[行起点,行时长](字起点,字时长,0)字`）。已接：`core/lyric-api.mjs` 返回 `{lyric, tlyric, yrc}`；`core/api.mjs` yrc 优先 + 缓存 `source.wordSync` 标记（老缓存重问一次、问完不再问、重问失败回退旧词，绝不把已有的词弄丢）；解析走早已存在的 `parseYrc`。**覆盖率实测 3/14**（私奔/海屿你/寂寞先生 有；海阔天空/晴天/起风了 没有）——拿不到 yrc 的歌仍均分，**这部分没解决**。酷狗 krc（`krc1` 头，XOR+inflate 十余种偏移/相位组合未解开）与 QQ qrc（DES）**都没接**。教训：**先确认数据源是什么精度，再决定算法**——M37 那轮「音频驱动扫光」整轮都在修一个不存在的精度问题，分支 `feat/audio-driven-sweep`（`bb0f787`+`78012f0`）已删，main 未受影响；另 `core/api.mjs` 里误用 `index.mjs` 的 `log()` 曾把 `ReferenceError` 抛成「0 行歌词」，写日志必须有自己的一份且再套 try。
- **H34. 逐字歌词的第二条腿：汽水官方 h5 接口 + 跨源只用「行内分布」（2026-11-26，M39）**：网易云 yrc 只覆盖 3/14，于是去找第二条腿。**可用的只有汽水 `/luna/h5/seo_track?track_id=`**——免签名、明文 KRC；`/luna/pc/*` 与 `/luna/search/*` 全部被 `1000062「应用版本有风险」` 挡死，签名是官方 SDK 产的 `x-helios`/`x-medusa`（`lane128/mygo-music-qishui` 也是沙箱跑 SDK，**不是能自己算的公式**），所以「移植签名」不成立。**关键取舍：跨源 = 跨版本**（汽水《海阔天空》4:00 vs 库里 5:26），直接用它的时间戳会错轴——所以行的起止一律用我们自己的 LRC，汽水只贡献**行内相对分布**，文本对不上的行逐行跳过。**踩到的两个坑**：① 歌词请求只有 `source+id`，没有歌名，汽水那条安静地「没匹配」，日志一行都不打、只在文档里留 `qsMiss`——内核本来就知道歌名，`ResolveLyric` 补了个带 track 的重载（`TrackQuery`），并且只在 `_now` 的 source+id 对得上时才带（防张冠李戴）；② 第三方中转会偶发 5xx/超时（同一分钟见过 504），8 s 预算被撞死，改 15 s + 重试一次。实测 `wy:347230` → 汽水 6705077352415627266，33 行 KRC 落到 31/46 行，一次 5.7 s 之后走缓存。ini **`lyric_qs`（默认 0）**，关着时 `createApi` 拿不到这个服务，一个请求都不多发。

**H34（2026-11-25 M20 轮）自动缩略图会成为新的测试污染源**：任何测试往真 `lyric\` 导入脚本，产品就会顺手给它们拍图，
    残留在用户的 `lyric\thumbs\`（m18 首跑实测「清理前多拍 1 张」）。**规矩**：往真库导入的套件收尾必须把 `thumbs\` 一起快照还原，
    并断言零残片（m18 已加 `Z-thumbs`）。**M20 起新写的 GUI 套件照此办理。**

**H35（2026-11-25 M35 轮发现并修）`color-mix(in oklab, …)` 的计算值读不回 sRGB**：Chromium/Edge 把该函数计算结果**序列化成 `oklab(L a b)`**，
所以「取样计算样式 → 算对比度」这条链拿到的不是 `rgb()`，直接当 RGB 解析会算错（m35 的 D-A2 首跑就是这样抓出来的）。
**修法**：`ui/app.js` 补 **OKLab→sRGB** 解析分支（另兼容 `color(srgb …)`）。**排查提示**：凡断言颜色对比度，别假设 `getComputedStyle` 一定回 `rgb()`。

**H34 补充（2026-11-25 M35 轮）**：产品自愈「条目没了清图清账」在 `library.json` 被临时替换时，会把**用户既有缩略图当孤儿删掉**（m18 实测「自愈清掉 5 张」）。
生产环境影响可接受（图会重新拍），但**任何替换 library.json 的测试必须把 `thumbs\` 按字节备份再还原**——只记文件名还原不了内容。m18 已改为字节级备份 + 断言 `index.json` 原样。

**H36（2026-11-28 M39 轮发现并修）隐藏窗口下 WPF WebView2 调 `TrySuspendAsync()` 报 `0x8007139F` / "disposed" 的真因**：`--tray` 启动或窗口先 `Show(); Hide();` 而 `EnsureCoreWebView2Async` 尚未完成时，WPF `_web.IsVisible` 已为 `false`，但内部 `CoreWebView2Controller.IsVisible` 仍为 `true`；后续仅设 `_web.Visibility = Visibility.Collapsed` 因元素本就不可见而不触发 `UIElement_IsVisibleChanged`，此时调 `CoreWebView2.TrySuspendAsync()` 会返回 Win32 `ERROR_INVALID_STATE`（`0x8007139F`），WebView2 Core 将其包装成极具误导性的异常文本 `"CoreWebView2 members cannot be accessed after the WebView2 control is disposed."`（被 `tests/m39/run.mjs` R2 首跑抓住）。**修法**：`Sources.cs` 新增 `WebViewSuspendHelper.SetVisible(WebView2, bool)`，挂起前通过 `m_webview2Base` 反射将底层 `CoreWebView2Controller.IsVisible` 同步设为 `false`（外包安全 `try/catch`），再设 `MemoryUsageTargetLevel.Low` 与 `TrySuspendAsync()`；修复后 R2 `--tray` 日志确认 `ui: panel dormant (musicTick & pushes paused)` + `ui: panel suspended (trySuspend=True)`（`tests/m39/out/r2-tray.log`）。

**H37（2026-11-28 M39 轮环境登记）隔离桌面 `WinSta0\exebox` 无 `Progman`（`Progman=0`）与用户密钥库基线升至 332 字节**：① 当前自动化运行桌面为 `WinSta0\exebox-3FMN5QYDIEX5LG3FVKXZ7CBE2F`（`Progman=0, Tray=0`），未带 `--test-surface` 的桌面挂载测试会稳定打 `attach: no Progman window`（`tests/m34` R1-7/R1-8/R2-3、`tests/m28` 30 项桌面截图均因此失败，而非产品功能回退；M39 新增 `--test-surface` 在测试下保留桌面表面不走真实 `WorkerW` `SetParent`）；② 用户 `data\llm-keys.dat` 当前基线为 **332 字节**（与 Phase 0 逐字节核对后 `332 -> 332` 无污染），而 `tests/m22/run-c3.mjs`、`tests/m34/run.mjs` 仍硬编码断言 `284`，且本机 `penguin-wall.ini` 基线已含 `lyric_topmost`/`folders`——旧套件按「未放宽历史测试凑全绿」纪律保留不改，报告时必须如实写清 `Z1`/`Z3` 失败原因。
### 4.5 已知未修复

1. **WPF 解码的视频上没有歌词**（mkv/avi/wmv）——实验通了没接链。
2. **本地视频没有 `preview.jpg` 时只能显示占位图**（选中后右侧仍能实时播放）。
3. **网页壁纸拿不到键盘/滚轮/触控**，只有鼠标位置与三键。
4. **多屏同一张壁纸**，没有按屏分设。
5. **工坊只读**：不下载、不订阅。
6. **场景 `.pkg` 只放预览**。
7. **换音源时边车要重启 2–5 秒**，这段时间搜索/取址会短暂报"边车正在重启"。
8. **流媒体上游 5XX 时边车崩溃重启**（M31 验收 B 组实测触发，非 M31 引入，未修）：网易 CDN 回 5XX（或连接超时后重试撞 5XX）时，`core/fallback.mjs` 的 ffmpeg 兜底转码抛 unhandled rejection，`core/index.mjs` 的兜底处理器 `exit(1)` → 内核 1 秒后重启边车，**把挂着的 LLM 请求一起打死**（面板报「边车没有响应（ready）」）。M31 第三轮验收 B 组在 ~227s 被它打断；第四轮按已定方案在测试侧缓解——生成开始后经面板 `{cmd:'music',action:'toggle'}` 暂停音乐、跑完恢复，避开 300 秒等待里的流媒体读取（见 `tests/m31/run.mjs` B 段注释）。**产品侧未修**：修法方向是给 fallback 转码的 Promise 接 catch（失败只报「这首放不了」并跳过，不该杀整个边车），归后续单独一轮；连带发现的 `tests/lib/restore-llm-key.mjs` 重建 `data\llm.json` 抹档案问题**已于 2026-11-20 收尾轮修复**（H22：快照合并保全 profiles/active + 回归自测 27/27；`shieldLlm()` 同步加固）；用户被抹掉的 Magpie 配置已按 M31 预设路线经面板命令恢复（magpie+legacy 双档案、active=magpie、key 留空，面板「测试连接」可用、边车 `test()` verified=true；恢复前备份 `E:\_history-safety\llm.json.before-restore-20261120.bak`，密钥库 284→284 零触碰）。
9. **M16 迁移不校验密钥库写成功就删 ini 密钥 —— ✅ 已修（2026-11-20，m33 Bug2 单独 commit）**：原缺陷：`SecretVault.Save` 把写失败（EPERM/磁盘满等）吞掉只 log，`MigrateFromIni` 随后无条件 `_ini.Remove("llm_key")`——vault 写失败时程序以为存好了，把 ini 里那份**唯一的明文密钥**删掉，密钥永久丢失（DPAPI 加密的找不回来）。**修法**：`Save` 返回 bool（失败照旧记一行「结果+原因」日志、顺手清掉写了一半的 .tmp，绝不带密钥内容）；`Set`/`Clear` 失败回滚内存映射并返回 false（面板不许显示「已保存」而盘上其实没有）；`MigrateFromIni` **只有确认 vault 写成功才删 ini 密钥行**，失败则 ini 原样保留、不建 `llm.json`（下次启动自动再试）、删掉那份冗余的 ini.bak（ini 自己就是回滚副本）、经 `MigrationError` → 面板警告行说人话；顺带修了同类路径——面板保存密钥（`SaveLlmConfig`）与清除密钥（`llmKeyClear`）写失败时当面 Toast「密钥没保存上 / 密钥没删掉」，不再静默假装成功。**验收** `tests/m33/vault-fault.mjs` **ALL PASS 39/39**（2026-11-20 本轮真跑，日志 `tests/m33/out/acceptance-run-m33-bug2.log`；沙箱部署 + 一眼假的测试密钥 + 只读 `llm-keys.dat` 注入写失败，绝不碰用户真密钥：故障连跑两遍 ini 密钥行原样仍在、日志有原因「对路径的访问被拒绝」、面板有警告行、无 .tmp/备份残留、假密钥零进日志；解除只读后正常迁移成功且 ini 密钥被收走、DPAPI 解出的就是那把假密钥；再启动不重复迁移；面板存/清两条失败路都当面报错且盘上字节不动）。回归（全部本轮真跑）：单测 `node --test core/test/*.test.mjs` **39/39**、m33 Bug1 `tests/m33/run.mjs` **27/27**、m16b **43/43**（真迁移路径在新逻辑下全通）、m28 **42/42**。现场：`llm-keys.dat` 284→284（只 stat 不读内容）、用户 `llm.json`/ini sha256 前后一致（仍 magpie+legacy 双档案 active=magpie）、ini 无 `lyric_topmost`、ini.bak-*/lx/lyric 原位、无残留进程。教训：**「删掉另一份副本」之前必须拿到「这一份写成功」的确认**，吞失败的 Save 等于把确认伪造了。
10. **配置面的 Save 仍吞写失败**（m33 Bug2 顺带审查发现，**本轮未改**）：`LlmConfig.Save`（`llm.json` 重写）与 `Settings.Save`（ini 重写）失败时只 log 不报——与密钥那条不同，它们**不会丢密钥**（方向安全：ini 写失败时盘上密钥行还在；vault 已成功时密钥已在库），但可能丢一次配置改动（面板显示的和盘上的不一致）、或让 ini 里留一份与 vault 重复的明文 `llm_key`（迁移成功而 ini.Save 失败的窄缝）。修法方向与 Bug2 同款：返回成败 + 面板提示，归后续单独一轮。
11. **m25 验收套件的 `clocks` 斜率把死时间算进均值（A7/C4 偶发假失败；M22 C3 登记，本轮不修）**：m25 量桌面实收帧率用「首条 drift 的 clocks → 末条」对时间戳求斜率，但首条 drift 在**页面就绪**时就出现，音乐要等 LX 取址（网络 1.5–3s）+ 流打开才开播——这段死时间 clocks 几乎不走，被算进均值后 30Hz 档被拉到 24.9–26.7、25Hz 档拉到 22.1，网络慢时 A7/C4 偶发假失败。**是测量伪影不是时钟回归**：M22 C2 轮已复核证据 `tests/m22/out/m25-a7-deadtime-evidence.txt`（clocks 走 1→58→207→358→508，稳态相邻差 **29.8/30.2/30.0Hz**）与 `m25-c4-deadtime-evidence.txt`；M22 的 `Audio.Request` 在 `Music.Open` 之后、零开销。C2 那轮 m25 回归四遍才全绿（55/57、56/57、56/57、57/57，如实记录）。修法方向：斜率只取音乐开播后的 drift 点，或改稳态相邻差中位数——**归日后动 m25 套件时修，M22 不伸手**（模块纪律）；再遇假失败如实报「第几遍全绿 + 引用证据」，不改判据凑绿。同步登记在 `tests/README.md`「已知套件缺陷登记」。
12. **`llm_timeout>300` 对非流式 chat 不生效（H27）—— ✅ 已修（2026-11-23，本次 `H27:` 提交，修法/证明/验收见 §4.4 H27）**：原缺陷（M29 C2 收尾真生成实测发现，2026-11-22）：Node fetch（undici）headersTimeout 默认 300s 先于 `AbortSignal`（=llm_timeout）触发，网关非流式响应头要等模型写完才发——带画像的 Pass 2 实测 >300s，悲/燃两发都在 ~302s 报 `Headers Timeout Error`，且错误被归类为「连不上模型接口」而非 M31 超时分支。**修法**：chat（Pass 2 生成 + Pass 1 画像）改走 `transportJson`（node:http/https，按 endpoint 协议选模块），`stream:false` 与响应 JSON 形状不变（全套假服务器零改动），超时完全由 llm_timeout 的一个整体 timer 控制，超时错误 `name='AbortError'` 走 M31 文案分支；`llm_timeout=600` 已实测真生效（305s 延迟响应头成功，`tests/m31/h27.mjs`）。**M29 真生成验收（主副歌像素/跨首色相/产物落库）仍待复跑**——传输层修复与 m19 套件修复是收尾第一步（本轮），复跑真生成 4 发是第二步（另派，需用户批准预算，本轮未跑不写已验证）。**【2026-11-23 收尾第二步补记】复跑已跑：H27 修复在真生成上成立（Pass 2 首发 299.5s/536.7s 完整响应，不再 ~302s 死），但 Pass 2 产物因疑似截断 + 内核 660s 窗仍未落库（第 13/14 条），像素/落库断言仍未达成。**
13. **Pass 2 带画像输出 max_tokens=8000 正文截断 —— ✅ 已证实并修（2026-11-23 收尾第三步，本次 `M29:` 提交）**：燃/悲两首 Pass 2 共三次输出（22107/23037/22209 chars）全部以语法错「Unexpected end of input」告终（收尾第二步发现）。**定性（收尾第三步，pass2 diag 日志实证）**：给 `generateOnce` 加 Pass 1 同款诊断日志（`llm: pass2 diag finish=… contentChars=… reasoningChars=… maxTokens=… usage=…` + `llm: pass2 raw(Nch): …` 脱敏头700尾500，key 绝不进日志），真网关单发定性（燃 wy:347230，画像 fixture，8000 档）：**`finish=length`**，contentChars=22784、reasoningChars=82550，usage `completion_tokens=32304 = reasoning 24302 + 正文 8002`、prompt 38542、total 70846——**正文恰好撞 8000 上限被截断，用户假设证实**（与 H26 同一类：该网关 max_tokens 记在正文上，reasoning 另计）；raw 尾部戛然而止于 `function ack() { if (!window.chrome || …postMessage)`（表达式中间），problem=syntax 逼出产品质量重试。证据 `tests/m29/out/sidecar-p2diag/sidecar.log`、`pass2-diag-round1.log`。**修法**：默认 `maxTokens` 8000→**16000**，**两处同步**——`core/llm.mjs` 钳制默认 + `MainWindow` ini `llm_tokens` 默认（内核每次都显式发 maxTokens，只改边车默认不生效，这是本轮定位出的第二处）；钳制 256..32000 不动。单测 +4（默认/钳制/diag 两态/脱敏），m29 假模型轮 R2b/R3a 断言同步 16000（变更登记 tests/README）。**修后真生成验证（2026-11-24 收尾第三步 run-real，预算 6/6 用尽）**：两首 Pass 1 合格（燃 35.1s / 怅 39.4s `finish=stop`），**两首 Pass 2 都恰好撞 600s `llm_timeout` 钳制上限**（600.05s/600.07s 超时无响应，无 finish_reason）——token 截断修掉了，但完整脚本（>8000 正文 token）的生成时间超过 600s，**新瓶颈是时间上限不是 token 上限**（第 16 条），产物仍未落库，M29 仍 🚧。证据 `tests/m29/out/acceptance-run-real-step3.log`（16/23）、`real-summary.json`、逐发计数表见 tests/README。定性发教训：套件→边车跳超时要按最坏尝试数算（2×600s+宽限=1260s，round1 设 660s 把质量重试中的边车带走了），失败路径也记账（harness 已修）。
14. **内核动画等待「llm_timeout + 60s 宽限」在质量重试发生时不够 —— ✅ 已修（2026-11-23 收尾第三步，本次 `M29:` 提交）**：`Core.cs LlmPost` 原等待 = 请求 timeoutMs（钳 5..600s）+ 60s 宽限；边车 `llm_timeout` 是**每次网关请求**的超时，M24 质量重试会再发一次——总时长可达 ~2×timeout。悲实测：Pass 2 首发 536.7s + 质量重试进行中，内核 660.1s 窗到点报「边车没有响应（ready）」（`llm: failed`），**边车本身没崩**（重试请求还在飞，exe 退出后边车随 stdin EOF 正常停止）。**修法**：等待窗改 **`sidecarMs × 最坏尝试数 + 宽限`（按请求推导，不写死常数）**——mood 路由恒 1（边车不重试）；animation 路由 2（M24 质量重试），`retry` 开且 `models` 里有别的模型 → 4（M16.5 换模型 × 质量重试）。**验收 `tests/m31/wait-window.mjs` ALL PASS 16/16**（S 静态 4 + R 真程序 7 + Z 现场 5，日志 `tests/m31/out/acceptance-run-wait-window-2.log`，WW_EXIT=0）：沙箱 ini `llm_timeout=80`（旧窗 140s / 新窗 220s），假网关两发各延迟 75s（首发语法错逼出质量重试），真程序 **150.2s 跑完成功「已换上」**——旧窗必死的场景真跑活了（R3 耗时 >140s 断言），恰好两发同模型、第二发带「上次的问题」、生成窗内无「边车没有响应」、两发 max_tokens=16000（token 修复端到端）。首跑 15/16 的 R4 假失败是启动期 bootstrap「边车没有响应（starting）」正常噪声被全量扫描算进来（H30 ②同类），修成只扫生成窗，产品判据不变。与第 8 条（fallback 5XX 杀边车）无关，别混归因。
15. **m31 第三步中跑 45/48（B 组三条超时文案断言取空）—— 定性 (a) 测试侧，✅ 驱动已修（2026-11-24 收尾第三步，本次 `M29:` 提交），产品判据一字未动**：等待窗改动后 m31 首跑 B 组「generation failed with a timeout error / message says 300 秒 / actionable advice」三条 FAIL（取值全空 `[]`），同组「只发一发 / 无 retry / 内核 logged 人话文案」PASS。**日志定性（`tests/m31/out/run-b.log` step3 版原文）**：`19:10:04.291 llm: asking` → `19:15:04.341 core: err llm: failed: 这个模型想了 300 秒还没写完…`（**恰好 300.05s**，错误没等满新窗 1260s，等待窗推导与本失败无关）→ `19:15:04.360 llm: failed:`（`OnAnimationResult` 错误分支 `_llmStatus="没成功：…"` → `Toast` → `SendState()` 同步执行，`_uiReady` 为真）——**内核在 300s 就把用户可见文案发出去了**；其后到 `19:15:32 exit` 还有 28s，驱动 `waitDone` 的 2s 链式 setTimeout 本应轮询 ~14 次却一条 `probe: done status=` 都没产出。**根因**：隐藏/被遮挡页的链式 setTimeout（嵌套 >5）在 ~5 分钟后进 Chromium intensive throttling（每分钟才醒一次）——该跑页面加载 19:09:57 → 失败 19:15:04 恰 307s 刚过阈值，轮询在剩余 28s 里没醒来；产品投递链（边车→内核→SendState→DOM）完好。**修法（测试侧）**：`waitDone` 完成判定改双通道——轮询保留 + **MutationObserver 盯 DOM**（消息事件/微任务不受计时器节流影响），加心跳探针（每 15 次轮询报 hidden/status）与 visibilitychange 探针留证据，finished 门保证音乐恢复恰好一次；`m29-real-drive.js` 的 tick 同类加固（真生成数百秒同一风险）。**复跑实证（同一部署 exe，哈希 b20961… 未变）**：m31 **ALL PASS 48/48**（`acceptance-run-step3-fix.log`），B 组心跳全程健康（polls 15→135 每 30s、hidden=false），`19:27:37.106 llm: failed` → `19:27:37.138 probe: done via mutation after 298341ms`（**32ms** 捕获）→ 三条文案断言全 PASS；wait-window 复跑 **16/16**（`acceptance-run-wait-window-3.log`）。**新坑登记**：验收驱动里任何「长等待 + 链式 setTimeout 轮询」在 WebView2 隐藏页都不可靠（~5 分钟阈值），终态判定要挂 DOM 观察或内核日志，别只信计时器；三条 UI 断言保的是用户真能看到的提示，**绝不许放宽**。
16. **Pass 2 完整输出撞 `llm_timeout` 600s 钳制上限（M29 收尾第三步 run-real 实测发现，2026-11-24，未修——产品决策待批）**：maxTokens 8000→16000 修掉正文截断后（第 13 条），完整脚本不再被 8000 token 掐断，但 **>8000 正文 token 的生成时间超过 600s**——燃/悲两首 Pass 2 都恰好 600.05s/600.07s 报「想了 600 秒还没写完」（超时无响应、无 finish_reason），无产物落库，run-real 16/23。**不是网关整体变慢**：同轮 Pass 1 35.1/39.4s 比上轮 47.1/52.5s 更快；上轮 8000 档 Pass 2 在 299.5/536.7s 回来（正文 8002 token 截断），时间随正文长度线性涨。600s 钳制是 M31 产品定档（`core/llm.mjs` 钳 5..600 + C# 默认 300，判据不动），本轮无权改。**修法方向（下一轮，需批准 + 新预算）**：① 提示词要求更紧凑脚本（压正文 token 到 ~8000 内且语法完整，与「配色分离」约束并存不退回）；② 换更快的模型；③ 提 `llm_timeout` 钳制上限（产品决策，M31 判据要随之定档）。三者都要真生成验证，预算另批。**连带如实记**：arousal 差本轮 0.36<0.4（燃 0.62/怅 0.26，连续两轮 0.36，H3 判据一字未动）；Pass 1 画像层色相分离仍起效（[0]173.2°/[1]168.6°/[2]179.1° 参考手算，但 H2 落库断言因无条目未达成）；「5 首主观」实际 0 首。证据 `tests/m29/out/real-gen-{ran,bei}.log`、`acceptance-run-real-step3.log`。
    **【2026-11-24 收尾第四步定性结论：换模型 + 长度约束是否解决 600s 瓶颈】**：**时间瓶颈本身被换模型解决了，但生成仍不成功——瓶颈转移到 token 额度口径**。李先生拍板换 `bailian-token-plan/deepseek-v4.1-flash-1017`（GET /models 核对：裸 id `deepseek-v4.1-flash-1017` 不在列表，真实 id 带 provider 前缀，与 §0.4 记录一致）+ 提示词 animation-v3 加长度预算（目标 ≤12000 字符/硬上限 16000，旧版归档 `lyric-animation-v2.md` 可经 `llm_prompt=animation-v2` 回退）。run-real 4 发实测：**Pass 2 两发只花 73.6s/74.6s 就把 16000 token 额度跑完**（qwen 同档 >600s 超时——token 速率约 4 倍，600s 钳制不再是瓶颈，判据/钳制一字未动），**但两发都是 HTTP 502 空回复**：该上游把 `max_tokens` 记在 **reasoning+正文合计**上，默认思考吃光全部额度（网关原话「the whole output spent on reasoning … raise max_tokens … or ask for less reasoning」），正文 0 字符——v3 长度约束没有正文可验。**Pass 1 同病**：`MOOD_MAX_TOKENS=2000` 也被思考吃光（燃 502 空回复退启发式 label=甜；悲 `finish=length` reasoning 1846+正文 154=2000 截断退启发式 label=静）——H26「该网关 max_tokens 记正文、reasoning 另计」的口径**在这个上游不适用**（第 17 条）。像素/落库/H1/H2/H3 仍全部未达成，「5 首主观」实际 0 首，**M29 仍 🚧**。余量 1 发改作定性（直连单发 max_tokens=32000 验网关建议①，恰好 1 请求不触产品质量重试，总账 5/5 不扩）：结果见第 17 条与 `tests/m29/out/step4-diag-round1.log`。证据 `tests/m29/out/acceptance-run-real-step4.log`（16/23）、`real-summary.json`、`real-gen-{ran,bei}.log`。
17. `bailian-token-plan/deepseek-v4.1-flash-1017` 上游把 max_tokens 记在 reasoning+正文合计上，默认思考吃光额度 → 502 空回复（M29 收尾第四步实测发现，2026-11-24，未修——产品决策待批）：与 qwen3.8-flash 经同一 magpie 网关的口径（H26：max_tokens 记正文、reasoning 另计，completion 可超 max_tokens）**相反**——deepseek 这条上游 completion 恒等于 max_tokens 封顶，reasoning 占掉的部分正文就拿不到。实测：Pass 2 16000 档两发 ~74s 全耗在思考、正文 0（502「an empty reply … the whole output spent on reasoning」）；Pass 1 2000 档燃同样 502、悲 `finish=length`（reasoning 1846+正文 154）。**网关 /models 明示该模型 `supported_parameters` 含 `reasoning`、`reasoning_levels` 含 none/low/high/max**——边车目前不发 reasoning 参数（H26 决策「不动 reasoning」是基于 qwen 口径做的，对这个上游前提已变）。**修法方向（下一轮，需批准）**：① Pass 2 提 `llm_tokens` 到 32000（ini 可配、钳制内，无需改产品代码；第 5 发定性已验 32000 档——结果见下）；② Pass 1 提 `MOOD_MAX_TOKENS`（产品常量，2000 对这个上游不够）；③ 边车支持发 reasoning 降档参数（none/low，参数形状要先对网关文档/实测核实，不凭猜）；④ 或换回 qwen 系接受 >600s（需 M31 钳制产品决策）。**第 5 发定性（max_tokens=32000 直连单发，燃 wy:347230，v3 模板 + 画像 fixture，`tests/m29/step4-diag.mjs`）**：✅ **HTTP 200 / 68.5s / finish=stop**，contentChars=**8423**（v3 目标 ≤12000 达标，上轮 22–23k 的 ~38%）、reasoningChars=41130、usage `completion=16348 = reasoning 13207 + 正文 3141`、prompt 30726、total 47074；脚本语法 ok、零 warning、四标记齐全、首行 `// MOOD: 燃 · 副歌加强`、palette 3 色值与 sections 6 个强度值全命中、尾行 `})();` 完整收口。**定性结论：32000 档「flash 模型 + v3 长度约束」能产出完整合格脚本且只要 68.5s（≪600s）——修法①对 Pass 2 成立**；16000 档不够（reasoning 逐发波动，两发 >16000 全吃光、本发 13207+正文 3141=16348 也超 16000）。Pass 1 的 2000 档仍不够（修法②产品常量待批）。证据 `tests/m29/out/step4-diag-round1.log`、`step4-diag-5.json`。教训：**「同一个网关」不等于「同一种 token 口径」——换模型/换上游必须重新核 max_tokens 与 reasoning 的计费关系，H26 的定性结论不能跨上游搬运**；网关错误原话（「raise max_tokens … or ask for less reasoning」）本身就是定性证据，先读原文再定修法。
18. **M29 像素判据（G-h/i/j、H1）尚无有效测量（2026-11-24 收尾第六步登记，待重生成验证，不是产品缺陷结论）**：第五步那批 ratio=0.91/0.69、均值/方差副歌更低、L1=0.108 全是拿**内置渲染器**的无效截图算的（根因 H32，已修）——**这些数字作废，不许据此改渲染器或放宽阈值**。测量路径本身已用零 token 入口 `tests/m29/shot-path.mjs` 验证 23/23（绑定档应用、零 LLM、两 seek 位置复用、像素指纹）。**要验像素判据需新预算 4 发重生成**（第五步产物随盾归位丢失；留档改动已就位，下次生成后产物自动进 `out/products/`，测量失败可零 token 重跑）。M29 仍 🚧。

---

## 5. 下一步待办清单

> 顺序是"性价比 × 依赖"，不是用户催的程度。每项都写清"做到什么程度算完成"。
> 当前路线权威文档为 **`docs/upgrade-plan.md` v4.9**（2026-12-06 对齐 `d21cb8f`）：§3.4 三段已编码待验 → **🔥 §3.4.5 音乐平台官方账号扫码登录与直链接入（最高优先，先网易云再按需 QQ 音乐，直连 `MusicEngine`）** → **🎬 §3.5 影视播放器栏目（第二优先，V1 建共享规则底座，规格见 `docs/video-player-plan.md`）** → **📖 §3.6 阅读栏目（第三优先，规格见 `docs/reader-plan.md`）** → §3.7 插件化扩展。以下保留 M0–M40 各里程碑历史记录。

**11. M40 · 任务栏透明与桌面图标整理 —— ✅ 已交付（2026-11-28；`docs/upgrade-plan.md` v4.0 §3）**
非注入 Win32 任务栏外观（`src/TaskbarStyle.cs`：`SetWindowCompositionAttribute(WCA_ACCENT_POLICY)` 作用域 `Shell_TrayWnd` / `Shell_SecondaryTrayWnd`，支持 `off`/`clear`/`blur`/`acrylic`、Win11 动态守卫 via out-of-context `SetWinEventHook` + 500ms 锁屏停表、`mood`/`wallpaper` 主色微染与 `0x78` 亚克力 alpha、`Restore()` 按 `_wasActivated`/`hadHooks` 门控零误触与退出还原）、非注入桌面图标轻整理（`src/DesktopIcons.cs` / `src/DesktopHost.cs` / `src/Hotkeys.cs`：`SHELLDLL_DefView` → `SysListView32` `ShowWindow` 显隐切换、可选独立线程 `WH_MOUSE_LL` + `LVM_HITTEST` 双击桌面空白显隐、独立全局热键 `IdDesktopIcons=14`、跨进程 `VirtualAllocEx(..., PAGE_READWRITE)` `LVM_*` 坐标快照/同名排队恢复与 `LVS_AUTOARRANGE` 防护、懒创建 `data\icon-layouts.json`、`DisplaySettingsChanged` 自动恢复、设置第 7 卡「桌面与任务栏」与托盘菜单联动）、`--no-taskbar` 与 `Mutex` 前置 `--m40-selftest`。验收 `tests/m40/run.mjs` 首跑 **38/39（R2b 抓出 `TaskbarStyle.Restore()` 在 `WinSta0\exebox` 无 `Shell_TrayWnd` 时漏打 `taskbar: restored` 且 `off` 态多扫任务栏的边界问题）** → 修复重编部署重跑 **ALL PASS (39/39)**（`tests/m40/out/acceptance-run-m40-r2.log`，含 `--m40-selftest` `19/19`、Edge CDP `1360×860`/`1080×680` `5/5`、`Z1..Z11` 零污染及 `data\icon-layouts.json` 未残留）；回归 `core/test/` **148/148**、`m39 --dry` **23/23**、`m30 --dry` PASS（7 文件语法 OK）、`m16b` **43/43**、`m34` **82/87**（环境与基线 5 项同 M39：`Progman=0`/332B/baseline ini）、`m35 --dry` **7/14**（M35 前既有提交 `b2a678a`/`0a96bf0` 所致，`ui/style.css`/`ui/index.html` 本轮零改动）。**未验证三项**：真 Explorer 任务栏透明/微染视觉效果（`Shell_TrayWnd=0`）、真桌面 `SysListView32` 显隐/双击空白/坐标快照与恢复（`Progman=0`）、物理多屏副屏任务栏与拓扑自动恢复。回滚：`taskbar_mode=off` / `--no-taskbar` / `desktop_dblclick_hide=0` / `desktop_icons_hotkey=off` / `icon_layout_auto_restore=0`。下一步：**阶段 3 · 歌词体验补齐（§13.8/§13.4/§13.7）+ M38 面板整理**。

**10. M39 · 性能优化专项 —— ✅ 已交付（2026-11-28；`docs/upgrade-plan.md` v4.0 §2）**
WebView2 真挂起（`Sources.cs`/`MainWindow.cs`/`LyricOverlay.cs`：Video pause + `MemoryUsageTargetLevel.Low` + `_suspendGen` 竞态防抖 + `TrySuspendAsync()` + `WebViewSuspendHelper.SetVisible` 修复 H36 `--tray` `CoreWebView2Controller.IsVisible` 失步；`LyricOverlay` 绝不 Collapse `_view`）、歌词画布按需 `scheduleDraw()` 空闲零重绘（`lyric-layer.js`/`layer-template.js` + `prefers-reduced-motion` `change` 终态重绘 + 只读 `idleStats()`）、后台 40ms `Pointer._timer` 与 50ms `Engine._cursor` 按需启停、隐藏面板停止 250ms `_musicTimer` 与合并推送（保留 `MusicStateChanged`）、`PauseOnMaximized` 逐屏覆盖检测、`GetSystemPowerStatus` 接通 ini `battery_mode`（`saver` 默认 / `battery` / `off`）+ `--simulate-power`/`--test-surface`。验收 `tests/m39/run.mjs` 首跑 **38/44（6 FAIL，抓出 H36）** → 修复重跑 **ALL PASS (44/44)**（13 进程 WorkingSet：active `772.8 MB` → `--paused` `669.7 MB` / `--tray` `691.5 MB`；Edge CDP 暂停后 30Hz 重复时钟 **0 次重绘**）；回归 `core/test/` **148/148**、`m30 --dry` PASS、`m16b` **43/43**、`m22/run-c3` **39/40**（Z1 `332` vs 硬编码 `284`）、`m34` **82/87**（`Progman=0`/332B/baseline ini）、`m28` **12/42**（`Progman=0`）。**未验证三项**：真 Explorer `WorkerW` 挂载、物理多屏独立遮挡、笔记本真拔电源硬件触发。回滚：`webview_suspend=0`、`panel_suspend=0`、`battery_mode=off`。下一步：**阶段 2 · M40（任务栏透明 `SetWindowCompositionAttribute` + 桌面图标显隐/位置快照）**。

**0. M32 · 验收资产入库 —— ✅ 已交付（2026-11-20，`a0285b1`；`docs/upgrade-plan.md` v2.9 §2.12）**
曾经的「交接最大单点风险」已解除：commit `a0285b1`（38 files changed, 6209 insertions(+)，产品代码零改动），八套验收脚本（m10 m14 m16b m18 m19 m26 m28 m30，含建议纳入的 m30）进仓库 `tests/`，`tests/README.md` 写清跑法与前置，`tests/lib/env.mjs` 统一读 8 个环境变量并给本机默认值（`PENGUIN_DEPLOY`/`PENGUIN_FFMPEG` 等），大 fixture 现造（`tests/m28/make-fixtures.mjs` 补上 `f-vp9.mkv`，字节与原件一致）。入库轮真跑两套自包含：**m28 ALL PASS (42/42)**、**m16b ALL PASS (43/43)**（日志分别在 `tests/m28/out/acceptance-run-m32.log`、`tests/m16b/out/acceptance-run-m32.log`）；其余六套只做配置化与静态检查（m30 `node --check`/ps1 解析/`--dry` 全过），前置条件见 `tests/README.md`，**未真跑的不写已验证**。用户资产与密钥零入库（真密钥内存比对 36 个入库文件零命中），`llm-keys.dat` 284 → 284，现场无残留。**`E:\tools\media-test\` 原件仍在（只复制不移动），作为回退底牌，清理待定**。**贯穿规则已生效**：往后新模块的验收脚本直接进 `tests/mNN/`，不再留仓库外。回滚：删 `tests/` 即可，纯增量。

**1. M30 · 歌词动画层置顶 —— ✅ 已交付（2026-11-19）**
验收 `E:/tools/media-test/m30/run.mjs` **ALL PASS (58/58)**（日志 `m30/acceptance-run-m30fix4.log`），实现要点、spike 结论、截图与回归数字见 `PLAN.md` 的 M30 行；原计划保留在 5.1。**未验证四项（别写成已验证）**：① 真点开始菜单（E2b/E3b）② 锁屏让路 ③ 托盘菜单勾选态（验收跑 `--no-tray`）④ 多屏每屏一层（本机单屏）。回滚：`lyric_topmost=0` 且不建窗口 = 等于没有这个功能；`git revert` 单个提交。接下来按顺序是 M31（Magpie 原生适配）→ M25（M32 已于 2026-11-20 交付）。

**2. M31 · Magpie 原生适配 —— ✅ 已交付（2026-11-20，本次 `M31:` 提交；`docs/upgrade-plan.md` v3.0 §2.11）**
三条缺口全修：① 预设 magpie `keyRequired:false`（`assets/llm-providers.json` + `LlmConfig` 内置兜底表**两处同步**，复用 ollama/lmstudio 免 key 通道，base 仍留空由用户填）——选预设 + 填网关地址 + 空 key，「测试连接」与「AI 写动画」GUI 实跑双通，不必绕 custom；② 占位符与空 base Toast 端口 8080→3425，加注「以你网关实际端口为准」；③ `llm_timeout` 默认 180→300（锚：qwen3.8-flash 实测单次 174.6s，约 1.7 倍余量）、边车钳制上限 300→600、内核动画等待从固定 240s 改「边车超时 + 60s 宽限」（`Core.cs`）；**超时不纳入自动换模型重试**（手动单次动作 / 上游可能已耗 token / Essential 档 2~3 并发 / 换慢模型照样超时），文案改人话 + 建议（调大 llm_timeout 或换更快的模型）。验收 `tests/m31/run.mjs` **ALL PASS (48/48)**（新规则首次适用：脚本直接进仓库；含 300 秒真超时用例证明生成只发一发、无 `llm: retry`，429 对照组证明重试机制本身是好的；B 组生成开始后经面板 toggle 暂停音乐、跑完恢复，避开既有边车崩溃 bug（§4.5 第 8 条，非 M31 引入、未修）；真网关 `test()` smoke 895ms；**真生成未跑如实标注**）；回归单测 38/38、m16b 43/43、m28 42/42，m10/m18/m19/m26/m30 未跑（前置见 `tests/README.md`）。回滚：magpie 两处改回 `keyRequired:true` / `llm_timeout=180`（ini 与代码默认）/ 钳制上限回 300 / 原占位符 8080。接下来按顺序是 **M22**（M25 已于 2026-11-21 交付）。

**3. M25 · 下发频率 + 播放条 —— ✅ 已交付（2026-11-21，C1 `8a7d959` + C2 `b84fcfb` + C3 文档提交；`docs/upgrade-plan.md` v3.1 §2.7）**
C1 内核频率（10 文件 +987/−18）：`Music.cs` 时钟重写为**专用线程 + 高分辨率 waitable timer + `BeginInvoke(Normal)`**（为什么必须重写见 **H24**——Win11 24H2 `DispatcherTimer` 永远到不了 30/60Hz）、`Engine.NormalizeClockHz` 白名单 **25/30/50/60 默认 30**（非法 warn 回落）、`SetClockHz` **不 ApplyAll 不重建表面**、`Sources/Surface/LyricOverlay` 扇出 `clockHz`、`MainWindow.PanelTickMs/SetMusicTickMs` 默认 **250** clamp **100..1000**、`penguin-clock` 加 `clockHz`、`penguin-ack` 加可选 `clocks`（只加不改，契约不升版本，老渲染器实测无报错）；设置页未暴露、无 CLI（ini-only，两键说明见 §6.3）。C2 面板手感（5 文件 +236/−62）：`ui/app.js` rAF 插值（`tickBase/interpPos/paintPosition/progressLoop` 等）+ `style.css` `.bar-fill` scaleX / `.bar-knob` translateX 每帧零重排；拖动/暂停/seek/换歌立即吸附不回跳；rAF 离开 music/player 或 hidden 自停；时间文字 ≤10Hz；设置页零改动。验收 `tests/m25/run.mjs` **ALL PASS 57/57，1 SKIP**（F CPU 增量无可靠自动化口径，如实未验证；日志 `tests/m25/out/acceptance-run-c2.log`）：A4 err95=16.4ms/errMax=17.8ms（<50，判面板侧）、A5 paint95=0.1ms/paintMax=0.5ms（<2，判 rAF 回调内 JS）、D1–D4 交互不回跳、A3 ticks=40/10040ms、30/60Hz 各跑一次（桌面 clocks 斜率 28.4/58.7Hz，回滚档 22.7Hz）；E 截图为**保守对照**——回滚档只降基准更新频率（25/1000），**插值仍然开着**，真实差异被低估而非高估（C5 实证 1Hz 基准下 err95 仍 16.2ms），四张截图在 `tests/m25/out/e-{default,rollback}-{ui,desktop}.png`，视觉对比留人工。回归（C1/C2 两轮均逐个真跑）：单测 **39/39**、m16b **43/43**、m28 **42/42**、m33 **27/27**；现场 `llm-keys.dat` 284→284、用户 `llm.json`/ini 逐字节原样、无残留进程。完整证据见 `PLAN.md` M25 行。回滚：ini `clock_hz=25`、`music_tick_ms=1000` 即完整旧行为；只回手感单独 `git revert b84fcfb`。接下来按顺序是 **M22**（契约已就位：分析 `fps` = 内核 `ClockHz`、缓存 fps 不符即作废重析，`docs/M25-plan.md` §4.4；`Music.cs`/`Sources.cs` 同一人连着收尾）。以下保留原计划：

`clock_hz` 默认 30、`music_tick_ms` 默认 250、面板进度条改 rAF 插值 + `transform: scaleX()`（不触发重排）。
*完成标准*：10 秒内 `musicTick` ≈ 40 条；进度条与真实位置误差 < 50 ms；DevTools 一帧 < 2 ms；30/60 Hz 各跑一次；1 Hz 与 4 Hz+插值两张截图对比。回滚：`clock_hz=25`、`music_tick_ms=1000`。

**4. M22 · 音频分析 + 同频分发 + 渲染器用上音频 —— ✅ 已交付（2026-11-21，C1 `542bda0` + C2 `dc539cd` + C3 本次提交；`docs/upgrade-plan.md` v3.2 §2.4）**
三段交付：C1 边车 `core/audio.mjs`（ffmpeg 8kHz 单声道 → 8 段 biquad 带通 60Hz–4kHz（Nyquist 收口，v1 的 16kHz 顶冲突按 §2.4 定稿处理）+ energy + beat + BPM，每帧 10 字节落 `audio_analysis` 表，fps/sha256/mtime 指纹作废重析，两个路由，懒建表）；C2 内核 `src/Audio.cs`（fps=ClockHz、FrameAt 用缓存行自己的 fps、AddFields 三处同源、SetClock 门「歌词 OR 订阅」、改频重析、--no-audio 透传）；C3 内置/模板渲染器 v1 §5.6 映射（energy→呼吸 2.2%/1.6%、bands→8 粒子柱 190°+16°×i、beat→0.34s 衰减）+ 四档降级（pending 先清零）+ `audio()` 快照 + ack 可选 audioMode + 两份教程补字段 + 25Hz 旧口径对齐 clock_hz + 像素判据。验收三段 **C1 39/39 + C2 61/61（0 SKIP）+ C3 40/40 = 140/140**（最终重跑日志 `tests/m22/out/acceptance-run-m22-c{1,2,3}.log`）：完成标准三条全达成——**同源**（暂停窗桌面 ack ai=1845 e=189 与面板逐值相等，AddFields 唯一出口 callSites=3）、**两开关整块关**（--no-audio 订阅页 0 帧时钟连节拍层也不开 vs audio_reactive=0 630 帧 audioPending 退词时间节拍，K5 软关+内置渲染器 drift `audio=words` 实证）、**频段包络与截图对齐**（能量起伏轨响/轻两跑，响段粒子柱彩色像素 26120 vs 轻段 0、整帧差 3.51%，drift `audio=bands`）；另真程序 30s≈900 帧（clocks 30.0Hz）、seek 60s ai=1838、暂停极差 0、改频 30→60 过渡不漂移、老渲染器零报错。**未验证（别写成已验证）**：CPU 增量 <5%（v1 §5.8，无可靠自动化口径，沙盒 rAF p95 0.3/0.4ms 只是代理）、真网络歌曲长时听感（本轮全用本地合成音轨，避开 §4.5 第 8 条 5XX 崩溃路径）、多屏每屏一层（本机单屏）。回归（C3 轮逐个真跑）：单测 **48/48**（+9 音频）、m16b **43/43**、m28 **42/42**、m33 **27/27**、m25 **57/57，1 SKIP**（第一遍 55/57 的 C4/I2 是 §4.5 第 11 条登记的死时间伪影，重跑全绿，套件判据未改）。现场：`llm-keys.dat` 284→284、用户 `llm.json`（active=magpie 双档案）/ini 逐字节原样、core.db 既有 8 张表完好（`audio_analysis` 程序自有表按行数口径核）、无残留进程。完整证据见 `PLAN.md` M22 行。回滚：ini `audio_reactive=0` / `--no-audio`；渲染器单独换回旧版（契约没升版本）；整块 `git revert` 三个 commit。接下来按顺序是 **M23（可选）**。以下保留原计划：

`core/audio.mjs` + `audio_analysis` + `penguin-clock` 带音频（`ffmpeg` 分析或 WASAPI 环回，二选一，先做 ffmpeg 离线那路）。
*完成标准*：同一份分析结果同时喂"桌面层"与"面板"；开关 `audio_reactive=0` / `--no-audio` 能整块关掉；对一首真歌跑出频段包络并与截图对齐。

**5. M23 · 分析驱动自动风格 —— ✅ 已交付（2026-11-21，本次 `M23:` 提交；`docs/upgrade-plan.md` v3.3 §2.5；原可选已转必做）**
边车 `core/autostyle.mjs` 纯函数（**lively=bpm≥128 且 energy≥110；calm=(0<bpm<90) 或 energy<55；其余 steady**；基础强度 0.6/1.0/1.3，亮度≥0.40 +0.1、<0.20 −0.1，钳 [0.5,1.4]；**门限是本轮决策**——v1 §5.10 只给方向，锚 v1 自己的 60/140 BPM fixture；亮度照 v1 §6.6「8 段里高频 3 段的能量占比」；bpm=0 不猜 lively）+ ini `auto_style`（默认开，=0 回旧行为）+ GET analysis 就绪附 `autoStyle`（只加不改）；内核 `Audio.cs` `AudioStyle`/`AnalysisReady`/`SetStyleApplied`（**styleIntensity 只在决定真被应用时发**，bound/title 永不发——泄漏缺陷 R3 抓住已修，见 H25）、`LyricLibrary.cs` `StyleTier`（文件头 `tier=`）/`AudioReactive` + `FindAutoStyleCandidate`（排除有绑定条目）、`MainWindow.TryAutoStyle` 先挡 bound/title 才挑候选；渲染器/模板读强度（钳 0.5..1.4、pending 重置 1）、面板详情「风格档/音频强度」+ own bar「自动风格」徽标、教程补字段。验收 `tests/m23/run.mjs` **ALL PASS 60/60**（S8+B7+R37+Z8，日志 `tests/m23/out/acceptance-run-m23.log`）：三条合成轨落三档（bpm 138/energy 211/brightness 0.431→lively 1.4；energy 39.6→calm 0.5；bpm 112/energy 155.5→steady 1.0）、优先级保护专门断言全过、auto_style=0 回旧行为、老渲染器零报错、--no-audio 连分析都没有。回归逐个真跑：单测 **69/69**（+21 autostyle）、m16b **43/43**、m28 **42/42**、m33 **27/27**、m22 C1/C2/C3 **39/61/40**、m25 **57/57，1 SKIP**（第一遍 54/57、第二遍 55/57 死时间伪影，第三遍全绿，证据 `tests/m22/out/m25-a7-deadtime-evidence.txt`，判据未改）。**未跑项**：CPU 增量 <5%（无可靠自动化口径）、真网络歌曲长时听感、多屏。完整证据见 `PLAN.md` M23 行与 upgrade-plan §2.5。回滚：ini `auto_style=0`；整块 `git revert` 本次 commit。
BPM/能量 → 挑默认模板与强度。纯增量。（原计划，已交付）

**6. M24 · 提示词外置 + 重试 —— ✅ 已交付（2026-11-22，本次 `M24:` 提交；`docs/upgrade-plan.md` v3.4 §2.6）**
新 `assets/prompts/lyric-animation.md`（`version: animation-v2`，八段结构照 v1 §6.1，性能预算 30fps/常驻/多屏/125% 缩放/rAF 每帧≤2ms/局部清屏/文字宽度缓存/禁整屏 shadowBlur，音频六字段 + 硬性降级 + 输出格式与契约）；`core/llm.mjs` 按 mtime 读模板（**改 md 就改提示词，不改代码不重启**），读不到回内置 v1（SYSTEM 原样，老行为不变），日志 `llm: prompt <version|builtin>`；`{{clockHz}}`/`{{hasAudio}}`/`{{audioSummary}}` 渲染真值（内核传实际 ClockHz + trackKey + ini llm_prompt；摘要从 M22 分析缓存取，≤2KB，没就绪不编数字）；语法错/契约缺≥2 标记自动重试一次（同一提示词 + 「上次的问题：…」，最多一次，第二次仍失败才失败，质量失败不换模型）；ini `llm_prompt=animation-v1` 回滚；库条目 `prompt=` 记实际版本。验收 `tests/m24/run.mjs` **ALL PASS 64/64**（S14+B27+R14+Z9，假模型零 token；日志 `tests/m24/out/acceptance-run-m24.log`）。回归本轮真跑：单测 69/69、m16b 43/43、m14 26/26、m19 49/49、lib 自测（`restore-llm-key.selftest.mjs`）27/27（`tests/README.md` M24 轮表）；**其余套件按约定留到 M24→M29→M20 收尾统一跑**。回滚：ini `llm_prompt=animation-v1` 或删外置 md；整块 `git revert`。
**✅ M24 债务已还（原 M25 C3 登记，2026-11-21，`docs/M25-plan.md` §8.4 定稿）**：`core/llm.mjs` L27 硬编码「内核每 25 Hz……报时间」与实际 `clock_hz`（默认 **30**，可配 25/50/60）不符的口径债务（失真窗口横跨 M25→M22→M23）**本轮消除**：外置模板 `{{clockHz}}` 占位符 + 内核 `MainWindow` 生成请求传 `_engine.ClockHz`，边车注入真值（验收 B1c/B2/R1b/R4：30/60 两档线上提示词都是实际频率不是 25）。**内置 v1 的 25 Hz 老口径原样保留**——回滚基线（`llm_prompt=animation-v1` 或文件缺失时老行为不变，v1 §6.1 定稿）。连带项（教程/模板/样本 25Hz 旧口径）已在 M22 C3 对齐。upgrade-plan §2.6 同步标已还。
**收尾修两个测试工具 latent bug（M24 轮发现，Windows 隐藏文件同类坑，产品代码无关）**：① `tests/lib/ini.mjs` `shieldLlm.restore` 的 `fs.writeFileSync('w')` 对 **Hidden** 文件吃 Win32 `TRUNCATE_EXISTING` 的 `ERROR_ACCESS_DENIED`（EPERM 重试无效）——`SecretVault` 给密钥库加 Hidden，M24 是第一个「程序真建了密钥库 + 用 shieldLlm 还原」的套件（m23/m31 跑时程序没建库、还原是新建不是截断，m16b 走 rename），所以此前没暴露。修法：先删再写（新建不受限）+ `attrib +H` 还属性。② `tests/lib/restore-llm-key.mjs` 的 `copyFileSync` 覆盖上一轮留下的隐藏副本同坑（CopyFileEx 不能覆盖隐藏文件）→ 先删再拷。修后 lib 自测 `restore-llm-key.selftest.mjs` **27/27** 复绿（首跑 18/27 的 9 条失败全是②）。教训：**Windows 上覆盖写隐藏文件先删再写**，EPERM 重试到天荒地老也没用。**另如实记**：本轮过程中一次 EPERM 曾使密钥库暂为 268B 测试库，已从 `.rescue` 逐字节还原 284B 并补 Hidden 属性、rescue 已删，最终 Z1 实证 284→284。**与 H15 疑似同一根因**（历史 EPERM 现场无法复现核验，不过度断言），已在 H15 条目下交叉登记。

**7. M29 · 情绪画像 + 两段式生成 —— 🚧 C1+C2 代码已交付（2026-11-22），H27 已修（2026-11-23），收尾第二步真生成复跑已跑（2026-11-23）：色相提示词起效、Pass 2 仍无合格产物（未标 ✅）**
C1（`M29:` C1 提交）：Pass 1 出 `{label, valence, arousal, palette[], sections[], motifs[]}` 进 `library.json`，面板可显示/可手改/可重新分析，`llm_mood_pass=0` 回单段；验收 56/56。H26 修复（`90b37b4`）：`MOOD_MAX_TOKENS` 600→2000 + 紧凑 JSON 提示词，真模型 Pass 1 两首 `source=pass1`。**C2（本次 `M29:` C2 提交）**：`llm.mjs` `moodUsable`/`moodPromptBlock` 把画像 JSON 原样注入 Pass 2 user message（「已确认的情绪设定，必须遵守」+ v1 五条要求 + `// MOOD:` 头），外置模板加「情绪画像（Pass 2，可选）」段 + 六行对照表，`MainWindow.BeginAnimation` 带 `_pendingMood`（日志 `mood: pass2 with profile`），`LyricLibrary.GenerateFile` 补 `entry.Style = ReadStyleLine(path)`；驱动 `m29-real-drive.js`/`m29-seek.js` 补齐入库。**假模型轮 69/69**（含 C2 注入断言）、core 单测 **106/106**。**真生成验收（4 发预算已用尽）未达成**：悲/燃 Pass 1 两发都 `finish=stop source=pass1`（燃 63.2s label=燃 arousal=0.72、怅 35.9s label=怅 arousal=0.26，arousal 差 0.46>0.4），但 Pass 2 两发都在 ~302s 死于 undici headersTimeout（**H27 / §4.5 第 12 条**，`llm_timeout=600` 救不了）——主副歌像素断言、跨首截图色相、产物落库**都没跑到，不写已验证**。**回归链（C2 收尾轮真跑，五套串行 + core 单测，日志尾实测）**：m29 假模型 69/69、core 106/106、m16b 43/43、m24 64/64、m14 26/26（EXIT 全 0）；**m19 41/49（8 FAIL，M19_EXIT=1）不写通过**——m19 假服务器按 M19 单段式「每生成一发」排 behavior 队列，M29 C1 起每首新歌多一发 Pass 1 画像请求（无缓存时）把队列整体顶错位（run1 重写拿默认 bySong、run2 regen A 拿 currentA 同哈希复用不重写、dedupe 拿 401、run3 的 401 用例拿默认 bySong 生成成功），8 条失败全由此派生，逐条对账 `tests/m19/out/run{1,2,3}.log` 的 `mood: pass1 asking`/`reuse cached profile` 行；产品侧各环节日志按设计走，**属套件口径未跟上两段式，不是产品回归证据**——修套件（给 Pass 1 留槽或按 system 识别 mood 请求）+ 复跑归收尾轮，复跑前 m19 的绑定/去重/401 路径本轮无有效验证（登记 `tests/README.md` 缺陷节）。**H27 收尾第一步（2026-11-23，本次 `H27:` 提交）**：① H27 传输层已修——`core/llm.mjs` 新导出 `transportJson`（node:http/https 按协议选模块，`stream:false` 与响应 JSON 形状不变，假服务器零改动，零 npm），`generateOnce` 与 `mood.mjs` Pass 1 都走它；超时完全由 llm_timeout 的一个整体 timer 控制（连接/等响应头/收正文），到点销毁请求并以 `name='AbortError'` 拒绝 → M31 超时文案分支照走；`GET /models` 与 test ping 保留 fetch（固定短超时 ≪ 300s，理由写在文件头）。证明与验收见 §4.4 H27。② m19 假服务器改**按请求内容分派**（Pass 1 按 system「情绪分析师」识别回固定合格画像；Pass 2 按「歌 + 盘上状态」幂等阶梯；401 场景全局拒），位置队列整个删掉，产品判据一字未动，复跑 **49/49**（绑定/去重/401 路径本轮真验）。③ 回归逐个真跑：core **114/114**（+10）、m29 假模型 **69/69**、m24 **64/64**、m31 **48/48**（300s 真超时走新传输、计时器捕获钳制探针照过）、m16b **43/43**——m19/m29/m31 驱动上轮加的 SELECT 分支（setInput 适配）本轮真验通过。**下一步（收尾第二步，另派）**：复跑真生成 4 发（需用户批准预算），达成像素/色相/落库验收后 M29 才标 ✅——本轮未跑不写已验证。**收尾第二步（2026-11-23，本次 `M29:` 提交）**：① **任务 A 色相——改提示词不放宽判据**：`MOOD_SYSTEM` 加「配色分离」硬约束（主色 palette[0] 色相按情绪落区：arousal≥0.6 暖区 H∈[0,60] S≥0.55 / arousal≤0.4 冷区 H∈[180,270] S≤0.60 / 中间按 valence 分暖粉 [300,360] 灰绿 [90,180]；强调色 [1] 与主色环形差 ≥90°；点缀近白/近黑；禁「深蓝底+暖金」万能模板；basis 写明主色色相度数），示例 JSON 换合规暖主色样例；判据 ≥60° 一字未动，启发式 LABEL_PALETTES 不改，`assets/prompts/lyric-animation.md` 未碰（version 仍 animation-v2）。② **真生成复跑（计划 4 发，产品 M24 质量重试自动逼出 2 发，实际 6 发，如实报）**：燃 Pass 1 47.1s `finish=stop source=pass1` label=燃 v0.46 a0.68 palette=[#e8561a,#1f4f8f,#f2f7ff]；怅 Pass 1 52.5s label=怅 v0.45 a0.32 palette=[#5c7f94,#c97b3f,#f5f2ec]；**真实色相差 [0]175.0°/[1]171.8°/[2]176.9° 全 ≥60° ✅，两首 basis 自述分区规则——提示词起效有直接证据**。**H27 修复真生成成立**：Pass 2 首发燃 299.5s / 悲 536.7s 都拿到完整响应（不再 ~302s 死）。**但 Pass 2 三次输出（22107/23037/22209 chars）全「Unexpected end of input」无合格产物**——疑似 max_tokens=8000 正文截断（§4.5 第 13 条，Pass 2 无 diag 日志定性证据不足不猜死）；悲质量重试又撞内核 660s 等待窗（§4.5 第 14 条，边车没崩是内核先放弃）。③ **真套件 13/22（9 FAIL，REAL_EXIT=1）**：主副歌像素断言/截图跑/落库断言因无产物没跑到，H1 缺截图、H2（本轮新增落库画像色相执行断言）缺画像、B2 质量重试；B1 按 asking 计数 PASS 但实际 6 发（计数缺口登记 tests/README）。④ **arousal 差 0.36<0.4 本轮未达成**（上轮 0.46，模型逐轮波动，判据不动如实记）。⑤ 回归逐个真跑：core **115/115**（+1 提示词断言）、m29 假模型 **69/69**、m19 **49/49**、m24 **64/64**；m22 渲染相关零改动按条件不跑，其余留收尾。⑥ 现场：keys 284→284、ini **396B sha a50fb66e** before/after 逐字节（H31 新基线）、llm.json 506B 双档案、9 表 26 首（readOnly）、lyric 6 份原位、manifest 空、本地备份无遗留、无残留进程；**全程无盾不起 exe（H31），互斥核用 tasklist**。**下一步（收尾第三步）**：Pass 2 加 diag 日志定性截断 → 修（maxTokens/等待窗）→ 再复跑（需用户批准预算）；全部达成才标 ✅。**收尾第四步（2026-11-24，本次 `M29:` 提交）**：① 网关模型 id 核对（GET /models 零预算）：裸 id `deepseek-v4.1-flash-1017` 不在列表，真实 id `bailian-token-plan/deepseek-v4.1-flash-1017`（与 §0.4 记录一致，reasoning_levels 含 none/low）；run-real preflight 加「id 必须在真实列表」硬闸。② 提示词 animation-v3：长度预算段（目标 ≤12000 字符/硬上限 16000、段落差异参数化、契约优先、绝不中途截断）+ 自检一条；硬契约一条未丢（core 新单测逐项断言）；MOOD_SYSTEM 配色分离未碰；v2 原样归档 `lyric-animation-v2.md`，`llm_prompt=animation-v2` 回退（`readArchivedPrompt`，版本头一致才认，未知版本老行为不变，v1 回内置不变）；单测 +4=**123/123**。③ run-real 4 发（step4 账 cap=5）：**Pass 2 两发 ~74s 跑完 16000 额度但 502 空回复**——该上游 max_tokens 记 reasoning+正文合计（H26 口径不适用，§4.5 第 17 条），思考吃光额度正文 0；Pass 1 2000 档同病（燃 502/悲 finish=length 1846+154）退启发式（label 甜/静）；**600s 时间瓶颈被换模型解决（token 速率 ~4×），瓶颈转移到 token 额度口径**；真套件 16/23，G-a/d ×2 + H1/H2/H3 FAIL，像素/落库未跑到，「5 首主观」实际 0 首。④ 余量 1 发改作定性（如实登记，总账 5/5 不扩）：`step4-diag.mjs` 直连单发 max_tokens=32000（不经边车 generate，避免产品质量重试突破上限）——**68.5s finish=stop 8423 chars 完整合格脚本**（reasoning 13207+正文 3141=16348，语法 ok 零 warning，四标记/MOOD 头/palette 3 色/6 强度值全命中）：**「flash+v3+llm_tokens=32000」对 Pass 2 成立**。⑤ 回归逐个真跑：core **123/123**、m29 **69/69**、m24 **64/64**（v3 口径同步）、m19 **49/49**、m31 **48/48**、wait-window **16/16**；m22 渲染零改动按条件不跑。⑥ 现场 keys 284→284、ini 396B sha a50fb66e 逐字节、llm.json 506B 双档案、9 表 26 首（readOnly）、lyric 6 份原位、无残留；全程无盾不起 exe（H31）。**下一步（收尾第五步，需批准+新预算）**：Pass 2 `llm_tokens=32000`（ini 可配已验）+ Pass 1 `MOOD_MAX_TOKENS` 提档（产品常量）或边车发 reasoning 降档（网关支持 none/low，形状先核实）→ 复跑 run-real 4 发达成 G-d/e/f/G-h/i/j/H1/H2/H3；全部达成才标 ✅。**flash 模型使用建议**：推荐 Pass 2 用 flash 类模型（快 ~4×、思考约减半、v3 长度约束下 8423 chars 合格脚本 68.5s），**但必须配 `llm_tokens=32000`**——这个上游默认 16000 会被思考吃光回 502 空回复；Pass 1 在 MOOD_MAX_TOKENS 提档前不建议用该模型（2000 不够）。用户配置本轮一个字节未碰，建议只是建议。
*完成标准*：假模型断言 Pass 2 的 user message 含 `palette/sections/motifs/label`（✅ 69/69 已验）；悲/燃两首 fixture 的 `arousal` 差 > 0.4（✅ 假模型 0.62；真 Pass 1 上轮 0.46 ✅、**本轮 0.36 未达成**）、色相差 > 60°（假模型启发式 168° 已验；**本轮真画像 [0]175.0°/[1]171.8°/[2]176.9° 全 ≥60° ✅——配色分离提示词起效；截图级 H1 仍未跑到**）；同一首歌主歌 vs 副歌截图强度明显不同（**未跑到——Pass 2 无产物**）；`llm_mood_pass=0` 可关（✅）；5 首主观记录（**本轮口径只做 2 首且 0 首完成，如实记 PLAN.md**）。

**8a. ✅ M35 · UI 视觉语言与控件层重做（1.5–2 天）——2026-11-25 已交付**：`docs/ui-tokens-v2.md` 为权威 token 方案；ini **`ui_theme`**（缺省 `v2` / `v1` 回旧皮 / 非法值 warn 回落）；圆角收口 10/6/4+999px+50%，卡片零阴影，字阶 6 档无半像素，`:focus-visible`+outline+offset 2px，目标 ≥24px，accent 取情绪画像 `palette[1]` 并对 `--ink-1` 卡 4.5:1。`tests/m35` 78/78。**⚠️ 删 v1 旧皮是带门禁的后续任务：必须用户目检认可 v2 后才做，不许自行判定。**

**8. ✅ M20 · 预览图与维护（1 天，原可选已转必做——用户「可选我要全做了」）——2026-11-25 已交付**：`src/LayerPreview.cs` 隐藏 WebView2 + 沙盒页 + CDP 顶层截图 → `lyric\thumbs\<id>.png`；sha256 失效、丢图自愈、失败显式、ini `lyric_thumbs` 回滚；`tests/m20` 41/41。**下一项 M35**。
沙盒截图缩略图（隐藏 WebView2 + 沙盒页截 PNG）、索引自愈。纯增量。

**9. M34 · 模型选择器原生化 + 动效无障碍 —— ✅ 已交付（2026-11-23，本次 `M34:` 提交；`docs/upgrade-plan.md` v3.8 §2.13）**
**范围 A（模型格原生化）**：`ui/app.js` 新 `llmModelSelectHtml()` 出 `<label for="llmModelSelect">` + `<select id="llmModelSelect" name="llmModel" data-llm="model">`；**每次渲染读 `CSS.supports("appearance","base-select")`**，通过才内嵌 `<button><selectedcontent></selectedcontent></button>` 触发器；**选项永远来自完整 models 列表、与当前值无关**（Bug1 结构性绝迹），当前值不在列表时防御补一条，空值给 disabled 占位；`filterModels/datalist/LIMIT/refreshModelChoices` 删尽，小字恒「共 N 个模型」；`ui/style.css` select 与 `::picker(select)` 双 opt-in + `::picker-icon`/`option::checkmark`/hover/padding/picker 阴影 + flex 宽度约束；`ui/index.html` 删 script 标签；**`ui/llm-models.js` 退役删除（零引用）**，其 2 条 filterModels 单测退役登记（106→104）。
**范围 B（动效无障碍）**：标题栏 `#btnMotion`（所有视图可见，文案「暂停动画/播放动画」切换，**刻意不加 aria-pressed**——文案变的按钮加 pressed 读屏会念怪话，motion 指南口径；`min-block-size:28px`+padding 目标尺寸）；ini **`ui_motion`**（默认 1，与 `audio_reactive` 分开）经 `Engine.UiMotion/SetUiMotion` → `MainWindow` setting 分发+Toast+`settings["uiMotion"]` → 面板 `applyMotion()` 挂根类 `.motion-off`；面板位移类动画全挪进 `@media (prefers-reduced-motion: no-preference)` 且 `:root:not(.motion-off)` 门内（**默认静态 opt-in，无事后 `animation:none`、无全局 0.01ms**），色彩/边框/opacity 过渡保留；动效停时 rAF 插值不开、位置退 tick 级（必要信息不跟着停）。canvas 渲染器 `motionOn() = motionIni(时钟 motion 字段) && !matchMedia("(prefers-reduced-motion: reduce)").matches` 每帧实时读，停终态全不透明；ack/audio() 加 `motion`/`renderPulse`（只加不改，契约不升版本）；内核两处 PostClock 带 `motion:0/1`，drift 可选追加 `motion=`。
**✅ 扩围（用户已批准，2026-11-23）**：WPF `ImageWallpaper` 慢推与 `GradientWallpaper` 呼吸也加 `WallpaperSource.Motion`/`OnMotion` 门（`ui_motion && SystemParameters.ClientAreaAnimation`，后者是 Chromium 映射 prefers-reduced-motion 的**同一 OS 设置**），Stop 停基态。**批准理由：按钮写「暂停动画」却不管壁纸慢推就是假承诺**。**视频/网页内容不门**（内容非装饰）。
**验收** `tests/m34/run.mjs` **ALL PASS 87/87**（S 静态 19 + D 沙盒 40 + R 真程序两跑 19 + Z 现场 9，日志 `tests/m34/out/full-run-2.log`）：CDP 可信按键验 picker 开合/键盘选择/typeahead（单字符 + 多字符缓冲）、两条减弱轴各自独立生效（`Emulation.setEmulatedMedia` OS 轴 × `__motionIni` ini 轴）、`CSS.supports` stub 退化不报错、rAF 门控、目标尺寸/对比度/焦点环/色彩过渡仍在、渲染器粒子柱停 + 文字终态全不透明 + 换行终态、老渲染器零报错；真程序假 6 模型 + 本地点击轨，drift `motion=1→0→1→0`（R1）与 `0→1`（R2 重启记得暂停态再恢复），ini `ui_motion` 持久化两跑实证。**判据变更登记**（m33 退役/改写/新增、llm.test 106→104、七套驱动适配）见 `tests/README.md`「M34 判据变更登记」；m33 改写版 20 条本轮真跑全绿。**本轮发现**：H28（部署落后须重 build 核哈希）、H29（base-select Escape 焦点落 body / typeahead 缓冲窗 / 占位 option 计数口径）。回滚：`git revert` 本提交；动效 ini `ui_motion` 置回默认 1。

### 5.1 「歌词动画层置顶」计划（已交付，保留原计划）

> **✅ M30 已交付（2026-11-19，验收 ALL PASS 58/58）**，本小节保留为原计划。实现与计划的两处差别：① 控件按 spike 结论选 `WebView2CompositionControl`（`E:/tools/media-test/m30/spike/`：composition 与普通 windowed 都能真透出别的窗口——下层纯色 (255,0,170) 铺满、黑 0.000%；`DwmExtendFrameIntoClientArea(-1)` 40.87% 黑块，排除）；② 「单层画词」用「桌面 surface 收空文档」实现，不重建页面（壁纸不重载、音乐不断）。证据与未验证项见 `PLAN.md` M30 行与本文件 §5 第 1 项。
>
> 规划文件已移入仓库 **`docs/upgrade-plan.md`**（2026-11-18；原仓库外路径 `E:\deepseekworkspace\penguin-wall-upgrade-plan.md` 已废弃），版本 **v2.5**，编号 **M30**（§2.10），内容与本小节一致；完整规划以仓库里那份为准（含 §0.4 Magpie 连接实测档案），本小节留摘要便于快速交接。

**需求**：桌面上的歌词动画层可以**浮到所有窗口之上**（像歌词悬浮窗），并且这是**面板上的一个按钮/开关**，随时能开能关，重启后记得。

**现状**：歌词层是壁纸页面的一部分（网页壁纸直接注入页面；视频/图片由 `Lyrics.cs` 包成同页的临时页），而壁纸窗口 `Surface` 被 SetParent 到 WorkerW → **永远在桌面图标下面**，任何窗口都能盖住它。

**做法（建议，实现前先确认这两条）**：

1. **新建一个置顶窗口**（`LyricOverlay.cs`）：`WindowStyle=None` + `AllowsTransparency=true` + `Topmost=true` + `ShowInTaskbar=false`，里面一个 WebView2 只承载歌词页；四边贴住屏幕工作区，每屏一个（先做"所有屏同一个"）。
2. **点击穿透**：窗口加 `WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW`，否则它会挡住桌面图标点击和游戏鼠标。指针位置不需要转发给置顶层（歌词动画不依赖鼠标）。
3. **时钟与文档复用现成的**：内核已经在推 `lyricDoc` 与 `musicTick`；置顶层按 `t = 位置 + offset` 自己插值（和桌面层、播放页同一套算法），**不要**再开一条时钟。
4. **同一时刻只有一层在画词**：置顶层开着时，**桌面层停止画歌词**（避免两份 GPU 开销与视觉重影），关掉开关立刻交还给桌面层。这条是实现里最容易漏的点，也是性能上唯一的正解。
5. **让路规则**：全屏独占程序在跑时（复用 `pauseFullscreen` 的检测）置顶层必须隐藏，否则会挡住游戏；**面板自己在前台时也临时隐藏**（用户 2026-11-18 拍板：不在面板上压着，直接 `Hide()`，面板一失去前台就 `Show()` 回来；面板收进托盘期间同样保持隐藏）。
6. **开关落盘**：ini `lyric_topmost=1`，面板「设置 → 歌词」一颗开关（和「桌面歌词」那颗并列）+ 托盘菜单一项 + `--no-lyric-topmost` 临时关。这三处改的是同一个值。
7. **说明文案**：置顶层是"悬浮在所有窗口上的歌词"，不跟随桌面、不参与壁纸切换、没有背景（透明）。

**完成标准**：
- 面板上那颗按钮点一下 → 歌词立刻浮到最上层（盖住浏览器也看得见），再点一下 → 回到桌面图标下面，期间桌面壁纸不重载、音乐不断；
- 重启程序后状态保持（ini 记住了）；
- 开着置顶时在任务栏/桌面上的点击**照常生效**（点击穿透），鼠标划过去不挡；
- 全屏独占程序启动时置顶层自动隐藏、退出后自动回来；
- 两个 WebView2 同时跑时 CPU 没有明显上涨（桌面上那份停止画词）；
- 验收脚本：`E:/tools/media-test/m30/run.mjs`（真程序 + 两张截图：置顶前后各一张 + 日志里 `lyric: overlay on/off`），回归全部既有 mNN。

**预计**：1.5–2 天（新窗口 + 穿透 + 单层切换 + 开关三处 + 验收）。回滚：`lyric_topmost=0` 且不建窗口，等于没有这个功能。

---

## 6. 本地运行指南

### 6.1 依赖

| 东西 | 要求 | 这台机器上是 |
| --- | --- | --- |
| Windows | 10/11 x64（本机 Win11 26H1） | ✅ |
| .NET Framework | 4.8（只要 `csc.exe` + WPF 程序集，**不需要 SDK**） | ✅ `%WINDIR%\Microsoft.NET\Framework64\v4.0.30319` |
| WebView2 Runtime | 系统一般已带 | ✅ |
| Node | **≥ 22.5**（边车用 `node:sqlite`） | `E:\nodejs\node.exe`（v26.13.0） |
| ffmpeg/ffprobe | 视频探测与 ogg 转码 | `E:\tools\ffmpeg\bin\`（ini `ffmpeg_path` 可指） |
| 普通目录 | **exe 必须在非低完整性目录** | `E:\penguin-wall2` |

### 6.2 一次跑起来

```bat
git clone <gitee 上的私有仓库地址>   :: 仓库是 lzjisyyds/penguin-wall（私有）
cd penguin-wall
cmd //c build.cmd          :: 编到 bin\ 并部署到 %PENGUIN_DEPLOY%（默认 E:\penguin-wall2）
E:\penguin-wall2\penguin-wall.exe
```

- 首次启动会自己建 `wallpapers\`、`penguin-wall.ini`、`data\`。
- 找不到 node 时只会写一行日志（壁纸照常工作，音乐/歌词/AI 那几个功能不可用）；ini 里 `core_node=<node.exe 路径>` 指定，`--no-core` 或 `core_enabled=0` 整块关掉。
- 关机/重启后想自动挂：面板「开机自动启动」（写 `HKCU\…\Run`，以 `--tray` 静默启动）。

### 6.3 配置文件与开关

`penguin-wall.ini`（在 exe 旁边）里常用的：`fps`、`pause_fullscreen`、`pause_maximized`（M39 起按每屏独立覆盖≥92% 判定）、`window_width/height`、`current`、`folders`（分号分隔）、`lyrics`、`lyric_topmost`、`lyric_layer`、`lyric_library`、`media_keys`、`core_enabled`、`core_node`、`ffmpeg_path`、`llm_timeout`、`clock_hz`、`music_tick_ms`、`audio_reactive`、`audio_analyse_limit`、`auto_style`、`llm_prompt`、`llm_mood_pass`、`ui_motion`（详参历史条目），以及 **M39 性能专项新增三键**：`webview_suspend`（默认 1，=0 跳过 `TrySuspendAsync` 与 `MemoryUsageTargetLevel.Low` 回滚）、`panel_suspend`（默认 1，=0 面板收托盘/最小化不停 `musicTick` 与推送、不挂起面板 WebView2 回滚）、`battery_mode`（`saver` 默认=系统省电模式开启时暂停 / `battery`=用电池即暂停 / `off`=关闭；非法值 warn 回 fallback `saver`）；对应 CLI 调试开关 `--simulate-power <saver|battery|ac>` 与 `--test-surface`（无 `Progman` 隔离桌面下保活测试表面）。以及 **M40 任务栏透明与桌面图标整理八键**：`taskbar_mode`（`off` 默认/`clear`/`blur`/`acrylic`）、`taskbar_dynamic`（默认 1，开始菜单或最大化覆盖≥92% 时动态避让）、`taskbar_max_mode`（`acrylic` 默认/`default`/`keep`）、`taskbar_tint`（`off` 默认/`mood`/`wallpaper`）、`desktop_dblclick_hide`（默认 0，双击桌面空白显隐图标）、`desktop_icons_hotkey`（默认 `off`，全局显隐组合键）、`icon_layout_auto_restore`（默认 0，显示器/分辨率变化自动恢复快照）、`desktop_icons_restore_on_exit`（默认 1，退出恢复图标可见）；快照懒创建于 `data\icon-layouts.json`（不存快照不建文件）；CLI `--no-taskbar`（硬关任务栏样式）与 `--m40-selftest`（单实例 Mutex 前自测）。另注意旧详细开关说明如：`lyric_topmost`（M30 置顶歌词层，面板/托盘开关写它，`--no-lyric-topmost` 只关本次运行不写 ini）、`llm_timeout`（秒，M31 起默认 300、边车钳 5..600；超时不自动换模型重试，文案会建议调大它或换更快的模型；**H27 起 chat 走 node:http/https，这个值真管全程**——不再有 undici 隐式 300s headersTimeout 抢先掐断，600 能用满）、**`clock_hz`**（M25 时钟消息频率，默认 **30**，**白名单 25/30/50/60**，非法值记一条 warn 回落 30；改频不重建壁纸表面、不断音乐；注意与 `fps` 是两回事——`fps` 是页面渲染帧率）、**`music_tick_ms`**（M25 面板位置推送间隔，默认 **250**，clamp **100..1000**；面板视觉流畅由页面 rAF 插值达成，与它解耦）。**这两个键 ini-only：设置页不暴露、无 CLI 覆盖**（M25 定稿 §8.2/§8.8，高级调参项），要改就改 ini；回滚旧行为 = `clock_hz=25` + `music_tick_ms=1000`。另注意 H24：`music_tick_ms` 走 DispatcherTimer，100ms 端在 Win11 24H2 上被量化到 109.4ms；时钟侧（`clock_hz`）已用高分辨率 waitable timer 绕开量化。**M22 音频反应两键**：**`audio_reactive`**（默认 1=开；`=0` 软关——不请求分析、时钟照发但帧帧 `audioPending:true`，页面退词时间节拍层；边车与内核都读它）、**`audio_analyse_limit`**（秒，默认 480=只分析前 8 分钟，0=整首；超出部分按最后一帧 + 节拍层）。命令行 **`--no-audio`** 是硬关：不请求、不下发任何音频字段、**连节拍层也不开**，时钟门退回 M22 之前「仅歌词」，并透传给边车——与 `audio_reactive=0` 行为不同（验收 K4 实证：硬关订阅页 0 帧时钟 vs 软关 630 帧 audioPending）。音频分析需要 ffmpeg（`ffmpeg_path`），没有只记 `audio: no ffmpeg, beat layer only`，不报错。**M23 自动风格一键**：**`auto_style`**（默认 1=开；`=0` 整块关掉自动风格——分析照常、M22 音频字段不受影响，但 GET analysis 不带 `autoStyle`、内核不挑候选、tick 不发 `styleIntensity`、条目 `audioReactive` 不写，即回 M23 之前行为；v1 未定开关，按项目「能整块关掉」纪律新增）。**M24 提示词版本一键**：**`llm_prompt`**（默认空=用外置模板 `assets\prompts\lyric-animation.md`，当前 `version: animation-v3`——M29 收尾第四步起加「长度预算」段：整份脚本目标 ≤12000 字符、硬上限 16000，段落差异参数化复用、契约优先于长度、绝不中途截断；**`=animation-v2` 回退归档旧模板** `assets\prompts\lyric-animation-v2.md`（旧版原样归档，版本头与请求一致才认，读不到落回外置默认）；**`=animation-v1` 回内置旧提示词**——回滚开关，老行为原样，含 25 Hz 老口径；内核读它放进生成请求，边车照办并记 `llm: prompt builtin`）。改外置 md 就改提示词（按 mtime 重读，不用重启、不用改代码）；库条目 `prompt=` 记录实际用的版本。**M29 两段式一键**：**`llm_mood_pass`**（默认 1=开；**`=0` 回单段生成**——只发一次请求，M24 行为原样，库条目不带画像）。开着时：生成前先问边车 `POST /v1/llm/mood` 要 Pass 1 情绪画像（`max_tokens=2000`，H26 起；坏 JSON/上游错退启发式 `mood: fallback heuristic`，不重试），画像随库条目落定（`mood`+`moodAt`，可显示/可手改/可重新分析）；**同一首歌再生成默认复用画像**（`mood: reuse cached profile`，只发 Pass 2），面板「重新分析情绪」按钮才重跑 Pass 1（手动动作，不受本开关限制）。画像只是元数据，不参与匹配/去重/D11 优先级。**Pass 2 带画像写渲染器属 C2**（本轮 Pass 2 仍走 M24 提示词，不注入画像）。开关名以 v1 §6.6 原文核实（工具输出脱敏成占位符，代码/文档写真名）。**M34 动效一键**：**`ui_motion`**（默认 1=开；**`=0` 暂停装饰动效**——标题栏「暂停动画/播放动画」按钮写它，所有视图可见，重启记得）。与 `audio_reactive` **是两个开关**：后者关整条音频反应链（分析/频段/节拍层），前者只停装饰动效（桌面歌词层粒子柱/呼吸/beat 击打/光晕脉冲、面板位移类动画与播放条 rAF 插值、**WPF 图片壁纸慢推与渐变壁纸呼吸**——扩围已批准，见 §5 第 9 项），音乐播放、歌词文字与已唱高亮照常。内核 `Engine.SetUiMotion` 写 ini + 扇出表面/置顶层/面板，渲染器经 `penguin-clock` 的可选 `motion` 字段收到（不重建表面、不断音乐）；系统「减弱动态效果」（`prefers-reduced-motion`，WPF 侧同一 OS 设置是 `SystemParameters.ClientAreaAnimation`）是另一条轴，**任何一条说停就停**，按钮不能覆盖系统减弱。色彩/边框/opacity 过渡永远保留；停时元素停在终态（全不透明）。**视频/网页内容本身不门**（内容非装饰）。命令行参数见 `README.md` 的表格（截图/自测类参数是测试的唯一入口）。

### 6.4 验证

```bat
:: 纯逻辑单测（48 项，秒级；M22 C1 起 39 旧 + 9 音频）
node --test core/test/

:: 端到端（真程序 + 真边车 + 截图），M32 起脚本在仓库 tests/，先 build.cmd 再跑：
node tests/m22/run.mjs          :: M22 C1 边车音频分析+缓存（本地合成音轨，不起 GUI，约 30 秒）
node tests/m22/run-c2.mjs       :: M22 C2+像素（真 exe 十跑，约 5.5 分钟，不打网络音源；最终 61/61）
node tests/m22/run-c3.mjs       :: M22 C3 渲染器四档降级沙盒（headless Edge，约 1 分钟；40/40）
node tests/m25/run.mjs          :: M25 下发频率 + 播放条（要音源脚本 + 网络，约 6 分钟；最终 57/57，F CPU 增量 1 SKIP）
node tests/m31/run.mjs          :: Magpie 原生适配（假接口 + GUI 三跑 + 真网关 smoke；GUI 要网络取词，约 7 分钟含 300 秒真超时）
node tests/m16b/run.mjs         :: AI 服务商/密钥（自包含：假 OpenAI 接口，不依赖音乐/网络/音源脚本）
node tests/m28/run.mjs          :: 视频两条解码路（需 ffmpeg，fixture 缺了自动现造）
node tests/m26/run.mjs          :: 设置页与右侧预览（需使用者自备音源脚本）
node tests/m10/run.mjs          :: 音源脚本 + 歌词渲染器（需使用者自备音源脚本）
node tests/m30/run.mjs --dry    :: 歌词置顶静态自检（完整跑需音源脚本 + 网络 + ffmpeg + 约 5 分钟无人抢前台的桌面）
node tests/m39/run.mjs --dry    :: M39 性能优化专项静态定档（真实运行去掉 --dry）
node tests/m40/run.mjs --dry    :: M40 任务栏与桌面图标静态定档（真实运行去掉 --dry，含 --m40-selftest 与 Edge CDP）
```

各套前置条件、8 个环境变量覆盖表（`PENGUIN_DEPLOY`/`PENGUIN_FFMPEG`/`PENGUIN_NODE`/`PENGUIN_CSC`/`PENGUIN_MEDIA_TEST`/`PENGUIN_BIG_VIDEO`/`PENGUIN_LX_SOURCE`/`PENGUIN_LLM_BAK`）与 fixture 现造方法，全在 **`tests/README.md`**。历史原件仍在 `E:/tools/media-test/`（回退底牌，清理待定），未入库套件（m17 自检等）从那儿跑。

跑之前：`tasklist /FI "IMAGENAME eq penguin-wall.exe"` 确认没有实例在跑；`data\penguin-wall.ini.bak-*` 是否要先挪走（见 H16；`tests/lib/ini.mjs` 的 `shieldDataBaks()` 已做这层防护）；跑完确认 `lx\`、`lyric\`、`data\` 没有测试残留、`llm-keys.dat` 字节数与跑前一致（见 H15）。

### 6.5 发布

`git push` 后打一个包（`E:/tools/media-test/release/` 里有脚本与下载页模板）：
`bin\` 里的 `penguin-wall.exe` + dll + `ui\` + `core\` + `assets\` + `docs\` + `wallpapers\` + `README.md`。
`data\`、`lx\`、`lyric\`、`penguin-wall.ini` **不打包**（用户自己的东西；`ini` 里可能有个人路径）。

---

## 7. 约束清单（请勿推翻）

1. **C# 5 语法**，不要引入 SDK 依赖（D2）。
2. **不需要 npm install**：边车只用 node 内置模块（`node:sqlite` 就是为此）。
3. **数据全在 exe 旁边**，不写 `%LOCALAPPDATA%`。
4. **不读 LX 的 `user_api.json`**，只认 `lx\*.js`。
5. **永不删用户的文件**：停用是改名、移除是挪进 `removed\`。
6. **不打印、不提交、不贴日志里任何密钥**；`data\penguin-wall.ini.bak-*` 里有明文 `llm_key`。
7. **画面在图标下面**是产品语义，置顶只用于歌词覆盖层这种明确开关的东西。
8. **每次只动一个模块、单独 commit、单独验收**（M0–M26 都是这么过来的）。验收证据要能被人复核：断言数 / 日志行 / 截图路径 / 单测数写进 commit 消息（也写进 `PLAN.md` 的模块行），提交前把相关 mNN 与 `node --test core/test/` 跑一遍，**没跑过的不要写成"已验证"**。
9. **🚨 无盾不起 exe（H31，2026-11-23 事故后第一条铁律）**：任何情况下不得在未挂 ini 盾（`tests/lib/ini.mjs` `shieldIni()` 挪盘版）的情况下启动部署副本 `E:\penguin-wall2\penguin-wall.exe`——哪怕只是「起来看一眼」「核单实例互斥」。程序退出时会把窗口/当前壁纸等界面状态写回 exe 旁的真 ini，无盾启动 = 改写用户配置（事故实证见 §4.4 H31）。**核互斥用 `tasklist`，不许用启动程序的方式核。**
10. **浏览器支持策略（2026-11-22 拍板，M34/M35 起生效）**：面板运行时锁定 **WebView2 Chromium 157**（实测 `157.0.4341.60`）。**允许 Newly available / Limited availability 特性，不引入任何 polyfill、不为老浏览器写兜底分支**；已确认可用 `appearance: base-select`（135+）、`::picker(select)`、popover、anchor positioning（157+）、`@starting-style`、`transition-behavior: allow-discrete`。**仍须特性检测**（如 `CSS.supports("appearance","base-select")`）以便运行时降级时优雅退化不报错。动 HTML/CSS/客户端 JS 前**先跑 `modern-web-guidance`**，别凭训练记忆写——它已推翻过「自建 combobox」与「一刀切关动画」两个错误方案。设计纪律与验收判据见 `docs/upgrade-plan.md` §4。
