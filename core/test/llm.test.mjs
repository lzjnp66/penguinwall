/* 大模型那一段：地址归一化、提示词、去围栏、语法检查，以及一次真的回环请求。
 * Run with: node --test core/test/
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { endpointOf, modelsUrlOf, stripFences, checkScript, lyricText, buildMessages, createLlm,
  describeUpstream, nextModel, moodUsable, moodPromptBlock } from '../llm.mjs';

const GOOD = [
  "// penguin.lyric/1",
  "window.penguinLyric = { setDoc: function (d) { doc = d; }, setClock: function (p) { position = p; },",
  "  position: function () { return position; }, hasDoc: function () { return !!doc; } };",
  "window.addEventListener('message', function (e) {",
  "  if (e.data && e.data.type === 'penguin-clock') position = e.data.positionMs;",
  "  if (e.data && e.data.type === 'penguin-lyric') doc = e.data.doc;",
  "});",
  "var last = 0;",
  "function loop(now) {",
  "  if (now - last >= 1000) { last = now; window.chrome.webview.postMessage({ type: 'penguin-ack', positionMs: position, seen: 0, version: 'penguin.lyric/1' }); }",
  "  requestAnimationFrame(loop);",
  "}",
  "requestAnimationFrame(loop);",
].join('\n');

function doc(lines) {
  return {
    schema: 'lyra.lyric.v1',
    offsetMs: 0,
    lines: lines.map((text, index) => ({
      text,
      start: index * 3,
      end: index * 3 + 2.8,
      words: [{ text, start: index * 3, end: index * 3 + 2.8 }],
    })),
  };
}

/** A fake OpenAI-compatible endpoint: records the request and answers with `reply`. */
function fakeServer(reply) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const body = Buffer.concat(chunks).toString('utf8');
      seen.push({
        method: req.method,
        url: req.url,
        auth: req.headers.authorization,
        body: body ? JSON.parse(body) : null,
      });
      const answer = reply(seen.length, JSON.parse(body || '{}'));
      res.writeHead(answer.status || 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(answer.json));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({
      url: 'http://127.0.0.1:' + server.address().port,
      seen,
      close: () => new Promise((done) => server.close(done)),
    }));
  });
}

test('endpoint: bare host, /v1, trailing slash and a full URL all land on /chat/completions', () => {
  assert.equal(endpointOf('https://api.deepseek.com'), 'https://api.deepseek.com/v1/chat/completions');
  assert.equal(endpointOf('https://api.deepseek.com/v1'), 'https://api.deepseek.com/v1/chat/completions');
  assert.equal(endpointOf('https://api.deepseek.com/v1/'), 'https://api.deepseek.com/v1/chat/completions');
  assert.equal(endpointOf('https://api.openai.com/v1'), 'https://api.openai.com/v1/chat/completions');
  assert.equal(endpointOf('http://127.0.0.1:11434/v1'), 'http://127.0.0.1:11434/v1/chat/completions');
  assert.equal(endpointOf('https://open.bigmodel.cn/api/paas/v4'), 'https://open.bigmodel.cn/api/paas/v4/chat/completions');
  assert.equal(endpointOf('https://x.test/v1/chat/completions'), 'https://x.test/v1/chat/completions');
  assert.throws(() => endpointOf(''), /接口地址/);
  assert.throws(() => endpointOf('api.deepseek.com'), /http/);
});

test('fences: a ```js block is unwrapped, plain code is left alone', () => {
  assert.equal(stripFences('```js\nvar a = 1;\n```'), 'var a = 1;');
  assert.equal(stripFences('```\nvar a = 1;\n```'), 'var a = 1;');
  assert.equal(stripFences('var a = 1;'), 'var a = 1;');
  assert.equal(stripFences('好的，这是脚本：\n```javascript\nvar a = 1;\n```\n希望你喜欢'), 'var a = 1;');
  assert.equal(stripFences('\uFEFFvar a = 1;'), 'var a = 1;');
});

