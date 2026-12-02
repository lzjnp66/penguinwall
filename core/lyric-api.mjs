/* Lyrics when the source has none.
 *
 * The 星海 script declares a `lyric` action but only ever answers with whatever its own backend
 * put next to the stream URL - and that backend leaves `lrc` empty, so `wy`/`kw` tracks come back
 * with a playable URL and no words. The platforms still publish them, so when the script has
 * nothing we ask the platform's own (public, key-less) lyric endpoint instead: same id, plain
 * JSON, and the result goes through exactly the same parser and cache as a script's answer.
 *
 * Only hosts seen to answer are queried; anything else returns null and the route reports
 * "音源没给歌词" as before.
 */

import { inflateSync } from 'node:zlib';
import { getJson } from './http.mjs';
import { detectFormat, formatLrcClock, parseLyric } from './lyric.mjs';

const KRC_MAGIC = Buffer.from('krc1', 'ascii');
const KRC_KEY = Uint8Array.from([
  0x40, 0x47, 0x61, 0x77, 0x5E, 0x32, 0x74, 0x47,
  0x51, 0x36, 0x31, 0x2D, 0xCE, 0xD2, 0x6E, 0x69,
]);

/** Decrypts a Kugou KRC payload (base64 or raw bytes): 4-byte 'krc1' header + 16-byte XOR + zlib. */
export function decryptKrc(encoded) {
  let raw;
  if (Buffer.isBuffer(encoded)) {
    raw = encoded;
  } else if (encoded instanceof Uint8Array) {
    raw = Buffer.from(encoded);
  } else if (typeof encoded === 'string') {
    const trimmed = encoded.trim();
    if (!trimmed) throw new Error('empty KRC payload');
    raw = Buffer.from(trimmed, 'base64');
  } else {
    throw new Error('invalid KRC payload type');
  }

  if (raw.length <= KRC_MAGIC.length || !raw.subarray(0, 4).equals(KRC_MAGIC)) {
    throw new Error('invalid KRC header');
  }

  // Only the 4-byte 'krc1' header is skipped; byte 5 ('8', 0x38) is ciphertext (0x38 ^ 0x40 = 0x78 zlib).
  const payload = raw.subarray(4);
  const xored = Buffer.allocUnsafe(payload.length);
  for (let i = 0; i < payload.length; i++) {
    xored[i] = payload[i] ^ KRC_KEY[i & 15];
  }

  const text = inflateSync(xored).toString('utf8').replace(/^\uFEFF/, '');
  if (!text.trim()) throw new Error('empty KRC text after inflate');
  return text;
}

