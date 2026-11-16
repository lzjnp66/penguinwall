/* 大模型那一段：地址归一化、提示词、去围栏、语法检查，以及一次真的回环请求。
 * Run with: node --test core/test/
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { endpointOf, modelsUrlOf, stripFences, checkScript, lyricText, buildMessages, createLlm } from '../llm.mjs';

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
