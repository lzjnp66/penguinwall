/* Lyric documents.
 *
 * Every source hands lyrics over in its own dialect - LRC, enhanced LRC (word tags), WebVTT, or
 * QQ-style "[lineStart,lineDuration](charStart,charDuration,0)字" - and the page only understands
 * one shape:
 *
 *   { schema: 'lyra.lyric.v1', offsetMs,
 *     lines: [{ text, start, end, words: [{ text, start, end }], translation }],
 *     source: { providerId, format, wordByWord } }
 *
 * Times are seconds. words[] is never empty: a line-level source gets its characters spread over
 * the line with a little extra room after punctuation, which is also what the page falls back on.
 */

export const SCHEMA = 'lyra.lyric.v1';
const MIN_SPAN = 0.2;
const MAX_LINE = 20;       // a timestamp with nothing after it must not swallow the next minute

const LRC_TIME = /\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/;
const LRC_META = /^\[([a-zA-Z]+):(.*)\]$/;
const INLINE_TIME = /<([0-9:.]+)>/;
const YRC_LINE = /^\[(\d+),(\d+)\](.*)$/;
const YRC_WORD = /\((\d+),(\d+),(\d*)\)([^(]*)/g;

/** Picks the dialect from the text itself; `format` in the options wins when given. */
export function detectFormat(text) {
  const body = String(text || '');
  if (/^\s*WEBVTT/.test(body)) return 'vtt';
  if (/^\s*\[\d+,\d+\]/m.test(body)) return 'yrc';
  return 'lrc';
}

export function parseLyric(text, options = {}) {
  const raw = typeof text === 'string' ? text : '';
  const format = options.format || detectFormat(raw);
  let lines = [];
  let offsetMs = 0;

  if (format === 'vtt') {
    lines = parseVtt(raw);
  } else if (format === 'yrc') {
    const result = parseYrc(raw);
    lines = result.lines;
    offsetMs = result.offsetMs;
  } else {
    const result = parseLrc(raw);
    lines = result.lines;
    offsetMs = result.offsetMs;
  }

  const wordByWord = lines.some((line) => line.timed);
  const doc = {
    schema: SCHEMA,
    offsetMs,
    lines: lines.map((line) => ({
      text: line.text,
      start: round(line.start),
      end: round(line.end),
      words: line.words.map((word) => ({
        text: word.text,
        start: round(word.start),
        end: round(word.end),
      })),
      translation: line.translation || '',
    })),
    source: {
      providerId: options.providerId || 'unknown',
      format,
      wordByWord,
    },
  };
  return doc;
}

/** Adds a translation track (LRC or one line per lyric line) onto an existing document. */
export function mergeTranslation(doc, translationText) {
  if (!doc || !doc.lines.length || typeof translationText !== 'string') return 0;
  const translated = parseLrc(translationText).lines;
  let hits = 0;

  if (translated.length) {
    for (const line of doc.lines) {
      let best = null;
      let bestDelta = Infinity;
      for (const candidate of translated) {
        const delta = Math.abs(candidate.start - line.start);
        if (delta < bestDelta) { bestDelta = delta; best = candidate; }
      }
      if (best && bestDelta <= 0.4) { line.translation = best.text; hits++; }
    }
  }

  // No usable timestamps (or a completely different clock): fall back to line order.
  if (hits === 0) {
    const plain = String(translationText).split(/\r?\n/).map((item) => item.trim()).filter(Boolean);
    if (plain.length === doc.lines.length) {
      doc.lines.forEach((line, index) => { line.translation = plain[index]; hits++; });
    }
  }
  return hits;
}

// ---------------------------------------------------------------- LRC

function parseLrc(text) {
  let offsetMs = 0;
  const collected = [];

  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const meta = LRC_META.exec(line);
    if (meta) {
      if (/^offset$/i.test(meta[1])) offsetMs = Number(meta[2].trim()) || 0;
      continue;
    }

    const stamps = [];
    const cursor = new RegExp(LRC_TIME.source, 'g');
    let match;
    let restAt = 0;
    while ((match = cursor.exec(line))) {
      stamps.push(clock(match[1] + ':' + match[2]
        + (match[3] === undefined ? '' : '.' + match[3])));
      // Kept by hand: a failed exec resets lastIndex to 0, which would hand back the whole line.
      restAt = cursor.lastIndex;
    }
    if (!stamps.length) continue;

    const rest = line.slice(restAt);
    const split = splitInline(rest, clock);
    // Word tags carry absolute times; the text in front of the first one does not.
    const timed = stamps.length === 1 && split.parts.some((part) => Number.isFinite(part.time));
    const words = timed
      ? split.parts.map((part) => ({
        text: part.text,
        start: Number.isFinite(part.time) ? part.time : null,
        end: null,
      }))
      : [];

    for (const start of stamps) {
      collected.push({
        text: trimText(split.text),
        start,
        end: null,
        timed,
        words: words.length ? words.map((word) => ({ text: word.text, start: word.start, end: null })) : [],
      });
    }
  }

  return { offsetMs, lines: finish(collected) };
}

// ---------------------------------------------------------------- WebVTT

