import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  decodeTextBuffer,
  inspectLocalBook,
  parseZipEntries,
  readLocalChapter,
  renderMarkdownToSafeHtml,
} from '../reader-local.mjs';

function buildZip(files) {
  const localParts = [];
  const cdParts = [];
  let offset = 0;

  for (const f of files) {
    const nameBuf = Buffer.from(f.name, 'utf8');
    const rawBuf = Buffer.isBuffer(f.data) ? f.data : Buffer.from(String(f.data), 'utf8');
    const method = f.deflate ? 8 : 0;
    const compBuf = f.deflate ? zlib.deflateRawSync(rawBuf) : rawBuf;

    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(0x0800, 6);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(compBuf.length, 18);
    lh.writeUInt32LE(rawBuf.length, 22);
    lh.writeUInt16LE(nameBuf.length, 26);
    lh.writeUInt16LE(0, 28);
    localParts.push(lh, nameBuf, compBuf);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0x0800, 8);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(compBuf.length, 20);
    cd.writeUInt32LE(rawBuf.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt16LE(0, 30);
    cd.writeUInt16LE(0, 32);
    cd.writeUInt32LE(offset, 42);
    cdParts.push(cd, nameBuf);

    offset += lh.length + nameBuf.length + compBuf.length;
  }

  const cdBuf = Buffer.concat(cdParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(files.length, 8);
  eocd.writeUInt16LE(files.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...localParts, cdBuf, eocd]);
}

test('编码识别：UTF-8 BOM / 无 BOM UTF-8 / UTF-16LE / GBK', () => {
  const utf8Bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('第一章 启程', 'utf8')]);
  assert.deepEqual(decodeTextBuffer(utf8Bom), { text: '第一章 启程', encoding: 'utf-8-bom' });

  const utf8Plain = Buffer.from('第二章 星空与海', 'utf8');
  assert.deepEqual(decodeTextBuffer(utf8Plain), { text: '第二章 星空与海', encoding: 'utf-8' });

  const utf16Le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('第三章 黎明', 'utf16le')]);
  assert.deepEqual(decodeTextBuffer(utf16Le), { text: '第三章 黎明', encoding: 'utf-16le' });

  // GBK bytes for "中文" (0xD6 0xD0 0xCE 0xC4)
  const gbkBuf = Buffer.from([0xd6, 0xd0, 0xce, 0xc4]);
  const gbkRes = decodeTextBuffer(gbkBuf);
  assert.equal(gbkRes.text, '中文');
  assert.equal(gbkRes.encoding, 'gbk');
});

