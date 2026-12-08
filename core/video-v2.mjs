/* §3.5 V2 解析与观影增强辅助模块：
 *   - 外挂字幕（.srt / .vtt）清洗转换与 cue 解析
 *   - 双通道弹幕解析（B 站 XML / DPlayer JSON / DanDanPlay JSON / 通用 JSON）
 *   - 第三方弹幕接口 URL 拼装与严格单域白名单
 *   - 外部播放器（MPV / PotPlayer / 通用）参数生成（纯函数供单测与规范对齐）
 */

import path from 'node:path';

const MAX_DANMAKU_ITEMS = 5000;

export function srtToVtt(rawText) {
  let text = String(rawText || '');
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  text = text.replace(/\r\n?/g, '\n').trim();
  if (!text) return 'WEBVTT\n\n';
  if (/^WEBVTT\b/i.test(text)) {
    return text + '\n';
  }

  const lines = text.split('\n');
  const out = ['WEBVTT', ''];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (/^\d+$/.test(trimmed) && i + 1 < lines.length && lines[i + 1].includes('-->')) {
      continue;
    }
    if (trimmed.includes('-->')) {
      const converted = line.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, '$1.$2')
        .replace(/(\d{1,2}:\d{2}),(\d{3})/g, '$1.$2');
      out.push(converted);
    } else {
      out.push(line);
    }
  }
  return out.join('\n') + '\n';
}

export function parseSubtitleTimestamp(raw) {
  const s = String(raw || '').trim().split(/\s+/)[0].replace(',', '.');
  const parts = s.split(':');
  if (parts.length === 3) {
    const h = Number(parts[0]);
    const m = Number(parts[1]);
    const sec = Number(parts[2]);
    if (Number.isFinite(h) && Number.isFinite(m) && Number.isFinite(sec)) {
      return h * 3600 + m * 60 + sec;
    }
  } else if (parts.length === 2) {
    const m = Number(parts[0]);
    const sec = Number(parts[1]);
    if (Number.isFinite(m) && Number.isFinite(sec)) {
      return m * 60 + sec;
    }
  }
  return NaN;
}

export function parseSubtitleCues(rawText) {
  const vtt = srtToVtt(rawText);
  const blocks = vtt.replace(/\r\n?/g, '\n').split(/\n{2,}/);
  const cues = [];

  for (const block of blocks) {
    const lines = block.split('\n').map((l) => l.trimEnd());
    if (!lines.length) continue;
    const head = lines[0].trim();
    if (!head || /^WEBVTT\b/i.test(head) || /^(NOTE|STYLE|REGION)\b/i.test(head)) continue;

    let arrowIdx = lines.findIndex((l) => l.includes('-->'));
    if (arrowIdx < 0) continue;

    const timeLine = lines[arrowIdx];
    const arrowPos = timeLine.indexOf('-->');
    const startRaw = timeLine.slice(0, arrowPos).trim();
    const endRaw = timeLine.slice(arrowPos + 3).trim();
    const start = parseSubtitleTimestamp(startRaw);
    const end = parseSubtitleTimestamp(endRaw);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue;

    const textLines = lines.slice(arrowIdx + 1)
      .map((l) => l.replace(/<[^>]+>/g, '').trim())
      .filter(Boolean);
    if (!textLines.length) continue;

    cues.push({
      start: Math.round(start * 1000) / 1000,
      end: Math.round(end * 1000) / 1000,
      text: textLines.join('\n'),
    });
  }
  return cues;
}

function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : '';
    });
}

