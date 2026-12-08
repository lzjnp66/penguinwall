import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { EventEmitter } from 'node:events';
import { fileURLToPath } from 'node:url';
import { openStore } from '../store.mjs';
import { createVideo } from '../video.mjs';
import { createApi } from '../api.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function makeMockRes() {
  return {
    statusCode: 0,
    headers: {},
    body: '',
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    writeHead(status, hdrs) {
      this.statusCode = status;
      if (hdrs) Object.assign(this.headers, hdrs);
    },
    end(chunk) { if (chunk) this.body += chunk.toString(); },
    json() { return this.body ? JSON.parse(this.body) : null; },
  };
}

function makeMockReq(method, url, headers = {}, bodyObj = null) {
  const req = new EventEmitter();
  req.method = method;
  req.url = url;
  req.headers = Object.assign({}, headers);
  req.destroy = () => {};
  process.nextTick(() => {
    if (bodyObj !== null) req.emit('data', Buffer.from(JSON.stringify(bodyObj), 'utf8'));
    req.emit('end');
  });
  return req;
}

function listTables(store) {
  return store.db.prepare("select name from sqlite_master where type='table' order by name").all().map((r) => r.name);
}

test('零表基线与 video_enabled=0 开关隔离', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-vid-off-'));
  const store = openStore(':memory:');
  try {
    const initialTables = listTables(store);
    assert.ok(!initialTables.some((t) => t.startsWith('video_')), '初始 core.db 不得建任何 video_* 表');

    const vidOff = createVideo({ store, sourcesDir: tmpDir, enabled: false });
    assert.throws(() => vidOff.listSources(), (e) => e.code === 'VIDEO_DISABLED');

    const api = createApi({
      store,
      token: 'tok',
      startedAt: Date.now(),
      version: 'test/1',
      video: vidOff,
      videoProxy: vidOff.proxy,
      videoEnabled: false,
    });

    const r1 = makeMockRes();
    await api(makeMockReq('GET', '/v1/video/status?token=tok'), r1);
    assert.equal(r1.statusCode, 200);
    assert.equal(r1.json().enabled, false);

    const r2 = makeMockRes();
    await api(makeMockReq('GET', '/v1/video/sources?token=tok'), r2);
    assert.equal(r2.statusCode, 503);
    assert.equal(r2.json().disabled, true);

    assert.deepEqual(listTables(store), initialTables, 'video_enabled=0 时不得建任何 video_* 表');
  } finally {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('源导入/订阅/发现/并发聚合搜索/详情/播放/历史收藏全闭环', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-vid-e2e-'));
  const store = openStore(':memory:');
  const sample = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/samples/example-video-source.json'), 'utf8'));
  const second = {
    schema: 'penguin.video.source/1',
    id: 'blocked-src',
    name: '越界测试源',
    group: '测试',
    enabled: true,
    baseUrl: 'https://good.example.net',
    allowedHosts: ['good.example.net'],
    search: {
      url: '{{baseUrl}}/search?q={{key}}',
      list: '$.items[*]',
      name: '$.title',
      detailId: '$.id',
    },
  };

  const mockTransport = async (u) => {
    if (u === 'https://subs.example.org/pack.json') {
      return { statusCode: 200, headers: {}, body: JSON.stringify([sample, second]) };
    }
    if (u.startsWith('https://api.example.com/api.php/provide/vod/?ac=list')) {
      return {
        statusCode: 200,
        headers: {},
        body: JSON.stringify({
          class: [{ type_id: 1, type_name: '科幻' }],
          list: [{ vod_id: 10, vod_name: '流浪地球', vod_pic: '/img/10.jpg', vod_remarks: 'HD' }],
        }),
      };
    }
    if (u.includes('ac=detail&t=1')) {
      return {
        statusCode: 200,
        headers: {},
        body: JSON.stringify({
          list: [{ vod_id: 10, vod_name: '流浪地球', vod_pic: 'https://img.cdn.example.com/10.jpg', vod_remarks: 'HD' }],
        }),
      };
    }
    if (u.includes('ac=detail&wd=')) {
      return {
        statusCode: 200,
        headers: {},
        body: JSON.stringify({
          list: [{ vod_id: 10, vod_name: '流浪地球', vod_pic: 'https://img.cdn.example.com/10.jpg', vod_remarks: '4K' }],
        }),
      };
    }
    if (u.includes('ac=detail&ids=10')) {
      return {
        statusCode: 200,
        headers: {},
        body: JSON.stringify({
          list: [{
            vod_id: 10,
            vod_name: '流浪地球',
            vod_content: '<p>简介内容</p>',
            vod_play_from: '专线A$$$专线B',
            vod_play_url: '第1集$https://v.cdn.example.com/1.m3u8#第2集$https://v.cdn.example.com/2.m3u8$$$HD$https://v.cdn.example.com/hd.m3u8',
          }],
        }),
      };
    }
    if (u.startsWith('https://good.example.net/search')) {
      return { statusCode: 302, headers: { location: 'https://bad-jump.evil.com/x' }, body: '' };
    }
    return { statusCode: 404, headers: {}, body: '' };
  };

  const video = createVideo({
    store,
    sourcesDir: tmpDir,
    enabled: true,
    transport: mockTransport,
  });

  try {
    // 1. 订阅导入（含视频源落盘与 video_subscription 懒建表）
    const subRes = await video.subscribeUrl('https://subs.example.org/pack.json', '测试订阅');
    assert.equal(subRes.importedCount, 2);
    assert.equal(video.listSources().length, 2);

    // 2. 发现
    const exp = await video.explore({ sourceId: 'example-cms', page: 1 });
    assert.equal(exp.categories.length, 1);
    assert.equal(exp.items[0].name, '流浪地球');

    // 3. 并发聚合搜索（example-cms 成功，blocked-src 302 越界被隔离记录）
    const sr = await video.search({ query: '流浪地球' });
    assert.equal(sr.results.length, 1);
    assert.equal(sr.sourceStatus.length, 2);
    const badSt = sr.sourceStatus.find((s) => s.sourceId === 'blocked-src');
    assert.equal(badSt.ok, false);
    assert.equal(badSt.blockedHost, 'bad-jump.evil.com');

    // 4. 详情与 @js: 多线路选集
    const det = await video.detail({ sourceId: 'example-cms', detailId: '10' });
    assert.equal(det.intro, '简介内容');
    assert.deepEqual(det.lines, ['专线A', '专线B']);
    assert.equal(det.episodes[0].length, 2);

    // 5. 播放会话
    const played = await video.play({ sourceId: 'example-cms', detailId: '10', lineIndex: 0, epIndex: 1 });
    assert.equal(played.mode, 'proxy');
    assert.equal(played.isHls, true);
    assert.ok(played.proxyPath.includes('/v1/video/hls?sid='));

    // 6. 历史与收藏
    video.saveHistory({ sourceId: 'example-cms', detailId: '10', name: '流浪地球', epIndex: 1, positionSec: 123.5 });
    assert.equal(video.listHistory()[0].positionSec, 123.5);
    video.toggleFavorite({ sourceId: 'example-cms', detailId: '10', name: '流浪地球' }, false);
    assert.equal(video.listFavorites().length, 1);
  } finally {
    video.close();
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('C# 5 严格红线、pack.py 禁包校验与示例模板零真实源', () => {
  for (const rel of ['src/Core.cs', 'src/Engine.cs', 'src/MainWindow.cs', 'src/MainWindow.State.cs', 'src/MainWindow.Commands.cs', 'src/MainWindow.Video.cs']) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const stripped = src
      .replace(/\/\/.*$/gm, '')
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .replace(/"(?:\\.|[^"\\])*"/g, '""');
    assert.ok(!/\$""/.test(stripped), rel + ' 禁止使用 C# 6 字符串插值');
    assert.ok(!/\?\./.test(stripped), rel + ' 禁止使用 C# 6 空条件运算符');
    assert.ok(!/\?\?=/.test(stripped), rel + ' 禁止使用 C# 8 空合并赋值');
    assert.ok(!/\bout\s+var\b/.test(stripped), rel + ' 禁止使用 C# 7 out var');
  }

  const packPy = fs.readFileSync(path.resolve(ROOT, '../pack.py'), 'utf8');
  assert.ok(packPy.includes("'video/'"), 'pack.py 必须禁止打包 video/ 目录');

  const sampleText = fs.readFileSync(path.join(ROOT, 'docs/samples/example-video-source.json'), 'utf8');
  const sampleJson = JSON.parse(sampleText);
  assert.equal(sampleJson.schema, 'penguin.video.source/1');
  for (const m of sampleText.matchAll(/https?:\/\/([a-z0-9.-]+)/gi)) {
    assert.ok(m[1].endsWith('example.com'), '示例模板只能出现 example.com 占位域名: ' + m[1]);
  }
});
