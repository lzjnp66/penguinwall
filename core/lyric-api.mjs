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

import { getJson } from './http.mjs';

export function createLyricApi({ lookup, log }) {
  return { fetchLyric };

  /** -> { lyric, tlyric } or null when the platform has nothing. */
  async function fetchLyric(source, info) {
    const id = info && (info.id || info.songmid || info.hash);
    if (!id) return null;

    try {
      if (source === 'wy') return await netease(String(id));
      if (source === 'tx') return await qq(String(info.songmid || id));
    } catch (error) {
      log('lyric: platform api for ' + source + ' ' + id + ' failed: ' + ((error && error.message) || error));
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
      log('lyric: platform api hit for wy ' + id + ' ('
          + (yrc ? 'yrc ' + yrc.length : 'lrc ' + lyric.length) + ' bytes'
          + (tlyric ? ', translated' : '') + ')');
      return { lyric, tlyric, yrc };
    });
  }

  function qq(mid) {
    return ask('https://c.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg?songmid='
      + encodeURIComponent(mid) + '&format=json&nobase64=1&g_tk=5381', 'https://y.qq.com/').then((body) => {
      if (!body || !body.lyric) return null;
      const lyric = decodeEntities(body.lyric);
      const tlyric = body.trans ? decodeEntities(body.trans) : '';
      log('lyric: platform api hit for tx ' + mid + ' (' + lyric.length + ' bytes'
          + (tlyric ? ', translated' : '') + ')');
      return { lyric, tlyric };
    });
  }

  /** The platform's answer as JSON - `lookup` keeps it working where local DNS is a filter. */
  function ask(target, referer) {
    return getJson(target, { referer, lookup });
  }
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