test('checkScript: syntax errors are fatal, missing contract markers are warnings', () => {
  assert.deepEqual(checkScript(GOOD), []);
  assert.throws(() => checkScript('function ( {'), /语法错误/);
  const warnings = checkScript('var a = 1;');
  assert.ok(warnings.length >= 4, 'every marker is reported');
  assert.ok(warnings.some((line) => line.includes('penguinLyric')));
});

test('prompt: song, lyric lines and the reference script all reach the message', () => {
  const [system, user] = buildMessages({
    song: { name: '夜色', singer: '企鹅' },
    lyrics: doc(['第一句', '第二句']),
    reference: GOOD,
    referenceName: 'layer-template.js',
    hint: '满屏大字',
  });
  assert.equal(system.role, 'system');
  assert.match(system.content, /penguin\.lyric\/1|penguin-ack/);
  assert.match(user.content, /夜色 - 企鹅/);
  assert.match(user.content, /第一句/);
  assert.match(user.content, /layer-template\.js/);
  assert.match(user.content, /满屏大字/);
  assert.ok(user.content.includes('requestAnimationFrame'));   // the reference came along
});

test('prompt: long lyrics are truncated, an empty document still makes sense', () => {
  const many = doc(Array.from({ length: 300 }, (_, i) => '第' + i + '句'));
  const user = buildMessages({ lyrics: many }).find((m) => m.role === 'user').content;
  assert.match(user, /第119句/);
  assert.ok(!user.includes('第299句'));
  assert.match(user, /只给了前 120 行/);

  const empty = buildMessages({ lyrics: null }).find((m) => m.role === 'user').content;
  assert.match(empty, /没有歌词文档/);
});

test('generate: posts one chat request, unwraps fences, returns the script', async () => {
  const server = await fakeServer(() => ({
    json: {
      model: 'fake-model-1',
      choices: [{ message: { role: 'assistant', content: '```js\n' + GOOD + '\n```' }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 100, completion_tokens: 200 },
    },
  }));
  try {
    const llm = createLlm({ log: () => {} });
    const result = await llm.generate({
      base: server.url,    // bare host: the /v1 part is added for us
      key: 'sk-test',
      model: 'fake-model-1',
      lyrics: doc(['第一句']),
      reference: GOOD,
      hint: '',
      timeoutMs: 5000,
    });
    assert.equal(server.seen.length, 1);
    const request = server.seen[0];
    assert.equal(request.method, 'POST');
    assert.equal(request.url, '/v1/chat/completions');
    assert.equal(request.auth, 'Bearer sk-test');
    assert.equal(request.body.model, 'fake-model-1');
    assert.equal(request.body.stream, false);
    assert.equal(request.body.messages[0].role, 'system');
    assert.equal(result.script.trim(), GOOD.trim());
    assert.deepEqual(result.warnings, []);
    assert.equal(result.model, 'fake-model-1');
    assert.equal(result.usage.completion_tokens, 200);
  } finally {
    await server.close();
  }
});

test('generate: a rejected key and a broken script both come back as readable errors', async () => {
  const server = await fakeServer((count) => (count === 1
    ? { status: 401, json: { error: { message: 'invalid api key' } } }
    : { json: { choices: [{ message: { content: 'function broken ( {' } }] } }));
  try {
    const llm = createLlm({ log: () => {} });
    const request = { base: server.url + '/v1', key: 'sk-bad', model: 'm', lyrics: doc(['x']), timeoutMs: 5000 };
    await assert.rejects(() => llm.generate(request), /拒绝了这个 Key.*invalid api key/);
    await assert.rejects(() => llm.generate(request), /语法错误/);
    assert.equal(server.seen[1].url, '/v1/chat/completions');
  } finally {
    await server.close();
  }
});

test('generate: no key and no model are refused before any network call', async () => {
  const llm = createLlm({ log: () => {} });
  await assert.rejects(() => llm.generate({ base: 'https://x.test/v1', model: 'm' }), /API Key/);
  await assert.rejects(() => llm.generate({ base: 'https://x.test/v1', key: 'k' }), /模型名/);
});

// ---------------------------------------------------------------- M16：模型列表 / 测试连接

/** 一个同时提供 /models 和 /chat/completions 的假接口，记下每个请求的头。 */
function fakeApi({ models, chat }) {
  const seen = [];
  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (chunk) => chunks.push(chunk));
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8');
      seen.push({
        method: req.method,
        url: req.url,
        auth: req.headers.authorization,
        body: text ? JSON.parse(text) : null,
      });
      const answer = /\/models$/.test(req.url) ? models : chat;
      const body = typeof answer === 'function' ? answer(seen.length) : answer;
      res.writeHead((body && body.status) || 200, { 'content-type': 'application/json' });
      res.end(JSON.stringify((body && body.json) || {}));
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => resolve({
      url: 'http://127.0.0.1:' + server.address().port,
      seen,
      close: () => new Promise((done) => server.close(done)),
    }));
  });
}

