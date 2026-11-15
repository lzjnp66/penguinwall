/* One JSON GET, with the options the sidecar always needs.
 *
 * Both the lyric fallback and the search route ask a platform for JSON, and both have to keep
 * working on a machine whose local resolver answers with 0.0.0.0 - so the caller hands in the
 * resolver's `lookup` and this module does the rest: UA, Referer, timeout, no compression (we
 * parse the body as UTF-8 ourselves).
 */

import https from 'node:https';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
         + '(KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';
const TimeoutMs = 10000;

/** -> parsed JSON body; rejects on non-200, timeout or a body that is not JSON. */
export function getJson(target, { referer, lookup, timeout = TimeoutMs } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { 'user-agent': UA, 'accept': 'application/json, */*', 'accept-encoding': 'identity' };
    if (referer) headers.referer = referer;

    const options = { headers, timeout };
    if (lookup) options.lookup = lookup;

    const request = https.get(target, options, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        if (res.statusCode !== 200) { reject(new Error('HTTP ' + res.statusCode)); return; }
        try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
        catch { reject(new Error('not JSON')); }
      });
    });
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', reject);
  });
}
