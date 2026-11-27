# 企鹅壁纸 2 · 升级规划 v3.18（2026-11-25 补记：**M35 ✅ 已交付**——token 层 + `ui_theme` 开关真实现（v2 缺省 / v1 回旧皮），结构/文案/DOM 全未动；`tests/m35` 78/78，回归 m18 83/83、m26 58/58、m20 41/41、core 123/123；剩 **0.2 天＝删旧皮（带用户目检门禁）**。历史：v3.17（2026-11-25 补记：**M20 ✅ 已交付**——本次 `M20:` 提交：新 `src/LayerPreview.cs` 隐藏 WebView2 + 沙盒页 + CDP 顶层页截图 → `lyric\thumbs\<id>.png`，按真实文件 sha256 失效、失败显式（日志+徽标+详情文案，不留半截图）、索引自愈（丢图补拍/条目没了清图）、不阻塞主流程（async 排队 + ini `lyric_thumbs=0` 回滚）；面板行头像位放画面、详情放预览图。**根因修复 H33**：真 WebView2 的 chrome.webview 是只读访问器，沙盒桩赋值被静默吞掉 → 注入 defineProperty 可写化（沙盒文件零改动）。验收 `tests/m20/run.mjs` **ALL PASS 41/41**（零真 LLM；首次 PNG 119490B/600x339 粉标记 4.218%、幂等零 capturing、手改重拍整帧差 8.79%、删图 10s 复扫补拍、补拍窗 tick maxGap=315ms）；回归 core **123/123**、m18 **82/82**；现场 keys 284→284、ini 396B a50fb66e 逐字节、9 表 26 首、lyric 4 份原位、无残留。**天数重算：M20 已发生 → 剩 M35 1.5–2 + 删旧皮 0.2 = 1.7–2.2 天**；剩余顺序 **M35 →（用户目检认可 v2 后）删旧皮**。历史：v3.16（2026-11-24 23:0x 补记：**M29 ✅ 已交付**——李先生目检两份留档产物后原话「我觉得可以了」，2 首口径主观记录完成，验收最后一条达成；剩余顺序 M20 → M35 → 删旧皮，剩 2.7–3.2 天。历史：v3.15（2026-11-24 深夜补记：**M29 收尾第七步——技术判据全部达成**（真套件 36/37，像素两首 34.17×/6.11×、H1 L1=1.822、H2 色相 169.4°、H3 arousal 差 0.51），唯一 FAIL 查明为判据只认 hex 的口径缺口、已修准并用留档产物零 token 离线复核 9/9；**M29 仍 🚧 只差「2 首主观记录」这条人工判据**。历史：v3.14（2026-11-24 深夜补记：**M29 收尾第六步——截图测量路径定性为产品 bug 并修（H32：CLI 自动播放从不走 SyncLyricLibrary），新零 token 入口 tests/m29/shot-path.mjs 23/23；像素 h/j 与 H1 需新预算 4 发重生成才能验，M29 仍 🚧**。第五步：**真生成首次成功**（燃 13.0KB/98.7s、悲 11.7KB/113.6s，落库全过、H2 色相与 H3 arousal 首次达成），**但截图跑没用绑定档致像素判据测量失真**，产物未留档已修工装；M29 仍 🚧。历史：v3.12（2026-11-24 晚补记：**M29 第四步补修——token 额度两处提档（llm_tokens 32000 / MOOD_MAX_TOKENS 8000）+ 断言随定档对齐**，回归全绿；M29 仍 🚧 剩真生成复跑。历史：v3.11（2026-11-24 补记：**M29 收尾第四步（换 flash 模型 + 提示词长度约束）已跑：600s 时间瓶颈被换模型解决（~74s vs >600s），新瓶颈是该上游 max_tokens 记 reasoning+正文合计——默认思考吃光 16000 额度 → 502 空回复仍无产物；余量 1 发定性 32000 档已验「flash+v3」68.5s 产出 8423 chars 完整合格脚本，M29 仍 🚧**——本次 `M29:` 提交：GET /models 核对真实 id `bailian-token-plan/deepseek-v4.1-flash-1017`（裸 id `deepseek-v4.1-flash-1017` 不在列表，provider 前缀是网关口径，与 §0.4 记录一致；先验证再花钱，run-real preflight 加 id 硬闸）；提示词 **animation-v3** 加「长度预算」段（整份脚本目标 ≤12000 字符/硬上限 16000、段落差异参数化复用、契约优先于长度、绝不中途截断），**硬契约一条未丢**（帧率预算/bands/主色≤2/四标记/占位符/palette 限定，core 新单测逐项断言），MOOD_SYSTEM 配色分离（第二步）未碰不退回；旧版原样归档 `assets/prompts/lyric-animation-v2.md`，`core/llm.mjs readArchivedPrompt` 支持 ini `llm_prompt=animation-v2` 回退（版本头一致才认、未知版本老行为不变、v1 回内置不变），单测 +4=**123/123**；run-real 4 发（step4 账 cap=5，李先生已批 4+1）：Pass 2 两发 73.6s/74.6s 跑完 16000 额度但 **HTTP 502 空回复**（网关原话「the whole output spent on reasoning … raise max_tokens … or ask for less reasoning」——**该上游 max_tokens 记 reasoning+正文合计，H26「记正文、reasoning 另计」口径不适用**，HANDOFF §4.5 第 17 条新坑），Pass 1 2000 档同病（燃 502 退启发式 label=甜 / 悲 finish=length reasoning 1846+正文 154 截断退启发式 label=静）；真套件 **16/23**，像素/落库/H1/H2/H3 未达成，「5 首主观」实际 0 首；余量 1 发改作定性（如实登记，总账 5/5 不扩）：`tests/m29/step4-diag.mjs` 直连单发 max_tokens=32000（不经边车 generate 避免质量重试突破上限）——**HTTP 200 / 68.5s / finish=stop / 8423 chars**（reasoning 13207+正文 3141=16348，语法 ok 零 warning、四标记/MOOD 头/palette 3 色/6 强度值全命中）：**修法①（llm_tokens=32000，ini 可配无需改产品代码）对 Pass 2 成立**；Pass 1 需 MOOD_MAX_TOKENS 提档（产品常量待批）或边车发 reasoning 降档（网关 supported_parameters 含 reasoning、levels 含 none/low，形状先核实）。回归逐个真跑：core **123/123**（+4）、m29 **69/69**、m24 **64/64**（v3 口径同步）、m19 **49/49**、m31 **48/48**、wait-window **16/16**；m22 渲染零改动按条件不跑。现场 keys 284→284、ini 396B sha a50fb66e 逐字节、llm.json 506B 双档案（用户配置零触碰）、9 表 26 首（readOnly）、lyric 6 份原位、无残留；全程无盾不起 exe（H31）。**天数重算：第四步已发生 → 剩 M20 1 + M35 1.5–2 + 删旧皮 0.2 = 2.7–3.2 天（M29 仍 🚧，收尾第五步估 0.5 天未计入，需批准+新预算，计入则 3.2–3.7 天）**。历史补记：v3.10（2026-11-24）**M29 收尾第三步（截断证实并修 + 内核等待窗×尝试数 + m31 回归定性修复）已跑，run-real 两首 Pass 2 撞 600s 时间上限，M29 仍 🚧**——该轮 `M29:` 提交：Pass 2 diag 证实 `finish=length` 正文 8002 恰好撞 8000 上限（completion 32304=reasoning 24302+正文 8002，与 H26 同类），**maxTokens 8000→16000 两处同步**（`core/llm.mjs` + `MainWindow` ini 默认，钳制 256..32000 不动）；内核等待窗改 **sidecarMs×最坏尝试数+60s 宽限**（mood 1/animation 2/retry+别的模型 4），`wait-window.mjs` **16/16**（150.2s 质量重试真跑，旧窗必死场景）；**m31 中跑 45/48 定性 (a) 测试侧**（内核 300s 已 SendState 超时文案，隐藏页链式计时器 ~5 分钟节流致驱动漏捕）→ 驱动双通道修（MutationObserver+心跳，**产品判据一字未动**）复跑 **48/48**；**run-real 4 发验证 16/23**：两首 Pass 1 合格（燃 35.1s/怅 39.4s finish=stop），两首 Pass 2 恰好 600.05s/600.07s 撞 `llm_timeout` 600s 钳制上限——token 截断修掉但完整输出（>8000 正文 token）时间 >600s，**新瓶颈时间上限**（HANDOFF §4.5 第 16 条，产品决策待批：提示词紧凑化/更快模型/提钳制），无产物落库，像素/落库/H1 未跑到，H2/H3 缺数据 FAIL（Pass 1 色相分离仍起效 [0]173.2°/[1]168.6°/[2]179.1° 参考手算；arousal 差 0.36<0.4 连续两轮），**预算 6/6 用尽**（定性 2+验证 4，重试 0），「5 首主观」实际 0 首；回归 core **119/119**、m29 **69/69**、m19 **49/49**、m24 **64/64**、m31 **48/48**、wait-window **16/16**；现场 keys 284→284、ini 396B a50fb66e 逐字节、9 表 26 首、lyric 原位、无残留；天数重算剩 **2.7–3.2 天**（收尾第四步估 0.5 天未计入，需批准+新预算）。历史补记：v3.9（2026-11-23 补记：**M29 收尾第二步（真生成 4 发复跑 + 色相提示词）已跑，M29 仍 🚧**——本次 `M29:` 提交：Pass 1 `MOOD_SYSTEM` 加「配色分离」硬约束（主色 palette[0] 色相按 arousal/valence 落情绪区：arousal≥0.6 暖区 H∈[0,60] S≥0.55 / arousal≤0.4 冷区 H∈[180,270] S≤0.60 / 中间按 valence 分暖粉 [300,360] 灰绿 [90,180]；强调色 [1] 与主色环形差 ≥90°；点缀近白/近黑；禁「深蓝底+暖金」万能模板；basis 写明主色色相度数；示例 JSON 换合规暖主色样例），**判据 ≥60° 一字未动**；真模型两首 palette 色相差 **[0]175.0°/[1]171.8°/[2]176.9° 全 ≥60°**（上轮 [0]0.5°/[1]7.9°，两首 basis 自述分区规则——提示词起效有直接证据）；**H27 修复在真生成上成立**（Pass 2 首发燃 299.5s / 悲 536.7s 都拿到完整响应，不再 ~302s 死于 undici）；**但 Pass 2 三次输出（22107/23037/22209 chars）全「Unexpected end of input」无合格产物**——疑似 max_tokens=8000 正文截断（Pass 2 无 finish_reason 诊断日志，定性证据不足不猜死，HANDOFF §4.5 第 13 条），悲质量重试另撞内核 660s 等待窗（llm_timeout 600+60s 宽限，边车没崩是内核先放弃，§4.5 第 14 条）；真套件 **13/22（9 FAIL）**：计划 4 发实际 6 发（产品 M24 质量重试自动逼出 2 发，B2/G-b 抓住如实报），主副歌像素/截图跑/落库断言因无产物没跑到，H1 缺截图、H2（新增落库画像色相执行断言）缺画像；**arousal 差 0.36<0.4 本轮未达成**（上轮 0.46，模型逐轮波动，判据不动）；「5 首主观」计划 2 首实际 0 首完成。回归逐个真跑：core **115/115**（+1 配色分离提示词断言）、m29 假模型 **69/69**、m19 **49/49**、m24 **64/64**；m22 渲染相关零改动按条件不跑，其余留收尾。现场：keys 284→284、ini **396B sha `a50fb66ebfc9…`** before/after 逐字节（**H31 新基线**）、llm.json 506B 双档案、9 表 26 首（readOnly）、lyric 6 份原位、manifest 空、本地备份无遗留、无残留进程。**H31 新铁律（2026-11-23 事故）：任何情况下不得在未挂 ini 盾的情况下启动部署副本，核互斥用 tasklist**（HANDOFF §4.4 H31 + §7 第 9 条、tests/README 红线）。§2.9 加收尾第二步进展（**仍不标 ✅**）、§0.1/§0.2 M29 行更新、§3 同步；**天数重算：M29 收尾第二步已发生 → 剩 M20 1 + M35 1.5–2 + 删旧皮 0.2 = 2.7–3.2 天**（下限 1+1.5+0.2=2.7、上限 1+2+0.2=3.2；**M29 仍 🚧，收尾第三步〔Pass 2 截断定性/修 + 等待窗 + 再复跑〕估 0.5 天未计入，需用户批准预算，计入则 3.2–3.7 天**）；剩余顺序 **M29 收尾第三步 → M20 → M35**。历史：v3.8（2026-11-23 补记：**M34 模型选择器原生化 + 动效无障碍已交付**（本次 `M34:` 提交，§2.13 标 ✅）——范围 A：模型格换原生 `<select>` + `appearance:base-select`（select 与 `::picker(select)` 双 opt-in、`button>selectedcontent` 触发器按 `CSS.supports` 每次渲染时读、选项永远来自完整 models 列表与当前值无关【Bug1 结构性绝迹】、当前值不在列表防御补一条、空值 disabled 占位、label[for]/name、`ui/llm-models.js` 退役删除零引用、小字恒「共 N 个模型」）；范围 B：标题栏可见「暂停动画/播放动画」按钮（所有视图，刻意不加 aria-pressed）+ ini `ui_motion`（默认 1，与 audio_reactive 分开）三路分发（表面/置顶层/面板），面板位移类动画默认静态 opt-in（`@media(no-preference)` + `:root:not(.motion-off)` 门，无事后 animation:none/全局 0.01ms），色彩/边框/opacity 过渡保留，动效停时 rAF 插值不开、位置退 tick 级；canvas 渲染器 `motionOn()` 每帧实时读两条轴（时钟 motion 字段 && !prefers-reduced-motion），停终态全不透明，ack/audio() 加 motion/renderPulse 只加不改，内核两处 PostClock 带 motion、drift 可选追加 motion=；**✅ 扩围已批准**：WPF 图片慢推/渐变呼吸也挂 `ui_motion && SystemParameters.ClientAreaAnimation` 门（同一 OS 设置）——**按钮写「暂停动画」却不管壁纸慢推就是假承诺**；视频/网页内容不门（内容非装饰）。验收 `tests/m34/run.mjs` **ALL PASS 87/87**（S19+D40+R19+Z9：CDP 可信按键 picker/键盘选择/typeahead、两条减弱轴独立生效、CSS.supports stub 退化不报错、rAF 门控、对比度/目标尺寸/焦点环、渲染器终态像素、真程序 drift motion=1→0→1→0 与重启持久化 0→1）；**判据变更登记**（m33 纯函数 7 条 + 搜索词 2 条退役、「选中后仍全部/直接换/共 N」改写等价强度【模型 option 恒 6，空值另带占位】、原生化新契约新增、llm.test 2 条退役 106→104、七套驱动 setInput 适配【m19/m29/m31 未真验归收尾】）见 `tests/README.md`；回归与现场数字见 §3 当前进展。§0.1 加行、§0.2 M34 两行删/改、§2.13 标 ✅；**天数重算：M34 已发生 → 剩 3.2–4.2 天**（3.7−0.5=3.2、5.2−1=4.2）；剩余顺序 **M29 收尾 → M20 → M35**。历史：v3.7（2026-11-22 补记：**M34 模型选择器原生化 + 动效无障碍**、**M35 UI 视觉语言与控件层重做**两个新模块立项（用户逐项拷问 18 项决策定稿，见 §2.13 / §2.14 / §4）；**浏览器支持策略锁定 WebView2 Chromium 157、不引入任何 polyfill**；剩余顺序 M34 → M29 收尾 → M20 → M35【M34 已于 v3.8 交付】。历史：v3.6（2026-11-22 补记：**M29 C1+C2 代码已交付，真生成验收被 H27 阻塞，未标 ✅**——本次 `M29:` C2 收尾提交（Pass 2 画像注入 `moodUsable`/`moodPromptBlock`：画像 JSON 原样 + 「已确认的情绪设定，必须遵守」+ v1 五条要求 + `// MOOD:` 头要求进 user message；外置模板「情绪画像（Pass 2，可选）」段 + 六行「情绪 → 视觉」对照表；`BeginAnimation` 带 `_pendingMood`、`GenerateFile` 补 `entry.Style`；驱动 `m29-real-drive.js`/`m29-seek.js` 补齐入库，tests/README「补齐前跑不完整」警示已除；沙箱 ini `llm_timeout=600` + 跑窗 1400s）。假模型轮 **69/69** + core 单测 **106/106**；**真生成 4 发实测（预算恰好用尽）**：Pass 1 两发 `finish=stop source=pass1`（燃 63.2s label=燃 arousal=0.72 / 怅 35.9s label=怅 arousal=0.26，arousal 差 0.46>0.4 真模型数字），**Pass 2 两发 ~302s 死于 `Headers Timeout Error`，无产物**——根因 **H27**：Node fetch（undici）headersTimeout 默认 300s 先于 AbortSignal（=llm_timeout=600）触发，网关非流式响应头等模型写完才发，M31 上限 300→600 对 >300s 非流式是死代码（HANDOFF §4.4 H27 / §4.5 第 12 条，本轮未修，修法 + 复跑 4 发预算归下一轮需用户批准）；**主副歌像素/跨首截图色相/产物落库断言未跑到，不写已验证**；套件 15/21（6 FAIL 含 Z8 测试口径误报：程序自有 lx `.cache` mtime 刷新、sha 与源一致，Z8 已修排除 .cache + 缓存副本逐字节断言）；跨首 palette 色相差画像层实测 [0] 0.5°/[1] 7.9°/[2] 179.6°（真模型两首都选深蓝+暖金，如实记）；2 首口径：只计划 2 首（token/时间成本用户已知情）、因 H27 实际 0 首完成完整生成。现场 keys 284→284、llm.json/ini/core.db* 逐字节、9 张表、lyric\ 6 份逐 sha256 原位零污染、无残留进程。§2.9 加 C2 进展（**不标 ✅**）；§0.1 加行、§0.2 M29 行改剩 H27 收尾；天数重算：剩 **M29 收尾估 0.5–1 + M20 1 = 1.5–2 天**。历史补记：v3.5（2026-11-22）：**M29 C1 已交付**——该轮 `M29:` C1 提交（Pass 1 画像 + 库字段 + 面板三件事 + `llm_mood_pass` 开关；新 `core/mood.mjs` 出 `{label,valence,arousal,palette[3],sections[{name,start,end,intensity}],motifs[]}`，坏 JSON/上游错退启发式 `mood: fallback heuristic` 不重试不烧 token，没音频按歌词估并写明依据、有音频用 M22 真摘要不编数字；画像进 `library.json` 条目可显示/可手改/可重新分析；`llm_mood_pass=0` 回单段只发一次请求；**Pass 2 带画像生成与真生成验收属 C2，本轮未做**）。验收 `tests/m29/run.mjs` **ALL PASS 56/56**（S8+B20+R19+Z9，假 OpenAI + 沙箱真边车 + 真 exe GUI 六跑，零 token；日志 `tests/m29/out/acceptance-run-m29-c1.log`）；回归本轮真跑单测 **94/94**（+25 mood）、m16b **43/43**、m24 **64/64**，**其余按约定留 M24→M29→M20 收尾统一跑**；llm-keys.dat 284→284、用户 llm.json（active=magpie 双档案）/ini/core.db* 逐字节原样、lyric\ 6 份原位、无残留进程。§2.9 加 C1 进展（**不标 ✅**）；完整交付记录与天数重算留 C2。历史补记：v3.4（2026-11-22）：**M24 已交付**——本次 `M24:` 提交（提示词外置 + 失败重试：新 `assets/prompts/lyric-animation.md`（`version: animation-v2`，八段结构照 v1 §6.1，性能预算 30fps/常驻/多屏/125% 缩放/rAF 每帧≤2ms/局部清屏/文字宽度缓存/禁整屏 shadowBlur，音频六字段说明 + 硬性降级要求 + 输出格式与契约）；`core/llm.mjs` 按 mtime 读模板、读不到回内置 v1（SYSTEM 原样老行为不变），日志 `llm: prompt <version|builtin>`；`{{clockHz}}`/`{{hasAudio}}`/`{{audioSummary}}` 渲染真值——内核生成请求传实际 `ClockHz`+`trackKey`+ini `llm_prompt`，音频摘要从 M22 分析缓存取（BPM/约 2Hz≤100 点包络/节拍密度/段落，≤2KB），没就绪不编数字；**语法错或契约缺≥2 标记自动重试一次**（同一提示词 + 「上次的问题：…」，最多一次，第二次仍失败才失败，质量失败不换模型）；ini `llm_prompt=animation-v1` 回滚、库条目 `prompt=` 记实际版本；**M25 起的 L27「每 25 Hz」口径债务已还**（30/60 两档注入真值，内置 v1 老口径作回滚基线保留）。验收 `tests/m24/run.mjs` **ALL PASS 64/64**（S14+B27+R14+Z9，假 OpenAI + 沙箱真边车 + 真 exe GUI 四跑，零 token；日志 `tests/m24/out/acceptance-run-m24.log`）；回归本轮真跑：单测 **69/69**、m16b **43/43**、m14 26/26、m19 49/49、lib 自测 27/27 见 `tests/README.md` M24 轮表，**其余套件按约定留到 M24→M29→M20 收尾统一跑**（用户已同意的测试口径：每模块单独 commit + 自己的验收 + 只跑直接受影响的回归）。收尾修两个测试工具 latent bug（Windows 隐藏文件坑，产品无关）：`shieldLlm.restore` writeFileSync('w') 对 Hidden 密钥库吃 TRUNCATE_EXISTING EPERM → 先删再写 + attrib +H；`restore-llm-key.mjs` copyFileSync 覆盖隐藏残留同坑 → 先删再拷。现场：llm-keys.dat 284→284、用户 llm.json（active=magpie 双档案）/ini/core.db* 逐字节原样、既有表 schema 不变、audio_analysis 行数 1→1、lyric\ 6 份文件原位、无残留进程。**M24 工期已发生，从剩余中去掉**；剩余顺序 **M29 → M20**，必做合计 **3–4 天**（§3 已重算：M29 2–3 + M20 1）。历史补记：v3.3（2026-11-21）：**M23 已交付 + M23/M20 转必做**（用户「可选我要全做了」）——本次 `M23:` 提交（分析驱动自动风格：边车 `core/autostyle.mjs` 纯函数——**lively=bpm≥128 且 energy≥110；calm=(0<bpm<90) 或 energy<55；其余 steady**；基础强度 0.6/1.0/1.3，**亮度≥0.40 +0.1、<0.20 −0.1，钳 [0.5,1.4]**；**门限是本轮决策**，v1 §5.10 只给方向，锚 v1 自己的 60/140 BPM fixture；亮度照 v1 §6.6「8 段里高频 3 段的能量占比」，bpm=0 不猜 lively；ini **`auto_style`** 默认开，GET analysis 就绪附 `autoStyle`（只加不改）；内核 `Audio.cs` `AudioStyle`/`AnalysisReady`/`SetStyleApplied`——**`styleIntensity` 只在决定真被应用时发**（bound/title 永不发），`LyricLibrary.cs` `StyleTier`（文件头 `tier=`）/`AudioReactive` + `FindAutoStyleCandidate`（排除有绑定条目），`MainWindow.TryAutoStyle` 先挡 bound/title 才挑候选；渲染器/模板读强度（钳 0.5..1.4、pending 重置 1），面板详情「风格档/音频强度」+ own bar「自动风格」徽标，教程补字段）。验收 `tests/m23/run.mjs` **ALL PASS 60/60**（S 静态 8 + B 真边车 7 + R 真程序 37 + Z 现场 8）：三条合成轨落三档（bpm 138/energy 211/brightness 0.431→lively 1.4；energy 39.6→calm 0.5；bpm 112/energy 155.5→steady 1.0）、**优先级保护专门断言**（bound/title siSeen=0 + skipped 日志 + 有绑定条目不当候选）、auto_style=0 回旧行为、老渲染器零报错、--no-audio 连分析都没有。收尾修三处：沙箱陈旧 conn（强杀留尸→读死端口→fetch failed，不是端口/token；stdin EOF 机制探针实证）、内核强度泄漏（SetStyleApplied 门，R3 抓住）、套件注入时序（驱动注入后自己放歌）。回归逐个真跑：单测 **69/69**（+21）、m16b **43/43**、m28 **42/42**、m33 **27/27**、m25 **57/57，1 SKIP**（第一遍 54/57、第二遍 55/57 死时间伪影，第三遍全绿，证据 `tests/m22/out/m25-a7-deadtime-evidence.txt`，判据未改）、m22 C1/C2/C3 **39/61/40**；`llm-keys.dat` 284→284、用户 `llm.json`（active=magpie 双档案）/ini 逐字节原样、core.db 既有 8 张表完好、lyric\ 6 份 AI 动画原位、无残留进程。**未跑项**：CPU 增量 <5%、真网络歌曲长时听感、多屏。**全部必做 M23 1 + M24 1 + M29 2–3 + M20 1 = 5–6 天，M23 做完剩 4–5 天**（§3 已重算）。历史补记：v3.2（2026-11-21）**M22 已交付**——三个 commit：**C1 `542bda0`**（7 文件 +1075/−7，边车分析与缓存：`core/audio.mjs` ffmpeg 解成 **8kHz 单声道** → 8 段 biquad 带通 **60Hz–4kHz（按 8kHz 的 Nyquist 收口**，v1 §5.3 的 16kHz 顶与 §2.4 的 8kHz 冲突按 §2.4 定稿处理并在 commit 注明）RMS→dB→0–255 + 全带 energy + beat（低频超前 0.5s 均值 1.35 倍且距上次 ≥120ms）+ BPM，**每帧 10 字节 `[8 bands, energy, beat]`** 落 `core.db` 的 `audio_analysis` 表（v1 schema + fps/file_sha256/file_mtime/bpm 加列，懒建表），**缓存行 fps ≠ clock_hz 即作废重析**、本地文件指纹不符重析、`audio_analyse_limit=480` 限前 8 分钟；路由 `POST /v1/audio/analyse`、`GET /v1/audio/analysis`；开关 ini `audio_reactive` / `--no-audio`，降级链每步日志）、**C2 `dc539cd`**（13 文件 +1325/−17，内核同频分发：`src/Audio.cs` Request 带 fps=Engine.ClockHz、**FrameAt 用缓存行自己的 fps**（seek 换索引、暂停发同一帧、超跨度按最后一帧）、**AddFields 桌面层/置顶层/面板 tick 三处同源**、SetClockHz 改频触发重析（过渡期旧行按自己的 fps 服务）、SetClock 门改「**歌词开 OR 页面订阅音频**」（`window.penguin.enableAudio()`）、`penguin-clock`/`musicTick` 搭车 `bands[8]/energy/beat/audioIndex` 或 `audioPending:true`、`--no-audio` 透传边车硬关（连节拍层也不开）vs `audio_reactive=0` 软关（时钟照发帧帧 pending）；**契约 `penguin.lyric/1` 不升版本**）、**C3 本次 `M22:` 提交**（渲染器用上音频 + 像素判据 + 文档口径：内置/模板照 **v1 §5.6 映射**——energy→呼吸/缩放 2.2%/1.6%（沿用 M21 门限）、bands→底部 8 粒子柱高度/色相（190°+16°×i，裸 fillRect 零阴影）、beat→0.34s 指数衰减脉冲，平滑在渲染器侧（0.18s）、**四档降级 bands→beat→words→static（pending 先清零绝不沿用旧值）**、`audio()` 只读快照 + ack 可选 `audioMode` 进 drift 日志；两份教程补六字段 + **25Hz 旧口径对齐 clock_hz**（教程/模板/minimal 样本/沙盒，`core/llm.mjs` 逐字节核验未碰、`{{clockHz}}` 注入仍归 M24）；`makeEnergyTrack` 能量起伏轨 + run-c2 P 组像素判据（原 SKIP 转 PASS）+ K5/K6 软关渲染器退档实证 + run-c3 沙盒套件；五份文档口径）。验收三段 **C1 39/39 + C2 ALL PASS 61/61（0 SKIP，原 51 + K5/K6 2 + P 组像素 8）+ C3 ALL PASS 40/40 = 140/140**（最终重跑日志为权威，`tests/m22/out/acceptance-run-m22-c{1,2,3}.log`）：真程序四项（30s≈900 帧 clocks 斜率 30.0Hz / seek 60s ai=1838 / 暂停 2.4s 窗 ai=1845 e=189 极差 0 / **像素随能量变化**——响段粒子柱彩色像素 26120 vs 轻段 0、整帧通道差>24 像素 3.51%，两跑 drift `audio=bands`）、桌面与面板同源逐值相等、改频 30→60 过渡不漂移、降级链四档日志原文（**K5 软关+内置渲染器 drift `audio=words` 已实证**）、两开关差异（--no-audio 订阅页 0 帧时钟 vs 软关 630 帧 audioPending）、老渲染器零报错、沙盒 rAF 回调 p95 0.3/0.4ms < 2ms；**CPU 增量 <5%（v1 §5.8）无可靠自动化口径如实未验证**，真网络歌曲长时听感/多屏未跑（全用本地合成音轨）。回归（C3 轮逐个真跑）：单测 **48/48**（+9 音频）、m16b **43/43**、m28 **42/42**、m33 **27/27**、m25 **57/57，1 SKIP**（第一遍 55/57 的 C4/I2 是已登记的 clocks 死时间测量伪影，重跑全绿；m25 套件判据未改，缺陷登记 HANDOFF §4.5 第 11 条）；`llm-keys.dat` 284→284、用户 `llm.json`（active=magpie 双档案）/ini 逐字节原样、core.db 既有 8 张表完好、无残留进程。**M22 工期已发生，从剩余中去掉**；剩余顺序 **M23 → M24 → M29 → M20**，必做合计 **3–4 天**、含可选 **5–6 天**（§3 已重算：旧必做 5–7 减去 M22 的 2–3）。历史补记：v3.1（2026-11-21 上午）**M25 已交付**——三个 commit：**C1 `8a7d959`**（10 文件 +987/−18，内核下发频率：`Music.cs` 时钟重写为专用线程 + 高分辨率 waitable timer + `BeginInvoke(Normal)`、`Engine.NormalizeClockHz` 白名单 **25/30/50/60 默认 30** 非法 warn 回落、`SetClockHz` 不 ApplyAll 不重建表面、`Sources/Surface/LyricOverlay` 扇出 `clockHz`、`MainWindow.PanelTickMs/SetMusicTickMs` 默认 **250** clamp **100..1000**、`penguin-clock` 加 `clockHz`、`penguin-ack` 加可选 `clocks`——只加不改，老渲染器实测无报错；设置页未暴露、无 CLI）、**C2 `b84fcfb`**（5 文件 +236/−62，面板手感：`ui/app.js` rAF 插值 + `paintPosition` 唯一画笔、`style.css` `.bar-fill` scaleX / `.bar-knob` translateX 每帧零重排、拖动/暂停/seek/换歌立即吸附不回跳、rAF 离页/hidden 自停、时间文字 ≤10Hz、设置页零改动）、**C3 本次 `M25:` 提交**（五份文档口径对齐，产品代码零改动）。验收 `tests/m25/run.mjs` **ALL PASS 57/57，1 SKIP**（F CPU 增量无可靠自动化口径，如实未验证；日志 `tests/m25/out/acceptance-run-c2.log`）：A4 err95=16.4ms/errMax=17.8ms（<50，判面板侧）、A5 paint95=0.1ms/paintMax=0.5ms（<2，判 rAF 回调内 JS）、D1–D4 交互不回跳全零、A3 ticks=40/10040ms、30/60Hz 各跑一次（clocks 斜率 28.4/58.7Hz，回滚档 22.7Hz）；E 截图为**保守对照**（回滚档插值仍开，真实差异被低估而非高估，见 §2.7）。**重大环境发现 H24**：Win11 24H2 `WM_TIMER` 量化 15.625ms 且 `timeBeginPeriod` 失效——`DispatcherTimer` 永远到不了 30/60Hz，一直以为的 25Hz 也从未真到过（详见 HANDOFF H24 与 §2.7）。回归（C1/C2 两轮均真跑）：单测 **39/39**、m16b **43/43**、m28 **42/42**、m33 **27/27**；`llm-keys.dat` 284→284、用户 `llm.json`/ini 逐字节原样。**M24 债务已登记**（`core/llm.mjs` L27「每 25 Hz」与实际 `clock_hz` 不符，M24 外置时以 `{{clockHz}}` 修正，见 §2.6）。**M25 工期已发生，从剩余中去掉**；剩余顺序 **M22 → M23 → M24 → M29 → M20**，必做合计 **5–7 天**、含可选 **7–9 天**（§3 已重算：旧必做 6.5–9 减去 M25 的 1.5–2）。历史补记：v3.0（2026-11-20）**M31 已交付**——该轮 `M31:` 提交（产品 6 文件 + `tests/m31/` + 文档一次入库），§2.11 三条缺口全修：① 预设 magpie 改 `keyRequired:false`（`assets/llm-providers.json` 与 `LlmConfig` 内置兜底表**两处同步**，复用 ollama/lmstudio 现成的免 key 通道，base 仍留空由用户填——空 key 时只要求 base 非空）；② 面板占位符与内核 Toast 的示例端口 8080→**3425**，加注「以你网关实际端口为准」；③ `llm_timeout` 默认 **180→300**（锚：qwen3.8-flash 实测单次 174.6s、reasoning 9710 tokens，300≈1.7 倍余量）、边车钳制上限 **300→600**（给重推理模型留空间，下限 5 秒不动）、内核动画等待从固定 240s 改为「边车超时 + 60s 宽限」（`Core.cs`，否则固定 240s 会先于新默认 300s 挂断）；**超时不纳入自动换模型重试**（理由：手动单次动作；超时时上游可能已消耗 token；Essential 档只有 2~3 并发，重试会挤占；换另一个慢模型多半照样超时），错误文案改人话 + 可操作建议（「这个模型想了 N 秒还没写完…调大 llm_timeout（最高 600 秒），或换个更快的模型」）。验收 `tests/m31/run.mjs` **ALL PASS (48/48)**（日志 `tests/m31/out/acceptance-run-m31.log`）：静态定档 7 + 边车直调（真 llm.mjs + 假接口 + 计时器捕获）钳制/不重试/文案 12 + 真网关 smoke 2（`test()` 打 127.0.0.1:3425，895ms verified=true）+ GUI 真程序三跑 23（A 预设 magpie 空 key「测试连接」与「AI 写动画」双通、请求无 Authorization；C 429→换模型重试成功的对照组；B ini 无 llm_timeout 吃 C# 默认 300、假接口挂死 300 秒后报错、**只发一次、无 llm: retry**）+ 现场完整性 4；**真生成（174s+、烧 token）本轮未跑，如实标注**；回归：单测 38/38、m16b 43/43、m28 42/42（m10/m18/m19/m26/m30 未跑，前置见 §2.11 交付摘要）；`llm-keys.dat` 284→284、用户 `llm.json` 逐字节还原。**M31 工期已发生，从剩余中去掉**；剩余顺序 **M25 → M22 → M23 → M24 → M29 → M20**，必做合计 **6.5–9 天**、含可选 **8.5–11 天**（§3 已重算）。历史补记：v2.9（2026-11-20）**M32 已交付**——commit `a0285b1`（普通 push `e6009c9..a0285b1`，38 files changed, 6209 insertions(+)，产品代码零改动），八套验收脚本（m10 m14 m16b m18 m19 m26 m28 m30）进仓库 `tests/`，路径配置化（`tests/lib/env.mjs` 统一读 8 个环境变量并给本机默认值）、大 fixture 现造、用户资产与密钥零入库；本轮真跑两套自包含：**m28 ALL PASS (42/42)**、**m16b ALL PASS (43/43)**（日志分别在 `tests/m28/out/acceptance-run-m32.log`、`tests/m16b/out/acceptance-run-m32.log`），其余六套只做配置化与静态检查、前置条件与证据见 §2.12 交付摘要与 `PLAN.md` M32 行（未真跑的不写已验证）；**贯穿规则已生效**：往后所有模块的验收脚本直接写进仓库 `tests/mNN/`，不再留 `E:\tools\media-test\`（原件全部保留作回退底牌，清理待定）；剩余顺序 **M31 → M25 → M22 → M23 → M24 → M29 → M20**，必做合计 **7–10 天**、含可选 **9–12 天**（§3 已重算）。历史补记：v2.8（2026-11-19）**里程碑重排**——① 新增 §2.12 **M32 · 验收资产入库（止损，最高优先级，0.5 天）**：给 `HANDOFF.md` §5 第 0 项一个正式编号，排在最前——仓库里目前一个测试都没有，唯一验收标准全押在开发机 `E:\tools\media-test\` 上；② **M31 Magpie 原生适配从候选转为必做**（§2.11），位于 M32 之后、M25 之前——现在部署走的是手配的 custom 绕法，预设那条死路没修，重置配置或换机器就会把人拦在门外；M25 是性能优化，晚一天不影响用。新顺序 **M32 → M31 → M25 → M22 → M23 → M24 → M29 → M20**；必做合计 **7.5–10.5 天**，含可选（M23/M20 各 1 天）**9.5–12.5 天**；新增贯穿规则：**M32 落地后，往后所有模块的验收脚本直接写进仓库 `tests/mNN/`，不再留 `E:\tools\media-test\`**（§2.12 完成标准、§5 固定动作）。v2.7（2026-11-19）Magpie 适配写入计划——§0.4 档案按 2026-11-19 实测刷新（部署已经走 Magpie 本地网关、不再直连 DeepSeek；magpie 0.1.4461；penguin 插件已注册登录；验证口径=网关 curl + 边车脚本直调、GUI 未实跑；ini 实况纠正并追加 llm_timeout=300），新增 §2.11 M31 三条缺口（当时为候选/待定位，本轮转必做并排定）；v2.6（2026-11-19）**M30 歌词动画层置顶已交付**——验收 ALL PASS (58/58)，7 个产品文件 + 4 份文档一次 commit，M25 编码冻结解除（当时的剩余顺序以 M25 打头，已被本轮重排取代）；2026-11-17 v2.5 M26 已交付、新增 M30；2026-11-18 M25 准备定稿——实施方案入库、10 项决策拍板、M22 契约前置；M30 首轮验收 47/59 未过、返工（已于 2026-11-19 通过）；计划全文移入仓库 `docs/upgrade-plan.md`（原仓库外路径已废弃），新增 §0.4 Magpie 连接实测档案）

