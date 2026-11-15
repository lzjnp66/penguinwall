/* LX Music 音源：直接读 LX 已经装好的用户 API 脚本，用起来。
 *
 * 不抄 LX 的界面，也不重做它的平台逻辑：LX 把「歌名/ID → 播放地址」这一步交给用户 API 脚本，
 * 这里做的事就是——把 LX 已经存下的脚本（%APPDATA%\lx-music-desktop\LxDatas\user_api.json，
 * gz_ 编码也认）拉起来，跑在独立进程里，替它把网络请求转出去，然后把 script 返回的地址交给我们
 * 自己的播放器。
 *
 * 一个脚本 = 一个进程 = 一个 vm 上下文（core/lx-host.mjs）。脚本要的每个请求都回到这里，
 * 只放行它自己写死的域名 + 回环地址；超时就杀掉重启。
 */

import { fork } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const MaxBody = 8 * 1024 * 1024;
const InitTimeoutMs = 12000;
const AskTimeoutMs = 25000;

export function createLx({ folder, importFile, log, lookup }) {
  const scripts = [];        // { name, version, sources, child, allowed, restarts }
  // Copies of the unpacked scripts live under <folder>\.cache: readdirSync skips subfolders, so
  // they never get loaded twice, and the kernel never sees a .js it did not put there itself.
  const looseFolder = folder || path.join(process.env.LOCALAPPDATA || process.cwd(), 'penguin-wall', 'lx');
  const cacheFolder = path.join(looseFolder, '.cache');
  let started = false;

  return { start, stop, sources, ask };

  /** Loads every script LX knows about plus loose *.js dropped in `folder`. */
  function start() {
    if (started) return;
    started = true;

    log('lx: folder=' + looseFolder + (importFile ? ' import=' + importFile : ' import=off (only our own)'));
    const entries = loadScripts(looseFolder, importFile, log);
    if (entries.length === 0) {
      log('lx: no scripts (looked in ' + (importFile || 'nothing') + ' and ' + looseFolder + ')');
      return;
    }

    for (const entry of entries) {
      const state = {
        name: entry.name,
        version: entry.version,
        text: entry.text,
        sources: null,
        child: null,
        allowed: hostsIn(entry.text),
        restarts: 0,
      };
      scripts.push(state);
      spawn(state);
    }
  }

  function stop() {
    for (const state of scripts) {
      if (state.child) { try { state.child.kill(); } catch { /* already gone */ } }
      state.child = null;
    }
  }

  /** Flat view for the panel: which platform each loaded script can resolve. */
  function sources() {
    const out = [];
    for (const state of scripts) {
      out.push({
        name: state.name,
        version: state.version,
        alive: !!state.child,
        sources: state.sources || {},
      });
    }
    return out;
  }

  /** Asks whichever script provides `source` for one of its actions. */
  function ask(source, action, info) {
    const state = scripts.find((item) => item.sources && item.sources[source]);
    if (!state) return Promise.reject(pending('没有能处理 ' + source + ' 的音源脚本'));
    if (!state.child) {
      spawn(state);   // it died earlier: give it one more go
      return Promise.reject(pending(state.name + ' 正在重启，请稍后再试'));
    }

    const id = ++askSeq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        state.pending.delete(id);
        log('lx: ' + state.name + ' timed out on ' + action + '/' + source + ', killing it');
        try { state.child.kill(); } catch { /* gone */ }
        state.child = null;
        reject(new Error('音源脚本超时（' + Math.round(AskTimeoutMs / 1000) + ' 秒）'));
      }, AskTimeoutMs);

      state.pending.set(id, { resolve, reject, timer });
      state.child.send({ type: 'ask', id, payload: { source, action, info } });
    });
  }

  // ---------------------------------------------------------------- one script

  function spawn(state) {
    if (state.pending === undefined) state.pending = new Map();

    let child;
    try {
      child = fork(path.join(scriptFolder(), 'lx-host.mjs'), [writeCache(state, cacheFolder)], { silent: true });
    } catch (error) {
      log('lx: cannot start ' + state.name + ': ' + ((error && error.message) || error));
      return;
    }
    state.child = child;

    child.stdout.on('data', (chunk) => log('lx[' + state.name + ']: ' + String(chunk).trim()));
    child.stderr.on('data', (chunk) => log('lx[' + state.name + '] err: ' + String(chunk).trim()));

    child.on('message', (message) => handleMessage(state, message));
    child.on('exit', (code) => {
      for (const [, pending] of state.pending) { clearTimeout(pending.timer); pending.reject(new Error(state.name + ' 已退出')); }
      state.pending.clear();
      state.child = null;
      state.sources = null;
      if (code !== 0 && state.restarts < 3) log('lx: ' + state.name + ' exited (code=' + code + ')');
    });

    // inited arrives synchronously from the script's startup; wait for it before answering questions.
    state.ready = (async () => {
      const deadline = Date.now() + InitTimeoutMs;
      while (Date.now() < deadline) {
        if (state.sources) return;
        if (!state.child) return;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      if (!state.sources) log('lx: ' + state.name + ' did not report any source within '
                              + InitTimeoutMs / 1000 + 's');
    })();
  }

  function handleMessage(state, message) {
    if (!message || !message.type) return;

    if (message.type === 'inited') {
      const payload = message.payload || {};
      state.sources = payload.sources || {};
      const names = Object.keys(state.sources);
      log('lx: ' + state.name + (state.version ? ' ' + state.version : '') + ' ready, sources='
          + (names.length ? names.join(',') : 'none') + (payload.status === false ? ' (status=false)' : ''));
      return;
    }

    if (message.type === 'updateAlert') {
      log('lx: ' + state.name + ' update available: '
          + String((message.payload && (message.payload.log || message.payload.updateUrl)) || '').slice(0, 200));
      return;
    }

    if (message.type === 'log') {
      log('lx[' + state.name + '] ' + message.message);
      return;
    }

    if (message.type === 'http') {
      forward(state, message);
      return;
    }

    if (message.type === 'result' || message.type === 'error') {
      const pending = state.pending.get(message.id);
      if (!pending) return;
      state.pending.delete(message.id);
      clearTimeout(pending.timer);
      if (message.type === 'result') pending.resolve(message.value);
      else pending.reject(new Error(message.message || 'script error'));
      return;
    }

    if (message.type === 'fatal') {
      log('lx: ' + state.name + ' crashed: ' + String(message.message || '').slice(0, 300));
    }
  }

  // ---------------------------------------------------------------- network

  function forward(state, message) {
    const reply = (payload) => {
      if (!state.child) return;
      try { state.child.send(Object.assign({ type: 'http-result', id: message.id }, payload)); }
      catch { /* child gone */ }
    };

    let url;
    try { url = new URL(message.url); }
    catch { return reply({ err: 'bad url' }); }

    if (url.protocol !== 'http:' && url.protocol !== 'https:') return reply({ err: 'only http(s)' });
    if (!allowed(state, url)) {
      log('lx: ' + state.name + ' tried a blocked host: ' + url.host);
      return reply({ err: 'host not allowed: ' + url.host });
    }

    request(url, message.options || {}, 3, lookup).then(
      (result) => reply({ statusCode: result.statusCode, headers: result.headers, body: result.body }),
      (error) => reply({ err: String((error && error.message) || error) }));
  }

  function allowed(state, url) {
    const host = url.hostname.toLowerCase();
    if (host === '127.0.0.1' || host === 'localhost' || host === '::1') return true;
    return state.allowed.has(host);
  }
}