test('modelsUrlOf: bare host, /v1, trailing slash and a full URL all land on /models', () => {
  assert.equal(modelsUrlOf('https://api.deepseek.com'), 'https://api.deepseek.com/v1/models');
  assert.equal(modelsUrlOf('https://api.deepseek.com/v1'), 'https://api.deepseek.com/v1/models');
  assert.equal(modelsUrlOf('https://api.deepseek.com/v1/'), 'https://api.deepseek.com/v1/models');
  assert.equal(modelsUrlOf('https://x.test/v1/chat/completions'), 'https://x.test/v1/models');
  assert.equal(modelsUrlOf('http://127.0.0.1:11434/v1'), 'http://127.0.0.1:11434/v1/models');
  assert.throws(() => modelsUrlOf(''), /接口地址/);
});

test('listModels: {data:[{id}]}, {models:[{name}]} and {models:["a"]} all become names', async () => {
  const llm = createLlm({ log: () => {} });

  const openai = await fakeApi({ models: { json: { object: 'list', data: [{ id: 'b-model' }, { id: 'a-model' }, { id: 'a-model' }] } } });
  try {
    const found = await llm.listModels({ base: openai.url, key: 'sk-x' });
    assert.equal(openai.seen[0].method, 'GET');
    assert.equal(openai.seen[0].url, '/v1/models');
    assert.equal(openai.seen[0].auth, 'Bearer sk-x');
    assert.deepEqual(found.models, ['a-model', 'b-model']);   // sorted, no duplicates
    assert.equal(found.warning, undefined);
  } finally {
    await openai.close();
  }

  const ollama = await fakeApi({ models: { json: { models: [{ name: 'qwen2.5:7b' }, { name: 'llama3:8b' }] } } });
  try {
    const found = await llm.listModels({ base: ollama.url + '/v1', keyRequired: false });
    assert.deepEqual(found.models, ['llama3:8b', 'qwen2.5:7b']);
  } finally {
    await ollama.close();
  }

  const flat = await fakeApi({ models: { json: { models: ['x1', 'x2'] } } });
  try {
    const found = await llm.listModels({ base: flat.url });
    assert.deepEqual(found.models, ['x1', 'x2']);
  } finally {
    await flat.close();
  }
});

