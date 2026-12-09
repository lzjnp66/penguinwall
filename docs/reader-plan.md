# 企鹅壁纸 2 · 阅读栏目设计规格（R1–R4）

> 本文档为 [upgrade-plan.md](upgrade-plan.md) §3.6「阅读栏目（📖 第三优先）」的权威设计规格与企鹅书源 JSON / Legado 转换规范草案（2026-12-06 经 `/grill-me` 与 `/plan` 拍板定稿；复用 §3.5 影视 V1 建成的共享规则底座，见 [video-player-plan.md](video-player-plan.md)）。

---

## §0 定位与边界

- **定位**：在企鹅壁纸左侧栏新增「阅读」栏目，依托与影视栏目共享的规则引擎、子进程沙箱与严格静态白名单底座，提供本地书（TXT / EPUB / Markdown / PDF）与网络文字/漫画源的书架管理、聚合搜索、排版翻页、净化换源、TTS 听书及多形态桌面摸鱼阅读体验。
- **做 / 不做边界**：
  - ✅ 做：共享规则底座上的「企鹅书源 JSON」（文字 + 漫画）+ Legado 常见书源自动导入转换器（复杂 Rhino/Jsoup/`java.*` 规则标出并可交 AI 改写）、严格静态白名单、本地 TXT/EPUB/MD/PDF 解析、正文净化替换规则（支持导入 Legado 替换规则）、一键换源同章匹配续读、章节文本缓存、四种阅读形态（主面板/全屏、透明摸鱼浮窗、灵动岛单行微读、`widgets/reader/` 桌面阅读小组件）、全局老板键、离线/自定义 HTTP TTS 听书与音乐/影视联动。
  - ❌ 不做：WebDAV 同步、划线批注与笔记导出、AI 阅读助手（前情提要/释义等）、漫画大图离线缓存；不内置任何第三方书源或漫画源；静默阅读不打扰音乐，未开启或未进入阅读栏目时零额外进程与数据库开销。

---

## §1 架构总览

```mermaid
flowchart LR
  subgraph Shared["共享规则底座 · 影视 V1 建成"]
    RE["rule-engine.mjs 规则解析"] --> RH["rule-host.mjs 子进程沙箱"]
    WL{"allowedHosts 静态白名单"}
    RH --> WL
    DBG["源管理 / 调试器 / AI 写源"]
  end
  subgraph Reader["阅读业务 core/reader*.mjs"]
    BS["书源编排 (text / comic)"] --> RE
    LG["legado-convert.mjs 转换器"] --> BS
    LF["本地 TXT / EPUB / MD"]
    TTSH["HTTP TTS 代理"] --> WL
  end
  subgraph UI["面板 ui/js/views-reader.js"]
    RD["书架 / 阅读器 / 漫画视图 / PDF"]
  end
  subgraph Kernel["C# 内核 src/"]
    FL["ReaderFloat.cs 摸鱼浮窗"]
    SP["System.Speech 离线 TTS"]
    ISL["灵动岛微读 / widgets/reader"]
    HK["老板键 Hotkeys 15-17"]
  end
  RD -- "HTTP + token" --> BS
  RD -- "HTTP + token" --> LF
  RD -- postMessage --> FL
  RD -- postMessage --> SP
  HK --> FL
  HK --> ISL
```

与现有及 V1 模块的接点：
- **共享规则底座（影视 V1 建成）**：直接复用 `core/rule-engine.mjs`（JSONPath / 正则 / 轻量 HTML-CSS / `{{var}}` / `##正则##替换` / `||`）、`core/rule-host.mjs`（子进程 `vm` 沙箱与 `pw.*` API）、统一 `allowedHosts` 静态白名单校验，以及共享的源管理、分步调试器与 `core/llm.mjs` AI 写/修源通道。
- **内核（`src/`）**：复用 `DynamicIsland*.cs`（灵动岛单行微读与朗读控制）、`DesktopWidgetHost.cs` / `DesktopWidgetWindow.cs`（§3.4C `widgets/` 插件宿主宿住 `widgets/reader/`）、`Hotkeys.cs`（预留老板键 ID `15–17`）、`Music.cs`（听书时复用受控音量通道执行暂停或压低背景音乐，并与影视播放状态互斥）。
- **面板（`ui/`）**：新增 `ui/js/views-reader.js`，沿用 `ui/index.html` + `MainWindow.Flatten()` 内联机制，零 npm 构建链。

---

