/* Legado（开源阅读）书源与正文替换规则转换器（§3.6 R1）。
 *
 * 职责：
 *   1. 将 Legado JSON 常见字段与规则自动转换为 `penguin.book.source/1`；
 *   2. 对 `@XPath:`、`java.*`/`Packages.*`/`Jsoup`、@put/@get 等不可直转规则标出「需改写」并保留原文；
 *   3. 自动提取 bookSourceUrl 主域与规则/请求头中静态域名预填 `allowedHosts` 供用户确认；
 *   4. 支持导入 Legado `replaceRule` JSON 列表转为正文净化规则。
 */

import crypto from 'node:crypto';
import { MAX_HTTP_TIMEOUT_MS, MIN_HTTP_TIMEOUT_MS, normalizeAllowedHosts } from './rule-engine.mjs';

export const BOOK_SOURCE_SCHEMA = 'penguin.book.source/1';

const COMPLEX_JS_RE = /\b(?:java|Packages|org\.jsoup|Jsoup|cookie|cache|source)\s*\./i;

export function scanBookSourceNeedsRewrite(source) {
  const needsRewrite = [];
  if (!source || typeof source !== 'object' || Array.isArray(source)) return needsRewrite;
  const checkField = (fieldPath, rawRule) => {
    if (typeof rawRule !== 'string') return;
    const rule = rawRule.trim();
    if (!rule) return;
    if (/^@XPath:/i.test(rule) || /^\/\//.test(rule)) {
      needsRewrite.push({ field: fieldPath, reason: 'XPath 规则需改写为 @css: 或 JSONPath', rule });
      return;
    }
    if (/@put:\s*\{|@get:\s*\{/i.test(rule)) {
      needsRewrite.push({ field: fieldPath, reason: '@put/@get 跨规则状态需改写', rule });
      return;
    }
    if (/(?:<js>|@js:)/i.test(rule) && COMPLEX_JS_RE.test(rule)) {
      needsRewrite.push({ field: fieldPath, reason: '脚本依赖 Rhino/java.*/Jsoup API，需改写为 pw.* 沙箱脚本', rule });
    }
  };
  const sections = {
    explore: ['url', 'list', 'name', 'author', 'cover', 'detailUrl'],
    search: ['url', 'list', 'name', 'author', 'cover', 'detailUrl'],
    detail: ['name', 'author', 'cover', 'intro', 'tocUrl'],
    toc: ['list', 'name', 'url', 'nextPage'],
    content: ['text', 'images', 'nextPage'],
  };
  for (const [secName, keys] of Object.entries(sections)) {
    const sec = source[secName];
    if (!sec || typeof sec !== 'object' || Array.isArray(sec)) continue;
    for (const k of keys) checkField(`${secName}.${k}`, sec[k]);
  }
  return needsRewrite;
}

function sanitizeId(raw) {
  const s = String(raw || '').trim().replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '');
  if (s) return s;
  return 'book-' + crypto.createHash('sha1').update(String(raw || Date.now())).digest('hex').slice(0, 8);
}

function stripLegadoComment(urlRaw) {
  const s = String(urlRaw || '').trim();
  const hashIdx = s.indexOf('#');
  if (hashIdx > 0 && /^https?:\/\//i.test(s)) {
    return s.slice(0, hashIdx).trim();
  }
  return s;
}

function parseHeadersField(rawHeader) {
  if (!rawHeader) return {};
  if (typeof rawHeader === 'object' && !Array.isArray(rawHeader)) {
    const out = {};
    for (const [k, v] of Object.entries(rawHeader)) {
      if (v != null && String(v).trim()) out[String(k)] = String(v);
    }
    return out;
  }
  if (typeof rawHeader === 'string') {
    const trimmed = rawHeader.trim();
    if (!trimmed) return {};
    try {
      const parsed = JSON.parse(trimmed);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return parseHeadersField(parsed);
      }
    } catch { /* ignore invalid json header */ }
  }
  return {};
}

