/* Stream proxy: the one address MediaPlayer is allowed to know about.
 *
 * Why it exists at all: Media Foundation opens a URL with `Range: bytes=0-` and expects 206, and
 * most music CDNs refuse to serve without their own Referer/User-Agent. So every remote track is
 * fetched here instead - Range and redirects pass through, UA/Referer are supplied, and when the
 * upstream ignores Range we slice the stream ourselves and still answer 206, because that is what
 * keeps seeking working.
 */

import http from 'node:http';
import https from 'node:https';

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 '
         + '(KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36';

const FORWARDED = ['content-type', 'content-length', 'content-range', 'accept-ranges',
                   'last-modified', 'etag', 'cache-control', 'expires', 'content-encoding'];
const maxRedirects = 4;
const idleTimeoutMs = 20000;

export function createProxy({ log, lookup }) {
  /**
   * GET/HEAD /proxy?u=<absolute url>[&ref=<referer>][&ua=<user agent>]
   * Returns whatever the upstream has, with Range semantics fixed up.
   */
  return async function handle(req, res, url) {
    const target = url.searchParams.get('u');
    if (!target) return fail(res, 400, 'missing u=');

    let upstreamUrl;
    try {
      upstreamUrl = new URL(target);
    } catch {
      return fail(res, 400, 'u= is not an absolute url');
    }
    if (upstreamUrl.protocol !== 'http:' && upstreamUrl.protocol !== 'https:') {
      return fail(res, 400, 'only http(s) may be proxied');
    }

    const range = req.headers.range || null;
    const referer = url.searchParams.get('ref') || null;
    const userAgent = url.searchParams.get('ua') || UA;

    let upstream;
    try {
      upstream = await open(upstreamUrl, { method: req.method === 'HEAD' ? 'HEAD' : 'GET',
                                           range, referer, userAgent, lookup });
    } catch (error) {
      log('proxy: ' + upstreamUrl.host + ' failed: ' + ((error && error.message) || error));
      return fail(res, 502, String((error && error.message) || error));
    }

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Expose-Headers', 'content-range, content-length, accept-ranges');
    res.setHeader('Accept-Ranges', 'bytes');

    // The happy path: upstream honoured the Range and said so.
    if (upstream.status === 206) {
      for (const name of FORWARDED) {
        const value = upstream.headers[name];
        if (value !== undefined) res.setHeader(name, value);
      }
      res.writeHead(206);
      if (req.method === 'HEAD') { upstream.stream.destroy(); res.end(); return; }
      relay(upstream, res);
      return;
    }

    if (upstream.status !== 200) {
      upstream.stream.destroy();
      log('proxy: upstream ' + upstream.status + ' for ' + upstreamUrl.host + upstreamUrl.pathname);
      return fail(res, 502, 'upstream ' + upstream.status);
    }

    for (const name of FORWARDED) {
      const value = upstream.headers[name];
      if (value !== undefined && name !== 'content-range') res.setHeader(name, value);
    }

    const total = Number(upstream.headers['content-length']);
    const wanted = parseRange(range, total);

    // Upstream ignored Range: answer it anyway, by skipping and truncating as we copy.
    if (wanted && Number.isFinite(total) && total > 0) {
      const end = wanted.end === null ? total - 1 : Math.min(wanted.end, total - 1);
      if (wanted.start >= total || end < wanted.start) {
        upstream.stream.destroy();
        res.setHeader('Content-Range', 'bytes */' + total);
        res.writeHead(416);
        res.end();
        return;
      }
      res.setHeader('Content-Range', 'bytes ' + wanted.start + '-' + end + '/' + total);
      res.setHeader('Content-Length', String(end - wanted.start + 1));
      res.writeHead(206);
      if (req.method === 'HEAD') { upstream.stream.destroy(); res.end(); return; }
      relay(upstream, res, wanted.start, end - wanted.start + 1);
      return;
    }

    if (req.method === 'HEAD') { upstream.stream.destroy(); res.writeHead(200); res.end(); return; }
    res.writeHead(200);
    relay(upstream, res);
  };
}

function open(url, { method, range, referer, userAgent, redirects = maxRedirects, lookup }) {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const headers = { 'user-agent': userAgent, 'accept': '*/*', 'accept-encoding': 'identity' };
    if (range) headers.range = range;
    if (referer) headers.referer = referer;

    const settings = { method, headers };
    if (lookup) settings.lookup = lookup;   // DoH fallback for hosts the local resolver black-holes

    const request = client.request(url, settings, (stream) => {
      // Follow redirects by hand: the Location may leave the original host.
      if (stream.statusCode >= 300 && stream.statusCode < 400 && stream.headers.location) {
        stream.resume();
        if (redirects <= 0) { reject(new Error('too many redirects')); return; }
        let next;
        try { next = new URL(stream.headers.location, url); }
        catch (error) { reject(error); return; }
        open(next, { method, range, referer, userAgent, redirects: redirects - 1, lookup }).then(resolve, reject);
        return;
      }
      stream.setTimeout(idleTimeoutMs, () => {
        stream.destroy(new Error('upstream idle for ' + idleTimeoutMs + 'ms'));
      });
      resolve({ status: stream.statusCode, headers: stream.headers, stream });
    });

    request.setTimeout(15000, () => request.destroy(new Error('connect timeout')));
    request.on('error', reject);
    request.end();
  });
}

/** Copies the body, optionally skipping `skip` bytes and stopping after `take`. */
function relay(upstream, res, skip = 0, take = null) {
  let skipped = 0;
  let sent = 0;
  let stopped = false;

  const stop = () => {
    stopped = true;
    upstream.stream.destroy();
    try { res.end(); } catch { /* client already gone */ }
  };

  res.on('close', () => {
    if (!stopped) upstream.stream.destroy();
  });

  upstream.stream.on('data', (chunk) => {
    if (stopped) return;
    if (skipped < skip) {
      if (chunk.length <= skip - skipped) { skipped += chunk.length; return; }
      chunk = chunk.subarray(skip - skipped);
      skipped = skip;
    }
    if (take !== null) {
      const room = take - sent;
      if (room <= 0) { stop(); return; }
      if (chunk.length > room) chunk = chunk.subarray(0, room);
    }
    sent += chunk.length;
    const flushed = res.write(chunk);
    if (!flushed) {
      upstream.stream.pause();
      res.once('drain', () => { if (!stopped) upstream.stream.resume(); });
    }
    if (take !== null && sent >= take) stop();
  });
  upstream.stream.on('end', () => { if (!stopped) { stopped = true; res.end(); } });
  upstream.stream.on('error', () => { if (!stopped) { stopped = true; try { res.destroy(); } catch { /* fine */ } } });
}

/** `bytes=0-` / `bytes=1024-2047`; anything fancier (multi-range) is left to the upstream. */
export function parseRange(header, total) {
  if (!header) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return null;
  const start = match[1] === '' ? null : Number(match[1]);
  const end = match[2] === '' ? null : Number(match[2]);
  if (start === null && end === null) return null;
  if (start === null) {
    // suffix range: last N bytes
    if (!Number.isFinite(total) || total <= 0) return null;
    return { start: Math.max(0, total - end), end: null };
  }
  return { start, end: end === null ? null : end };
}

function fail(res, status, message) {
  const body = JSON.stringify({ ok: false, error: message });
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(body),
    'access-control-allow-origin': '*',
  });
  res.end(body);
}
