/* One LX user-API script, one process, one vm context.
 *
 * The script only ever sees `lx` (the documented LX Music user-API surface) and a handful of
 * plain JavaScript globals. No require, no process, no fs, no fetch: everything it wants from
 * the network goes back over IPC to the kernel side, which decides whether the host is allowed.
 *
 * The parent (core/lx.mjs) kills this process on a timeout, so a script that loops forever or
 * blocks costs one restart, never the wallpaper.
 */

import fs from 'node:fs';
import vm from 'node:vm';

const scriptFile = process.argv[2];
let source;
try {
  source = fs.readFileSync(scriptFile, 'utf8');
} catch (error) {
  process.send({ type: 'fatal', message: 'cannot read script: ' + ((error && error.message) || error) });
  process.exit(2);
}

const EVENT_NAMES = { request: 'request', inited: 'inited', updateAlert: 'updateAlert' };

let handler = null;
let httpSeq = 0;
const pendingHttp = new Map();

const lx = {
  version: 'penguin-lx/1',
  // What LX tells a script about its host. The 星海 source only reads `platform`.
  env: { platform: 'windows', appVersion: '2.0.0', lang: 'zh-CN' },
  EVENT_NAMES,

  on(name, callback) {
    if (name === EVENT_NAMES.request && typeof callback === 'function') handler = callback;
  },

  send(name, payload) {
    if (name === EVENT_NAMES.inited) process.send({ type: 'inited', payload });
    else if (name === EVENT_NAMES.updateAlert) process.send({ type: 'updateAlert', payload });
  },

  // Callback style, exactly like LX: (err, { statusCode, headers, body }).
  request(url, options, callback) {
    const id = ++httpSeq;
    if (typeof callback === 'function') pendingHttp.set(id, callback);
    process.send({ type: 'http', id, url: String(url), options: plainOptions(options) });
    return () => { pendingHttp.delete(id); };   // "abort": the answer is just dropped
  },

  // Buffers are handed over as plain data; the script only encodes base64 with them.
  utils: {
    buffer: {
      from: (value, encoding) => Buffer.from(value, encoding || 'utf-8'),
      bufToString: (buffer, encoding) => Buffer.from(buffer).toString(encoding || 'utf-8'),
    },
  },
};

const sandbox = {
  lx,
  console: scriptConsole(),
  setTimeout, clearTimeout, setInterval, clearInterval, queueMicrotask,
  URL, URLSearchParams, TextEncoder, TextDecoder, atob, btoa,
};
const context = vm.createContext(sandbox);

process.on('message', (message) => {
  if (!message || !message.type) return;

  if (message.type === 'http-result') {
    const callback = pendingHttp.get(message.id);
    pendingHttp.delete(message.id);
    if (!callback) return;
    if (message.err) return callback(new Error(message.err), null);
    return callback(null, { statusCode: message.statusCode, headers: message.headers, body: message.body });
  }

  if (message.type === 'ask') {
    Promise.resolve()
      .then(() => {
        if (!handler) throw new Error('script did not register a request handler');
        return handler(message.payload);
      })
      .then((value) => process.send({ type: 'result', id: message.id, ok: true, value: value === undefined ? null : value }))
      .catch((error) => process.send({
        type: 'error', id: message.id,
        message: String((error && error.message) || error),
      }));
  }
});

process.on('uncaughtException', (error) => fatal(error));
process.on('unhandledRejection', (error) => fatal(error));
// The kernel went away (or killed us): do not linger as an orphan our restart could double up with.
process.on('disconnect', () => process.exit(0));

try {
  // Synchronous runs only: an endless loop at load time is cut here, an endless await by the parent.
  vm.runInContext(source, context, { filename: scriptFile, timeout: 10000 });
} catch (error) {
  fatal(error);
}

function fatal(error) {
  try { process.send({ type: 'fatal', message: String((error && error.stack) || error) }); } catch { /* parent gone */ }
  process.exit(1);
}

function plainOptions(options) {
  const out = {};
  if (!options || typeof options !== 'object') return out;
  if (options.method) out.method = String(options.method);
  if (options.timeout) out.timeout = Number(options.timeout);
  if (options.body !== undefined && options.body !== null) out.body = String(options.body);
  if (options.headers && typeof options.headers === 'object') {
    out.headers = {};
    for (const [key, value] of Object.entries(options.headers)) out.headers[String(key)] = String(value);
  }
  return out;
}

function scriptConsole() {
  const emit = (level) => (...args) => {
    try {
      process.send({ type: 'log', level, message: args.map((a) => {
        try { return typeof a === 'string' ? a : JSON.stringify(a); } catch { return String(a); }
      }).join(' ') });
    } catch { /* parent gone */ }
  };
  return { log: emit('log'), info: emit('info'), warn: emit('warn'), error: emit('error'), debug: emit('debug') };
}
