/* 让大模型写一版歌词渲染器。
 *
 * 一件事：把「这首歌的歌词文档 + 现在这份渲染器 + 用户的一句话要求」发给一个
 * OpenAI 兼容的 /chat/completions 接口，把回来的 JavaScript 去掉代码围栏、做一次
 * 语法检查，交回给内核保存并换上。没有流式，没有多轮，不存历史。
 *
 * 走边车的原因和搜索一样：页面在 file:// 上，直连模型接口要过 CORS 和 key 落在页面里
 * 两道坎；node 这边 fetch 一下最干净，key 也只在内核 -> 边车的回环请求里出现一次。
 */

import vm from 'node:vm';

/** 回一个整份渲染器的上限：再长多半是模型在复读，存下来也跑不动。 */
const MAX_SCRIPT_CHARS = 400000;
/** 发过去的歌词最多这么多行（长歌词只在开头有差别，够模型认风格）。 */
const MAX_LYRIC_LINES = 120;
/** 参考脚本最多这么多字符；超了就只发前一半并说明，别把上下文撑爆。 */
const MAX_REFERENCE_CHARS = 40000;

const ENDPOINT = '/chat/completions';

const SYSTEM = `你是「企鹅壁纸」的歌词动画渲染器作者。用户会给你一首歌、一份歌词文档（JSON）和一份可用的渲染器脚本作为参考。你的任务：写出一份新的渲染器脚本（纯 JavaScript），让这首歌词在 Windows 桌面上逐字、随拍、以好看的动画显示出来。

硬性约定（不遵守就画不出来）：
1. 只输出 JavaScript 代码本身：不要 markdown 围栏、不要解释、不要 import/require、不要外部依赖、不要任何网络请求或 fetch。
2. 脚本被直接注入壁纸页面执行（document / canvas / WebGL / CSS 都能用，没有模块包装）。画面铺满整个视口：window.innerWidth × window.innerHeight，devicePixelRatio 常见为 1 或 2，自己按它缩放。
3. 内核每 25 Hz 通过 window.postMessage({type:'penguin-clock', positionMs, playing}) 报时间；换歌或换歌词时 postMessage({type:'penguin-lyric', doc})。用 window.addEventListener('message', …) 收，判断 e.data.type。同时兼容裸事件：type 可能写在 e.data.type 上。
4. 歌词文档：doc 里 lines 是数组，每项 { text, start, end, translation, words:[{text,start,end}] }。start/end/words 的时间单位是秒；words 恒非空（逐行源会按字数合成）。播放位置 t 秒 = positionMs / 1000。当前行是 start <= t < end 的那一行；lines 为空表示清屏。
5. 每秒至少回一次 window.chrome.webview.postMessage({type:'penguin-ack', positionMs, seen: 已经画到第几行, version:'penguin.lyric/1'})，否则内核认为渲染器死了。
6. 必须暴露 window.penguinLyric = { setDoc(doc), setClock(positionMs, playing), position(), hasDoc() }；内核会直接调用它们（第一份歌词常常不经过 message），不能只靠 message。
7. 背景保持透明，让壁纸透出来；只画歌词。用 canvas 时 canvas.style.cssText = 'position:fixed;inset:0;pointer-events:none'。不要给 body 设不透明背景。
8. 用 requestAnimationFrame 画。两次 clock 之间自己按时间插值（把上次的 positionMs 加上经过的时间），不要用 performance.now() 当播放时间。
9. 不要假设只初始化一次：doc 会换歌、会给空文档、页面可能重载。所有状态都从 doc 和 clock 推出来。
10. 需要 CSS 就自己在脚本里插 <style>，不要依赖外部文件。

画质要求：满屏、清晰、有节奏感；逐字（用 words[]）而不是整行一起出现；换行时不能跳帧或漏行；慢歌不能一直闪，快歌不能糊。中文注释可以，代码要能独立运行。输出完整脚本，不要省略任何部分。`;

/**
 * 一个 OpenAI 兼容接口的地址：`https://api.deepseek.com`、`.../v1`、`.../v1/` 和
 * 完整写到 `/chat/completions` 的都认，统一成后者。
 */