test('keyRequired:false: no key, no Authorization header, generation still works', async () => {
  const local = await fakeApi({
    models: { json: { models: ['local-model'] } },
    chat: { json: { model: 'local-model', choices: [{ message: { content: GOOD }, finish_reason: 'stop' }] } },
  });
  try {
    const llm = createLlm({ log: () => {} });
    const listed = await llm.listModels({ base: local.url, keyRequired: false });
    assert.deepEqual(listed.models, ['local-model']);
    assert.equal(local.seen[0].auth, undefined, 'no key: no header');

    const made = await llm.generate({ base: local.url, keyRequired: false, model: 'local-model', lyrics: doc(['一句']), timeoutMs: 5000 });
    assert.equal(local.seen[1].auth, undefined, 'no key: no header on the chat call either');
    assert.equal(made.script.trim(), GOOD.trim());

    const tested = await llm.test({ base: local.url, keyRequired: false, model: 'local-model' });
    assert.equal(tested.ok, true);
    assert.equal(tested.verified, true);
    assert.equal(local.seen.length, 4, 'test() asks /models, then one chat');
    assert.equal(local.seen[2].url, '/v1/models');
    assert.equal(local.seen[2].auth, undefined);
    assert.equal(local.seen[3].auth, undefined);
    assert.equal(local.seen[3].body.max_tokens, 1);
  } finally {
    await local.close();
  }

  // key 还是必需的接口：本地接口的宽松不能漏到它们身上。
  const llm = createLlm({ log: () => {} });
  await assert.rejects(() => llm.generate({ base: 'https://x.test/v1', model: 'm' }), /API Key/);
});

test('listModels and test: a rejected key comes back as one readable sentence', async () => {
  const refused = await fakeApi({
    models: { status: 401, json: { error: { message: 'invalid api key' } } },
    chat: { status: 401, json: { error: { message: 'invalid api key' } } },
  });
  try {
    const llm = createLlm({ log: () => {} });
    const found = await llm.listModels({ base: refused.url, key: 'sk-bad' });
    assert.deepEqual(found.models, []);
    assert.match(found.warning, /拒绝了这个 Key.*invalid api key/);
    await assert.rejects(() => llm.test({ base: refused.url, key: 'sk-bad', model: 'm' }),
      /拒绝了这个 Key.*invalid api key/);
  } finally {
    await refused.close();
  }

  // 模型不接受 max_tokens:1（HTTP 400）：接口通了，只是模型名没验证。
  const picky = await fakeApi({
    models: { json: { data: [{ id: 'picky-model' }] } },
    chat: { status: 400, json: { error: { message: 'max_tokens too small' } } },
  });
  try {
    const llm = createLlm({ log: () => {} });
    const tested = await llm.test({ base: picky.url, key: 'sk-x', model: 'picky-model' });
    assert.equal(tested.ok, true);
    assert.equal(tested.verified, false);
    assert.match(tested.warning, /模型名未验证.*max_tokens too small/);
  } finally {
    await picky.close();
  }
});

// ---------------------------------------------------------------- M16.5：Magpie 聚合中转

test('describeUpstream: 200+error, upstream_error, model_not_found and a plain 404 read differently', () => {
  const endpoint = 'http://127.0.0.1:8080/v1/chat/completions';

  // 中转把上游的错误包在 200 里
  const wrapped = describeUpstream(200,
    JSON.stringify({ error: { type: 'upstream_error', message: 'rate limited' } }), endpoint);
  assert.match(wrapped.message, /中转的上游出错了（HTTP 200）：rate limited/);
  assert.equal(wrapped.kind, 'upstream');
  assert.equal(wrapped.retryable, true);

  const limited = describeUpstream(429, JSON.stringify({ error: { message: 'too many requests' } }), endpoint);
  assert.match(limited.message, /限流或没额度.*too many requests/);
  assert.equal(limited.retryable, true);

  const gone = describeUpstream(404,
    JSON.stringify({ error: { code: 'model_not_found', message: 'no such model: x' } }), endpoint);
  assert.match(gone.message, /这个接口没有这个模型（HTTP 404，code=model_not_found）/);
  assert.equal(gone.code, 'model_not_found');
  assert.equal(gone.retryable, true);

  // 404 但不是模型名的问题：还是「地址填错了」，而且不该换模型重试
  const wrongUrl = describeUpstream(404, 'not found', endpoint);
  assert.match(wrongUrl.message, /接口地址不对（HTTP 404）/);
  assert.equal(wrongUrl.retryable, false);

  const denied = describeUpstream(401, JSON.stringify({ error: { message: 'invalid api key' } }), endpoint);
  assert.equal(denied.kind, 'auth');
  assert.equal(denied.retryable, false);
});