test('TXT 智能分章（含序言与无标题长文本自动分节）', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-rd-txt-'));
  try {
    const txtPath = path.join(tmpDir, 'novel.txt');
    fs.writeFileSync(txtPath, [
      '这是一段序言内容。',
      '',
      '第一章 风起',
      '风从海上吹来。',
      '',
      '第2章 浪涌',
      '海浪拍打礁石。',
    ].join('\n'), 'utf8');

    const info = inspectLocalBook(txtPath);
    assert.equal(info.format, 'txt');
    assert.equal(info.chapterCount, 3);
    assert.deepEqual(info.chapters.map((c) => c.title), ['序 / 前言', '第一章 风起', '第2章 浪涌']);

    const ch1 = readLocalChapter(txtPath, 1);
    assert.ok(ch1.content.includes('风从海上吹来'));

    const longPath = path.join(tmpDir, 'plain.txt');
    const para = '无标题长文段落。'.repeat(120) + '\n';
    fs.writeFileSync(longPath, para.repeat(12), 'utf8');
    const longInfo = inspectLocalBook(longPath);
    assert.ok(longInfo.chapterCount >= 2, '无标题长文应自动分节');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('零 npm EPUB 解包（Store + Deflate）与 DRM 拒绝', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-rd-epub-'));
  try {
    const epubPath = path.join(tmpDir, 'sample.epub');
    const epubBuf = buildZip([
      { name: 'mimetype', data: 'application/epub+zip', deflate: false },
      {
        name: 'META-INF/container.xml',
        data: '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
        deflate: true,
      },
      {
        name: 'OEBPS/content.opf',
        data: `<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
          <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>极光手册</dc:title><dc:creator>企鹅作者</dc:creator></metadata>
          <manifest>
            <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
            <item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/>
            <item id="ch2" href="ch2.xhtml" media-type="application/xhtml+xml"/>
          </manifest>
          <spine><itemref idref="nav"/><itemref idref="ch1"/><itemref idref="ch2"/></spine>
        </package>`,
        deflate: true,
      },
      {
        name: 'OEBPS/nav.xhtml',
        data: '<html xmlns="http://www.w3.org/1999/xhtml"><body><nav><ol><li><a href="ch1.xhtml">初遇冰原</a></li><li><a href="ch2.xhtml">星夜航行</a></li></ol></nav></body></html>',
        deflate: true,
      },
      {
        name: 'OEBPS/ch1.xhtml',
        data: '<html><head><style>body{color:red}</style></head><body><h1>初遇冰原</h1><p>第一段&amp;实体。</p><p>第二段内容。</p></body></html>',
        deflate: true,
      },
      {
        name: 'OEBPS/ch2.xhtml',
        data: '<html><body><p>第二章正文。</p></body></html>',
        deflate: false,
      },
    ]);
    fs.writeFileSync(epubPath, epubBuf);

    const entries = parseZipEntries(epubBuf);
    assert.ok(entries.has('OEBPS/content.opf'));

    const info = inspectLocalBook(epubPath);
    assert.equal(info.format, 'epub');
    assert.equal(info.name, '极光手册');
    assert.equal(info.author, '企鹅作者');
    assert.equal(info.chapterCount, 2);
    assert.deepEqual(info.chapters.map((c) => c.title), ['初遇冰原', '星夜航行']);

    const c0 = readLocalChapter(epubPath, 0);
    assert.ok(c0.content.includes('第一段&实体。'));
    assert.ok(!c0.content.includes('color:red'));

    const c1 = readLocalChapter(epubPath, 1);
    assert.equal(c1.content, '第二章正文。');

    // DRM 检测
    const drmPath = path.join(tmpDir, 'drm.epub');
    const drmBuf = buildZip([
      { name: 'META-INF/encryption.xml', data: '<encryption><EncryptedData/></encryption>', deflate: false },
      { name: 'META-INF/container.xml', data: '<container><rootfiles><rootfile full-path="content.opf"/></rootfiles></container>', deflate: false },
    ]);
    fs.writeFileSync(drmPath, drmBuf);
    assert.throws(() => inspectLocalBook(drmPath), /加密或 DRM/);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('Markdown 分章与安全 HTML 渲染（防 XSS）', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pw-rd-md-'));
  try {
    const mdPath = path.join(tmpDir, 'notes.md');
    fs.writeFileSync(mdPath, [
      '# 第一节 概览',
      '这是 **粗体** 和 `行内代码`。',
      '',
      '<script>alert(1)</script>',
      '[危险链接](javascript:alert(2))',
      '![图](./cover.png)',
      '',
      '## 第二节 代码块',
      '```js',
      '# 这里不是章节标题',
      'console.log(1);',
      '```',
    ].join('\n'), 'utf8');

    const info = inspectLocalBook(mdPath);
    assert.equal(info.format, 'md');
    assert.equal(info.chapterCount, 2);
    assert.deepEqual(info.chapters.map((c) => c.title), ['第一节 概览', '第二节 代码块']);

    const ch0 = readLocalChapter(mdPath, 0);
    assert.ok(ch0.html.includes('<strong>粗体</strong>'));
    assert.ok(ch0.html.includes('<code>行内代码</code>'));
    assert.ok(!ch0.html.includes('<script>alert(1)</script>'), '原始 HTML 标签必须转义');
    assert.ok(!ch0.html.includes('javascript:alert(2)'), 'javascript: 链接必须过滤');
    assert.ok(ch0.html.includes('file:///'), '本地相对路径图片应安全解析');

    const tableHtml = renderMarkdownToSafeHtml('| A | B |\n|---|---|\n| 1 | 2 |');
    assert.ok(tableHtml.includes('<table class="rd-md-table">'));
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
