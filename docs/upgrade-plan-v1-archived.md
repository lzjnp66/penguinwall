# 企鹅壁纸 2 · 升级规划：AI 模型/密钥 · 逐歌曲歌词动画库 · 音频反应 · 体验修复 · 情绪匹配

**日期**：2026-11-16
**基线**：gitee `lzjisyyds/penguin-wall` @ `da3caed`（M15 已完成，`node --test core/test/` 实测 **27/27**）
**源码**：`https://gitee.com/lzjisyyds/penguin-wall.git`
**部署副本**：`D:\penguin-wall-2`（没有 `.git`，只是运行副本；改造要在源码克隆里做，再 `build.cmd`）
**这份文档要解决的五个问题**：
1. AI 接口要能**选模型**、能**保存密钥**（现在只有一个地址 + 一个模型 + 一条明文 key）；
2. 歌词动画要能**按歌匹配**、动画文件**用歌名命名**，并给这些动画一个**完善的保存库**（现在全曲共用 `lyric_layer` 一个文件）；
3. 壁纸要能**跟着真实音频动**（2026-11-16 追加确认：音频反应，见 §5）；
4. 一批**体验与缺陷**：AI 提示词、下发频率与播放条、设置页 UI、移除场景壁纸、视频壁纸播放（见 §6）；
5. AI 生成的动画要**符合这首歌的情绪与曲意**——先"听懂"（情绪画像 + 音频特征 + 段落），再"画"（见 §6.6）。

---

## 0. 现状：读代码得到的结论

### 0.1 AI 相关（一个全局配置）

| 位置 | 现状 |
| --- | --- |
| `ui/app.js`（`llmDraft` / `LLM_FIELDS` / `lyricAiBlock`，约 410–470 行） | 设置页就四格：**接口 / 模型 / API Key / 额外要求**，值来自内核推送，输入先进草稿再落盘 |
| `src/MainWindow.cs` `LlmPayload()`（1783） | 把 ini 的 `llm_base` / `llm_model` / `llm_key` / `llm_hint` / `llm_last` 读出来；key **只报 `keySet`**，不回页面 |
| `src/MainWindow.cs` `SaveLlmConfig()`（1799） | 空 key = 不改；写 ini 明文 `llm_key=` |
| `src/MainWindow.cs` `GenerateLyricAnimation()`（1821） | 拿当前歌词文档 + 当前渲染器全文 + 歌名 + `hint`，POST 给边车 |
| `core/llm.mjs` `endpointOf()`（42）/ `generate()`（145） | 只认 OpenAI 兼容 `POST <base>/v1/chat/completions`、`Bearer <key>`、非流式；**没有 key 直接拒绝**（本地 Ollama 也就用不了） |
| `core/api.mjs` `/v1/llm/animation`（198） | 唯一的大模型路由 |
| `penguin-wall.ini` | `llm_base`、`llm_model`、`llm_key`、`llm_hint`、`llm_last`、`llm_tokens`、`llm_temperature100`、`llm_timeout`；`.gitignore` 忽略 `*.ini`（不会进仓库，但仍是明文落盘） |

**结论**：改动很小就能"选模型"（加一层 provider 目录），但**密钥不该继续躺在 ini 里**；而且"选模型"要有模型列表来源（预设 + 接口 `/models` 实时拉取），否则用户还是得手打模型名。

### 0.2 歌词动画（全局一个文件）

| 位置 | 现状 |
| --- | --- |
| `src/Engine.cs` `BuildSource()`（574–625） | 建表面时把 `lyric_layer`（命令行 `--lyric-layer` 优先）解析成脚本注入页面；页面里渲染器和壁纸同页 |
| `src/Lyrics.cs` `Script()`（25）/ `Read()`（62） | 按「路径 + mtime + 大小」缓存；读不到回落内置 `assets\lyric\lyric-layer.js` |
| `src/Engine.cs` `SetLyricLayer()`（698） | 写 ini `lyric_layer=` → `ApplyAll()` 重建所有表面（估计 100–300 ms 页面重载；声音在 C# MediaPlayer，页面静音，时钟在 C#） |
| `src/MainWindow.cs` `OnAnimationResult()`（1904–1963） | 模型返回的脚本存成 `lyric\ai-lyric-YYYYMMDD-HHMMSS.js`，然后 `SetLyricLayer(file)` **全局换上** |
| `src/MainWindow.cs` `ResolveLyrics()`（1427）/ `PlayTrack` | 换歌只换歌词文档，**不碰渲染器**；所以现在所有歌一个动画 |
| `SameSong()` / `TitleKey()`（1394/1408） | 已经有一套"同一首歌"的归一化（去括号、标点、空格、大小写），可以直接复用做歌名匹配 |

**结论**：切歌时渲染器不变，是"全局配置"这个数据模型决定的，不是渲染层的限制。要按歌换，只差三件事：**一份索引（哪首歌 → 哪个文件）**、**换歌时解析规则**、**只在文件变化时重建页面**。

### 0.3 项目里已经验证过、这次可以直接用的东西

- **文件即状态**：音源脚本的添加/停用/移除（改名 `.off`、挪进 `removed\`）已经是成熟做法，动画库照抄这套交互最省事（`src/LxScripts.cs`）。
- **重建表面不打断音乐**：页面是静音的，声音在 C# `MediaPlayer` 里（PLAN §2 第 4 条），所以 `SetLyricLayer` → `ApplyAll()` 重载的只是页面；M10 实测换渲染器后新页面立刻回执、歌词继续。因此"换歌换动画"最贵的动作就是一次页面重载（估计 100–300 ms）。
- **时钟在 C#**：`Music.PositionMs` 发给页面，页面重载后 `ApplyAll()` 会把当前 `_lyricDoc` 重新推下去（`src/Engine.cs` 398–399），歌词不会因为重载丢失。
- **回环 + token**：模型请求只能从边车发（`file://` 面板不能过 CORS，key 也不该进页面），这条边界已经存在（`src/Core.cs` `Post`/`GenerateAnimation`）。
- **ffmpeg 已经在用**：转码兜底（`core/fallback.mjs`）会起 ffmpeg，`core/index.mjs` 已经知道它的路径；音频分析复用这套，不引入新依赖（找不到 ffmpeg 就只走节拍层）。
- **验收方式**：`node --test core/test/` + 真程序 + 假 OpenAI 接口 + 日志断言 + 截图（M13/M14 就是这么做的）。

---

## 1. 目标与非目标

### 目标

| 编号 | 目标 |
| --- | --- |
| G1 | 面板里能从**预设服务商**（DeepSeek / OpenAI / Kimi / 智谱 / 通义 / 硅基流动 / OpenRouter / 本地 Ollama / LM Studio / 自定义）里选一个 |
| G2 | 每个服务商可以**单独保存密钥**；密钥**加密落盘**、不回传面板、不进日志、不写 ini |
| G3 | 模型可以选，也可以从接口 `GET /models` **刷新真实列表**；能"测试连接" |
| G4 | 动画文件**以歌名命名**（`lyric\海阔天空.js`），同名自动 `(2)` 去重 |
| G5 | 换歌时自动匹配该歌的动画；匹配不到有明确的回退链（绑定 → 歌名 → 默认 → 内置） |
| G6 | 有一个**动画库**：列表、搜索、当前生效、绑定/解绑、改名、删除（移到 `removed\`）、导入、打开文件夹 |
| G7 | AI 生成的动画自动入库并**绑定到生成时那首歌**，不再"全局换上一份" |
| G8 | 升级后旧用户行为不变：原来 `lyric_layer` 指向的文件自动成为"默认动画" |
| G9 | 音频反应：以时钟频率（`clock_hz`，默认 30 Hz）给页面提供 8 段频段 + 能量 + 节拍，和播放位置严格对齐（见 §5） |
| G10 | 没有 ffmpeg / node / 分析结果时自动降级到"歌词节拍层"，不崩、不影响播放与歌词 |
| G11 | AI 提示词可迭代：外置成带版本的文件，带音频摘要、降级路径与性能预算，语法/契约失败自动重试一次（§6.1） |
| G12 | 下发频率可配（默认 30 Hz），面板播放条用 rAF 插值到视觉 60 fps（§6.2） |
| G13 | 设置页 UI 重排：音源脚本卡片、右侧信息、层级与按钮（§6.3） |
| G14 | 不再出现场景壁纸：WE `.pkg` 不能播放，预览也不可靠（§6.4） |
| G15 | 视频壁纸要么能播，要么给出看得懂的原因；面板预览同样（§6.5） |
| G16 | AI 动画贴合歌曲**情绪与曲意**：先出一份情绪画像（标签 + `valence`/`arousal` + 主色 + 歌词母题 + 段落强度），带着它写渲染器；画像存进库、可复用、可手改（§6.6） |

### 非目标（这轮不做，避免范围膨胀）

- 多轮对话、流式输出、聊天助手（模型只干"写一版渲染器"）。
- 页面里自己抓波形（页面 `--mute-audio`，`AnalyserNode` 拿不到声音；音频分析改由边车做，见 §5）。
- 音频频谱/麦克风输入的实时可视化（分析是离线的、只服务播放中的歌）。
- Wallpaper Engine 场景（`.pkg`）的渲染与预览（直接移除，见 §6.4）。
- 视频自动转码成 H.264（先明确报错；要不要做见 §14 第 4 条）。
- 云同步、多设备共享库。
- 一次运行多个渲染器同时画（要动 `penguin.lyric/2` 契约，见 §4.8 的"以后"）。

---

## 2. 总体方案

```
                     ┌──────────────────────────────┐
   面板 ui/app.js ───▶│ 内核 WPF                      │
   （设置 / 动画库）   │  MainWindow（命令、状态推送）  │
                     │  LlmConfig.cs（服务商/模型/密钥）│
                     │  LyricLibrary.cs（索引 + 匹配） │
                     │  Engine（注入渲染器、重建表面） │
                     └───────┬──────────────┬───────┘
                             │ 回环 + token  │ 文件（原子写）
                             ▼              ▼
                     ┌──────────────┐  lyric\
                     │ 边车 core/    │   ├─ library.json
                     │ api.mjs      │   ├─ 海阔天空.js
                     │ llm.mjs      │   ├─ 晴天.js
                     └──────┬───────┘   ├─ thumbs\
                            │ fetch     └─ removed\
                            ▼
                   OpenAI 兼容接口
                   /chat/completions、/models