## §2 企鹅书源 JSON 草案（`penguin.book.source/1`）

- **形态与分类**：通过 `type: "text" | "comic"` 区分文字小说源与漫画图片源；文字源 `content.text` 提取正文文本，漫画源 `content.images` 提取图片 URL 列表（加载图片经代理并严格过 `allowedHosts`）。
- **导入与零内置源红线**：支持单条 JSON、批量 JSON 数组、粘贴、本地 `.json`、远程订阅 URL 以及 Legado 书源导入转换；仓库与发行包内**零内置任何第三方可用书源或漫画源**，仅随包提供规范文档与指向 `example.com` 的示例模板。

```json
{
  "schema": "penguin.book.source/1",
  "id": "example-books",
  "name": "示例书站",
  "group": "小说",
  "type": "text",
  "enabled": true,
  "baseUrl": "https://www.example.com",
  "allowedHosts": ["www.example.com"],
  "headers": {
    "Referer": "https://www.example.com/"
  },
  "explore": {
    "url": "{{baseUrl}}/category/{{categoryId}}?page={{page}}",
    "categories": [
      { "name": "玄幻", "id": "xuanhuan" }
    ],
    "list": "@css:.book-item",
    "name": "@css:.title@text",
    "author": "@css:.author@text",
    "cover": "@css:img@attr:src",
    "detailUrl": "@css:a@href"
  },
  "search": {
    "url": "{{baseUrl}}/search?q={{key}}&page={{page}}",
    "list": "@css:.result-item",
    "name": "@css:.title@text",
    "author": "@css:.author@text",
    "cover": "@css:img@attr:src",
    "detailUrl": "@css:a@href"
  },
  "detail": {
    "intro": "@css:.intro@text",
    "tocUrl": "@css:.toc-link@href || {{detailUrl}}"
  },
  "toc": {
    "list": "@css:.chapter-list a",
    "name": "@text",
    "url": "@href",
    "nextPage": "@css:.next@href"
  },
  "content": {
    "text": "@css:#content@html##<br\\s*/?>##\\n",
    "images": null,
    "nextPage": "@css:.next-page@href"
  },
  "replaceRules": []
}
```

---

## §3 Legado 书源转换器（`core/legado-convert.mjs`）

导入开源阅读（Legado）JSON 时，转换器负责将常见字段与规则转成 `penguin.book.source/1`，并执行白名单预填与不可转规则标注：

### 字段映射表

| Legado 字段 | 企鹅书源字段 | 说明 |
|---|---|---|
| `bookSourceName` / `bookSourceGroup` / `enabled` | `name` / `group` / `enabled` | 直接映射 |
| `bookSourceType` (`0` 文字 / `2` 漫画) | `type` (`text` / `comic`) | 音频源（`1`）暂不支持，标出提示 |
| `bookSourceUrl` | `baseUrl` + `allowedHosts` 预填 | 自动提取主域写入 `allowedHosts` 供用户确认 |
| `header` | `headers` | JSON 字符串自动解析为对象 |
| `exploreUrl` / `ruleExplore.*` | `explore.*` | 转换常见分类 URL 与列表/字段规则 |
| `searchUrl` / `ruleSearch.*` | `search.*` | `key` / `page` 占位符转为 `{{key}}` / `{{page}}` |
| `ruleBookInfo.*` | `detail.*` | `intro` / `tocUrl` 映射 |
| `ruleToc.*` | `toc.*` | `chapterList` / `chapterName` / `chapterUrl` / `nextTocUrl` |
| `ruleContent.*` | `content.*` | 文字源映射 `content.text`；漫画源映射 `content.images` |

### 规则前缀对照

| Legado 规则写法 | 转换处理 | 状态 |
|---|---|---|
| JSONPath（`$.xxx` / `@json:`） | 直接保留 | 可直转 |
| 常见 `@css:` / 类 CSS 选择器（含 `@text`/`@html`/`@href`/`@src`） | 转为共享引擎 `@css:` 语法 | 可直转 |
| `##正则##替换` | 直接保留 | 可直转 |
| `\|\|` 备选与简单正则提取 | 转为 `\|\|` 与 `@regex:` | 可直转 |
| `@XPath:` | 无法直接执行，保留原文 | **标为「需改写」** |
| `<js>` / `@js:` 中调用 `java.*` / `Packages.*` / Rhino 专有 API | 无法在 Node `vm` 中直跑 | **标为「需改写」** |
| `@put:{...}` / `@get:{...}` 跨规则状态传递 | 保留原文 | **标为「需改写」** |