**基线**：commit `0a6406d`（升级计划 v2.5 入库；M30 的 7 个产品文件随 `61b2b43` 的 `M30:` 提交入库；M32 的验收资产随 `a0285b1` 的 `M32:` 提交入库）。源码 `E:\deepseekworkspace\penguin-wall2`，部署 `E:\penguin-wall2`，测试资产以仓库 `tests/` 为准（M32 起），开发机 `E:\tools\media-test` 是历史原件（保留作回退底牌，清理待定）。当前单测 `node --test core/test/*.test.mjs` **38/38**，`cmd //c build.cmd` → `BUILD OK` + `DEPLOYED`，动画库面板验收 `m18/run.mjs` **82/82**、设置页与右侧预览验收 `m26/run.mjs` **58/58**、歌词层置顶验收 `m30/run.mjs` **ALL PASS (58/58)**（日志 `m30/acceptance-run-m30fix4.log`）。

**这份文档和旧版的区别**：旧版（`upgrade-plan-v1-archived.md`，89616 字节，2026-11-18 一并移入仓库；文档整理时已从工作区删除，原文取回：`git show 61b2b43:docs/upgrade-plan-v1-archived.md`，下文所有「v1 §X / 行号」引用均对该历史版本有效）里已经做完的部分压成 §0.1 的一行表，不再占篇幅；**没做的按现在的代码重写**（旧版对已完成模块的描述已经不成立）；Magpie 已在 M16.5 落地、AI 按歌生成入库已在 M19 落地、面板动画库视图已在 M18 落地、设置页重排已在 M26 落地（都见 §0.1）。

**规矩没变**：一次只做一个模块、单独 commit、单独验收；每模块提交前三件套 = `node --test core/test/` 全绿 + `build.cmd` 成功 + 真程序跑一遍。更细的伪代码/字段表仍留在旧版，正文里用「v1 §X / 行号」指过去。

---

## 0. 现在的状态

### 0.1 已交付（不要再做）

| # | 内容 | commit | 验收 | 回滚 |
| --- | --- | --- | --- | --- |
| M15.5 | `PENGUIN_DEPLOY` 可覆盖；`.gitignore` 加 `data/`、`lyric/` | `9f4c61a` | `build.cmd` → `BUILD OK` + `DEPLOYED` | 无 |
| M27 | 不再扫描 WE 场景（`.pkg`），当前是场景时启动回退 | `b2ed4b8` | `m17/m27.mjs` 20/20 | 恢复扫描分支 |
| M21 | 节拍层：只用词时间做脉冲/呼吸，`window.penguinLyric.beat()` | `d3a3ca5` | `m17/m21.mjs` 14/14 | 换回旧渲染器 |
| M17 | 动画库内核 + 按歌匹配（`lyric\library.json`） | `3ffcc40` | `m17/m17-selftest.mjs` 17/17、`m17/m17-app.mjs` 21/21 | `lyric_library=0` |
| M28 | 视频壁纸：编码探测 + 两条解码路 + 原因卡 | `4ce242d` | `m28/run.mjs` 42/42 | 探测只读，无开关 |
| M16 | AI 服务商/模型可选 + 密钥 DPAPI + 旧 ini 迁移 | `8432731` | `m16b/run.mjs` 43/43 | 删 `data\llm.json`、`data\llm-keys.dat`，从 `data\penguin-wall.ini.bak-*` 抄回 `llm_key=` |
| M16.5 | Magpie 聚合中转：预设 + 模型搜索 + 中转错误说人话 + 换模型重试一次 | `8dcaa1d` | `m16.5/run.mjs` 43/43、单测 38/38 | 删预设条目与 `data\llm.json` 里的 magpie 档案；`llm_magpie_retry=0` |
| M19 | AI 写的动画按歌入库：存成 `lyric\歌名.js`、同内容复用、重写自己那份、给别的歌写只入库不打断桌面、面板「重写这一份」 | `31ec3de` | `m19/run.mjs` 49/49、单测 38/38、m14/m16b/m16.5 全绿 | `lyric_library=0` 回到时间戳文件；删 `library.json` 只是按文件头重扫 |
| M18 | 面板「动画库」页：列表/搜索/详情、绑定与解绑、设默认与取消默认、改名（文件跟着改）、移除（进 `removed\`）、导入、整理索引、正在播放页那行「这首歌的动画」 | `c07e678` | `m18/run.mjs` 82/82、单测 38/38、m19 49/49、m14/m16b/m16.5 全绿、m17 自检 ALL OK | 面板只是 `library*` 命令的调用方，删视图即回；数据格式没动 |
| M26 | 设置页重排：音源脚本两行卡片、右侧预览 key-value、状态徽标、统一分区头与「?」、按钮/开关/焦点/窄窗 | `b463686` | `m26/run.mjs` 58/58（1360×860 与 1080×680 各一次真程序 + 截图）、单测 38/38、m10 37/37、m18 82/82、m19 49/49、m14/m16b/m16.5/m17/m28 全绿 | `git revert` 这一个提交：只动三份前端文件的渲染与样式，命令与数据格式没变 |
| M30 | 歌词动画层置顶：`LyricOverlay` 透明分层窗口 + `WebView2CompositionControl`、点击穿透（`WS_EX_TRANSPARENT`）、全屏/面板让路、单层画词（桌面层收空文档）、面板/托盘/`--no-lyric-topmost` 三处入口、ini `lyric_topmost` | `61b2b43`（`M30:` 提交，7 个产品文件 + 4 份文档一次入库） | `m30/run.mjs` **ALL PASS (58/58)**（日志 `m30/acceptance-run-m30fix4.log`；E2 真敲 384/384 uniq=48、E3 真双击 UIA 选区含点击 y、F2/F3/F4 全屏让路音乐不断）、单测 38/38、m10 37/37、m18 82/82、m19 49/49、m26 58/58、m28 42/42；**未验证四项**：真点开始菜单（E2b/E3b）、锁屏让路、托盘勾选态（`--no-tray`）、多屏每屏一层（本机单屏） | `lyric_topmost=0` 且不建窗口 = 等于没有这个功能；`git revert` 单个提交 |
| M32 | 验收资产入库（止损）：八套验收脚本（m10 m14 m16b m18 m19 m26 m28 m30）进仓库 `tests/`，`tests/lib/` 共享库（`env.mjs`/`ini.mjs` 含新增 `shieldDataBaks()`/`restore-llm-key.mjs`/`lx-source.mjs`/`make-media.mjs`），8 个环境变量路径配置化，大 fixture 现造（m28 补 `f-vp9.mkv`，字节与原件一致），用户资产与密钥零入库 | `a0285b1`（38 files changed, 6209 insertions(+)，产品代码零改动） | 真跑两套自包含：`tests/m28/run.mjs` **ALL PASS (42/42)**、`tests/m16b/run.mjs` **ALL PASS (43/43)**（日志分别在 `tests/m28/out/acceptance-run-m32.log`、`tests/m16b/out/acceptance-run-m32.log`）；其余六套只做配置化与静态检查（m30 `node --check` 30 个 js/mjs、两份 ps1 `Parser::ParseFile`、`--dry` 全过），前置条件见 §2.12 交付摘要，**未真跑的不写已验证** | 删 `tests/`（纯增量，不碰产品代码） |
| M31 | Magpie 原生适配：预设 magpie `keyRequired:false`（目录 JSON + 内置兜底表两处同步，复用免 key 通道）、占位符/Toast 端口 8080→3425 加注「以你网关实际端口为准」、`llm_timeout` 默认 180→300 + 钳制上限 300→600 + 内核等待改「边车超时 + 60s 宽限」、超时不重试且文案说人话给建议 | 本次 `M31:` 提交（产品 6 文件 + `tests/m31/` + 文档一次入库） | `tests/m31/run.mjs` **ALL PASS (48/48)**（日志 `tests/m31/out/acceptance-run-m31.log`）：GUI 真程序预设 magpie 空 key「测试连接」`可用（12 ms）`+「AI 写动画」`已换上`、请求无 Authorization；429 对照组换模型重试成功；300 秒真超时只发一次、无 `llm: retry`、文案含「想了 300 秒还没写完 / llm_timeout / 更快的模型」；真网关 `test()` 895ms verified=true；单测 38/38、m16b 43/43、m28 42/42；**真生成未跑**（174s+ 烧 token），m10/m18/m19/m26/m30 未跑（前置见 §2.11） | magpie 条目改回 `keyRequired:true`（两处）/ `llm_timeout=180`（ini 与代码默认）/ 钳制上限回 300 / 原占位符 8080 |
| M25 | 下发频率 + 播放条：`clock_hz` 白名单 25/30/50/60 默认 30（非法 warn 回落）、`music_tick_ms` 默认 250 clamp 100..1000、`Music.cs` 专用线程 + 高分辨率 waitable timer（H24：Win11 24H2 `DispatcherTimer` 到不了 30/60Hz）、`SetClockHz` 不重建表面、`penguin-clock`/`musicTick` 带 `clockHz`、ack 可选 `clocks`（只加不改）、面板 rAF 插值 + `transform:scaleX` 播放条（拖动/暂停/seek/换歌不回跳，时间文字 ≤10Hz，rAF 离页/hidden 自停）；设置页不暴露、无 CLI | `8a7d959`（C1，10 文件 +987/−18）+ `b84fcfb`（C2，5 文件 +236/−62）+ C3 本次 `M25:` 提交（五份文档） | `tests/m25/run.mjs` **ALL PASS 57/57，1 SKIP**（F CPU 增量无可靠自动化口径，如实未验证；日志 `tests/m25/out/acceptance-run-c2.log`）：A4 err95=16.4ms/errMax=17.8ms、A5 paint95=0.1ms/paintMax=0.5ms、D1–D4 不回跳、30/60Hz 各跑一次（clocks 28.4/58.7Hz）、E 保守对照四张截图（§2.7）；C1 轮 43/43（8 SKIP 属 C2）；回归（两轮均真跑）单测 39/39、m16b 43/43、m28 42/42、m33 27/27 | ini `clock_hz=25`、`music_tick_ms=1000` 即完整旧行为；只回手感单独 `git revert b84fcfb`（纯前端） |
| M22 | 音频分析 + 同频分发 + 渲染器用上音频：`core/audio.mjs`（ffmpeg 8kHz 单声道 → 8 段 biquad 带通 60Hz–4kHz（Nyquist 收口）+ energy + beat + BPM，每帧 10 字节落 `audio_analysis` 表，fps 不符即作废重析、sha256+mtime 指纹、`audio_analyse_limit=480`）、两个路由（POST analyse / GET analysis）、`src/Audio.cs`（fps=ClockHz、FrameAt 用缓存行自己的 fps、AddFields 三处同源、SetClockHz 改频重析）、SetClock 门「歌词开 OR 页面订阅音频」（`enableAudio()`）、`penguin-clock`/`musicTick` 搭车 `bands[8]/energy/beat/audioIndex` 或 `audioPending:true`、内置/模板渲染器 v1 §5.6 映射（energy→呼吸 2.2%/1.6%、bands→8 粒子柱 190°+16°×i、beat→0.34s 衰减）+ 四档降级（pending 先清零）+ `audio()` 快照 + ack 可选 `audioMode`、两份教程补字段 + 25Hz 旧口径对齐 clock_hz（llm.mjs 未碰）；契约 `penguin.lyric/1` 不升版本 | `542bda0`（C1，7 文件 +1075/−7）+ `dc539cd`（C2，13 文件 +1325/−17）+ C3 本次 `M22:` 提交（渲染器/像素判据/教程/五份文档） | 三段 **C1 39/39 + C2 61/61（0 SKIP，含 K5/K6 软关退档实证 + P 组像素 8）+ C3 40/40 = 140/140**（日志 `tests/m22/out/acceptance-run-m22-c{1,2,3}.log`）：真程序四项（30s≈900 帧 clocks 30.0Hz / seek 60s ai=1838 / 暂停 ai=1845 e=189 极差 0 / 像素响段 26120 vs 轻段 0、整帧差 3.51%）、同源逐值相等、改频 30→60 过渡不漂移、降级链四档日志原文（K5 drift `audio=words`）、两开关差异（--no-audio 0 帧 vs 软关 630 帧 pending）、老渲染器零报错、沙盒 rAF p95 0.3/0.4ms；**CPU 增量 <5% 无自动化口径如实未验证**；回归单测 48/48、m16b 43/43、m28 42/42、m33 27/27、m25 57/57 1 SKIP（死时间伪影重跑达成，§2.4 与 HANDOFF §4.5 第 11 条） | ini `audio_reactive=0`（软关退节拍层）/ `--no-audio`（硬关全关）；渲染器单独换回旧版（契约没升版本）；整块 `git revert` 三个 commit |
| M23 | 分析驱动自动风格：`core/autostyle.mjs` 纯函数（lively=bpm≥128 且 energy≥110；calm=(0<bpm<90) 或 energy<55；其余 steady；基础 0.6/1.0/1.3，亮度≥0.40 +0.1/<0.20 −0.1，钳 [0.5,1.4]；门限本轮决策，锚 v1 §5.10 方向与 v1 的 60/140 BPM fixture）+ ini `auto_style` 默认开 + GET analysis 就绪附 `autoStyle`；内核 `styleIntensity` 只在决定真被应用时发（`SetStyleApplied` 门，bound/title 永不发）、条目 `styleTier`（文件头 `tier=`）/`audioReactive`、`TryAutoStyle` 先挡 bound/title 才挑候选（候选排除有绑定条目）；渲染器/模板读强度（钳 0.5..1.4、pending 重置 1）、面板详情「风格档/音频强度」+ own bar「自动风格」徽标 | 本次 `M23:` 提交 | `tests/m23/run.mjs` **60/60**（S8+B7+R37+Z8）、单测 69/69（+21）、回归 m16b 43/43、m28 42/42、m33 27/27、m25 57/57 1 SKIP（第三遍全绿，死时间伪影）、m22 39/61/40 | ini `auto_style=0`；整块 `git revert` |
| M24 | 提示词外置 + 失败重试：`assets/prompts/lyric-animation.md`（`version: animation-v2`，八段结构照 v1 §6.1，性能预算 30fps/常驻/多屏/125%/每帧≤2ms，音频字段说明 + 硬性降级要求），`{{clockHz}}`/`{{hasAudio}}`/`{{audioSummary}}` 边车渲染真值（内核传实际 ClockHz + trackKey，摘要从 M22 分析缓存取、没就绪不编数字）；按 mtime 重读、读不到回内置 v1（日志 `llm: prompt <version|builtin>`）；语法错/契约缺≥2 标记自动重试一次（同一提示词 + 「上次的问题：…」，第二次仍失败才失败，不换模型）；ini `llm_prompt` 切版本、库条目 `prompt=` 记实际版本；**L27「每 25 Hz」口径债务已还** | 本次 `M24:` 提交 | `tests/m24/run.mjs` **ALL PASS 64/64**（S14+B27+R14+Z9，假模型零 token）、单测 69/69、m16b 43/43、m14 26/26、m19 49/49、lib 自测 27/27 见 `tests/README.md` M24 轮表；其余套件按约定留收尾统一跑 | ini `llm_prompt=animation-v1`；或删外置 md（自动回内置）；整块 `git revert` |
| M29 | 情绪画像 + 两段式生成：Pass 1 画像进库（可显示/可手改/可重新分析，`core/mood.mjs` + `SanitizeMood` + 面板三件事），Pass 2 画像 JSON 原样注入 user message（`moodUsable`/`moodPromptBlock` + 外置模板六行对照表 + `// MOOD:` 头进条目 style），`llm_mood_pass=0` 回单段；H26 修复 `MOOD_MAX_TOKENS` 600→2000；驱动 `m29-real-drive.js`/`m29-seek.js` 入库。**✅ **已交付（2026-11-24 第八步：主观记录获用户确认「我觉得可以了」）**；历史：🚧 H27 已修、收尾第三步已跑（2026-11-24 本次 `M29:` 提交）：截断证实（pass2 diag finish=length 正文 8002 撞 8000）并修 maxTokens 16000 两处同步 + 内核等待窗×尝试数（wait-window 16/16）；m31 中跑 45/48 定性测试侧（隐藏页计时器节流）修驱动复跑 48/48（判据一字未动）；run-real 4 发验证 16/23——两首 Pass 1 合格、两首 Pass 2 撞 600s llm_timeout 时间上限（完整输出 >8000 token 需 >600s，HANDOFF §4.5 第 16 条），仍无产物落库，像素/落库/H1 未达成、arousal 差 0.36<0.4 连续两轮，预算 6/6 用尽，仍未标 ✅——收尾第四步（Pass 2 时间瓶颈：提示词紧凑化/更快模型/提钳制）需批准 + 新预算** | C1 提交 + `90b37b4`（H26）+ `M29:` C2 提交 + `H27:` 提交 + `M29:` 收尾第二步提交 + 本次 `M29:` 收尾第三步提交 | 假模型 `tests/m29/run.mjs` **ALL PASS 69/69**（S11+B26+R23+Z9，含 C2 注入断言）+ core 单测 **106/106**；真生成 4 发实测：Pass 1 两发 `source=pass1`（燃 63.2s/怅 35.9s，arousal 差 0.46>0.4），Pass 2 两发 ~302s `Headers Timeout Error` 无产物——**像素/色相/落库断言未跑到不写已验证**（`tests/m29/out/real-*.log`）；回归链（C2 收尾轮真跑，日志尾实测）m16b 43/43、m24 64/64、m14 26/26、**m19 41/49（8 FAIL，M19_EXIT=1——套件假服务器 behavior 队列未给 M29 Pass 1 留位，每首新歌多一发画像请求致队列错位，8 条失败全由此派生；修套件+复跑归收尾轮，不写通过）**。**收尾第四步（2026-11-24）**：换 flash 模型（真实 id `bailian-token-plan/deepseek-v4.1-flash-1017`）+ animation-v3 长度预算（≤12000/硬 16000，v2 归档可回退）——600s 时间瓶颈解决（Pass 2 ~74s vs qwen >600s）但该上游 max_tokens 记 reasoning+正文合计、思考吃光 16000 额度 → 502 空回复仍无产物（Pass 1 2000 档同病）；余量 1 发定性 32000 档 **68.5s/8423 chars 完整合格脚本**（修法①成立）；真套件 16/23，仍 🚧 剩 MOOD_MAX_TOKENS 提档/reasoning 降档（待批）+ 复跑 4 发（需预算）；回归 core 123/123、m29 69/69、m24 64/64、m19 49/49、m31 48/48、wait-window 16/16 | ini `llm_mood_pass=0`（单段 M24 行为）、`llm_prompt=animation-v2`（归档旧模板）/`animation-v1`（内置）；`mood`/`moodAt` 只是条目字段删掉不影响播放；整块 `git revert` |
| M34 | 模型选择器原生化 + 动效无障碍：模型格换原生 `<select>` + `appearance:base-select` 全定制（`ui/llm-models.js` 退役删除，选项恒全列表、换值即提交、picker 进 top layer、键盘/typeahead，不支持时 `CSS.supports` 优雅退化）；标题栏可见「暂停动画/播放动画」按钮 + ini `ui_motion`（与 `audio_reactive` 分开）+ reduced-motion 分类型分治（位移类 opt-in、色彩过渡保留、停终态全不透明）+ 渲染器 `motionOn()` 双轴 + ack/audio() `motion`/`renderPulse` 只加不改（契约不升版本）；**扩围已批准**：WPF 图片慢推/渐变呼吸同一开关（`SystemParameters.ClientAreaAnimation` 同一 OS 设置），视频/网页内容不门 | 本次 `M34:` 提交（§2.13 交付摘要有全量细节） | `tests/m34/run.mjs` **ALL PASS 87/87**（S19+D 面板 24+D 渲染器 16+R19+Z9，日志 `tests/m34/out/full-run-2.log`；第一遍 76/86 的 10 条失败全是测试侧口径/时序，未放宽产品判据）；m33 改写版 **20/20** 承接 Bug1 等价强度；回归逐个真跑：core **104/104**（106−2 filterModels 退役）、m16b **43/43**、m24 **64/64**、m22 C1 **39/39** / C2 **61/61** / C3 **40/40**、m26 **58/58**（首跑 56/58 定论为驱动脆弱：旧 NodeList 连点只有首卡真被点中且首卡恰是当前壁纸，探针实证 first=current=参数演示，修驱动每轮重查 + 补盾后全绿，非产品回归）、m28 **42/42**（预防性，首跑 29/42 的 13 FAIL 全派生自套件前置缺口 no ffprobe，测试侧 ensure ffmpeg_path 后全绿）；**m19/m29/m31 未跑**（归 M29 收尾，setInput 适配未真验如实标注）；判据/驱动变更登记见 `tests/README.md`；H28/H29 记 HANDOFF | `git revert` 本提交；动效 ini `ui_motion` 置回默认 1 |

### 0.2 还没做的，以及现在代码里的真实状态

| 需求 | 现在是什么样 | 缺什么 | 编号 |
| --- | --- | --- | --- |
| 库没有缩略图 | 列表/详情只能看文件名首字 | `lyric\thumbs\<id>.png`（隐藏 WebView2 + 沙盒页截图） | **M20** |
| 头像/风格不贴歌 | **M29 C1+C2 代码已交付、H27 已修、收尾第二/三/四步已跑**（假模型 69/69；maxTokens 16000 + 等待窗×尝试数；第四步换 flash 模型 `bailian-token-plan/deepseek-v4.1-flash-1017` + animation-v3 长度预算 ≤12000/硬 16000），但 **Pass 2 真实产物仍没落过库**——600s 时间瓶颈已被换模型解决（~74s vs >600s），新瓶颈：该上游 max_tokens 记 **reasoning+正文合计**，默认思考吃光 16000 额度 → 502 空回复（Pass 1 2000 档同病退启发式，HANDOFF §4.5 第 17 条）；**32000 档定性已验成立**（68.5s finish=stop 8423 chars 合格脚本，reasoning 13207+正文 3141，画像全遵守）；本轮两首退启发式无真画像，arousal/色相无数据（判据一字未动） | Pass 2 `llm_tokens=32000`（ini 可配已验）+ Pass 1 `MOOD_MAX_TOKENS` 提档（产品常量待批）或 reasoning 降档（网关支持 none/low，形状待核）→ 复跑 4 发达成像素/色相/落库验收（需批准 + 新预算），M29 才标 ✅ | **M29 收尾第五步** |


| UI 模板感 | 圆角 9 种值失控、字号含半像素、卡片与浮层都带阴影（动效关不掉那半已由 M34 交付：可见「暂停动画」按钮 + ini `ui_motion` + 两条减弱轴分类型分治，§2.13 ✅） | 字阶 6 档 / 圆角三档 / 阴影只给浮层 / accent 取 `palette[1]` | **M35**（§2.14） |

### 0.3 可以直接复用的东西（别再重造）

- **密钥与档案**：`SecretVault`（DPAPI）+ `LlmConfig`（一 key 多档案、`keyRequired:false`、`keySet/keyMasked`）。加一个服务商 = 往 `assets\llm-providers.json` 加一条。
- **边车三件套**：`/v1/llm/models`、`/v1/llm/test`、`/v1/llm/animation`，错误都走 `upstreamError()`（401/403/404/429 有人话）。
- **动画库内核**：`Resolve()` 的优先级（绑定 → 歌名 → 默认 → 内置）已经过 38 项自测，面板只要调命令。
- **媒体工具**：`MediaProbe`（ffprobe，按 路径+大小+mtime 缓存）、`core/fallback.mjs`（ffmpeg 已在用，路径由 `core/index.mjs` 给）。
- **测试骨架（M32 起以仓库 `tests/` 为准）**：`tests/lib/`（`env.mjs` 路径配置、`ini.mjs` 的 `shieldIni()`/`shieldLlm()`/`shieldDataBaks()`、`lx-source.mjs`、`make-media.mjs`、`restore-llm-key.mjs`）、`tests/m16b/run.mjs`（假 OpenAI 接口 + 面板驱动 + 落盘断言）、`tests/m18/run.mjs`（面板驱动骨架，见下条）。新模块复制一份就是现成的 harness，直接进 `tests/mNN/`。历史原件在开发机 `E:\tools\media-test\`（`m8/ini.mjs`、`m17/m17-selftest.mjs` 等未入库套件仍在那儿）。
- **面板驱动骨架（M18 起）**：`m18/run.mjs` 里有三样以后每个动面板的模块都用得上的东西——只读 DOM 的采证函数（`probe()` 把行数/详情/角标/按钮一次性打进日志）、`ready(file, needPlay)` 这种「等界面到位再动手、返回 false 就重试」的门（面板偶尔会自己重载一次，靠固定延时必漏）、以及「把 `lyric\` 整个目录挪进 `fixture\`、跑完原样放回」的隔离（`Rebuild()` 会按文件头重建绑定，不挪干净的话老条目会抢戏）。M26/M29 直接抄。

### 0.4 Magpie 连接实测档案（M16 / M16.5，2026-11-18 核实；2026-11-19 实测刷新）

**结论先说**：M16（`8432731`）与 M16.5（`8dcaa1d`）都已交付并验收（见 §0.1）。**部署已经走 Magpie 本地网关（2026-11-19 实测，推翻 11-18「仍直连 DeepSeek」的旧结论）**：`E:\penguin-wall2\data\llm.json` 现为 `active:"custom"`、`base:"http://127.0.0.1:3425/v1"`、`model:"bailian-token-plan/qwen3.8-flash"`，label「Magpie 本地网关」，key 留空（本机网关免 key 信任，custom 档案 `keyRequired:false` 允许空 key）；legacy（DeepSeek）档案保留，可随时切回。改动前备份在 `E:\_rename-safety\llm.json.bak`。**注意：这是绕道 custom，不是预设「Magpie 聚合中转」走通了**——预设 magpie 条目在目录里仍 `keyRequired:true` 且 `base` 故意留空（`assets\llm-providers.json`，自建网关的地址只有用户知道），空 key 时生成与测试两条路全被拦死（§2.11 M31 缺口 1）；新装机器默认仍选第一个有地址的目录项（DeepSeek）。「把预设适配到原生可用」已立为必做里程碑 **M31**（§2.11，v2.8 已排定：M32 之后、M25 之前）。**2026-11-20 M31 已交付（v3.0）**：预设 magpie 改 `keyRequired:false`（目录 JSON + 内置兜底表两处），空 key + 填 base 即可直接走预设，「测试连接」与「AI 写动画」GUI 实跑双通（`tests/m31/run.mjs` ALL PASS 48/48，含真网关 `test()` smoke 895ms verified=true），不必再绕 custom。**另注（M31 轮实测，2026-11-20 收尾轮独立核实）**：部署 `data\llm.json` 现为 `active:"legacy"`、**只有 legacy 一个档案**（DeepSeek，`savedAt 2026-11-19 21:25:04`）——v2.7 记录的 Magpie custom 档案已不在。**原因不是用户切回，而是被历史测试工具抹掉**：`tests/lib/restore-llm-key.mjs` 走程序自己的 M16 迁移路径重建 `llm.json`，只迁 ini 里的 legacy 三行，把用户原有的 custom 档案覆盖没了（HANDOFF §4.5 第 8 条连带记录）。**恢复用户 Magpie 档案与修这个工具 bug 归之后单独一轮**；M31 本轮不恢复、不改用户这份文件，验收全程 shield 隔离、跑完 sha256 逐字节还原。预设路线现已原生可用（缺口 1 已修），届时重填 base 即可，不必再绕 custom。**2026-11-20 收尾轮已完成这两件事**：工具 bug 已修（H22 档案保全 + 回归自测 27/27），用户 Magpie 配置已按 M31 预设路线经面板命令恢复——`llm.json` 现为 **magpie+legacy 双档案、`active:"magpie"`**、base `http://127.0.0.1:3425/v1`、model `bailian-token-plan/qwen3.8-flash`、key 留空（预设名「Magpie 聚合中转」显示），真网关 `test()` verified=true；恢复前备份 `E:\_history-safety\llm.json.before-restore-20261120.bak`，密钥库 284→284 零触碰。详见 §2.11 收尾修复。

**壁纸边车实际怎么连**（M16/M16.5 链路，代码核实）：

1. 面板是 `file://` 页面，不直连外网：面板 → 内核 `src/MainWindow.cs` 的 `LlmRequest()` → 回环 POST 边车（`core/api.mjs`）`/v1/llm/animation`、`/v1/llm/models`、`/v1/llm/test` → `core/llm.mjs` 用 node fetch 打外部 OpenAI 兼容接口。key 只出现在内核→边车的回环请求与边车→上游的 `Authorization` 头里；面板拿到的只有 `keySet`/`keyMasked`（末 4 位，`SecretVault.Mask()`）。
2. **端点归一化**（`core/llm.mjs` 的 `endpointOf()`）：base 以 `/chat/completions` 结尾 → 原样用；以 `/v1`（任意 `/vN`）结尾 → 补 `/chat/completions`；否则补 `/v1/chat/completions`。模型列表 = 同一地址把最后一截换成 `/models`（`modelsUrlOf()`）。所以填 `http://127.0.0.1:3425` 或 `http://127.0.0.1:3425/v1` 都行。
3. **鉴权**：key 非空才发 `Authorization: Bearer <key>`；key 为空且 `keyRequired:false`（ollama / lmstudio / 自定义 / **magpie 预设，M31 起**）时不发鉴权头（`authHeaders()`）。magpie 预设原为 `keyRequired:true`（空 key 拦死生成/测试），M31 改 `false` 复用这条免 key 通道；网关要 token 时照填，非空就发。
4. **请求体**：`{model, messages:[system,user], stream:false, temperature, max_tokens}`。默认值与 ini 旋钮（`MainWindow.cs` 读、`core/llm.mjs` clamp）：

| ini 键（exe 旁 `penguin-wall.ini`） | 默认 | 含义 |
| --- | --- | --- |
| `llm_hint` | 空 | 一句话额外要求，进 user message |
| `llm_tokens` | 8000 | max_tokens（clamp 256..32000） |
| `llm_temperature100` | 80（=0.8） | temperature ×100（clamp 0..2） |
| `llm_timeout` | 300（秒，M31 起；原 180） | 边车超时（clamp 5..600 秒，M31 起；原上限 300）；内核动画请求等「这个值 + 60 秒宽限」（M31 起；原固定 240 秒）。定档依据：qwen3.8-flash 实测单次 174.6s（reasoning 9710 tokens），300≈1.7 倍余量；上限 600 给重推理模型留空间。**超时不触发换模型重试**（M31 决策，理由见 §2.11），文案给「调大 llm_timeout / 换更快的模型」的建议 |
| `llm_magpie_retry` | 1 | M16.5 换模型重试一次，=0 关 |

