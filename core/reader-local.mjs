/* 本地电子书零 npm 解析器（§3.6 R1/R2：TXT / EPUB / Markdown / PDF）。
 *
 * 严格约束：
 *   - 仅使用 Node 内置模块（node:fs / node:path / node:zlib）；
 *   - 只读取原文件路径，绝不复制原文件到软件目录；
 *   - EPUB 仅按需解压目录与当前阅读章节，检测到加密/DRM 明确报错不崩溃；
 *   - PDF 仅校验前 1024 字节 %PDF- 魔数，不整本读入内存。
 */

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CACHE_LIMIT = 16;
const bookCache = new Map();

const CHAPTER_HEADING_RE = /^(?:第[零一二三四五六七八九十百千万两0-9]{1,9}[章节回卷集部篇](?:[：\s:、.\-—].*)?|Chapter\s+\d+(?:[：\s:.\-—].*)?|(?:序章|楔子|前言|引子|尾声|番外|终章|后记)(?:[：\s:、.\-—].*)?)$/i;

const HTML_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ldquo: '“',
  rdquo: '”',
  lsquo: '‘',
  rsquo: '’',
  hellip: '…',
  mdash: '—',
  ndash: '–',
};

// ---------------------------------------------------------------- 编码识别与解码

export function decodeTextBuffer(buf) {
  const buffer = Buffer.isBuffer(buf) ? buf : Buffer.from(buf || '');
  if (buffer.length === 0) return { text: '', encoding: 'utf-8' };

  // 1. BOM 检测
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    return { text: buffer.subarray(3).toString('utf8'), encoding: 'utf-8-bom' };
  }
  if (buffer.length >= 2 && buffer[0] === 0xff && buffer[1] === 0xfe) {
    return { text: new TextDecoder('utf-16le').decode(buffer.subarray(2)), encoding: 'utf-16le' };
  }
  if (buffer.length >= 2 && buffer[0] === 0xfe && buffer[1] === 0xff) {
    return { text: new TextDecoder('utf-16be').decode(buffer.subarray(2)), encoding: 'utf-16be' };
  }

  // 2. 无 BOM 时做严格 UTF-8 校验
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(buffer);
    return { text, encoding: 'utf-8' };
  } catch { /* fall through to GBK */ }

  // 3. 回落 GBK / GB18030
  try {
    const text = new TextDecoder('gbk', { fatal: true }).decode(buffer);
    return { text, encoding: 'gbk' };
  } catch { /* fall through to gb18030 */ }

  try {
    const text = new TextDecoder('gb18030').decode(buffer);
    return { text, encoding: 'gb18030' };
  } catch {
    return { text: buffer.toString('utf8'), encoding: 'utf-8-lossy' };
  }
}

export function detectBookFormat(filePath) {
  const ext = path.extname(String(filePath || '')).toLowerCase();
  if (ext === '.txt') return 'txt';
  if (ext === '.epub') return 'epub';
  if (ext === '.md' || ext === '.markdown') return 'md';
  if (ext === '.pdf') return 'pdf';
  return '';
}

function cacheKey(filePath, stat) {
  return `${path.resolve(filePath)}|${stat.size}|${Math.trunc(stat.mtimeMs)}`;
}

function getCached(key) {
  if (!bookCache.has(key)) return null;
  const val = bookCache.get(key);
  bookCache.delete(key);
  bookCache.set(key, val);
  return val;
}

function setCached(key, val) {
  if (bookCache.has(key)) bookCache.delete(key);
  bookCache.set(key, val);
  if (bookCache.size > CACHE_LIMIT) {
    const oldest = bookCache.keys().next().value;
    bookCache.delete(oldest);
  }
}

// ---------------------------------------------------------------- TXT 分章