export function normalizeDanmakuColor(raw) {
  if (typeof raw === 'string') {
    const s = raw.trim();
    if (/^#[0-9a-f]{6}$/i.test(s)) return s.toLowerCase();
    if (/^#[0-9a-f]{3}$/i.test(s)) {
      return ('#' + s[1] + s[1] + s[2] + s[2] + s[3] + s[3]).toLowerCase();
    }
    if (/^\d+$/.test(s)) raw = Number(s);
    else return '#ffffff';
  }
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return '#ffffff';
  const rgb = Math.floor(n) & 0xffffff;
  return '#' + rgb.toString(16).padStart(6, '0');
}

export function normalizeDanmakuMode(raw, formatHint = '') {
  if (typeof raw === 'string') {
    const s = raw.trim().toLowerCase();
    if (s === 'top' || s === 'bottom' || s === 'scroll') return s;
    if (/^\d+$/.test(s)) raw = Number(s);
    else return 'scroll';
  }
  const n = Number(raw);
  if (formatHint === 'dplayer') {
    if (n === 1) return 'top';
    if (n === 2) return 'bottom';
    return 'scroll';
  }
  // B 站 / DanDanPlay：4=底部，5=顶部，其余(1/2/3/6)=滚动
  if (n === 4) return 'bottom';
  if (n === 5) return 'top';
  return 'scroll';
}

function finalizeDanmakuList(items) {
  const cleaned = [];
  for (const it of items) {
    if (!it) continue;
    const text = String(it.text || '').trim();
    if (!text) continue;
    const time = Math.max(0, Number(it.time) || 0);
    cleaned.push({
      time: Math.round(time * 1000) / 1000,
      text,
      color: normalizeDanmakuColor(it.color),
      mode: normalizeDanmakuMode(it.mode),
    });
    if (cleaned.length >= MAX_DANMAKU_ITEMS) break;
  }
  cleaned.sort((a, b) => a.time - b.time);
  return cleaned;
}

export function parseDanmakuPayload(rawInput) {
  if (rawInput == null) return { format: 'empty', items: [] };
  if (typeof rawInput === 'object') {
    return parseDanmakuObject(rawInput);
  }

  const text = String(rawInput).trim();
  if (!text) return { format: 'empty', items: [] };

  if (text.startsWith('<')) {
    const items = [];
    const re = /<d\b[^>]*\bp\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/d>/gi;
    let m;
    while ((m = re.exec(text)) !== null) {
      const attrs = m[1].split(',');
      const time = Number(attrs[0]);
      const mode = normalizeDanmakuMode(attrs[1], 'bilibili');
      const color = normalizeDanmakuColor(attrs[3]);
      const body = decodeXmlEntities(m[2]).trim();
      if (!Number.isFinite(time) || !body) continue;
      items.push({ time, text: body, color, mode });
      if (items.length >= MAX_DANMAKU_ITEMS) break;
    }
    return { format: 'bilibili-xml', items: finalizeDanmakuList(items) };
  }

  try {
    const json = JSON.parse(text);
    return parseDanmakuObject(json);
  } catch {
    return { format: 'unknown', items: [] };
  }
}

function parseDanmakuObject(obj) {
  if (Array.isArray(obj)) {
    const items = obj.map((row) => normalizeGenericDanmakuRow(row)).filter(Boolean);
    return { format: 'generic-json', items: finalizeDanmakuList(items) };
  }
  if (!obj || typeof obj !== 'object') return { format: 'unknown', items: [] };

  if (Array.isArray(obj.comments)) {
    const items = [];
    for (const c of obj.comments) {
      if (!c || typeof c !== 'object') continue;
      const parts = String(c.p || '').split(',');
      const time = Number(parts[0]);
      const mode = normalizeDanmakuMode(parts[1], 'dandan');
      const color = normalizeDanmakuColor(parts[2]);
      const body = String(c.m || c.text || '').trim();
      if (!Number.isFinite(time) || !body) continue;
      items.push({ time, text: body, color, mode });
    }
    return { format: 'dandanplay-json', items: finalizeDanmakuList(items) };
  }

  if (Array.isArray(obj.data)) {
    const items = [];
    for (const row of obj.data) {
      if (Array.isArray(row)) {
        const time = Number(row[0]);
        const mode = normalizeDanmakuMode(row[1], 'dplayer');
        const color = normalizeDanmakuColor(row[2]);
        const body = String(row[4] != null ? row[4] : (row[3] != null ? row[3] : '')).trim();
        if (!Number.isFinite(time) || !body) continue;
        items.push({ time, text: body, color, mode });
      } else {
        const norm = normalizeGenericDanmakuRow(row);
        if (norm) items.push(norm);
      }
    }
    return { format: 'dplayer-json', items: finalizeDanmakuList(items) };
  }

  if (Array.isArray(obj.items)) {
    const items = obj.items.map((row) => normalizeGenericDanmakuRow(row)).filter(Boolean);
    return { format: 'generic-json', items: finalizeDanmakuList(items) };
  }

  return { format: 'unknown', items: [] };
}

export function normalizeGenericDanmakuRow(row) {
  if (!row || typeof row !== 'object') return null;
  const time = Number(row.time != null ? row.time : (row.t != null ? row.t : 0));
  const text = String(row.text != null ? row.text : (row.content != null ? row.content : (row.m || ''))).trim();
  if (!Number.isFinite(time) || !text) return null;
  return {
    time,
    text,
    color: normalizeDanmakuColor(row.color != null ? row.color : '#ffffff'),
    mode: normalizeDanmakuMode(row.mode != null ? row.mode : row.type),
  };
}

export function buildThirdPartyDanmakuUrl(apiTemplate, vars = {}) {
  const raw = String(apiTemplate || '').trim();
  if (!raw) throw new Error('未配置第三方弹幕接口');

  const safeVars = {
    title: String(vars.title || ''),
    episode: String(vars.episodeName || vars.episode || ''),
    url: String(vars.episodeUrl || vars.url || ''),
    epIndex: String(vars.epIndex != null ? vars.epIndex : 0),
  };

  const hasTemplateToken = /\{\{\s*(title|episode|url|epIndex)\s*\}\}/.test(raw);
  const rendered = hasTemplateToken
    ? raw.replace(/\{\{\s*(title|episode|url|epIndex)\s*\}\}/g, (_m, k) => encodeURIComponent(safeVars[k] || ''))
    : raw;

  let parsed;
  try {
    parsed = new URL(rendered);
  } catch {
    throw new Error('第三方弹幕接口 URL 无效');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('第三方弹幕接口仅支持 http/https');
  }

  if (!hasTemplateToken) {
    if (!parsed.searchParams.has('ac')) parsed.searchParams.set('ac', 'dm');
    if (safeVars.url && !parsed.searchParams.has('url')) parsed.searchParams.set('url', safeVars.url);
    if (safeVars.title && !parsed.searchParams.has('title')) parsed.searchParams.set('title', safeVars.title);
    if (safeVars.episode && !parsed.searchParams.has('episode')) parsed.searchParams.set('episode', safeVars.episode);
  }

  return {
    requestUrl: parsed.toString(),
    allowedHosts: [parsed.hostname.toLowerCase()],
  };
}

export function buildExternalPlayerSpec(playerPath, streamUrl, headers = {}) {
  const exe = String(playerPath || '').trim();
  if (!exe) throw new Error('未配置外部播放器路径');
  const url = String(streamUrl || '').trim();
  if (!/^https?:\/\//i.test(url)) throw new Error('外部播放器仅支持 http/https 流地址');

  const baseName = path.basename(exe).toLowerCase();
  const hdrs = {};
  for (const [k, v] of Object.entries(headers || {})) {
    if (v !== undefined && v !== null && String(v).trim()) {
      hdrs[String(k).toLowerCase()] = String(v).trim();
    }
  }

  const args = [];
  if (baseName.includes('mpv')) {
    if (hdrs.referer) args.push(`--referrer=${hdrs.referer}`);
    if (hdrs['user-agent']) args.push(`--user-agent=${hdrs['user-agent']}`);
    const extra = Object.entries(hdrs)
      .filter(([k]) => k !== 'referer' && k !== 'user-agent')
      .map(([k, v]) => `${k}: ${v}`);
    if (extra.length) args.push(`--http-header-fields=${extra.join(',')}`);
    args.push(url);
    return { player: 'mpv', args };
  }

  if (baseName.includes('potplayer')) {
    const headerLines = [];
    if (hdrs.referer) headerLines.push(`Referer: ${hdrs.referer}`);
    if (hdrs['user-agent']) headerLines.push(`User-Agent: ${hdrs['user-agent']}`);
    for (const [k, v] of Object.entries(hdrs)) {
      if (k !== 'referer' && k !== 'user-agent') headerLines.push(`${k}: ${v}`);
    }
    args.push(url);
    if (headerLines.length) args.push(`/headers=${headerLines.join('\\r\\n')}`);
    return { player: 'potplayer', args };
  }

  args.push(url);
  return { player: 'generic', args };
}