function convertPlaceholders(urlStr) {
  return String(urlStr || '')
    .replace(/\{\{\s*key\s*\}\}/gi, '{{key}}')
    .replace(/\{\{\s*page\s*\}\}/gi, '{{page}}')
    .replace(/(?<!\{)\{key\}(?!\})/gi, '{{key}}')
    .replace(/(?<!\{)\{page\}(?!\})/gi, '{{page}}');
}

function convertCssPart(part) {
  let s = String(part || '').trim();
  if (!s) return s;

  // 提取尾部 @text / @html / @textNodes / @href / @src / @ownText
  let extract = '';
  const tailRe = /@(textNodes|ownText|text|html|outerHtml|href|src|attr:[a-zA-Z0-9_-]+)$/i;
  const tailMatch = tailRe.exec(s);
  if (tailMatch) {
    const kind = tailMatch[1].toLowerCase();
    extract = (kind === 'textnodes' || kind === 'owntext') ? '@text' : '@' + tailMatch[1];
    s = s.slice(0, tailMatch.index).trim();
  }

  // Legado 段式语法：tag.div.0@class.item@a -> div.item a
  if (/^(?:tag\.|class\.|id\.)/i.test(s) || s.includes('@class.') || s.includes('@id.') || s.includes('@tag.')) {
    const segs = s.split('@').filter(Boolean);
    const cssSegs = [];
    for (const seg of segs) {
      let token = seg.trim();
      if (token.startsWith('class.')) {
        const cls = token.slice(6).split('.')[0];
        token = '.' + cls;
      } else if (token.startsWith('id.')) {
        const id = token.slice(3).split('.')[0];
        token = '#' + id;
      } else if (token.startsWith('tag.')) {
        token = token.slice(4).split('.')[0];
      } else {
        token = token.split('.')[0];
      }
      if (token) cssSegs.push(token);
    }
    s = cssSegs.join(' ');
  }

  if (!s && extract) return extract;
  return '@css:' + s + extract;
}