export function endpointOf(base) {
  let url = String(base || '').trim();
  if (!url) throw new Error('没有填接口地址（面板：AI 写动画 → 接口地址）');
  if (!/^https?:\/\//i.test(url)) throw new Error('接口地址要以 http:// 或 https:// 开头：' + url);
  url = url.replace(/\/+$/, '');
  if (/\/chat\/completions$/i.test(url)) return url;
  if (/\/v\d+$/i.test(url)) return url + ENDPOINT;
  return url + '/v1' + ENDPOINT;
}

/**
 * 同一个接口的模型列表：把 /chat/completions 那一截换成 /models。地址的归一化全交给
 * endpointOf，这里只换最后一截——四种 base 写法就都自动有了。
 */
export function modelsUrlOf(base) {
  return endpointOf(base).replace(/\/chat\/completions$/i, '/models');
}

/** 模型偶尔会包一层 ```js … ```，或者在代码前说一句「好的，这是脚本」。 */
export function stripFences(text) {
  let code = String(text || '').replace(/^\uFEFF/, '').trim();
  const fenced = code.match(/```[a-zA-Z0-9#+._-]*[ \t]*\r?\n([\s\S]*?)```/);
  if (fenced) code = fenced[1];
  else if (code.startsWith('```')) code = code.replace(/^```[a-zA-Z0-9#+._-]*[ \t]*\r?\n?/, '').replace(/```$/, '');
  return code.trim();
}

/** 语法错就是语法错：存下去只会让页面静默没有歌词，所以在这里先拦一道。 */
export function checkScript(code) {
  try {
    new vm.Script(code, { filename: 'lyric-ai.js' });   // 只编译，不执行
  } catch (error) {
    throw new Error('模型给的脚本有语法错误：' + ((error && error.message) || error));
  }

  const warnings = [];
  for (const marker of ['penguinLyric', 'penguin-clock', 'penguin-ack', 'penguin-lyric']) {
    if (code.indexOf(marker) < 0) warnings.push('脚本里找不到 ' + marker);
  }
  if (!/requestAnimationFrame|setInterval|setTimeout/.test(code)) warnings.push('脚本里没有画帧的循环');
  return warnings;
}

/** 歌词文档 -> 发给模型的那段文字（行数上限，超了说明一下）。 */
export function lyricText(doc) {
  if (!doc || !Array.isArray(doc.lines) || !doc.lines.length) return '';
  const lines = doc.lines.slice(0, MAX_LYRIC_LINES);
  const shaped = {
    schema: doc.schema || 'lyra.lyric.v1',
    offsetMs: doc.offsetMs || 0,
    lines: lines.map((line) => ({
      text: line.text,
      start: line.start,
      end: line.end,
      ...(line.translation ? { translation: line.translation } : {}),
      words: (line.words || []).map((word) => ({ text: word.text, start: word.start, end: word.end })),
    })),
  };
  let text = JSON.stringify(shaped, null, 1);
  if (doc.lines.length > lines.length) text += '\n（只给了前 ' + lines.length + ' 行，共 ' + doc.lines.length + ' 行）';
  return text;
}

/** 组装发给模型的两条 message。也导出，测试不必连网就能核对提示词。 */
export function buildMessages({ song, lyrics, reference, referenceName, hint }) {
  const header = [];
  if (song && (song.name || song.singer)) {
    header.push('歌：' + [song.name, song.singer].filter(Boolean).join(' - '));
  }
  header.push('现在生效的渲染器文件：' + (referenceName || '内置模板') + '（下面是全文）');

  let referenceText = String(reference || '').trim();
  let referenceNote = '';
  if (referenceText.length > MAX_REFERENCE_CHARS) {
    referenceText = referenceText.slice(0, MAX_REFERENCE_CHARS);
    referenceNote = '\n（参考脚本太长，只给了前 ' + MAX_REFERENCE_CHARS + ' 个字符）';
  }

  const user = [
    header.join('\n'),
    '',
    '歌词文档（lyra.lyric.v1，时间是秒）：',
    lyricText(lyrics) || '（这首歌没有歌词文档，请按通用的逐行歌词写，行时间从 doc 不存在时也不许崩）',
    '',
    '参考渲染器：',
    referenceNote,
    referenceText || '（没有参考脚本，请完全按约定从头写）',
    '',
    '额外要求：' + (String(hint || '').trim() || '无，按你判断最好看的做法。'),
    '',
    '现在写完整脚本。只输出 JavaScript 代码本身。',
  ].join('\n');

  return [
    { role: 'system', content: SYSTEM },
    { role: 'user', content: user },
  ];
}

/** 有的接口把 content 给成 [{type:'text', text:'…'}]（多模态格式）。 */
function contentText(message) {
  if (!message) return '';
  const content = message.content !== undefined ? message.content : message.text;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content.map((part) => (typeof part === 'string' ? part : (part && part.text) || '')).join('');
  }
  return '';
}

/**
 * 本地 Ollama / LM Studio 不认 Authorization，带上反而可能被拒（M16）：有 key 才发，
 * keyRequired 只是「没 key 也能走」的许可，不是「必须发一个空头」。
 */
function authHeaders(key) {
  const trimmed = String(key || '').trim();
  return trimmed ? { authorization: 'Bearer ' + trimmed } : {};
}

