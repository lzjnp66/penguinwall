/* DNS for the sidecar: the system resolver is not always the truth.
 *
 * On this desktop `yy.zddyr.top` (the backend of the 星海 LX source) resolves to 0.0.0.0 / :: -
 * a local filter - while the host itself answers `200` in a second when you connect to its real
 * address. LX Music never notices because Chromium keeps its own resolver; our node process asks
 * the system and gets a black hole, so the music source looked broken when it was only unreachable.
 *
 * So: ask the system first (cheap, right most of the time), and when the answer is a black hole or
 * nothing at all, ask a DNS-over-HTTPS endpoint and use that address. Only the address is replaced -
 * TLS still carries the real hostname (SNI) and the Host header stays the same, which is exactly
 * what a filter that only poisons DNS cannot stop.
 */

import dns from 'node:dns';
import https from 'node:https';

const Blocked = new Set(['0.0.0.0', '::', '::0']);
const DefaultDoh = 'https://dns.alidns.com/resolve';
const MaxTtlMs = 600000;
const MinTtlMs = 30000;
const DohTimeoutMs = 6000;

export function createResolver({ doh, log }) {
  const endpoint = doh || process.env.PENGUIN_DOH || DefaultDoh;
  const cache = new Map();   // hostname -> { address, family, exp }
  let dohCount = 0;

  return { lookup, endpoint, stats };

  function stats() {
    return { endpoint, cached: cache.size, dohLookups: dohCount };
  }

  /** The `lookup` option node's http/https requests take - same signature as dns.lookup. */
  function lookup(hostname, options, callback) {
    if (typeof options === 'function') { callback = options; options = {}; }
    const wantAll = !!(options && options.all);
    const family = (options && options.family) || 0;
    const finishOne = (error, address, kind) => {
      if (!callback) return;
      if (wantAll) return callback(error, error ? [] : [{ address, family: kind }]);
      callback(error, address, kind);
    };
    // When node asks for every address (autoSelectFamily) hand back the whole list, IPv4 first:
    // this desktop has working IPv4 but a routed-nowhere IPv6 on some CDNs, and a single IPv6 pick
    // is what "connect timeout" looked like before. Node then walks the list itself.
    const finishList = (error, list) => {
      if (!callback) return;
      if (error) return callback(error);
      if (!wantAll) return callback(null, list[0].address, list[0].family);
      callback(null, list);
    };
    const preferV4 = (list) => list.filter((entry) => entry.family === 4)
      .concat(list.filter((entry) => entry.family !== 4));

    if (isAddress(hostname)) return finishOne(null, hostname, hostname.indexOf(':') >= 0 ? 6 : 4);

    const hit = cache.get(hostname);
    if (hit && hit.exp > Date.now() && (family === 0 || family === hit.family)) {
      return finishOne(null, hit.address, hit.family);
    }

    dns.lookup(hostname, { all: true, verbatim: true }, (error, list) => {
      const usable = (list || []).filter((entry) => entry && !Blocked.has(entry.address)
        && (family === 0 || entry.family === family));
      if (usable.length) {
        const ordered = preferV4(usable);
        const first = ordered[0];
        cache.set(hostname, { address: first.address, family: first.family, exp: Date.now() + MinTtlMs });
        return finishList(null, ordered.map((entry) => ({ address: entry.address, family: entry.family })));
      }

      // Blocked, or the system has nothing: the whole point of this module.
      dohLookup(hostname, family).then(
        (answer) => {
          cache.set(hostname, { address: answer.address, family: answer.family, exp: Date.now() + answer.ttlMs });
          dohCount++;
          log('dns: ' + hostname + ' -> ' + answer.address + ' (DoH ' + endpoint + ', ' + Math.round(answer.ttlMs / 1000)
              + 's)' + (list && list.length ? ', system said ' + list[0].address : ''));
          finishOne(null, answer.address, answer.family);
        },
        (failure) => {
          log('dns: ' + hostname + ' failed: ' + ((failure && failure.message) || failure));
          finishOne(failure);
        });
    });
  }

  async function dohLookup(hostname, family) {
    const types = family === 6 ? ['AAAA'] : family === 4 ? ['A'] : ['A', 'AAAA'];
    let lastError = null;
    for (const type of types) {
      let answer;
      try { answer = await ask(hostname, type); }
      catch (error) { lastError = error; continue; }
      if (answer) return answer;
    }
    throw lastError || new Error('no address for ' + hostname);
  }

  /** One JSON DNS query (application/dns-json: Cloudflare, Google and AliDNS all speak it). */
  function ask(hostname, type) {
    return new Promise((resolve, reject) => {
      let target;
      try {
        target = new URL(endpoint);
        target.searchParams.set('name', hostname);
        target.searchParams.set('type', type);
      } catch (error) {
        reject(new Error('bad DoH endpoint: ' + endpoint));
        return;
      }

      const request = https.get(target, { headers: { accept: 'application/dns-json' }, timeout: DohTimeoutMs }, (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          if (res.statusCode !== 200) { reject(new Error('DoH HTTP ' + res.statusCode)); return; }
          let json;
          try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); }
          catch (error) { reject(new Error('DoH returned no JSON')); return; }

          const wanted = type === 'AAAA' ? 28 : 1;
          const answers = Array.isArray(json.Answer) ? json.Answer : [];
          const hit = answers.find((entry) => entry && entry.type === wanted
            && typeof entry.data === 'string' && !Blocked.has(entry.data));
          if (!hit) { resolve(null); return; }
          resolve({
            address: hit.data,
            family: type === 'AAAA' ? 6 : 4,
            ttlMs: Math.min(MaxTtlMs, Math.max(MinTtlMs, (Number(hit.TTL) || 60) * 1000)),
          });
        });
      });

      request.on('timeout', () => request.destroy(new Error('DoH timeout')));
      request.on('error', reject);
    });
  }
}

function isAddress(value) {
  return /^\d{1,3}(\.\d{1,3}){3}$/.test(value) || value.indexOf(':') >= 0;
}
