/* §3.6 R1 本地环回集成验收夹具（需放行 127.0.0.1 回环监听，供氢模型出货阶段运行）。
 * Run: node e:\workspace\penguin-wall2\tests\r1\run.mjs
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
    try { child.stdin.end(); } catch { /* closed */ }
    const timer = setTimeout(() => {
      try { child.kill(); } catch { /* exited */ }
      setTimeout(done, 300);
    }, timeoutMs);
  });
}

async function main() {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-r1-it-'));
  const booksDir = path.join(workDir, 'books-sources');
  const dbPath = path.join(workDir, 'core.db');
  const connFile = path.join(workDir, 'core.json');
  const token = 'r1_test_token';

  const mockSite = http.createServer((req, res) => {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    if (u.pathname === '/search') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<div class="result-item"><span class="title">R1 集成小说</span><span class="author">测试作者</span><a href="/book/1">进入</a></div>');
      return;
    }
    if (u.pathname === '/book/1') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<h1 class="book-title">R1 集成小说</h1><span class="book-author">测试作者</span><p class="intro">简介</p><div class="chapter-list"><a href="/ch/1">第一章 启程</a><a href="/ch/2">第二章 归途</a></div>');
      return;
    }
    if (u.pathname === '/ch/1') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<div id="content">集成正文第一段。<br/>【广告】第二段。</div>');
      return;
    }
    if (u.pathname === '/ch/2') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
      res.end('<div id="content">第二章正文。</div>');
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
    '--books-dir', booksDir,
    '--reader-cache-chapters', '2',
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

    const legadoSample = {
      bookSourceName: 'R1回环书源',
      bookSourceType: 0,
      bookSourceUrl: `http://127.0.0.1:${mockPort}`,
      searchUrl: '/search?q={{key}}',
      ruleSearch: { bookList: '.result-item', name: '.title@text', author: '.author@text', bookUrl: 'a@href' },
      ruleBookInfo: { name: 'h1.book-title@text', author: '.book-author@text', intro: '.intro@text' },
      ruleToc: { chapterList: '.chapter-list a', chapterName: '@text', chapterUrl: '@href' },
      ruleContent: { content: '#content@html##<br\\s*/?>##\\n' },
    };

    const preview = await reqJson(`${base}/v1/reader/sources/preview`, {
      method: 'POST', headers, body: JSON.stringify({ content: legadoSample }),
    });
    assert.equal(preview.status, 200);
    assert.equal(preview.json.convertedCount, 1);

    const imp = await reqJson(`${base}/v1/reader/sources/import`, {
      method: 'POST', headers, body: JSON.stringify({ content: legadoSample }),
    });
    assert.equal(imp.status, 200);
    assert.equal(imp.json.importedCount, 1);
    const sid = imp.json.imported[0].id;

    const sr = await reqJson(`${base}/v1/reader/search?q=${encodeURIComponent('R1')}`, { headers });
    assert.equal(sr.status, 200);
    assert.equal(sr.json.results.length, 1);

    const det = await reqJson(`${base}/v1/reader/detail?sourceId=${encodeURIComponent(sid)}&detailUrl=${encodeURIComponent(sr.json.results[0].detailUrl)}`, { headers });
    assert.equal(det.status, 200);
    assert.equal(det.json.chapters.length, 2);

    const shelf = await reqJson(`${base}/v1/reader/shelf`, {
      method: 'POST', headers, body: JSON.stringify(det.json),
    });
    assert.equal(shelf.status, 200);
    const bookId = shelf.json.id;

    await reqJson(`${base}/v1/reader/replace-rules`, {
      method: 'POST', headers, body: JSON.stringify({ name: '去广告', pattern: '【广告】', replacement: '', isRegex: false }),
    });

    const ch = await reqJson(`${base}/v1/reader/chapter`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ bookId, chapterIndex: 0, chapterUrl: det.json.chapters[0].url }),
    });
    assert.equal(ch.status, 200);
    assert.ok(ch.json.content.includes('集成正文第一段。'));
    assert.ok(!ch.json.content.includes('【广告】'));

    // GBK TXT 本地导入验证
    const gbkPath = path.join(workDir, 'gbk-novel.txt');
    // GBK: "第一章 测试" -> 不强依赖编码表，用 ASCII + UTF-8 亦同链路，这里写入 UTF-8 含章与纯 GBK 字节混测
    const gbkBytes = Buffer.concat([Buffer.from('Chapter 1\n', 'ascii'), Buffer.from([0xd6, 0xd0, 0xce, 0xc4])]);
    fs.writeFileSync(gbkPath, gbkBytes);
    const localImp = await reqJson(`${base}/v1/reader/shelf`, {
      method: 'POST', headers, body: JSON.stringify({ action: 'importLocal', path: gbkPath }),
    });
    assert.equal(localImp.status, 200);
    const localCh = await reqJson(`${base}/v1/reader/chapter`, {
      method: 'POST', headers, body: JSON.stringify({ bookId: localImp.json.id, chapterIndex: 0 }),
    });
    assert.equal(localCh.status, 200);
    assert.ok(localCh.json.content.includes('中文'));

    console.log('R1_INTEGRATION_ALL_PASS');
  } finally {
    await stopSidecar(sidecar);
    mockSite.close();
    fs.rmSync(workDir, { recursive: true, force: true });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