/** base 必填；keyRequired === false 时允许没有 key（本地接口）。 */
function needBaseAndKey(request) {
  const keyRequired = !(request && request.keyRequired === false);
  const key = String((request && (request.key || request.apiKey)) || '').trim();
  if (!key && keyRequired) {
    throw new Error('没有 API Key（面板：歌词 → AI 写动画 → 密钥）');
  }
  return { base: request && request.base, key, keyRequired };
}

export function createLlm({ log }) {
  async function generate(request) {
    const needed = needBaseAndKey(request);
    const base = needed.base;
    const key = needed.key;
    const model = String((request && request.model) || '').trim();
    if (!model) throw new Error('没有填模型名（面板：歌词 → AI 写动画 → 模型）');

    const endpoint = endpointOf(base);
    const maxTokens = clampInt(request.maxTokens, 256, 32000, 8000);
    const temperature = clampNumber(request.temperature, 0, 2, 0.8);
    const timeoutMs = clampInt(request.timeoutMs, 5000, 300000, 180000);
    const messages = buildMessages(request);

    const payload = {
      model,
      messages,
      stream: false,
      temperature,
      max_tokens: maxTokens,
    };

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    let body;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: Object.assign({ 'content-type': 'application/json' }, authHeaders(key)),
        body: JSON.stringify(payload),
        signal: controller.signal,
      });
      body = await response.text();
    } catch (error) {
      if (error && error.name === 'AbortError') {
        throw new Error('模型接口 ' + (timeoutMs / 1000).toFixed(0) + ' 秒没回话（' + endpoint + '）');
      }
      const reason = (error && (error.cause && error.cause.message)) || (error && error.message) || error;
      throw new Error('连不上模型接口 ' + endpoint + '：' + reason);
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) throw upstreamError(response.status, body, endpoint);

    let json;
    try { json = JSON.parse(body); }
    catch (error) { throw new Error('模型接口回来的不是 JSON（' + endpoint + '）：' + snippet(body)); }

    const choice = json && Array.isArray(json.choices) ? json.choices[0] : null;
    const raw = contentText(choice && (choice.message || choice));
    if (!raw.trim()) {
      const reason = json && json.error && (json.error.message || json.error);
      throw new Error('模型没有返回内容' + (reason ? '：' + reason : '') + '（finish_reason='
        + ((choice && choice.finish_reason) || '?') + '）');
    }

    const script = stripFences(raw);
    if (!script) throw new Error('去掉代码围栏之后什么都没有');
    if (script.length > MAX_SCRIPT_CHARS) throw new Error('模型给的脚本太长（' + script.length + ' 字符）');

    const warnings = checkScript(script);
    const usage = (json && json.usage) || null;
    if (log) {
      log('llm: ' + model + ' -> ' + script.length + ' chars'
        + (usage ? ' tokens=' + (usage.prompt_tokens || '?') + '/' + (usage.completion_tokens || '?') : '')
        + (warnings.length ? ' warnings=' + warnings.length : ''));
    }

    return {
      script,
      warnings,
      model: (json && json.model) || model,
      endpoint,
      usage,
      promptChars: messages[1].content.length,
    };
  }

  /**
   * GET /models。失败不抛：面板要能照常显示预设模型名，所以原因放进 warning 里。
   * 形状兼容 {data:[{id}]}（OpenAI 那套）和 {models:[{name}]} 或 {models:["a"]}（Ollama 那套）。
   */
  async function listModels(request) {
    const key = String((request && (request.key || request.apiKey)) || '').trim();
    const timeoutMs = clampInt(request && request.timeoutMs, 2000, 60000, 15000);
    let url;
    try {
      url = modelsUrlOf(request && request.base);
    } catch (error) {
      return { models: [], warning: String((error && error.message) || error) };
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response;
    let body;
    try {
      response = await fetch(url, { method: 'GET', headers: authHeaders(key), signal: controller.signal });
      body = await response.text();
    } catch (error) {
      if (error && error.name === 'AbortError') {
        return { models: [], warning: '模型列表 ' + (timeoutMs / 1000).toFixed(0) + ' 秒没回话（' + url + '）' };
      }
      const reason = (error && (error.cause && error.cause.message)) || (error && error.message) || error;
      return { models: [], warning: '拿不到模型列表（' + url + '）：' + reason };
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) return { models: [], warning: upstreamError(response.status, body, url).message };

    let json;
    try { json = JSON.parse(body); }
    catch (error) { return { models: [], warning: '模型列表回来的不是 JSON（' + url + '）：' + snippet(body) }; }

    const models = modelIds(json);
    if (models.length === 0) {
      return { models: [], warning: '接口没有给出模型列表（' + url + '），可以手填模型名' };
    }
    if (log) log('llm: ' + models.length + ' model(s) from ' + url);
    return { models, url };
  }

  /**
   * 两步验证：先 /models 看接口通不通，再用 max_tokens:1 的一次小额请求验证模型名。
   * 个别推理模型不接受 max_tokens:1，那时降级成「接口可达，模型名未验证」——接口是通的，
   * 不该报成失败。
   */
  async function testConnection(request) {
    const needed = needBaseAndKey(request);
    const model = String((request && request.model) || '').trim();
    if (!model) throw new Error('没有填模型名（面板：歌词 → AI 写动画 → 模型）');
    const endpoint = endpointOf(needed.base);
    const started = Date.now();

    const listed = await listModels({ base: needed.base, key: needed.key, timeoutMs: 15000 });
    if (listed.warning) throw new Error(listed.warning);

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30000);
    let response;
    let body;
    try {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: Object.assign({ 'content-type': 'application/json' }, authHeaders(needed.key)),
        body: JSON.stringify({
          model,
          messages: [{ role: 'user', content: 'ping' }],
          max_tokens: 1,
          stream: false,
        }),
        signal: controller.signal,
      });
      body = await response.text();
    } catch (error) {
      if (error && error.name === 'AbortError') throw new Error('模型接口 30 秒没回话（' + endpoint + '）');
      const reason = (error && (error.cause && error.cause.message)) || (error && error.message) || error;
      throw new Error('连不上模型接口 ' + endpoint + '：' + reason);
    } finally {
      clearTimeout(timer);
    }

    const latencyMs = Date.now() - started;
    const modelCount = listed.models.length;
    const modelListed = listed.models.indexOf(model) >= 0;

    if (!response.ok) {
      // 401/403/404/429 是硬伤（key 不对 / 地址不对 / 没额度）；其余多半只是模型名或
      // max_tokens 的脾气，接口本身通了，不算失败。
      if (response.status === 401 || response.status === 403
          || response.status === 404 || response.status === 429) {
        throw upstreamError(response.status, body, endpoint);
      }
      return {
        ok: true, verified: false, latencyMs, model, modelCount, modelListed,
        warning: '接口可达，模型名未验证（HTTP ' + response.status + '：' + snippet(body) + '）',
      };
    }

    let json = null;
    try { json = JSON.parse(body); }
    catch (error) { json = null; }
    if (json && json.error) {
      const detail = typeof json.error === 'string' ? json.error : (json.error.message || JSON.stringify(json.error));
      throw new Error('模型接口回了错误：' + snippet(detail));
    }
    if (log) log('llm: test ' + model + ' ok in ' + latencyMs + 'ms');
    return {
      ok: true, verified: true, latencyMs, model, modelCount, modelListed,
      answered: (json && json.model) || model,
    };
  }

  return { generate, listModels, test: testConnection };
}