test('nextModel: same vendor prefix first, then anything else, null when there is nothing to switch to', () => {
  assert.equal(nextModel(['openai/gpt-4o', 'openai/gpt-4o-mini', 'anthropic/claude-3-5-sonnet'], 'openai/gpt-4o'),
    'openai/gpt-4o-mini');
  assert.equal(nextModel(['anthropic/claude-3-5-sonnet', 'google/gemini-2.5-pro'], 'anthropic/claude-3-5-sonnet'),
    'google/gemini-2.5-pro');
  assert.equal(nextModel(['plain-1', 'plain-2'], 'plain-1'), 'plain-2');
  assert.equal(nextModel(['a/x'], 'a/x'), null);
  assert.equal(nextModel([], 'a/x'), null);
  assert.equal(nextModel(null, 'a/x'), null);
});

test('generate: a dead model is swapped for the next one, retried exactly once', async () => {
  const log = [];
  const server = await fakeApi({
    models: { json: {} },
    chat: (count) => (count === 1
      ? { status: 404, json: { error: { code: 'model_not_found', message: 'no such model' } } }
      : { json: { model: 'anthropic/claude-3-7-sonnet', choices: [{ message: { content: GOOD } }] } }),
  });
  try {
    const llm = createLlm({ log: (line) => log.push(line) });
    const result = await llm.generate({
      base: server.url,
      key: 'sk-x',
      model: 'anthropic/claude-3-5-sonnet',
      // 同一前缀的排在列表后面，也仍然优先换它（google 那个是别的厂商）。
      models: ['google/gemini-2.5-pro', 'anthropic/claude-3-7-sonnet'],
      lyrics: doc(['一句']),
      reference: GOOD,
      timeoutMs: 5000,
    });
    assert.equal(server.seen.length, 2);
    assert.equal(server.seen[0].body.model, 'anthropic/claude-3-5-sonnet');
    assert.equal(server.seen[1].body.model, 'anthropic/claude-3-7-sonnet');
    assert.equal(server.seen[1].body.messages[1].content, server.seen[0].body.messages[1].content,
      'the retry sends the very same lyrics and reference');
    assert.equal(result.retried, true);
    assert.equal(result.usedModel, 'anthropic/claude-3-7-sonnet');
    assert.equal(result.script.trim(), GOOD.trim());
    assert.deepEqual(result.attempts.map((one) => one.code), ['model_not_found']);
    assert.ok(log.some((line) => /^llm: retry anthropic\/claude-3-5-sonnet -> anthropic\/claude-3-7-sonnet after model_not_found$/.test(line)),
      log.join(' | '));
  } finally {
    await server.close();
  }
});

test('generate: a 200 that only holds an error is a failure, not a script', async () => {
  const server = await fakeApi({
    models: { json: {} },
    chat: { status: 200, json: { error: { type: 'upstream_error', message: 'upstream is down' } } },
  });
  try {
    const llm = createLlm({ log: () => {} });
    await assert.rejects(() => llm.generate({
      base: server.url, key: 'sk-x', model: 'm', retry: false, lyrics: doc(['x']), timeoutMs: 5000,
    }), /中转的上游出错了（HTTP 200）：upstream is down/);
    assert.equal(server.seen.length, 1);
  } finally {
    await server.close();
  }
});