### 导入报告与白名单确认
- 导入完成后输出结构化报告：`共 n 条｜自动转换 a 条｜含需改写规则 b 条（已标出字段，可在 R4 一键交 AI 改写）｜已预填 allowedHosts 域名清单`。
- 预填范围仅包含 `bookSourceUrl` 主域与规则/请求头中**静态写死的域名**，导入界面展示该清单由用户确认保存；运行时全链路（正文、目录、漫画图床、302 重定向）严格按 `allowedHosts` 拦截，越界即停并明示被拦域名，**不做一键弹窗放行**。

---

## §4 本地格式支持（零 npm 实现）

1. **TXT**：
   - 编码识别：先检 BOM（UTF-8 / UTF-16LE / UTF-16BE），无 BOM 时做 UTF-8 严格校验，失败则回落 `new TextDecoder('gbk')`（已在本机 Node v26 实测可用）。
   - 智能分章：按常见中文/数字章节正则（如 `第[零一二三四五六七八九十百千万0-9]+[章节回卷集部篇]`、`Chapter \d+` 等）切分目录并生成字节/字符偏移索引。
2. **EPUB**：
   - 零 npm 解包：在 `core/` 内手写 ZIP 中央目录（Central Directory）解析 + `node:zlib` 的 `inflateRawSync` 按需解压条目（只解目录与当前阅读章节）。
   - 解析 `META-INF/container.xml` → OPF `manifest`/`spine` → NCX / EPUB3 `nav.xhtml` 目录树与章节 HTML 正文；若检测到加密/DRM（`encryption.xml`）则明确提示不支持。
3. **Markdown**：
   - 在前端/边车使用轻量手写解析器渲染常见结构（标题、段落、列表、引用、代码块、表格、本地相对路径图片）。
4. **PDF**：
   - 经边车受控本地 Range 流代理（`GET /v1/reader/local-pdf?bookId=...`，仅接受已入库书架 `bookId`、校验 `.pdf` 扩展名与 `%PDF-` 魔数、完整支持 `200 / 206 Partial Content`）交由 WebView2 内置 PDF 查看器在 `<iframe class="rd-pdf-frame">` 内展示，并附系统默认应用打开兜底（R2 已改走本地代理流，避开 `file://` 面板直嵌限制）。

---

## §5 阅读体验与基础功能

- **书架与发现**：书架分组管理（网文 / 漫画 / 本地书混排或筛选）、本地拖入/选文件导入（仅存路径引用）、多书源并发聚合搜索、发现分类浏览。
- **文字排版与主题**：字体选择、字号、行距、段距、边距、单栏/双栏切换、首行缩进；提供护眼纸张、深色夜间、透明毛玻璃（随当前情绪色微染）三种基础主题；支持上下连续滚动与左右模拟翻页（含点击热区翻页）。
- **漫画视图**：支持条漫连续瀑布流、单页/双页切换、适应宽度/适应高度缩放。
- **阅读连续性**：自动预加载下一章文本；阅读进度精确记忆到「章节 + 段内字符/滚动偏移」。

---

## §6 进阶三项（克制聚焦）

1. **正文净化替换规则**：
   - 支持全局与按书绑定的正则/文本替换规则（去除防盗水印、乱码、广告插行），并支持导入 Legado `replaceRule` JSON 格式。
2. **一键换源 & 同章节智能匹配续读**：
   - 当前书源断更、缺章或被白名单拦截时，支持触发聚合换源。
   - 换源后按「章节标题归一化（去空白/标点/序号差异）精确匹配 → 同序号就近对齐」自动定位目标章节；若均未命中则弹出目录定位提示由用户手选。
3. **章节文本缓存**：
   - 仅缓存文字小说章节文本至 `core.db` 的 `book_chapter_cache` 表（支持预缓存后续 N 章或手动缓存整本文本，按书一键清理）；**严禁缓存漫画大图**。

---

## §7 四种阅读形态与老板键

1. **主面板 / 全屏沉浸**：在左侧「阅读」栏目内嵌阅读，可一键切换全屏沉浸模式。
2. **独立透明摸鱼浮窗（`src/ReaderFloat.cs`）**：
   - 无边框透明 WPF 窗口宿住轻量 WebView2，设 `WS_EX_TOOLWINDOW` 避免出现在任务栏与 `Alt+Tab`。
   - 支持调节透明度、纯字悬浮（背景全透）、鼠标移开自动降低不透明度防窥。