function splitTxtChapters(rawText) {
  const text = String(rawText || '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const headings = [];
  let offset = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (trimmed.length > 0 && trimmed.length <= 60 && CHAPTER_HEADING_RE.test(trimmed)) {
      headings.push({ title: trimmed, offset });
    }
    offset += line.length + 1;
  }

  const chapters = [];
  if (headings.length > 0) {
    if (headings[0].offset > 0 && text.slice(0, headings[0].offset).trim().length > 0) {
      chapters.push({
        index: 0,
        title: '序 / 前言',
        start: 0,
        end: headings[0].offset,
      });
    }
    for (let i = 0; i < headings.length; i++) {
      const start = headings[i].offset;
      const end = i + 1 < headings.length ? headings[i + 1].offset : text.length;
      chapters.push({
        index: chapters.length,
        title: headings[i].title,
        start,
        end,
      });
    }
    return { text, chapters };
  }

  // 无明显章节标题：按约 8000 字在段落边界自动分节
  const CHUNK_SIZE = 8000;
  if (text.length <= CHUNK_SIZE) {
    return {
      text,
      chapters: [{ index: 0, title: '正文', start: 0, end: text.length }],
    };
  }

  let cursor = 0;
  let sec = 1;
  while (cursor < text.length) {
    let end = Math.min(text.length, cursor + CHUNK_SIZE);
    if (end < text.length) {
      const nl = text.indexOf('\n', end);
      if (nl > 0 && nl - end < 600) end = nl + 1;
    }
    chapters.push({
      index: sec - 1,
      title: `第 ${sec} 节`,
      start: cursor,
      end,
    });
    cursor = end;
    sec++;
  }
  return { text, chapters };
}

// ---------------------------------------------------------------- Markdown 解析与安全渲染