```

三条原则：

1. **密钥和"用哪个模型"由内核管**，边车只在单次请求里拿到 key（跟现在一致），不落盘。
2. **动画索引由内核管**（`lyric\library.json`），因为建页面时就要知道注入哪个脚本，而且边车没起来（没装 node）时歌词动画也得能工作。边车只负责"让模型写脚本"。
3. **音频反应是"边车算一次、内核按播放位置下发"**：页面始终静音，分析结果缓存在 `data\core.db`，按 `clock_hz`（默认 30 Hz）搭时钟的车送给页面，见 §5。

---

## 3. 需求一：AI 接口可选模型 + 密钥保存

### 3.1 数据模型

**服务商目录（只读预设，随程序分发）**：`assets\llm-providers.json`

```json
[
  { "id": "deepseek", "name": "DeepSeek", "base": "https://api.deepseek.com/v1",
    "keyRequired": true,
    "models": ["deepseek-chat", "deepseek-reasoner"] },
  { "id": "openai", "name": "OpenAI", "base": "https://api.openai.com/v1",
    "keyRequired": true, "models": ["gpt-4o-mini", "gpt-4o", "gpt-4.1-mini"] },
  { "id": "moonshot", "name": "Kimi / Moonshot", "base": "https://api.moonshot.cn/v1",
    "keyRequired": true, "models": ["moonshot-v1-8k", "moonshot-v1-32k"] },
  { "id": "zhipu", "name": "智谱 GLM", "base": "https://open.bigmodel.cn/api/paas/v4",
    "keyRequired": true, "models": ["glm-4-plus", "glm-4-flash"] },
  { "id": "dashscope", "name": "通义千问（兼容模式）",
    "base": "https://dashscope.aliyuncs.com/compatible-mode/v1",
    "keyRequired": true, "models": ["qwen-plus", "qwen-max"] },
  { "id": "siliconflow", "name": "硅基流动", "base": "https://api.siliconflow.cn/v1",
    "keyRequired": true, "models": [] },
  { "id": "openrouter", "name": "OpenRouter", "base": "https://openrouter.ai/api/v1",
    "keyRequired": true, "models": [] },
  { "id": "ollama", "name": "本地 Ollama", "base": "http://127.0.0.1:11434/v1",
    "keyRequired": false, "models": [] },
  { "id": "lmstudio", "name": "本地 LM Studio", "base": "http://127.0.0.1:1234/v1",
    "keyRequired": false, "models": [] }
]
```

> 模型名会变（尤其聚合站），所以预设只是"离线也能用"的兜底；真正的列表靠 §3.2 的 `/models` 刷新。

**用户配置（可读，无密钥）**：`data\llm.json`

```json
{
  "version": 1,
  "active": "deepseek",
  "profiles": {
    "deepseek": { "base": "https://api.deepseek.com/v1", "model": "deepseek-reasoner",
                  "label": "DeepSeek" },
    "ollama":   { "base": "http://127.0.0.1:11434/v1", "model": "qwen2.5:7b" },
    "custom:1": { "base": "https://my-proxy.example.com/v1", "model": "my-model",
                  "label": "我的中转" }
  },
  "hint": "满屏大字 + 霓虹扫光"
}
```

`hint`、`maxTokens`、`temperature`、`timeout` 仍可留在 ini（现有 `llm_*`），也可以并进 `llm.json`；**建议并进 JSON**，ini 只保留历史键用于迁移。

**密钥（加密，内核独占）**：`data\llm-keys.dat`

```
文件格式：[6 字节魔数 "PWKEY1"][DPAPI 密文]
密文明文 = UTF-8 JSON { "deepseek": "sk-…", "openai": "sk-…", "custom:1": "…" }
```

- 加密 API：`System.Security.Cryptography.ProtectedData.Protect(bytes, entropy, DataProtectionScope.CurrentUser)`，`entropy = "penguin-wall/llm-keys/v1"`。
- **本机已实测**：csc 14.8.10001.0 下加 `/r:%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\System.Security.dll` 编译通过，`Protect`/`Unprotect` 往返正确（所以 `build.cmd` 需要加这一条引用）。
- 写入用"临时文件 + 覆盖"原子落盘；文件属性设 Hidden（防误看，不是安全边界）。
- 解密失败（换了 Windows 账号/换机器/文件损坏）：清空内存里的 key，面板显示"密钥需要重新输入"，**不崩、不删库**。
- **不保存密钥**模式：用户勾"这次不保存"，只在内存里留到进程退出（可选，实现成本很低）。

### 3.2 模型选择与"测试连接"

新增两个边车路由（都走 `core/llm.mjs`，复用现有 `endpointOf` / `upstreamError`）：

| 路由 | 请求 | 行为 |
| --- | --- | --- |
| `POST /v1/llm/models` | `{base, key?, keyRequired}` | `GET <root>/models`，超时 15 s；兼容 `data[].id` 和 `models[].name`（Ollama 原生）；返回 `{models:[{id}], warning?}`。失败**不报错到底**，返回预设 + `warning`，面板照常可用 |
| `POST /v1/llm/test` | `{base, key?, keyRequired, model}` | 先 `GET /models` 看连通；再发一次 `max_tokens: 1` 的 `chat/completions` 验证模型名。返回 `{ok, latencyMs, model}`；401/404/429 用现有的人话错误。个别推理模型不接受 `max_tokens:1` 时，退化成"只验证 `/models`"，状态写「接口可达，模型名未验证」 |

`modelsUrlOf(base)` 的实现只要一行：`endpointOf(base).replace(/\/chat\/completions$/i, '/models')`。

`core/llm.mjs` 的 `generate()` 现在 `if (!key) throw`，要改成 **`keyRequired === false` 时允许空 key，并且不发送 `Authorization` 头**（本地 Ollama / LM Studio）。这是"选本地模型"能不能用的关键。

### 3.3 内核改造

新增文件：

- `src/LlmConfig.cs`
  - `Load()` / `Save()`：`data\llm.json`，原子写，带 `version` 迁移。
  - `Providers()`：读 `assets\llm-providers.json`（找不到就用内置常量表）。
  - `Use(string providerId)`、`SetModel(providerId, model)`、`SetBase(providerId, base)`、`SetHint(text)`。
  - `Key(providerId)` / `SetKey(providerId, key)` / `ClearKey(providerId)`：走密钥库。
  - `PayloadForPanel()`：**只输出** `id/name/base/model/keySet/keyMasked(后 4 位)/models`，永不输出完整 key。
- `src/SecretVault.cs`
  - 读写 `data\llm-keys.dat`；DPAPI；解密失败返回空表并记一行日志（不含任何密文内容）。

修改：

- `src/Settings.cs`：加 `Remove(string key)`（现在只有 `Set`，迁移后删不掉 ini 里的 `llm_key`）。
- `src/MainWindow.cs`
  - `LlmPayload()` 换成走 `LlmConfig.PayloadForPanel()`。
  - `SaveLlmConfig()` 拆成多条命令：`llmProvider` / `llmModel` / `llmBase` / `llmKey` / `llmHint` / `llmTest` / `llmModels`，语义保持"空值 = 不改"（key 另给一个 `llmKeyClear`）。
  - `GenerateLyricAnimation()` 从 `LlmConfig.ActiveProfile()` 取 base/model/key，不再直接读 ini；**"有没有 key" 的判断要看档案的 `keyRequired`**，本地模型空 key 也能继续（现在 `if (key.Length == 0)` 会直接拦住 Ollama）。
  - 错误提示区分"没有密钥 / 本地模型不需要密钥"。
- `src/Core.cs`：加 `PostJson` 的通用包装（`/v1/llm/models`、`/v1/llm/test`），超时 30 s，回调回 UI 线程。
- `build.cmd`：加 `/r:"%FW%\System.Security.dll"`。

### 3.4 面板

设置 → 歌词 → "AI 写动画"区块重排：

```
服务商 [ DeepSeek ▾ ]   [刷新模型列表] [测试连接]
模型   [ deepseek-reasoner ▾ ]  （可手打；刷新后是真实列表）
密钥   [ •••••••• (已保存 sk-…abcd) ] [清除]
额外要求 [ 满屏大字 + 霓虹扫光                     ]
                          [ 生成并应用 ]  状态：…
```

- 草稿机制保留（`llmDraft` + 重渲染还原焦点），字段从 4 个变成 `provider/base/model/key/hint`。
- **生成时以当前选择为准**：请求随命令带上 `provider/base/model`，不再依赖现在那句 `llmDraft.auto`（"用户动过没有"）来判断；音乐页/正在播放页那两个「AI 写动画」按钮也用同一份当前选择。
- 密钥输入框永远不回显明文；已保存时 placeholder 写"已保存，留空不改"。
- 服务商切换时把该服务商的 base/model 带出来；"自定义"允许手填 base + 模型名。
- 本地服务商（`keyRequired=false`）不强制填 key，面板提示"本地接口可以留空"。

### 3.5 安全清单（实现时逐条对照）

1. key 只在 `SecretVault` 解密后存在内存里，**只在** 内核 → 边车的回环请求体里出现一次。
2. `llm.json` / 日志 / 面板状态 / 错误文案里**都不出现 key**；`upstreamError` 已经有截断，保留。
3. `data\llm-keys.dat` 不进仓库：`.gitignore` 增加 `data/`（现在没有这条，别等误提交）。
4. 回环 token 校验照旧（`core/api.mjs` 已有）。
5. 迁移后从 ini 删除 `llm_key=`，并 `Save()`。
6. 换机器/换账号解不开是**预期行为**，文档写清楚；不做明文兜底（要做就做成显式勾选，默认关）。

### 3.6 兼容与迁移

- 启动时：若 `data\llm.json` 不存在且 ini 有 `llm_base`/`llm_model`/`llm_key` → 先把 `penguin-wall.ini` 复制一份 `data\penguin-wall.ini.bak-<时间>`（回滚用），再建一个 `legacy` 服务商档案，key 导入密钥库，`active = legacy`，然后从 ini 删 `llm_key`。
- 老版本降级：老 exe 只会读 ini 的 `llm_*`，没有也不影响别的功能；密钥文件它看不见。
- `llm_tokens` / `llm_temperature100` / `llm_timeout` 继续保留原键名，减少迁移面。

### 3.7 验收（假接口，真程序）

1. `core/test/llm.test.mjs` 扩四条：`modelsUrlOf` 四种 base 写法、`/models` 的两种返回形状、空 key + `keyRequired:false` 不发 `Authorization`、401 的可读错误（预计 31/31）。
2. 面板驱动（沿用 `media-test` 那套，本机路径见 §13）：假 OpenAI 服务同时提供 `/models` 与 `/chat/completions`，断言：
   - 选服务商 → 刷新 → 列表出现；选模型 → 测试连接 → 状态"可用（xx ms）"；
   - 保存 key 后：`data\llm.json` 有该档案、`data\llm-keys.dat` 是二进制且**不含明文 `sk-`**、ini 里没有 `llm_key=`；
   - 重启程序后面板仍显示"已保存"，生成请求带的是所选模型；
   - 日志全文 `grep sk-` 为 0 行。
3. 本地模式：`keyRequired:false` + 无 key 也能走完一次生成（假接口断言没有 `authorization` 头）。

---

## 4. 需求二：逐歌曲歌词动画 + 动画保存库

### 4.1 现在为什么"一首歌一个动画"做不到

- `lyric_layer` 是**一个 ini 键 = 全局一个文件**，建表面时读一次（`Engine.BuildSource` 597）。
- 换歌只走 `ResolveLyrics`（换文档），**没有"换渲染器"这一步**。
- AI 生成的结果直接 `SetLyricLayer(file)` 全局应用，文件名是时间戳，跟歌没有关系。

要改的就是：**索引 + 解析 + 在文件变化时重建**。渲染层、时钟、注入方式都不用动。

### 4.2 库的物理形态

```
<exe>\lyric\
  library.json              索引（内核独占写，原子写 + .bak）
  海阔天空.js               动画文件，文件名 = 歌名
  晴天.js
  晴天 (2).js               同名去重
  my-lyric-layer.js         模板生成的（历史文件，迁移进库）
  thumbs\                   预览图（可后做）
  removed\                  删除只挪进来，不物理删（跟 lx 脚本一致）
  ai-lyric-20261115-182718.js  旧版遗留：首次启动被登记为"未绑定"
