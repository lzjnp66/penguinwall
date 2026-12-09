/* §3.6 R2 本地回环集成验收夹具（需放行 127.0.0.1 回环监听，供氢模型出货阶段运行）。
 * Run: node e:\workspace\penguin-wall2\tests\r2\run.mjs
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

async function reqRaw(url, opts = {}) {
  const res = await fetch(url, opts);
  const buf = Buffer.from(await res.arrayBuffer());
  return { status: res.status, headers: res.headers, buf, text: buf.toString('utf8') };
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
    try { child.stdin.end(); } catch { /* closed */ }
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* exited */ }
      setTimeout(done, 300);
    }, timeoutMs);
  });
}

async function main() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-r2-it-'));
  const booksDir = path.join(workDir, 'books-sources');
  const dbPath = path.join(workDir, 'core.db');
  const connFile = path.join(workDir, 'core.json');
  const token = 'r2_test_token';
  const mockPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0x03]);
  const mockMp3 = Buffer.from('ID3-R2-MOCK-TTS-AUDIO');

  const mockComicServer = http.createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    if (u.pathname === '/comic/1') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<h1 class="title">R2 漫画</h1><div class="episode-list"><a href="/ep/1">第1话</a></div>');
      return;
    }
    if (u.pathname === '/ep/1') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<div class="comic-pages"><img src="/img/1.png"><img src="/img/redir-evil.png"></div>');
      return;
    }
    if (u.pathname === '/img/1.png') {
      assert.equal(req.headers.referer, 'http://127.0.0.1/comic-ref');
      res.writeHead(200, { 'content-type': 'image/png', 'cache-control': 'public, max-age=3600' });
      res.end(mockPng);
      return;
    }
    if (u.pathname === '/img/redir-evil.png') {
      res.writeHead(302, { location: 'https://evil.outside.test/leak.png' });
      res.end();
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const mockTtsServer = http.createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    if (u.pathname === '/tts') {
      if (u.searchParams.get('text') === 'redir') {
        res.writeHead(302, { location: 'https://evil.tts.test/leak.mp3' });
        res.end();
        return;
      }
      res.writeHead(200, { 'content-type': 'audio/mpeg' });
      res.end(mockMp3);
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const comicPort = await listen(mockComicServer);
  const ttsPort = await listen(mockTtsServer);

  const sidecar = spawn(process.execPath, [
    path.join(ROOT, 'core/index.mjs'),
    '--port', '0',
    '--token', token,
    '--file', connFile,
    '--db', dbPath,
    '--books-dir', booksDir,
    '--reader-tts-http', `http://127.0.0.1:${ttsPort}/tts?text={{text}}&rate={{rate}}`,
  ], { stdio: ['pipe', 'pipe', 'pipe'] });

  try {
    let conn = null;
    for (let i = 0; i < 60; i++) {
      if (fs.existsSync(connFile)) {
        try { conn = JSON.parse(fs.readFileSync(connFile, 'utf8')); break; } catch { /* wait */ }
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    assert.ok(conn && conn.port, 'sidecar did not write connection file');
    const base = `http://127.0.0.1:${conn.port}`;
    const headers = { 'x-penguin-token': token, 'content-type': 'application/json' };

    // 1. 漫画源导入、抓话、防盗链图片代理、302 拦截
    const comicSource = {
      schema: 'penguin.book.source/1',
      id: 'r2-comic-it',
      name: 'R2集成漫画',
      type: 'comic',
      enabled: true,
      baseUrl: `http://127.0.0.1:${comicPort}`,
      allowedHosts: ['127.0.0.1'],
      headers: { Referer: 'http://127.0.0.1/comic-ref' },
      detail: { name: '@css:h1.title@text' },
      toc: { list: '@css:.episode-list a', name: '@text', url: '@href' },
      content: { text: null, images: '@css:.comic-pages img@src' },
    };
    const imp = await reqRaw(`${base}/v1/reader/sources/import`, {
      method: 'POST', headers, body: JSON.stringify({ content: comicSource }),
    });
    assert.equal(imp.status, 200);

    const det = await reqRaw(`${base}/v1/reader/detail?sourceId=r2-comic-it&detailUrl=${encodeURIComponent(`http://127.0.0.1:${comicPort}/comic/1`)}`, { headers });
    assert.equal(det.status, 200);
    const detJson = JSON.parse(det.text);

    const ch = await reqRaw(`${base}/v1/reader/chapter`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ sourceId: 'r2-comic-it', chapterIndex: 0, chapterUrl: detJson.chapters[0].url }),
    });
    assert.equal(ch.status, 200);
    const chJson = JSON.parse(ch.text);
    assert.equal(chJson.comicPages.length, 2);

    const imgOk = await reqRaw(`${base}${chJson.comicPages[0].proxyPath}&token=${token}`);
    assert.equal(imgOk.status, 200);
    assert.equal(imgOk.headers.get('cache-control'), 'no-store');
    assert.deepEqual(imgOk.buf, mockPng);

    const imgBlocked = await reqRaw(`${base}${chJson.comicPages[1].proxyPath}&token=${token}`);
    assert.equal(imgBlocked.status, 403);
    assert.equal(JSON.parse(imgBlocked.text).blockedHost, 'evil.outside.test');

    // 2. 本地 PDF 导入与 Range 206
    const pdfPath = path.join(workDir, 'manual.pdf');
    const pdfData = Buffer.from('%PDF-1.7\n1 0 obj<<>>endobj\n%%EOF\n', 'latin1');
    fs.writeFileSync(pdfPath, pdfData);
    const pdfImp = await reqRaw(`${base}/v1/reader/shelf`, {
      method: 'POST', headers, body: JSON.stringify({ action: 'importLocal', path: pdfPath }),
    });
    assert.equal(pdfImp.status, 200);
    const pdfBookId = JSON.parse(pdfImp.text).id;

    const pdfCh = await reqRaw(`${base}/v1/reader/chapter`, {
      method: 'POST', headers, body: JSON.stringify({ bookId: pdfBookId, chapterIndex: 0 }),
    });
    const pdfChJson = JSON.parse(pdfCh.text);
    const pdfRange = await reqRaw(`${base}${pdfChJson.pdfUrl}&token=${token}`, { headers: { Range: 'bytes=0-7' } });
    assert.equal(pdfRange.status, 206);
    assert.equal(pdfRange.text, '%PDF-1.7');

    // 3. HTTP TTS 代理与 302 越界拦截
    const ttsOk = await reqRaw(`${base}/v1/reader/tts/speak`, {
      method: 'POST', headers, body: JSON.stringify({ text: '听书测试', rate: 1 }),
    });
    assert.equal(ttsOk.status, 200);
    assert.deepEqual(ttsOk.buf, mockMp3);

    const ttsBlocked = await reqRaw(`${base}/v1/reader/tts/speak`, {
      method: 'POST', headers, body: JSON.stringify({ text: 'redir' }),
    });
    assert.equal(ttsBlocked.status, 403);
    assert.equal(JSON.parse(ttsBlocked.text).blockedHost, 'evil.tts.test');

    console.log('R2_INTEGRATION_ALL_PASS');
  } finally {
    await stopSidecar(sidecar);
    mockComicServer.close();
    mockTtsServer.close();
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
