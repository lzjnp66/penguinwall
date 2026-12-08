/* §3.5 V2 本地环回集成验收夹具（需放行 127.0.0.1 回环监听，供氢模型出货阶段运行）。
 * Run: node e:\workspace\penguin-wall2\tests\v2\run.mjs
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
      try { child.kill(); } catch { /* already exited */ }
      setTimeout(done, 300);
    }, timeoutMs);
  });
}

async function startSidecar({ workDir, token, extraArgs = [] }) {
  const sourcesDir = path.join(workDir, 'sources');
  const dbPath = path.join(workDir, 'core.db');
  const connFile = path.join(workDir, 'core.json');
  const child = spawn(process.execPath, [
    path.join(ROOT, 'core/index.mjs'),
    '--port', '0',
    '--token', token,
    '--file', connFile,
    '--db', dbPath,
    '--video-dir', sourcesDir,
    '--no-audio',
    ...extraArgs,
  ], { stdio: ['pipe', 'pipe', 'pipe'] });
  let stderrLog = '';
  child.stdout.resume();
  child.stderr.on('data', (chunk) => { stderrLog += chunk.toString('utf8'); });

  let conn = null;
  for (let i = 0; i < 40; i++) {
    if (fs.existsSync(connFile)) {
      conn = JSON.parse(fs.readFileSync(connFile, 'utf8'));
      break;
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  assert.ok(conn && conn.port > 0, `sidecar did not start${stderrLog ? `: ${stderrLog.trim()}` : ''}`);
  return { child, base: `http://127.0.0.1:${conn.port}` };
}

async function main() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-v2-it-'));
  const token = 'v2_test_token';

  const mockSite = http.createServer((req, res) => {
    const reqUrl = new URL(req.url || '/', 'http://127.0.0.1');
    const pathname = reqUrl.pathname;
    if (pathname === '/detail') {
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify({
        name: 'V2 嗅探增强片',
        subs: [{ label: '中文字幕', url: '/sub/ep1.srt', lang: 'zh' }],
        eps: ['第1集$/watch/1'],
      }));
      return;
    }
    if (pathname === '/sub/ep1.srt') {
      res.writeHead(200, { 'content-type': 'text/plain; charset=utf-8' });
      res.end('1\n00:00:02,000 --> 00:00:05,500\n<b>V2 字幕测试</b>\n');
      return;
    }
    if (pathname === '/dm/source') {
      res.writeHead(200, { 'content-type': 'application/xml; charset=utf-8' });
      res.end('<i><d p="4.5,5,25,16711680">源通道弹幕</d></i>');
      return;
    }
    if (pathname === '/dm/third') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ data: [[6.0, 0, '#ffffff', 'u1', '第三方弹幕命中']] }));
      return;
    }
    if (pathname === '/dm/evil-jump') {
      res.writeHead(302, { location: 'https://evil.invalid/dm.json' });
      res.end();
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });

  const mockPort = await listen(mockSite);
  const hdr = { 'x-penguin-token': token, 'content-type': 'application/json' };
  let sidecar = null;
  let sidecar2 = null;

  try {
    const dir1 = path.join(workDir, 'run1');
    fs.mkdirSync(dir1, { recursive: true });
    const s1 = await startSidecar({
      workDir: dir1,
      token,
      extraArgs: ['--video-danmaku-api', `http://127.0.0.1:${mockPort}/dm/third`],
    });
    sidecar = s1.child;
    const base = s1.base;

    const imp = await reqJson(`${base}/v1/video/sources/import`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify([
        {
          schema: 'penguin.video.source/1',
          id: 'it-sniff',
          name: 'V2 嗅探源',
          baseUrl: `http://127.0.0.1:${mockPort}`,
          allowedHosts: ['127.0.0.1'],
          headers: { Referer: `http://127.0.0.1:${mockPort}/watch/1` },
          detail: {
            url: '{{baseUrl}}/detail?id={{detailId}}',
            name: '$.name',
            episodes: '$.eps[*]',
            subtitles: { list: '$.subs[*]', label: '$.label', url: '$.url', lang: '$.lang' },
          },
          play: { mode: 'sniff', match: '\\.m3u8', timeoutMs: 9000 },
          danmaku: '{{baseUrl}}/dm/source',
        },
        {
          schema: 'penguin.video.source/1',
          id: 'it-nodm',
          name: 'V2 无弹幕源',
          baseUrl: `http://127.0.0.1:${mockPort}`,
          allowedHosts: ['127.0.0.1'],
          play: { mode: 'direct' },
        },
      ]),
    });
    assert.equal(imp.status, 200);
    assert.equal(imp.json.importedCount, 2);

    // 1. 详情提取外挂字幕列表
    const det = await reqJson(`${base}/v1/video/detail?sourceId=it-sniff&detailId=1`, { headers: hdr });
    assert.equal(det.status, 200);
    assert.equal(det.json.subtitles.length, 1);

    // 2. 嗅探播放元信息
    const play = await reqJson(`${base}/v1/video/play`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ sourceId: 'it-sniff', detailId: '1', lineIndex: 0, epIndex: 0 }),
    });
    assert.equal(play.status, 200);
    assert.equal(play.json.mode, 'sniff');
    assert.equal(play.json.timeoutMs, 9000);
    assert.deepEqual(play.json.allowedHosts, ['127.0.0.1']);

    // 3. 注册会话 + external-info 提取真实流与头
    const sess = await reqJson(`${base}/v1/video/session`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({
        sourceId: 'it-sniff',
        url: `http://127.0.0.1:${mockPort}/media/ep1.m3u8`,
        headers: { Referer: `http://127.0.0.1:${mockPort}/watch/1` },
      }),
    });
    assert.equal(sess.status, 200);
    const ext = await reqJson(`${base}/v1/video/external-info?sid=${encodeURIComponent(sess.json.sessionId)}`, { headers: hdr });
    assert.equal(ext.status, 200);
    assert.equal(ext.json.url, `http://127.0.0.1:${mockPort}/media/ep1.m3u8`);
    assert.equal(ext.json.headers.referer, `http://127.0.0.1:${mockPort}/watch/1`);

    // 4. 外挂字幕拉取 + 越界拦截
    const sub = await reqJson(`${base}/v1/video/subtitle`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ sourceId: 'it-sniff', url: det.json.subtitles[0].url }),
    });
    assert.equal(sub.status, 200);
    assert.equal(sub.json.cues[0].text, 'V2 字幕测试');

    const subBlocked = await reqJson(`${base}/v1/video/subtitle`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ sourceId: 'it-sniff', url: 'https://evil.invalid/a.srt' }),
    });
    assert.equal(subBlocked.status, 403);
    assert.equal(subBlocked.json.blockedHost, 'evil.invalid');

    // 5. 双通道弹幕 + 302 越界拦截
    const dmSrc = await reqJson(`${base}/v1/video/danmaku`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ sourceId: 'it-sniff', detailId: '1' }),
    });
    assert.equal(dmSrc.status, 200);
    assert.equal(dmSrc.json.channel, 'source');
    assert.equal(dmSrc.json.items[0].text, '源通道弹幕');

    const dmThird = await reqJson(`${base}/v1/video/danmaku`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ sourceId: 'it-nodm', title: '测试片', episodeName: '第1集' }),
    });
    assert.equal(dmThird.status, 200);
    assert.equal(dmThird.json.channel, 'third_party');
    assert.equal(dmThird.json.items[0].text, '第三方弹幕命中');

    const dmBlocked = await reqJson(`${base}/v1/video/danmaku`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({
        sourceId: 'it-nodm',
        danmakuApi: `http://127.0.0.1:${mockPort}/dm/evil-jump`,
      }),
    });
    assert.equal(dmBlocked.status, 403);
    assert.equal(dmBlocked.json.blockedHost, 'evil.invalid');

    // 6. 片头片尾跳过持久化
    const skipSet = await reqJson(`${base}/v1/video/skip`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ key: 'it-sniff:1', introSec: 88, outroSec: 120 }),
    });
    assert.equal(skipSet.status, 200);
    const skipGet = await reqJson(`${base}/v1/video/skip?key=${encodeURIComponent('it-sniff:1')}`, { headers: hdr });
    assert.equal(skipGet.status, 200);
    assert.equal(skipGet.json.introSec, 88);
    assert.equal(skipGet.json.outroSec, 120);

    await stopSidecar(sidecar);
    sidecar = null;

    // 7. --no-video-sniff 回滚开关验证
    const dir2 = path.join(workDir, 'run2');
    fs.mkdirSync(dir2, { recursive: true });
    const s2 = await startSidecar({
      workDir: dir2,
      token,
      extraArgs: ['--no-video-sniff'],
    });
    sidecar2 = s2.child;
    await reqJson(`${s2.base}/v1/video/sources/import`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({
        schema: 'penguin.video.source/1',
        id: 'it-sniff-off',
        name: 'V2 嗅探关闭',
        baseUrl: `http://127.0.0.1:${mockPort}`,
        allowedHosts: ['127.0.0.1'],
        play: { mode: 'sniff' },
      }),
    });
    const denied = await reqJson(`${s2.base}/v1/video/play`, {
      method: 'POST',
      headers: hdr,
      body: JSON.stringify({ sourceId: 'it-sniff-off', episodeUrl: `http://127.0.0.1:${mockPort}/watch/1` }),
    });
    assert.equal(denied.status, 403);
    assert.equal(denied.json.sniffDisabled, true);

    console.log('V2 integration test PASS');
  } finally {
    await stopSidecar(sidecar);
    await stopSidecar(sidecar2);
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