```

- 文件直接平铺在 `lyric\`，不建 `layers\` 子目录——避免把现有 `lyric_layer=` 的绝对路径全部打断，也符合"文件名就是歌名"。
- `library.json` 里存**相对文件名**（`海阔天空.js`），不存绝对路径，整个程序文件夹拷走照样能用；ini 里也写相对路径（`lyric\海阔天空.js`，`Lyrics.Resolve` 已经按 exe 目录解析）。

### 4.3 `library.json`

```json
{
  "version": 1,
  "defaultId": "lq_20261116_101010_a1b2",
  "entries": [
    {
      "id": "lq_20261116_101010_a1b2",
      "file": "海阔天空.js",
      "songTitle": "海阔天空",
      "songArtist": "Beyond",
      "titleKey": "海阔天空",
      "trackKeys": ["wy:347230"],
      "source": "ai",
      "provider": "deepseek",
      "model": "deepseek-chat",
      "hint": "满屏大字 + 霓虹扫光",
      "prompt": "animation-v2",
      "mood": {
        "label": "燃", "valence": 0.62, "arousal": 0.88, "bpm": 132,
        "palette": ["#0b1d3a", "#3fa9f5", "#ffd166"],
        "motifs": [{ "keyword": "海阔天空", "visual": "横向速度线 + 云层推进" }],
        "sections": [{ "from": 0, "to": 42, "intensity": 0.35, "label": "主歌" },
                     { "from": 42, "to": 128, "intensity": 0.95, "label": "副歌" }]
      },
      "moodAt": 1763335818000,
      "contract": "penguin.lyric/1",
      "warnings": [],
      "sha256": "…",
      "size": 8397,
      "createdAt": 1763335818000,
      "updatedAt": 1763335818000
    }
  ]
}
```

| 字段 | 用途 |
| --- | --- |
| `id` | `lq_<时间>_<4位随机>`，改名不动 id |
| `file` | 相对 `lyric\` 的文件名；缺失时跳过该条 |
| `titleKey` | `TitleKey(歌名)` 归一化结果（复用 `src/MainWindow.cs` 那份逻辑，抽到 `src/SongKey.cs`） |
| `trackKeys` | 精确绑定：`source:id` 数组（一首歌可能在多个平台，可以绑多个） |
| `defaultId` | "所有歌都用这份"的默认动画；空 = 内置 |
| `source` | `ai` / `template` / `import` / `legacy` |
| `prompt` | 生成它的提示词版本（`animation-v1`/`animation-v2`），方便比较和回滚（§6.1） |
| `mood` | 情绪画像：标签、`valence`/`arousal`、BPM、主色、歌词母题、段落强度（§6.6）；没有就是 `null` |
| `moodAt` | 情绪画像的时间戳；「重新分析情绪」时比它新才覆盖 |
| `sha256` / `size` | 去重、完整性检查 |
| `contract` | 从文件头或内容里识别到的 `penguin.lyric/N` |

> 为什么不用边车的 sqlite：渲染器在建页面那一刻就要决定，而那时候边车可能没启动（没 node、崩溃重启中）。**库的真相在内核的 JSON 里**，边车只负责生成。

### 4.4 命名规则（必须实现的细节）

```csharp
static string FileNameFor(string title) {
    // 1. 非法字符 \ / : * ? " < > | 与控制符 -> _
    // 2. 连续空白压成一个空格，首尾空格和点去掉
    // 3. 空 -> "未命名"
    // 4. 截到 60 个字符（Windows 长路径风险 + 中文占 1 个 UTF-16 单元）
    // 5. 保留名（CON/PRN/AUX/NUL/COM1…LPT9）前缀 _
    // 6. 去重：存在就 "歌名 (2).js"、"歌名 (3).js" …
}
```

- 扩展名固定 `.js`；歌名里本来就带 `.` 不受影响（只处理非法字符）。
- 改名 = `File.Move` + 更新 `entry.file`；如果它是当前生效的那个，同步 ini `lyric_layer=`，然后 `ApplyAll()`。
- 动画文件头部写一段自描述注释（不影响执行，索引损坏时能重建）：

```js
// @penguin-layer name=海阔天空
// @penguin-layer artist=Beyond
// @penguin-layer track=wy:347230
// @penguin-layer contract=penguin.lyric/1
// @penguin-layer source=ai
// @penguin-layer provider=deepseek
// @penguin-layer model=deepseek-chat
// @penguin-layer created=2026-11-16T10:10:10Z
```

> 解析规则：按第一个 `=` 切成键和值，**值里允许空格**（歌名/歌手常常有）；不认识的键忽略。旧文件没有这段注释也不影响使用，只是重建索引时歌名只能取文件名。

### 4.5 匹配与切换（核心逻辑）

**优先级**（固定，写进 README）：

1. `trackKeys` 精确命中（`source:id`）；
2. `titleKey` 命中（同名多份取 `updatedAt` 最新；同名不同版本会共用，**这是有意的**，用户可手动绑定区分）；
3. `defaultId`（用户设的"所有歌都用这份"）；
4. 内置 `assets\lyric\lyric-layer.js`。

**触发点**：`src/MainWindow.cs` 的 `PlayTrack` 里，`_now = track` 之后、`ResolveLyrics` 前后调用：

```csharp
string matchedBy;
string layer = _library.Resolve(track, out matchedBy);   // 返回绝对路径或 null
_engine.SelectLyricLayer(layer, matchedBy);              // 只在变化时重建
```

`Engine.SelectLyricLayer(path, why)`：

```csharp
string value = relativeOrEmpty(path);      // 与当前 _appliedLayer 比较（初始 = ini 值 / 命令行值）
if (value == _appliedLayer) { Log.Write("lyric: layer kept " + why); return; }
_appliedLayer = value;
Config.Set("lyric_layer", value); Config.Save();
Log.Write("lyric: renderer -> " + value + " (" + why + ")");
if (LyricsEnabled) ApplyAll();             // 页面重载；音乐继续，_lyricDoc 由 ApplyAll 补发
```

要点：

- **只在变化时重建**：连续放同一个动画的歌（比如整张专辑都是默认动画）不会有页面重载。
- 桌面歌词关着（`lyrics=0`）时不做任何重建（ini 仍然更新，下次打开歌词直接是对的）。
- 手动"选择文件…"的语义改成 **"设为默认动画"**（写 `defaultId`），同时更新 `lyric_layer` 保持旧行为；命令行 `--lyric-layer` 仍然最高优先（测试/调试）。
- 面板"正在播放"页显示匹配方式：`专属动画（按来源绑定）` / `按歌名匹配` / `默认动画` / `内置`，这是用户能看见"到底匹配上了没有"的唯一途径。

### 4.6 AI 按歌生成入库

改 `GenerateLyricAnimation` / `OnAnimationResult`：

1. 按下时**快照**：`{ source, id, name, singer, album, durationMs }`、歌词文档、参考渲染器（当前匹配到的那份，没有就用模板）。
2. 请求体加 `song` 元信息（已有）+ `providerId`，提示词里明确"这首歌叫《X》"（`core/llm.mjs` `buildMessages` 已经会带歌名，补歌手/专辑/时长/来源即可）；需要"贴合情绪"时走 §6.6 的两段式，情绪画像与脚本一起回来。
3. 回来后：
   - 文件名 = `FileNameFor(song.name)`，不覆盖旧文件；
   - 头部写 `@penguin-layer` 注释块（含 `// STYLE:` 与 `// MOOD:`）；
   - 入库：`source:"ai"`、`trackKeys:[source:id]`、`titleKey`、`provider/model/hint/warnings/contract/sha256`、`prompt`、`mood`/`moodAt`（§6.6）；
   - `sha256` 与库里某条相同 → 直接复用那条，不写新文件（模型偶尔会回同一份）；
   - **只有当前还在放同一首歌**才立即 `SelectLyricLayer` 应用；否则只入库 + toast「已保存《晴天》的动画」，不打断正在放的那首。
4. 失败路径保持现状：401/超时/语法错只留一行日志与面板状态，不写文件。

**"为这首歌重新生成"**：动画库详情里对任意条目点"重新生成"时，如果它不是当前歌，需要它的歌词文档——复用边车 `/v1/lyric?source=&id=`（路由在 `core/api.mjs` 138 行，实现在 `core/lyric-api.mjs`）取词，再走同一条生成流程；取不到词就提示"这首歌还没有歌词，先放一遍"。

### 4.7 面板"歌词动画"库（新视图）

左栏新增一个入口（`ui/index.html` 加 `data-view="lyric"`，`VIEW_META` 加一项；当前高亮逻辑照 `player` 那套处理"设置里也能进"）：

```
歌词动画
┌ 搜索 [            ]  筛选：全部 / 已绑定 / 未绑定 / AI 生成     共 24 份 · 已绑定 9
├──────────────────────────────────────────────┬──────────────────────────
│ ● 海阔天空.js      AI deepseek-chat  11-16 10:10  │  [缩略图 或 占位]        │
│   晴天 (2).js      手动            11-15 22:10  │  歌名  海阔天空           │
│   默认动画.js      模板            11-14 09:20  │  歌手  Beyond             │
│   …                                            │  绑定  wy:347230          │
│                                                │  匹配  按来源绑定          │
│                                                │  [应用到桌面] [绑定到正在播放]│
│                                                │  [重新生成] [改名] [移到 removed]│
├──────────────────────────────────────────────┴──────────────────────────
└ [为正在播放的歌生成…] [设为默认] [导入 .js…] [打开文件夹] [整理索引]
```

内核新增命令（`MainWindow` 分发）：`lyricLibrary`（列表）、`lyricApply {id}`、`lyricBind {id, track?}`（绑定正在播放）、`lyricUnbind {id}`、`lyricDefault {id}`、`lyricRename {id, name}`、`lyricRemove {id}`、`lyricImport {path}`、`lyricOpenFolder`、`lyricRebuildIndex`。

状态推送沿用 `settings.lyric`，扩成：

```json
{
  "layer": "lyric\\海阔天空.js",
  "currentId": "lq_…",
  "matchedBy": "bound|title|default|builtin",
  "defaultId": "lq_…",
  "folder": "D:\\penguin-wall-2\\lyric",
  "entries": [ { "id": "…", "file": "…", "songTitle": "…", "songArtist": "…",
                 "bound": ["wy:347230"], "source": "ai", "model": "…",
                 "createdAt": 0, "missing": false, "current": true, "default": false } ]
}
```

列表规模按 100–300 份设计（内存 + `innerHTML` 足够）；搜索在前端过滤，不改状态。

### 4.8 维护与自愈

