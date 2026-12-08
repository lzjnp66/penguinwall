import test from 'node:test';
import assert from 'node:assert/strict';
import { createRuleRunner } from '../rule-engine.mjs';

test('rule-host 沙箱：执行 §2 示例 @js: 线路与选集脚本（IPC 真实子进程）', async () => {
  const runner = createRuleRunner({ syncTimeoutMs: 2000, askTimeoutMs: 5000 });
  assert.equal(runner.hasChild(), false, '未执行 @js: 前懒启动，零子进程');
  try {
    const sampleData = {
      list: [{
        vod_play_from: '云播1$$$云播2',
        vod_play_url: '第1集$https://cdn.example.com/1.m3u8#第2集$https://cdn.example.com/2.m3u8$$$HD$https://cdn.example.com/hd.m3u8',
      }],
    };
    const lines = await runner.exec("result.list[0].vod_play_from.split('$$$')", {
      result: sampleData,
      baseUrl: 'https://api.example.com',
    });
    assert.equal(runner.hasChild(), true);
    assert.deepEqual(lines, ['云播1', '云播2']);

    const episodes = await runner.exec(
      "result.list[0].vod_play_url.split('$$$').map(l => l.split('#').map(e => { const [n, u] = e.split('$'); return { name: n, url: u }; }))",
      { result: sampleData }
    );
    assert.equal(episodes.length, 2);
    assert.deepEqual(episodes[0][1], { name: '第2集', url: 'https://cdn.example.com/2.m3u8' });
    assert.deepEqual(episodes[1][0], { name: 'HD', url: 'https://cdn.example.com/hd.m3u8' });
  } finally {
    runner.close();
  }
});

test('rule-host 沙箱：pw.crypto / pw.base64 / pw.html.select 与隔离禁用 fs/process/require/fetch', async () => {
  const runner = createRuleRunner({ syncTimeoutMs: 2000, askTimeoutMs: 5000 });
  try {
    const cryptoOut = await runner.exec(`
      const b64 = pw.base64.encode('penguin');
      const dec = pw.base64.decode(b64);
      const md5 = pw.crypto.md5('abc');
      const sha = pw.crypto.sha256('abc');
      const picked = pw.html.select('<div class="t">Hello</div>', '.t@text');
      const leak = {
        fs: typeof fs,
        process: typeof process,
        require: typeof require,
        fetch: typeof fetch,
      };
      return { b64, dec, md5, sha, picked, leak };
    `, {});
    assert.equal(cryptoOut.dec, 'penguin');
    assert.equal(cryptoOut.md5, '900150983cd24fb0d6963f7d28e17f72');
    assert.equal(cryptoOut.sha.length, 64);
    assert.equal(cryptoOut.picked, 'Hello');
    assert.deepEqual(cryptoOut.leak, { fs: 'undefined', process: 'undefined', require: 'undefined', fetch: 'undefined' });

    // 防原型逃逸至宿主 Function
    await assert.rejects(
      () => runner.exec("return result.constructor.constructor('return process')()", { result: {} }),
      /process is not defined|code generation/i
    );
  } finally {
    runner.close();
  }
});

test('rule-host 沙箱：pw.http.get/post 强制校验白名单，越界与 302 越界均拦截', async () => {
  const runner = createRuleRunner({
    syncTimeoutMs: 2000,
    askTimeoutMs: 5000,
    transport: async (u) => {
      if (u === 'https://api.example.com/ok') {
        return { statusCode: 200, headers: {}, body: '{"msg":"pong"}' };
      }
      if (u === 'https://api.example.com/hop') {
        return { statusCode: 302, headers: { location: 'https://evil.example.org/pwn' }, body: '' };
      }
      return { statusCode: 404, headers: {}, body: '' };
    },
  });
  try {
    const okRes = await runner.exec("const r = await pw.http.get(baseUrl + '/ok'); return JSON.parse(r.body);", {
      baseUrl: 'https://api.example.com',
      allowedHosts: ['api.example.com'],
      sourceId: 'test-src',
    });
    assert.deepEqual(okRes, { msg: 'pong' });

    await assert.rejects(
      () => runner.exec("return await pw.http.get('https://evil.com/steal')", {
        baseUrl: 'https://api.example.com',
        allowedHosts: ['api.example.com'],
        sourceId: 'test-src',
      }),
      (err) => err.code === 'HOST_BLOCKED' && err.blockedHost === 'evil.com'
    );

    await assert.rejects(
      () => runner.exec("return await pw.http.get(baseUrl + '/hop')", {
        baseUrl: 'https://api.example.com',
        allowedHosts: ['api.example.com'],
        sourceId: 'test-src',
      }),
      (err) => err.code === 'HOST_BLOCKED' && err.blockedHost === 'evil.example.org'
    );
  } finally {
    runner.close();
  }
});

test('rule-host 沙箱：同步死循环与异步超时强杀并可自动重启继续服务', async () => {
  const runner = createRuleRunner({ syncTimeoutMs: 250, askTimeoutMs: 500 });
  try {
    await assert.rejects(
      () => runner.exec('while(true) {}', {}),
      /timed out/i
    );

    await assert.rejects(
      () => runner.exec('await new Promise(() => {})', {}),
      (err) => err.code === 'RULE_TIMEOUT'
    );

    const recovered = await runner.exec('return 1 + 2;', {});
    assert.equal(recovered, 3);
  } finally {
    runner.close();
  }
});