let askSeq = 0;

/** "Not yet" rather than "never": the kernel retries these while a script is still starting. */
function pending(message) {
  const error = new Error(message);
  error.pending = true;
  return error;
}

// ---------------------------------------------------------------- helpers

function scriptFolder() {
  return path.dirname(fileURLToPath(import.meta.url));
}

function writeCache(state, cacheFolder) {
  fs.mkdirSync(cacheFolder, { recursive: true });
  const safe = state.name.replace(/[^\w\u4e00-\u9fa5-]+/g, '_').slice(0, 40);
  const file = path.join(cacheFolder, safe + '.js');
  fs.writeFileSync(file, state.text, 'utf8');
  return file;
}

function loadScripts(folder, importFile, log) {
  const entries = [];
  const seen = new Set();   // the same script twice would mean two processes doing one job

  const add = (name, version, text) => {
    if (!text || seen.has(text)) return;
    seen.add(text);
    entries.push({ name, version, text });
  };

  if (importFile && fs.existsSync(importFile)) {
    try {
      const json = JSON.parse(fs.readFileSync(importFile, 'utf8'));
      const list = Array.isArray(json) ? json
        : (Array.isArray(json.list) ? json.list
          : (Object.values(json).find(Array.isArray) || []));
      let imported = 0;
      for (const entry of list) {
        const text = decodeScript(entry && entry.script);
        if (!text) continue;
        imported++;
        add(entry.name || 'lx script', entry.version || '', text);
      }
      log('lx: imported ' + imported + ' script(s) from ' + importFile);
    } catch (error) {
      log('lx: cannot read ' + importFile + ': ' + ((error && error.message) || error));
    }
  }

  if (folder && fs.existsSync(folder)) {
    for (const file of fs.readdirSync(folder)) {
      if (!/\.js$/i.test(file)) continue;
      try {
        const text = decodeScript(fs.readFileSync(path.join(folder, file), 'utf8'));
        add(path.basename(file, '.js'), '', text);
      } catch (error) {
        log('lx: cannot read ' + file + ': ' + ((error && error.message) || error));
      }
    }
  }

  return entries;
}