- **索引损坏/丢失**：`library.json` 读不出来 → 扫 `lyric\*.js`（排除 `removed\`、`thumbs\`），按文件名建"未绑定"条目，读头部注释补歌名/绑定；写回时先把坏文件改名 `library.json.bad-时间`。
- **文件被外部删掉**：列表显示"文件不在了"，不崩；如果正被使用，回退默认/内置并重建。
- **删掉默认动画**：`defaultId` 置空并回退内置；正在放的那首也跟着重建一次。
- **重复内容**：`sha256` 相同直接复用条目。
- **清理**：删除只挪 `removed\`；"整理索引"把缺失条目标红并提供"移除记录"（也移到 `removed\` 的空壳记录，不删文件）。
- **导入/导出**：v1 只做"导入 .js"（弹歌名输入或读头部注释）；整库迁移靠拷 `lyric\` 文件夹（文档写清楚）。
- **以后（不在本轮）**：`penguin.lyric/2` 契约让渲染器支持"挂载/卸载"，内核常驻一个 host，切歌只换内部渲染器，彻底消除页面重载闪烁。

### 4.9 兼容与回滚

- 升级第一次启动：读当前 `lyric_layer` 指向的文件 → 登记成一条 `legacy` 条目并设为 `defaultId`。**升级后开箱行为和升级前一致**（全曲一份动画），用户再逐首绑定。
- 旧 `ai-lyric-*.js` 全部登记为"未绑定"，歌名显示 `未命名（2026-11-15 18:27）`，不自动改名（不改用户文件）。
- ini `lyric_library=0`（或 `--no-lyric-library`）：退回"全局一份 `lyric_layer`"的老行为，作为出问题时的回滚开关。
- 老版本 exe 读新数据：只认 `lyric_layer`（当前生效那份），其余文件无害。

### 4.10 验收

1. **纯逻辑自测**：给 exe 加一个 `--library-selftest <folder> <track.json>` 调试开关（照 `--lyric-shot` 的风格），打印每一首的解析结果：
   ```
   library: "海阔天空" -> 海阔天空.js (bound wy:347230)
   library: "晴天" -> 晴天.js (title)
   library: "一无所有" -> (default) 默认动画.js
   library: "没听过的歌" -> (builtin)
   ```
   6–8 组用例覆盖：精确绑定、同名多份取最新、默认、内置、文件缺失、非法字符命名、同名 `(2)`。
2. **真程序**：准备两首歌的动画（内容里各写一个可见差异，比如颜色/字号），面板驱动：
   - 播 A → 日志 `lyric: renderer -> lyric\A.js (bound)` + 页面回执 `penguin.lyric/1` → 截图；
   - 切 B → `renderer -> lyric\B.js (title)` → 截图（**两张图必须不同**）；
   - 切回 A → `layer kept`（证明没有多余重载）；
   - 删掉 B 的文件 → 切 B 回退内置并记一行原因；
   - 关掉桌面歌词 → 切歌没有任何重建日志。
3. **AI 入库**：假模型对两首歌各回一份不同脚本 → 库里出现 `歌名1.js`、`歌名2.js`，`trackKeys` 各是当前歌；两首歌来回切，日志显示分别注入。

---

## 5. 追加需求（2026-11-16 确认）：音频反应

> 聊天里确认的第一条建议。它不改播放架构，只给"播放位置 → 能量"补一条数据通道。

### 5.1 边界与默认

- 页面仍然是静音的（`--mute-audio`），不从页面拿声音；**分析在边车，数据从内核下发**。
- 分析是**离线**的：歌开始播时算一遍，结果缓存；不在播放时实时解码（直播流/未知时长退到节拍层）。
- 默认开（检测到 ffmpeg 时），设置里一个开关 + 命令行 `--no-audio`；没有 ffmpeg/node 就只开节拍层。
- 只分析正在播的歌；同一首换 URL 仍复用（按 `source:id` 缓存）。

### 5.2 为什么是"预分析 + 搭时钟的车"，不是实时推流

- 实时方案（ffmpeg 并行解码 + 对齐）要处理启动偏移、seek、缓冲，很容易让画面比声音早/晚；预分析把"位置 → 频段"变成查表，**对齐天然精确**，seek 也只是换索引。
- 现有内核在歌词开着时每 25 Hz 给页面发一次 `penguin-clock`（`src/Sources.cs` `SetClock`，PLAN M2）。音频帧直接**搭这趟车**：不新增定时器、不新增消息类型、不生成第二条时间线；只要先把 `SetClock` 的门从"必须开歌词"改成"歌词开或页面订阅了音频"（§5.5）。
- 分析帧率 = `clock_hz`（M22 先按 25 落地，M25 把默认提到 30，可配 50/60）；两边用同一个常数，页面不猜。

### 5.3 分析产物

- 每帧：8 段对数频段（60 Hz–16 kHz）0–255、总能量 0–255、节拍标志 0/1。
- 4 分钟 ≈ 7200 帧 × 10 字节 ≈ 72 KB 原始数据（base64 落库约 96 KB）；一次回环传给内核，播放期间只发当前帧（约 100 字节/次）。
- 缓存表（`data\core.db`，边车独占写）：

```sql
create table if not exists audio_analysis (
  track_key   text primary key,      -- source:id
  duration_ms integer not null default 0,
  fps         integer not null,      -- clock_hz（25/30/50/60）
  bands       integer not null,      -- 8
  version     integer not null,      -- 分析参数变了就升，旧行作废
  frames      text not null,         -- base64：每帧 [8 bands, energy, beat]
  created_at  integer not null
);
```

- 只分析前 8 分钟（ini `audio_analyse_limit=480`，0 = 整首）；超出部分按最后一帧 + 节拍层处理，避免长音频把边车占住。

### 5.4 边车：`core/audio.mjs`

- `analyse({ trackKey, url, durationMs })`：
  - ffmpeg `-i <url> -vn -f s16le -ac 1 -ar 22050 -`，**直接喂播放用的 `/proxy?u=` 地址**（同一份字节、同一套 DoH 解析，token 只在回环）。
  - 8 个 biquad 带通逐帧算 RMS → dB → 0–255（比 FFT 省事、够用）；`energy` 用全带 RMS；`beat` = 低频能量超过前 0.5 s 均值 1.35 倍、且距上次至少 120 ms。
  - 作业队列同时只跑一个；换歌 `kill` 当前 ffmpeg；超时 90 s；找不到 ffmpeg 直接回 `{ok:false,error:'ffmpeg 不在'}`。
- 接口（沿用 LX 那套"异步 + 轮询"）：
  - `POST /v1/audio/analyse {trackKey,url,durationMs,force?}` → `{ok:true,status:'analyzing'|'ready'}`
  - `GET /v1/audio/analysis?track=source:id` → `{ready,status,frames,fps,bands,version,data(base64)}`
- 日志：`audio: analysing wy:347230 (4:00)`、`audio: analysis ready 7200 frames (8 bands, 72 KB, 8.2 s)`、`audio: cancelled`、`audio: no ffmpeg, beat layer only`。

### 5.5 内核：取数 + 搭车下发

- 新 `src/Audio.cs`：`Request(trackKey, url, durationMs)`、`FrameAt(positionMs)`、`Ready`/`Failed` 事件；换歌清空旧帧。
- **必须改一处门**：`src/Sources.cs` 的 `SetClock`（475–484）开头是 `if (!_lyrics || !_lyricReady) return;`——歌词没开就一条时钟都不发。音频要走同一条路，门改成「歌词开 **或** 页面订阅了音频」；网页壁纸通过桥调用 `window.penguin.enableAudio()` 订阅，歌词渲染器默认已订阅。
- `PostClock`（486–494）在分析就绪时给消息加可选字段：`bands:number[8]`、`energy`、`beat`、`audioIndex`；没有结果时带 `audioPending:true`，页面据此走节拍层。
- 暂停/seek：位置是唯一真相，seek 后下一帧就是新位置的帧；暂停时继续发当前帧但带 `playing:false`，是否冻结由页面决定。

### 5.6 页面协议（向后兼容）

- **不新增消息类型**：`penguin-clock` 增加上述可选字段；`penguin.lyric/1` 契约不变（渲染器不认识就忽略），不用升版本号。
- 渲染器：`window.penguinLyric` 不变；想用音频就读 `penguin-clock` 的字段。内置渲染器与 `layer-template.js` 给一版默认映射（`energy` → 呼吸/缩放，`bands` → 8 个粒子的高度/色相），没有音频字段时用 `doc.lines[].words[].start` 当节拍。
- 网页壁纸：桥暴露 `window.penguin.audio`（最近一帧）与 `penguin:audio` 事件，需先 `enableAudio()`；写进 `docs/wallpaper-guide.md`。
- 平滑与映射放在渲染器侧（内核只给原始值），避免每块屏参数不一致。

### 5.7 降级链（每一步都有日志）

1. 分析就绪 → 真实频段；
2. 分析中 / 没有 ffmpeg / 没有 node → 节拍层（词时间）；
3. 没有歌词、也不订阅 → 和现在完全一样，不发音频字段。

面板音乐页显示一行「音频反应：已就绪 / 分析中 / 不可用（没有 ffmpeg）」，出问题不用猜。

### 5.8 验收

- 单测 `core/test/audio.test.mjs`：30 s 440 Hz + 每 0.5 s 一个 click 的合成音轨 → 峰值帧落在 0.5 s 整数倍 ±1 帧；8 段范围与归一化；同 track 第二次命中缓存；ffmpeg 不在时错误可读。
- 真程序：播一首，在副歌与间奏各截一张图（沿用 M9/M3b 的像素均值方法），**两张必须不同**；日志 `audio: analysis ready … frames=7200`、`audio: clock bands …`；seek 到 60 s 后第一帧 `audioIndex≈1800`（30 fps），与离线数据一致；暂停后不再换帧。
- 降级：临时改名 ffmpeg → 只有 `audio: no ffmpeg, beat layer only`，歌词/节拍动画照常；`--no-audio` 时连节拍层也不开。
- 性能：30 Hz 消息 + 页面重绘的 CPU 增量 < 5%，播放不卡；单曲帧数据 < 100 KB。

### 5.9 风险与对策

| 风险 | 影响 | 对策 |
| --- | --- | --- |
| 远程流要重新下载一遍才能分析 | 带宽/首播等待 | 分析走同一份代理；同 track 只算一次；`audio_analyse_limit` 限前 8 分钟；设置里可"只分析已缓存歌曲" |
| ffmpeg 卡死/慢 | 边车被占 | 独立子进程 + 90 s 超时 + 换歌即 kill；分析中页面照常走节拍层 |
| seek/暂停对齐 | 画面跳变 | 位置驱动查表，seek 立即换帧；暂停冻结 |
| 页面多收 4 个字段 | 渲染开销 | 每帧约 100 字节；只有订阅了音频的页面才发 |
| 频段/节拍参数主观 | 观感 | 内核只给原始值，渲染器侧平滑；内置一套默认，教程里可调 |
| 耗电 | 笔记本续航 | 只在播放时发；`--no-audio` 与设置开关 |
| 歌词没开时时钟不发 | 网页壁纸收不到 | 改 `SetClock` 的门（§5.5），订阅与歌词互不依赖 |

### 5.10 里程碑（接在 M20 后面）

- **M21 节拍层**（0.5–1 天，无依赖，先做）：只改 `assets/lyric/lyric-layer.js`、`layer-template.js`、示例与教程；用词时间做脉冲/呼吸；截图验收。
- **M22 真频段**（2–3 天）：`core/audio.mjs` + `audio_analysis` 表 + 两个路由 + `src/Audio.cs` + `SetClock` 门/字段 + 内置模板映射 + 单测 + 两份教程；验收见 §5.8。
- **M23 可选**（1 天）：用分析结果（BPM/能量/亮度）在"没有专属动画"时自动挑模板/强度，挂到动画库条目上（`audioReactive` 强度字段）。

**建议顺序**：M21 随时可做（半天级）；M22 接在边车与 `Sources.cs` 改造之后，和 M16/M17 不冲突，但别和它们同时改 `MainWindow.cs`。

---

## 6. 追加：体验修复与缺陷（2026-11-16 你提的六条 + 情绪匹配）

| 你提的 | 模块 | 类型 | 一句话 |
| --- | --- | --- | --- |
| 优化 AI 生成的提示词 | M24 | 质量 | 提示词外置带版本，补音频摘要、降级与性能约束，失败自动重试一次 |
| 更改下发频率 | M25 | 手感 | 时钟/音频默认 30 Hz 可配，分析帧率跟着走 |
| 播放器播放条动画更丝滑 | M25 | 手感 | 面板 1 Hz → 4 Hz + rAF 插值 + `transform`，视觉 60 fps |
| 优化设置页 UI | M26 | 界面 | 音源脚本卡片、右侧信息、层级与按钮重排 |
| 场景壁纸去掉（WE 预览不行） | M27 | 减法 | 不再扫描/显示 `.pkg` 场景，已选中的自动回退 |
| 视频壁纸无法播放 | M28 | 缺陷 | 编码探测 + 失败可见 + WebView2/本地文件兜底 |
| AI 动画要符合歌曲情绪和曲意 | M29 | 质量 | 先"听懂"（情绪画像 + 音频摘要 + 段落），再"画"；画像进库、可复用可手改 |

### 6.1 AI 提示词（M24）

**现状**：`core/llm.mjs` 的 `SYSTEM`（22–36 行）是 10 条散文式规则；`buildMessages`（98–131）只喂歌词文档 + 参考渲染器 + hint；`checkScript`（62–75）只查语法和四个契约标记。结果是模型容易写成"满屏大字 + 渐变"的通用款，不知道有音频字段，也不知道壁纸的性能预算（30 fps、常驻、多屏、125% 缩放）。

**改成外置、可版本化的提示词**：

- 新文件 `assets/prompts/lyric-animation.md`（`build.cmd` 已在拷 `assets\`），`createLlm` 按 mtime 读取；文件缺失或读不出来时回落到内置常量，老版本行为不变。
- 结构固定为：**角色与目标 / 输入说明 / 硬契约 / 性能预算 / 音频（可选）/ 编排方法 / 输出格式 / 自检清单**。
- 输入里补"音频摘要"（M22 有数据时）：BPM、能量包络（2 Hz 采样约 100 点）、段落边界（安静/主歌/副歌/尾奏）、节拍密度，控制在 1–2 KB；没有分析结果时明确写"这次没有音频数据，不要假设存在"。
- 硬契约仍是四条（`penguinLyric`、`penguin-clock`、`penguin-ack`、`penguin-lyric`），但把"音频字段可能不存在、必须降级"写成硬性要求；性能预算写清：目标 30 fps、局部清屏、文字宽度缓存、别整屏开 `shadowBlur/filter`、别假设 60 Hz 数据。
- **频率和"有没有音频"由内核注入，不写死**：`core/llm.mjs` 第 27 行现在硬编码"每 25 Hz"，`clock_hz` 改 30 后就对不上了。外置模板里用占位符（如 `{{clockHz}}`、`{{hasAudio}}`、`{{audioSummary}}`），`createLlm` 渲染时替换成真实值；没有音频就整段替换成"这次没有音频数据，不要假设有节拍"。
- 编排方法给"怎么想"而不是"画什么"：先按歌词时间切段，选一个主概念 + 一个强调点，主色不超过两种，中文排版给字号/行高/每行字数上限；不要复述整份模板，只要求"照着契约写"。
- 输出：纯 JS、无围栏，首行写 `// STYLE: 一句话`；内核把它写进 `@penguin-layer` 头，动画库列表直接显示。
- **失败自动重试一次**：`checkScript` 报语法错或四个标记缺失时，把错误原文 + 上一次输出追加给模型再要一次（最多一次，避免烧 token）；两次都失败才走现有失败路径。
- 提示词版本存进动画库条目（`prompt: "animation-v2"`），方便以后比较"同一首歌不同提示词"的产出；ini `llm_prompt=animation-v1` 可切回旧版。

**验收**：假模型断言提示词里包含音频字段说明、降级要求、性能预算和输出格式；一次语法错的回复能触发重试并最终落盘；没有音频时生成的脚本仍有画面；401 路径不写文件、日志无 key。

**回滚**：`llm_prompt` 指回内置 v1，或删 `assets/prompts/` 下的新文件。

### 6.2 下发频率 + 播放条（M25）

**现状**：
- 桌面歌词时钟：`src/Music.cs` 每 **40 ms** 泵一次（25 Hz），`Sources.SetClock` 每 25 Hz 发给页面；
- 面板：`MainWindow.SendMusicTick`（1550–1569）**1 秒**才发一次位置，`ui/app.js updateProgress`（1396–1415）直接改 `style.width` / 滑块 `left`，`.bar-fill` 也没有过渡（`ui/style.css` 514）——所以进度条是一秒一跳。