3. **顶部灵动岛单行微读**：
   - 在现有顶部灵动岛（§3.4B）胶囊区逐行展示当前小说正文，点击或滚轮/热键翻行，适合极简摸鱼；可由 `reader_island_line` 开关控制。
4. **桌面阅读小组件（`widgets/reader/`）**：
   - 复用 §3.4C `widgets/` 桌面组件插件宿主，按 `widget.json` 声明尺寸与能力固定在桌面图标层，同步当前书架进度与翻页。
5. **全局老板键（`src/Hotkeys.cs` 预留 ID `15–17`）**：
   - `15`（`IdReaderBossKey`）：一键秒藏摸鱼浮窗、收起灵动岛微读、隐藏桌面阅读小组件，并立即暂停 TTS 朗读（再按恢复）。
   - `16`（`IdReaderFloatToggle`）：切换摸鱼浮窗显示/隐藏。
   - `17`（`IdReaderIslandToggle`）：切换灵动岛单行微读开关。
   - （具体按键组合不写死，由用户在设置页自行录制；影视栏目遥控热键顺延从 `18` 起分配。）

---

## §8 听书（TTS）与音频/影视联动

- **静默阅读**：正常看小说或看漫画时**完全不暂停音乐**，也不接管桌面歌词。
- **双模式 TTS**：
  - **默认离线语音（`reader_tts_engine=sapi`）**：基于 .NET Framework `System.Speech.Synthesis`（`build.cmd` 补充引用 `/r:"%FW%\WPF\System.Speech.dll"`，经实测该 DLL 位于 `%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\WPF\System.Speech.dll`），零外网请求。
  - **可选自定义 HTTP TTS（`reader_tts_engine=http`）**：由用户在设置填写本地/自建语音网关 URL 模板（如 `http://127.0.0.1:PORT/tts?text={{text}}`），**默认关闭且空地址不可选，零隐式外连**；请求同样经过白名单校验（本地地址需字面量显式配置或放行设定主机）。
- **朗读控制与跨模块联动**：
  - 播放界面与灵动岛同步高亮当前朗读段落，灵动岛提供暂停/继续、上一句/下一句、定时停止按钮。
  - **与影视互斥**：启动听书时自动暂停正在播放的影视；启动影视播放时自动停止 TTS 朗读。
  - **与音乐策略（`reader_music_mode`）**：提供三档可选——`pause`（听书时暂停音乐，默认）、`duck`（调用 `Music.cs` 受控音量通道压低音乐音量作为轻背景乐，压低比例在 R2 实测定稿）、`none`（互不干扰）。

---

## §9 数据存储与开关