**ini 实况（2026-11-19，部署目录 `penguin-wall.ini`）**：上表是**代码默认值**；`llm_tokens`/`llm_temperature100`/`llm_magpie_retry` **实际不在 ini 里**，全靠代码默认（8000 / 0.8 / 换模型重试开）；`llm_hint` **非空**（用户的创作要求，内容不转录进文档）；已追加 **`llm_timeout=300`**（当时手改兜住；**M31 起代码默认就是 300**，这行与默认一致，删掉也不回坑，缘由见 §2.11 M31 缺口 3）。

5. **M16.5 中转加固**（`core/llm.mjs`）：HTTP 200 但正文是 `{error:{…}}` 一律当失败；`describeUpstream()` 把 401/403（钥匙不对）、404（地址不对，多半少了 `/v1`）、429（限流/没额度）、`error.type=upstream_error`、`error.code=model_not_found` 翻成人话；可重试错误（upstream / 模型没了 / 429 / 5xx）**自动换同一份档案模型列表里的下一个再试一次**（`nextModel()` 优先同厂商前缀，如 `anthropic/…` 换 `anthropic/…`），成功后面板模型格与 `data\llm.json` 都跟着换；401/403 换多少模型都没用，不重试。

**密钥与档案存哪**（「密钥不入库」纪律）：

- `data\llm.json`（exe 旁，`CoreSidecar.Folder()` = exe 目录`\data`）：`version/active/profiles{<id>:{base,model,label,models[]}}/savedAt`，**设计上不含密钥**。模型全量列表存这里（面板只画前 200 条，模型格里打字即过滤）。
- `data\llm-keys.dat`：`SecretVault`（`src/SecretVault.cs`），格式 = 6 字节魔数 `PWKEY1` + DPAPI `CurrentUser` 密文（entropy `penguin-wall/llm-keys/v1`），明文是 `{profileId: key}` 的 JSON，文件带隐藏属性。**同机同 Windows 账户才能解**；换机/换账户解密失败置 `NeedsReentry`，面板提示重新粘贴，绝不回退明文。面板与日志永远只见「…末 4 位」。实测 284 字节（2026-11-18，与验收日志一致）。
- 旧 ini 键 `llm_base`/`llm_model`/`llm_key` 由 M16 一次性迁移：ini 先备份到 `data\penguin-wall.ini.bak-<时间>`，key 进 vault，ini 里删掉 `llm_key` 行；`llm.json` 存在后 ini 里残留的 `llm_base`/`llm_model` 行被忽略（实测 ini 仍有这两行、`llm_key` 已迁走）。
- 纪律：**任何密钥原文不进仓库、不进日志、不进文档、不进命令行历史**。本节只写占位与机制；`data/` 已在 `.gitignore`。

**Magpie 侧实测**（2026-11-18 首核全部只读；2026-11-19 复核含插件注册与实弹请求；输出中的 key 一律打码）：

- `E:\magpie\magpie.exe --version` → 2026-11-18 为 `magpie 0.1.4322`；**2026-11-19 实测已是 `magpie 0.1.4461`（自动更新过，版本以当次实测为准）**。`magpie status` → `serves the gateway on 127.0.0.1:3425 · app · pid 9644`（pid 为 11-18 快照）；netstat 确认 `127.0.0.1:3425 LISTENING`。
- **网关 base URL = `http://127.0.0.1:3425/v1`**（`magpie models` 输出的最后一行就是这个地址）。`GET /v1/models` 实测不带 key 也回 200（本机回环的模型列表开放）；chat 接口的鉴权行为 11-18 未实测（避免消耗 token）；**2026-11-19 已实弹 POST `/v1/chat/completions` 回 200**（本机回环免 key 实际可用，见下 penguin 条与文末验证口径）。`magpie gateway-key list` 实测**为空**——还没签发过专用网关 key；要给壁纸签一把用 `magpie gateway-key add <名字>`（改状态命令，本次核实未执行），可按 key 限模型、限并发、限只读。
- 上游 **`bailian-token-plan`**（阿里云百炼 Token Plan，`billing=plan`，Essential 档）：chat 上游 `https://token-plan.cn-beijing.maas.aliyuncs.com/compatible-mode/v1`，anthropic 上游 `https://token-plan.cn-beijing.maas.aliyuncs.com/apps/anthropic`。密钥配置在 magpie 侧（打码管理，不入库）。17 个模型里暴露了 5 个（2026-11-19：网关现共 **6 个模型** = 5 个 bailian + 1 个 penguin，见下条），**模型 id 形如 `<provider>/<model>`**：`bailian-token-plan/qwen3.8-flash`、`bailian-token-plan/glm-5.3`、`bailian-token-plan/deepseek-v4.1-flash-1017`、`bailian-token-plan/qwen4-max-preview`、`bailian-token-plan/qwen4-max`。
- `deepseek` 供应商当前 switched off。**`penguin` 插件（Penguin Go / MMSP）已注册并登录（2026-11-19，推翻 11-18「在盘上但未注册」的记录）**：启用链路 = `magpie plugin add E:\magpie\plugins\penguin-mmsp` → `magpie plugin login penguin api < key.txt` → **还需 `magpie provider on penguin`** → `magpie sync`（少了 provider on 这步模型进不了网关）。现状 `magpie plugin list` 回 `penguin (Penguin Go (MMSP), 13 models) signed in`；网关暴露其中 `penguin/deepseek-v4-flash`，实弹 POST 200 通。**网关现共 6 个模型（5 个 bailian + 1 个 penguin）**。

**怎么切换到 Magpie**（面板操作，不手改文件。**2026-11-20 M31 已交付：下面这条预设路线原生可用**，空 key 也行；历史上它被 `keyRequired:true` 拦死、只能绕 custom，见 §2.11 缺口 1）：

1. 设置 → 歌词 → AI 写动画 → 服务商下拉选「Magpie 聚合中转」；
2. 接口填 `http://127.0.0.1:3425/v1`；
3. 密钥：网关处于本机免 key 信任状态就**留空**（M31 起预设 `keyRequired:false`，直接走通）；要 token 就填 Magpie 网关 token（`magpie gateway-key add` 签一把），保存后进 `llm-keys.dat`；
4. 「刷新模型列表」拉全量，模型格选 `bailian-token-plan/qwen3.8-flash` 这类带前缀的 id（打字即过滤）；
5. 「测试连接」（`/v1/llm/test`：先 /models，再一次 `max_tokens:1` 小额请求）确认。

**直连百炼与经 Magpie 的差别**：直连 = 预设「通义千问（兼容模式）」（`https://dashscope.aliyuncs.com/compatible-mode/v1`）+ 百炼 API key，模型 id 是裸名（`qwen-plus`）；经 Magpie = 一把网关 token，模型 id 带 `bailian-token-plan/` 前缀，上游 key 只放在 magpie 里，另得换模型重试、错误人话、按 key 限流。注意：**Token Plan 订阅的 key 与 dashscope API key 不是一回事**，Token Plan 走专用 host `token-plan.cn-beijing.maas.aliyuncs.com`，别把 Token Plan 的 key 填进 dashscope 预设。

**并发与限流**（已知约束，如实写）：

- Token Plan Essential 档上游约 **2~3 并发**（运维实测口径，不是 magpie 的设置项）；magpie 侧可用 `magpie gateway-key concurrency <id> <n>` 再按 key 限并发，超了排队。penguin-mmsp 插件的 `package.json` 声明 `magpie.maxConcurrency: 2`。
- 对壁纸的影响：「AI 写动画」是手动单次请求（代码默认 300 秒超时，M31 定档，覆盖实测 174.6s 约 1.7 倍；上限可调 600），正常不触顶；**超时不自动重试**（M31 决策，理由见 §2.11 缺口 3）；但 M16.5 的换模型重试会在 429 后立刻补第二发，若 Alma/其它 agent 同时占着同一上游，会抢这 2~3 个名额——生成动画时尽量与其它 agent 的批量任务错峰。
- **与 M25 / M22 无直接冲突**：`clock_hz` 是内核→页面 postMessage 的频率（本机，不走网络）；M22 音频分析是本地 ffmpeg 计算 + `core.db` 缓存，不调 LLM。真正的交点在 **M24/M29**：两段式生成一次点击可能连发 2 个请求（Pass 1 画像 + Pass 2 渲染器），Essential 档下建议串行并错峰；M29 可关两段式回单段（见 §2.9 回滚项）。

**已知坑**（踩过的，写下来免得后人重踩）：

1. **百炼 Token Plan 的多模态必须走原生接口**：OpenAI 兼容层 `/compatible-mode/v1` 只服务 chat 与 models，打图片/语音/视频端点会 400 `url error` 或 404（运维实测）。壁纸边车目前只用 `/chat/completions` 与 `/models`，不受影响；后续里程碑若要多模态，别指向兼容层。
2. **MMSP 上游无 function calling**：penguin 插件的模型全是 `tool_call:false`；也不支持 `role:"system"`（插件折进第一条 user）、`config` 只认 `max_tokens`（temperature / top_p / thinking_budget 全 400）。壁纸的生成请求带 system message 与 temperature——走这条上游时插件会折叠 system、忽略 temperature，行为降级但不报错；纯文本生成可用，别指望工具调用。
3. **中转把错误包在 200 里**：M16.5 已处理，重构 `core/llm.mjs` 时别把那道检查删了。
4. **llm-keys.dat 跟机器+账户走**：部署目录拷到别的机器要重粘密钥（`NeedsReentry`），这是设计不是 bug。
5. **Magpie 预设 base 为空且 keyRequired:true**（**已修，M31，2026-11-20**）：预设改 `keyRequired:false`（base 仍留空由用户填，自建网关地址只有用户知道）；占位符 8080→3425 加注「以你网关实际端口为准」；超时默认 180→300、上限 300→600、超时不重试且文案给建议。新装默认仍是 DeepSeek（第一个有地址的目录项），选预设填地址即可用。见 §2.11 交付摘要。

**验证方法**（可复现、全部只读；输出里的任何 key 一律打码）：

```
E:\magpie\magpie.exe --version        :: 版本
E:\magpie\magpie.exe status           :: 谁在跑网关、监听地址
E:\magpie\magpie.exe providers        :: 上游列表（key 列 magpie 自己打码）
E:\magpie\magpie.exe models           :: 全部可选模型 id + 网关 base URL
E:\magpie\magpie.exe plugin list      :: 插件注册状态
E:\magpie\magpie.exe gateway-key list :: 网关 key 列表
curl http://127.0.0.1:3425/v1/models  :: 本机回环模型列表，无需 key
```

壁纸侧自检用面板「测试连接」按钮（走 `/v1/llm/test`，会发一次 `max_tokens:1` 小额请求、消耗极少量 token，属用户操作）；命令行里不放 key。**验证口径（写清，别混）**：2026-11-18 首核只跑了上面的只读命令（未签发 key、未注册插件、未发 chat 请求）；**2026-11-19 已做改状态操作**（注册 penguin 插件并登录、`provider on`、`sync`）且**网关侧 curl 实弹 POST 已验证 200**；但**壁纸 GUI 端侧未实跑**（没起进程）——是用一次性 node 脚本直调部署目录 `core/llm.mjs` 的 `test()`（ok/verified，1759ms）与 `generate()`（174.6s 成功，产出 7303 字符脚本，warnings=[]）验的。**GUI 全链路（面板 → 内核 → 边车）仍待实跑**，别把「边车脚本通过」当成「面板验收通过」。

---

## 1. 目标（只剩没做的）

| 编号 | 目标 |
| --- | --- |
| G6 | 动画库界面：列表、搜索、当前匹配方式、绑定/解绑、设默认、改名、移到 `removed\`、导入、整理索引、打开文件夹 |
| G9 | 音频反应：`clock_hz` 频率带 `bands/energy/beat`，与播放位置严格对齐 |
| G10 | 没有 ffmpeg / 没有分析结果时降级到节拍层，不崩、不影响播放与歌词 |
| G11 | AI 提示词外置、可版本化、带音频摘要与性能预算、失败重试一次 |
| G12 | 下发频率可配（默认 30 Hz），面板播放条 rAF 插值到视觉 60 fps |
| G13 | 设置页 UI 重排（音源卡片、右侧 key-value、层级与按钮） |
| G16 | 情绪画像 + 两段式生成（Pass 1 懂歌，Pass 2 画） |
| G17 | 歌词动画层可以浮到所有窗口之上（置顶覆盖层），面板上一个按钮开关、重启记得、全屏程序时自动让路 |

**非目标（不变）**：多轮/流式聊天、页面里抓波形、实时频谱、WE 场景、视频自动转码、云同步、同时画多个渲染器。

---

## 2. 剩下的模块（细节在旧版里，这里给要点与行号）

### 2.1 M18 · 面板动画库视图 —— ✅ 已交付（`c07e678`，2026-11-17）

**交付了什么**：`ui\index.html` 左栏「音乐」「设置」之间多一颗「动画库」；`ui\app.js` 的 `VIEW_META` 加 `lyrics` 一页——左列每份动画一行（文件名 + 来源·模型·绑了几首·大小 + 「当前 / 默认 / 文件不在了」角标），右边详情（文件、歌名、来源、大小与时间、`sha256`/`scriptSha256` 前 12、`contract`、`style`、正在放**怎么匹配上的**、默认是不是它、绑定的歌一颗颗可点掉）；搜索框按文件名/歌名/歌手/模型/绑定过滤，提示语随视图在「搜索壁纸…」与「搜索动画（文件名/歌名/绑定）…」之间换。命令全部落地：`libraryBind{id,trackKey?}`（不带 = 正在播放这首）、`libraryUnbind{id,trackKey}`、`libraryDefault{id}`（空 id = 清默认）、`libraryRename{id,name}`、`libraryRemove{id}`、`libraryImport{path?}`（不给 path 才弹对话框，测试走这条）、`libraryRebuild`、`libraryOpenFolder`，每个都回推 `SendState()` 并先写一行 `library: …` 日志；`AfterLibraryChange()` 顺手 `SyncLyricLibrary(_now)`，所以正在放的那首当场换层、别的歌不动。正在播放页那行「这首歌的动画 X.js（按绑定）」+「为这首歌写一版」+「换个默认」也在（`lyricOwnBar()`）。`PayloadForPanel` 补推 `hint/contract/sha256/scriptSha256/updatedAt`。

**与当初计划的两处差别**：① 缩略图仍用文件名首字（`lyb-avatar`），真截图归 M20；② `// STYLE:` / `// MOOD:` 这类头部注释不在这一轮解析，详情里显示的是索引里的 `style` 字段。

**验收**：`E:/tools/media-test/m18/run.mjs` **82/82**、3 张截图（列表 / 设成默认 / 移除之后），逐条日志见 `PLAN.md` 的 M18 行与 `README.md` 的验证表。回滚：只动 `ui/` + 新增命令，删视图即回。
**旧版**：v1 §4.7（行 431–468）、§4.10 第 3–6 条（行 495–505）。

### 2.2 M19 · AI 按歌生成入库 —— ✅ 已交付（`31ec3de`，2026-11-17）

落盘改成 `lyric\歌名.js` + `// @penguin-layer` 头；同内容 `FindByScriptHash` 复用并补绑；同一首歌重写自己那份（`FindRegenerable` 会跳过索引里文件已没了的老条目）；不在同歌时只入库（`llm: stored … not playing`）；「重新生成」走 `/v1/lyric` 取词。证据与回滚见 §0.1 的 M19 行、`PLAN.md` 的 M19 行、`E:/tools/media-test/m19/run.mjs`（49/49）。

### 2.3 M20 · 预览图与维护 —— ✅ 已交付（本次 `M20:` 提交，2026-11-25；原计划 1 天，原可选已转必做）

**交付了什么**：新 `src/LayerPreview.cs`（C# 5）——一个停在屏幕外（Left=-4000、`ShowActivated=false` 不抢焦点）的隐藏 WPF 窗口 + WebView2，加载 `docs/samples/lyric-sandbox.html?layer=../../lyric/<file>`（沙盒自带 chrome.webview 桩 + 30Hz 假时钟 + 16 秒演示歌词），等渲染器就位（`window.penguinLyric` + `hasDoc()` + 时钟走过第一行中段 ≥1500ms）后藏掉沙盒 HUD，用 CDP `Page.captureScreenshot` 对**顶层页面**截图（file:// 的 iframe 是跨进程帧截不到，绝不套 iframe——坑 1），落 `lyric\thumbs\<id>.png`（先 `.tmp` 再 `File.Move`，绝不产半截图）。与桌面网页壁纸共用 `WebWallpaper.Environment()`（webview2-data，选项已带 disable-background-timer-throttling / disable-renderer-backgrounding / CalculateNativeWinOcclusion 关，隐藏页假时钟才走得动）。

- **sha256 失效**：`thumbs\index.json` 记每张图对应的脚本 sha256；扫描按文件 mtime+size 缓存哈希，**脚本内容变了（重新生成 / 手改，索引条目 sha 过期也认）就重拍**——按真实文件哈希失效，不信任索引里的旧 sha。
- **失败显式**：日志 `thumb: <file> failed: <原因>` + 面板行 `thumbState=failed` + 「预览失败」徽标（悬停带原因）+ 详情失败文案；失败时清掉过期 PNG、绝不写半截图、绝不拿旧图充数。同一份内容的失败是粘性的（sha 不变不重试，避免每 10 秒锤一份坏脚本），内容变了再试。错误收集器（`AddScriptToExecuteOnDocumentCreatedAsync`）捕获语法错 / 运行期抛错 / 资源加载失败 / unhandledrejection。
- **索引自愈**：PNG 丢了但脚本在 → 补拍（启动扫 + 库变更扫 + 10 秒轻量复扫，只 stat 不重算哈希）；条目没了（移除/整理索引换 id）→ 图和账一起清（都是本模块自己的产物）。
- **不阻塞主流程**：所有等待 async/await（UI 线程不同步等），音乐时钟在专用线程，截图一次一张排队。ini **`lyric_thumbs=0`** 整套关掉（回滚开关），列表退回文件名首字。
- **面板**：行头像位有图直接放画面（`object-fit:cover`），无图才退文件名首字；详情顶部放预览图；图走单独 `lyricThumb` 消息（data URI 大，不塞进每次 SendState 整包），行上 `thumbState/thumbError/thumbSha256` 字段负责徽标。`MainWindow` 挂点：Loaded 启动扫、ready 补推已拍好的图、AfterLibraryChange/RebuildLibrary/OnAnimationResult 触发 Ensure、Closed 时 Dispose。

**根因修复（本轮发现，H33）**：真 WebView2 里 `chrome.webview` 是**只读访问器**（get 有、set 无、configurable:true），沙盒页那句 `window.chrome.webview = {桩}` 在 sloppy 模式下被静默吞掉——渲染器收不到时钟/文档，永远「没就绪」。headless Edge（m22 C3）没有真 webview 才一直没暴露。**修法**：LayerPreview 的注入脚本在页面脚本运行前 `Object.defineProperty(window.chrome,'webview',{value:…,writable:true,configurable:true})` 把它定义成可写，沙盒的赋值才装得上桩。**沙盒文件本身零改动**（它是 m22 C3 共用样本，S2 断言部署与仓库逐字节一致）；普通浏览器里无 chrome.webview，此段空转。

**验收**：`tests/m20/run.mjs` **ALL PASS 41/41**（S 静态 5 + R1 首次 13 + R2 幂等 3 + R3 sha 失效 5 + R4 自愈 5 + R5 零 LLM 1 + Z 现场 9；日志 `tests/m20/out/acceptance-run-m20-final.log`，M20_EXIT=0；**零真 LLM 请求**，四跑日志全无 `llm: asking`/`mood: pass1 asking`/`library: generated`）。关键实测：首次好脚本拍出 PNG **119490B / 600x339**，粉标记 #ff2fd6 **4.218%**（8580px）、非空白 sd=29.7 / 彩色 4.39% / 采样颜色 166；坏脚本（语法错）显式 `failed: 脚本出错：Uncaught SyntaxError`、无 PNG 无 .tmp；幂等重启**零 capturing**、PNG mtime/sha 逐字节不变；手改脚本（library.json sha 故意不更新）自动重拍，新图 sha/字节数都变（119525B→115029B）、绿标记 3.990% / 旧粉标记 0.000%、整帧差 **8.79%**；运行中删 PNG → 10 秒复扫补拍（capturing 全在删图时刻之后）、补拍窗口内面板 tick 不断流（maxGap=315ms）、音乐 drift 前后都在。**不阻塞**：驱动 300ms 心跳，run1 全程 86 ticks maxGap=312ms、run4 补拍窗 35 ticks maxGap=315ms。

**回归（本轮真跑，只跑直接受影响的）**：core 单测 **123/123**（未碰 core，不变）、m18 动画库页 **82/82**（库视图直接受影响，日志 `tests/m18/out/regression-m20.log`）。**判据变更登记**：R1f 非空白「采样颜色数」下限首版写 >200 是无依据拍脑袋值（实测 166），本轮校准为 >30——非空白主判据是亮度 stddev>10 与彩色像素≥1%（本图 29.7/4.39% 远超），颜色数只是补充下限（空白/纯色图=1），**未放宽非空白判据本身**；登记见 `tests/README.md`「M20 判据变更登记」。

**现场**：`llm-keys.dat` **284→284**（只 stat）、用户 `llm.json`/ini（**396B sha a50fb66ebfc9…**）/core.db* 逐字节原样、用户库 **9 表 / 歌单 26 首**（readOnly）、用户 `lyric\` 4 份 ai-lyric + library.json + .bak 逐 sha256+大小+mtime 原位（测试脚本/缩略图全在沙箱，归位即清）、lx\ 原位（排除边车自有 .cache）、无残留进程、盾账已清（manifest entries=0）；全程无盾不起 exe（H31），互斥核用 tasklist。

**回滚**：ini `lyric_thumbs=0`（列表退回文件名首字，不拍图）；整块 `git revert` 本次 commit。`thumbs\` 全是本模块产物，删掉不影响播放。

**以下保留原计划**：

`src/LayerPreview.cs`（隐藏 WebView2 + `docs/samples/lyric-sandbox.html?layer=…` + CDP 截图，复刻 M0 的 `probe-page` 思路）→ `lyric\thumbs\<id>.png`，按 `sha256` 失效；失败显示占位不阻塞列表；顺带给「整理索引」加自愈（文件不在了就标灰、可一键清）。
**旧版**：v1 §4.8（行 469–478）。

### 2.4 M22 · 音频分析 + 时钟同频分发 —— ✅ 已交付（`542bda0` + `dc539cd` + C3 本次提交，2026-11-21；原计划：2–3 天）

**交付了什么**（三个 commit，细节权威 v1 §5.1–5.9，契约 `docs/M25-plan.md` §4.4）：

- **C1 `542bda0` 边车分析与缓存**：`core/audio.mjs`——ffmpeg 解成 **8 kHz 单声道** → 8 个 biquad 带通逐帧 RMS→dB→0–255（**频段 60 Hz–4 kHz，按 8 kHz 的 Nyquist 收口**；v1 §5.3 写 16 kHz 顶与 §2.4 的 8 kHz 冲突，按 §2.4 定稿处理并在 commit 注明）+ 全带 energy + beat（低频超前 0.5 s 均值 **1.35 倍**且距上次 **≥120 ms**）+ BPM（拍间隔中位数）；**每帧 10 字节 `[8 bands, energy, beat]`** base64 落 `core.db` 的 `audio_analysis` 表（v1 schema + `fps`/`file_sha256`/`file_mtime`/`bpm` 加列，懒建表——软关/硬关连表都不建）；路由 `POST /v1/audio/analyse {trackKey,url,durationMs,fps,force?}`、`GET /v1/audio/analysis?track=`；**缓存行 fps ≠ 当前 clock_hz 即作废重析**、本地文件 sha256+mtime 指纹不符重析、`audio_analyse_limit=480` 限前 8 分钟；开关 ini `audio_reactive` 与 `--no-audio`，降级链每步日志。验收 `tests/m22/run.mjs` **39/39** + 单测 `core/test/audio.test.mjs` 9 项（合成点击轨峰值帧 0.5s±1 帧）。
- **C2 `dc539cd` 内核同频分发**：`src/Audio.cs`——`Request` 带 `fps=Engine.ClockHz`、`FrameAt` 用**缓存行自己的 fps**（`floor(positionMs/1000×fps)`，seek 换索引、暂停发同一帧、超分析跨度按最后一帧）、`AddFields` 是桌面层/置顶层/面板 tick **三处共用的唯一下发出口**（同源）、`SetClockHz` 改频触发重析（过渡期旧行按自己的 fps 服务）；`SetClock` 门改「**歌词开 OR 页面订阅音频**」（网页经 `window.penguin.enableAudio()` 订阅，桥暴露 `penguin.audio`/`penguin:audio`；歌词渲染器默认已订阅）；`penguin-clock`/`musicTick` 搭车下发 `bands[8]/energy/beat/audioIndex`，无结果带 `audioPending:true`；`--no-audio` 内核透传边车（**连节拍层也不开**，门退回仅歌词）vs `audio_reactive=0`（时钟照发帧帧 pending）；**`penguin.lyric/1` 不升版本**。验收 `tests/m22/run-c2.mjs` C2 轮 **51/51（1 SKIP 像素留 C3）**。
- **C3 本次 `M22:` 提交 渲染器用上音频 + 文档口径 + 像素判据**：`assets/lyric/lyric-layer.js` 与 `layer-template.js` 照 **v1 §5.6 映射**实现——`energy`→呼吸/缩放（内置涨缩 **2.2%**、模板 **1.6%**，沿用 M21 门限）、`bands[8]`→屏幕底部 **8 个粒子柱的高度/色相**（高度=值×0.05h，色相 **190°+16°×i** 低频青→高频紫，裸 fillRect 零阴影）、`beat`→一记击打（权重 1.0、**0.34 s** 指数衰减）；合成脉冲 `max(能量, beat 包络)` 与 M21 同量纲共用光晕/阴影门限；**平滑在渲染器侧**（0.18 s 时间常数）；beat 包络按位置时间算（暂停冻结）；**四档降级** bands→beat→words（audioPending/无字段，**pending 先清零绝不沿用旧值**）→static（无文档）；`window.penguinLyric.audio()` 只读快照 + ack 可选 `audioMode`（内核 OnAck 追加进 drift 日志 `audio=bands/…`，只加不改）。两份教程补字段（`docs/lyric-renderer-guide.md` 新增 5.7、`docs/wallpaper-guide.md` 新增 5b：六字段语义/取值/订阅/降级链/性能预算）；**25 Hz 旧口径对齐 clock_hz**（两份教程 + 模板 + minimal 样本 + 沙盒，沙盒假时钟改 33ms/30Hz 带 clockHz；**`core/llm.mjs` 的 `{{clockHz}}` 注入仍归 M24，本轮逐字节核验未碰**）。**像素判据补齐**（C2 的 SKIP 转 PASS）：`makeEnergyTrack` 64s 响/轻交替轨 + 同一 8s 截图时刻两跑（对照跑响段 / seek 跑钉轻段 20s），`--lyric-shot` 出图、`m30/px.mjs` ffmpeg 解 rgba 数像素。

**验收（本轮真跑，以最终重跑日志为权威）**：`tests/m22/run-c2.mjs` **ALL PASS 61/61（0 SKIP）**（原 51 + K5/K6 软关渲染器退档实证 2 + P 组像素 8；日志 `tests/m22/out/acceptance-run-m22-c2.log`）+ `tests/m22/run-c3.mjs` **ALL PASS 40/40**（静态定档 14 + 沙盒四档降级 22 + 现场完整性 4；日志 `tests/m22/out/acceptance-run-m22-c3.log`）+ C1 **39/39**（回归重跑，`acceptance-run-m22-c1.log`）。**m22 最终 140/140**。**真程序四项实测**：① 30s≈900 帧——clocks 斜率 **30.0Hz → 30s≈900 帧**（span=63.6s delta=1909）；② seek 60s 后 **ai=1838**（pos=61289ms，=floor(pos/1000×30)±1）；③ 暂停 2.4s 窗 **ai=1845/e=189 极差 0**、playing:false 照发；④ **像素随能量变化**——响段粒子柱彩色像素 **26120** vs 轻段 **0**（轻段柱高约 12px、亮度落 dark 分类，非没画），整帧通道差>24 像素 **3.51%**（72853/2073600），两跑 drift 均 `audio=bands`。**同源**：暂停窗内桌面 ack `ai=1845 e=189` 与面板逐值相等。**改频 30→60**：`audio: clock_hz -> 60, re-requesting` + 边车 `cache fps 30 != clock 60, re-analysing` + 新行 5700 帧 @60fps，过渡期双口径都不沾的样本=0。**降级链四档日志原文**：档1 `audio: request … (0.0s, fps 30)` → `audio: pending … (analyzing), beat layer only` → `audio: ready … 2850 frames @30fps (bpm 120)`（drift `audio=bands`）；档2 beat-only 与档4 static 内核不主动产出（AddFields 要么全字段要么 pending），由 C3 沙盒喂合成时钟验证（`mode=beat`/`mode=static`，结果 JSON `tests/m22/out/c3-sandbox-*.json`）；档3 词时间——软关 `audio: off (audio_reactive=0), beat layer only` + 帧帧 pending（clocks=630 pend=630 aiSeen=0；**软关+内置渲染器那跑 drift `audio=words` 已实证**，K5 日志原文 `music: page drift=-7ms (… clocks=18 audio=words)`——渲染器真的退档了，不只是内核侧推断）、硬关 `audio: off (--no-audio), analysis and beat layer disabled`（订阅页 clocks=0）、无 ffmpeg `audio: no ffmpeg, beat layer only`（边车与内核各一条，时钟 30Hz 照发帧帧 pending，pend=720）。**两开关差异实证**：`--no-audio` 订阅页 **0 帧时钟** vs `audio_reactive=0` **630 帧 audioPending**。**老渲染器**：minimal 样本 ack 照常、无 clocks/audioMode、吃新字段零报错（C2 H 组 + C3 沙盒 D11/D12）。**性能代理**：沙盒 rAF 回调（含 draw）p95 **0.3ms（内置）/0.4ms（模板）** < 2ms；**v1 §5.8 的 CPU 增量 <5% 无可靠自动化口径，如实未验证**（与 M25 F 同）。**未跑项**：真网络歌曲的长时听感（本轮全用本地合成音轨，避开 §4.5 第 8 条 5XX 崩溃路径）、多屏每屏一层（本机单屏）。

**回滚**：ini `audio_reactive=0`（软关退节拍层）/ `--no-audio`（硬关全关）；渲染器单独回退 = 换回旧版 `lyric-layer.js`/`layer-template.js`（契约没升版本，内核字段照发、老渲染器忽略即可）；整块 `git revert` 三个 commit。

**以下保留原计划**：

**现状**：只有 M21 的节拍层（词时间脉冲）。真频段一条都没有。

**要做**（照 v1 §5.1–5.9 的边界与降级链）：`core/audio.mjs` 用 ffmpeg 解成 8 kHz 单声道 → 8 段能量 + 能量包络 + BPM/beat → 存 `core.db` 的 `audio_analysis` 表（按 文件 sha256+mtime）→ `POST /v1/audio/analyse`、`GET /v1/audio?key=` → 内核 `src/Audio.cs` 按 `clock_hz` 搭 `penguin-clock` 的车下发 `bands/energy/beat/audioIndex/audioPending` → 内置渲染器与模板用上（映射表、门限、性能预算）→ 两份教程补字段。
**降级链**（每步都留日志）：分析结果 → 只有 `beat` → 只有词时间节拍层（M21）→ 完全静态。没有 ffmpeg 不报错，只记 `audio: no ffmpeg, beat layer only`。
**验收**：`core/test/audio.test.mjs`（合成点击轨的峰值帧位置、8 段范围、缓存复用、ffmpeg 缺失报错）+ 真程序（30 s 内 `penguin-clock` 帧数 ≈ 900、seek 后 `audioIndex` 跟上、暂停冻结、像素随能量变化）。
**回滚**：`audio_reactive=0` / `--no-audio`。
**旧版**：v1 §5.1–5.9（行 510–594）。

### 2.5 M23 · 分析驱动自动风格 —— ✅ 已交付（本次 `M23:` 提交，2026-11-21；原计划：1 天，原可选已转必做）

**交付摘要**：没有专属动画时，用 BPM/能量/亮度在 tier 候选里挑一份更合适的默认（或保留用户默认只调强度），判断依据写进日志与条目 `audioReactive`。纯增量，不改播放路径；**绑定/歌名两档优先级绝不抢**（`TryAutoStyle` 先返回 false、候选排除有绑定条目、`styleIntensity` 只在决定真被应用时发——`SetStyleApplied` 门，bound/title 分支显式关）。规则（**门限是本轮决策**，v1 §5.10 只给方向，锚 v1 自己的 60/140 BPM fixture）：**lively=bpm≥128 且 energy≥110；calm=(0<bpm<90) 或 energy<55；其余 steady**；基础强度 0.6/1.0/1.3，亮度≥0.40 +0.1、<0.20 −0.1，钳 [0.5,1.4]；亮度照 v1 §6.6「8 段里高频 3 段的能量占比」；非法值归一化不抛错；bpm=0 不猜 lively。ini `auto_style` 默认开，=0 回 M23 之前行为（分析照常、字段消失）。验收 `tests/m23/run.mjs` **ALL PASS 60/60**（S 静态 8 + B 真边车 7 + R 真程序 37 + Z 现场 8；日志 `tests/m23/out/acceptance-run-m23.log`）：三条合成轨落三档（bpm 138/energy 211/brightness 0.431→lively 1.4；energy 39.6→calm 0.5；bpm 112/energy 155.5→steady 1.0）、日志写清判断依据、条目落盘、面板/详情/own bar 可见、桌面探针逐帧 bad=0、**优先级保护专门断言**（bound/title siSeen=0 + skipped 日志 + 带 tier 但有绑定的条目既不被挑也不当候选）、auto_style=0 字段消失、老渲染器 pin 住零报错、--no-audio 连分析都没有。收尾修三处：沙箱陈旧 conn（强杀留尸→读死端口→fetch failed，不是端口/token）、内核强度泄漏（SetStyleApplied 门，R3 抓住）、套件注入时序（--eval-file 固定 4s 注入 → 驱动注入后自己放歌，panel play file 与 --music 同一条 PlayTrack 路径）。回归逐个真跑：单测 69/69、m16b 43/43、m28 42/42、m33 27/27、m25 57/57 1 SKIP（第一遍 54/57、第二遍 55/57 死时间伪影，第三遍全绿，证据 `tests/m22/out/m25-a7-deadtime-evidence.txt`，判据未改）、m22 39/61/40。未跑项：CPU 增量 <5%、真网络歌曲长时听感、多屏。现场：llm-keys.dat 284→284、用户 llm.json/ini 逐字节原样、core.db 既有 8 张表完好、lyric\ 6 份 AI 动画原位、无残留进程。回滚：ini `auto_style=0`；整块 `git revert` 本次 commit。

**以下保留原计划**：

没有专属动画时，用 BPM/能量/亮度在库里挑一份更合适的默认（或调强度），判断结果写进日志与条目字段 `audioReactive`。纯增量，不改播放路径。
**旧版**：v1 §5.10（行 595–604）。

### 2.6 M24 · 提示词外置 + 失败重试 —— ✅ 已交付（本次 `M24:` 提交，2026-11-22；原计划：1 天）

**交付摘要**：新 `assets/prompts/lyric-animation.md`（首行 `version: animation-v2`，八段结构照 v1 §6.1：角色与目标 / 输入说明 / 硬契约 / 性能预算 / 音频（可选）/ 编排方法 / 输出格式 / 自检清单）。性能预算逐项写死：目标 **30 fps**、rAF 回调内 JS **每帧 ≤2 ms**、**常驻**不涨内存、**多屏**同跑、**125% 缩放**（dpr 1.25）、局部清屏、文字宽度缓存、禁整屏 shadowBlur/filter、别假设 60 Hz 数据。音频段写清六字段（bands[8]/energy/beat/audioIndex/audioPending/clockHz）与**硬性降级要求**（字段可能整场不存在、pending 先清零绝不沿用旧值、无音频也有完整画面）；输出格式纯 JS 无围栏、首行 `// STYLE: 一句话`。三个占位符 `{{clockHz}}`/`{{hasAudio}}`/`{{audioSummary}}` 由边车渲染真值：clockHz 来自内核生成请求（`MainWindow` 传 `_engine.ClockHz`，白名单 25/30/50/60 默认 30 与 Engine 同口径）；音频摘要从 M22 分析缓存取（`audioSummaryOf`：BPM、约 2Hz ≤100 点能量包络、节拍密度、能量粗分段落，≤2KB），**没就绪整段换成「这次没有音频数据，不要假设…」，不编数字**。`core/llm.mjs` 按 mtime 读模板（改 md 即改提示词，不用重启），读不到（缺失/无版本头/IO 错）回内置 v1（SYSTEM 常量原样保留，老行为不变），日志 `llm: prompt <version|builtin>`；ini **`llm_prompt=animation-v1`** 回滚开关（内核读 ini 传 `prompt`，边车照办）。**质量重试**：语法错或契约缺 **≥2** 标记时同一模型同一提示词 + 一条「上次的问题：…」+ 上次输出（截断 6000 字符）再要一次，**最多一次**，第二次仍失败才报失败（`模型两次都没写对…`）；缺 1 个标记仍只是 warning（老行为）；质量失败**不换模型**（与 M16.5 换模型重试是两层）。响应带 `promptVersion`/`qualityRetried`，库条目 `prompt=` 跟实际版本走（不再硬编码 animation-v1）。内核请求另传 `trackKey`（边车按它查分析缓存）。