**改法**：

- 新增 ini `clock_hz`，默认 **30**（可选 25/30/50/60）：`Music` 的定时器间隔 = `1000 / clock_hz`；音频分析帧率跟它一致（`audio.mjs` 接收 `fps` 参数，不再写死 25）；消息里带 `fps`/`clockHz`，页面用 `audioIndex`，不自己猜帧率。
  - 注意别和已有的 ini `fps` 搞混：`fps`（`src/Engine.cs` 45 行）是**页面渲染帧率**，`clock_hz` 是**时钟消息频率**，两回事，键名分开。
- 面板新增 `music_tick_ms`，默认 **250 ms**（4 Hz）：`SendMusicTick` 按这个间隔发；位置插值放在页面——收到 tick 时记 `basePos + tickAt = performance.now()`，用 `requestAnimationFrame` 算 `pos = basePos + (now - tickAt)`，暂停/seek 立即吸附，不插值。
- 进度条改用 `transform`：`.bar-fill` 用 `transform: scaleX(ratio)`（`transform-origin:left`），滑块用 `translateX`，避免每帧改 `width/left` 触发重排；时间文字最多 10 Hz 更新。
- 正在播放页的歌词高亮/自动滚动也吃同一条插值位置，不再一秒一跳。
- 上限保护：`clock_hz` 每提高一档，消息量线性增长（30 Hz × 8 段 ≈ 3 KB/s/屏，60 Hz 翻倍），仍远小于一帧画面；默认 30 是手感和功耗的折中，60 留给"我就想最顺"。

**验收**：日志统计 10 秒内 `musicTick` 数量 ≈ 40；任取两个时刻，进度条位置与真实位置误差 < 50 ms；拖动/暂停不出现回跳；30/60 Hz 两档各跑一次，播放不卡、CPU 增量可接受；截图对比 1 Hz 与 4 Hz+插值。

### 6.3 设置页 UI（M26）

**截图里看到的问题**（1360×860）：

- **音源脚本卡片**（红框）：名字、版本、`● 运行中`、平台列表 `kg/kw/mg/qs/tx/wy` 全挤在左侧两行，平台一多就折行；开关和"移除"塞在卡片里，跟右侧"添加脚本…/打开文件夹/刷新状态"三颗按钮不在一条视觉线上；`现在 1 个启用 / 1 个已装` 和文件夹路径各自占一行，信息层级乱。
- **右侧预览信息**：`分辨率 —` 是空值；`已应用到桌面` 做成了大按钮，但它其实是状态；`位置` 的路径折成两行还断在数字中间；`类型/来源/大小/位置` 的标签和值没有对齐。
- **整体**：设置页说明文字很长、字号和行高偏灰偏小，分区（音乐/歌词）之间靠大留白区分，缺少卡片头；控件宽度不一致；危险操作（移除脚本）和普通操作长得一样。

**改动**：

- 音源脚本改成**两行卡片**：第一行名字 + 版本 + 状态点 + 平台 chips（超出换行或省略）；第二行放操作（开关、重新加载、在文件夹中显示、移除）。右侧三个全局按钮单独一条工具栏，和卡片列表左对齐。
- 右侧信息改成 **key-value 两列对齐**：类型/来源/分辨率/编码/时长/大小/路径；路径等宽字体、中间省略、点击复制、旁边一个"在文件夹中显示"；`已应用到桌面` 改成状态徽标（`● 正在使用`），不再是按钮。
- 分区统一卡片头 + 8pt 间距网格；长说明收进 `?` 提示或可展开的"说明"，默认只留一句；按钮分 primary / ghost / danger 三级，"移除"用 danger 文字按钮并说明"只是移到 `removed\`，不删文件"。
- 控件尺寸统一（开关点击区 ≥ 40 px、下拉与按钮同高），补 focus ring，中文优先 `Microsoft YaHei UI`，数字用等宽。
- 窄窗（1080×680）时右侧预览收窄或折叠，设置内容最大宽度限制；脚本很多时列表自己滚动，不撑高整页。
- 状态：脚本加载中/失败、预览没有封面、文件缺失都要有明确占位，不再出现 `—` 而不解释。

**验收**：1360×860 与 1080×680 两张截图；三个脚本（含超长名字、6 个平台）不溢出；键盘 Tab 顺序正确；改完行为不变（只是布局与信息）。

### 6.4 移除场景壁纸（M27）

**现状**：`src/Library.cs` 仍把 WE 的 `project.json` 里 `type: "scene"` 收进库（181–189 行），并用 `BuildScene`（236–260）拿 GIF/静图当预览；`src/Sources.cs` 的 `SceneSource`（83–116）只是把预览图铺成网页；`ui/app.js` 里还有 `scene` 筛选（108/202）和"场景预览"分支（629/694）。实际体验是：场景播不了，预览也不对，库里多出一堆点开没用的卡片。

**改动**：

- 扫描时直接跳过 WE 场景工程（`project.json` 的 `type == "scene"` 或存在 `scene.pkg`），只记一行 `library: skipped scene <dir>`；扫描汇总保留 `0 scene preview(s)` 便于确认。
- UI 去掉 `scene` 筛选、场景预览分支和计数；`WallpaperKind.Scene` 枚举可以保留一个版本做反序列化兼容，但不再产生新条目。
- 升级时如果当前桌面正好是场景：自动选第一张可播放的壁纸并 toast「场景壁纸已不支持，已切换」；没有可用的就回内置渐变。
- 文档（README 壁纸类型表）删掉场景行，说明原因：`.pkg` 由 WE 自己的引擎渲染，本程序只能拿预览图，预览不可靠，不如不显示。

**验收**：放一个同时含 `scene` / `video` / `web` 的 fixture 文件夹，扫描日志是 `library: 2 wallpaper(s), 0 scene preview(s)`，列表里没有场景卡片；把 ini 的当前壁纸手动改成场景路径，启动后自动回退并留日志。

### 6.5 视频壁纸无法播放（M28）

**现状**：视频壁纸走 WPF `MediaElement`（`src/Sources.cs` `VideoWallpaper`，222–283），`MediaFailed` 只写一行日志，桌面就是黑的；面板预览 `ui/app.js updateStage`（619–641）对 `<video>` 没挂 `error` 处理，失败时也是黑块；右侧"分辨率 —"说明连元数据都没取。**先别预设单一原因**，按下面顺序查。

还有一个已经存在、但只在"开着歌词"时才走的分支，正好可以复用：`src/Engine.cs` `BuildSource`（613–624）在 `Lyrics.PageCanRender(item)` 为真时，用 `Lyrics.MediaPage()`（`src/Lyrics.cs` 114）写一个 `file://` 页面把视频交给 WebView2，`PageCanRender`（94–108）只按**扩展名**判断（`mp4/m4v/webm/ogv` 能进页面，`mkv/avi/mov` 一律不进）。所以：`.mkv`/`.avi` 这类只能走 WPF；`.mp4` 却是"有歌词走 WebView2、没歌词走 WPF"两条路——同一个文件两种结果，本身就是最可疑的地方（也解释了"有时能播有时不能"）。

**诊断（先拿证据）**：

1. 播放失败时把 `ErrorException` 的 HRESULT 和消息、文件路径、大小写进日志（现在只写 Message）；
2. 用 ffprobe（边车已有 ffmpeg 路径）读容器/视频编码/profile/pix_fmt/分辨率/时长/音轨编码，写进壁纸条目，面板 facts 直接显示；
3. 面板 `<video>` 挂 `error`/`stalled` 监听，把 `MediaError.code` 显示出来；
4. 分别验证三种路径：WPF `MediaElement`、WebView2 页面里的 `<video>`、面板预览。很多"放不了"其实只在其中一条路上。

**已知可能的原因（按概率）**：HEVC/AV1/10-bit 这类 Media Foundation 解不了的编码；容器/索引损坏；非 ASCII 或带空格路径；WebView2 从 `file://` 页面读另一个 `file://` 视频被限制；大文件首帧慢被误判成"黑屏"；面板预览只在 `kind=video` 且 `src` 存在时才有，路径没转义。

**修复路线**：

- 新增 `src/MediaProbe.cs`：优先 ffprobe，取不到就用 Media Foundation 属性；探测结果进 `WallpaperItem`，面板 facts 与日志都用它。
- 桌面：`MediaFailed` 时**自动重试一次 WebView2 页面**（就是开歌词时用的 `Lyrics.MediaPage`，不带歌词也能用）；WebView2 也失败再显示明确的错误卡（编码 + 建议），不要只留黑屏。
- 本地文件访问：先验证 Chromium 能不能从 `file://` 页面加载 `file://` 视频；不行就让边车加 `GET /v1/file?token=&path=`（Range 透传），页面和面板都走这个回环 URL。
- 面板预览：`<video preload="metadata" muted loop autoplay playsinline>`，`error` 时回退到缩略图 + 一行原因；路径用 `encodeURI`。
- 大文件：显示加载态；不要为了预览整段下载（`preload=metadata`）。
- 可选（要你拍板）：检测到不支持编码时，提供"用 ffmpeg 转成 H.264"按钮（耗时/占磁盘），还是只提示换文件。

**验收**：编码矩阵（H.264 8-bit / HEVC / VP9 WebM / AV1 / 10-bit、中文与空格路径、193.5 MB 的 WE 视频、文件缺失）逐项跑：能播的桌面与预览都能播；不能播的有明确原因，不出现纯黑；日志有 `video: probe … codec=…` 与 `video: failed … hresult=…`。

### 6.6 让 AI 动画贴合这首歌的情绪与曲意（M29）

**为什么现在的动画"不像这首歌"**（读代码得到的证据）：

- `core/llm.mjs` 的 `SYSTEM`（22–36）整段是技术契约（输出格式、`penguinLyric`、ack、透明背景……），关于"内容"只有末尾一句"慢歌不能一直闪，快歌不能糊"。模型拿到的是一份"怎么写"的说明书，**没有一句"先判断这首歌是什么情绪"**。
- `buildMessages`（98–131）只喂 `歌名 - 歌手` + 歌词文档（≤120 行）+ 参考脚本 + 一句 `hint`。**没有时长、没有专辑、没有任何声音特征**，也没有"歌词在讲什么"的分析步骤；模型一边读词一边直接写代码，结果就是通用款（大字 + 渐变 + 随机粒子），换首歌几乎一样。
- `checkScript`（62–75）只查语法和四个标记，**无法判断"配不配"**；`GenerateLyricAnimation`（`src/MainWindow.cs` 1821）也只发 `song.name`/`song.singer`，而面板里的曲目对象其实还有 `album`、`durationMs`（`ui/app.js` 891/962/1702）。
- 还有一个细节会打架：`SYSTEM` 第 27 行写死了"内核每 25 Hz 报时间"，`clock_hz` 改成 30 之后提示词就和内核不一致（§6.1 外置时要改成从参数生成）。

**思路：先"听懂"，再"画"**——两段式生成，中间产物是一份**情绪画像**（可缓存、可显示、可手改）。

1. **补齐输入（让模型有判断依据）**
   - 元信息：歌名 / 歌手 / 专辑 / 时长（时长决定"配几个起伏"）。
   - 歌词 + 段落：用行时间切段——相邻行间隔 > 2.5 s 视为段落断开，再叠音频摘要标出主歌/副歌/桥/尾奏，给模型"段落表"而不是平铺 120 行。
   - 声音特征（都用 M22 已有的数据，不新增分析）：BPM = `beat` 间隔中位数换算；`节拍密度` = 每分钟 beat 数；`亮度` ≈ 8 段里高频 3 段的能量占比；`低频重心` ≈ 低 2 段占比；`动态范围` = 全曲能量 95 分位减 10 分位；能量包络按 2 Hz 从 `frames` 采样约 100 点。折算成两个 0–1 坐标：`arousal`（唤醒度 ≈ BPM + 能量 + 节拍密度）、`valence`（明暗倾向 ≈ 亮度 + 高频占比，偏暖/偏冷只是提示，不硬下结论）。**没有 ffmpeg 就明说"这次没有音频数据"**，不要让它假装听见节拍。