/** LX stores imported scripts as base64 + zlib behind a "gz_" prefix; plain text passes through. */
function decodeScript(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return null;
  const text = raw.trim();
  if (!text.startsWith('gz_')) return text;
  const buffer = Buffer.from(text.slice(3), 'base64');
  for (const inflate of [zlib.inflateSync, zlib.gunzipSync, zlib.inflateRawSync]) {
    try { return inflate(buffer).toString('utf8'); } catch { /* next */ }
  }
  return null;
}

/** Every host the script itself names. That is the whole allow-list; nothing is guessed. */
function hostsIn(text) {
  const hosts = new Set();
  for (const match of text.matchAll(/https?:\/\/([a-z0-9][a-z0-9.-]*)/gi)) {
    hosts.add(match[1].toLowerCase());
  }
  return hosts;
}

function request(url, options, redirects, lookup) {
  return new Promise((resolve, reject) => {
    const client = url.protocol === 'https:' ? https : http;
    const headers = Object.assign({}, options.headers || {});
    const method = (options.method || 'GET').toUpperCase();
    const body = options.body === undefined ? null : options.body;

    const settings = { method, headers: Object.assign({ 'accept-encoding': 'identity' }, headers) };
    if (lookup) settings.lookup = lookup;   // DoH fallback for hosts the local resolver black-holes
    const req = client.request(url, settings, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location && redirects > 0) {
        res.resume();
        let next;
        try { next = new URL(res.headers.location, url); }
        catch { reject(new Error('bad redirect')); return; }
        request(next, options, redirects - 1, lookup).then(resolve, reject);
        return;
      }

      const chunks = [];
      let size = 0;
      res.on('data', (chunk) => {
        size += chunk.length;
        if (size > MaxBody) { res.destroy(new Error('response too large')); return; }
        chunks.push(chunk);
      });
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        resolve({ statusCode: res.statusCode, headers: res.headers, body: parseBody(text) });
      });
      res.on('error', reject);
    });

    req.setTimeout(Math.min(options.timeout || 10000, 20000), () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (body !== null) req.write(body);
    req.end();
  });
}

/** LX scripts expect resp.body to already be an object when the endpoint speaks JSON. */
function parseBody(text) {
  const trimmed = text.trim();
  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try { return JSON.parse(trimmed); } catch { /* not json after all */ }
  }
  return text;
}
