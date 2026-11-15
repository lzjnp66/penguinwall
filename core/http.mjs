/* One JSON GET, with the options the sidecar always needs.
 *
 * Both the lyric fallback and the search route ask a platform for JSON, and both have to keep
 * working on a machine whose local resolver answers with 0.0.0.0 - so the caller hands in the
 * resolver's `lookup` and this module does the rest: UA, Referer, timeout, no compression.
 *
 * Encoding is not always UTF-8: 酷我 and 咪咕 still answer in GB18030, and node can decode that
 * (full ICU), so the caller says which one it expects.
 */

import http from 'node:http';
import https from 'node:https';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
         + '(KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';
const TimeoutMs = 10000;

/** -> parsed JSON body; rejects on non-200, timeout or a body that is not JSON. */
export async function getJson(target, options = {}) {
  const text = await getText(target, options);
  try {
    return JSON.parse(text);
  } catch {
    throw new Error('not JSON');
  }
}

/** -> body as a string, decoded with `options.encoding` or whatever charset the header names. */
export function getText(target, { referer, lookup, timeout = TimeoutMs, encoding } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { 'user-agent': UA, 'accept': '*/*', 'accept-encoding': 'identity' };
    if (referer) headers.referer = referer;

    const options = { headers, timeout };
    if (lookup) options.lookup = lookup;

    // 酷狗 and 酷我 only answer over plain http on this machine, so the scheme picks the module.
    const transport = /^http:/i.test(target) ? http : https;
    const request = transport.get(target, options, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        if (res.statusCode !== 200) { reject(new Error('HTTP ' + res.statusCode)); return; }
        resolve(decode(Buffer.concat(chunks), encoding || charsetOf(res.headers['content-type'])));
      });
    });
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', reject);
  });
}

/** `text/plain; charset=utf-8` -> utf-8. Some platforms flip between UTF-8 and GB18030. */
function charsetOf(contentType) {
  const match = /charset\s*=\s*"?([\w.:-]+)"?/i.exec(contentType || '');
  return match ? match[1] : '';
}

function decode(buffer, encoding) {
  if (!encoding || encoding === 'utf-8' || encoding === 'utf8') return buffer.toString('utf8');
  try {
    return new TextDecoder(encoding).decode(buffer);
  } catch {
    return buffer.toString('utf8');
  }
}
