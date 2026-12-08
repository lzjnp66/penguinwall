/* §3.5 V1 本地环回集成验收夹具（需放行 127.0.0.1 回环监听，供氢模型出货阶段运行）。
 * Run: node e:\workspace\penguin-wall2\tests\v1\run.mjs
 */

import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => resolve(server.address().port));
  });
}

async function reqJson(url, opts = {}) {
  const res = await fetch(url, opts);
  const text = await res.text();
  return { status: res.status, json: JSON.parse(text), text };
}

async function stopSidecar(child, timeoutMs = 3000) {
  if (!child || (child.exitCode !== null || child.signalCode !== null)) return;
  await new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve();
    };
    child.once('close', done);
    try { child.stdin.end(); } catch { /* stdin already closed */ }
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* process already exited */ }
      setTimeout(done, 300);
    }, timeoutMs);
  });
}

async function main() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-v1-it-'));
  const sourcesDir = path.join(workDir, 'sources');
  const dbPath = path.join(workDir, 'core.db');
  const connFile = path.join(workDir, 'core.json');
  const token = 'v1_test_token';

  const mockSite = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = reqUrl.pathname;
    if (pathname === '/cms/list') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        class: [{ type_id: 1, type_name: '动作' }],
        list: [{ vod_id: 77, vod_name: 'V1 集成片', vod_pic: '/p.jpg', vod_remarks: 'HD' }],
      }));
      return;
    }
    if (req.url === '/cms/detail?id=77') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        list: [{
          vod_id: 77,
          vod_name: 'V1 集成片',
          vod_content: '<b>简介</b>',
          vod_play_from: '主线',
          vod_play_url: '第1集$' + '/media/play.m3u8',
        }],
      }));
      return;
    }
    if (req.url === '/media/play.m3u8') {
      res.writeHead(200, { 'content-type': 'application/vnd.apple.mpegurl' });
      res.end([
        '#EXTM3U',
        '#EXT-X-TARGETDURATION:10',
        '#EXTINF:10.0,',
        '/media/seg1.ts',
        '#EXT-X-DISCONTINUITY',
        '#EXTINF:4.0,',
        '/ads/ad1.ts',
        '#EXT-X-DISCONTINUITY',
        '#EXTINF:10.0,',
        '/media/seg2.ts',
        '#EXT-X-ENDLIST',
      ].join('\n'));
      return;
    }
    if (req.url === '/media/seg1.ts') {
      res.writeHead(200, { 'content-type': 'video/mp2t' });
      res.end(Buffer.from('SEG1BYTES'));
      return;
    }
    if (pathname === '/html/search') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<ul class="res"><li><a href="/vod/88">HTML 搜索命中</a></li></ul>');
      return;
    }
    if (req.url === '/jump-evil') {
      res.writeHead(302, { location: 'https://evil.invalid/blocked' });
      res.end();
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });

  const mockPort = await listen(mockSite);
  const sidecar = spawn(process.execPath, [
    path.join(ROOT, 'core/index.mjs'),
    '--port', '0',
    '--token', token,
    '--file', connFile,
    '--db', dbPath,
    '--video-dir', sourcesDir,
    '--no-audio',
  ], { stdio: ['pipe', 'pipe', 'pipe'] });
  let stderrLog = '';
  sidecar.stdout.resume();
  sidecar.stderr.on('data', (chunk) => { stderrLog += chunk.toString('utf8'); });

  try {
    let conn = null;
    for (let i = 0; i < 40; i++) {
      if (fs.existsSync(connFile)) {
        conn = JSON.parse(fs.readFileSync(connFile, 'utf8'));
        break;
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(conn && conn.port > 0, `sidecar did not start${stderrLog ? `: ${stderrLog.trim()}` : ''}`);
    const base = `http://127.0.0.1:${conn.port}`;
    const hdr = { 'x-penguin-token': token, 'content-type': 'application/json' };

    const src1 = {
      schema: 'penguin.video.source/1',
      id: 'it-cms',
      name: '集成 CMS',
      enabled: true,
      baseUrl: `http://127.0.0.1:${mockPort}`,
      allowedHosts: ['127.0.0.1'],
      explore: {
        url: '{{baseUrl}}/cms/list',
        categories: '$.class[*]',
        categoryName: '$.type_name',
        categoryId: '$.type_id',
        list: '$.list[*]',
        name: '$.vod_name',
        cover: '$.vod_pic',
        remark: '$.vod_remarks',
        detailId: '$.vod_id',
      },
      search: {
        url: '{{baseUrl}}/html/search?q={{key}}',
        list: '@css:ul.res > li',
        name: '@css:a@text',
        detailId: '@css:a@href',
      },
      detail: {
        url: '{{baseUrl}}/cms/detail?id={{detailId}}',
        intro: '$.list[0].vod_content##<[^>]+>##',
        lines: "@js: result.list[0].vod_play_from.split('$$$')",
        episodes: "@js: result.list[0].vod_play_url.split('$$$').map(l => l.split('#').map(e => { const [n, u] = e.split('$'); return { name: n, url: u }; }))",
      },
      play: { mode: 'direct' },
    };

    const imp = await reqJson(`${base}/v1/video/sources/import`, {
      method: 'POST', headers: hdr, body: JSON.stringify(src1),
    });
    assert.equal(imp.status, 200);
    assert.equal(imp.json.importedCount, 1);

    const exp = await reqJson(`${base}/v1/video/explore?sourceId=it-cms`, { headers: hdr });
    assert.equal(exp.status, 200);
    assert.equal(exp.json.items[0].name, 'V1 集成片');

    const sr = await reqJson(`${base}/v1/video/search?q=test`, { headers: hdr });
    assert.equal(sr.status, 200);
    assert.equal(sr.json.results[0].name, 'HTML 搜索命中');

    const play = await reqJson(`${base}/v1/video/play`, {
      method: 'POST', headers: hdr,
      body: JSON.stringify({ sourceId: 'it-cms', detailId: '77', lineIndex: 0, epIndex: 0 }),
    });
    assert.equal(play.status, 200);

    const m3u8Res = await fetch(`${base}${play.json.proxyPath}&token=${encodeURIComponent(token)}`);
    assert.equal(m3u8Res.status, 200);
    const m3u8Body = await m3u8Res.text();
    assert.ok(!m3u8Body.includes('ad1.ts'), '插播广告切片应被过滤');
    assert.ok(m3u8Body.includes('seg1.ts') && m3u8Body.includes('seg2.ts'));

    // 验证 302 越界返回 403
    const sessEvil = await reqJson(`${base}/v1/video/session`, {
      method: 'POST', headers: hdr,
      body: JSON.stringify({ sourceId: 'it-cms', url: `http://127.0.0.1:${mockPort}/jump-evil` }),
    });
    assert.equal(sessEvil.status, 200);
    const blocked = await reqJson(`${base}${sessEvil.json.proxyPath}&token=${encodeURIComponent(token)}`);
    assert.equal(blocked.status, 403);
    assert.equal(blocked.json.blockedHost, 'evil.invalid');

    console.log('V1 integration test PASS');
  } finally {
    await stopSidecar(sidecar);
    if (typeof mockSite.closeAllConnections === 'function') mockSite.closeAllConnections();
    await new Promise((r) => mockSite.close(() => r()));
    try {
      fs.rmSync(workDir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    } catch { /* ignore leftover temp lock on Windows */ }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