2. **Pass 1：只输出情绪画像（JSON，≤600 token）**
   ```json
   {"label":"燃","labelEn":"driving","valence":0.62,"arousal":0.88,"bpm":132,
    "palette":["#0b1d3a","#3fa9f5","#ffd166"],
    "motifs":[{"keyword":"海阔天空","visual":"横向速度线 + 云层推进"}],
    "sections":[{"from":0,"to":42,"intensity":0.35,"label":"主歌"},
                {"from":42,"to":128,"intensity":0.95,"label":"副歌"}],
    "avoid":["满屏随机粒子","彩虹渐变"]}
   ```
   校验：JSON 能解析、`label`/`palette(3 色)`/`sections` 齐、数值 0–1 且 `from<to`；不合格就**直接退启发式**（BPM/能量算 `arousal`、默认三色），不重试烧 token。
3. **Pass 2：带着画像写渲染器**——画像 JSON 原样放进 user message，写成"已确认的情绪设定，必须遵守"，并要求：
   - 色彩只用 `palette`，主色 + 一个强调色，禁止彩虹渐变；
   - 运动幅度/速度跟 `arousal` 走，慢歌留白、快歌敢快，用词时间（`words[]`）做脉冲而不是整行闪；
   - 按 `sections` 的 `intensity` 分段加强度（副歌最亮、主歌收敛、尾奏淡出），段落切换点对得上 `doc.lines[].start`；
   - **曲意**：从 `motifs` 里挑 2–3 个词做视觉母题（"雨"→下落粒子、"奔跑"→横向速度线、"转身"→画面左推），别只按情绪套模板；
   - 规避 `avoid` 里列出的俗套。
   - 脚本首行写 `// MOOD: 燃 · 132 BPM · 副歌加强`，内核存进 `@penguin-layer` 头，动画库列表直接可见。
4. **缓存与手改**
   - 画像落进 `library.json` 条目的 `mood` + `moodAt`（§4.3）；同一首歌**再生成默认复用**画像（"重新分析情绪"按钮才重跑 Pass 1），换模型只重跑 Pass 2。
   - 面板动画库里 `mood.label` 做成可点的小徽标：改标签/主色/强度只重跑 Pass 2，几秒钟出结果，不用整段重来。
   - `mood` 也进匹配：没有专属动画、要用默认动画时，`M23`（分析驱动自动风格）直接拿它挑模板强度。
5. **提示词里的"情绪 → 视觉"对照表**（写进 `assets/prompts/lyric-animation.md`，六行就够）：

   | 情绪 | 色温/主色 | 运动幅度 | 速度曲线 | 排版 | 粒子密度 |
   | --- | --- | --- | --- | --- | --- |
   | 悲 | 冷、低饱和青灰 | 小、缓慢下沉 | 长缓动，无回弹 | 细字、行距大 | 稀疏、慢 |
   | 静 | 单色 + 一点点暖 | 呼吸级 | 正弦呼吸 | 居中、字小 | 几乎没有 |
   | 甜 | 暖粉/奶油 | 中、弹性 | 轻回弹 | 圆润、手写感 | 中、向上飘 |
   | 怅 | 灰蓝 + 一点琥珀 | 中、飘移 | 飘忽不齐 | 斜排、逐字淡入 | 细尘 |
   | 燃 | 高对比冷底 + 亮橙 | 大、爆发 | 快打 + 顿帧 | 粗黑、超大 | 爆发式、横向速度线 |
   | 躁 | 高饱和对撞色 | 大、抖动 | 硬切、抖动 | 错位排版 | 密集噪点 |

   表只是"下限提示"，最终以 `palette`/`sections`/`motifs` 为准；提示词里明确写"照契约写代码，不要复述情绪分析"。

**降级**：没有音频 → 只靠歌词，`valence/arousal` 由 Pass 1 自己估（提示词要求"没有数据时按歌词判断并写明依据"）；Pass 1 失败 → 启发式；`llm_mood_pass=0` → 回到单段生成（M24 的行为）。

**成本**：Pass 1 限 `max_tokens=600`，约为写脚本那次的 5–10%；面板显示两次调用的 token 合计与耗时。画像缓存后，同一首歌反复生成不重复付费。

**验收**：
- 自动（假模型）：Pass 1 的 JSON 有 `palette`/`sections`/`motifs` 时，Pass 2 的 user message 必须包含这三样和 `label`；坏 JSON（缺 `sections`）走启发式且日志 `mood: fallback heuristic`；`llm_mood_pass=0` 时只发一次请求。
- 半自动：两首情绪相反的 fixture（"悲"慢歌 60 BPM 低能量 / "燃"快歌 140 BPM 高能量），断言 `arousal` 差值 > 0.4、`palette` 色相差异 > 60°，生成的脚本里能正则找到至少一个 palette 色值和 `sections` 里的强度数字。
- 真程序（人眼 + 截图）：同一首歌，主歌与副歌各截一张，**副歌的画面强度必须明显更高**（沿用像素均值/方差比较）；同一首"悲"歌与一首"燃"歌各生成一版，两张截图的色相分布必须不同（直方图距离阈值）。
- 主观记录：挑 5 首风格不同的歌各生成一版，在 `PLAN.md` 里记"像 / 不像 + 一句原因"，作为提示词下一轮迭代的依据。

**回滚**：`llm_mood_pass=0`（单段）、`llm_prompt=animation-v1`（旧提示词）；`mood` 只是库条目里的字段，删掉不影响播放。

**文件**：☆`core/mood.mjs`（画像提示词 + 校验 + 启发式），★`core/llm.mjs`、`core/api.mjs`（`/v1/llm/mood`）、`core/test/llm.test.mjs`、`src/MainWindow.cs`（两段调用与状态）、`src/LyricLibrary.cs`（`mood` 字段）、`ui/app.js`（画像徽标 + 手改 + "重新分析"）、`assets/prompts/lyric-animation.md`（对照表与 Pass 2 规则）。

---

## 7. 里程碑（沿用 M 编号，一次一个模块、单独 commit、单独验收）

| # | 模块 | 工期 | 依赖 | 一句话产出 | 回滚 |
| --- | --- | --- | --- | --- | --- |
| M15.5 | 环境整理 | 0.5 天 | — | 源码克隆可用、`build.cmd` 部署路径不再写死 `E:\`、测试基线与假接口骨架就位 | 无代码风险 |
| M16 | AI 服务商 / 模型 / 密钥 | 2 天 | M15.5 | 面板能选服务商与模型、刷新模型列表、测试连接；密钥 DPAPI 加密落盘；旧 ini key 自动迁移 | 删新文件，并从 `data\penguin-wall.ini.bak-*` 恢复旧 key |
| M17 | 动画库内核 + 按歌匹配 | 2 天 | —（可和 M16 并行） | `library.json`、命名规则、解析优先级、切歌只换不重建；`--library-selftest` | `lyric_library=0` 回全局一份 |
| M18 | 面板动画库视图 | 2 天 | M17 | 列表 / 搜索 / 当前匹配 / 绑定 / 默认 / 改名 / 移除 / 导入 / 打开文件夹 | 只动 `ui/`，删视图即回 |
| M19 | AI 按歌生成入库 | 1 天 | M16 M17 | 生成文件按歌名命名、自动绑定、只在同歌时应用、同内容去重 | 生成仍落文件，可不绑定 |
| M20 | 预览图与维护（可选） | 1 天 | M18 | 沙盒截图缩略图、索引自愈、导出/导入 | 纯增量 |
| M21 | 节拍层（音频反应第一步） | 0.5–1 天 | — | 词时间驱动的脉冲/呼吸，所有渲染器默认可读，没有 ffmpeg 也能动 | 只动渲染器，改回即回 |
| M22 | 音频分析 + 时钟同频分发 | 2–3 天 | M21 | 边车 ffmpeg 分析、`audio_analysis` 缓存、`penguin-clock` 带 bands/energy/beat | 设置开关 / `--no-audio` |
| M23 | 分析驱动自动风格（可选） | 1 天 | M22 M17 | BPM/能量 → 没专属动画时的默认模板/强度 | 纯增量 |
| M24 | AI 提示词外置 + 重试 | 1 天 | M22（音频摘要可选） | `assets/prompts/lyric-animation.md`、音频摘要、性能预算、失败重试一次、`llm_prompt` 切版本 | `llm_prompt=animation-v1` → 内置常量 |
| M25 | 下发频率 + 播放条 | 1.5–2 天 | M22（`fps` 跟着 `clock_hz`） | `clock_hz` 默认 30、`music_tick_ms` 默认 250、rAF 插值、`transform` 进度条 | `clock_hz=25`、`music_tick_ms=1000` |
| M26 | 设置页 UI 重排 | 2 天 | — | 音源脚本两行卡片、右侧 key-value、状态徽标、层级/按钮/窄窗 | 只动 `ui/`，删改动即回 |
| M27 | 移除场景壁纸 | 0.5 天 | — | 跳过 `type=="scene"`/`scene.pkg`，UI 去筛选，当前场景自动回退 | 恢复扫描分支（枚举未删） |
| M28 | 视频壁纸可播放 | 2–3 天 | M15.5（ffprobe） | `MediaProbe`、失败可读、WebView2 兜底、`/v1/file`、面板 `error` 处理 | 探测与兜底各自独立，可按需关 |
| M29 | 情绪画像 + 两段式生成 | 2–3 天 | M24 M22 M17 | Pass 1 出情绪画像（JSON，进 `library.json`）、Pass 2 带画像写渲染器；段落强度、歌词母题、主色可手改 | `llm_mood_pass=0` 回单段；`llm_prompt=animation-v1` 回旧提示词 |

**合计约 20–24 天**（M20、M23 可选；只做必做项约 19–22 天）。

**只开一条线时的顺序建议**：M15.5 → M27（半天止损，先让库里少一堆废卡片）→ M28（先拿到 `video: failed … hresult=` 的证据再改）→ M21（半天级，先让桌面有节奏感）→ M17（它单独就能解决"所有歌一个动画"）→ M16 → M18 → M19 → M22 → M24 → M29（"像不像这首歌"这条主线：M24 把提示词外置，M29 才好在上面加两段式）→ M25 → M26 → M20/M23。M26 也可以提前插在 M18 之前一起做（同样动 `ui/`，省一轮样式返工）。

**互斥提醒**：同一时间只开一条动同一批文件的线——`MainWindow.cs`（M16 / M19 / M22 / M25 / M29）、`core/llm.mjs`（M24 / M29）、`ui/app.js` + `ui/style.css`（M18 / M26 / M27 / M29）；M22 与 M25 都改 `Music.cs`/`Sources.cs`，建议连着做一个人收尾。

> M21–M23 详见 §5，M24–M29 详见 §6；这里只列编号、工期与回滚。

每个模块的详细内容：

### M15.5 · 环境整理（先做，别带着旧路径开工）

- 源码：`git clone https://gitee.com/lzjisyyds/penguin-wall.git`（本机部署副本 `D:\penguin-wall-2` 没有 `.git`，不能在里面改）。
- `build.cmd` 里的 `set DEPLOY=E:\penguin-wall2` 在这台机器上会失败（**E: 盘不存在**）。改成：

  ```bat
  if not defined PENGUIN_DEPLOY set PENGUIN_DEPLOY=D:\penguin-wall-2
  set DEPLOY=%PENGUIN_DEPLOY%
  ```

  并在 README 里写一句。
- 测试目录：`E:\tools\media-test` 也不在了，新 harness 统一放 `D:\tools\media-test\m16…`（或 env `MEDIA_TEST`）。
- 基线确认：`node --test core/test/`（27/27）、`build.cmd` 产出 `bin\penguin-wall.exe`、真程序起得来。

### M16 · AI 服务商 / 模型 / 密钥

**文件**：☆`src/LlmConfig.cs`、☆`src/SecretVault.cs`、☆`assets/llm-providers.json`；★`src/MainWindow.cs`、`src/Settings.cs`（`Remove`）、`src/Core.cs`（`/v1/llm/models`、`/v1/llm/test` 的包装）、`core/llm.mjs`、`core/api.mjs`、`core/test/llm.test.mjs`、`ui/app.js`、`ui/style.css`、`build.cmd`、`README.md`、`.gitignore`。

**要点**：

- 预设目录 + 用户档案分离；密钥独立文件、DPAPI。
- `keyRequired:false` 允许空 key。
- `/models` 失败只降级到预设，不阻断。
- 迁移：ini `llm_key` → 密钥库，然后删 ini 键。
- 面板若干新命令与草稿字段。

**验收**：§3.7（单测 + 假接口面板驱动 + 日志无 key + 重启保留）。

**回滚**：保留"没有 `llm.json` 就读 ini 老键"的读取分支一个版本；真要回到旧版，删 `data\llm.json` + `llm-keys.dat`，再从 `data\penguin-wall.ini.bak-*` 恢复 key（迁移时自动留的备份）。

