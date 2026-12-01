# 交接单 · 酷狗逐字歌词（KRC）

- **基线提交**：基于 `main`（`70ab976`），按 `docs/upgrade-plan.md` §4-3 与 `docs/kg-lyric-decrypt`（`1ba5d1d`）调研结论完成酷狗官方两段式取词、KRC 解密与逐字解析；仅修改源码/单测/文档/本交接单，未运行 `build.cmd`、未运行全套 `m39/m40` 回归、未执行 `git add / commit / push`。
- **约束遵守**：GPL-3.0 洁净室独立重写（零拷贝第三方源码、零 `npm` 依赖）、纯 C# 5 语法（无 `$"..."`、`?.`、`out var`、`nameof`、`=>` 表达式体）、零 `core.db` 表结构改动、零 `ui/style.css` 与 `ui/index.html` 修改。

---

## 一、改动文件清单

1. **KRC 解析增强（`core/lyric.mjs`）**
   - 强化 `parseKrc(text)`：剥离 UTF-8 BOM、兼容行头时间戳后紧跟前导空格（`trimStart()`）、单调性与越界钳制（码点均分后保证每字 `start >= prev.start` 且 `end > start`）。
   - 新增 `extractKrcTranslations(raw)`：解析头部可选 `[language:<base64>]` JSON 内嵌翻译（`type === 1` 的 `lyricContent`），按原始时间行序号对齐填充 `line.translation`；损坏或非预期格式静默跳过，绝不破坏主歌词。

2. **酷狗两段式接口与 KRC 解密（`core/lyric-api.mjs`）**
   - 导出 `decryptKrc(encoded)`：base64 解码 → 校验并跳过 **4 字节** `krc1` 头（第 5 字节 `'8'` 为密文首字节，`0x38 ^ 0x40 = 0x78` 正好为 zlib 头）→ 循环 XOR 16 字节密钥（`40 47 61 77 5E 32 74 47 51 36 31 2D CE D2 6E 69`）→ `zlib.inflateSync` → UTF-8 解码去 BOM。
   - `createLyricApi({ lookup, log, kgKrc = true, fetchJson })` 新增 `kg` 分支：
     1. 调 `http://krcs.kugou.com/search?ver=1&man=yes&client=mobi&keyword=&duration=<ms>&hash=<HASH>` 取首个含 `id` + `accesskey` 的候选；
     2. 优先向 `http://lyrics.kugou.com/download?...&fmt=krc&charset=utf8` 取词并解密校验（`detectFormat === 'krc'` 且 `lines.length > 0`）；
     3. 若 `kgKrc=false`、KRC 下载/解密失败或无有效行，自动降级请求 `fmt=lrc` 并 base64 解码返回行级 LRC，确保不因逐字解密失败把有词变无词。

3. **路由、缓存升级与开关接线（`core/api.mjs`、`core/index.mjs`）**
   - `core/index.mjs` 解析 `--no-lyric-kg-krc`，传入 `createLyricApi` 与 `createApi`。
   - `core/api.mjs`：
     - `source === 'kg'` 且开关开启时，即使 LX 脚本返回了行级 LRC 也会尝试向酷狗官方升格获取 KRC；若平台无 KRC、解密失败或解析出空行，完整保留原 LRC；
     - `detectFormat(text)` 识别 `krc` 时写入 `wordSync: 'krc'`（`wordByWord: true`），与 `yrc` 同等优先级，默认胜过汽水跨版对齐，且允许显式 `qs=auto` 覆盖（失败仍保 `krc`）；
     - 既有酷狗 `lrc-only` 旧缓存（缺 `kgKrcChecked`）触发一次单次升级；若无 KRC 则打标 `kgKrcChecked: true` 防止重复打接口；`lyric_manual` 手工歌词优先级保持最高，不受影响。