function convertSingleRule(rawRule, fieldPath, needsRewrite) {
  if (rawRule == null) return '';
  const rule = String(rawRule).trim();
  if (!rule) return '';

  // 检查不可直转规则
  if (/^@XPath:/i.test(rule) || /^\/\//.test(rule)) {
    needsRewrite.push({ field: fieldPath, reason: 'XPath 规则需改写为 @css: 或 JSONPath', rule });
    return rule;
  }
  if (/@put:\s*\{|@get:\s*\{/i.test(rule)) {
    needsRewrite.push({ field: fieldPath, reason: '@put/@get 跨规则状态需改写', rule });
    return rule;
  }
  if (/<js>|@js:/i.test(rule) && COMPLEX_JS_RE.test(rule)) {
    needsRewrite.push({ field: fieldPath, reason: '脚本依赖 Rhino/java.*/Jsoup API，需改写为 pw.* 沙箱脚本', rule });
    return rule;
  }

  // 备选链 || 逐段转换
  if (rule.includes('||') && !rule.startsWith('@js:') && !rule.startsWith('<js>')) {
    return rule
      .split('||')
      .map((part) => convertSingleRule(part.trim(), fieldPath, needsRewrite))
      .filter(Boolean)
      .join(' || ');
  }

  // 拆分尾部 ##pattern##replacement
  let expr = rule;
  let suffix = '';
  const firstHash = rule.indexOf('##');
  if (firstHash > 0 && !rule.startsWith('@js:') && !rule.startsWith('<js>')) {
    const rest = rule.slice(firstHash + 2);
    if (rest.includes('##')) {
      expr = rule.slice(0, firstHash).trim();
      suffix = rule.slice(firstHash);
    }
  }

  if (expr.startsWith('@js:') || (expr.startsWith('<js>') && expr.endsWith('</js>'))) {
    return rule;
  }
  if (expr.startsWith('$.') || expr === '$' || expr.startsWith('@json:')) {
    return expr + suffix;
  }
  if (expr.startsWith('@regex:') || expr.startsWith(':')) {
    const cleanRe = expr.startsWith(':') ? '@regex:' + expr.slice(1).trim() : expr;
    return cleanRe + suffix;
  }
  if (expr.startsWith('@css:')) {
    return convertCssPart(expr.slice(5)) + suffix;
  }
  if (expr.startsWith('@') || expr.startsWith('.') || expr.startsWith('#') || expr.startsWith('tag.') || expr.startsWith('class.') || expr.startsWith('id.') || /[a-zA-Z0-9]+@/.test(expr)) {
    return convertCssPart(expr) + suffix;
  }
  return rule;
}

function parseExploreCategories(exploreUrlRaw) {
  const categories = [];
  let url = '';
  if (!exploreUrlRaw || typeof exploreUrlRaw !== 'string') return { url, categories };

  const text = exploreUrlRaw.trim();
  if (!text) return { url, categories };

  // Legado JSON 数组或 "玄幻::https://.../cat/1?page={{page}}" 行表
  if (text.startsWith('[')) {
    try {
      const arr = JSON.parse(text);
      if (Array.isArray(arr)) {
        for (const row of arr) {
          if (row && row.title && row.url) {
            categories.push({ name: String(row.title), id: convertPlaceholders(String(row.url)) });
          }
        }
      }
    } catch { /* ignore */ }
  } else {
    const lines = text.split(/[\r\n&&]+/).map((l) => l.trim()).filter(Boolean);
    for (const line of lines) {
      const idx = line.indexOf('::');
      if (idx > 0) {
        const name = line.slice(0, idx).trim();
        const catUrl = convertPlaceholders(line.slice(idx + 2).trim());
        categories.push({ name, id: catUrl });
      } else if (!url && /^https?:\/\//i.test(line)) {
        url = convertPlaceholders(line);
      }
    }
  }

  if (!url && categories.length > 0 && /^https?:\/\//i.test(categories[0].id)) {
    url = '{{categoryId}}';
  }
  return { url, categories };
}

function collectStaticHosts(raw) {
  const hosts = [];
  const scanText = (txt) => {
    if (typeof txt !== 'string') return;
    const re = /https?:\/\/([a-zA-Z0-9.-]+(?::\d+)?)/gi;
    let m;
    while ((m = re.exec(txt)) !== null) {
      hosts.push(m[1]);
    }
  };

  const walk = (val) => {
    if (typeof val === 'string') scanText(val);
    else if (Array.isArray(val)) val.forEach(walk);
    else if (val && typeof val === 'object') Object.values(val).forEach(walk);
  };
  walk(raw);
  return hosts;
}

export function isLegadoSource(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return false;
  if (raw.schema === BOOK_SOURCE_SCHEMA) return false;
  return 'bookSourceUrl' in raw || 'bookSourceName' in raw || 'ruleSearch' in raw || 'ruleContent' in raw;
}

export function convertLegadoSource(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, status: 'failed', error: '条目不是 JSON 对象' };
  }

  // 若已是 penguin.book.source/1，直接规范化输出并实时扫描需改写规则
  if (raw.schema === BOOK_SOURCE_SCHEMA) {
    const allowedHosts = normalizeAllowedHosts(raw);
    const scanned = scanBookSourceNeedsRewrite(raw);
    const cleanSource = {
      ...raw,
      allowedHosts,
      needsRewrite: scanned,
    };
    if (raw.timeoutMs === undefined || raw.timeoutMs === null || raw.timeoutMs === '') {
      delete cleanSource.timeoutMs;
    } else {
      const tNum = Number(raw.timeoutMs);
      if (Number.isFinite(tNum) && tNum >= MIN_HTTP_TIMEOUT_MS && tNum <= MAX_HTTP_TIMEOUT_MS) {
        cleanSource.timeoutMs = Math.round(tNum);
      }
    }
    return {
      ok: true,
      status: scanned.length > 0 ? 'needs_rewrite' : 'converted',
      source: cleanSource,
      needsRewrite: scanned,
      allowedHosts,
    };
  }

  const name = String(raw.bookSourceName || raw.name || '').trim();
  const baseUrl = stripLegadoComment(raw.bookSourceUrl || raw.baseUrl || '').replace(/\/+$/, '');
  if (!name || !baseUrl || !/^https?:\/\//i.test(baseUrl)) {
    return {
      ok: false,
      status: 'failed',
      name: name || '(未命名)',
      error: '缺少有效的 bookSourceName 或 http/https bookSourceUrl',
    };
  }

  const rawType = Number(raw.bookSourceType);
  if (rawType === 1) {
    return {
      ok: false,
      status: 'unsupported',
      name,
      error: '音频书源（bookSourceType=1）暂不支持',
    };
  }
  const type = rawType === 2 ? 'comic' : 'text';
  const headers = parseHeadersField(raw.header);
  const needsRewrite = [];

  const rs = raw.ruleSearch || {};
  const re = raw.ruleExplore || {};
  const rb = raw.ruleBookInfo || {};
  const rt = raw.ruleToc || {};
  const rc = raw.ruleContent || {};

  const searchUrlRaw = convertPlaceholders(stripLegadoComment(raw.searchUrl || ''));
  if (/^@js:|<js>/i.test(searchUrlRaw) && COMPLEX_JS_RE.test(searchUrlRaw)) {
    needsRewrite.push({ field: 'search.url', reason: 'searchUrl 含复杂 Java/Rhino 脚本，需改写', rule: searchUrlRaw });
  }

  const exploreParsed = parseExploreCategories(raw.exploreUrl || '');
  const explore = {
    url: exploreParsed.url,
    categories: exploreParsed.categories,
    list: convertSingleRule(re.bookList, 'explore.list', needsRewrite),
    name: convertSingleRule(re.name, 'explore.name', needsRewrite),
    author: convertSingleRule(re.author, 'explore.author', needsRewrite),
    cover: convertSingleRule(re.coverUrl, 'explore.cover', needsRewrite),
    detailUrl: convertSingleRule(re.bookUrl, 'explore.detailUrl', needsRewrite),
  };

  const search = {
    url: searchUrlRaw.startsWith('/') ? '{{baseUrl}}' + searchUrlRaw : searchUrlRaw,
    list: convertSingleRule(rs.bookList, 'search.list', needsRewrite),
    name: convertSingleRule(rs.name, 'search.name', needsRewrite),
    author: convertSingleRule(rs.author, 'search.author', needsRewrite),
    cover: convertSingleRule(rs.coverUrl, 'search.cover', needsRewrite),
    detailUrl: convertSingleRule(rs.bookUrl, 'search.detailUrl', needsRewrite),
  };

  const detail = {
    name: convertSingleRule(rb.name, 'detail.name', needsRewrite),
    author: convertSingleRule(rb.author, 'detail.author', needsRewrite),
    cover: convertSingleRule(rb.coverUrl, 'detail.cover', needsRewrite),
    intro: convertSingleRule(rb.intro, 'detail.intro', needsRewrite),
    tocUrl: convertSingleRule(rb.tocUrl, 'detail.tocUrl', needsRewrite) || '{{detailUrl}}',
  };

  const toc = {
    list: convertSingleRule(rt.chapterList, 'toc.list', needsRewrite),
    name: convertSingleRule(rt.chapterName, 'toc.name', needsRewrite),
    url: convertSingleRule(rt.chapterUrl, 'toc.url', needsRewrite),
    nextPage: convertSingleRule(rt.nextTocUrl, 'toc.nextPage', needsRewrite),
  };

  const contentRule = convertSingleRule(rc.content, type === 'comic' ? 'content.images' : 'content.text', needsRewrite);
  const content = {
    text: type === 'text' ? contentRule : null,
    images: type === 'comic' ? contentRule : null,
    nextPage: convertSingleRule(rc.nextContentUrl, 'content.nextPage', needsRewrite),
  };

  const extractedHosts = collectStaticHosts({
    baseUrl,
    headers,
    searchUrl: search.url,
    exploreUrl: raw.exploreUrl,
    categories: explore.categories,
    rules: [search, explore, detail, toc, content],
  });
  const allowedHosts = normalizeAllowedHosts({ baseUrl, allowedHosts: extractedHosts });

  const idSeed = raw.id || `${name}-${new URL(baseUrl).hostname}`;
  const converted = {
    schema: BOOK_SOURCE_SCHEMA,
    id: sanitizeId(idSeed),
    name,
    group: String(raw.bookSourceGroup || '小说').trim() || '小说',
    type,
    enabled: raw.enabled !== false,
    baseUrl,
    allowedHosts,
    headers,
    explore,
    search,
    detail,
    toc,
    content,
    replaceRules: [],
    needsRewrite,
  };

  return {
    ok: true,
    status: needsRewrite.length > 0 ? 'needs_rewrite' : 'converted',
    source: converted,
    needsRewrite,
    allowedHosts,
  };
}