- **书源与本地书资产**：
  - 书源 JSON 存放在 `<exe>\books\sources\*.json`（用户资产目录，不入库，与 `lx\`、`video\` 同级治理）。
  - 导入的本地电子书（TXT / EPUB / MD / PDF）**仅在数据库保存原文件绝对路径引用，不向软件目录复制整本原文件**。
- **SQLite 懒建表（`data\core.db`）**：
  - 仅在用户首次进入阅读栏目或执行阅读相关操作时才创建以下 5 张表：`book_shelf`、`book_progress`、`book_source_sub`、`book_replace_rule`、`book_chapter_cache`；未启用或未使用阅读功能时，`core.db` 保持既有 9 张表基线零变化。
- **配置开关（`penguin-wall.ini`）**：

| ini 键 | 默认值 | 说明 |
|---|---|---|
| `reader_enabled` | `1` | 阅读引擎总闸；`0` 时拒绝拉起阅读服务与子进程、不建 `book_*` 表 |
| `reader_tts_engine` | `sapi` | 听书引擎：`sapi`（Windows 离线） / `http`（自定义接口） |
| `reader_tts_http` | 空 | 自定义 HTTP TTS URL 模板（空即关闭，零隐式外连） |
| `reader_music_mode` | `pause` | 听书时音乐行为：`pause` 暂停 / `duck` 压低 / `none` 不干预 |
| `reader_duck_volume` | `25` | `duck` 模式下背景音乐压低至原音量百分比（R2 定稿默认 `25`，钳制 `5..80`） |
| `reader_cache_chapters` | `3` | 自动预缓存后续章节数（R1 定稿默认 `3`，钳制 `0..20`） |
| `reader_float_opacity` | `78` | 透明摸鱼浮窗默认不透明度（R3 定稿 `78`，钳制 `20..100`；移开自动降透默认 `28`） |
| `reader_island_line` | `1` | 允许顶部灵动岛单行微读 |
| `nav_order` | `library,music,video,reader,desktop,ai` | 全局侧边栏 6 栏目自定义顺序（随影视 V1 交付） |
| `nav_hidden` | 空 | 全局侧边栏隐藏栏目列表（防呆：至少保留 1 个可见栏目，设置入口永不隐藏；仅控制 UI 隐藏，懒加载机制保证隐藏即零开销） |

---

## §10 R1–R4 交付物与验收判据

| 阶段 | 核心交付物 | 自动化验收入口 | 未验证边界（真机项） | 回滚方式 |
|---|---|---|---|---|
| **R1 · 文字阅读闭环** | `core/reader.mjs`、`core/legado-convert.mjs`、`core/reader-local.mjs`（TXT/EPUB/MD）；`ui/js/views-reader.js`；书架/发现/并发搜索/目录排版翻页/净化规则/一键换源续读/章节文本缓存 | `core/test/reader-*.test.mjs`、`tests/r1/`（本地 mock 书站 + GBK/UTF-8 TXT 夹具 + 最小 EPUB 夹具 + Legado 转换快照） | 真公网书站长篇排版手感与高章节数滚动 | `reader_enabled=0` |
| **R2 · 漫画、PDF 与听书** | 漫画图源与条漫/单双页视图；PDF 查看接入；`src/ReaderTts.cs`（`System.Speech` + HTTP TTS 代理）；与影视互斥及音乐暂停/压低联动 | `tests/r2/`（本地 mock 漫画图床 + 白名单越界拦截 + 假 HTTP TTS + 互斥与音量压低状态断言） | `file://` 下 PDF iframe 真机渲染与系统各语音包音色 | `reader_tts_engine=sapi` / `reader_music_mode=none` |
| **R3 · 摸鱼形态与桌面融合** | `src/ReaderFloat.cs`（透明摸鱼浮窗 + `WS_EX_TOOLWINDOW` + 移开半透）；`Hotkeys.cs` 老板键 15–17；灵动岛单行微读与朗读控制；`widgets/reader/` 桌面小组件 | `tests/r3/`（浮窗句柄/扩展样式断言 + 老板键全藏/恢复状态机 + 灵动岛微读推送 + 小组件契约） | 真机多任务遮挡、鼠标移开透光度体感与 `Win+D` 行为 | `reader_island_line=0` / 停用 `widgets/reader` |
| **R4 · 写源工作台接入** | 书源/漫画源接入共享源管理器与分步调试日志器（高亮被拦域名与不可转规则）；`core/llm.mjs` 新增 Legado 复杂规则一键 AI 改写模板 | `tests/r4/`（假 LLM 网关改写复杂 Rhino/XPath 规则单测 + 调试链路回执） | 真大模型改写复杂站点规则的实测通过率 | 禁用 AI 改写入口（`video_ai_assist=0` 共用开关或独立隐藏） |

---

## §11 风险与对策

1. **Legado 复杂规则转换率有限**：大量现成 Legado 书源在 `<js>` 中重度依赖 Android `java.*` / `Jsoup` / `@XPath:`；转换器不做脆弱的强行模拟，而是明确标出「需改写」字段，由 R4 一键交由现有 LLM AI 改写为规范的 `penguin.book.source/1` 规则。
2. **手写 EPUB 解析遇到加密或畸形压缩**：零 npm 方案聚焦标准无 DRM 的 ZIP + OPF/NCX/nav 结构，遇到加密 DRM 或损坏容器时给出清晰错误提示，不崩溃边车。
3. **PDF 在 `file://` 面板内嵌入受限**：WebView2 的 `file://` 页面内直接 `<iframe src="file:///...">` 加载本地 PDF 可能受安全策略限制；R2 开工时第一时间实测，若受限则改为经边车本地回环流服务或独立窗打开。
4. **Windows 离线 TTS 音色依赖系统环境**：`System.Speech` 依赖本机已安装的 SAPI5 语音包，无中文语音包时在设置页提示并引导使用自定义 HTTP TTS（如本地自建 Edge-TTS 网关）。
5. **漫画图床频换撞上严格静态白名单**：漫画源常把正文图床放在动态 CDN 域名，严格执行不做一键弹窗放行，依靠调试器与阅读页错误提示明确标出被拦域名供手工补入 `allowedHosts`。