test('generate: no retry for a wrong key, for llm_magpie_retry=0, or when there is no other model', async () => {
  const denied = await fakeApi({
    models: { json: {} },
    chat: { status: 401, json: { error: { message: 'invalid api key' } } },
  });
  try {
    const llm = createLlm({ log: () => {} });
    await assert.rejects(() => llm.generate({
      base: denied.url, key: 'sk-bad', model: 'a/m1', models: ['a/m1', 'a/m2'], lyrics: doc(['x']), timeoutMs: 5000,
    }), /拒绝了这个 Key/);
    assert.equal(denied.seen.length, 1, 'a wrong key is not worth a second model');
  } finally {
    await denied.close();
  }

  const off = await fakeApi({
    models: { json: {} },
    chat: { status: 404, json: { error: { code: 'model_not_found' } } },
  });
  try {
    const llm = createLlm({ log: () => {} });
    await assert.rejects(() => llm.generate({
      base: off.url, key: 'sk-x', model: 'a/m1', models: ['a/m1', 'a/m2'], retry: false,
      lyrics: doc(['x']), timeoutMs: 5000,
    }), /这个接口没有这个模型/);
    assert.equal(off.seen.length, 1, 'retry:false means one call only');
  } finally {
    await off.close();
  }

  const alone = await fakeApi({
    models: { json: {} },
    chat: { status: 404, json: { error: { code: 'model_not_found' } } },
  });
  try {
    const llm = createLlm({ log: () => {} });
    await assert.rejects(() => llm.generate({
      base: alone.url, key: 'sk-x', model: 'a/m1', models: ['a/m1'], lyrics: doc(['x']), timeoutMs: 5000,
    }), /这个接口没有这个模型/);
    assert.equal(alone.seen.length, 1, 'nothing else to switch to');
  } finally {
    await alone.close();
  }
});

test('generate: when the retry fails as well, both model names land in the error', async () => {
  const server = await fakeApi({
    models: { json: {} },
    chat: { status: 404, json: { error: { code: 'model_not_found', message: 'gone' } } },
  });
  try {
    const llm = createLlm({ log: () => {} });
    await assert.rejects(() => llm.generate({
      base: server.url, key: 'sk-x', model: 'a/m1', models: ['a/m1', 'a/m2'], lyrics: doc(['x']), timeoutMs: 5000,
    }), /已换 a\/m1 → a\/m2 重试一次，仍失败/);
    assert.equal(server.seen.length, 2);
  } finally {
    await server.close();
  }
});

test('filterModels (ui/llm-models.js): every word must match, vendor prefix counts, LIMIT is 200', () => {
  // 面板里那份纯函数，用 vm 直接跑同一份文件——不做第二份实现。
  const code = readFileSync(new URL('../../ui/llm-models.js', import.meta.url), 'utf8');
  const sandbox = {};
  vm.runInNewContext(code, sandbox);
  const api = sandbox.PenguinLlm;
  assert.ok(api && typeof api.filterModels === 'function', 'ui/llm-models.js exports PenguinLlm.filterModels');
  assert.equal(api.LIMIT, 200);

  const models = ['openai/gpt-4o', 'openai/gpt-4o-mini', 'anthropic/claude-3-5-sonnet', 'google/gemini-2.5-pro'];
  // 函数跑在另一个 realm 里，回来的数组是那边的 Array：摊成本地的再比。
  const pick = (query) => Array.from(api.filterModels(models, query));
  assert.deepEqual(pick(''), models);
  assert.deepEqual(pick('   '), models);
  assert.deepEqual(pick('CLAUDE'), ['anthropic/claude-3-5-sonnet']);
  assert.deepEqual(pick('anthropic/'), ['anthropic/claude-3-5-sonnet']);
  assert.deepEqual(pick('gemini 2.5'), ['google/gemini-2.5-pro']);
  assert.deepEqual(pick('gpt openai'), ['openai/gpt-4o', 'openai/gpt-4o-mini']);
  assert.deepEqual(pick('nope'), []);

  const many = Array.from({ length: 300 }, (_, i) => 'v/m' + i);
  assert.equal(api.filterModels(many, '').length, 300, 'the full list stays; the panel only draws LIMIT of them');
});