export function convertLegadoBatch(input) {
  let raw = input;
  if (typeof raw === 'string') {
    raw = JSON.parse(raw.trim());
  }
  const list = Array.isArray(raw) ? raw : [raw];
  const items = [];
  const allowedSet = new Set();
  let convertedCount = 0;
  let needsRewriteCount = 0;
  let unsupportedCount = 0;
  let failedCount = 0;

  for (let i = 0; i < list.length; i++) {
    const res = convertLegadoSource(list[i]);
    items.push({ index: i, ...res });
    if (res.ok) {
      if (res.status === 'needs_rewrite') needsRewriteCount++;
      else convertedCount++;
      for (const h of res.allowedHosts || []) allowedSet.add(h);
    } else if (res.status === 'unsupported') {
      unsupportedCount++;
    } else {
      failedCount++;
    }
  }

  const allowedHosts = Array.from(allowedSet);
  const total = list.length;
  const summary = `共 ${total} 条｜自动转换 ${convertedCount} 条｜含需改写规则 ${needsRewriteCount} 条`
    + `（已标出字段，可在 R4 一键交 AI 改写）｜已预填 allowedHosts 域名清单（${allowedHosts.length} 个）`
    + (unsupportedCount ? `｜不支持 ${unsupportedCount} 条` : '')
    + (failedCount ? `｜失败 ${failedCount} 条` : '');

  return {
    total,
    convertedCount,
    needsRewriteCount,
    unsupportedCount,
    failedCount,
    allowedHosts,
    items,
    summary,
  };
}

export function convertLegadoReplaceRules(input) {
  let raw = input;
  if (typeof raw === 'string') {
    raw = JSON.parse(raw.trim());
  }
  const list = Array.isArray(raw) ? raw : [raw];
  const out = [];
  for (let i = 0; i < list.length; i++) {
    const r = list[i];
    if (!r || typeof r !== 'object') continue;
    const pattern = String(r.pattern || '').trim();
    if (!pattern) continue;
    out.push({
      id: sanitizeId(r.id != null ? `rep-${r.id}` : `rep-${i}-${pattern.slice(0, 12)}`),
      name: String(r.name || pattern.slice(0, 24)).trim(),
      pattern,
      replacement: String(r.replacement == null ? '' : r.replacement),
      isRegex: r.isRegex !== false,
      scope: r.scope && String(r.scope).trim() ? String(r.scope).trim() : 'global',
      enabled: r.isEnabled !== undefined ? !!r.isEnabled : (r.enabled !== false),
      orderNum: Number(r.order) || i,
    });
  }
  return out;
}
