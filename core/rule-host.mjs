/* 共享规则脚本沙箱子进程（§4 @js: 沙箱 API）。
 *
 * 与 lx-host.mjs 同构：独立子进程 + vm.createContext，严禁暴露 fs / process / require / fetch / Buffer。
 * 网络请求一律经 IPC 回到父进程校验 allowedHosts 白名单；同步死循环由 vm timeout 强断，
 * 异步死等由父进程强杀并重启。
 */

import crypto from 'node:crypto';
import vm from 'node:vm';
import { selectHtml } from './rule-engine.mjs';

let httpSeq = 0;
const pendingHttp = new Map();

function hostHttp(execId, method, url, body, opts) {
  return new Promise((resolve, reject) => {
    const reqId = ++httpSeq;
    pendingHttp.set(reqId, { resolve, reject });
    process.send({
      type: 'http',
      reqId,
      execId,
      url: String(url || ''),
      options: sanitizeOptions(method, body, opts),
    });
  });
}

function sanitizeOptions(method, body, opts) {
  const out = { method: method || 'GET' };
  if (body !== undefined && body !== null) {
    out.body = typeof body === 'string' ? body : JSON.stringify(body);
  }
  if (opts && typeof opts === 'object') {
    if (opts.timeout) out.timeout = Number(opts.timeout);
    if (opts.headers && typeof opts.headers === 'object') {
      out.headers = {};
      for (const [k, v] of Object.entries(opts.headers)) {
        out.headers[String(k)] = String(v);
      }
    }
  }
  return out;
}

function makePwApi(execId) {
  return {
    http: {
      get: (url, opts) => hostHttp(execId, 'GET', url, null, opts),
      post: (url, body, opts) => hostHttp(execId, 'POST', url, body, opts),
    },
    html: {
      select: (html, selector, opts) => selectHtml(html, selector, opts),
    },
    crypto: {
      md5: (s) => crypto.createHash('md5').update(String(s == null ? '' : s), 'utf8').digest('hex'),
      sha256: (s) => crypto.createHash('sha256').update(String(s == null ? '' : s), 'utf8').digest('hex'),
      aesDecrypt: (data, key, iv, mode = 'aes-128-cbc') => {
        const alg = String(mode || 'aes-128-cbc').toLowerCase();
        const decipher = crypto.createDecipheriv(alg, toKeyBuf(key), iv ? toKeyBuf(iv) : Buffer.alloc(0));
        let out = decipher.update(String(data == null ? '' : data), 'base64', 'utf8');
        out += decipher.final('utf8');
        return out;
      },
    },
    base64: {
      encode: (s) => Buffer.from(String(s == null ? '' : s), 'utf8').toString('base64'),
      decode: (s) => Buffer.from(String(s == null ? '' : s), 'base64').toString('utf8'),
    },
  };
}

function toKeyBuf(val) {
  if (typeof val === 'string') return Buffer.from(val, 'utf8');
  return Buffer.from(String(val == null ? '' : val), 'utf8');
}

function sandboxConsole() {
  const emit = (level) => (...args) => {
    try {
      const msg = args.map((a) => {
        try { return typeof a === 'string' ? a : JSON.stringify(a); } catch { return String(a); }
      }).join(' ');
      process.send({ type: 'log', level, message: msg });
    } catch { /* parent gone */ }
  };
  return { log: emit('log'), info: emit('info'), warn: emit('warn'), error: emit('error') };
}

function compileUserScript(code, filename) {
  // 优先尝试作为表达式求值（兼容 `result.list[0]...map(...)` 单表达式），语法不合再包裹为语句块。
  try {
    return new vm.Script(`(async () => (\n${code}\n))()`, { filename });
  } catch {
    return new vm.Script(`(async () => {\n${code}\n})()`, { filename });
  }
}

async function runExec(msg) {
  const execId = msg.id;
  const ctx = msg.ctx || {};
  const syncTimeoutMs = Math.max(100, Number(msg.syncTimeoutMs) || 10000);

  const sandbox = {
    pw: makePwApi(execId),
    console: sandboxConsole(),
    URL,
    URLSearchParams,
    TextEncoder,
    TextDecoder,
    atob,
    btoa,
    setTimeout,
    clearTimeout,
    __ctxJson: JSON.stringify(ctx),
  };

  const context = vm.createContext(sandbox, {
    codeGeneration: { strings: false, wasm: false },
  });

  // 在 VM 内部解析上下文对象，使 result 等原型完全归属 VM realm，杜绝原型链逃逸至宿主 Function。
  vm.runInContext(
    `const __c = JSON.parse(__ctxJson);
     var result = __c.result;
     var baseUrl = __c.baseUrl;
     var key = __c.key;
     var page = __c.page;
     var categoryId = __c.categoryId;
     var detailId = __c.detailId;
     var episodeUrl = __c.episodeUrl;
     delete __ctxJson;`,
    context,
    { timeout: 1000 }
  );

  const script = compileUserScript(msg.code || '', `rule-${execId}.js`);
  const promise = script.runInContext(context, { timeout: syncTimeoutMs });
  return await promise;
}

process.on('message', (msg) => {
  if (!msg || !msg.type) return;

  if (msg.type === 'http-result') {
    const pending = pendingHttp.get(msg.id);
    pendingHttp.delete(msg.id);
    if (!pending) return;
    if (msg.err) {
      const err = new Error(msg.err);
      if (msg.code) err.code = msg.code;
      if (msg.blockedHost) err.blockedHost = msg.blockedHost;
      pending.reject(err);
    } else {
      pending.resolve({ statusCode: msg.statusCode, headers: msg.headers, body: msg.body });
    }
    return;
  }

  if (msg.type === 'exec') {
    runExec(msg)
      .then((value) => {
        process.send({ type: 'result', id: msg.id, value: value === undefined ? null : value });
      })
      .catch((error) => {
        process.send({
          type: 'error',
          id: msg.id,
          message: String((error && error.message) || error),
          code: error && error.code ? error.code : '',
          blockedHost: error && error.blockedHost ? error.blockedHost : '',
        });
      });
  }
});

process.on('disconnect', () => process.exit(0));