function splitMarkdownChapters(rawText, fallbackName) {
  const text = String(rawText || '').replace(/\r\n?/g, '\n');
  const lines = text.split('\n');
  const headings = [];
  let inFence = false;
  let offset = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (/^```|^~~~/.test(trimmed)) {
      inFence = !inFence;
    } else if (!inFence) {
      const m = /^(#{1,2})\s+(.+?)\s*#*$/.exec(trimmed);
      if (m) headings.push({ title: m[2].trim(), offset });
    }
    offset += line.length + 1;
  }

  if (headings.length < 2) {
    const title = headings.length === 1 ? headings[0].title : (fallbackName || '正文');
    return {
      text,
      chapters: [{ index: 0, title, start: 0, end: text.length }],
    };
  }

  const chapters = [];
  if (headings[0].offset > 0 && text.slice(0, headings[0].offset).trim().length > 0) {
    chapters.push({ index: 0, title: '前言', start: 0, end: headings[0].offset });
  }
  for (let i = 0; i < headings.length; i++) {
    const start = headings[i].offset;
    const end = i + 1 < headings.length ? headings[i + 1].offset : text.length;
    chapters.push({ index: chapters.length, title: headings[i].title, start, end });
  }
  return { text, chapters };
}

function escapeHtml(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sanitizeHref(rawUrl, baseDir, isImage = false) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  const low = s.toLowerCase();
  if (low.startsWith('javascript:') || low.startsWith('vbscript:') || low.startsWith('data:text/html')) {
    return '';
  }
  if (/^https?:\/\//i.test(s) || (!isImage && s.startsWith('#'))) return s;
  if (isImage && /^data:image\/(?:png|jpe?g|gif|webp|bmp);base64,/i.test(s)) return s;
  if (baseDir && !/^[a-z]+:/i.test(s)) {
    const clean = s.split('#')[0].split('?')[0];
    const resolved = path.resolve(baseDir, clean);
    const root = path.resolve(baseDir);
    if (resolved === root || resolved.startsWith(root + path.sep)) {
      return 'file:///' + resolved.replace(/\\/g, '/');
    }
  }
  return '';
}

function renderInlineMarkdown(escapedLine, baseDir) {
  const codeSpans = [];
  let s = escapedLine.replace(/`([^`]+)`/g, (_m, code) => {
    const token = `\u0000CODE${codeSpans.length}\u0000`;
    codeSpans.push(`<code>${code}</code>`);
    return token;
  });

  // 图片 ![alt](src)
  s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (_m, alt, src) => {
    const safeSrc = sanitizeHref(src, baseDir, true);
    if (!safeSrc) return alt;
    return `<img class="rd-md-img" src="${escapeHtml(safeSrc)}" alt="${alt}">`;
  });

  // 链接 [text](href)
  s = s.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_m, label, href) => {
    const safeHref = sanitizeHref(href, baseDir, false);
    if (!safeHref) return label;
    return `<a href="${escapeHtml(safeHref)}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });

  s = s.replace(/\*\*([^*]+)\*\*|__([^_]+)__/g, (_m, a, b) => `<strong>${a || b}</strong>`);
  s = s.replace(/\*([^*]+)\*|_([^_]+)_/g, (_m, a, b) => `<em>${a || b}</em>`);
  s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');

  return s.replace(/\u0000CODE(\d+)\u0000/g, (_m, idx) => codeSpans[Number(idx)] || '');
}

export function renderMarkdownToSafeHtml(mdText, baseDir = '') {
  const lines = String(mdText || '').replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;

  while (i < lines.length) {
    const raw = lines[i];
    const trimmed = raw.trim();

    if (!trimmed) {
      i++;
      continue;
    }

    // 围栏代码块
    const fenceMatch = /^(```|~~~)(.*)$/.exec(trimmed);
    if (fenceMatch) {
      const fence = fenceMatch[1];
      const lang = fenceMatch[2].trim();
      const codeLines = [];
      i++;
      while (i < lines.length && !lines[i].trim().startsWith(fence)) {
        codeLines.push(escapeHtml(lines[i]));
        i++;
      }
      if (i < lines.length) i++;
      out.push(`<pre class="rd-md-pre"><code${lang ? ` data-lang="${escapeHtml(lang)}"` : ''}>${codeLines.join('\n')}</code></pre>`);
      continue;
    }

    // 标题
    const hMatch = /^(#{1,6})\s+(.+?)\s*#*$/.exec(trimmed);
    if (hMatch) {
      const level = hMatch[1].length;
      out.push(`<h${level} class="rd-md-h">${renderInlineMarkdown(escapeHtml(hMatch[2]), baseDir)}</h${level}>`);
      i++;
      continue;
    }

    // 分隔线
    if (/^(?:[-*_]\s*){3,}$/.test(trimmed)) {
      out.push('<hr class="rd-md-hr">');
      i++;
      continue;
    }

    // 引用块
    if (/^>\s?/.test(trimmed)) {
      const quoteLines = [];
      while (i < lines.length && /^>\s?/.test(lines[i].trim())) {
        quoteLines.push(renderInlineMarkdown(escapeHtml(lines[i].trim().replace(/^>\s?/, '')), baseDir));
        i++;
      }
      out.push(`<blockquote class="rd-md-quote">${quoteLines.join('<br>')}</blockquote>`);
      continue;
    }

    // 表格
    if (trimmed.includes('|') && i + 1 < lines.length && /^\|?[\s:|-]+\|[\s:|-]*$/.test(lines[i + 1].trim())) {
      const splitCells = (row) => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
      const headers = splitCells(trimmed);
      i += 2;
      const bodyRows = [];
      while (i < lines.length && lines[i].trim().includes('|')) {
        bodyRows.push(splitCells(lines[i]));
        i++;
      }
      const thHtml = headers.map((h) => `<th>${renderInlineMarkdown(escapeHtml(h), baseDir)}</th>`).join('');
      const trHtml = bodyRows.map((cells) =>
        '<tr>' + headers.map((_, idx) => `<td>${renderInlineMarkdown(escapeHtml(cells[idx] || ''), baseDir)}</td>`).join('') + '</tr>'
      ).join('');
      out.push(`<table class="rd-md-table"><thead><tr>${thHtml}</tr></thead><tbody>${trHtml}</tbody></table>`);
      continue;
    }

    // 有序/无序列表
    if (/^[-*+]\s+/.test(trimmed) || /^\d+[.)]\s+/.test(trimmed)) {
      const ordered = /^\d+[.)]\s+/.test(trimmed);
      const tag = ordered ? 'ol' : 'ul';
      const itemRe = ordered ? /^\d+[.)]\s+/ : /^[-*+]\s+/;
      const items = [];
      while (i < lines.length && itemRe.test(lines[i].trim())) {
        items.push(`<li>${renderInlineMarkdown(escapeHtml(lines[i].trim().replace(itemRe, '')), baseDir)}</li>`);
        i++;
      }
      out.push(`<${tag} class="rd-md-list">${items.join('')}</${tag}>`);
      continue;
    }

    // 普通段落
    const pLines = [];
    while (i < lines.length) {
      const t = lines[i].trim();
      if (!t || /^(```|~~~|#{1,6}\s|>\s?|[-*+]\s+|\d+[.)]\s+)/.test(t) || /^(?:[-*_]\s*){3,}$/.test(t)) break;
      pLines.push(renderInlineMarkdown(escapeHtml(t), baseDir));
      i++;
    }
    out.push(`<p>${pLines.join('<br>')}</p>`);
  }

  return out.join('\n');
}

// ---------------------------------------------------------------- ZIP / EPUB 零 npm 解包

export function parseZipEntries(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer || '');
  if (buf.length < 22) throw new Error('无效的 EPUB/ZIP 文件（文件过小）');

  const minOffset = Math.max(0, buf.length - 65557);
  let eocdPos = -1;
  for (let pos = buf.length - 22; pos >= minOffset; pos--) {
    if (buf.readUInt32LE(pos) === 0x06054b50) {
      eocdPos = pos;
      break;
    }
  }
  if (eocdPos < 0) throw new Error('无效的 EPUB/ZIP 文件（找不到中央目录结束标记）');

  const totalEntries = buf.readUInt16LE(eocdPos + 10);
  const cdSize = buf.readUInt32LE(eocdPos + 12);
  const cdOffset = buf.readUInt32LE(eocdPos + 16);
  if (cdOffset + cdSize > buf.length) {
    throw new Error('EPUB/ZIP 中央目录偏移越界');
  }

  const entries = new Map();
  let pos = cdOffset;
  for (let i = 0; i < totalEntries && pos + 46 <= cdOffset + cdSize; i++) {
    if (buf.readUInt32LE(pos) !== 0x02014b50) {
      throw new Error('EPUB/ZIP 中央目录结构损坏');
    }
    const flags = buf.readUInt16LE(pos + 8);
    const method = buf.readUInt16LE(pos + 10);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const localHeaderOffset = buf.readUInt32LE(pos + 42);
    const nameStart = pos + 46;
    const rawName = buf.subarray(nameStart, nameStart + nameLen);
    const name = (flags & 0x0800) ? rawName.toString('utf8') : rawName.toString('utf8');
    const norm = name.replace(/\\/g, '/').replace(/^\/+/, '');
    entries.set(norm, {
      name: norm,
      method,
      compSize,
      uncompSize,
      localHeaderOffset,
    });
    pos = nameStart + nameLen + extraLen + commentLen;
  }
  return entries;
}

function extractZipEntry(buf, entry) {
  if (!entry) return null;
  const lh = entry.localHeaderOffset;
  if (lh + 30 > buf.length || buf.readUInt32LE(lh) !== 0x04034b50) {
    throw new Error(`EPUB 条目本地文件头损坏：${entry.name}`);
  }
  const nameLen = buf.readUInt16LE(lh + 26);
  const extraLen = buf.readUInt16LE(lh + 28);
  const dataStart = lh + 30 + nameLen + extraLen;
  const dataEnd = dataStart + entry.compSize;
  if (dataEnd > buf.length) {
    throw new Error(`EPUB 条目数据截断：${entry.name}`);
  }
  const compressed = buf.subarray(dataStart, dataEnd);
  if (entry.method === 0) return compressed;
  if (entry.method === 8) return zlib.inflateRawSync(compressed);
  throw new Error(`不支持的 EPUB 压缩方式 (${entry.method})：${entry.name}`);
}

function findEntryCI(entries, targetPath) {
  if (entries.has(targetPath)) return entries.get(targetPath);
  const lower = String(targetPath || '').toLowerCase();
  for (const [k, v] of entries.entries()) {
    if (k.toLowerCase() === lower) return v;
  }
  return null;
}

function decodeXmlEntities(text) {
  return String(text || '').replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (m, ent) => {
    if (ent.startsWith('#x') || ent.startsWith('#X')) {
      const code = parseInt(ent.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    if (ent.startsWith('#')) {
      const code = parseInt(ent.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return HTML_ENTITIES[ent.toLowerCase()] || m;
  });
}

function parseXmlAttrs(raw) {
  const attrs = {};
  const re = /([a-zA-Z_:][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
  let m;
  while ((m = re.exec(raw)) !== null) {
    attrs[m[1].toLowerCase()] = decodeXmlEntities(m[2] !== undefined ? m[2] : m[3]);
  }
  return attrs;
}

function resolvePosixPath(baseDir, relPath) {
  const cleanRel = decodeURIComponent(String(relPath || '').split('#')[0].split('?')[0]);
  if (!baseDir) return cleanRel.replace(/^\/+/, '');
  return path.posix.normalize(path.posix.join(baseDir, cleanRel)).replace(/^\/+/, '');
}

function htmlToPlainText(html) {
  let s = String(html || '');
  s = s.replace(/<head[\s\S]*?<\/head>/gi, '');
  s = s.replace(/<script[\s\S]*?<\/script>/gi, '');
  s = s.replace(/<style[\s\S]*?<\/style>/gi, '');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<\/(?:p|div|h[1-6]|li|tr|blockquote|section|article)>/gi, '\n');
  s = s.replace(/<[^>]+>/g, '');
  s = decodeXmlEntities(s);
  return s
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line, idx, arr) => line.length > 0 || (idx > 0 && arr[idx - 1].length > 0))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseEpubStructure(buf, fallbackName) {
  const entries = parseZipEntries(buf);

  const encEntry = findEntryCI(entries, 'META-INF/encryption.xml');
  if (encEntry) {
    const encXml = extractZipEntry(buf, encEntry).toString('utf8');
    if (/<(?:[a-z0-9_-]+:)?EncryptedData\b|EncryptionMethod\b/i.test(encXml)) {
      throw new Error('该 EPUB 文件包含加密或 DRM 保护，暂不支持打开');
    }
  }

  const containerEntry = findEntryCI(entries, 'META-INF/container.xml');
  if (!containerEntry) throw new Error('EPUB 缺少 META-INF/container.xml');
  const containerXml = extractZipEntry(buf, containerEntry).toString('utf8');
  const rootfileMatch = /full-path\s*=\s*["']([^"']+)["']/i.exec(containerXml);
  if (!rootfileMatch) throw new Error('EPUB container.xml 未找到 OPF 路径');

  const opfPath = rootfileMatch[1].replace(/\\/g, '/').replace(/^\/+/, '');
  const opfDir = path.posix.dirname(opfPath) === '.' ? '' : path.posix.dirname(opfPath);
  const opfEntry = findEntryCI(entries, opfPath);
  if (!opfEntry) throw new Error(`找不到 OPF 文件：${opfPath}`);
  const opfXml = extractZipEntry(buf, opfEntry).toString('utf8');

  const titleMatch = /<(?:dc:)?title\b[^>]*>([\s\S]*?)<\/(?:dc:)?title>/i.exec(opfXml);
  const creatorMatch = /<(?:dc:)?creator\b[^>]*>([\s\S]*?)<\/(?:dc:)?creator>/i.exec(opfXml);
  const name = titleMatch ? htmlToPlainText(titleMatch[1]) || fallbackName : fallbackName;
  const author = creatorMatch ? htmlToPlainText(creatorMatch[1]) : '';

  const manifest = new Map();
  let navEntryPath = '';
  let ncxEntryPath = '';
  const itemRe = /<item\b([^>]*?)\/?>/gi;
  let im;
  while ((im = itemRe.exec(opfXml)) !== null) {
    const attrs = parseXmlAttrs(im[1]);
    if (!attrs.id || !attrs.href) continue;
    const resolved = resolvePosixPath(opfDir, attrs.href);
    manifest.set(attrs.id, {
      id: attrs.id,
      href: attrs.href,
      path: resolved,
      mediaType: attrs['media-type'] || '',
      properties: attrs.properties || '',
    });
    if ((attrs.properties || '').split(/\s+/).includes('nav')) navEntryPath = resolved;
    if ((attrs['media-type'] || '').toLowerCase() === 'application/x-dtbncx+xml') ncxEntryPath = resolved;
  }

  const spineMatch = /<spine\b([^>]*)>([\s\S]*?)<\/spine>/i.exec(opfXml);
  if (!spineMatch) throw new Error('EPUB OPF 缺少 <spine>');
  const spineAttrs = parseXmlAttrs(spineMatch[1]);
  if (spineAttrs.toc && manifest.has(spineAttrs.toc)) {
    ncxEntryPath = manifest.get(spineAttrs.toc).path;
  }

  // 解析目录标题（优先 EPUB3 nav，其次 EPUB2 NCX）
  const titleByPath = new Map();
  if (navEntryPath) {
    const navEntry = findEntryCI(entries, navEntryPath);
    if (navEntry) {
      const navHtml = extractZipEntry(buf, navEntry).toString('utf8');
      const navDir = path.posix.dirname(navEntryPath) === '.' ? '' : path.posix.dirname(navEntryPath);
      const aRe = /<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
      let am;
      while ((am = aRe.exec(navHtml)) !== null) {
        const target = resolvePosixPath(navDir, am[1]);
        const label = htmlToPlainText(am[2]);
        if (target && label && !titleByPath.has(target)) titleByPath.set(target, label);
      }
    }
  }
  if (ncxEntryPath && titleByPath.size === 0) {
    const ncxEntry = findEntryCI(entries, ncxEntryPath);
    if (ncxEntry) {
      const ncxXml = extractZipEntry(buf, ncxEntry).toString('utf8');
      const ncxDir = path.posix.dirname(ncxEntryPath) === '.' ? '' : path.posix.dirname(ncxEntryPath);
      const npRe = /<navPoint\b[\s\S]*?<text>([\s\S]*?)<\/text>[\s\S]*?<content\b[^>]*src\s*=\s*["']([^"']+)["'][^>]*\/?>/gi;
      let nm;
      while ((nm = npRe.exec(ncxXml)) !== null) {
        const target = resolvePosixPath(ncxDir, nm[2]);
        const label = htmlToPlainText(nm[1]);
        if (target && label && !titleByPath.has(target)) titleByPath.set(target, label);
      }
    }
  }

  const chapters = [];
  const itemrefRe = /<itemref\b([^>]*?)\/?>/gi;
  let rm;
  while ((rm = itemrefRe.exec(spineMatch[2])) !== null) {
    const attrs = parseXmlAttrs(rm[1]);
    if (!attrs.idref || !manifest.has(attrs.idref)) continue;
    const item = manifest.get(attrs.idref);
    if (item.path === navEntryPath) continue;
    const idx = chapters.length;
    chapters.push({
      index: idx,
      title: titleByPath.get(item.path) || `第 ${idx + 1} 章`,
      entryPath: item.path,
    });
  }

  if (chapters.length === 0) {
    throw new Error('EPUB 书脊为空，找不到可阅读章节');
  }

  return { format: 'epub', name, author, chapters, entries, buf };
}

// ---------------------------------------------------------------- 对外统一入口

function loadLocalBook(filePath, explicitFormat = '') {
  const fullPath = path.resolve(String(filePath || ''));
  if (!fs.existsSync(fullPath)) {
    throw new Error('找不到本地书籍文件：' + fullPath);
  }
  const stat = fs.statSync(fullPath);
  if (!stat.isFile()) throw new Error('指定路径不是文件：' + fullPath);

  const key = cacheKey(fullPath, stat);
  const cached = getCached(key);
  if (cached) return cached;

  const format = explicitFormat || detectBookFormat(fullPath);
  const baseName = path.basename(fullPath, path.extname(fullPath)) || '未命名书籍';

  let parsed;
  if (format === 'pdf') {
    const fd = fs.openSync(fullPath, 'r');
    let head;
    try {
      const headBuf = Buffer.alloc(1024);
      const n = fs.readSync(fd, headBuf, 0, 1024, 0);
      head = headBuf.subarray(0, n).toString('latin1');
    } finally {
      fs.closeSync(fd);
    }
    if (!head.includes('%PDF-')) {
      throw new Error('不是有效的 PDF 文件（缺少 %PDF- 文件头）');
    }
    parsed = {
      format: 'pdf',
      encoding: 'binary',
      name: baseName,
      author: '',
      sizeBytes: stat.size,
      pdfPath: fullPath,
      chapters: [{ index: 0, title: 'PDF 全文' }],
    };
  } else {
    const buf = fs.readFileSync(fullPath);
    if (format === 'txt') {
      const { text, encoding } = decodeTextBuffer(buf);
      const { text: normText, chapters } = splitTxtChapters(text);
      parsed = { format: 'txt', encoding, name: baseName, author: '', text: normText, chapters };
    } else if (format === 'md') {
      const { text, encoding } = decodeTextBuffer(buf);
      const { text: normText, chapters } = splitMarkdownChapters(text, baseName);
      parsed = {
        format: 'md',
        encoding,
        name: baseName,
        author: '',
        baseDir: path.dirname(fullPath),
        text: normText,
        chapters,
      };
    } else if (format === 'epub') {
      parsed = parseEpubStructure(buf, baseName);
    } else {
      throw new Error(`暂不支持的本地书籍格式：${format || path.extname(fullPath) || '(未知)'}`);
    }
  }

  setCached(key, parsed);
  return parsed;
}

export function inspectLocalBook(filePath, explicitFormat = '') {
  const book = loadLocalBook(filePath, explicitFormat);
  return {
    format: book.format,
    encoding: book.encoding || 'utf-8',
    name: book.name,
    author: book.author || '',
    sizeBytes: book.sizeBytes || 0,
    chapterCount: book.chapters.length,
    latestChapter: book.chapters.length ? book.chapters[book.chapters.length - 1].title : '',
    chapters: book.chapters.map((c) => ({ index: c.index, title: c.title })),
  };
}

export function readLocalChapter(filePath, chapterIndex = 0, explicitFormat = '') {
  const book = loadLocalBook(filePath, explicitFormat);
  const idx = Math.max(0, Math.min(book.chapters.length - 1, Number(chapterIndex) || 0));
  const ch = book.chapters[idx];

  if (book.format === 'pdf') {
    return {
      index: 0,
      title: book.name,
      content: '',
      html: '',
      format: 'pdf',
      pdfPath: book.pdfPath,
      sizeBytes: book.sizeBytes || 0,
      totalChapters: 1,
    };
  }

  if (book.format === 'txt') {
    const content = book.text.slice(ch.start, ch.end).trim();
    return {
      index: idx,
      title: ch.title,
      content,
      html: '',
      format: 'txt',
      totalChapters: book.chapters.length,
    };
  }

  if (book.format === 'md') {
    const rawMd = book.text.slice(ch.start, ch.end).trim();
    return {
      index: idx,
      title: ch.title,
      content: rawMd,
      html: renderMarkdownToSafeHtml(rawMd, book.baseDir),
      format: 'md',
      totalChapters: book.chapters.length,
    };
  }

  if (book.format === 'epub') {
    const entry = findEntryCI(book.entries, ch.entryPath);
    if (!entry) throw new Error(`找不到 EPUB 章节文件：${ch.entryPath}`);
    const html = extractZipEntry(book.buf, entry).toString('utf8');
    const content = htmlToPlainText(html);
    return {
      index: idx,
      title: ch.title,
      content,
      html: '',
      format: 'epub',
      totalChapters: book.chapters.length,
    };
  }

  throw new Error(`暂不支持读取格式：${book.format}`);
}