### M17 · 动画库内核 + 按歌匹配

**文件**：☆`src/LyricLibrary.cs`、☆`src/SongKey.cs`（把 `TitleKey`/`TrackKey` 从 `MainWindow` 抽出来，`SameSong` 改成调用它，行为不变）；★`src/Engine.cs`（`SelectLyricLayer` + `_appliedLayer`）、`src/MainWindow.cs`（`PlayTrack` 钩子、`LyricPayload` 扩展、`--library-selftest`）、`src/Lyrics.cs`（相对路径与库目录）、`src/Options.cs`、`README.md`。

**要点**：

- 解析优先级、只在变化时重建、日志带 `matchedBy`。
- 命名/去重/头部注释。
- 迁移旧 `lyric_layer` 成默认条目。
- `lyric_library=0` 回滚开关。

**验收**：§4.10 的 1–2 条（自测 + 真程序双动画切歌 + 截图 + 日志）。

### M18 · 面板动画库视图

**文件**：`ui/index.html`（左栏入口）、`ui/app.js`（`VIEW_META` + 视图渲染 + 命令）、`ui/style.css`、`src/MainWindow.cs`（十条命令与状态推送）。

**要点**：

- 列表/搜索/筛选、当前匹配方式、绑定到正在播放、设为默认、改名、移到 `removed`、导入、打开文件夹、整理索引。
- 操作全部"文件优先"：改名是 `File.Move`，删除是移动，不删用户内容。
- 正在播放页显示"这首歌的动画：…（按歌名匹配）"，并给一个"为这首歌生成"的入口。

**验收**：面板驱动 20+ 断言 + 3 张截图（列表、绑定成功、默认动画）。

### M19 · AI 按歌生成入库

**文件**：`src/MainWindow.cs`（生成/回调重写）、`src/LyricLibrary.cs`（入库 API）、`core/llm.mjs`（提示词补歌手/来源；可选把"文件名/头部注释"写进系统提示，让模型自己写注释）、`core/test/llm.test.mjs`。

**要点**：§4.6 全部；同内容去重；不在同歌时不打断播放。

**验收**：假模型两首歌两份脚本 → 文件名/绑定/切歌注入全对；401 不落文件。

### M20 · 预览图与维护（可选）

**文件**：`src/LyricLibrary.cs`（缩略图路径）、新 `src/LayerPreview.cs`（隐藏 WebView2 + `docs/samples/lyric-sandbox.html?layer=…` + CDP 截图，复刻 M0 的 `probe-page` 思路）、`ui/app.js`（列表里显示图）、`src/MainWindow.cs`。

**要点**：不借用桌面表面（切走会闪），单独一个不可见页面按需渲染；图存 `lyric\thumbs\<id>.png`，按 `sha256` 失效；失败就显示占位，不阻塞列表。

---

## 8. 文件与配置一览

| 类别 | 新增 | 修改 |
| --- | --- | --- |
| 内核 | `src/LlmConfig.cs`、`src/SecretVault.cs`、`src/LyricLibrary.cs`、`src/SongKey.cs`、`src/Audio.cs`(M22)、`src/LayerPreview.cs`(M20)、`src/MediaProbe.cs`(M28) | `src/MainWindow.cs`、`src/Engine.cs`、`src/Lyrics.cs`、`src/Settings.cs`、`src/Core.cs`、`src/Options.cs`（调试开关、`clock_hz`/`music_tick_ms`/`llm_prompt`/`llm_mood_pass`）、`src/Sources.cs`（`SetClock` 门 + 音频字段 + 视频兜底/`SceneSource` 下线）、`src/Surface.cs`、`src/Music.cs`（定时器间隔 = `1000/clock_hz`）、`src/Library.cs`（跳过场景扫描） |
| 边车 | `core/audio.mjs`、`core/test/audio.test.mjs`、`core/mood.mjs`(M29) | `core/llm.mjs`（提示词外置 + 重试 + 音频摘要 + 情绪画像）、`core/api.mjs`（`/v1/llm/models`、`/v1/llm/test`、`/v1/llm/mood`、`/v1/file`）、`core/index.mjs`、`core/store.mjs`、`core/test/llm.test.mjs` |
| 面板 | — | `ui/app.js`（设置开关、音乐页状态、动画库视图、`updateProgress` 插值 + `transform`、`updateStage` 视频 `error`、去 `scene`）、`ui/index.html`、`ui/style.css` |
| 资源 | `assets/llm-providers.json`、`assets/prompts/lyric-animation.md`(M24) | `assets/lyric/lyric-layer.js`（头部注释 + 音频映射）、`layer-template.js` |
| 构建 | — | `build.cmd`（DEPLOY 可覆盖、`System.Security.dll` 引用、拷 `assets\prompts\`） |
| 数据 | `data\llm.json`、`data\llm-keys.dat`、`lyric\library.json`、`lyric\thumbs\`、`lyric\removed\`、`data\core.db` 的 `audio_analysis` 表 | `.gitignore` 加 `data/` |
| 文档 | 本文档 | `README.md`（壁纸类型表去场景、提示词版本说明）、`docs/lyric-renderer-guide.md`、`docs/wallpaper-guide.md`（`enableAudio`、视频编码支持）、`PLAN.md`（M16–M29 行与证据） |

**代码风格约束（很容易踩）**：`build.cmd` 用的是 .NET Framework 自带的 `csc` 14.8，**只支持 C# 5**。新代码不要用字符串插值 `$"…"`、空条件运算符 `?.`、表达式体成员、`out var` 内联声明、元组、`using` 声明、`raw[6..]` 这类语法；JSON 用已引用的 `System.Web.Script.Serialization.JavaScriptSerializer`（`src/Core.cs` 就是这么用的），不要引入 Newtonsoft。

**ini 键兼容表**

| 键 | 处理 |
| --- | --- |
| `llm_base` / `llm_model` / `llm_hint` / `llm_tokens` / `llm_temperature100` / `llm_timeout` | 保留；首次迁移进 `llm.json` 后仍继续读作兜底（一个版本后删除读取分支） |
| `llm_key` | 迁移进 DPAPI 密钥库后**从 ini 删除** |
| `lyric_layer` | 保留，语义变成"当前生效的渲染器"（库选择结果），供老版本读取与调试 |
| `lyric_library` | 新增，默认 `1`；`0` = 关闭按歌匹配，回全局一份 |
| `audio_reactive` | 新增，默认 `1`；`0` = 不分析、不发音频字段（节拍层也一起关） |
| `audio_analyse_limit` | 新增，默认 `480`（秒）；`0` = 整首 |
| `clock_hz` | 新增，默认 `30`（可选 25/30/50/60）；时钟与音频帧率同源，`25` 即旧行为 |
| `music_tick_ms` | 新增，默认 `250`（4 Hz）；`1000` 即旧行为，面板播放条靠页面插值补帧 |
| `llm_prompt` | 新增，默认 `animation-v2`；`animation-v1` = 回内置常量提示词，提示词文件坏了也不影响生成 |
| `llm_mood_pass` | 新增，默认 `1`：先跑一次"情绪画像"再写渲染器，多花一次请求换来更贴合（§6.6）；`0` = 单段生成，回到老行为 |
| `lyrics` | 不变 |

---

## 9. 关键伪代码

```csharp
// src/LyricLibrary.cs
public string Resolve(Dictionary<string, object> track, out string matchedBy)
{
    matchedBy = "builtin";
    if (track == null) return null;

    string trackKey = SongKey.TrackKey(track);              // "wy:347230"
    Entry exact = FindByTrackKey(trackKey);
    if (exact != null && Exists(exact)) { matchedBy = "bound"; return PathOf(exact); }

    string titleKey = SongKey.TitleKey(Str(track, "name"));
    Entry byTitle = FindByTitleKey(titleKey);               // updatedAt 最新
    if (byTitle != null && Exists(byTitle)) { matchedBy = "title"; return PathOf(byTitle); }

    Entry def = Entry(_index.defaultId);
    if (def != null && Exists(def)) { matchedBy = "default"; return PathOf(def); }
    return null;                                            // null = 内置
}
```

```csharp
// src/SecretVault.cs（注意：csc 14.8 只到 C# 5，不能用 raw[6..]、?.、$"…"）
static readonly byte[] Entropy = Encoding.UTF8.GetBytes("penguin-wall/llm-keys/v1");
private readonly JavaScriptSerializer _json = new JavaScriptSerializer();

public Dictionary<string, string> Load()
{
    try {
        byte[] raw = File.ReadAllBytes(_file);
        if (raw.Length < 6 || Encoding.ASCII.GetString(raw, 0, 6) != "PWKEY1")
            return new Dictionary<string, string>();
        byte[] body = new byte[raw.Length - 6];
        Array.Copy(raw, 6, body, 0, body.Length);
        byte[] plain = ProtectedData.Unprotect(body, Entropy, DataProtectionScope.CurrentUser);
        return _json.Deserialize<Dictionary<string, string>>(Encoding.UTF8.GetString(plain))
               ?? new Dictionary<string, string>();
    } catch (Exception ex) {
        Log.Write("secrets: cannot unlock (different Windows account?): " + ex.GetType().Name);
        return new Dictionary<string, string>();
    }
}

public void Save()   // tmp + File.Replace，文件属性设 Hidden
```

```js
// core/llm.mjs
export function modelsUrlOf(base) {
  return endpointOf(base).replace(/\/chat\/completions$/i, '/models');
}
// generate(): const needKey = request.keyRequired !== false;
// if (needKey && !key) throw ...; headers 不带 authorization when !needKey
```

```js
// core/mood.mjs —— 画像不合格就退启发式，不重试烧 token
export function readMood(text, feature) {
  let mood = null;
  try { mood = JSON.parse(stripFences(text)); } catch (error) { mood = null; }
  const ok = mood && typeof mood.label === 'string'
    && Array.isArray(mood.palette) && mood.palette.length >= 3
    && Array.isArray(mood.sections) && mood.sections.length > 0;
  if (!ok) return { mood: heuristicMood(feature), fellBack: true };   // 日志 mood: fallback heuristic
  return { mood, fellBack: false };
}
// heuristicMood(feature): arousal = 0.5*bpm/180 + 0.35*energy/255 + 0.15*beatPerSec/4
//                          valence 缺省 0.5，palette 用「冷底 + 亮强调 + 中性」三色
```

```csharp
// src/Music.cs —— 定时器间隔跟 clock_hz 走（C# 5：没有 ?.、没有 $"…"）
int hz = config.GetInt("clock_hz", 30);                // 25 / 30 / 50 / 60
_timer.Interval = TimeSpan.FromMilliseconds(1000.0 / hz);   // 现在是写死的 40