export function createLyricApi({ lookup, log, kgKrc = true, fetchJson } = {}) {
  return { fetchLyric };

  /** -> { lyric, tlyric, yrc?, krc? } or null when the platform has nothing. */
  async function fetchLyric(source, info) {
    const id = info && (info.id || info.songmid || info.hash);
    if (!id) return null;

    try {
      if (source === 'wy') return await netease(String(id));
      if (source === 'tx') return await qq(String(info.songmid || id));
      if (source === 'kg') return await kugou(info);
      if (source === 'kw') return await kuwo(String(id));
    } catch (error) {
      if (log) log('lyric: platform api for ' + source + ' ' + id + ' failed: ' + ((error && error.message) || error));
      return null;
    }
    return null;
  }

  // yv=-1 asks for yrc: the platform's own word-by-word track ("[行起点,行时长](字起点,字时长,0)字").
  // It is public and key-less like the rest of this endpoint, and it is only present for some
  // songs - 3 of 14 in the sample that prompted this (2026-11-26: 私奔/海屿你/寂寞先生). When it
  // is missing `yrc` stays empty and the caller falls back to plain LRC, so nothing is lost.
  function netease(id) {
    return ask('https://music.163.com/api/song/lyric?id=' + encodeURIComponent(id) + '&lv=-1&tv=-1&yv=-1',
      'https://music.163.com/').then((body) => {
      if (!body) return null;
      const lyric = (body.lrc && body.lrc.lyric) || '';
      const yrc = (body.yrc && body.yrc.lyric) || '';
      if (!lyric && !yrc) return null;
      const tlyric = (body.tlyric && body.tlyric.lyric) || '';
      if (log) {
        log('lyric: platform api hit for wy ' + id + ' ('
            + (yrc ? 'yrc ' + yrc.length : 'lrc ' + lyric.length) + ' bytes'
            + (tlyric ? ', translated' : '') + ')');
      }
      return { lyric, tlyric, yrc };
    });
  }

  function qq(mid) {
    return ask('https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid='
      + encodeURIComponent(mid) + '&format=json&nobase64=1&g_tk=5381', 'https://y.qq.com/').then((body) => {
      if (!body || !body.lyric) return null;
      const lyric = decodeEntities(decodePossibleBase64(body.lyric));
      const tlyric = body.trans ? decodeEntities(decodePossibleBase64(body.trans)) : '';
      if (log) {
        log('lyric: platform api hit for tx ' + mid + ' (' + lyric.length + ' bytes'
            + (tlyric ? ', translated' : '') + ')');
      }
      return { lyric, tlyric };
    });
  }

  function kuwo(id) {
    return ask('http://m.kuwo.cn/newh5/singles/songinfoandlrc?musicId=' + encodeURIComponent(id),
      'http://m.kuwo.cn/').then((body) => {
      const list = body && body.data && Array.isArray(body.data.lrclist) ? body.data.lrclist : null;
      if (!list || !list.length) return null;
      const lines = [];
      for (const row of list) {
        if (!row) continue;
        const sec = Number(row.time);
        if (!Number.isFinite(sec) || sec < 0) continue;
        lines.push('[' + formatLrcClock(sec) + ']' + String(row.lineLyric || '').trim());
      }
      if (!lines.length) return null;
      const lyric = lines.join('\n');
      if (log) log('lyric: platform api hit for kw ' + id + ' (lrc ' + lyric.length + ' chars)');
      return { lyric, tlyric: '' };
    });
  }

  async function kugou(info) {
    const hash = String((info && (info.hash || info.id)) || '').trim().toUpperCase();
    if (!hash) return null;

    const rawDur = Number(info && (info.durationMs ?? info.duration ?? info.interval)) || 0;
    const durationMs = rawDur > 0 && rawDur < 10000 ? Math.round(rawDur * 1000) : Math.round(rawDur);
    const searchUrl = 'http://krcs.kugou.com/search?ver=1&man=yes&client=mobi&keyword=&duration='
      + (durationMs > 0 ? String(durationMs) : '')
      + '&hash=' + encodeURIComponent(hash);

    const search = await ask(searchUrl, 'http://kugou.com/');
    const candidates = search && Array.isArray(search.candidates) ? search.candidates : [];
    const cand = candidates.find((item) => item && item.id && item.accesskey);
    if (!cand) return null;

    const candId = String(cand.id).trim();
    const candKey = String(cand.accesskey).trim();
    const downloadUrl = (fmt) => 'http://lyrics.kugou.com/download?ver=1&client=pc&id='
      + encodeURIComponent(candId)
      + '&accesskey=' + encodeURIComponent(candKey)
      + '&fmt=' + fmt
      + '&charset=utf8';

    if (kgKrc) {
      try {
        const dl = await ask(downloadUrl('krc'), 'http://kugou.com/');
        if (dl && typeof dl.content === 'string' && dl.content.trim()) {
          const krc = decryptKrc(dl.content);
          if (detectFormat(krc) === 'krc' && parseLyric(krc, { format: 'krc' }).lines.length > 0) {
            if (log) log('lyric: platform api hit for kg ' + hash + ' (krc ' + krc.length + ' chars)');
            return { krc, lyric: '', tlyric: '' };
          }
        }
      } catch (error) {
        if (log) log('lyric: kg krc decrypt/parse failed for ' + hash + ': ' + ((error && error.message) || error));
      }
    }

    try {
      const dl = await ask(downloadUrl('lrc'), 'http://kugou.com/');
      const rawContent = dl && typeof dl.content === 'string' ? dl.content.trim() : '';
      if (rawContent) {
        const lrc = (rawContent.startsWith('[')
          ? rawContent
          : Buffer.from(rawContent, 'base64').toString('utf8')).replace(/^\uFEFF/, '');
        if (lrc.trim()) {
          if (log) log('lyric: platform api hit for kg ' + hash + ' (lrc ' + lrc.length + ' chars)');
          return { lyric: lrc, tlyric: '' };
        }
      }
    } catch (error) {
      if (log) log('lyric: kg lrc fallback failed for ' + hash + ': ' + ((error && error.message) || error));
    }

    return null;
  }

  /** The platform's answer as JSON - `lookup` keeps it working where local DNS is a filter. */
  function ask(target, referer) {
    if (typeof fetchJson === 'function') return fetchJson(target, { referer, lookup });
    return getJson(target, { referer, lookup });
  }
}

/** Some QQ responses still arrive base64-encoded despite nobase64=1. */
function decodePossibleBase64(text) {
  const trimmed = String(text || '').trim();
  if (!trimmed || trimmed.includes('[') || trimmed.length <= 16) return trimmed;
  if (!/^[A-Za-z0-9+/=\r\n]+$/.test(trimmed)) return trimmed;
  try {
    const decoded = Buffer.from(trimmed.replace(/\s+/g, ''), 'base64').toString('utf8').replace(/^\uFEFF/, '');
    if (decoded.includes('[')) return decoded;
  } catch {
    // keep raw string
  }
  return trimmed;
}

/** QQ hands its lyrics back HTML-escaped (`&apos;` shows up in every English title). */
function decodeEntities(text) {
  return String(text)
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, code) => String.fromCharCode(Number(code)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}