function parseVtt(text) {
  const collected = [];
  const blocks = String(text).replace(/\r/g, '').split(/\n{2,}/);

  for (const block of blocks) {
    const body = block.split('\n').filter((line) => line.trim().length > 0);
    if (body.length === 0) continue;
    if (/^WEBVTT/.test(body[0])) body.shift();          // header block, possibly with metadata
    if (/^(NOTE|STYLE|REGION)\b/.test(body[0] || '')) continue;

    const timing = body.findIndex((line) => line.indexOf('-->') >= 0);
    if (timing < 0) continue;

    const parts = body[timing].split('-->');
    const start = clock(parts[0].trim().split(/\s+/)[0]);
    const end = clock((parts[1] || '').trim().split(/\s+/)[0]);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;

    const rawText = cleanMarkup(body.slice(timing + 1).join(' '));
    const split = splitInline(rawText, clock);
    const timed = split.parts.some((part) => Number.isFinite(part.time));
    const words = timed
      ? split.parts.map((part) => ({
        text: part.text,
        start: Number.isFinite(part.time) ? part.time : null,
        end: null,
      }))
      : [];

    collected.push({
      text: trimText(split.text),
      start,
      end: Number.isFinite(end) && end > start ? end : null,
      timed,
      words,
    });
  }

  return finish(collected);
}

// ---------------------------------------------------------------- QRC / YRC

function parseYrc(text) {
  let offsetMs = 0;
  const collected = [];

  for (const rawLine of String(text).split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    const meta = LRC_META.exec(line);
    if (meta && !YRC_LINE.test(line)) {
      if (/^offset$/i.test(meta[1])) offsetMs = Number(meta[2].trim()) || 0;
      continue;
    }

    const head = YRC_LINE.exec(line);
    if (!head) continue;
    const start = Number(head[1]) / 1000;
    const duration = Number(head[2]) / 1000;
    const body = head[3];
    if (!body.trim()) continue;

    const words = [];
    YRC_WORD.lastIndex = 0;
    let match;
    while ((match = YRC_WORD.exec(body))) {
      const text = match[4];
      if (!text.trim()) continue;
      words.push({ text, at: Number(match[1]) / 1000, len: Number(match[2]) / 1000 });
    }

    // Some sources count from the line, some from the song: whichever puts the first word at or
    // after the line start is the one in use.
    const relative = words.length > 0 && words[0].at < start;
    const placed = words.map((word) => ({
      text: word.text,
      start: relative ? start + word.at : word.at,
      end: relative ? start + word.at + word.len : word.at + word.len,
    }));

    collected.push({
      text: trimText(words.map((word) => word.text).join('') || body),
      start,
      end: Number.isFinite(duration) && duration > 0 ? start + duration : null,
      timed: placed.length > 0,
      words: placed,
    });
  }

  return { offsetMs, lines: finish(collected) };
}

// ---------------------------------------------------------------- shared pieces

/** Splits "<00:12.30>字<00:12.90>符" into plain text plus timed parts. */
function splitInline(text, parse) {
  const parts = [];
  let plain = '';
  let last = 0;
  let pending = null;
  const cursor = new RegExp(INLINE_TIME.source, 'g');
  let match;

  while ((match = cursor.exec(text))) {
    const chunk = text.slice(last, match.index);
    plain += chunk;
    if (chunk.trim()) parts.push({ time: pending, text: chunk });
    const time = parse(match[1]);
    pending = Number.isFinite(time) ? time : pending;
    last = cursor.lastIndex;
  }
  const tail = text.slice(last);
  plain += tail;
  if (tail.trim()) parts.push({ time: pending, text: tail });

  return { text: plain, parts };
}

/** Sorts, fills in ends, and gives every line a word timeline. */
function finish(collected) {
  const lines = collected.filter((line) => line.text.length > 0);
  lines.sort((a, b) => a.start - b.start);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const next = lines[i + 1];
    let end = line.end;
    if (!(end > line.start)) {
      end = next ? Math.min(next.start, line.start + MAX_LINE) : line.start + 3;
    }
    if (!(end > line.start)) end = line.start + MIN_SPAN;
    line.end = end;

    if (line.words.length === 0) {
      line.words = synthesize(line.text, line.start, line.end);
      line.timed = false;
    } else {
      for (let w = 0; w < line.words.length; w++) {
        const word = line.words[w];
        const following = line.words[w + 1];
        if (!Number.isFinite(word.start)) word.start = line.start;
        word.start = Math.max(line.start, Math.min(word.start, line.end));
        const stop = following && Number.isFinite(following.start) ? following.start : line.end;
        word.end = Number.isFinite(word.end) && word.end > word.start ? word.end : Math.max(word.start + 0.01, stop);
      }
    }
  }
  return lines;
}

/** Line-level source: spread the characters out, giving punctuation a little more room. */
function synthesize(text, start, end) {
  const chars = Array.from(text);
  if (chars.length === 0) return [{ text: '', start, end }];
  const weights = chars.map((c) => (/[,，、;；:]/.test(c) ? 2 : (/[.。!！?？]/.test(c) ? 3 : 1)));
  const total = weights.reduce((a, b) => a + b, 0);
  const span = Math.max(MIN_SPAN, end - start);
  const words = [];
  let at = start;
  for (let i = 0; i < chars.length; i++) {
    const length = span * weights[i] / total;
    words.push({ text: chars[i], start: at, end: at + length });
    at += length;
  }
  return words;
}

function trimText(text) {
  return String(text).replace(/\s+/g, ' ').trim();
}

/** Drops markup that is not an inline timestamp (<i>, <c.yellow>, …) and decodes entities. */
function cleanMarkup(text) {
  return String(text)
    .replace(/<[^0-9:>][^>]*>/g, '')
    .replace(/&(amp|lt|gt|quot|#39|nbsp);/g, (whole, name) => ({
      amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ',
    })[name]);
}

/** "mm:ss.mmm", "mm:ss.xx", "hh:mm:ss.mmm" - all of them are the same repeated base-60 sum. */
function clock(value) {
  const parts = String(value).trim().split(':');
  if (parts.length === 0 || parts.some((part) => part === '' || !/^\d+(\.\d+)?$/.test(part))) return NaN;
  let total = 0;
  for (const part of parts) total = total * 60 + Number(part);
  return total;
}

function round(value) {
  return Math.round(value * 1000) / 1000;
}