test('filterModels: a complete model id means "selected", not "search" - the full list stays (m33)', () => {
  // m33 修的 bug：面板把「模型格的当前值」当搜索词传进来。选中某个模型后 query 就是
  // 那个完整 id，旧规则只匹配它自己 → 下拉永远只剩 1 条，切不到别的模型。
  // 新规则：去首尾空格后与某个 id 完全相等（不分大小写）= 已选中，返回完整列表。
  const code = readFileSync(new URL('../../ui/llm-models.js', import.meta.url), 'utf8');
  const sandbox = {};
  vm.runInNewContext(code, sandbox);
  const api = sandbox.PenguinLlm;
  const models = ['openai/gpt-4o', 'openai/gpt-4o-mini', 'anthropic/claude-3-5-sonnet', 'google/gemini-2.5-pro'];
  const pick = (query) => Array.from(api.filterModels(models, query));

  // 完整 id → 全部（带 vendor/ 前缀的完整 id 也算选中）
  assert.deepEqual(pick('openai/gpt-4o'), models);
  assert.deepEqual(pick('openai/gpt-4o-mini'), models);   // 是另一个 id 的前缀，也按「选中」算
  assert.deepEqual(pick('anthropic/claude-3-5-sonnet'), models);
  assert.deepEqual(pick('google/gemini-2.5-pro'), models);
  // 大小写不敏感 + 首尾空格
  assert.deepEqual(pick('OPENAI/GPT-4O'), models);
  assert.deepEqual(pick('  openai/gpt-4o  '), models);
  // 部分词（正在打字）仍按原规则收窄
  assert.deepEqual(pick('gpt-4o-m'), ['openai/gpt-4o-mini']);
  assert.deepEqual(pick('claude'), ['anthropic/claude-3-5-sonnet']);
  assert.deepEqual(pick('gemini 2.5'), ['google/gemini-2.5-pro']);
  assert.deepEqual(pick('gpt openai'), ['openai/gpt-4o', 'openai/gpt-4o-mini']);
  // 空 query 仍返回全部
  assert.deepEqual(pick(''), models);
  assert.deepEqual(pick('   '), models);
  // 不在列表里的完整名字不算「选中」：仍按搜索词过滤（无命中就是空）
  assert.deepEqual(pick('openai/gpt-4o-turbo'), []);
});

// ---------------------------------------------------------------- M29 C2 · Pass 2 带画像注入

const MOOD_C2 = {
  label: '燃', labelEn: 'driving', valence: 0.62, arousal: 0.88, bpm: 132,
  palette: ['#0b1d3a', '#3fa9f5', '#ffd166'],
  sections: [
    { name: '主歌', start: 0, end: 42, intensity: 0.35 },
    { name: '副歌', start: 42, end: 128, intensity: 0.95 },
  ],
  motifs: [{ keyword: '海阔天空', visual: '横向速度线 + 云层推进' }],
  avoid: ['满屏随机粒子', '彩虹渐变'],
};

test('moodUsable: 四样缺一不可（label/palette3/sections/motifs）', () => {
  assert.equal(moodUsable(MOOD_C2), true);
  assert.equal(moodUsable(null), false);
  assert.equal(moodUsable({}), false);
  for (const key of ['label', 'palette', 'sections', 'motifs']) {
    const broken = JSON.parse(JSON.stringify(MOOD_C2));
    delete broken[key];
    assert.equal(moodUsable(broken), false, key + ' 缺了就不合格');
  }
  const badColor = JSON.parse(JSON.stringify(MOOD_C2));
  badColor.palette[1] = '不是色值';
  assert.equal(moodUsable(badColor), false);
  const twoColors = JSON.parse(JSON.stringify(MOOD_C2));
  twoColors.palette.pop();
  assert.equal(moodUsable(twoColors), false);
});

test('buildMessages: 没有画像时 user message 与 M24 原样一致（不注入）', () => {
  const base = { song: { name: '夜色', singer: '企鹅' }, lyrics: doc(['第一句']), reference: GOOD };
  const without = buildMessages(base).find((m) => m.role === 'user').content;
  assert.ok(!without.includes('已确认的情绪设定'));
  assert.ok(!without.includes('// MOOD:'));
  const broken = JSON.parse(JSON.stringify(MOOD_C2));
  delete broken.sections;
  const withBad = buildMessages(Object.assign({}, base, { mood: broken })).find((m) => m.role === 'user').content;
  assert.equal(withBad, without, '不合格画像 = 没有画像，整段不出现');
});

