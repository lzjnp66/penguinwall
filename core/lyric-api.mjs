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

import https from 'node:https';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
         + '(KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';
const TimeoutMs = 10000;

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

  function netease(id) {
    return ask('https://music.163.com/api/song/lyric?id=' + encodeURIComponent(id) + '&lv=-1&tv=-1',
      'https://music.163.com/').then((body) => {
      if (!body || !body.lrc || !body.lrc.lyric) return null;
      const tlyric = (body.tlyric && body.tlyric.lyric) || '';
      log('lyric: platform api hit for wy ' + id + ' (' + body.lrc.lyric.length + ' bytes'
          + (tlyric ? ', translated' : '') + ')');
      return { lyric: body.lrc.lyric, tlyric };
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

  /** One JSON GET - the caller's `lookup` keeps it working where the local DNS is a filter. */
  function ask(target, referer) {
    return new Promise((resolve, reject) => {
      const options = {
        headers: { 'user-agent': UA, 'referer': referer, 'accept': 'application/json, */*',
                   'accept-encoding': 'identity' },
        timeout: TimeoutMs,
      };
      if (lookup) options.lookup = lookup;

      const request = https.get(target, options, (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode !== 200) { reject(new Error('HTTP ' + res.statusCode)); return; }
          try { resolve(JSON.parse(text)); }
          catch { reject(new Error('not JSON')); }
        });
      });
      request.on('timeout', () => request.destroy(new Error('timeout')));
      request.on('error', reject);
    });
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