**✅ M24 债务已还（原 M25 C3 登记，2026-11-21，方案 §8.4 定稿）**：`core/llm.mjs` L27 硬编码「内核每 25 Hz……报时间」与实际 `clock_hz`（默认 30，可配 25/50/60）不符的口径债务（失真窗口横跨 M25→M22→M23）**本轮消除**——外置模板用 `{{clockHz}}` 占位符，内核把实际 `ClockHz` 传进生成请求，边车注入真值（验收 B1c/B2/R1b/R4：30 与 60 两档线上提示词都是实际频率而不是 25）。内置 v1 的 25 Hz 老口径**原样保留**——那是回滚基线（`llm_prompt=animation-v1` 或文件缺失时老行为不变，v1 §6.1 定稿）。连带项（教程/模板/样本的 25Hz 旧口径）已在 M22 C3 对齐。HANDOFF §5 第 6 项同步标已还。

**验收**：`tests/m24/run.mjs` **ALL PASS 64/64**（S 静态 14 + B 真边车 27 + R 真程序 14 + Z 现场 9；日志 `tests/m24/out/acceptance-run-m24.log`；假 OpenAI 接口 + 沙箱真边车 + 真 exe GUI 四跑，**不打真网关、不跑真生成、零 token**）：模板逐项断言（版本头/八段/音频字段/降级/性能预算/输出格式/契约/占位符）；**一次语法错触发重试并最终落盘**（B4a–f 恰好两次请求、第二次带「上次的问题：」、system/user 原样、边车级落盘；R2a–d 真程序链路重试后 `已换上 347230.js`）；**契约缺 3 标记也重试、第二次仍失败才报失败**（B5a–c 恰好两次、502 带缺失标记原文、不无限重试）；缺 1 标记不重试（B6）；`llm_prompt=animation-v1` 回内置（B7/R3，25 Hz 老口径 + builtin 日志 + 条目 prompt=animation-v1）；读不到文件回内置 + `llm: prompt builtin`（B8，模板临时挪走逐字节放回）；**{{clockHz}} 注入 30/60 两档真值**（B1c/B2/B3 非法 45 回落 30/R1b/R4）；音频就绪喂真摘要（B9 bpm=138 真值、352 chars ≤2KB）、没就绪不编数字（B10/R1c）；**日志无 key 硬断言**（B11 边车 + R5 真程序四跑全量）。回归（本轮真跑）：单测 **69/69**、m16b **43/43**、m14 **26/26**、m19 **49/49**、lib 自测 **27/27**（日志见 `tests/README.md` M24 轮表）；**其余套件按约定留到 M24→M29→M20 收尾统一跑**。现场：llm-keys.dat 284→284、用户 llm.json（active=magpie 双档案）/ini/core.db* 逐字节原样、既有表 schema 不变、audio_analysis 行数 1→1、lyric\ 6 份文件原位、无残留进程。**收尾修两个测试工具 latent bug（同类 Windows 隐藏文件坑，产品代码无关）**：`shieldLlm.restore` 的 `writeFileSync('w')` 对 Hidden 文件吃 `TRUNCATE_EXISTING` 的 EPERM（SecretVault 给密钥库加 Hidden；m23/m31 没踩是因为它们跑时程序没建密钥库、还原是新建不是截断）→ 先删再写 + `attrib +H` 还属性；`restore-llm-key.mjs` 的 `copyFileSync` 覆盖上轮隐藏残留同坑 → 先删再拷。lib 自测 18/27→27/27 复绿。**另如实记**：本轮一次 EPERM 曾使密钥库暂为 268B 测试库，已从 `.rescue` 逐字节还原 284B 并补 Hidden 属性、rescue 已删，最终 Z1 实证 284→284；与 HANDOFF H15 历史 EPERM 疑似同一根因（不过度断言），已在 H15 下交叉登记。**未跑项**：真生成（烧 token，约定不跑）、CPU 增量（无自动化口径，沿用 M22/M23 登记）。

**回滚**：ini `llm_prompt=animation-v1`（回内置旧提示词，老行为原样）；或删 `assets/prompts/lyric-animation.md`（读不到自动回内置）；整块 `git revert` 本次 commit。
**旧版**：v1 §6.1（行 617–636，细节权威，本轮照它：八段结构/占位符/重试语义/摘要形状/版本进条目）。

### 2.7 M25 · 下发频率 + 播放条 —— ✅ 已交付（`8a7d959` + `b84fcfb` + C3 本次提交，2026-11-21；原计划：1.5–2 天）

**交付了什么**（三个 commit，方案 `docs/M25-plan.md` §6，10 项决策 §8 定稿照抄执行）：

- **C1 `8a7d959`（10 文件 +987/−18）内核下发频率**：`Music.cs` 时钟重写——**专用线程 + 高分辨率 waitable timer（HIGH_RESOLUTION）+ `BeginInvoke(Normal)` 跑 Pump**，周期向下取整抵消调度延迟，零全局副作用（为什么必须重写见下面 H24）；`Engine.NormalizeClockHz` 白名单 **25/30/50/60 默认 30**，非法值记一条 warn 回落 30；`SetClockHz` **不 ApplyAll、不重建表面**（改频不重载壁纸、不断音乐）；`Sources/Surface/LyricOverlay` 扇出 `clockHz`；`MainWindow.PanelTickMs/SetMusicTickMs` 默认 **250** clamp **100..1000**；`penguin-clock` 加 `clockHz`、`penguin-ack` 加可选 `clocks` 计数（**只加不改**，契约 `penguin.lyric/1` 不升版本，老渲染器实测无报错）；`music: tick` 日志保持 1 s 一条（模数随 hz 变）。设置页未暴露、无 CLI（ini-only）。m25 C1 轮 **43/43**（8 SKIP 属 C2 判据）。
- **C2 `b84fcfb`（5 文件 +236/−62）面板手感**：`ui/app.js` 新增 `tickBase/seekHold/rafId/barWidth/lastTimeBucket` + `nowMs/interpPos/setTickBase/snapTo/paintPosition/progressLoop/ensureProgressLoop`；改 `applyMusicTick/applyMusicState/applyState/seekMs/pointerup/paintBar/updateProgress/updateLyrics/bindBar`——tick 只给基准，rAF 插值画位置，拖动/暂停/seek/换歌**立即吸附不回跳**；`S.settings` 加 `clockHz:30, musicTickMs:250`（**设置页零改动**）；`style.css` `.bar-fill` width:100% + scaleX(0) + origin left + will-change、`.bar-knob` translateX（每帧零重排）；barWidth 只在 render/resize 时量；rAF 离开 music/player 视图或 `document.hidden` 自停；时间文字 ≤10 Hz；歌词高亮吃同一条插值位置。
- **C3 本次 `M25:` 提交**：五份文档口径对齐（PLAN / upgrade-plan v3.1 / HANDOFF / README / tests README），产品代码零改动、不重编、不跑验收。

**验收**：`tests/m25/run.mjs` 最终 **ALL PASS 57/57，1 SKIP**（F CPU 增量无可靠自动化口径，如实未验证），日志 `tests/m25/out/acceptance-run-c2.log`。关键实测：**A4 err95=16.4ms / errMax=17.8ms**（门槛 <50，判**面板侧**插值误差，§8.5）；**A5 paint95=0.1ms / paintMax=0.5ms**（门槛 <2，判 **rAF 回调内 JS 耗时**，§8.6）；**D1 拖动 back=0、D2 暂停 frozen=true spread=0、D3 歌词点击 seek back=0、D4 换歌 back=0 reset=true**；A3 ticks=40/10040ms。**30/60Hz 各跑一次**：A 档（30Hz）桌面 ack clocks 斜率 **28.4Hz**；B 档（60Hz）ticks=40、err95=16.4、paint95=0.2、clocks **58.7Hz**；回滚档（25+1000）ticks=10、clocks **22.7Hz**。

**E 截图保守对照（口径原样记，§8.7）**：`tests/m25/out/e-default-ui.png`(227KB)、`e-rollback-ui.png`(227KB)、`e-default-desktop.png`(772KB)、`e-rollback-desktop.png`(783KB)，E1–E4 全 PASS。**回滚档只降基准更新频率（clock_hz=25 / music_tick_ms=1000），插值仍然开着——不是「关掉插值的对比」，真实差异被低估而非高估**（C5 实证：1Hz 基准下 err95 仍 16.2ms）。不加 debug 键，视觉对比留人工。

**🚨 重大环境发现（HANDOFF H24）**：Win11 24H2 上 `WM_TIMER` 量化到 **15.625ms 网格**，且**不再受 `timeBeginPeriod` 抬升**（空进程探针实证：`timeBeginPeriod` 返回 0 但无效）——**`DispatcherTimer` 永远到不了 30/60 Hz，项目一直以为在跑的 25 Hz 也从未真到过 25**。解法即 C1 的专用线程 + 高分辨率 waitable timer + `BeginInvoke(Normal)`；实测桌面实收 **30 档 28.7 / 60 档 59.2 / 25 档 23.9**。面板 250/1000ms 恰为 15.625 的整数倍所以一直没暴露；100ms 端被量化到 109.4ms（≈91 条/10s）。

**回归（C1、C2 两轮均逐个真跑）**：`core/test` **39/39**、`tests/m16b` **43/43**、`tests/m28` **42/42**、`tests/m33/run.mjs` **27/27**。**现场**：`llm-keys.dat` **284→284**、用户 `llm.json` 逐字节原样（active=magpie 双档案）、ini 逐字节还原且无 `clock_hz`/`music_tick_ms` 测试值、无残留进程。**M24 债务已登记**（`core/llm.mjs` L27「每 25 Hz」与实际 `clock_hz` 不符，归 M24 以 `{{clockHz}}` 注入修正，见 §2.6 与 HANDOFF §5 第 6 项，本轮不改代码）。

**回滚**：ini `clock_hz=25`、`music_tick_ms=1000` 即完整旧行为；只回手感单独 `git revert b84fcfb`（纯前端）。以下保留原计划与准备阶段记录。

`clock_hz` 默认 30（`Music.cs` 定时器 = `1000/clock_hz`）、`music_tick_ms` 默认 250、面板 `updateProgress()` 改 rAF 插值 + 进度条用 `transform: scaleX()`（不触发重排）；拖动/暂停/换歌不出现回跳。
**验收**：10 s 内 `musicTick` ≈ 40；进度条与真实位置误差 < 50 ms；DevTools 一帧 < 2 ms；30/60 Hz 各跑一次；截图对比 1 Hz 与 4 Hz+插值。
**旧版**：v1 §6.2（行 637–653）。

**本轮进展（2026-11-19）：M30 已入库（验收 ALL PASS 58/58），M25 编码冻结解除，可在干净基线上按 C1→C2→C3 开工。**（2026-11-18 定稿的准备内容原样有效，如下。）

- **实施方案已落盘并入库**：仓库 `docs/M25-plan.md`——函数/行号级现状盘点、逐文件改动清单、与 M30 未提交改动的重叠矩阵与衔接顺序、`fps`/`clock_hz`/`music_tick_ms` 三键契约（渲染帧率/时钟消息频率/面板推送间隔，互不混用）、M22 接口形状预留、commit 划分（C1/C2/C3）、回归风险与纪律清单。文中行号以当前工作区（含 M30 未提交改动）为准，M30 commit 后按函数名重新定位。
- **10 项设计决策已定稿**（2026-11-18，李先生授权 Alma 拍板；逐条理由见方案 §8）：
  1. `clock_hz` 用**白名单 25/30/50/60**，默认 **30**，非法值回落 30 并记一条 warn 日志；
  2. **设置页不暴露这两个键**，只走 ini（`SendState` 协议字段照加，供诊断）；
  3. `music_tick_ms` 默认 **250**，clamp **100..1000**（上限 1000 正好是回滚档）；
  4. `core/llm.mjs` L27 硬编码「每 25 Hz」**M25 不动**，登记为 M24 债务（见下）；
  5. 「位置误差 < 50 ms」判**面板侧**（画出位置 vs 最新 tick + 本地流逝的 p95）；内核侧误差只记录、不判定；
  6. 「一帧 < 2 ms」指 **rAF 回调内的 JS 耗时**（包 rAF 的方式量）；DevTools 全帧耗时只作参考记录，不作判据；
  7. 1 Hz 对比截图**走回滚档**（`clock_hz=25` + `music_tick_ms=1000`），**不新增 debug 键**；报告如实注明插值仍然开着，属**保守对照**（真实差异被低估而非高估）；
  8. **不加 CLI 覆盖**（不做 `--clock-hz`/`--music-tick-ms`），验收三档全走 shieldIni 临时 ini，跑完还原并摘测试键；
  9. `penguin-ack` 加**可选 `clocks` 计数**（累计收到的 penguin-clock 条数，OnAck 有则追加进 drift 日志；C1 实现，60 Hz 档桌面实收帧率由此可测）；
  10. **拆 3 个 commit**：C1 内核频率 / C2 面板手感 / C3 文档口径，不合并，每个独立可编译可部署。
- **M22 契约已前置定形**（M25 只定形状、不实现；方案 §4）：`penguin-clock` 加 `clockHz` 字段；M22 预留可选字段 `bands/energy/beat/audioIndex/audioPending`；边车 `POST /v1/audio/analyse {…,fps}`（`fps` = 内核请求时的 `ClockHz`，不再写死 25）、`GET /v1/audio/analysis` 回 `fps`；**缓存行 `audio_analysis.fps` 与当前 `clock_hz` 不符即作废重析**（默认 25→30，M22 落地时旧缓存自然失效、无迁移）；**`penguin.lyric/1` 契约不升版本**，新字段都是可选加字段，老渲染器忽略即可。
- **验收脚本骨架已就绪、未执行**：`E:\tools\media-test\m25\run.mjs` 与 `E:\tools\media-test\m25\m25-drive.js`（**按 M30 惯例留在仓库外**，不进仓库；仅 `node --check` 语法解析过，连 `--dry` 都没跑）。正式执行安排在 M25 C2 落地、build.cmd 部署之后。**v2.8 注：M32 落地后按 §2.12 新规则，这套骨架届时搬进仓库 `tests/m25/`，不再留仓库外；`docs/M25-plan.md` 里「验收脚本留仓库外」的老惯例文字本轮不改，M25 开工时按新规则走。**
- **M24 债务登记**：`core/llm.mjs` L27 的 SYSTEM 提示词硬编码「内核每 25 Hz」，与 M25 后的实际 `clock_hz`（默认 30，可配 25/50/60）不符；失真窗口横跨 **M25→M22→M23**，直到 M24 外置模板用 `{{clockHz}}` 注入实际值才消除。归 **M24** 修（llm.mjs 是 M24/M29 互斥文件，M25 不伸手），且 **M25 的 C3 commit 时必须同步写进 `HANDOFF.md` 的 M24 条目**，别让它跨模块丢失。
- **M30 验收（如实记录，含首轮）**：首轮 `E:\tools\media-test\m30\acceptance-run.log` 尾部 **`12 FAILURE(S) (47/59)`**——大头是 E5「找到面板窗口（标题「企鹅壁纸」）」定位失败，连锁 E6 / F1~F6；另有 B2（置顶关时歌词仍可见）、C7（重启后歌词仍浮在记事本上）两条真判据失败。**返工后于 2026-11-19 通过：`m30/run.mjs` ALL PASS (58/58)**（日志 `m30/acceptance-run-m30fix4.log`）；过程中修的两个真问题（`_shown` 初值早退、Win11 26H2 开始菜单并入 `SearchHost` 的断言假阴性）见 `PLAN.md` M30 行与 `HANDOFF.md` H20/H21；真点开始菜单（E2b/E3b）、锁屏让路、托盘勾选态、多屏每屏一层四项**未验证**。
- **开工前置条件（2026-11-19 已全部满足）**：M30 返工通过验收 ✅ → **7 个文件一次 commit**（6 个跟踪文件改动 + 新文件 `src/LyricOverlay.cs`，随本次 `M30:` 提交）✅ → 工作区干净 ✅ → M25 在干净基线上按 **C1→C2→C3** 开工。仍**不开并行线**（`MainWindow.cs`/`app.js` 互斥）。

### 2.8 M26 · 设置页 UI 重排 —— ✅ 已交付（`b463686`，2026-11-17）