// src/Sources.cs SetClock 的门（现在是 if (!_lyrics || !_lyricReady) return;）
bool lyricsOn = _lyrics && _lyricReady;
if (!lyricsOn && !_audioSubscribed) return;            // 网页壁纸 enableAudio() 后才置真
```

```js
// ui/app.js —— tick 只给基准，位置在 rAF 里插值；进度条只改 transform
onMusicTick(t) { base = t.positionMs; baseAt = performance.now(); playing = t.playing; }
function loop(now) {
  var pos = playing ? base + (now - baseAt) : base;    // 暂停/seek 由内核下发新基准直接吸附
  fill.style.transform = 'scaleX(' + (pos / total) + ')';   // .bar-fill { transform-origin: left }
  requestAnimationFrame(loop);
}
```

```csharp
// src/Sources.cs VideoWallpaper：失败一次转 WebView2，再失败出错误卡（伪）
void OnMediaFailed(Exception ex) {
    Log.Write("video: failed file=" + _file + " hresult=" + HResultOf(ex));
    if (!_triedWebView2) { _triedWebView2 = true; ShowMediaPage(_file); return; }
    ShowErrorCard(_probe.Codec, ex);                   // 显示编码 + 一句话建议，不留黑屏
}
```

---

## 10. 风险与对策

| 风险 | 影响 | 对策 |
| --- | --- | --- |
| 密钥跟 Windows 账号绑定，换机/重装解不开 | 用户要重输 key | 文档写明；面板提示"需要重新输入"；不静默删配置 |
| DPAPI 在极少数环境不可用 | 保存失败 | 捕获异常 → 提示"密钥没能保存（本次仍可用）"，不崩；不做明文兜底 |
| `/models` 各家返回格式不一 / 需要特殊 header | 列表刷新失败 | 兼容 `data[].id` 与 `models[].name`；失败只用预设并显示原因，不挡生成 |
| 本地模型（Ollama）不需要 key | 现在直接拒绝 | `keyRequired:false` 分支 + 测试用例 |
| 切歌重载页面闪一下 | 观感 | 只在渲染器变化时重载；后续 `penguin.lyric/2` host 方案；文档写明"换歌可能闪 0.2 s" |
| 同名不同版本共用动画 | 效果不完全匹配 | `trackKeys` 优先；面板显示匹配方式；可手动绑定/解绑 |
| 文件名非法字符 / 超长 / 重名 | 写文件失败 | `FileNameFor` 规则 + 去重 + 失败提示不落库 |
| `library.json` 损坏 | 库丢失 | 临时文件+替换、`.bak`、从 `lyric\*.js` 头部重建 |
| 用户手动删文件 | 白屏风险 | 每次解析都 `File.Exists`；缺失回退并记日志 |
| 模型返回重复内容 | 库膨胀 | `sha256` 去重复用条目 |
| 生成期间切歌 | 状态错乱 | 请求前快照歌曲；回来只在同曲时应用 |
| 连按"下一首"快速切歌 | 多次 `ApplyAll` 排队、页面连续重载 | UI 线程上以「当前曲 key + 目标渲染器」去重：已经有一次切换在途时只记目标，重载完成后再比较一次；同一渲染器直接 `kept` |
| 面板重渲染冲掉输入 | 配置难填 | 沿用 `llmDraft` + 焦点/光标还原；服务商/模型用 select，减少手输 |
| 提示词文件被改坏 / 缺字段 | 生成质量下滑或失败 | 读失败回落内置常量；`llm_prompt` 一键切回 `animation-v1`；版本号写进库条目，出问题能定位是哪版提示词 |
| 提示词重试烧 token | 成本翻倍 | 最多重试一次；只在"语法错/缺标记"时重试；日志记 `llm: retry 1/1 (syntax)` |
| 时钟提到 30/60 Hz | 耗电、多屏更明显 | 默认 30，可调回 25；只在播放时发；音频字段仅在订阅后附加；多屏实测 CPU |
| 播放条插值在 seek/暂停后回跳 | 手感更糟 | 收到非 `playing` 或位置跳变 > 1 s 时直接吸附、不插值；拖动期间停发 tick |
| 设置页重排碰坏命令 | 功能回归 | 只改 DOM 结构与样式，命令名/id 不变；面板驱动脚本断言全部保留；改完跑一遍 m6/m10/m11/m13/m15 |
| 移除场景后用户仍有场景壁纸 | "我的壁纸不见了" | 启动时提示已切换、日志留证据；README 写明原因；枚举保留一个版本做反序列化兼容 |
| 视频兜底走 WebView2 | 多一个隐藏页面、内存上升 | 只在 `MediaFailed` 后创建一次，成功后不再重建；两条路都失败才出错误卡 |
| 复制/挪动视频文件后路径失效 | 黑屏 | 探测失败时明确"文件不存在"；面板给"重新选择文件"入口 |
| 模型把"情绪"猜错（歌曲名/歌词会误导，反讽、外文歌更明显） | 画面越走越偏 | 画像显示在面板上、可手改标签/主色后只重跑 Pass 2；`avoid` 列表防俗套；主观记录 5 首做迭代依据 |
| 两段式多一次请求，等待变长 | 点一下要等更久 | Pass 1 限 600 token、进度显示"分析情绪 → 写动画"两段；画像已缓存时只剩一段；`llm_mood_pass=0` 可关 |
| 音频特征（亮度）推不出"大调/小调" | `valence` 不准 | 只当提示不当结论，最终由模型读词判断；`valence` 只影响色温倾向，不影响结构 |
| 提示词里的 `25 Hz` 与内核 `clock_hz` 不一致 | 渲染器对自己收到的频率误判 | 提示词外置后由内核注入实际 `clock_hz`（§6.1），不再写死数字 |

---

## 11. 测试矩阵

| 层 | 工具 | 覆盖 |
| --- | --- | --- |
| 边车单测 | `node --test core/test/` | `modelsUrlOf`、`/models` 两种返回、空 key 不发 Authorization、401/404/429 文案、原有生成用例回归 |
| 内核逻辑 | `--library-selftest <folder> <track.json>` | 绑定/歌名/默认/内置/缺失/命名去重 6–8 组 |
| 密钥 | 面板驱动 + 文件检查 | `llm-keys.dat` 无明文、ini 无 `llm_key`、重启保留、换账号解密失败提示（手动一次） |
| 音频分析 | `node --test core/test/audio.test.mjs` | 合成点击轨的峰值帧位置、8 段范围、缓存复用、ffmpeg 缺失报错 |
| 音频分发 | 真程序 + 截图/日志 | 30 Hz 帧数、seek 后 `audioIndex`、暂停冻结、`audioPending` 降级、像素随能量变化 |
| 提示词（M24） | `node --test core/test/llm.test.mjs` + 假模型 | 提示词含音频字段说明/降级/性能预算/输出格式；一次语法错触发重试并落盘；无音频时脚本仍有画面；`llm_prompt=animation-v1` 回内置 |
| 频率与播放条（M25） | 真程序 + 日志 + 截图 | 10 s 内 `musicTick` ≈ 40；进度条与真实位置误差 < 50 ms；拖动/暂停不回跳；进度条改 `transform` 后无重排（DevTools Performance 一帧 < 2 ms）；30/60 Hz 各跑一次 |
| 设置页 UI（M26） | 两张截图 + 手动键盘 | 1360×860 与 1080×680；3 个脚本含超长名/6 平台不溢出；Tab 顺序；`—` 空值全部有解释；移除是 danger 且有确认说明 |
| 场景移除（M27） | fixture 文件夹 | 同时含 `scene`/`video`/`web` 时日志 `0 scene preview(s)`、列表无场景卡；当前壁纸是场景时启动自动回退并留日志 |
| 视频播放（M28） | 编码矩阵 + 真程序 | H.264 8-bit / HEVC / VP9 WebM / AV1 / 10-bit、中文与空格路径、193.5 MB、文件缺失：能播的桌面与面板都能播，不能播的有 `video: probe … codec=` / `video: failed … hresult=` 且不出现纯黑 |
| 情绪匹配（M29） | 假模型 + 假音频 + 截图比色 | Pass 1 坏 JSON 走启发式、`palette/sections/motifs` 进 Pass 2；悲/燃两首 `arousal` 差 > 0.4、色相差 > 60°；主歌 vs 副歌截图强度明显不同；`llm_mood_pass=0` 只发一次请求 |
| 真程序 | 假 OpenAI 服务 + 面板驱动（`D:\tools\media-test\mNN`） | 选模型/测试连接/生成应用/两首歌两动画/绑定/默认/删除回退/切歌不重载 |
| 回归 | m6/m10/m11/m13/m15 那几份 harness | 歌词开关、渲染器切换、AI 生成、音乐页 AI 按钮（没 key 时不联网、不冲掉 hint） |

每模块提交前固定三件套：`node --test core/test/` 全绿、`build.cmd` 成功、真程序连续放 10 分钟无崩溃。

---

## 12. 文档更新清单（代码落地时同步）

- `README.md`
  - "让大模型写一版动画"整段重写：服务商/模型/密钥位置（`data\llm.json` + DPAPI，不再 ini 明文）、本地模型可留空 key。
  - "换歌词动画"改成"歌词动画库"：按歌匹配规则、命名规则、绑定/默认/删除（移到 `removed\`）。
  - ini 参数表增加 `lyric_library`，删除 `llm_key` 的说明。
  - 新增"壁纸跟着音乐动"：默认行为、设置开关、没有 ffmpeg 时退节拍层、`--no-audio`；ini 增加 `audio_reactive`、`audio_analyse_limit`。
  - 新增"AI 提示词可以换"：`assets/prompts/lyric-animation.md` 的结构与改法、`llm_prompt` 切回内置版本（§6.1）。
  - 新增"AI 为什么会先分析情绪"：两段式生成多一次请求的代价、画像会存进库、`llm_mood_pass=0` 可关（§6.6）。
  - 手感与设置：ini 增加 `clock_hz`、`music_tick_ms`，说明"默认 30 Hz / 4 Hz + 页面插值"，以及觉得吃电就调回 `25` / `1000`（§6.2、§6.3）。
  - 壁纸类型表删掉场景行，并写明原因（`.pkg` 只能拿预览图，预览不可靠，已不再扫描）；启动时若当前壁纸是场景会自动切换（§6.4）。
  - 新增"视频壁纸支持哪些编码"：8-bit H.264 稳，HEVC/AV1/10-bit 视机器而定；失败时面板与日志会给出编码和原因（§6.5）。
- `docs/lyric-renderer-guide.md`：新增一节"动画文件放在哪、怎么命名、怎么绑定到一首歌、头部注释格式"，以及"同名/多版本"的解释；再补"`penguin-clock` 的可选音频字段（`bands/energy/beat/audioIndex`）"和"没有音频时用语时间做节拍"；加"提示词怎么写、`// STYLE:` 与 `// MOOD:` 首行的意义"、"情绪画像的字段（`palette`/`sections`/`motifs`）怎么用在渲染器里"。
- `docs/wallpaper-guide.md`：网页壁纸怎么 `window.penguin.enableAudio()`、读 `window.penguin.audio`、监听 `penguin:audio`；时钟字段的 `fps`/`clockHz` 不要自己猜。
- `PLAN.md`：加 M16–M29 行（状态、文件、证据、回滚），保留"一次一个模块"的规矩。
- 本文档随实现进展更新"进度表"（建议直接在本文末尾加一张和 `PLAN.md` 同形的表）。

---

## 13. 第 0 步的具体命令（本机）

```bat
git clone https://gitee.com/lzjisyyds/penguin-wall.git D:\penguin-wall-src
cd /d D:\penguin-wall-src
node --test core/test/            :: 期望 27/27
:: 改 build.cmd：PENGUIN_DEPLOY 可覆盖，默认 D:\penguin-wall-2
build.cmd
```

> 注意：`build.cmd` 现在写死 `E:\penguin-wall2`，而本机没有 E 盘（2026-11-16 实测）；部署副本在 `D:\penguin-wall-2`，并且当前 `penguin-wall.ini` 里只有窗口尺寸与 `lyrics=0`，没有 `llm_*` 键、也没有 `lyric\` 目录——也就是说**这次升级的迁移路径对你这台机器是空跑**，但代码必须为老用户准备（PLAN 里 M13 生成的旧文件仍可能出现在已有用户的机器上）。

---

## 14. 需要你拍板的事

1. **密钥怎么存**：默认 DPAPI（跟 Windows 用户绑定，换机要重输，最省事也最安全）；还是你想要"能拷走"的主密码方案（要自己做加密界面）？
2. **同名不同版本怎么算**：同一首歌（如《晴天》和《晴天 (Live)》）按歌名归一化后共用一份动画（省事，但 Live 版也同一套）；还是只认"来源 + id"的精确绑定，歌名匹配只作为兜底提示？我倾向**精确绑定优先、歌名只做兜底**（§4.5 就是这个顺序）。
3. **没有专属动画的歌**：默认回退内置动画（不花钱），还是要一个"第一次播放时自动让模型生成一版"的开关（要花 token，需要每日上限）？
4. **视频编码不支持时怎么办（§6.5）**：只给明确报错 + 建议换文件（快、零风险）；还是加一个"用 ffmpeg 转成 H.264"的按钮（要等、占磁盘，193 MB 的 WE 视频转一遍大概几分钟）？我倾向**先只报错**，等编码矩阵跑完看清到底卡在哪几种再说。
5. **场景条目怎么处理（§6.4）**：扫描时跳过就行（旧 `library.json` 里的残留条目下次整理索引时清掉）；还是升级时主动把库里已存的场景条目一并删除？我倾向前者——不动用户文件，只是不再显示。
6. **情绪匹配要不要"两段式"（§6.6）**：先花一次请求分析情绪、再写动画（多花 5–10% token，等待多几秒，但贴合度和可控性明显更好）；还是一段式但把情绪判断硬塞进同一次提示（省一次请求，模型容易两头都做不好）？我推荐两段式，并默认开 `llm_mood_pass=1`。另外：情绪画像是"自动判断 + 你看一眼就能改"，还是你更希望每次生成前先让你挑情绪标签？

> 音频反应我先按"检测到 ffmpeg 就默认开、设置里可关、没有 ffmpeg 自动只走节拍层"设计（§5.1）；想默认关就改成 `audio_reactive=0`，实现上只是一个默认值。