test('buildMessages: 画像四字段原样进 user message（palette/sections/motifs/label）', () => {
  const user = buildMessages({ lyrics: doc(['第一句']), reference: GOOD, mood: MOOD_C2 })
    .find((m) => m.role === 'user').content;
  assert.ok(user.includes('已确认的情绪设定'));
  assert.ok(user.includes('必须遵守'));
  assert.ok(user.includes(JSON.stringify(MOOD_C2)), '画像 JSON 原样（v1 §6.6 第 3 步）');
  for (const field of ['palette', 'sections', 'motifs', 'label']) {
    assert.ok(user.includes(field), field + ' 在 user message 里');
  }
  assert.ok(user.includes('"#3fa9f5"') && user.includes('0.95') && user.includes('海阔天空'));
});

test('buildMessages: Pass 2 五条要求照 v1 §6.6（palette 限定/arousal/sections 对表/motifs/avoid）', () => {
  const user = buildMessages({ lyrics: doc(['第一句']), mood: MOOD_C2 })
    .find((m) => m.role === 'user').content;
  assert.match(user, /色彩只用 palette/);
  assert.match(user, /禁止彩虹渐变/);
  assert.match(user, /arousal/);
  assert.match(user, /words\[\]/);
  assert.match(user, /intensity/);
  assert.match(user, /doc\.lines\[\]\.start/);
  assert.match(user, /motifs/);
  assert.match(user, /视觉母题/);
  assert.match(user, /满屏随机粒子、彩虹渐变/);
  assert.match(user, /不要复述情绪分析/);
});

test('moodPromptBlock: // MOOD: 头用画像真值（有 bpm 带 BPM，没 bpm 省略）', () => {
  assert.ok(moodPromptBlock(MOOD_C2).includes('// MOOD: 燃 · 132 BPM · 副歌加强'));
  const noBpm = JSON.parse(JSON.stringify(MOOD_C2));
  delete noBpm.bpm;
  const block = moodPromptBlock(noBpm);
  assert.ok(block.includes('// MOOD: 燃 · 副歌加强'));
  const headerLine = block.split('\n').find((l) => l.includes('// MOOD:')).split('（')[0];
  assert.ok(!headerLine.includes('BPM'), '没 bpm 时头里不带 BPM 段');
});

test('buildMessages: 画像只进 user，system（内置 v1）原样不动', () => {
  const plain = buildMessages({ lyrics: doc(['第一句']) });
  const withMood = buildMessages({ lyrics: doc(['第一句']), mood: MOOD_C2 });
  assert.equal(withMood[0].content, plain[0].content, 'system 不因画像改变');
  assert.ok(!plain[0].content.includes('已确认的情绪设定'));
});

test('generate: request.mood 真的随请求发出去（假接口收到四字段）', async () => {
  let seenBody = null;
  const server = await fakeServer((count, body) => {
    seenBody = body;
    return { json: { model: 'fake-model-1', choices: [{ message: { role: 'assistant', content: GOOD }, finish_reason: 'stop' }] } };
  });
  try {
    const llm = createLlm({ log: () => { } });
    const result = await llm.generate({
      base: server.url + '/v1', key: 'test-key', model: 'fake-model-1',
      lyrics: doc(['第一句']), reference: GOOD, mood: MOOD_C2, retry: false,
    });
    assert.ok(result.script.includes('penguinLyric'));
    const user = seenBody.messages.find((m) => m.role === 'user').content;
    for (const field of ['palette', 'sections', 'motifs', 'label']) {
      assert.ok(user.includes(field), field + ' 随请求到了模型');
    }
    assert.ok(user.includes('已确认的情绪设定'));
  } finally {
    await server.close();
  }
});