音源脚本改两行卡片（名字 + 平台徽标，右侧运行状态，操作收进「…」）；右侧详情改 key-value 表；层级/按钮/窄窗（1080×680）适配；`—` 空值都给解释；移除是 danger 且有确认说明。**注意**：AI 区块在 M16 已经重排过，这一轮只动音源卡片、右侧信息与整体层级。
**验收**：`E:/tools/media-test/m26/run.mjs` **58/58**、两张截图（`m26/settings-1360.png`、`m26/settings-1080.png`），3 个脚本（含 68 字超长名、6 平台）一个都没溢出、Tab 顺序就是文档顺序、开关与 lx list 行为不变。逐条日志见 `PLAN.md` 的 M26 行与 `README.md` 的验证表。
**实际做法与规划的差别**：操作没有收进「…」，而是留在每张卡片第二行（开关 + 「移除」）——两个动作本来就少，藏起来反而多点一次；「移除」用 danger 色并在 `?` 里写明「只是挪进 `removed\`，不删文件」。
**旧版**：v1 §6.3（行 654–672）。

### 2.9 M29 · 情绪画像 + 两段式生成 —— ✅ 已交付（2026-11-24 收尾第八步：主观记录获用户确认「我觉得可以了」，2 首口径完成；技术判据见第七步实测。以下保留过程记录）🚧 C1+C2 代码已交付、H27 已修、收尾第二/三/四/五步已跑，第六步修好截图测量路径（2026-11-24）：第五步真生成首次成功（落库/H2/H3 达成），第六步定性截图失真为产品 bug（H32）并修 + shot-path 零 token 入口 23/23；**像素 h/j 与 H1 需新预算 4 发重生成才能验**（未标 ✅；原计划 2–3 天）

Pass 1（`core/mood.mjs`）出 `{label, valence, arousal, palette[], sections[{name,start,end,intensity}], motifs[]}` → 进 `library.json` 的条目（可显示、可手改、可「重新分析」）→ Pass 2 带画像写渲染器（提示词要求把 `palette` 色值与 `sections` 强度真用上）。没有音频时由 Pass 1 按歌词估并写明依据；Pass 1 坏 JSON 走启发式（`mood: fallback heuristic`）；`llm_mood_pass=0` 回单段。
**验收**：假模型断言 Pass 2 的 user message 含 `palette/sections/motifs/label`；悲/燃两首 fixture 的 `arousal` 差 > 0.4、色相差 > 60°；同一首歌主歌 vs 副歌截图强度明显不同；`llm_mood_pass=0` 只发一次请求；5 首主观记录进 `PLAN.md`。
**回滚**：`llm_mood_pass=0`、`llm_prompt=animation-v1`；`mood` 只是条目字段，删掉不影响播放。
**旧版**：v1 §6.6（行 712–776）。

**C1 进展（2026-11-22，本次 `M29:` C1 提交，不标 ✅——Pass 2 带画像生成与真生成验收属 C2）**：

- **交付了什么**：新 `core/mood.mjs`（Pass 1：画像提示词 + `validateMood` 校验收口 + `heuristicMood` 启发式 + `createMood` 调用器，零 npm 依赖，复用 `llm.mjs` 的 `endpointOf/lyricText/audioSummaryOf`）；`core/api.mjs` 加路由 `POST /v1/llm/mood`、`core/index.mjs` 装配 `createMood({log,audio})`；内核 `src/Core.cs` `GenerateMood`（与 animation 同一超时口径，抽出共用 `LlmPost`）、`src/MainWindow.cs` 生成链路插 Pass 1（`llm_mood_pass` 开关 + 缓存复用 + 画像随条目落定）与「手改/重新分析」两命令、`src/LyricLibrary.cs` 条目 `Mood`/`MoodAt` 字段 + `SanitizeMood` 手改收口；面板 `ui/app.js` 画像徽标 + 详情键值表 + 手改表单 + 「重新分析情绪」按钮、`ui/style.css` 配套样式。**外置模板 `assets/prompts/lyric-animation.md` 本轮未碰**（Pass 2 对照表与带画像规则属 C2，M24 基线原样）。
- **画像字段与取值约束**：`{label（非空≤40）, valence/arousal（0–1）, palette（恰好 3 个 #rrggbb，#rgb 自动展开）, sections[{name,start,end,intensity}]（非空、start<end、按 start 排序后相邻不重叠、intensity 0–1）, motifs[{keyword,visual}]（非空，收字符串或对象）}`；可选 `labelEn/bpm/avoid/basis/source`。兼容 v1 原文别名 `sections[].from/to/label`→`start/end/name`。**校验不合格回 null → 直接退启发式，不重试**（v1 §6.6）。
- **启发式回落**：任何 Pass 1 失败（连不上/HTTP 错/200 包错误/坏 JSON/校验越界）都**只发一次请求**后退启发式，日志原文 `mood: fallback heuristic`。有真分析用真数字（arousal≈BPM+能量+节拍密度、valence≈亮度=高频 3 段占比、段落按 4s 能量窗）；没音频按歌词关键词估并 `basis` 写明依据（命中哪些词/行密度/段落按行间隔>2.5s 切），**不编 BPM**。
- **库条目与面板三件事**：画像进 `library.json` 条目 `mood`+`moodAt`（只是元数据，不改匹配/去重/D11 优先级）；面板**可显示**（列表徽标 + 详情 label/明暗/唤醒/色板/段落/母题/依据/来源）、**可手改**（`libraryMoodSet`，`SanitizeMood` 越界钳制、缺四样拒收，标 `source=manual`，只改元数据不重写动画）、**可重新分析**（`libraryMoodReanalyse` 重跑 Pass 1，手动动作不受开关限制）。再生成默认复用画像（`mood: reuse cached profile`），只发 Pass 2。
- **开关**：ini **`llm_mood_pass`**（默认 1=开；**`=0` 回单段**——生成只发一次请求，M24 行为原样，条目不带画像）。开关名以 v1 §6.6 原文核实（工具输出里被脱敏成占位符，代码/文档一律写真名 `llm_mood_pass`，S8 专门断言产品文件无占位符字面量）。
- **验收**：`tests/m29/run.mjs` **ALL PASS 56/56**（S 静态 8 + B 真边车 20 + R 真程序 19 + Z 现场 9；日志 `tests/m29/out/acceptance-run-m29-c1.log`；假 OpenAI + 沙箱真边车 + 真 exe GUI 六跑，**不打真网关、不跑真生成、零 token**）：形状与取值范围（B1）、坏 JSON 退启发式 + 日志原文 + 只发一次（B2）、没音频按歌词估写明依据/有音频喂真摘要不编数字（B3/B4）、燃/悲两档 arousal 差 **0.62>0.4**、色相差 **168°>60°**（B5）、animation 单段不变（B6）、**`llm_mood_pass=0` 只发一次请求硬断言 calls=1**（R1a）、开着两段 600+8000 画像落库（R2）、复用只发一次 moodAt 不变（R3）、**面板三件事真程序驱动**（R4a 显示 / R4b 手改「手改测试」落库 / R4c 重新分析恰好一发 600 / R4d 落库）、**D11 绑定/歌名档不受影响**（R5a 按绑定 / R5b 按歌名）、日志无 key 硬断言（B8/R6）。
- **回归（本轮真跑，只跑直接受影响的）**：单测 **94/94**（69 旧 + 25 新 mood，`tests/m29/out/regression-core-test.log`）、m16b **43/43**（`tests/m16b/out/acceptance-run-m29.log`）、m24 **64/64**（`tests/m24/out/acceptance-run-m29.log`，提示词链路直接受影响）；**其余套件按约定留到 M24→M29→M20 收尾统一跑**——不是漏跑。
- **现场**：llm-keys.dat **284→284**（只 stat）、用户 llm.json（active=magpie 双档案）/ini/core.db* 逐字节原样且 ini 无 `llm_mood_pass` 等测试值、用户库实测 9 张表原样（原 8 + M22 的 audio_analysis，零污染）、既有 8 张表 schema 不变（上一轮写的「60 张」是测试沙箱库的表数，不是用户库，本轮更正）、audio_analysis 行数 1→1、lyric\ 6 份原位、lx\ 与 ini.bak-* 原位、无残留进程。
- **未跑项（别写成已验证）**：Pass 2 带画像生成（提示词注入 palette/sections/motifs + `// MOOD:` 头 + 对照表）、真生成（烧 token）、主歌 vs 副歌截图强度对比、5 首主观记录——**全属 C2**。
- **回滚**：ini `llm_mood_pass=0`（单段，M24 行为）；`mood`/`moodAt` 只是条目字段，删掉不影响播放；整块 `git revert` 本次 commit。

**C2 收尾进展（2026-11-22，本次 `M29:` C2 提交，不标 ✅——真生成验收被 H27 阻塞）**：

- **交付了什么**：`core/llm.mjs` `moodUsable`（label/palette 恰好 3 色/sections/motifs 四样缺一不可，缺了当没有画像）+ `moodPromptBlock`（画像 JSON **原样**进 user message 的「已确认的情绪设定（情绪画像 JSON，必须遵守）」段 + v1 五条要求：色彩只用 palette、运动跟 arousal、按 sections intensity 分段且切换点对得上 doc.lines[].start、motifs 挑 2–3 个做视觉母题、规避 avoid + 首行 `// MOOD: <label> · <bpm> BPM · 副歌加强` 头要求）；`buildMessages` 加 `mood` 参数，合格才注入、只进 user 不动 system；外置模板 `assets/prompts/lyric-animation.md` 加「情绪画像（Pass 2，可选）」段 + 六行「情绪 → 视觉」对照表（悲/静/甜/怅/燃/躁 × 色温/运动/速度/排版/粒子密度，下限提示最终以画像为准）+ 输入说明/输出格式/自检清单同步；内核 `MainWindow.BeginAnimation` 把 `_pendingMood`（Pass 1 新分析/缓存复用/手改）随请求 `mood` 字段交边车（日志 `mood: pass2 with profile (label=…)`）；`LyricLibrary.GenerateFile` 补 `entry.Style = ReadStyleLine(path)`（`// MOOD:` 头生成后列表直接可见，C2 验收 R2h 抓住的漏手）。**没有/不合格画像整段不出现，M24 单段行为原样**（`llm_mood_pass=0` 与 `llm_prompt=animation-v1` 回滚语义不受影响）。
- **驱动补齐入库**：`tests/m29/m29-real-drive.js`（设置页→预设 magpie 免 key→填真网关/模型→AI 写动画→「正在分析情绪/正在生成」后暂停音乐（m31 缓解，避 §4.5 第 8 条 5XX 崩溃）→等结论 quit 早退；安全计数 660→**1320s** 对齐 llm_timeout=600 两 Pass 串行）+ `tests/m29/m29-seek.js`（30×300ms seek 钉段中点，8s 处 `--lyric-shot` 截该段画面，零 LLM）。`run-real.mjs` 沙箱 ini 加 **`llm_timeout=600`**（上轮燃 Pass 2 撞 300s 默认超时；只改沙箱，用户 ini 有盾）、跑窗 780→**1400s**；tests/README「驱动待补、跑不完整」警示已除。
- **假模型验收**：`tests/m29/run.mjs` **ALL PASS 69/69**（S11+B26+R23+Z9，含 C2 注入断言：user message 四字段齐全/五条要求/`// MOOD:` 头真值/无画像不注入/system 原样/请求真带 mood/复用缓存照样注入）；core 单测 **106/106**（+7 C2 注入）。
- **真生成 4 发实测（预算恰好用尽，B1 恰好 4 请求/B2 无重试/B3 无 key 85146 chars）**：燃 `wy:347230` Pass 1 **63.2s `finish=stop` `source=pass1`** label=燃 valence=0.48 arousal=0.72 palette=[#10233f,#ffcf6b,#f2f7ff] tokens=28816/4142（reasoning 3402，正文 1315ch）；燃 Pass 2 **302.3s 失败 `Headers Timeout Error`，无产物**；悲 `wy:65538`（好久不见-陈奕迅）Pass 1 **35.9s `finish=stop` `source=pass1`** label=怅 valence=0.34 arousal=0.26 palette=[#223044,#c99a62,#efe6d8] tokens=36383/2312（reasoning 1795，正文 1047ch）；怅 Pass 2 **302.1s 失败 `Headers Timeout Error`，无产物**。两发 Pass 2 都真触发 C2 注入（`mood: pass2 with profile` + `llm: prompt animation-v2`），生成期间音乐已暂停（`music: panel pause`）。日志 `tests/m29/out/real-gen-{ran,bei}.log`/`real-console.log`/`real-summary.json`。
- **阻塞根因 H27（新发现产品缺陷，本轮未修）**：Node fetch（undici）**headersTimeout 默认 300s** 独立于 `AbortSignal`（=llm_timeout=600）——网关非流式（`stream:false`）响应头要等模型写完才发，>300s 先被 undici 掐断；**M31 钳制上限 300→600 对非流式 >300s 是死代码**（此前锚 174.6s/H26 验证 28–33s 都在 300s 内没暴露）。连带：错误 `name != AbortError` 落「连不上模型接口」分支，M31 超时文案/`retryable:false` 语义没走到（默认也不重试，预算未扩大）。修法方向：chat 路径改 `node:https` request（自管整体超时）或 `stream:true`+SSE 聚合；零 npm 下无公开 undici Agent 可配。**归后续单独一轮 + 复跑真生成 4 发（需用户批准预算）**。HANDOFF §4.4 H27 / §4.5 第 12 条。
- **未跑到（不写已验证）**：主歌 vs 副歌截图像素断言（ink ≥1.25 倍且差 ≥200/整帧差 ≥0.5%/均值方差）、跨首截图色相直方图 L1 ≥0.3（H1）、产物 `// MOOD:` 头 + palette/intensity 命中落库（G-e/f）、截图跑零 LLM（G-g）。**画像层补充证据（真 Pass 1，非截图级）**：arousal 差 **0.46>0.4**；主歌 vs 副歌 intensity 燃 0.32–0.42 vs 0.78–0.80、怅 0.28/0.34 vs 0.68/0.72；跨首 palette 色相差 **[0] 0.5°/[1] 7.9°/[2] 179.6°**——真模型两首都选深蓝+暖金，主色色相差远小于 60°，如实记（假模型轮 168° 是启发式数字，口径不同不混写）。
- **套件终值 15/21（6 FAIL）**：G-ran-a/d、G-bei-a/d（生成失败无产物无条目）、H1（缺截图）、**Z8（测试口径误报已修）**——`core/lx.mjs writeCache()` 每次 fork lx-host 无条件刷新 `lx\.cache\星海音乐源.js`（程序自身运行时行为，用户放歌同路径），sha256 与源逐字节一致（1f1aa475…）仅 mtime 变；Z8 改排除程序自有 `.cache` + 加「缓存副本与源逐字节一致」正向断言。**15/21 是修前真跑值，不改写**。
- **2 首口径（如实）**：v1「5 首主观记录」本轮只计划做 2 首（悲/燃，token/时间成本，用户已知情批准 4 发），**因 H27 实际 0 首完成完整生成**——不写 5 首已做，也不写 2 首已做。
- **现场（Z1–Z7/Z9 PASS）**：llm-keys.dat **284→284**、用户 llm.json（active=magpie 双档案）/ini/core.db* 逐字节原样、用户库 **9 张表** schema 不变、audio_analysis 行数 0→0、用户 lyric\ 6 份逐 sha256+大小+mtime 原位（真生成产物全在沙箱零污染）、无残留进程。开跑前清上轮被杀遗留空壳 `backup/real/`（零文件）+ `restoreShieldOrphans()` 归位一次顶层 Fatal 遗留的 ini/llm.json/keys 孤儿（挪盘盾兜底生效）。
- **回滚**：ini `llm_mood_pass=0`（单段 M24 行为）、`llm_prompt=animation-v1`；`mood`/`moodAt` 只是条目字段删掉不影响播放；整块 `git revert` 本次 commit。

**H27 收尾第一步进展（2026-11-23，本次 `H27:` 提交，仍不标 ✅——真生成复跑是第二步，另派未跑）**：

- **H27 传输层已修（修法用户已定方向，未改道）**：`core/llm.mjs` 新导出 `transportJson`（**node:http/https 按 endpoint 协议选模块**），`generateOnce`（Pass 2）与 `mood.mjs` Pass 1 都改走它；**`stream:false` 与响应 JSON 形状不变 → 全套假服务器（m19/m24/m29/m31）零改动**，零 npm 依赖。超时完全由 `llm_timeout` 的一个整体 timer 控制（连接/等响应头/收正文，node:http 客户端无隐式 headersTimeout），到点 `request.destroy()` 并以 `name='AbortError'` 拒绝 → M31 超时文案分支（kind=timeout/retryable:false/不重试）与 mood 退启发式分类原样照走；`agent:false` + 单一 `finish()` 收口（无悬挂句柄、无二次 reject）。`GET /models` 与 test ping 保留 fetch（固定短超时 2–60s/30s ≪ undici 300s，理由写在文件头）。M31 钳制线 5..600 默认 300 原样。
- **「>300s 隐式上限已消失」证明口径**：新套件 `tests/m31/h27.mjs` **ALL PASS 31/31**（日志 `tests/m31/out/acceptance-run-h27-final.log`，EXIT=0）——T1 假服务器故意延迟**响应头 305s**（> undici 隐式 300s）+ `timeoutMs=600000` → 沙箱真边车 **305.0s 后 HTTP 200 拿到 733 字符脚本、恰好一发**（一次真等待 N=1；旧传输同场景实测必死 ~302s，H27 发现证据）；T2 挂死 5s 档 5020ms 触发走 M31 文案、绝不「连不上模型接口」、服务端见 socket close；T3 mood 慢头成功/挂死退启发式；T4 长请求后边车照常服务、无 unhandled rejection、EOF exit 0。单测 +10（`llm-transport.test.mjs`）：计时器捕获证 999000→600000ms 注册、fetch 间谍零调用、https 自签 fixture 证书、句柄/rejection 收口。首轮 26/31 的 5 条失败全是测试侧（并行撞盾 4 + T1d 日志窗口 1），修后单独重跑全绿（HANDOFF H30 登记）。
- **m19 假服务器已修（修法用户已定方向：按内容分派，不按位置排队）**：位置队列整个删掉——Pass 1 按 system「情绪分析师」/user「情绪画像 JSON」识别回固定合格画像（不占 Pass 2 状态）；Pass 2 按「歌 + 盘上状态」幂等阶梯；401 场景全局拒。**产品判据一字未动**，复跑 **49/49**（M19_EXIT=0，绑定/去重/401 恢复有效验证）。判据/驱动变更登记见 `tests/README.md`。
- **回归（本轮逐个真跑）**：core **114/114**（+10）、m29 假模型 **69/69**、m24 **64/64**、m31 **48/48**（GUI B 组 300s 真超时走新传输端到端照过）、m16b **43/43**（EXIT 全 0）；m19/m29/m31 驱动 SELECT 分支（M34 适配）本轮真验；其余套件按约定留收尾统一跑。
- **现场**：keys 284→284、llm.json/ini/core.db* 逐字节、9 张表、list__name_love 26 首（readOnly）、lyric\ 6 份原位、shield manifest 空、套件本地备份无遗留、无残留进程。
- **下一步（收尾第二步，另派）**：复跑真生成 4 发（需用户批准预算），达成主副歌像素/跨首色相/产物落库验收后 M29 才标 ✅——**本轮未跑不写已验证**。

**收尾第二步进展（2026-11-23，本次 `M29:` 提交；真生成 4 发复跑 + 色相提示词；仍不标 ✅）**：

- **任务 A：改提示词，不放宽判据（用户决定）**。上轮真 Pass 1 两首都选「深蓝主色 + 暖金强调」（palette 色相差 [0]0.5°/[1]7.9°/[2]179.6°，主色差远小于 60°）。本轮 `core/mood.mjs` `MOOD_SYSTEM` 加「配色分离」硬约束：**主色 palette[0] 色相 H（HSV）按情绪落区**——arousal≥0.6 → 暖区 H∈[0,60] 且 S≥0.55；arousal≤0.4 → 冷区 H∈[180,270] 且 S≤0.60；0.4<arousal<0.6 → valence≥0.5 暖粉区 H∈[300,360]、valence<0.5 灰绿区 H∈[90,180]；**强调色 palette[1] 与主色环形差 min(|ΔH|,360−|ΔH|) ≥90°**；点缀 palette[2] 近白/近黑（S≤0.15）；点名禁「深蓝底 + 暖金强调」万能模板（高唤起主色必须暖、低唤起主色必须冷）；**basis 必须写明主色色相度数与情绪区**。示例 JSON 同步换合规暖主色样例（arousal 0.72 / palette [#ff7a1a,#1f6f8f,#f2f7ff]）。**判据 ≥60° 一字未动**；启发式 LABEL_PALETTES 不改（回落路径，其 [1] 分离本就过 B5b）；`assets/prompts/lyric-animation.md` 未碰（Pass 2「色彩只用 palette」原样传导，version 仍 animation-v2，m24 判据不受影响）。单测 +1（分区规则进 system + 示例主色自合规），core **115/115**。
- **真生成复跑（计划 4 发；产品 M24 质量重试自动逼出 2 发，实际 6 发，如实报不静默扩大）**。沙箱 `llm_timeout=600`，预检零 token 通过。逐发实测（日志 `tests/m29/out/real-gen-{ran,bei}.log`/`real-console.log`/`real-summary.json`）：

| 发 | 耗时 | finish/source | tokens p/c | 产物 | 结果 |
| --- | --- | --- | --- | --- | --- |
| 燃 Pass 1 | 47.1s | stop / pass1 | 29221/2876（reasoning 2278） | 画像 1146ch | ✅ label=燃 v0.46 a0.68 palette=[#e8561a,#1f4f8f,#f2f7ff]（basis：主色 H=18° 暖区，强调色 H=214° 差 164°） |
| 燃 Pass 2 首发 | 299.5s | finish 未落日志（Pass 2 无 diag） | 38816/34238 | 22107ch | ❌ syntax「Unexpected end of input」→ 质量重试 |
| 燃 Pass 2 重试 | 196.7s | 同上 | 41168/24530 | 23037ch | ❌ 仍 syntax → 失败 |
| 悲 Pass 1 | 52.5s | stop / pass1 | 36788/3246（reasoning 2532） | 画像 1239ch | ✅ label=怅 v0.45 a0.32 palette=[#5c7f94,#c97b3f,#f5f2ec]（basis：主色 H≈202° 冷区 S≈0.38，强调色 H≈26° 环形差≈176°） |
| 悲 Pass 2 首发 | 536.7s | 同上 | 46358/34681 | 22209ch | ❌ syntax → 质量重试 |
| 悲 Pass 2 重试 | ≥123.4s 未完成 | — | — | — | ❌ 内核 660.1s 等待窗到点「边车没有响应（ready）」（边车没崩） |

- **H27 修复在真生成上成立**：Pass 2 首发 299.5s/536.7s（>300s）都拿到完整响应体，不再有 `Headers Timeout Error`（旧传输同场景必死 ~302s，上轮证据）。
- **真实色相差（画像层，真 Pass 1 输出）**：燃 hues 17.5/214.3/216.9、怅 hues 202.5/26.1/40.0 → **[0]175.0° / [1]171.8° / [2]176.9°，三个口径全部 ≥60° ✅**（假模型轮 168° 是启发式数字，口径分开不混写）。两首 basis 都引用分区规则原文——**提示词起效有直接证据**。**arousal 差 0.68−0.32=0.36 < 0.4，本轮未达成**（上轮 0.46；模型逐轮波动，判据不动如实记）。
- **未达成（不写已验证）**：Pass 2 产物（两首都没写出合格脚本）→ 主副歌像素断言（G-h/i/j）、截图跑（G-g）、落库断言（G-d/e/f，`// MOOD:` 头进 style）、H1 截图色相直方图**都没跑到**；H2（本轮新增：落库画像 palette[0]/[1] 环形差 ≥60° 执行断言，21→22 条）因缺落库画像 FAIL。**真套件终值 13/22（9 FAIL，REAL_EXIT=1）**；B1 按 asking 计数 PASS（2+2）但实际网关 6 发——计数缺口登记 `tests/README.md`（G-b retry=1×2 与 B2 已抓住重试，预算未静默扩大）。**「5 首主观」：计划 2 首，实际完成 0 首完整生成**。
- **新发现（产品侧，本轮不修，HANDOFF §4.5 第 13/14 条）**：① Pass 2 疑似 max_tokens=8000 正文截断（三次输出 ~22–23k chars 全「Unexpected end of input」；H26 已证网关 max_tokens 记正文；**Pass 2 无 finish_reason diag 日志，定性证据不足不猜死**——先加 diag 再定性再修）；② 内核动画等待「llm_timeout+60s 宽限」在质量重试时不够（悲 660.1s 窗到点，边车没崩是内核先放弃）。
- **回归（本轮逐个真跑，串行）**：core **115/115**（+1）、m29 假模型 **69/69**、m19 **49/49**、m24 **64/64**（EXIT 全 0，日志 `tests/out/m29-close2/`）；**m22 C1/C2/C3 按条件不跑**（渲染相关零改动：assets/lyric、src 渲染路径、core/audio.mjs 未动）；其余留收尾统一跑，不是漏跑。
- **现场**：keys **284→284**、ini **396B sha `a50fb66ebfc9…`** before/after 逐字节（**H31 新基线，别再拿 431B 当基线**）、llm.json 506B（active=magpie 双档案）、core.db* 逐字节、**9 张表**、`list__name_love` **26 首**（readOnly）、lyric\ 6 份逐 sha256 原位、lx\ 原位、ini.bak 原位、shield manifest 空、各套件本地备份无遗留、无残留进程。**全程无盾不起 exe（H31 铁律），互斥核用 tasklist**。
**收尾第三步进展（2026-11-23/24，本次 `M29:` 提交；截断定性/修 + 内核等待窗 + m31 回归定性 + run-real 4 发验证；仍不标 ✅）**：

- **截断假设证实（pass2 diag）**：`generateOnce` 加 Pass 1 同款诊断日志（`llm: pass2 diag finish=… contentChars=… reasoningChars=… maxTokens=… usage=…` + `llm: pass2 raw(Nch)` 脱敏头700尾500，key 一律 `[redacted]`）。真网关单发定性（燃 wy:347230，画像 fixture，8000 档）：**`finish=length`，contentChars=22784、reasoningChars=82550，completion_tokens 32304 = reasoning 24302 + 正文 8002**——正文恰好撞 8000 上限（与 H26 同类：该网关 max_tokens 记正文、reasoning 另计），raw 尾停在 `postMessage)` 表达式中间。证据 `tests/m29/out/sidecar-p2diag/sidecar.log`。
- **修法①（maxTokens）**：默认 8000→**16000 两处同步**——`core/llm.mjs` 钳制默认 + `MainWindow.cs` ini `llm_tokens` 默认（内核每次显式发 maxTokens，只改边车不生效）；钳制 256..32000 不动。单测 +4（119/119），m29 假模型 R2b/R3a 同步 16000（变更登记 tests/README）。
- **修法②（内核等待窗）**：`Core.cs LlmPost` 改 **sidecarMs × 最坏尝试数 + 60s 宽限**（mood 1；animation 2〔M24 质量重试〕；retry 开且 models 有别的模型 4〔M16.5 换模型×质量重试〕，按请求推导不写死）。验收 `tests/m31/wait-window.mjs` **16/16**（llm_timeout=80 两发各 75s，真程序 150.2s 跑完质量重试——旧窗 140s 必死场景；本轮复跑仍 16/16）。
- **m31 回归定性（(a) 测试侧，产品判据一字未动）**：等待窗改后 m31 中跑 45/48，B 组三条超时文案断言取空。日志定性：内核 `19:15:04.360` 已 SendState「没成功：想了 300 秒…」（错误恰好 300.05s 到达，与 1260s 新窗无关），驱动 2s 链式轮询在剩余 28s 没醒来——隐藏页链式 setTimeout ~5 分钟进 Chromium intensive throttling。修驱动双通道（轮询 + MutationObserver + 心跳 + visibilitychange 探针，finished 门保音乐恢复恰好一次），`m29-real-drive.js` 同类加固；复跑 **48/48**（`19:27:37.106 llm: failed` → `.138 done via mutation`，32ms 捕获）。HANDOFF §4.5 第 15 条 + tests/README 驱动变更登记。
- **run-real 4 发验证（预算 2/6 起 → 6/6 用尽）**：**16/23（7 FAIL）**。两首 Pass 1 合格（燃 35.1s label=燃 a0.62 palette=[#d94a2b,#1f6f8f,#f2f7ff] / 怅 39.4s label=怅 a0.26 palette=[#477f96,#d98e4a,#f4f2ef]，finish=stop）；**两首 Pass 2 都恰好撞 600s `llm_timeout` 钳制上限**（600.05s/600.07s「想了 600 秒还没写完」，超时无响应无 finish_reason）——token 截断修掉了，但完整脚本（>8000 正文 token）生成时间 >600s，**新瓶颈是时间上限不是 token 上限**（HANDOFF §4.5 第 16 条；同轮 Pass 1 比上轮更快，网关不是整体变慢）。无产物落库 → G-a/G-d ×2、H1/H2/H3（缺数据分支）FAIL；主副歌像素 G-h/i/j、落库 G-d/e/f、H1 截图直方图**未跑到**；G-b/G-c ×2、B1/B2/B3、Z1–Z9 全 PASS。**Pass 1 画像层色相分离仍起效**（环形差 [0]173.2°/[1]168.6°/[2]179.1° 全 ≥60° 参考手算，提示词未退回；H2 落库断言本身因无条目未达成）；**arousal 差 0.36<0.4 连续两轮未达成**（判据一字未动）；「5 首主观」实际 **0 首**。逐发计数表（定性 2 + 燃 2 + 悲 2 = 6，重试 0）见 tests/README。
- **回归逐个真跑**：core **119/119**（+4）、m29 假模型 **69/69**、m19 **49/49**、m24 **64/64**、m31 **48/48**（驱动修后）、wait-window **16/16**。现场：keys 284→284、ini 396B sha a50fb66e 逐字节、llm.json 506B 双档案、core.db* 逐字节 9 表 26 首（readOnly）、lyric 6 份原位、manifest 空、本地备份无遗留、无残留进程；全程无盾不起 exe（H31）。
- **收尾第四步进展（2026-11-24，本次 `M29:` 提交；李先生拍板「模型可以换 deepseekv4.1falsh1017，其余按你想法来」）**：
  - **网关模型 id 核对（GET /models，零生成预算）**：裸 id `deepseek-v4.1-flash-1017` **不在**网关列表；真实 id **`bailian-token-plan/deepseek-v4.1-flash-1017`**（provider 前缀是网关口径，与 §0.4 记录逐字一致；display_name "DeepSeek V4.1 Flash 1017"，reasoning_levels 含 none/low——少思考类正对第三步病根）。网关共 6 模型；run-real preflight 加「id 必须在真实列表」硬闸（不在即停报实际列表，不烧 token）。档案只有一个模型格，Pass 1/Pass 2 同走沙箱档案模型（产品无分 Pass 配置），用户真 llm.json 零触碰。
  - **提示词 animation-v3（长度约束）**：「长度预算」段——整份脚本（含注释空行）目标 ≤12000 字符、硬上限 16000；段落差异参数化复用同一套绘制函数；注释只写必要处；长度与契约冲突时保契约；绝不中途截断。自检清单 +1 条。**硬契约一条未丢**（core 新单测逐项断言：四标记/30fps/2ms/bands 0–255/audioPending/主色≤2/三占位符/palette 限定）；MOOD_SYSTEM 配色分离未碰。旧版原样归档 `assets/prompts/lyric-animation-v2.md`，`readArchivedPrompt`：`llm_prompt=animation-v2` 回退（只认 animation-vN、版本头一致才认、读不到/不符落回外置默认、v1 回内置不变）。单测 +4=**123/123**。
  - **run-real 4 发（step4 账 cap=5）**：Pass 2 两发 **73.6s/74.6s 跑完 16000 额度但 HTTP 502 空回复**（正文 0 字符）——网关原话「an empty reply … the whole output spent on reasoning (the request's limit was 16000 tokens: raise max_tokens in the agent, or ask for less reasoning)」：**该上游把 max_tokens 记在 reasoning+正文合计上**（qwen 经同网关记正文、reasoning 另计——H26 口径不能跨上游搬运，HANDOFF §4.5 第 17 条）。Pass 1 2000 档同病：燃 502 空回复退启发式 label=甜、悲 `finish=length`（reasoning 1846+正文 154=2000，343 chars 截断）退启发式 label=静。**600s 时间瓶颈被换模型解决**（token 速率 ~4×：16000 token ~74s vs qwen >600s；钳制/判据一字未动），瓶颈转移到 token 额度口径。真套件 **16/23**（G-a/d ×2 + H1/H2/H3 缺数据 FAIL；G-b/c ×2、B1/B2/B3、Z1–Z9 PASS），像素/落库未跑到，「5 首主观」实际 0 首。
  - **余量 1 发改作定性（如实登记，总账 5/5 不扩）**：`tests/m29/step4-diag.mjs` 直连网关单发 max_tokens=32000（边车钳制上限档；不经 generate() 避免产品质量重试突破 5 发上限；提示词组装与产品同路 buildMessages/renderPrompt + 部署 v3 模板 + 画像 fixture）——**HTTP 200 / 68.5s / finish=stop / contentChars=8423**（v3 目标 ≤12000 达标，上轮 22–23k 的 ~38%）、reasoningChars=41130、usage completion=16348=reasoning **13207**+正文 3141、prompt 30726、total 47074；脚本语法 ok 零 warning、四标记齐全、`// MOOD: 燃 · 副歌加强` 头、palette 3 色值 + sections 6 强度值全命中、尾行 `})();` 完整。**定性：「flash+v3+llm_tokens=32000」对 Pass 2 成立**；16000 不够（reasoning 逐发波动：两发 >16000 全吃光、本发 13207+3141=16348 也超）。
  - **第四步补修·token 额度提档（2026-11-24 晚，本次 `M29:` 提交）**：依据上一条 32000 档定性实测（68.5s / 8423 chars 完整合格脚本），把两处默认提到位——`core/llm.mjs` 钳制默认 16000→**32000** + `src/MainWindow.cs` ini `llm_tokens` 默认同步 32000（内核每次显式发 maxTokens，只改边车不生效）；`core/mood.mjs` `MOOD_MAX_TOKENS` 2000→**8000**（Pass 1 画像在该上游同样被 reasoning 吃光）。**钳制 256..32000 与所有产品判据一字未动**，改的是定档常数。断言随定档对齐：core 4 条（llm.test 默认值/diag、mood.test 线上 max_tokens、llm-transport.test Pass 1 额度）+ m29 套件 2 条（R2b/R3a 写死 16000）。**真生成未复跑**（需预算；上轮末撞百炼配额 HTTP 429 insufficient_quota），**M29 仍 🚧**。
  - **回归逐个真跑**：core **123/123**（+4）、m29 **69/69**、m24 **64/64**（v3 口径同步）、m19 **49/49**、m31 **48/48**、wait-window **16/16**；m22 渲染零改动按条件不跑。现场 keys 284→284、ini 396B sha a50fb66e 逐字节、llm.json 506B 双档案、9 表 26 首（readOnly）、lyric 6 份原位、无残留；全程无盾不起 exe（H31）。
- **下一步（收尾第五步，需批准 + 新预算）**：① Pass 2 `llm_tokens=32000`（ini 可配、钳制内，已验成立，无需改产品代码）；② Pass 1 `MOOD_MAX_TOKENS` 2000→足够（产品常量）或边车发 reasoning 降档参数（网关支持 none/low，参数形状先对文档/实测核实不凭猜）；③ 修后复跑 run-real 4 发达成 G-d/e/f、G-h/i/j、H1/H2/H3（arousal 差 >0.4 判据一字不动）；④「5 首主观」按预算如实记。**全部达成才标 ✅**。**flash 模型使用建议（实测支撑）**：推荐 Pass 2 用 flash 类模型（快 ~4×、思考约减半、v3 下 8423 chars 合格脚本 68.5s），**但必须配 llm_tokens=32000**——该上游默认 16000 会被思考吃光回 502；Pass 1 在 MOOD_MAX_TOKENS 提档前不建议用该模型。用户配置本轮未碰，建议只是建议。

**收尾第五步进展（2026-11-24 晚，`847ac6a` `M29:` 提交；真生成首次成功；仍不标 ✅）**：token 提档落地（`llm_tokens` 默认 32000、`MOOD_MAX_TOKENS` 8000，断言随定档对齐），新账 step5 cap5 实发 4/5（燃2+悲2，零重试）。燃 `已换上 347230.js（13.0 KB，98.7 s）`、悲 `已换上 65538.js（11.7 KB，113.6 s）`，各恰好 2 请求；落库 d/e/f 两首全过、**H2 色相 ≥60° 与 H3 arousal 差 0.44>0.4 首次达成**。但真套件 28/37（9 FAIL）：截图跑没用上绑定档（缺 `(bound wy:` 行），像素 h/j 与 H1 是拿内置渲染器的无效截图算的数；产物随 shieldDir 归位丢失 → run-real 加**生成后立刻留档 out/products/**（只读拷贝）。细节权威 tests/README「M29 收尾第五步」专节。

**收尾第六步进展（2026-11-24 深夜，本次 `M29:` 提交；截图测量路径定性修复 + shot-path 零 token 入口；仍不标 ✅）**：
- **定性：产品 bug，不是工装问题（H32，原文证据见 tests/README 第六步专节）**。`SyncLyricLibrary` 只被 `PlayTrack`/`AfterLibraryChange`/`RebuildLibrary` 调用；CLI 自动播放（`--music-lx`）经 `SeedQueueFromOptions` 塞队列（`_now=track`）后从不走库匹配，`Engine.cs` 的 `--music-lx` 分支直接 `Music.Open`+`ResolveLyric` 绕开 PlayTrack——绑定档在库里却永远不应用，截图量到的全是内置渲染器。沙箱生命周期核实：shieldDir 套件级只建一次、run() 不重建，生成与截图之间沙箱没被清空；绑定持久化在 library.json 的 trackKeys，匹配键 source:id 不含 quality 后缀，与 `wy:347230:320k` 对得上——writeIni() 注释的假设作为产品意图成立，产品没执行。生成跑那行 `(bound wy:` 出自 `library: generated …`（生成完成消息）不是匹配行。**读法纠正**：`lyric: asking` 是取歌词文本（Engine.cs:316 → /v1/lyric，零 token），不是「又要去生成」；生成签名是 `llm: asking`/`mood: pass1 asking`，G-g 的零 LLM 子句其实一直通过。
- **修法（产品一处，判据一字未放宽）**：`SeedQueueFromOptions` 末尾补 `SyncLyricLibrary(track)`——CLI 启动的歌与面板播放一样走 M17「换歌换动画」；构造期安全（ApplyAll 空转、SendState 有 _uiReady 守卫、--lyric-layer 钉住优先照旧、歌词关着也写对 ini）。BUILD OK + DEPLOYED，部署哈希与 bin\ 一致。
- **新零 token 入口 `tests/m29/shot-path.mjs` ALL PASS 23/23（EXIT=0）**：已知内容假产物（标记色 #ff2fd6 + 随 positionMs 变宽进度条 + 当前歌词行）+ 正确绑定 library.json 进沙箱，verse=9250ms/chorus=60000ms 两跑：`(bound wy:347230)` 出现、零 LLM 零生成、seek 到位、无 failed、PNG 非空且标记色 4.313% 像素（量的就是绑定档）、lyric: layer 字节数与假产物一致、同一份产物两处复用、两帧差 1.418%（时钟真到两个位置）、Z 现场 7 条全过。用户 llm.json/keys 全程 shield（沙箱无 LLM 档案，结构上发不出请求）；音乐流走部署 lx\ 真音源（与 run.mjs R 组同路，非 LLM）。以后测量路径坏了零 token 立刻能发现。
- **D 项留档核实**：run-real 生成后拷 out/products/ 逻辑正确（scratch 逐行复刻 5/5：只读拷贝源不动、目录缺失 ENOENT 被 catch 不炸、无 library.json 产物照留索引跳过）。
- **回归（逐个真跑）**：core **123/123**；m29/m24/m19/m31 串行真跑（m29 **69/69**、m24 **64/64**、m19 **49/49**、m31 **46/46 + 2 SKIP**（`--no-gateway` 跳过两条真网关 smoke，判据未改，本轮禁真网关））。
- **像素 h/j 与 H1 现在不能验**：第五步产物已丢，需**新预算 4 发重生成**再跑 run-real（留档已就位，下次测量失败可零 token 重跑）。第五步那批 ratio/直方图数字作废，不许据此改渲染器或放宽阈值（HANDOFF §4.5 第 18 条）。「5 首主观」实际 0 首。**M29 仍 🚧**。

### 2.10 M30 · 歌词动画层置顶 —— ✅ 已交付（`61b2b43`，2026-11-19，验收 ALL PASS 58/58）

**交付了什么**：新 `src/LyricOverlay.cs`（每屏一个 `AllowsTransparency=true` + `Topmost` 分层窗口，承载 `WebView2CompositionControl`，`WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW` 点击穿透，实测 `lyric: overlay styles=0x080800A8`）；`Engine.SetLyricTopmost` 写 ini `lyric_topmost`、建/拆覆盖层不重建桌面页面；让路 = 面板前台（`Activated/Deactivated`）+ 全屏/锁屏（与 Surface 同一套 NotificationState，顺带修了 `SHQueryUserNotificationState` DllImport 错指 shcore 的老 bug）；单层画词 = 桌面 surface 收空文档（`lyric: desktop layer paused/resumed`）；时钟/文档/渲染器与桌面层同一份；面板设置页 + 音乐页横条 + 托盘勾选 + `--no-lyric-topmost` 三处入口同一个值。**spike 结论**（`m30/spike/`）：composition 与普通 windowed 控件都能真透出别的窗口（下层纯色 (255,0,170) 铺满、黑 0.000%），`DwmExtendFrameIntoClientArea(-1)` 40.87% 黑块排除，选 composition。验收 `m30/run.mjs` **ALL PASS (58/58)**（日志 `m30/acceptance-run-m30fix4.log`），证据数字、截图、回归与**未验证四项**（真点开始菜单 E2b/E3b、锁屏让路、托盘勾选态、多屏每屏一层）见 `PLAN.md` M30 行。以下保留原计划。

**要什么**：桌面上的歌词动画能**浮到所有窗口之上**（像歌词悬浮窗），开关就在面板上，点一下开、再点一下关，重启记得。`ini lyric_topmost=1`。

**为什么现在做不了**：歌词层是壁纸页面的一部分（网页壁纸直接注入；视频/图片由 `Lyrics.cs` 包成同页的临时页），而 `Surface` 被 `SetParent` 进 WorkerW —— 它天生在桌面图标下面，任何窗口都能盖住。

**做法**：
1. 新 `src/LyricOverlay.cs`：一个 `WindowStyle=None` + `AllowsTransparency=true` + `Topmost=true` + `ShowInTaskbar=false` 的窗口，里面一个 WebView2 只承载歌词页；四边贴工作区，每屏一个（先做"所有屏同层"）。
2. `WS_EX_TRANSPARENT | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW`：**点击穿透**，不然它会挡住桌面图标和游戏鼠标。
3. 时钟与文档复用现成的：内核已经在推 `lyricDoc` 与 `musicTick`，置顶层按 `t = 位置 + offset` 自己插值（和桌面层、播放页同一套），不再开一条时钟。
4. **同一时刻只有一层在画词**：置顶层开着时桌面层停止画歌词（省一份 GPU、避免重影），关掉立刻交还桌面层——这条最容易漏。
5. **让路**：全屏独占程序在跑时（复用 `pauseFullscreen` 的检测）置顶层隐藏、退出后回来；**面板自己在前台时也临时隐藏**（用户 2026-11-18 定：面板 `Activated` → `Hide()`，`Deactivated` → `Show()`，不压在面板下面；面板在托盘时保持隐藏）。
6. 开关落盘 ini `lyric_topmost`，入口三处同一个值：面板「设置 → 歌词」一颗开关（和「桌面歌词」并列）、托盘菜单一项、`--no-lyric-topmost` 临时关。
7. 说明文案：这是"悬浮在所有窗口上的歌词"，不跟随桌面、不参与壁纸切换、背景透明。

**验收**（`E:/tools/media-test/m30/run.mjs`）：点一下 → 歌词盖住浏览器仍可见、桌面壁纸不重载、音乐不断；再点 → 回到图标下面；重启后状态保持；开着置顶时桌面/任务栏点击照常（点击穿透）、鼠标划过不挡；全屏独占程序起来时自动隐藏、退出自动回来；两个 WebView2 同时跑 CPU 无明显上涨（桌面那份停止画词）；两张截图（置顶前/后）+ 日志 `lyric: overlay on/off`。

**回滚**：`lyric_topmost=0` 且不建窗口，等于没有这个功能。
**旧版**：无（新需求，不在 v1 里）。

### 2.11 M31 · Magpie 原生适配 —— ✅ 已交付（本次 `M31:` 提交，2026-11-20；原计划：约 0.5–1 天粗估，M32 之后、M25 之前）

**交付了什么**：产品 6 文件（`assets/llm-providers.json`、`src/LlmConfig.cs`、`src/MainWindow.cs`、`src/Core.cs`、`ui/app.js`、`core/llm.mjs`）+ 验收套件 `tests/m31/`（新规则首次适用：直接进仓库，不留 `E:\tools\media-test\`）+ 文档，一次 commit。三条缺口各自的修法与依据：

- **缺口 1（预设死路）**：magpie 条目 `keyRequired:true→false`，**目录 JSON 与 `LlmConfig` 内置兜底表两处同步**；不新造机制，复用 ollama/lmstudio 那条现成的免 key 通道（`KeyRequired(id)` 读目录 → `StartGeneration`/`TestLlmConnection` 的空 key 拦截自然放行 → 边车 `needBaseAndKey()` 只要求 base 非空 → `authHeaders()` 空 key 不发鉴权头）。base 仍留空（自建网关地址只有用户知道），空 key 时只要求 base 非空。面板密钥格提示改「Magpie 的 token（网关免 key 时可留空）」，说明文案同步。
- **缺口 2（占位符端口）**：`ui/app.js` 占位符与 `MainWindow` 空 base Toast 两处 `8080→3425`，加注「示例，以你网关实际端口为准」。纯展示层。
- **缺口 3（超时定档）**：C# 默认 `GetInt("llm_timeout", 180→300)`；边车钳制 `clampInt(timeoutMs, 5000, 300000→600000, 180000→300000)`，下限 5 秒不动。**依据写进代码注释**：qwen3.8-flash 实测单次 174.6s（reasoning 9710 tokens，2026-11-19），180 贴线、300≈1.7 倍余量；上限 600 给重推理模型留空间。**连带修**：`Core.cs` 内核动画等待原为固定 240s——比新默认 300s 还短，会先于边车挂断报「边车没有响应」；改为「请求里的 timeoutMs（同样钳 5..600s）+ 60s 宽限」。**超时不纳入自动换模型重试**（`retryable:false` + `kind:'timeout'` 显式标注），理由写进代码与文档：这是手动单次动作；超时时上游可能已消耗 token；Essential 档只有 2~3 并发，重试会挤占别的任务；换另一个慢模型多半照样超时。文案改人话 + 可操作建议：「这个模型想了 N 秒还没写完（地址）。可以在 penguin-wall.ini 里调大 llm_timeout（最高 600 秒），或换个更快的模型」。

**验收**（`tests/m31/run.mjs`，**ALL PASS (48/48)**，日志 `tests/m31/out/acceptance-run-m31.log`；假接口 + 真程序，GUI 实跑——不沿用 §0.4 那次边车直调结论）：

- **静态定档 7 项**：目录/兜底表两处 `keyRequired:false`、占位符与 Toast 3425、C# 默认 300、`Core.cs` 宽限 60s、边车钳制 5..600 默认 300。
- **边车直调 12 项**（真 `core/llm.mjs` + 假挂死接口 + 计时器捕获，不用真等 300/600 秒）：默认 300000 / 999000→钳 600000 / 1000→钳 5000，各证「abort 定时器注册在钳制值、文案秒数与建议正确、`retryable:false` + `attempts=1`、上游只收到一发」。
- **真网关 smoke 2 项**：边车 `listModels`/`test()` 以预设语义（`keyRequired:false`、无 key）打 `http://127.0.0.1:3425/v1`——6 模型、`test bailian-token-plan/qwen3.8-flash ok in 895ms`（verified=true，max_tokens:1 便宜请求；最终轮实测）。**真生成（174s+、烧 token）本轮未跑，如实标注**；生成链路由假接口 GUI 跑 A 覆盖。
- **GUI 真程序三跑 23 项**（部署副本 + 真边车 + 假 OpenAI 接口，`--music-lx wy:347230` 取词）：**A** 预设 magpie + 空 key——活 DOM 占位符 3425、「测试连接」`可用（12 ms）：magpie-m1`、「AI 写动画」`已换上 ai-lyric-….js`、`/models` 与 chat 都无 Authorization、日志 `llm: provider magpie keyRequired=False key=none`、`llm.json` 落 magpie 档案（不绕 custom）、截图 297KB（最终轮实测）；**C** 对照组——第一发 429 → `llm: retry magpie-m1 -> magpie-m2` 换模型重试成功（证明重试机制是好的，超时不重试是决策不是坏了）；**B** ini 不放 `llm_timeout`（吃 C# 默认）+ 假接口挂死——300 秒后面板 `没成功：这个模型想了 300 秒还没写完…调大 llm_timeout（最高 600 秒），或换个更快的模型`，**生成请求只发了一发**（`max_tokens>1` 计；测试连接的 `max_tokens:1` ping 不计）、全程无 `llm: retry`（C# 默认 300 端到端生效 + 不重试 + 文案，一次跑齐）。**B 组测试侧缓解**：生成开始后经面板 `{cmd:'music',action:'toggle'}` 暂停音乐、跑完恢复（日志 `music: panel pause` / `music: panel resume`）——避开 300 秒等待里流媒体上游 5XX 触发的既有边车崩溃（`core/fallback.mjs` ffmpeg 兜底 unhandled rejection → exit(1) 重启，HANDOFF §4.5 第 8 条，非 M31 引入、本轮未修产品）。
- **现场完整性 4 项**：`llm-keys.dat` 284→284 字节；用户 `data\llm.json` 逐字节还原（sha256 一致）；ini 逐字节还原且无 `lyric_topmost`；`lyric\`/`lx\` 用户文件清单（大小+mtime）不变、测试生成的 ai-lyric 文件收走。
- **回归**：`node --test core/test/*.test.mjs` **38/38**、`tests/m16b` **43/43**、`tests/m28` **42/42**。**未跑**：m10/m26（要使用者自备音源脚本）、m18/m19（要部署 lx + 网络真放歌）、m30（要音源脚本 + 网络 + ffmpeg + 约 5 分钟稳定桌面）——本轮未安排，前置见 `tests/README.md`，不写已验证。
- **过程记录**（四轮，产品行为始终正确，未因验收改产品）：**首轮 45/48**，三处全是测试侧断言问题——① C 组正则写死 `status=已换上` 开头，而重试成功的状态是「换了 magpie-m2 重试成功；已换上…」；② 「无 8080」静态检查误伤了新注释里的历史说明文字（改为只查旧占位符地址 `127.0.0.1:8080`）；③ B 跑期间面板窗口在桌面上可见，被外部点了一次「测试连接」（日志 `ui: ui: llmTest` 19:59:49，驱动文件里没有任何 llmTest 引用，排除自点），其 `max_tokens:1` ping 被误计为第二发生成——断言改为只数生成请求（`max_tokens>1`）。**第二轮 39/48**：假接口随机端口撞上 **6666**——WHATWG fetch 禁连端口表（IRC 端口），边车 fetch 直接回 `bad port`，A/C 整条链假失败（B 组端口正常，300 秒超时不重试行为再次验证通过）；fakeServer 加禁连端口回避（撞上就换一个再听），A 的落盘断言同时补上「刷新列表已存进档案」。**第三轮 45/48**：A/C 与其余全绿，B 在 ~227s 被**既有边车崩溃 bug** 打断——网易 CDN 5XX → `core/fallback.mjs` 的 ffmpeg 兜底转码抛 unhandled rejection → `core/index.mjs` exit(1) 重启，挂着的 LLM 请求被打死（面板报「边车没有响应（ready）」，B 三条断言 FAIL）；非 M31 引入，本轮不顺手修（HANDOFF §4.5 第 8 条）。**第四轮（最终轮）48/48**：按上轮已定方案在测试侧落地缓解——生成开始后经面板 `{cmd:'music',action:'toggle'}` 暂停音乐（MediaPlayer 不再读流，兜底转码无从触发）、跑完 toggle 恢复；B 完整等满 300 秒报超时、只发一发、无 retry、文案正确，全绿（最终日志即 `acceptance-run-m31.log`）。教训记三条：假接口端口要避开 fetch 禁连表；GUI 跑期间窗口可见，计数类断言要把外部可触发的旁路请求（测试 ping）排除掉；长等待用例要把可能拖垮边车的无关后台活动（流媒体播放）先暂停再等。
- **收尾修复（2026-11-20，`fix:` 提交，不新开里程碑、不改版本号与天数，产品代码零改动）**：M30 收尾用 `tests/lib/restore-llm-key.mjs` 还原密钥时，该工具走程序自己的 M16 ini→vault 迁移路径，**重建整个 `llm.json`、抹掉非 legacy 档案**——用户 2026-11-19 配的 Magpie custom 档案因此丢失（本轮独立核实：部署只剩 legacy，`savedAt 2026-11-19 21:25:04`；`E:\_rename-safety\llm.json.bak` 是切换前的也没有 custom）。两件事：① **工具已修**（HANDOFF H22）：迁移前原样快照 `llm.json`，迁移后把快照的 profiles/active 合并回去（快照优先），只让密钥库被修复；迁移失败把快照原样放回。新增回归自测 `tests/lib/restore-llm-key.selftest.mjs` **ALL PASS 27/27**（沙箱部署放系统临时目录——`E:\workspace` 带 Low IL 程序拒跑，H1；假数据/假密钥，legacy+magpie 双档案、active 不变、逐字段核对、DPAPI 解出假密钥证明密钥库正确还原、连跑两遍幂等、真部署只 stat/哈希核未被碰）；`shieldLlm()` 同步加固（挪走前读不出原件当场抛错、收尾写回重试 6 次+逐字节校验、仍失败落 `.rescue` 救援副本并大声 FAIL），m16b 回归 **ALL PASS 43/43** 本轮真跑验证（日志 `tests/m16b/out/acceptance-run-m31fix.log`）。② **用户 Magpie 配置已按 M31 预设路线恢复**（面板命令，不手改文件；key 留空走免 key 通道，密钥零触碰 284→284）：`llm.json` 现 **magpie+legacy 双档案、active=magpie**，magpie base `http://127.0.0.1:3425/v1`、model `bailian-token-plan/qwen3.8-flash`、模型列表 6 个（预设名「Magpie 聚合中转」显示，不再绕 custom），legacy 逐字段未动可切回；面板「测试连接」`可用（1270 ms）`、边车 `test()` **verified=true（706ms）**；恢复前备份 `E:\_history-safety\llm.json.before-restore-20261120.bak`（186 字节逐字节一致）；**真生成（174s+ 烧 token）未跑**。审查连带发现产品侧「迁移不校验 vault 写成功就删 ini 密钥」（`SecretVault.Save` 吞写失败），记 HANDOFF §4.5 第 9 条，本轮产品冻结未修。

**回滚**：magpie 条目改回 `keyRequired:true`（目录 JSON + 内置兜底表各一处）/ `llm_timeout=180`（ini 与代码默认）/ 钳制上限回 300 / 原占位符 8080。以下保留原计划。

**定位**：李先生问「把壁纸的 API 接口适配 Magpie 写入升级计划了吗」——此前只有 §0.4 调研档案，没有立成可执行待办，本节补上。部署现已走 Magpie 本地网关，但那是绕道 `custom` 档案（§0.4）；「让预设 Magpie 这条路原生可用」就是 M31。**已排定（2026-11-19，v2.8）：位于 M32 之后、M25 之前**（§3）——现在部署走的是手配的 custom 绕法，预设那条死路没修，重置配置或换机器就会把人拦在门外；M25 是性能优化，晚一天不影响用。排期时注意互斥：`core/llm.mjs` 与 M24/M29 互斥，`src/MainWindow.cs` 与 M22/M25/M29 互斥，只能串行做（排在 M25 前正好避开与它并行）。三条缺口如下，每条给现状 / 为什么是产品缺陷 / 完成标准 / 回滚。

**缺口 1：预设 magpie 条目是死路（空 key 把生成和测试两条路全拦死）**

- **现状**：`assets\llm-providers.json` 与内核内置兜底表里，magpie 条目都是 `keyRequired:true` 且 `base` 留空。`MainWindow.StartGeneration` 见空 key 直接 Toast「先填密钥」return；边车 `needBaseAndKey()` 同样抛错。**空 key + 预设 magpie = 生成和测试两条路全被拦死**，只能绕道 `custom`（M16 设计的免 key 通道，`KeyRequired` 恒 false）——当前部署正是这么绕的。
- **为什么是产品缺陷**：本机 Magpie 网关处于免 key 信任状态，产品里摆着「Magpie 聚合中转」预设，用户选了却走不通，必须知道「换自定义接口才能绕过去」这条暗道——预设名存实亡，把适配成本推给用户。
- **完成标准**：选预设「Magpie 聚合中转」+ 填本机网关地址（`http://127.0.0.1:3425/v1`）+ 空 key，**生成与测试都直接通过**，不必再绕 custom（假接口单测 + 真程序各验一遍）。
- **回滚**：magpie 条目改回 `keyRequired:true`（目录 JSON + 内置兜底表各一处），行为回到现状。

**缺口 2：面板占位符端口错**

- **现状**：面板接口输入框占位符写 `http://127.0.0.1:8080/v1`，本机 Magpie 实际默认端口是 **3425**。
- **为什么是产品缺陷**：占位符是用户照抄的地址示例，照抄即连接失败，错误提示也不会告诉用户是端口抄错了。
- **完成标准**：占位符与实际默认端口一致（3425），或改成中性示例并注明「示例地址，以你网关实际端口为准」。
- **回滚**：改回原占位符文案；纯展示层，无行为风险。

**缺口 3：超时默认值贴线且不重试**

- **现状**：代码默认 `llm_timeout=180`（秒），而 `qwen3.8-flash` 推理极重（2026-11-19 实测 reasoning 9710 tokens、单次 `generate()` **174.6s**），贴着超时线；且超时错误 **`retryable:false`，不触发 M16.5 的换模型重试**。今天靠手改部署 ini **`llm_timeout=300`** 兜住（边车钳制上限恰好 300），**代码默认值没动**——换机器/重装就回到坑里。
- **为什么是产品缺陷**：默认配置跑不完推荐模型的典型生成，失败还不重试，用户看到的是难以归因的「偶发失败」；手改 ini 只是本机止血，不是产品修复。
- **完成标准**：`llm_timeout` 默认值与钳制上限**重新定档并写明依据**（以实测耗时为锚，如 174.6s 单次 + 余量）；**超时是否纳入可重试要有明确决策与证据**——纳入：假接口单测证明超时触发换模型重试；不纳入：写明理由（如重试大概率同样超时、白占上游 2~3 并发名额）。
- **回滚**：`llm_timeout=180`（ini 与代码默认回原值）。

**验收骨架建议**：抄 `m16b/run.mjs`（假 OpenAI 接口 + 面板驱动 + 落盘断言），补「预设 magpie + 空 key 生成/测试通过」「超时触发（或明确不触发）换模型重试」「占位符文案」断言；真程序按 §5 固定动作跑。**验证口径提醒**：§0.4 的 2026-11-19 验证只到边车脚本直调（GUI 未实跑），M31 验收必须含 GUI 实跑，不能沿用那次结论。

### 2.12 M32 · 验收资产入库 —— ✅ 已交付（`a0285b1`，2026-11-20；原计划：止损，最高优先级，0.5 天）

**交付了什么**：commit `a0285b1`（完整 `a0285b16e9c0912abbc398cf36f5ce509ca04266`），普通 push `e6009c9..a0285b1`，**38 files changed, 6209 insertions(+)**，**产品代码零改动**。仓库 `tests/` = `README.md`（各套前置、环境变量覆盖表、fixture 现造方法）+ `lib/`（`env.mjs` / `ini.mjs`（含新增 `shieldDataBaks()`）/ `restore-llm-key.mjs` / `lx-source.mjs` / `make-media.mjs`）+ **m10 m14 m16b m18 m19 m26 m28 m30 八套**（入库 36 个 tests 文件；「建议纳入」的 m30 也进了，含 UIA 取证工具链 `win.mjs`/`win-server.ps1`/`px.mjs`）。

- **真跑两套自包含**：`node tests/m28/run.mjs` **ALL PASS (42/42)**（日志 `tests/m28/out/acceptance-run-m32.log`）、`node tests/m16b/run.mjs` **ALL PASS (43/43)**（日志 `tests/m16b/out/acceptance-run-m32.log`）。m16b 关键 PASS 原文：`PASS data\llm-keys.dat starts with PWKEY1 [300 bytes]`、`PASS llm_key is gone from penguin-wall.ini`、`PASS the panel key never reached the log`、`PASS the local request sent no Authorization header`。
- **未真跑六套及前置（别写成已验证）**：m10/m26 要使用者自备音源脚本；m14/m18/m19 要部署 `lx\` + 网络；m30 要音源脚本 + 网络 + ffmpeg + 约 5 分钟无人抢前台的桌面（csc 可选，缺则 F 组 SKIP）。m30 静态检查全过：`node --check` 30 个 js/mjs、两份 ps1 `Parser::ParseFile`、`node tests/m30/run.mjs --dry`。
- **路径配置化**：`tests/lib/env.mjs` 统一读 8 个环境变量并给本机默认值——`PENGUIN_DEPLOY`(E:/penguin-wall2)、`PENGUIN_FFMPEG`(E:/tools/ffmpeg)、`PENGUIN_NODE`、`PENGUIN_CSC`、`PENGUIN_MEDIA_TEST`、`PENGUIN_BIG_VIDEO`、`PENGUIN_LX_SOURCE`、`PENGUIN_LLM_BAK`；换机器改环境变量即可。
- **fixture 现造**：`tests/m28/make-fixtures.mjs` 补上原来漏掉的 `f-vp9.mkv`；造出的字节与原件一致（a-h264 57670、g-broken 17301、b-hevc8 63723、c-hevc10 65198、d-vp9 77022、e-av1 38917、f-vp9.mkv 77090）；大二进制不入库。
- **过程中修的测试 bug（测试侧修法，产品未改）**：`--file` 必须传**反斜杠**路径，否则 `Engine.Find()` 按库条目 Id 精确匹配不上会退回默认壁纸，导致 m28 大视频两条断言假失败（首跑 40/42 → 修后 42/42）。
- **安全自查**：`lx\*.js`（含卡密）、`data\llm-keys.dat`/`llm.json`、`ini` 及 `.bak-*`、用户 `lyric\`/壁纸/真实截图**零入库**；`.gitignore` 加 `tests/**/out/`、`tests/**/backup/`、`tests/**/*.log` 与兜底 `tests/**/fixture/*.js`、`tests/**/*music-source*.js`，`git check-ignore` 双向验证（9 条产物全挡、20 条代码全放行）；独立复核：从用户备份取真密钥在内存比对 36 个入库文件**零命中**，禁类扩展名文件 0 个。
- **现场**：`llm-keys.dat` **284 → 284**（期间 300 字节测试密文由 `putBack` 自动还原）；用户备份 `penguin-wall.ini.bak-20261117-205133` 原位；ini 无 `lyric_topmost`；`E:\tools\media-test\` **原件全部保留未动**（只复制不移动，作回退底牌，清理待定）；无残留进程。
- **贯穿规则已生效**：往后所有模块的验收脚本直接写进仓库 `tests/mNN/`，不再留 `E:\tools\media-test\`（本节完成标准最后一条与 §5 固定动作第 3 步）。

**回滚**：删 `tests/` 即可，纯增量。以下保留原计划。

**现状（立项时，已被交付取代）**：全部验收资产在开发机 `E:\tools\media-test\`（约 145MB），**仓库里一个测试都没有**；而这个项目唯一的验收标准就是「这些脚本跑通」——M30 的 ALL PASS (58/58)、六套回归全绿（单测 38/38 + m10/m18/m19/m26/m28）全靠它们。`HANDOFF.md` §5 第 0 项早就标了「交接最大单点风险」，但因为没编号所以永远排不上队，从写下到现在一直没做。本轮给它正式编号 **M32**，排在最前。

**为什么现在必须做**：换机器或这块盘出事，整个项目的质量基线就没了——所有「ALL PASS」都变成无法复核的历史文字。今天刚重写过 git 历史、逐字节保住证据链，真正的命根子却躺在 git 外面。0.5 天止损，先于一切功能模块。

**完成标准**（照 `HANDOFF.md` §5 第 0 项原文，不缩水）：

- 仓库出现 `tests/`，**至少包含 m10 m14 m16b m18 m19 m26 m28 的 `run.mjs` + 驱动 + 生成 fixture 的代码**；
- **建议把 m30 也纳入**（它是最新最完整的一套，含 UIA 取证工具链 `win.mjs`/`win-server.ps1`/`px.mjs`）；
- README 写清「先 `build.cmd`，再 `node tests/mNN/run.mjs`」；
- 依赖本机绝对路径的（`E:/tools/ffmpeg`、`E:/penguin-wall2`、node 路径）改成**可配置**（环境变量或配置文件，给出默认值）；
- **大二进制 fixture（音频/视频/大截图）不入仓库**，改成脚本现造或按需下载，并说明怎么造；
- **贯穿规则（M32 落地后生效）：往后所有模块的验收脚本直接写进仓库 `tests/mNN/`，不再留 `E:\tools\media-test\`**——否则 M25 又会按老惯例留在仓库外，白搬。`docs/M25-plan.md` 里若写了「验收脚本留仓库外」的老惯例，本轮不改那份文档，M25 开工时按新规则走（现有骨架 `E:\tools\media-test\m25\` 届时搬进 `tests/m25/`）。

**回滚**：纯增量，只动 `tests/` 与 README，不碰产品代码；删 `tests/` 即可，不影响产品，与任何模块都不冲突。

---

### 2.13 M34 · 模型选择器原生化 + 动效无障碍 —— ✅ 已交付（本次 `M34:` 提交，2026-11-23；原计划 0.5–1 天，排最前）

**交付摘要（2026-11-23）**：范围 A/B 全部落地（细节见 HANDOFF §5 第 9 项与 `tests/README.md` 判据变更登记）——模型格原生 `<select>` + `appearance:base-select` 双 opt-in、`CSS.supports` 每次渲染时读（stub 退化不报错实证）、选项恒来自完整列表（Bug1 结构性绝迹）、`ui/llm-models.js` 退役删除；标题栏「暂停动画/播放动画」按钮 + ini `ui_motion` 三路分发、面板位移类动画默认静态 opt-in、色彩过渡保留、rAF 停时位置退 tick 级、渲染器两条轴每帧实时读停终态全不透明、ack/audio() 加 `motion`/`renderPulse`、drift 可选 `motion=`。**扩围已批准**：WPF 图片慢推/渐变呼吸同挂 `ui_motion && SystemParameters.ClientAreaAnimation` 门（理由：按钮写「暂停动画」却不管壁纸慢推就是假承诺）；视频/网页内容不门。验收 `tests/m34/run.mjs` **ALL PASS 87/87**（S19+D40+R19+Z9，日志 `tests/m34/out/full-run-2.log`）：CDP 可信按键 picker 开合/键盘选择/typeahead 单字符与多字符缓冲、OS 轴与 ini 轴各自独立生效、退化不报错、对比度 ≥4.5/目标 ≥24×24/焦点环 2px、渲染器粒子柱停 + 终态像素 + 换行终态、老渲染器零报错、真程序 drift `motion=1→0→1→0` + 重启记得暂停态 `0→1` + ini 持久化。判据变更：m33 纯函数 7 条与搜索词 2 条退役、「选中后仍全部/直接换/共 N」改写等价强度（模型 option 恒 6）、llm.test 2 条退役（106→104）、七套驱动适配（m19/m29/m31 未真验归收尾）。本轮发现 H28（部署落后须重 build 核哈希）/H29（base-select 键盘行为与占位计数口径）。回滚：`git revert` 本提交；`ui_motion` 置回默认 1。

**为什么排最前**：模型选不了是**用户天天碰的功能缺陷**（换模型得先手动清空输入框），不是美化；M29 收尾还压着 H27 传输层 + m19 套件 + 真生成复跑。M34 只动模型格与动效开关，与 H27 动的 `core/llm.mjs` 传输层、m19 的假服务器队列**完全不重叠**，不会互相顶错位。

**A. 模型选择器改原生**（推翻早期「自建 combobox」方案，依据 `modern-web-guidance` 的 `branded-select-styling`）
- `<select>` + **`appearance: base-select`**（select 与 `::picker(select)` 都要 opt-in），内嵌 `<button><selectedcontent></selectedcontent></button>` 做触发器；`::picker-icon` 定箭头、`option::checkmark` 定勾选、`option` 定 hover/padding。
- **不手写 combobox/ARIA 契约**：原生 select 自带 role、键盘、焦点、top-layer 渲染与表单集成。指南原文：重造控件「often broke accessibility, keyboard navigation, and native form integration」。
- **不做文本搜索**：当前网关 6 个模型，原生 typeahead 够用；**模型涨到几十个再议**（届时另立模块，别顺手加）。
- 保留 `<label for>` 关联与 `name` 属性；**`CSS.supports("appearance","base-select")` 特性检测**，不支持时优雅退化成系统下拉不报错。
- 现有 `ui/llm-models.js` 过滤器不再需要，**「共 N 个模型」计数保留**；`llm-models.js` 与其单测按实际引用决定保留或退役，**别留死代码**。
- picker 渲染在 top layer，**z-index 冲突与边缘裁切一并消失**，不需要 anchor positioning。

**B. 动效无障碍**（依据 `motion` 指南 + WCAG 2.2.2）
- **可见的「动画暂停」按钮**（面板上，键盘可达），状态落 ini 新键，与 `audio_reactive` **分开**（后者关整块音频反应，前者只停动效）。指南原文：「`prefers-reduced-motion` does not replace the control」——**ini 开关不算界面控件**，这条是硬要求。
- **reduced-motion 按类型分治**：色彩/背景过渡（含 M35 的 accent 600ms）**保留**；位移/缩放/旋转/持续动画（粒子柱、呼吸缩放、beat 击打）**只在 `@media (prefers-reduced-motion: no-preference)` 里启用**（默认静态、opt-in，不是事后 `animation:none`）。**禁止全局 `animation-duration: 0.01ms`**（指南点名会更刺眼）。
- 关动画后**元素必须停在终态**（不许留在 `opacity:0`），焦点与选中指示仍在。

**完成标准**：模型格点开即见全部模型、可直接换、键盘可操作；`CSS.supports` 假时退化不报错；动画暂停按钮可见可键盘操作且状态持久；reduced-motion 下位移类静止而色彩过渡仍在；§4 无障碍硬指标全部断言通过。
**回滚**：模型格 `git revert` 本提交；动效暂停 ini 置回默认。

### 2.14 M35 · UI 视觉语言与控件层重做 —— ✅ 已交付（2026-11-25）· 原计划（1.5–2 天，**M29 收尾 + M20 之后**）

**范围**：token 层 + 控件层，**结构与信息架构不动**（六个视图分组/导航/右栏预览定位保持）。动信息架构会砸掉 m18/m26 那批靠 DOM 选择器吃饭的断言。
**为什么排后面**：UI 大改动 `ui/app.js` 与 `ui/style.css`，与 M29/M20 验收断言重叠；同时改会让归因变糊账（m19 被 M29 顶错位已吃过一次亏）。
**流程**：按 `frontend-design` 两遍法——先出 token 方案（4–6 个命名色值 + 字体角色 + ASCII 布局草图 + 原则），**对着「AI 生成通病清单」自查并说明改了什么为什么**，再写代码。当前配色命中通病第 2 条（近黑 + 单一亮青绿）、圆角与阴影命中第 4 条（SaaS 卡片套件），这两处是重点。
**设计纪律见 §4**，全部是**可断言的数**，不是「我觉得好看」。
**回滚开关**：ini **`ui_theme=v2`（默认新）/ `v1`（回旧）**，新旧两套 token 并存、旧的冻结不再维护。**开关只切配色/字阶/圆角这层皮，控件层结构改动不回滚**（原生 select、卡片去阴影是结构性的）。
**🚧 带门禁的后续任务**：**用户目检认可 v2 之后，删掉 v1 旧皮与开关**（用户 2026-11-22 明确：「我认可新的后再删掉旧的」）。**不许自行判定认可、不许提前删**；删除单独一个 commit。
**完成标准**：§4 全部设计纪律断言通过；`ui_theme=v1` 能回旧皮；截图作人工目检证据（不设像素阈值）；m18/m26 等既有 DOM 断言仍全绿。

## 3. 里程碑与顺序（更新）

| # | 模块 | 工期 | 依赖 | 一句话产出 | 回滚 |
| --- | --- | --- | --- | --- | --- |
| M32 | 验收资产入库（止损）—— ✅ 已交付（`a0285b1`，2026-11-20） | 0.5 天（已发生，不计入剩余） | 无（纯增量，只动 `tests/` 与 README，不碰产品代码） | 仓库 `tests/` 八套（m10 m14 m16b m18 m19 m26 m28 m30）、README 跑法、绝对路径可配置、大 fixture 现造（§2.12 交付摘要） | 删 `tests/` |
| M31 | Magpie 原生适配 —— ✅ 已交付（本次 `M31:` 提交，2026-11-20） | 约 0.5–1 天（已发生，不计入剩余） | M16/M16.5（已交付）；互斥：llm.mjs（M24/M29）、MainWindow.cs（M22/M25/M29） | 预设 magpie 空 key 直接可用（两处 `keyRequired:false`）、占位符 3425、超时默认 300/上限 600/不重试且文案人话（§2.11 交付摘要，验收 48/48） | `keyRequired:true`（两处）/ `llm_timeout=180` / 钳制上限回 300 / 原占位符 |
| M25 | 下发频率 + 播放条 —— ✅ 已交付（`8a7d959` + `b84fcfb` + C3 本次提交，2026-11-21） | 1.5–2 天（已发生，不计入剩余） | M22 契约前置已定形（分析 `fps` 跟 `clock_hz`，缓存 fps 不符即作废重析） | `clock_hz=30`（白名单 25/30/50/60）、`music_tick_ms=250`（clamp 100..1000）、rAF 插值、`transform`（§2.7 交付摘要，验收 57/57、1 SKIP） | `clock_hz=25`、`music_tick_ms=1000`；手感单独 `git revert b84fcfb` |
| M22 | 音频分析 + 同频分发 —— ✅ 已交付（`542bda0` + `dc539cd` + C3 本次提交，2026-11-21） | 2–3 天（已发生，不计入剩余） | M21（已做）、M25 契约（已交付） | `core/audio.mjs` + `audio_analysis` + `penguin-clock` 带音频 + 渲染器四档降级（§2.4 交付摘要，验收三段 39/39 + 61/61 + 40/40 = 140/140） | `audio_reactive=0` / `--no-audio` |
| M23 | 分析驱动自动风格 —— ✅ 已交付（本次 `M23:` 提交，2026-11-21；原可选已转必做） | 1 天（已发生，不计入剩余） | M22 M17（已交付） | BPM/能量/亮度挑默认模板与强度、绑定/歌名优先级保护、`auto_style` 开关（§2.5 交付摘要，验收 60/60） | ini `auto_style=0` / `git revert` |
| M24 | 提示词外置 + 重试 —— ✅ 已交付（本次 `M24:` 提交，2026-11-22） | 1 天（已发生，不计入剩余） | M22（已交付，音频摘要消费分析缓存）、M25（已交付，clockHz 真值） | `assets\prompts\lyric-animation.md`（animation-v2）、`{{clockHz}}` 注入还口径债务、性能预算、失败重试一次、`llm_prompt` 回滚（§2.6 交付摘要，验收 64/64） | `llm_prompt=animation-v1`；或删外置 md |
| M34 | 模型选择器原生化 + 动效无障碍 —— ✅ 已交付（本次 `M34:` 提交，2026-11-23） | 0.5–1 天（已发生，不计入剩余） | 无（只动模型格与动效开关；扩围 WPF 慢推/呼吸已批准） | 原生 select + base-select 全定制（选项恒全列表）；可见动画暂停按钮 + ini `ui_motion` + reduced-motion 分类型（§2.13 交付摘要，验收 87/87） | `git revert` 本提交；动效 ini 置回默认 |
| M29 | 情绪画像 + 两段式 —— ✅ **已交付（2026-11-24 第八步：主观记录获用户确认「我觉得可以了」）**；历史：🚧 C1+C2 代码已交付（2026-11-22），H27 已修（2026-11-23），**收尾第三步已跑（2026-11-24 本次 `M29:` 提交）：截断证实（finish=length 正文 8002 撞 8000）并修 maxTokens 16000 两处同步 + 内核等待窗×尝试数（wait-window 16/16）+ m31 回归定性测试侧修驱动 48/48（判据一字未动）；run-real 4 发验证 16/23——两首 Pass 2 撞 600s 时间上限仍无产物，未标 ✅** | 2–3 天（主体与收尾第一/二/三步已发生；剩收尾第四步〔Pass 2 时间瓶颈：提示词紧凑化/更快模型/提钳制 + 再复跑〕估 0.5 天，需批准 + 新预算） | M24 M22 M17（已交付） | Pass 1 出画像进库、Pass 2 带画像写渲染器（§2.9 收尾第三步进展；假模型 69/69 + core 119/119〔+4 maxTokens/pass2 diag〕；真 Pass 1 两发 finish=stop、画像层色相差 [0]173.2°/[1]168.6°/[2]179.1° 全 ≥60° 参考手算；Pass 2 两首 600.05s/600.07s 撞 llm_timeout 钳制上限无产物、arousal 差 0.36<0.4 连续两轮、像素/落库/H1 没跑到；预算 6/6 用尽）。**第五步（2026-11-24 晚）**：token 提档（32000/8000）真生成首次成功（燃 13.0KB/98.7s、悲 11.7KB/113.6s），落库/H2/H3 达成，但截图失真（28/37）产物丢失 → 留档工装已加。**第六步（本次提交）**：截图测量路径定性产品 bug（H32）并修（SeedQueueFromOptions 补 SyncLyricLibrary），shot-path 零 token 入口 **23/23**；**像素 h/j 与 H1 需新预算 4 发重生成才能验，仍 🚧** | `llm_mood_pass=0`、`llm_prompt=animation-v1` |
| M20 | ✅ 预览图与维护（2026-11-25 已交付） | 1 天 | M18（已交付） | 沙盒截图缩略图、sha256 失效、索引自愈、失败显式、ini `lyric_thumbs` 回滚 | 纯增量 |
| M35 | ✅ UI 视觉语言与控件层重做（2026-11-25 已交付；token 层 + `ui_theme` v2/v1 + `tests/m35` 78/78） | 1.5–2 天（已发生，不计入剩余） | M29 收尾 + M20（避免 DOM 断言归因糊账） | token + 控件层重做结构不动；`ui_theme` 回滚开关 | ini `ui_theme=v1` 回旧皮（仅皮层） |
| — | **删 `ui_theme=v1` 旧皮**（带门禁） | 0.2 天 | **用户目检认可 v2** | 删旧 token 与开关，单独 commit | 认可前不许做 |

**全部必做 7–8.2 天（v3.7 加入 M34 0.5–1 + M35 1.5–2 + 删旧皮 0.2）；当前剩 0.2 天（v3.18：M35 已发生去掉；＝ **只剩「删 ui_theme=v1 旧皮」0.2 天，且该步带门禁——必须用户目检认可 v2 后才做，不许自行推进**）** = M20 1 + M35 1.5–2 + 删旧皮 0.2（下限 1+1.5+0.2=2.7，上限 1+2+0.2=3.2；v3.10 同数——收尾第四步 0.5 天本就未计入，发生即去掉，剩余不变）。**注意：M29 仍 🚧**——v3.14：收尾第五步（token 提档 + 真生成首次成功）与第六步（截图测量路径定性修复 H32 + shot-path 零 token 入口）已发生（均不在原估内，剩余数不变）；**剩收尾第七步（重生成 4 发 + 像素/色相验收）估 0.5 天未计入上数**（需批准 + 新预算后才发生；计入则 3.2–3.7 天）。历史口径：v3.11–v3.13 收尾第五步估 0.5 天未计入（需预算）。历史口径：v3.10 剩 2.7–3.2 天（收尾第四步估 0.5 未计入，需预算）；v3.9 剩 2.7–3.2 天（收尾第三步估 0.5 未计入，需预算）。历史口径：v3.8 剩 3.2–4.2 天 = M29 收尾 0.5–1 + M20 1 + M35 1.5–2 + 删旧皮 0.2（下限 0.5+1+1.5+0.2=3.2，上限 1+1+2+0.2=4.2；即 v3.7 的 3.7−0.5=3.2、5.2−1=4.2）。历史口径：v3.7 剩 3.7–5.2 天（含 M34 0.5–1）；v3.6 全部必做 5–6 天、M29 主体做完剩 1.5–2 天（M16.5、M19、M18、M26、M30、M32、M31、M25、M22、M23、M24 已落地并验收，M29 C1+C2 代码已交付；**v3.3 起 M23/M20 转必做**——用户「可选我要全做了」）。**必做 = M23 1 + M24 1 + M29 2–3 + M20 1 = 5–6 天**（下限 1+1+2+1 = 5；上限 1+1+3+1 = 6）；M23/M24 各 1 天与 M29 主体（C1+C2 代码 + 假模型验收 + 真生成 4 发实测）已发生，从剩余中去掉 → **剩余 M29 收尾（修 H27 + 复跑真生成 4 发达成像素/色相/落库验收，需用户批准预算）估 0.5–1 天 + M20 1 天 = 1.5–2 天**（v3.6 重算；M29 收尾工期是本轮新估——H27 修法明确（chat transport），主要成本在复跑 4 发的等待与验收，不是 M29 主体 2–3 天的剩余）。

**只开一条线时的顺序（v3.16 起，权威；M29 ✅ 已交付）**：**M20（预览缩略图，1 天）→ M35（UI 视觉与控件层，1.5–2 天）→（用户目检认可 v2 后）删 ui_theme=v1 旧皮（0.2 天）**，剩 **2.7–3.2 天**。以下 v3.14 顺序留作历史：**M29 收尾第七步（复跑真生成 4 发达成像素/落库/H1/H2/H3，需批准 + 新预算——测量路径已修好（H32），shot-path 零 token 入口 23/23 守住测量对象；第五步 token 提档 + 真生成首次成功、第六步截图测量路径定性修复已于 2026-11-24 跑完，第一至四步见下方历史）→ M20 → M35 →（用户目检认可 v2 后）删 ui_theme=v1 旧皮**。以下 v3.11 顺序留作历史：**M29 收尾第五步（token 额度口径：Pass 2 llm_tokens=32000 已验成立 + Pass 1 MOOD_MAX_TOKENS 提档/reasoning 降档待批 → 复跑 4 发达成像素/落库/H1/H2/H3，需批准 + 新预算；第一步 H27 + m19 套件、第二步真生成复跑 + 色相提示词、第三步截断定性/修 + 等待窗 + m31 回归定性修复、第四步换 flash 模型 + v3 长度约束已于 2026-11-23/24 交付/跑完）→ M20 → M35 →（用户目检认可 v2 后）删 ui_theme=v1 旧皮**。**M29 仍 🚧，不许跳过收尾第七步（重生成 4 发 + 像素验收）直接开 M20 后把 M29 标 ✅**。以下 v3.10 顺序留作历史：**M29 收尾第四步（Pass 2 时间瓶颈三选一：提示词紧凑化/更快模型/提 llm_timeout 钳制 → 再复跑）→ M20 → M35 → 删旧皮**。以下 v3.9 顺序留作历史：**M29 收尾第三步（Pass 2 加 diag 定性截断 → 修 maxTokens/内核等待窗 → 再复跑）→ M20 → M35 → 删旧皮**。以下 v3.8 顺序留作历史：**M29 收尾第二步（真生成复跑 4 发）→ M20 → M35 → 删旧皮**。以下 v3.7 顺序留作历史：**M34 → M29 收尾 → M20 → M35 → 删旧皮**。以下 v3.6 顺序留作历史：（M16.5、M19、M18、M26、M30、M32、M31、M25、M22、M23、M24 已完成，M29 C1+C2 代码已交付）：**M29 收尾（修 H27 chat transport + 复跑真生成 4 发达成验收，需用户批准预算）→ M20（预览图与维护）**。排序理由：① M29 只差真生成验收这一步（H27 修法明确），先收口再开新模块；② M20 纯增量不挡主线。**M23/M20 已转必做**（用户「可选我要全做了」），不再跳过。**测试口径（用户已同意，M24 轮起）**：M24→M29→M20 连着做，每个模块单独 commit + 跑自己的验收 + 只跑直接受影响的回归，**全套回归留到三个模块都完成后统一跑一遍**。

**当前进展（2026-11-24 23:0x，M29 ✅ 已交付）**：李先生目检两份留档产物后原话「我觉得可以了」，**2 首口径主观记录完成 → §2.9 验收全部达成**。主观记录逐字存 PLAN.md 末节（用户只给整体评价，未给逐首评语，文档不编造观感）。技术判据实测见第七步：真套件 36/37、像素燃 34.17×/悲 6.11×、H1 L1=1.822、H2 色相 169.4°、H3 arousal 差 0.51；唯一 FAIL 定性为判据只认 hex 的口径缺口，已修准并以留档产物零 token 离线复核 9/9。**剩余 M20 → M35 → 删旧皮，2.7–3.2 天**。

**历史进展（2026-11-24 深夜，M29 收尾第六步）**：**截图测量路径定性为产品 bug 并修好（H32），零 token 验证 shot-path 23/23，M29 仍 🚧（像素判据要等重生成 4 发）**——本次 `M29:` 提交（细节权威 §2.9「收尾第六步进展」+ HANDOFF H32 / §4.5 第 18 条 + tests/README 第六步专节）：CLI 自动播放从不走 SyncLyricLibrary（SeedQueueFromOptions 只塞队列），绑定档永远不应用，第五步截图量到的全是内置渲染器；修法 = SeedQueueFromOptions 末尾补 SyncLyricLibrary(track)（产品一处，判据一字未放宽）；`lyric: asking` 读法纠正（取词零 token 不是生成）。新零 token 入口 tests/m29/shot-path.mjs **ALL PASS 23/23**（假产物+绑定库，bound 行/零 LLM/seek/无 failed/像素指纹 4.313%/两 seek 位置复用/两帧差 1.418%/Z 现场全过）；留档改动核实 5/5。回归 core **123/123** 真跑，m29/m24/m19/m31 串行真跑（实数跑完补记；m31 `--no-gateway` 本轮禁打真网关 smoke 如实 SKIP）。**像素 h/j 与 H1 现在不能验——需新预算 4 发重生成**（留档已就位，下次测量失败可零 token 重跑）。现场 keys 284→284、ini 396B sha a50fb66e 逐字节、用户资产零污染、无残留；全程无盾不起 exe（H31）。**天数（v3.14）：第五/六步已发生（不在原估内），剩 M20 1 + M35 1.5–2 + 删旧皮 0.2 = 2.7–3.2 天不变；收尾第七步估 0.5 天未计入（需预算，计入则 3.2–3.7 天）**。

**历史进展（2026-11-24，M29 收尾第四步）**：**换 flash 模型 + 提示词长度约束已跑——600s 时间瓶颈解决（~74s vs >600s），新瓶颈是该上游 max_tokens 记 reasoning+正文合计（思考吃光 16000 额度 → 502 空回复）；32000 档定性已验「flash+v3」68.5s 产出 8423 chars 完整合格脚本，M29 仍 🚧**——本次 `M29:` 提交（细节权威 §2.9「收尾第四步进展」+ HANDOFF §4.5 第 16 条定性结论 + 第 17 条新坑 + tests/README「M29 收尾第四步」专节）：① GET /models 核对真实 id `bailian-token-plan/deepseek-v4.1-flash-1017`（裸 id 不在列表，先验证再花钱，preflight 加 id 硬闸）。② animation-v3 长度预算（≤12000/硬 16000）+ v2 归档 `llm_prompt=animation-v2` 回退（硬契约一条未丢、配色分离不退回，单测 +4=123/123）。③ run-real 4 发：Pass 2 两发 ~74s 502 空回复（16000 全被思考吃光，网关原话「raise max_tokens … or ask for less reasoning」）、Pass 1 2000 档同病退启发式（燃 label=甜/悲 label=静，悲 finish=length reasoning 1846+正文 154）；真套件 16/23，像素/落库/H1/H2/H3 未达成，「5 首主观」实际 0 首。④ 余量 1 发直连定性 max_tokens=32000：**68.5s finish=stop 8423 chars**（reasoning 13207+正文 3141=16348，语法 ok、四标记/MOOD 头/palette 3 色/6 强度值全命中）——修法①（llm_tokens=32000，ini 可配）对 Pass 2 成立；Pass 1 需 MOOD_MAX_TOKENS 提档（产品常量待批）或 reasoning 降档（网关支持 none/low，形状待核）。⑤ 回归 core **123/123**（+4）、m29 **69/69**、m24 **64/64**、m19 **49/49**、m31 **48/48**、wait-window **16/16**，m22 渲染零改动按条件不跑。⑥ 现场 keys 284→284、ini 396B sha a50fb66e 逐字节、llm.json 506B 双档案（用户配置零触碰）、9 表 26 首（readOnly）、lyric 6 份原位、无残留；全程无盾不起 exe（H31）。**天数重算（v3.11）：第四步已发生 → 剩 M20 1 + M35 1.5–2 + 删旧皮 0.2 = 2.7–3.2 天（M29 仍 🚧，收尾第五步估 0.5 天未计入，需批准+新预算，计入则 3.2–3.7 天）**。

**历史进展（2026-11-24，M29 收尾第三步）**：**截断证实并修（maxTokens 16000 两处同步）+ 内核等待窗×尝试数 + m31 回归定性测试侧并修驱动；run-real 4 发验证两首 Pass 2 撞 600s 时间上限，M29 仍 🚧**——本次 `M29:` 提交（细节权威 §2.9「收尾第三步进展」+ HANDOFF §4.5 第 13/14/15/16 条 + tests/README「M29 收尾第三步真跑记录」专节）：① pass2 diag 证实 **finish=length 正文 8002 恰好撞 8000 上限**（completion 32304=reasoning 24302+正文 8002，与 H26 同类），maxTokens 8000→16000 两处同步（钳制不动，单测 +4）。② 内核等待窗 **sidecarMs×最坏尝试数+60s 宽限**，wait-window **16/16**（150.2s 质量重试真跑，旧窗必死场景；本轮复跑仍 16/16）。③ **m31 中跑 45/48 定性 (a) 测试侧**：内核 300s 已 SendState 超时文案（时间戳原文在案，错误恰好 300.05s 到达与新窗无关），隐藏页链式计时器 ~5 分钟节流致驱动漏捕——修驱动双通道（MutationObserver+心跳，**产品判据一字未动**）复跑 **48/48**（32ms 捕获），m29-real-drive 同类加固。④ **run-real 16/23（7 FAIL）**：两首 Pass 1 合格（燃 35.1s a0.62/怅 39.4s a0.26 finish=stop），**两首 Pass 2 恰好 600.05s/600.07s 撞 llm_timeout 600s 钳制上限**（完整输出 >8000 正文 token 需 >600s，新瓶颈时间上限，§4.5 第 16 条产品决策待批）；像素/落库/H1 未跑到，H2/H3 缺数据 FAIL（Pass 1 色相分离仍起效 [0]173.2°/[1]168.6°/[2]179.1° 参考手算，提示词未退回；arousal 差 0.36<0.4 连续两轮）；**预算 6/6 用尽**（定性 2+验证 4，重试 0），逐发计数表 tests/README；「5 首主观」实际 0 首。⑤ 回归 core **119/119**（+4）、m29 **69/69**、m19 **49/49**、m24 **64/64**、m31 **48/48**、wait-window **16/16**。⑥ 现场 keys 284→284、ini 396B sha a50fb66e 逐字节、llm.json 506B 双档案、core.db* 逐字节 9 表 26 首（readOnly）、lyric 6 份原位、manifest 空、无残留进程；全程无盾不起 exe（H31）。**天数重算（v3.10）：剩 M20 1 + M35 1.5–2 + 删旧皮 0.2 = 2.7–3.2 天（收尾第四步估 0.5 天未计入，需批准+新预算）**。

**历史进展（2026-11-23，M29 收尾第二步）**：**真生成 4 发复跑 + 色相提示词已跑，M29 仍 🚧**——`M29:` 提交（细节权威 §2.9「收尾第二步进展」+ HANDOFF §4.4 H31/§4.5 第 13/14 条 + tests/README 专节）：① **任务 A 改提示词不放宽判据**：MOOD_SYSTEM 加配色分离硬约束（主色按 arousal/valence 落色相区、强调色环形差 ≥90°、basis 写明主色色相），真模型两首 palette 色相差 **[0]175.0°/[1]171.8°/[2]176.9° 全 ≥60°**（上轮 [0]0.5°；两首 basis 自述分区规则，提示词起效有直接证据；判据一字未动）。② **H27 修复真生成成立**（Pass 2 首发 299.5s/536.7s 完整响应）。③ **但 Pass 2 无合格产物**：三次输出 ~22–23k chars 全「Unexpected end of input」（疑似 max_tokens=8000 正文截断，Pass 2 无 diag 日志定性证据不足不猜死）；悲质量重试撞内核 660s 等待窗（边车没崩）。④ 真套件 **13/22**（计划 4 发实际 6 发含 2 发产品质量重试，B2/G-b 抓住）；像素/截图/落库/H1 没跑到；**arousal 差 0.36<0.4 本轮未达成**；「5 首主观」实际 0 首。⑤ 回归 core **115/115**（+1）、m29 **69/69**、m19 **49/49**、m24 **64/64**；m22 渲染零改动按条件不跑。⑥ **H31 新铁律登记**（无盾不起 exe，核互斥用 tasklist；ini 基线 396B sha a50fb66e）。⑦ 现场 keys 284→284、llm.json/ini/core.db* 逐字节、9 表 26 首（readOnly）、lyric 原位、manifest 空、本地备份无遗留、无残留进程。**天数重算：剩 M20 1 + M35 1.5–2 + 删旧皮 0.2 = 2.7–3.2 天（M29 收尾第三步估 0.5 天未计入，需预算）**。

**历史进展（2026-11-23，H27 轮 = M29 收尾第一步）**：**H27 传输层修复 + m19 假服务器按内容分派已交付**——本次 `H27:` 提交（细节权威 §2.9「H27 收尾第一步进展」+ HANDOFF §4.4 H27/H30 + PLAN.md「修复·H27」行）：chat（Pass 2 + Pass 1）改走 `transportJson`（node:http/https 按协议选模块，`stream:false` 与 JSON 形状不变，全套假服务器零改动，零 npm），超时完全由 llm_timeout 的一个整体 timer 控制、超时错误 name='AbortError' 走 M31 文案分支、句柄单一 finish() 收口；GET /models 与 test ping 保留 fetch（短超时 ≪ undici 300s，理由已写明）。**h27 验收 31/31**（T1 决定性：305s 延迟响应头 + llm_timeout=600 → 305.0s 成功，「>300s 隐式上限已消失」一次真等待证明；首轮 26/31 的 5 条全是测试侧，修后单独重跑全绿）；**m19 复跑 49/49**（位置队列改按请求内容分派，产品判据一字未动，绑定/去重/401 恢复有效验证）。回归逐个真跑：core **114/114**（+10）、m29 **69/69**、m24 **64/64**、m31 **48/48**（300s 真超时走新传输）、m16b **43/43**；m19/m29/m31 驱动 SELECT 分支本轮真验；其余按约定留收尾统一跑。**真生成复跑另派未跑，M29 仍 🚧**。现场：keys 284→284、llm.json/ini/core.db* 逐字节、9 张表、love 26 首（readOnly）、lyric\ 6 份原位、shield manifest 空、套件本地备份无遗留、无残留进程。

**历史进展（2026-11-23，v3.8）**：**M34 模型选择器原生化 + 动效无障碍已交付（§2.13 ✅）**——本次 `M34:` 提交：范围 A 模型格原生化（`ui/llm-models.js` 退役删除，原生 select + base-select 全定制，选项恒全列表、换值即提交、picker 进 top layer、键盘/typeahead，Bug1 结构性不可能再发生）；范围 B 动效无障碍（可见「暂停动画」按钮 + ini `ui_motion` + reduced-motion 分类型分治 + 渲染器双轴 `motionOn()` + ack/audio() `motion`/`renderPulse` 只加不改）；**扩围已批准**（WPF 图片慢推/渐变呼吸同一开关——按钮写「暂停动画」却不管壁纸慢推就是假承诺）。验收 **87/87**（S19+D 面板 24+D 渲染器 16+R19+Z9，`tests/m34/out/full-run-2.log`；第一遍 76/86 的 10 条失败全是测试侧口径/时序，未放宽产品判据）。**收尾轮（本轮）真跑**：m26 **58/58 定论**（首跑 56/58 的两条 FAIL 实证为驱动脆弱——旧 NodeList 连点只有首卡真被点中、首卡恰是当前壁纸；探针 `lib-order first=参数演示 current=参数演示`，修驱动每轮按 id 重查 + 补 shieldDb/shieldLlm，非产品回归）、m22 C2 **61/61**、C3 **40/40**（上一轮后台链随 agent 触顶死在 C2 J 组，本轮完整跑完）、m28 **42/42**（预防性：Sources/Surface 动了但 m28 无图片/渐变直接断言；首跑 29/42 的 13 FAIL 全派生自套件前置缺口 no ffprobe，测试侧 ensure ffmpeg_path 后全绿）。加上一轮真跑的 core **104/104**（106−2 退役）、m33 改写版 **20/20**、m16b **43/43**、m24 **64/64**、m22 C1 **39/39**。**未跑项**：m19/m29/m31（归 M29 收尾，setInput 适配未真验如实标注）、m10/m14/m18/m23/m25/m30 本轮未安排、真生成（烧 token）、CPU 增量（无自动化口径）。**现场**：keys 284→284、llm.json/ini/core.db+wal 逐字节、9 张表 26 首歌单（readOnly）、lyric 6 份逐 sha256 原位、无残留进程；上一轮触顶遗留的 m22-c2 本地备份（lx/lyric/cache/ini.bak）开跑前归位，冲突残留挪 leftovers 保留。**剩余顺序 M29 收尾（H27 + m19 套件 + 真生成复跑，需用户批准预算）→ M20 → M35 → 删旧皮**，全部必做剩 **3.2–4.2 天**（本节上方已重算）。

**历史进展（2026-11-22，v3.6）**：**M29 C1+C2 代码已交付，真生成验收被 H27 阻塞，M29 未标 ✅**——本次 `M29:` C2 收尾提交：Pass 2 画像注入（`moodUsable`/`moodPromptBlock` 画像 JSON 原样 + 「已确认的情绪设定，必须遵守」+ v1 五条要求 + `// MOOD:` 头；外置模板「情绪画像（Pass 2，可选）」段 + 六行对照表；`BeginAnimation` 带 `_pendingMood`；`GenerateFile` 补 `entry.Style`）+ 驱动 `m29-real-drive.js`/`m29-seek.js` 补齐入库 + 沙箱 ini `llm_timeout=600`/跑窗 1400s/驱动安全计数 1320s。假模型 **69/69** + core **106/106**。**回归链逐个真跑（C2 收尾轮，日志尾实测）**：m16b **43/43**、m24 **64/64**、m14 **26/26**；**m19 41/49（8 FAIL，M19_EXIT=1）**——套件假服务器 behavior 队列未给 M29 Pass 1 留位（每首新歌多一发画像请求）整体错位，8 条失败全由此派生，产品日志各环节按设计走；修套件+复跑归收尾轮，不写通过（对账见 `tests/README.md` C2 收尾轮专节）。**真生成 4 发实测**：Pass 1 两发 `finish=stop source=pass1`（燃 63.2s arousal=0.72 / 怅 35.9s arousal=0.26，差 0.46>0.4）；Pass 2 两发 ~302s `Headers Timeout Error` 无产物——**H27**（undici headersTimeout 300s 先于 llm_timeout=600，M31 上限提升对非流式 >300s 是死代码），本轮未修，修法 + 复跑 4 发预算归下一轮（需用户批准）。像素/色相/落库断言未跑到不写已验证；套件 15/21（Z8 为程序自有 lx `.cache` mtime 误报，口径已修）；2 首口径只计划 2 首、实际 0 首完成完整生成，如实记。现场 keys 284→284、llm.json/ini/core.db* 逐字节、9 张表、lyric\ 6 份逐 sha256 原位、无残留进程。**剩余顺序 M29 收尾（H27）→ M20**，全部必做剩 **1.5–2 天**（本节上方已重算）。**下一位 M29 收尾（§2.9 C2 进展 + HANDOFF H27，估 0.5–1 天）**。

**历史进展（2026-11-22，v3.4）**：**M24 已交付**——本次 `M24:` 提交：新 `assets/prompts/lyric-animation.md`（`version: animation-v2`，八段结构照 v1 §6.1：角色与目标/输入说明/硬契约/性能预算/音频（可选）/编排方法/输出格式/自检清单；性能预算 30fps/常驻/多屏/125% 缩放/rAF 每帧≤2ms/局部清屏/文字宽度缓存/禁整屏 shadowBlur）；`core/llm.mjs` 按 mtime 读模板、读不到回内置 v1（SYSTEM 原样，老行为不变），日志 `llm: prompt <version|builtin>`；`{{clockHz}}`/`{{hasAudio}}`/`{{audioSummary}}` 渲染真值——内核 `MainWindow` 生成请求传实际 `ClockHz` + `trackKey` + ini `llm_prompt`，音频摘要从 M22 分析缓存取（BPM/约 2Hz≤100 点包络/节拍密度/段落，≤2KB），**没就绪不编数字**；**语法错或契约缺≥2 标记自动重试一次**（同一提示词 + 「上次的问题：…」+ 上次输出截断，最多一次，第二次仍失败才失败，质量失败不换模型——与 M16.5 换模型重试两层）；响应带 `promptVersion`/`qualityRetried`，库条目 `prompt=` 记实际版本。**M25 起的「每 25 Hz」口径债务已还**（30/60 两档验收注入真值；内置 v1 的 25Hz 老口径作为回滚基线原样保留）。验收 `tests/m24/run.mjs` **ALL PASS 64/64**（S14+B27+R14+Z9，假 OpenAI + 沙箱真边车 + 真 exe GUI 四跑，零 token；日志 `tests/m24/out/acceptance-run-m24.log`）：语法错重试落盘（B4/R2）、缺 3 标记重试后仍失败才报失败（B5 恰好两次）、缺 1 标记不重试（B6）、v1 回滚（B7/R3）、文件缺失回内置 + builtin 日志（B8）、clockHz 30/60 真值（B1c/B2/R1b/R4）、音频就绪真摘要 bpm=138/352chars（B9）、没就绪不编数字（B10/R1c）、日志无 key 硬断言（B11/R5）。回归（本轮真跑）：单测 **69/69**、m16b **43/43**、m14 **26/26**、m19 **49/49**、lib 自测 **27/27**（数字与日志见 `tests/README.md` M24 轮表）；**其余套件按约定留到 M24→M29→M20 收尾统一跑**。收尾修两个测试工具 latent bug（Windows 隐藏文件坑，产品无关）：`shieldLlm.restore` 的 `writeFileSync('w')` 对 Hidden 密钥库吃 TRUNCATE_EXISTING 的 EPERM → 先删再写 + attrib +H；`restore-llm-key.mjs` 的 copyFileSync 覆盖隐藏残留同坑 → 先删再拷；lib 自测 27/27 复绿。现场：llm-keys.dat 284→284、用户 llm.json（active=magpie 双档案）/ini/core.db* 逐字节原样、既有表 schema 不变、audio_analysis 行数 1→1、lyric\ 6 份文件原位、无残留进程。**未跑项**：真生成（烧 token，约定不跑）、CPU 增量（无自动化口径）。**剩余顺序 M29 → M20**，全部必做剩 **3–4 天**（本节上方已重算：M29 2–3 + M20 1；M24 的 1 天已发生去掉）。**下一位 M29（§2.9，2–3 天）**：情绪画像 + 两段式生成，直接建立在 M24 外置模板与 M22 分析结果上；`llm_mood_pass=0` 回单段。

**历史进展（2026-11-21，v3.3）**：**M23 已交付 + M23/M20 转必做**（用户「可选我要全做了」）——本次 `M23:` 提交：边车 `core/autostyle.mjs` 纯函数 + `auto_style` ini 开关（默认开）+ GET analysis 就绪附 `autoStyle`；内核 `styleIntensity` 只在决定真被应用时发（`SetStyleApplied` 门，bound/title 永不发）、条目 `styleTier`/`audioReactive`、`TryAutoStyle` 先挡 bound/title 才挑候选；渲染器/模板读强度、面板详情/own bar、教程补字段。验收 **60/60**（S8+B7+R37+Z8，日志 `tests/m23/out/acceptance-run-m23.log`）：三条合成轨落三档（lively 1.4 / calm 0.5 / steady 1.0）、优先级保护专门断言全过、auto_style=0 回旧行为、老渲染器零报错。收尾修三处：沙箱陈旧 conn 根因（不是端口/token）、内核强度泄漏（R3 抓住）、套件注入时序（驱动自己放歌）。回归逐个真跑：单测 **69/69**（+21）、m16b **43/43**、m28 **42/42**、m33 **27/27**、m25 **57/57，1 SKIP**（第一遍 54/57、第二遍 55/57 死时间伪影，第三遍全绿；证据 `tests/m22/out/m25-a7-deadtime-evidence.txt`，判据未改）、m22 C1/C2/C3 **39/61/40**；`llm-keys.dat` 284→284、用户 `llm.json`（active=magpie 双档案）/ini 逐字节原样、core.db 既有 8 张表完好、lyric\ 6 份 AI 动画原位、无残留进程。**CPU 增量 <5% 无可靠自动化口径如实未验证**；真网络歌曲长时听感、多屏未跑。**剩余顺序 M24 → M29 → M20**，全部必做剩 **4–5 天**（本节上方已重算：M23 1 + M24 1 + M29 2–3 + M20 1 = 5–6 天，M23 已发生去掉）。**下一位 M24（§2.6，1 天）**：提示词外置 + 失败重试一次，clockHz 模板注入清掉 M25 起的口径债务。**M24 债务不变**：`core/llm.mjs` L27「每 25 Hz」本轮 m23 S8 逐字节核验未碰，注入归 M24（§2.6 与 HANDOFF §5 第 6 项）。

**历史进展（2026-11-21，v3.2）**：**M22 已交付**——C1 `542bda0`（边车 `core/audio.mjs`：ffmpeg 8kHz 单声道 → 8 段 biquad 带通 **60Hz–4kHz（Nyquist 收口**，v1 §5.3 的 16kHz 顶与 §2.4 的 8kHz 冲突按 §2.4 定稿处理并在 commit 注明）+ energy + beat（1.35 倍/≥120ms）+ BPM，每帧 10 字节落 `audio_analysis` 表（fps/sha256/mtime 指纹作废重析、懒建表），POST analyse / GET analysis 两路由，`audio_reactive`/`--no-audio` 开关与降级链日志）+ C2 `dc539cd`（内核 `src/Audio.cs`：Request fps=ClockHz、FrameAt 用**缓存行自己的 fps**、AddFields 桌面层/置顶层/面板 tick 三处同源、SetClockHz 改频重析、SetClock 门「歌词开 OR 页面订阅音频」、搭车下发 bands/energy/beat/audioIndex 或 audioPending、--no-audio 透传硬关）+ C3 本次 `M22:` 提交（内置/模板渲染器 v1 §5.6 映射：energy→呼吸 2.2%/1.6%、bands→8 粒子柱高度/色相 190°+16°×i、beat→0.34s 衰减脉冲，四档降级 pending 先清零，`audio()` 快照 + ack 可选 audioMode 进 drift 日志；两份教程补字段 + 25Hz 旧口径对齐 clock_hz；像素判据 P 组 + K5/K6 软关退档实证；五份文档口径）。验收三段 **C1 39/39 + C2 61/61（0 SKIP）+ C3 40/40 = 140/140**（最终重跑日志为权威，`tests/m22/out/acceptance-run-m22-c{1,2,3}.log`）：真程序四项（30s≈900 帧 clocks 30.0Hz / seek 60s ai=1838 / 暂停 ai=1845 e=189 极差 0 / **像素随能量变化**响段 26120 vs 轻段 0、整帧差 3.51%）、同源逐值相等、改频 30→60 过渡不漂移、降级链四档日志原文（**K5 软关+内置渲染器 drift `audio=words` 已实证**）、两开关差异（--no-audio 订阅页 0 帧 vs 软关 630 帧 audioPending）、老渲染器零报错、沙盒 rAF p95 0.3/0.4ms——全部数字与口径见 §2.4 交付摘要与 `PLAN.md` M22 行。**CPU 增量 <5%（v1 §5.8）无可靠自动化口径，如实未验证**；真网络歌曲长时听感、多屏未跑（本轮全用本地合成音轨）。回归（C3 轮逐个真跑）：单测 **48/48**（+9 音频）、m22 C1 **39/39**、m16b **43/43**、m28 **42/42**、m33 **27/27**、m25 **57/57，1 SKIP**（第一遍 55/57 的 C4/I2 是已登记的死时间测量伪影，重跑全绿；m25 套件判据未改，缺陷登记 HANDOFF §4.5 第 11 条与 tests/README）；`llm-keys.dat` 284→284、用户 `llm.json`（active=magpie 双档案）/ini 逐字节原样、core.db 既有 8 张表完好、无残留进程。**剩余顺序 M23 → M24 → M29 → M20**，必做 **3–4 天**、含可选 **5–6 天**（本节上方已重算）。**下一位 M23（可选，§2.5，1 天）**：BPM/能量挑默认模板与强度，直接消费 M22 现成的分析结果与协议字段，纯增量。**M24 债务不变**：`core/llm.mjs` L27「每 25 Hz」本轮逐字节核验未碰，`{{clockHz}}` 注入归 M24（§2.6 与 HANDOFF §5 第 6 项）；教程/模板/示例的 25Hz 旧口径已在 M22 C3 对齐。

**历史进展（2026-11-21 上午，v3.1）**：**M25 已交付**——C1 `8a7d959`（内核频率：`clock_hz` 白名单 25/30/50/60 默认 30、`music_tick_ms` 默认 250 clamp 100..1000、`Music.cs` 专用线程 + 高分辨率 waitable timer、`SetClockHz` 不重建表面、`clockHz`/`clocks` 协议字段只加不改）+ C2 `b84fcfb`（面板手感：rAF 插值 + `transform:scaleX` 播放条，拖动/暂停/seek/换歌不回跳，设置页零改动）+ C3 本次 `M25:` 提交（五份文档口径对齐，产品代码零改动）。验收 `tests/m25/run.mjs` **ALL PASS 57/57，1 SKIP**（F CPU 增量无可靠自动化口径，如实未验证；日志 `tests/m25/out/acceptance-run-c2.log`）：A4 err95=16.4ms、A5 paint95=0.1ms、D1–D4 不回跳、30/60Hz 各跑一次、E 保守对照（回滚档插值仍开，差异被低估而非高估）——全部数字与口径见 §2.7 交付摘要与 `PLAN.md` M25 行。**H24 重大环境发现**：Win11 24H2 `WM_TIMER` 量化 15.625ms 且 `timeBeginPeriod` 失效，`DispatcherTimer` 到不了 30/60Hz（连一直以为的 25Hz 也没真到过），专用线程 + waitable timer 解决，详见 HANDOFF H24。回归（C1/C2 两轮均真跑）：单测 **39/39**、m16b **43/43**、m28 **42/42**、m33 **27/27**；`llm-keys.dat` 284→284、用户 `llm.json`/ini 逐字节原样、无残留进程。**剩余顺序 M22 → M23 → M24 → M29 → M20**，必做 **5–7 天**、含可选 **7–9 天**（本节上方已重算）。**下一位 M22（§2.4，2–3 天）**：直接消费 M25 定形的契约（`docs/M25-plan.md` §4.4），`Music.cs`/`Sources.cs` 同一人连着收尾，不开并行线。**M24 债务已登记**（`core/llm.mjs` L27「每 25 Hz」与实际 `clock_hz` 不符，M24 外置时以 `{{clockHz}}` 注入修正，见 §2.6 与 HANDOFF §5 第 6 项）。

**历史进展（2026-11-20，v3.0）**：**M31 已交付**——该轮 `M31:` 提交（产品 6 文件 + `tests/m31/` + 文档一次入库），§2.11 三条缺口全修：预设 magpie `keyRequired:false`（目录 JSON + 内置兜底表两处同步，复用免 key 通道）、占位符/Toast 端口 8080→3425 加注「以你网关实际端口为准」、`llm_timeout` 默认 180→300（实测 174.6s 的约 1.7 倍余量）+ 钳制上限 300→600 + 内核等待改「边车超时 + 60s 宽限」、**超时不纳入自动换模型重试**且文案说人话给建议。验收 `tests/m31/run.mjs` **ALL PASS (48/48)**（日志 `tests/m31/out/acceptance-run-m31.log`；**GUI 实跑**，不沿用边车直调结论）：预设空 key「测试连接」+「AI 写动画」双通、429 对照组换模型重试成功、300 秒真超时只发一次不重试、真网关 `test()` 895ms verified=true；**真生成（174s+ 烧 token）未跑如实标注**；回归单测 38/38、m16b 43/43、m28 42/42，m10/m18/m19/m26/m30 未跑（前置见 §2.11 交付摘要）；`llm-keys.dat` 284→284、用户 `llm.json` 逐字节还原。**贯穿规则首次适用**：M31 验收脚本直接进仓库 `tests/m31/`，不留 `E:	oolsmedia-test`。**剩余顺序 M25 → M22 → M23 → M24 → M29 → M20**，必做 **6.5–9 天**、含可选 **8.5–11 天**（本节上方已重算）。**下一位 M25（§2.7，1.5–2 天）**：实施方案 `docs/M25-plan.md` 已落盘入库，10 项设计决策定稿、M22 契约前置定形，验收骨架 `E:	oolsmedia-testm25` 就绪但未执行；现在基线干净（M31 已入库），按 **C1→C2→C3** 开工，**不开并行线**；M25 验收脚本开工时按已生效的新规则搬进仓库 `tests/m25/`（`docs/M25-plan.md` 的老惯例文字不改）。M24 有一条频率口径债务（`core/llm.mjs` L27「每 25 Hz」与实际 `clock_hz` 不符，见 §2.7 债务登记，M25 C3 commit 时同步进 HANDOFF.md）。**M32 已交付**（`a0285b1`，八套验收进仓库，真跑 m28 42/42 + m16b 43/43，详见 §2.12）；**M30 已交付**（`61b2b43`，验收 ALL PASS 58/58，日志 `m30/acceptance-run-m30fix4.log`；首轮 47/59 的经过见 §2.7；未验证四项——真点开始菜单 E2b/E3b、锁屏让路、托盘勾选态、多屏每屏一层——如实记在 `PLAN.md` M30 行）。另：**Magpie 连接实测档案在 §0.4（2026-11-20 M31 轮已刷新）**——预设路线原生可用（GUI 实跑 + 真网关 smoke）；部署 `llm.json` 本轮实测为 `active:legacy` 且只剩 legacy 一个档案（v2.7 记录的 Magpie custom 档案已被历史测试工具 `restore-llm-key.mjs` 走 M16 迁移路径重建 llm.json 时抹掉，非用户切回；恢复用户档案与修工具 bug 已于同日收尾轮完成——H22 档案保全 + 回归自测 27/27、Magpie 配置按预设恢复双档案 active=magpie，见 §2.11 收尾修复；M31 验收轮本身 shield 隔离、sha256 逐字节还原，未动用户文件，见 §0.4）；magpie 0.1.4461、penguin 插件已注册登录（网关共 6 模型）；ini 的 `llm_timeout=300` 与新代码默认一致。模型 id 写法 `<provider>/<model>`、Essential 档并发约束、已知坑与「密钥不入库」纪律仍见 §0.4。

**互斥提醒**（同一时间只开一条动同一批文件的线）：`src/MainWindow.cs`（M29，M31/M25/M22/M24 已交付）、`core/llm.mjs`（M29，M31/M24 已交付）、`ui/app.js` + `ui/style.css`（M29，M25 已交付）；M22 与 M25 都碰 `Music.cs`/`Sources.cs`——**两条均已交付（M25 2026-11-21 上午、M22 同日下午），同一人连着收尾的规矩已兑现**。**M32 已交付（纯增量，产品代码零改动）；M31 排在 M25 前避开并行的安排已兑现。**

---

## 4. 已经不需要再讨论的事

- **浏览器支持策略（2026-11-22 拍板）**：面板运行时是 **WebView2 Chromium 157**（实测 `157.0.4341.60`），版本锁定。**允许使用 Newly available / Limited availability 特性，不引入任何 polyfill、不为老浏览器写兜底分支**。已确认可用：`appearance: base-select`（135+）、`::picker(select)`、popover、anchor positioning（157+）、`@starting-style`、`transition-behavior: allow-discrete`。**但要做特性检测**（如 `CSS.supports("appearance","base-select")`）以便运行时被降级时优雅退化不报错。
- **UI 设计纪律（M34/M35 的验收判据，全部可算）**：
  - **字阶 6 档** `12/13/14/16/20/26px`，**禁半像素**（现有 10.5/12.5 废除）；字体保持系统栈不引 webfont（离线桌面程序不背几 MB 中文字体）；数字用 `font-variant-numeric: tabular-nums`，**不换等宽字体**（等宽小标签是 AI 通病第 5 条）；行长 <80 字符。
  - **圆角三档**：容器/卡片 `10px`、控件 `6px`、chip/角标 `4px`；特例只留 `999px`（开关滑轨）与 `50%`（圆形图标钮）。**现状 9 种值失控**（999px×17 / var(--radius)×10 / 50%×8 / 10px×8 / 9px×6 / 8px×6 / 14px×3 / 12px×2），要收敛。
  - **阴影只给真正浮起来的**：下拉 picker、弹窗、toast 三处；**卡片一律 `box-shadow: none`**，层级靠底色分层 + 1px 边框。
  - **accent 取情绪画像 `palette[1]`**（M29 数据复用，别的壁纸软件没有这份数据）；**对比度不足则只提明度不动色相**（保住模型给的色相意图）；`palette[1]` 缺失或画像未就绪**回落固定中性色，不许乱跳**；切歌 **600ms ease 过渡一次**，不做持续动画。**强调色只用在当前项/播放态/主按钮**，大面积保持安静（`frontend-design`：boldness 只花在一个地方）。
  - **对比度分场景**：正文 **≥4.5:1**；非文本元素（图标/边框/picker 项）**≥3:1**（`branded-select-styling` 明确要求 picker 文本至少 3:1）。
  - **焦点指示**：用 **`:focus-visible`**（不是 `:focus`）+ **`outline`** + `outline-offset`；**不用 `box-shadow` 做焦点环**（否则须给 `forced-colors` 兜底）；自定义环对比 **≥3:1**。优先浏览器原生环。
  - **交互目标 ≥24×24 CSS px**，用 `min-block-size`/`min-inline-size`/padding 实现，**不用固定 width/height**（内容要能把目标撑大而不是缩小）。
  - **浅色主题不做**（常驻桌面的壁纸面板，深色是对的语境；双主题会让 token 与验收面翻倍）。**`prefers-reduced-motion` 必须支持**，按 M34 的分类型规则。
  - **取证方式**：**DOM + 计算样式断言为主**（圆角只允许三档、卡片 `box-shadow: none`、字号只允许 6 档、对比度阈值、目标尺寸、ARIA/原生语义状态）；**截图只作人工目检证据，不设像素阈值**（像素阈值在字体渲染/DPI/动画时序下极脆，m25 死时间伪影就是教训）。
- **技能使用纪律**：动 HTML/CSS/客户端 JS 前**先跑 `modern-web-guidance`**（`npx -y modern-web-guidance@latest search "<2–5 词英文查询>"` → `retrieve <id>`），别凭训练记忆写——本次就是它推翻了「自建 combobox」与「一刀切关动画」两个错误方案。视觉方向走 `frontend-design` 的两遍法。
- **§14 六个拍板项已按推荐值落地**：DPAPI 密钥；精确绑定优先、歌名只做兜底；无专属动画回内置（不自动烧 token）；视频编码不支持只报错不转码；场景只跳过不删条目；情绪两段式默认开（`llm_mood_pass=1`）。
- **M27/M28 已完成**，README 的壁纸类型表已去场景、补了「视频编码支持哪些」。
- **旧版 §13 的 "本机没有 E 盘" 已过时**：现在源码 `E:\deepseekworkspace\penguin-wall2`、部署 `E:\penguin-wall2`、测试资产 `E:\tools\media-test`（`m8/ini.mjs` 提供 `shieldIni()`/`shieldLlm()`）。
- **代码风格约束照旧**：`build.cmd` 用 .NET Framework 的 `csc` 14.8，**只支持 C# 5**（不用 `$"…"`、`?.`、`out var`、元组、`using` 声明、`raw[6..]`；JSON 用 `System.Web.Script.Serialization`）。另外记住：`LlmConfig`/`SecretVault` 里有 `File` 属性，静态文件调用要写 `System.IO.File.*`。

## 5. 每个模块的固定动作

1. 写代码 → `node --test core/test/`（新增项必须先在单测里跑通）；
2. `cmd //c build.cmd` → `BUILD OK` + `DEPLOYED`；
3. 真程序验收（假接口 + 面板驱动 + 日志/截图断言），测试目录**仓库 `tests/mNN/`**；**贯穿规则已生效（M32 已落地，2026-11-20，`a0285b1`）：往后所有模块的验收脚本直接写进仓库 `tests/mNN/`，不再留 `E:\tools\media-test\`（§2.12）；开发机原件保留作历史档案与回退底牌**；
4. 同步 `README.md`、`PLAN.md`（模块行 + 证据 + 回滚）、相关记忆文件；
5. 单独 commit，`git status --short` 干净后再进下一个模块。

---

## 12. M36 歌词可读性 —— ✅ 已交付（v1.2.1，2026-11-26）

> 2026-11-25 决定：软件回滚到 v1.0 的渲染行为，不再热修，转入正式设计。
> 2026-11-26 **按这条设计做完了**：给每个字垫一层柔和阴影（不是描边）。

**做成什么样**：
- `assets/lyric/shadow.js` 改 `CanvasRenderingContext2D.prototype.fillText`，画字前后临时设阴影再还原；
  亮字配深影、暗字配浅影，<16px 的字不动。注入链排在渲染器前面，内置渲染器与 AI 动画层一起吃。
- 可调：设置 → 歌词 →「歌词阴影」开关 + 0–100 滑块（ini `lyric_shadow` / `lyric_shadow_strength`），
  拖完立刻重建歌词页生效。
- 实测（白字压纯白底 40px，Chromium 量像素）：强度 0 → 最暗 189；70 → 110；100 → 84（纯白=255）。

**还没覆盖到的**：开「歌词置顶」时歌词画在独立的顶层窗口（`LyricOverlay`），那条链**没有**打这个补丁，
看到的是 AI 动画层自己画的彩色光晕。用户认可那个观感，暂不统一——要统一时把同样的前缀拼到覆盖层那条链即可。


> 2026-11-25 用户决定：**软件回滚到 v1.0 的渲染行为**，这个功能不再热修，转入新阶段正式设计。

### 12.1 问题

亮色壁纸（白描、浅色插画、亮视频、纯白网页）上歌词几乎看不见。实测：白底上文字带亮度 **252.6/255**，
白字对背景对比度 **1.0:1** —— 不是配色配错，是渲染器根本不看背景，也没有任何字形保护。

### 12.2 已经试过的三种做法（全部撤回，连同代码）

| 版本 | 做法 | 结果 |
| --- | --- | --- |
| v1.1.0 | 底衬画在**内置渲染器**里 | **无效**：默认是注入模式（`lyric_topmost=0`）+ AI 生成动画层，不经过内置渲染器 |
| v1.1.1 | 底衬提到**注入脚本最前一段**（`#penguin-scrim`） | 技术生效（6.10:1），但**观感不行**：一大块渐变压在动态壁纸上像块黑板 |
| v1.1.2–1.1.4 | 改写 `CanvasRenderingContext2D.prototype.fillText` 做**描边 + 阴影**，颜色跟字色反着来，面板三个控件可调 | **仍不理想**：深色字压黑底时白边生硬；逐字描边在细笔画面画上显脏；用户判定「不太行」 |

**回滚范围**：`assets/lyric/lyric-layer.js`、`src/Sources.cs`、`src/LyricOverlay.cs`、`src/Engine.cs`、
`src/MainWindow.cs`、`ui/app.js` 全部回到 v1.0 状态；ini 键 `lyric_scrim` / `lyric_outline*` **作废**。

### 12.3 下一阶段要先想清楚的事（别再直接上手改）

1. **谁该负责可读性**：渲染器自己（每个 AI 层各画各的，改不动）、注入层（能罩住所有层，但观感重）、
   还是**内核**（在合成层做对比度评估）——三者的边界要先定，别再一次次换位置。
2. **判据要能量**：目标不是「画出某种效果」，而是**可测量**——例如「文字区域与局部背景的对比度 ≥4.5:1」，
   且要有**不破坏画面的**测量口径（整屏亮度会被壁纸带偏，上一轮就踩过）。
3. **动态歌词**：字会移动/缩放/淡入，静态覆盖物天然冲突。要么跟着字走（描边/阴影），
   要么由渲染器在**画字前采样自己的局部背景**——后者 AI 层不可控，需要契约层支持。
4. **用户可调**：面板控件（开关/强度/颜色）已在 v1.1.4 做过一版，**代码已随回滚撤掉**，
   重做时可以直接复用那次的设计（`docs/lyric-renderer-guide.md` 旧版 §5.9 有留档）。
5. **别再用底衬**：用户明确否掉了「固定一块渐变」这种形态。

### 12.4 验收口径（草案）

- 亮底（白/浅色）与暗底（黑/深色）各一组测试壁纸，**同一份歌词**在两边的可读性都要达标；
- 判据用「文字像素与其邻域背景的对比度」而不是整幅平均亮度；
- **对照截图必须人工过目**（这是上一次失败的直接原因：数字过了，观感没过）；
- 回滚开关：至少有一个 ini 键能一键关掉，默认值待定。

---

## 13. M37 歌词同步 —— 逐字部分 ✅ 已交付；「与鼓点节拍对齐」仍未做

> 2026-11-25 用户提出：歌词动画的节奏跟歌里实际节拍对不上。
> 2026-11-26 拆成了两件事：**「第几个字在唱」**（已解决，见 13.5/13.6）和
> **「画面脉冲跟鼓点对齐」**（13.4 那四件事一件没做，仍然待排期）。


> 2026-11-25 用户提出：**歌词动画的节奏跟歌里的实际节拍对不上**。先记档，不在当前阶段热修。

### 13.1 现象

歌词动画的起伏/脉冲与正在播的歌听感不同步——鼓点到了，画面还没动；或者画面在无关的位置跳动。

### 13.2 已知的链路（先看清再看要不要动）

1. **时钟**：内核以 ini `clock_hz`（默认 30，白名单 25/30/50/60）下发 `penguin-clock`，
   带 `positionMs`。渲染器按它算当前行与逐字进度。
2. **音频**：边车用 ffmpeg 离线分析（8kHz 单声道 → 8 段对数频带 + 能量 + 节拍 + BPM）落 `core.db`，
   内核按缓存行自己的 fps 取帧随 `penguin-clock` 搭车下发（`bands[8]/energy/beat`）。
3. **节拍**：`beat` 是分析阶段算出的标记（低频超前 0.5s 均值 1.35 倍且距上次 ≥120ms），
   渲染器侧再做 0.34s 指数衰减脉冲。

### 13.3 可能的失配来源（待逐一实测排除，不许猜）

- **分析用的是文件时间轴，播放是流时间轴**：起播前的缓冲、seek、暂停恢复都可能让两者错位；
- **`beat` 判据的滞后**：超前 0.5s 的均值检测本身带延迟，听感上的「点」未必落在检测到的位置上；
- **渲染器的平滑**：0.18–0.34s 的衰减/平滑会把脉冲往后拖，越平滑越显得「慢半拍」；
- **`clock_hz` 与画面帧率不一致**：30 Hz 时钟 + rAF 插值，脉冲落地时间可能有半帧级抖动；
- **AI 生成的动画层**：它自己决定怎么用 `bands/energy/beat`，可能用在非节拍位置（契约没强制）。

### 13.4 下一阶段要先做的事

1. **造一个可听可见的对拍素材**：把节拍点已知的音轨（合成鼓点）跑一遍，
   记录「音频时间戳 → 下发 beat 的时间戳 → 画面脉冲峰值」，三者画在一张时间轴上量偏移。
2. **定判据**：偏移在多少 ms 内算合格（建议先量，再按听感定阈值，**不许先拍数字**）。
3. **区分是内核下发错还是渲染器用错**：同一份 beat 数据喂给内置渲染器与一个固定的参考渲染器，对比峰值位置。
4. **AI 层的问题单独处理**：契约里对 `beat` 的用法是否要给出「必须在此后 N ms 内响应」的约定。

**2026-11-27 代码复核补充（已定位的三处确定性滞后/误触发源与改造方案）：**
1. **渲染侧对称 180ms 慢平滑 + 高能段淹没鼓点**：`assets/lyric/lyric-layer.js` 当前 `AUDIO_SMOOTH = 0.18` 对上升和下降一视同仁，把瞬态鼓点峰值拖慢 80–150 ms；且 `audioPulse = Math.max(audio.energy, env)` 在副歌高能量段（`energy` 常驻 0.75–0.85）会淹没 `beat` 击打落差。→ 改造为**非对称包络（Fast Attack 15–30 ms / Slow Release 180–300 ms）**，并将背景能量呼吸与瞬态鼓点冲击拆开表达。
2. **分析侧单频段阈值局限**：`core/audio.mjs` 仅拿 `band 0`（60–101 Hz）对比前 0.5 s 均值，易漏军鼓/亮底鼓并在贝斯长音处误触发。→ 升级为**多频段正差分（Spectral Flux：累加各频段正向能量增量）+ 低中频加权 + 双向局部峰值定位**（离线分析无须受因果窗口限制）。
3. **利用离线分析“预知未来”补偿端到端延迟**：IIR 群延迟、`MediaPlayer` 音频缓冲、`PostWebMessage` + rAF + DWM 合成带来固定偏移；按 13.4 第 1 步用合成鼓点实测偏移后，可在 `src/Audio.cs` 的 `FrameAt(positionMs)` 引入实测校准的提前量（`audioLeadMs`）一次性抵消。

### 13.5 逐字轨已接入 —— ✅（2026-11-26）


- **先试的错路**：用已有音频分析（8 段中频 → 人声活动）把行内逐字时间重分配，做「唱的时候快、换气时停」。
  能算（wy:347230 46/46 行、wy:3453304463 66/67 行），但这只是**在假时间表上再猜一层**——
  LRC 只给行级时间，words[] 是按字数均分的编造值。人声分离也救不了：它只知道「有没有在唱」，
  不知道「第几个字在唱」。分支 `feat/audio-driven-sweep` 已删，main 未受影响。
- **真正的缺口**：平台歌词只问了行级 LRC。网易云同一接口加 `yv=-1` 会带回 **yrc 逐字**
  （`[行起点,行时长](字起点,字时长,0)字`），这是精确值，不是估计。
- **已交付**：`core/lyric-api.mjs` 要 yrc；`core/api.mjs` 优先用 yrc，缓存带 `source.wordSync`
  标记（`yrc` / `lrc-only`）只问一次，重问失败回退旧缓存；解析用早已存在且有单测的 `parseYrc`。
  实测 `wy:186513 私奔` → `from=platform-yrc`、`format=yrc`、`wordByWord=true`、`把@21.74 青@21.92 春@22.33`。
- **覆盖率是硬约束（14 首缓存样本实测）**：有 yrc 的只有 **3 首**（私奔、海屿你、寂寞先生），
  其余 11 首（含海阔天空、晴天、起风了）只有行级 LRC → 仍走均分。
  酷狗 krc 有逐字但内容是 `krc1` 加密，标准 XOR+zlib 十余种组合未解开；QQ qrc 亦加密。**两者都未接入**。
- **仍未解决**：无 yrc 的歌怎么显示。现在是「假逐字扫光」，观感差且对错无法验证；
  倾向「有逐字才扫光，没有就整行高亮」——**待用户拍板**。
- 13.4 那四件事（对拍素材、偏移判据、内核 vs 渲染器、AI 层契约）**一件都没做**，仍然有效。

### 13.6 汽水（Qishui）逐字：可选增强，ini `lyric_qs` 默认关 —— ✅（2026-11-26）

- **接口事实**：汽水 `/luna/h5/seo_track?track_id=` **免签名**，返回明文 KRC
  （`[行起点,行时长]<组偏移,组时长,0>字…`，偏移相对行首，组内多字按码点均分）。
  但「按歌名搜 id」要 `x-helios`/`x-medusa`，那是官方 SDK 的产物（`lane128/mygo-music-qishui`
  也是在沙箱里跑官方 SDK，不是自己算）——没有 SDK 就别想自己签，实测 `/luna/pc/*`、
  `/luna/search/*` 全部空响应或 1000062「应用版本有风险」。
- **所以**：搜索借第三方中转，**歌词自己直连官方**（第三方只看得到搜索词）。
- **跨源即跨版本**（汽水《海阔天空》4:00 vs 库里 5:26）：行的时间轴一律用我们自己的 LRC，
  汽水只贡献**行内相对分布**；文本对不上的行逐行跳过，宁可不错。
- **实测**：缺 yrc 的 11 首里，汽水补到 5 首（唯一/恋人/想自由/降温/海阔天空）；
  `wy:347230` 落到 **31/46 行**，代价是一次 5–6 s（中转搜索 + 官方取词），之后走缓存；
  中转会偶发 5xx（同一分钟里见过 504），已内置重试一次。
- **默认关**：它会在播放路径上多打两个网络请求，宁可让人主动开（ini `lyric_qs=1`）。
  关着时 `createApi` 根本拿不到这个服务，一个请求都不会多发。
- **未完成**：没拿到 yrc 又没匹配到汽水的歌仍是均分；krc/qrc 的加密格式仍未解（现在也不需要）。

---

### 13.7 明确留给以后：**没有逐字歌词的那部分** —— ❌ 未解决（2026-11-26 记，不打勾）

结论先说：**这条没解决，也不打算再用"猜"的办法解决。**

现状（实测，14 首缓存样本）：
- 网易云 yrc 逐字：**3 首**；
- 汽水 KRC 逐字：**5 首**能用——但必须**同版本**（时长差 ≤5 秒）。跨版本的一律作废
  （《海阔天空》库里 5:26 vs 汽水 4:00，整首字序列只对齐 59%；《晴天》只有 10%）；
- 剩下的歌**没有逐字**，行内是平台 LRC 按字数均分出来的假时间。

已经落地的处理：**没有逐字就不做字级扫光**（`source.wordByWord=false` → 整行点亮），
别拿假时间骗眼睛。见 §13.5 与渲染器契约 §5.10。

**以后真正要解决的，按优先级：**
1. **更多能对版本的逐字源**：现在只有网易云 yrc + 汽水 KRC 两条腿。TME 三家（QQ qrc / 酷狗 krc）
   都是加密格式，签名要官方 SDK，未接。
2. **同曲不同版的识别**：现在靠时长闸门（±5 秒）粗筛。更稳的做法是按**段落结构 + 歌词行数 + 字序列对齐率**
   判定"是不是同一版"，对齐率过低就不采用。
3. **人声分离（最后手段，成本最高）**：它只能给"这一秒在不在唱"，给不了"第几个字在唱"，
   配上强制对齐（forced alignment）才可能接近逐字，但那是另一个量级的工程。

**2026-11-27 补充评估与务实落地思路：**
- **榨干现有两腿**：优化 `core/qs-lyric.mjs` 的 `byText`（当前 `Map` 首现去重导致重复副歌共用首段字分布，改为按行序/时间窗口匹配）并增加**整首对齐率门槛**（如对齐行数 < 60% 整份放弃），比单一 `±5 s` 时长闸门更防错版；同时原平台完全无词时允许同版本汽水 KRC（时长差 ≤ 3 s）直接作为主歌词。
- **外部逐字源优先级**：不与 TME 加密协议死磕；若要扩充覆盖率，优先调研社区公开静态逐字库（如 AMLL 生态公开 TTML 仓库），做成类似 `lyric_qs` 的可选开关。
- **强制对齐边界**：人声分离 + Forced Alignment 绝不塞入便携本体（守住 5–6 MB 零重依赖调性），未来只考虑做成类似 Magpie 的可选外部本地服务接口。
- **非逐字视觉兜底**：为无逐字模式设计专属行级动效（换行缓动上推/聚焦淡入 + 随真实鼓点呼吸），使其呈现刻意排版感而非降级残缺。

### 13.8 **没有歌词的歌** —— ❌ 待处理（2026-11-27 记，用户点名要写进计划）

注意这跟 13.7 不是一件事：
- **13.7** = 有歌词，但**没有逐字时间**（行内是均分）。
- **13.8（本节）** = **根本没有歌词**——平台的歌词接口返回空，界面只能显示「这首歌还没有歌词」。

**现状**：`core/lyric-api.mjs` 只给 **网易云 / QQ** 做了平台兜底（`from: platform`），
酷我 / 酷狗 / 咪咕 走的音源脚本常常 `音源没给歌词`，日志长这样：

```
lyric: no doc for kw:505729466: 音源没给歌词
```

**可以做的（按性价比排）**：
1. **给剩下的平台接平台歌词兜底**：酷我的 `mlyric.kuwo.cn/mobi.s` 已验证可用（`?f=bodian&q=<base64>`，
   返回 base64 的 LRC，只有行级，够用）；酷狗要 krc 解密（13.7 已记，未解）；咪咕待验证。
2. **跨平台按歌名找词（需带时长闸门）**：这首在 A 平台没词，就拿「歌名 + 歌手」去 B 平台要
   （复用 `core/search.mjs` + `SameSong` 判定 + `±5 s` 时长闸门——行级 LRC 同样怕专辑版/剪辑版/Live 版前奏差十几秒导致整首早晚错轴）。
   - **顺带红利**：优先向**网易云**跨平台搜索并走 `netease(wyId)`，不仅补出歌词，还能一并带回 `yrc` 逐字轨与 `tlyric` 翻译，同时缓解 13.7。
   - **无词负缓存与汽水兜底**：原平台无词时允许同版本汽水 KRC（时长差 ≤ 3 s）直接兜底为主歌词；全平台都找不到（如纯音乐）则写入短周期负缓存，避免每次播放重复搜索。
3. **手动导入歌词 / 手动粘贴 + 时间偏移微调**：用户手里有 LRC 的情况，给一个「指定歌词文件 / 粘贴歌词」的入口，
   存进 `core.db` 缓存并标记 `wordSync: 'manual'`（不被自动刷新覆盖）；同时利用渲染器已原生支持的 `doc.offsetMs`（`assets/lyric/lyric-layer.js` 已消费），在正在播放页提供 `±0.5 s` 快捷偏移微调，方便修正前奏差异。

**验收口径（先定，免得又"改了看不见"）**：拿 5 首已知无词的歌，改完必须能出词；
出的词在页面上行数 > 0 且首行时间对得上；日志有明确来源（`platform kw` / `manual`）。

### 13.9 歌词未完成项推荐推进顺序（2026-11-27 讨论草案）

1. **§13.8 无词兜底**：投入最小、体感改善最直接，且跨平台命中网易云时顺带反哺 `yrc` 逐字率。
2. **§13.4 鼓点对齐**：先造合成鼓点实测端到端偏移，再改渲染侧 Fast Attack / Slow Release、分析侧 Spectral Flux 与 `audioLeadMs` 提前补偿；对内置与所有 AI 动画都是全局加成。
3. **§13.7 逐字增强**：优化汽水行序匹配与对齐率门槛、按需评估公开 TTML 逐字源，并为无逐字歌曲补充专注排版感的行级动效。

## 14. 新阶段 · M38 前端与交互优化（下一阶段的大头，待排期）

> 2026-11-25 用户定调：**优化前端与交互仍是下一阶段的大头**。M35 只做了 token 层与控件层，
> 面板的信息密度、操作路径、反馈节奏都还没系统做过。

### 14.1 现状（M35 交付后的真实状态）

- **只有一套皮了**：v1 旧皮已按约定删除，ini 的 ui_theme 不再读（留着也不生效）。
- **token 层已收口**：字阶 6 档、圆角 5 值、卡片零阴影、:focus-visible、目标 ≥24px、对比度实测全 ≥4.5。
- **结构与信息架构仍是老样子**：六个视图分组、列表 + 右栏预览、设置页是脚本动态拼的。

### 14.2 这一阶段该解决的（草案，按痛感排序，待用户确认）

1. **设置页是动态拼 HTML**：加控件靠字符串拼接，改一处要动多个分支（v1.1.4 加三个描边控件就插了 4 处）。
   → 要不要引入一个最小的字段声明表，让一个控件只写一次？
2. **信息密度**：库里一行只放得下名字 + 几个 chip；缩略图有了（M20）但列表仍偏挤。
3. **操作路径**：常见动作（绑歌、设默认、重新分析情绪）藏在条目详情里，缺快捷入口。
4. **反馈节奏**：AI 生成一次约 100 秒，现在只有等待窗；要不要进度、预估、可取消。
5. **空态与错误**：文档要求「错误不道歉、说清怎么修」，实际文案还没系统过一遍。

### 14.3 约束（不能破的）

- 结构与 DOM 选择器不能乱动——m18 / m26 等既有断言靠它吃饭；真要动，先补断言再动。
- 动 HTML / CSS / 客户端 JS 前**先跑 modern-web-guidance**（它已经纠过两次实质错误）。
- 视觉方案按 frontend-design 两遍法：先出 token 与布局方案 → 对照 AI 通病自查 → 再写码。
- **验收含人工过目**：这条是 2026-11-25 歌词三轮失败换来的教训。

### 14.4 2026-11-27 代码与前端 UI 审阅补充（v3 审美与代码卫生）

> 本节基于实际截图（`docs/img/panel-v2.png`、`tests/m35/out/shots/v2-*.png`）与源码审阅形成，交互概念原型曾输出至会话 artifact 供参考；动手改正式代码前须继续守住 14.3 既定选择器兼容约束。

**前端 UI 审美与交互 6 项实图结论：**
1. **去“盒子套盒子”**：音乐页将搜索/播放卡/歌词条/歌单条/三列收拢为「顶部搜索与平台 → 单张可切换发现条（榜单/歌单/导入） → 7:5 主列表 + 右侧歌词情绪控制卡」；动画库改画廊优先（16:9 大预览舞台 + 情绪色板/分段强度在前，SHA256 与契约等技术指纹收进折叠 `<details>`）。
2. **克制材质与氛围顶光**：坚持零卡片外阴影与中性墨阶，增加 `1px` 顶部微高光（`inset 0 1px 0 rgba(255,255,255,0.045)`）及主区左上角 ~5%–9% 当前歌曲情绪顶光。
3. **控件语义分离 + 常驻迷你播放栏**：壁纸「暂停壁纸 / 下一张」仅在「库」页显示，不再与音乐播放键撞脸；新增底部 ~56px 全局常驻迷你播放栏（曲名/情绪角标/进度丝带/切歌/桌面歌词与置顶快捷开关），进「正在播放」自动隐藏。
4. **状态色与情绪色彻底解耦**：「已应用到桌面」「运行中」等语义状态固定走 `--ok` 柔和翠绿，防止「燃」等暖红情绪色将其误染成报错感；清除 `ui/app.js#L1001` 遗留的 v1 薄荷绿内联样式。
5. **「正在播放」双栏沉浸化 + 小 Bug 修复**：改左控制舞台 + 右侧带 `mask-image` 上下渐隐的大字号歌词流；修 `ui/app.js#L1296` 在 `platformLabel` 为空时渲染空胶囊 `<span class="tagf"></span>` 的 bug。
6. **设置页全宽化 + 穿帮细节清理**：设置页取消 404px 右侧壁纸预览（改全宽 + 左侧分类锚点目录）；库页补齐内置壁纸真实缩略图或矢量纹理（替换「参/全/音」单字占位）；修 `ui/app.js#L1026` 网页壁纸误显示「还没读到（视频要等解码器探测完）」的穿帮兜底，并将壁纸实时参数旋钮提至应用按钮正下方。

**代码结构前置清理建议（不破坏零依赖编译链）：**
1. **清洗 `ui/style.css`（1,509 行）**：合并 1–1108 行旧 v1 规则与 1109–1509 行 `:root .xxx` 覆盖层为单一真理样式表，清除硬编码薄荷绿 `rgba(69, 224, 192, ...)` 残留（预计瘦身 ~40%）。
2. **拆分两大巨型单文件**：`src/MainWindow.cs`（3,910 行）以 C# 5 原生 `partial class MainWindow` 按域拆成窗口/命令/音乐/歌词AI 等文件（`csc.exe` 零成本兼容）；`ui/app.js`（3,001 行）借 `MainWindow.Flatten()` 拆出视图模块 + 设置页声明式字段配置表。
3. **增量状态推送**：`SendState()` 按域拆包、仅刷新当前活跃视图，消除整块 `innerHTML` 重刷导致的焦点/滚动保活补丁。
4. **`core/` 边车**：整体结构清爽、128 项单测扎实；后续仅需按需将 `core/llm.mjs`（1,001 行）的传输与模板渲染拆出小模块。

---

## 15. 未来总路线与推进顺序（2026-11-27 拍板草案）

> 壁纸与音乐主干功能已基本齐活，后续演进按「先夯实性能底盘 → 再做轻量桌面扩展 → 再打磨歌词与面板体验 → 最后评估重型收纳盒」的节奏推进：

1. **阶段一 · 性能优化补短板（§16）**：WebView2 真挂起、Canvas 空转门控、隐藏面板停推、确立功耗/内存红线。
2. **阶段二 · 桌面美化与轻整理（§17.1 + §17.2 阶段一）**：任务栏透明（非注入状态机）& 桌面图标一键显隐 / 布局快照恢复。
3. **阶段三 · 体验收口（§13.8 / §13.4 + §14 M38）**：补齐无词兜底与鼓点对齐，并落地 M38 面板整理与代码瘦身。
4. **阶段四 · 远期评估（§17.2 阶段二）**：视日常体验再决定是否做独立桌面收纳盒。

**架构底线**：从「壁纸工具」演进为「桌面美学工作台」时，坚持**模块化按需拉起、关闭即零开销**（不开音乐不起 Node 边车；不开任务栏美化/桌面整理不挂 `SetWinEventHook` 或额外窗口）。

---

## 16. 性能优化专项（排期第一，新功能前置）

1. **WebView2 双进程树与真正挂起（最大头）**：
   - 现状：`src/MainWindow.cs`（`webview2-ui`）与 `src/Sources.cs`（`webview2-data`）起两套独立 Chromium 进程树；且 `Sources.cs` 带 `--disable-backgrounding-occluded-windows` 等参数时，`WebWallpaper.Suspend()` 仅设 `Visibility.Collapsed`，无法停止后台 rAF / WebGL / 视频解码。
   - 改造：全屏/遮挡/用户暂停时调用 `CoreWebView2.TrySuspendAsync()`（视频页同步暂停 `<video>`），恢复时再 `Resume()`；面板收进托盘时立即 `TrySuspendAsync()`，并评估闲置超时销毁 UI WebView2 按需重建。
2. **歌词层空闲零绘制**：`assets/lyric/lyric-layer.js` 在暂停收敛后或无词静态时停掉高刷 `requestAnimationFrame` 全屏 `clearRect`，改为事件驱动 `dirty` 唤醒。
3. **后台无效轮询与隐藏推送治理**：合并 `Engine.cs` `_cursor`（50ms）与 `Pointer.cs`（40ms，且 `_feeds.Count == 0` 未停计时器）两份光标轮询；面板隐藏在托盘时停止 250ms `musicTick` 与全量 `SendState()` 推送，叫回时补推一次。
4. **精细化省电策略**：支持**按屏独立遮挡挂起**（副屏全屏/最大化仅挂副屏）与**笔记本电池/省电模式自动降帧或暂停**。
5. **量化功耗与内存红线**：建立自动化性能验收基线（托盘静置 30s 进程树总内存红线；全屏游戏挂起后壁纸 GPU 3D / Video Decode < 1%、CPU 接近 0%）。

---

## 17. 桌面美化与整理扩展规划（性能优化之后）

### 17.1 任务栏透明与美化（高契合、优先做）

- **非注入 Win32 方案**：通过 `SetWindowCompositionAttribute(WCA_ACCENT_POLICY)` 作用于 `Shell_TrayWnd` 与 `Shell_SecondaryTrayWnd`，**严禁 DLL 注入 Explorer**，退出即一键还原系统默认，守住免安装绿色底线。
- **Win11 状态守护**：针对 Win11 XAML 任务栏反复刷回底色的问题，做基于窗口状态的轻量守护（桌面态全透明；最大化窗口/开始菜单/任务视图切换为毛玻璃/亚克力或恢复默认），直接复用 `Engine.cs` 现有窗口状态检测（并可升级为 `SetWinEventHook` 事件驱动）。
- **差异化联动（可选开关）**：结合 M29 歌曲情绪色或当前壁纸主色为任务栏亚克力微染色。

### 17.2 桌面图标整理（分两阶段，严禁 Explorer 注入路线）

- **明确排除传统围栏路线**：不做 Fences / 腾讯桌面整理式跨进程 Hook/注入 `explorer.exe` 劫持 `SysListView32`（高危杀软误报、Win11 布局更新易崩、违背绿色便携定位）。
- **阶段一（优先落地，零侵入高收益）**：复用 `DesktopHost.cs` 已拿到的 `SHELLDLL_DefView` → `SysListView32`，实现「双击桌面空白处 / 热键一键显隐桌面图标」+「多屏/游戏切分辨率后图标位置快照备份与一键恢复（`LVM_GETITEMPOSITION` / `LVM_SETITEMPOSITION`）」。
- **阶段二（远期可选，最后决定）**：若确实需要分组收纳，采用**独立毛玻璃收纳盒 / 快捷抽屉**（读写桌面与公用桌面文件夹，按类型/自定义分组、支持贴边折叠与系统原生右键菜单），同时仅隐藏系统原生 `SysListView32`；关闭功能或退出程序立刻恢复原生图标，零注入、绝不丢文件。