4. **C# 开关透传与面板文案（`src/Core.cs`、`src/Engine.cs`、`ui/app.js`）**
   - `src/Core.cs` / `src/Engine.cs`：新增 `LyricKgKrc`（读 `penguin-wall.ini` `lyric_kg_krc`，默认 `true`），为 `false` 时向边车传 `--no-lyric-kg-krc`；`ResolveLyric` 在 `source == "kg"` 时透传 `&hash=<id>`。
   - `ui/app.js`：`lyricSourceBar()` 新增 `kind === "krc"` → 显示「酷狗逐字」，并更新「自动」按钮提示文案。

5. **离线单测与文档（`core/test/kg-krc.test.mjs`、`docs/upgrade-plan.md`）**
   - 新增 `core/test/kg-krc.test.mjs`（纯内存调用，不监听端口），覆盖 `decryptKrc` 往返/异常、`parseLyric` KRC + `[language:]` 翻译 + 单调性、`createLyricApi` 酷狗两段式与 LRC 降级、`/v1/lyric` 路由缓存/升格/优先级/手工隔离/开关回滚。
   - 更新 `docs/upgrade-plan.md` §4-3 酷狗 KRC 状态与实现落点。

---

## 二、回滚与配置开关（`penguin-wall.ini`）

- `lyric_kg_krc=0`（默认 `1`）：关闭酷狗官方 KRC 取词与解密升格（边车收到 `--no-lyric-kg-krc`），退回既有脚本/行级 LRC 行为。

---

## 三、开发阶段自检与建议氢模型执行的交付验收

- **开发阶段已跑轻量检查**：
  - `node --check core/lyric.mjs core/lyric-api.mjs core/api.mjs core/index.mjs ui/app.js core/test/kg-krc.test.mjs`
  - `node --test core/test/kg-krc.test.mjs core/test/lyric.test.mjs core/test/qs-lyric.test.mjs`
  - C# 5 语法正则检查（`src/Core.cs`、`src/Engine.cs`）
- **建议氢模型执行的交付动作**：
  1. **边车全套单测**：`node --test core/test/*.test.mjs`（验证全量边车单测全绿，含新增 `kg-krc.test.mjs` 与需要回环监听的 `lyric-route.test.mjs` / `p2-local-lyric.test.mjs`）；
  2. **编译部署**：`cmd /c build.cmd`（确认 `csc.exe` 零报错零警告编译并部署 `bin/` / `E:\penguin-wall2\`）；
  3. **挂盾回归**：`tests/m39/run.mjs --dry`、`tests/m40/run.mjs --dry`、`tests/m39/run.mjs`、`tests/m40/run.mjs`（确认 S9 C# 5 门禁与 Z5 数据库 schema 零变更）。

---

## 四、真机联网手测清单

1. **酷狗榜单真实歌曲直出逐字**：
   - 在面板切换至「酷狗 TOP500 / 飙升榜」播放有原版 KRC 的歌曲（或已知 hash）；
   - 核对日志出现 `lyric: platform api hit for kg <HASH> (krc ... chars)`、面板歌词源显示「酷狗逐字」、`wordSync='krc'` 且 `wordByWord=true`，桌面歌词呈真实逐字扫光（与原唱一致而非均分）；
   - 切走再播同一首歌，确认命中缓存（`cached: true`），不重复请求酷狗接口。
2. **无 KRC 降级与换源优先级**：
   - 播放酷狗纯伴奏/无逐字歌曲，确认自动退回行级 LRC（或保留脚本 LRC）且写入 `kgKrcChecked: true`，不会出现"整首变无词"或反复重试；
   - 在有 KRC 的酷狗歌曲上点「汽水」芯片强制覆盖，再点回「自动」，确认优先级与回退正常；若有手工导入歌词，确认仍优先显示「手工逐字」。
3. **回滚开关验证**：
   - 配置 `lyric_kg_krc=0` 重启，确认日志不再走 `kg` KRC 解密升格，恢复原行级路径。