/** /models 的各种返回形状 -> 一串模型名（去掉重复，排好序）。 */
function modelIds(json) {
  const rows = [];
  const push = (value) => { if (Array.isArray(value)) rows.push(...value); };
  if (Array.isArray(json)) push(json);
  else if (json && typeof json === 'object') {
    if (Array.isArray(json.data)) push(json.data);
    else if (Array.isArray(json.models)) push(json.models);
  }
  const ids = [];
  for (const row of rows) {
    const raw = typeof row === 'string' ? row : (row && (row.id || row.name || row.model));
    const id = String(raw === undefined || raw === null ? '' : raw).trim();
    if (id && ids.indexOf(id) < 0) ids.push(id);
  }
  return ids.sort((a, b) => (a < b ? -1 : (a > b ? 1 : 0)));
}

function upstreamError(status, body, endpoint) {
  let detail = snippet(body);
  try {
    const json = JSON.parse(body);
    const error = json && json.error;
    if (error && (error.message || typeof error === 'string')) detail = error.message || error;
    else if (json && json.message) detail = json.message;
  } catch (error) { /* body was not json: keep the snippet */ }

  if (status === 401 || status === 403) {
    return new Error('模型接口拒绝了这个 Key（HTTP ' + status + '）：' + detail);
  }
  if (status === 404) {
    return new Error('接口地址不对（HTTP 404）：' + endpoint + '，检查是不是少了 /v1');
  }
  if (status === 429) {
    return new Error('模型接口在限流或没额度（HTTP 429）：' + detail);
  }
  return new Error('模型接口回了 HTTP ' + status + '：' + detail);
}

function snippet(text) {
  const flat = String(text || '').replace(/\s+/g, ' ').trim();
  return flat.length > 300 ? flat.slice(0, 300) + '…' : (flat || '（空）');
}

function clampInt(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number) || number === 0) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}
