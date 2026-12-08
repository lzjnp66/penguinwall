/* 影视业务编排（§3.5 V1）：源管理、发现、并发聚合搜索、详情选集、播放会话、历史与收藏。
 *
 * 严格约束：
 *   - video_enabled=0（enabled=false）时拒绝一切操作，零扫描、零子进程、零建表；
 *   - 不内置任何第三方影视源；
 *   - 全链路 HTTP 与代理统一校验所属源 allowedHosts。
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { getText } from './http.mjs';
import {
  createRuleRunner,
  evalRule,
  fetchAllowed,
  normalizeAllowedHosts,
  renderUrlTemplate,
  resolveUrl,
} from './rule-engine.mjs';
import { createVideoProxy } from './video-proxy.mjs';

export const VIDEO_SOURCE_SCHEMA = 'penguin.video.source/1';
const SEARCH_CONCURRENCY = 4;

export function createVideo({
  store,
  sourcesDir,
  enabled = true,
  adFilterEnabled = true,
  lookup = null,
  log = null,
  transport = null,
  videoProxy = null,
  ruleRunner = null,
} = {}) {
  const dir = sourcesDir || path.join(process.env.LOCALAPPDATA || process.cwd(), 'penguin-wall', 'video', 'sources');
  const proxy = videoProxy || createVideoProxy({ log, lookup, transport, adFilterEnabled });
  const runner = ruleRunner || createRuleRunner({ log, lookup, transport });

  function assertEnabled() {
    if (!enabled) {
      const err = new Error('影视功能已关闭（video_enabled=0）');
      err.code = 'VIDEO_DISABLED';
      throw err;
    }
  }

  function logMsg(msg) {
    if (typeof log === 'function') log(msg);
  }

  // ---------------------------------------------------------------- 源校验与磁盘读写

  function validateSource(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new Error('影视源必须是 JSON 对象');
    }
    if (raw.schema !== VIDEO_SOURCE_SCHEMA) {
      throw new Error(`不支持的影视源 schema：${raw.schema || '(空)'}，应为 ${VIDEO_SOURCE_SCHEMA}`);
    }
    const id = sanitizeId(raw.id);
    if (!id) throw new Error('影视源缺少有效的 id');
    const name = String(raw.name || '').trim();
    if (!name) throw new Error(`影视源 ${id} 缺少 name`);
    const baseUrl = String(raw.baseUrl || '').trim();
    let parsedBase;
    try {
      parsedBase = new URL(baseUrl);
    } catch {
      throw new Error(`影视源 ${id} 的 baseUrl 无效：${baseUrl}`);
    }
    if (parsedBase.protocol !== 'http:' && parsedBase.protocol !== 'https:') {
      throw new Error(`影视源 ${id} 的 baseUrl 仅支持 http/https`);
    }

    const allowedHosts = normalizeAllowedHosts(raw);
    return {
      ...raw,
      schema: VIDEO_SOURCE_SCHEMA,
      id,
      name,
      group: String(raw.group || '默认').trim() || '默认',
      enabled: raw.enabled !== false,
      baseUrl: baseUrl.replace(/\/+$/, ''),
      allowedHosts,
      headers: normalizeHeaders(raw.headers),
      adFilter: normalizeAdFilter(raw.adFilter),
    };
  }

  function scanSourceFiles() {
    if (!fs.existsSync(dir)) return [];
    const files = fs.readdirSync(dir).filter((f) => /\.json$/i.test(f) && !f.startsWith('.')).sort();
    const loaded = [];
    const seenIds = new Set();

    for (const fileName of files) {
      const fullPath = path.join(dir, fileName);
      let parsed;
      try {
        parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      } catch (err) {
        logMsg(`video: 跳过无效源文件 ${fileName}: ${(err && err.message) || err}`);
        continue;
      }
      const list = Array.isArray(parsed) ? parsed : [parsed];
      for (const item of list) {
        try {
          const src = validateSource(item);
          if (seenIds.has(src.id)) continue;
          seenIds.add(src.id);
          loaded.push({ source: src, filePath: fullPath, isArray: Array.isArray(parsed) });
        } catch (err) {
          logMsg(`video: 跳过源条目 (${fileName}): ${(err && err.message) || err}`);
        }
      }
    }
    return loaded;
  }

  function listSources() {
    assertEnabled();
    return scanSourceFiles().map((entry) => entry.source);
  }

  function getSource(sourceId) {
    const id = sanitizeId(sourceId);
    const found = scanSourceFiles().find((e) => e.source.id === id);
    if (!found) {
      const err = new Error('找不到影视源：' + sourceId);
      err.code = 'SOURCE_NOT_FOUND';
      throw err;
    }
    return found;
  }

  function importSources(input) {
    assertEnabled();
    let raw = input;
    if (typeof raw === 'string') {
      try {
        raw = JSON.parse(raw.trim());
      } catch (err) {
        throw new Error('JSON 解析失败：' + ((err && err.message) || err));
      }
    }
    const items = Array.isArray(raw) ? raw : [raw];
    if (!items.length) throw new Error('没有可导入的影视源');

    fs.mkdirSync(dir, { recursive: true });
    const imported = [];
    const errors = [];

    for (let i = 0; i < items.length; i++) {
      try {
        const src = validateSource(items[i]);
        const targetFile = path.join(dir, src.id + '.json');
        fs.writeFileSync(targetFile, JSON.stringify(src, null, 2) + '\n', 'utf8');
        imported.push(src);
      } catch (err) {
        errors.push({ index: i, error: String((err && err.message) || err) });
      }
    }

    return {
      ok: imported.length > 0,
      importedCount: imported.length,
      errorCount: errors.length,
      imported,
      errors,
      sources: listSources(),
    };
  }

  function toggleSource(sourceId, on) {
    assertEnabled();
    const entry = getSource(sourceId);
    const nextEnabled = !!on;
    updateSourceOnDisk(entry, (item) => ({ ...item, enabled: nextEnabled }));
    return { ok: true, id: entry.source.id, enabled: nextEnabled, sources: listSources() };
  }

  function deleteSource(sourceId) {
    assertEnabled();
    const entry = getSource(sourceId);
    if (!entry.isArray) {
      try { fs.unlinkSync(entry.filePath); } catch { /* gone */ }
    } else {
      const raw = JSON.parse(fs.readFileSync(entry.filePath, 'utf8'));
      const filtered = raw.filter((item) => sanitizeId(item && item.id) !== entry.source.id);
      if (filtered.length) fs.writeFileSync(entry.filePath, JSON.stringify(filtered, null, 2) + '\n', 'utf8');
      else fs.unlinkSync(entry.filePath);
    }
    return { ok: true, removedId: entry.source.id, sources: listSources() };
  }

  function updateSourceOnDisk(entry, updater) {
    const raw = JSON.parse(fs.readFileSync(entry.filePath, 'utf8'));
    if (Array.isArray(raw)) {
      const updated = raw.map((item) => (sanitizeId(item && item.id) === entry.source.id ? updater(item) : item));
      fs.writeFileSync(entry.filePath, JSON.stringify(updated, null, 2) + '\n', 'utf8');
    } else {
      fs.writeFileSync(entry.filePath, JSON.stringify(updater(raw), null, 2) + '\n', 'utf8');
    }
  }

  function exportSources(sourceIds = null) {
    assertEnabled();
    const all = listSources();
    if (Array.isArray(sourceIds) && sourceIds.length) {
      const want = new Set(sourceIds.map(sanitizeId));
      return all.filter((s) => want.has(s.id));
    }
    return all;
  }

  // ---------------------------------------------------------------- 订阅管理

  async function fetchSubscriptionPayload(subUrl) {
    let parsed;
    try {
      parsed = new URL(String(subUrl || '').trim());
    } catch {
      throw new Error('订阅地址不是有效的 URL');
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('订阅地址仅支持 http/https');
    }
    if (transport) {
      const res = await transport(parsed.toString(), { method: 'GET', headers: {}, lookup });
      if (Number(res.statusCode) >= 400) throw new Error('订阅请求返回 HTTP ' + res.statusCode);
      return Buffer.isBuffer(res.body) ? res.body.toString('utf8') : String(res.body || '');
    }
    return getText(parsed.toString(), { lookup, timeout: 15000 });
  }

  async function subscribeUrl(subUrl, name = '') {
    assertEnabled();
    const cleanUrl = String(subUrl || '').trim();
    const id = 'sub_' + crypto.createHash('sha1').update(cleanUrl).digest('hex').slice(0, 12);
    const displayName = String(name || '').trim() || hostLabel(cleanUrl);
    try {
      const text = await fetchSubscriptionPayload(cleanUrl);
      const res = importSources(text);
      const sourceIds = res.imported.map((s) => s.id);
      if (store && typeof store.putVideoSubscription === 'function') {
        store.putVideoSubscription({
          id,
          url: cleanUrl,
          name: displayName,
          sourceIds,
          updatedAt: Date.now(),
          lastError: res.errors.length ? `${res.errors.length} 条源校验未通过` : '',
        });
      }
      return {
        ok: true,
        subscription: { id, url: cleanUrl, name: displayName, sourceIds },
        importedCount: res.importedCount,
        errors: res.errors,
        sources: res.sources,
        subscriptions: listSubscriptions(),
      };
    } catch (err) {
      const message = String((err && err.message) || err);
      if (store && typeof store.putVideoSubscription === 'function') {
        store.putVideoSubscription({
          id,
          url: cleanUrl,
          name: displayName,
          sourceIds: [],
          updatedAt: Date.now(),
          lastError: message,
        });
      }
      throw err;
    }
  }

  async function refreshSubscription(id) {
    assertEnabled();
    const subs = listSubscriptions();
    const target = subs.find((s) => s.id === id);
    if (!target) throw new Error('找不到该订阅：' + id);
    return subscribeUrl(target.url, target.name);
  }

  function removeSubscription(id) {
    assertEnabled();
    const removed = store && typeof store.removeVideoSubscription === 'function'
      ? store.removeVideoSubscription(id)
      : false;
    return { ok: true, removed, subscriptions: listSubscriptions() };
  }

  function listSubscriptions() {
    assertEnabled();
    return store && typeof store.listVideoSubscriptions === 'function'
      ? store.listVideoSubscriptions()
      : [];
  }

  // ---------------------------------------------------------------- 请求与规则执行辅助

  async function requestSource(source, rawUrl) {
    const started = Date.now();
    const res = await fetchAllowed({
      url: rawUrl,
      method: 'GET',
      headers: source.headers,
      allowedHosts: source.allowedHosts,
      sourceId: source.id,
      log: logMsg,
      lookup,
      transport,
    });
    const parsed = tryJson(res.body);
    return {
      url: res.url,
      statusCode: res.statusCode,
      ms: Date.now() - started,
      text: res.body,
      data: parsed !== undefined ? parsed : res.body,
    };
  }

  function makeCtx(source, extra = {}) {
    return {
      result: extra.result !== undefined ? extra.result : null,
      baseUrl: source.baseUrl,
      allowedHosts: source.allowedHosts,
      sourceId: source.id,
      headers: source.headers,
      key: extra.key || '',
      page: extra.page != null ? extra.page : 1,
      categoryId: extra.categoryId != null ? extra.categoryId : '',
      detailId: extra.detailId != null ? extra.detailId : '',
      episodeUrl: extra.episodeUrl || '',
    };
  }

  async function runRule(rule, ctx, opts = {}) {
    return evalRule(rule, ctx, { ...opts, ruleRunner: runner });
  }

  async function extractCards(source, ruleSet, bodyData, ctxVars = {}) {
    if (!ruleSet || !ruleSet.list) return [];
    const rawList = await runRule(ruleSet.list, makeCtx(source, { ...ctxVars, result: bodyData }), { list: true });
    const rows = Array.isArray(rawList) ? rawList : (rawList ? [rawList] : []);
    const out = [];
    for (const row of rows) {
      const rowCtx = makeCtx(source, { ...ctxVars, result: row });
      const name = toStr(await runRule(ruleSet.name, rowCtx));
      const detailId = toStr(await runRule(ruleSet.detailId, rowCtx));
      if (!name && !detailId) continue;
      const coverRaw = toStr(await runRule(ruleSet.cover, rowCtx));
      const remark = toStr(await runRule(ruleSet.remark, rowCtx));
      out.push({
        sourceId: source.id,
        sourceName: source.name,
        detailId: detailId || name,
        name: name || detailId,
        cover: coverRaw ? resolveUrl(coverRaw, source.baseUrl) : '',
        remark,
      });
    }
    return out;
  }

  // ---------------------------------------------------------------- 发现 / 测速 / 聚合搜索 / 详情 / 播放

  async function pingSource(sourceId) {
    assertEnabled();
    const { source } = getSource(sourceId);
    const target = source.explore && source.explore.url
      ? renderUrlTemplate(source.explore.url, { baseUrl: source.baseUrl, page: 1 })
      : source.baseUrl;
    const started = Date.now();
    try {
      const res = await requestSource(source, target);
      return {
        ok: res.statusCode >= 200 && res.statusCode < 400,
        sourceId: source.id,
        statusCode: res.statusCode,
        ms: res.ms,
        error: res.statusCode >= 400 ? `HTTP ${res.statusCode}` : '',
        blockedHost: '',
      };
    } catch (err) {
      return {
        ok: false,
        sourceId: source.id,
        statusCode: 0,
        ms: Date.now() - started,
        error: String((err && err.message) || err),
        blockedHost: (err && err.blockedHost) || '',
      };
    }
  }

  async function explore({ sourceId = '', categoryId = '', page = 1 } = {}) {
    assertEnabled();
    const sources = listSources().filter((s) => s.enabled);
    const source = sourceId ? getSource(sourceId).source : sources[0];
    if (!source) throw new Error('暂无已启用的影视源');
    const rule = source.explore;
    if (!rule || (!rule.url && !rule.listUrl)) {
      throw new Error(`影视源 ${source.name} 未配置发现规则`);
    }

    const pg = Math.max(1, Number(page) || 1);
    let categories = [];
    let firstResp = null;

    if (rule.url) {
      const catUrl = renderUrlTemplate(rule.url, { baseUrl: source.baseUrl, categoryId, page: pg });
      firstResp = await requestSource(source, catUrl);
      if (rule.categories) {
        const rawCats = await runRule(rule.categories, makeCtx(source, { result: firstResp.data, page: pg }), { list: true });
        const catArr = Array.isArray(rawCats) ? rawCats : (rawCats ? [rawCats] : []);
        for (const item of catArr) {
          const cCtx = makeCtx(source, { result: item, page: pg });
          const cname = toStr(await runRule(rule.categoryName, cCtx));
          const cid = toStr(await runRule(rule.categoryId, cCtx));
          if (cname || cid) categories.push({ id: cid || cname, name: cname || cid });
        }
      }
    }

    const activeCategoryId = categoryId !== undefined && categoryId !== null && String(categoryId) !== ''
      ? String(categoryId)
      : (categories[0] ? categories[0].id : '');

    let listResp = firstResp;
    if (rule.listUrl) {
      const listUrl = renderUrlTemplate(rule.listUrl, {
        baseUrl: source.baseUrl,
        categoryId: activeCategoryId,
        page: pg,
      });
      if (!firstResp || listUrl !== firstResp.url) {
        listResp = await requestSource(source, listUrl);
      }
    }

    const items = listResp
      ? await extractCards(source, rule, listResp.data, { categoryId: activeCategoryId, page: pg })
      : [];

    return {
      ok: true,
      sourceId: source.id,
      sourceName: source.name,
      categoryId: activeCategoryId,
      page: pg,
      categories,
      items,
    };
  }

  async function search({ query = '', sourceIds = null, page = 1 } = {}) {
    assertEnabled();
    const key = String(query || '').trim();
    if (!key) throw new Error('请输入搜索关键词');
    const pg = Math.max(1, Number(page) || 1);

    let targets = listSources().filter((s) => s.enabled && s.search && s.search.url);
    if (Array.isArray(sourceIds) && sourceIds.length) {
      const wanted = new Set(sourceIds.map(sanitizeId));
      targets = targets.filter((s) => wanted.has(s.id));
    }
    if (!targets.length) {
      return { ok: true, query: key, page: pg, results: [], sourceStatus: [] };
    }

    const perSource = new Array(targets.length);
    let cursor = 0;

    async function worker() {
      while (cursor < targets.length) {
        const idx = cursor++;
        const source = targets[idx];
        const started = Date.now();
        try {
          const searchUrl = renderUrlTemplate(source.search.url, {
            baseUrl: source.baseUrl,
            key,
            page: pg,
          });
          const resp = await requestSource(source, searchUrl);
          const items = await extractCards(source, source.search, resp.data, { key, page: pg });
          perSource[idx] = {
            items,
            status: {
              sourceId: source.id,
              sourceName: source.name,
              ok: true,
              ms: Date.now() - started,
              count: items.length,
              error: '',
              blockedHost: '',
            },
          };
        } catch (err) {
          perSource[idx] = {
            items: [],
            status: {
              sourceId: source.id,
              sourceName: source.name,
              ok: false,
              ms: Date.now() - started,
              count: 0,
              error: String((err && err.message) || err),
              blockedHost: (err && err.blockedHost) || '',
            },
          };
        }
      }
    }

    const workers = [];
    const poolSize = Math.min(SEARCH_CONCURRENCY, targets.length);
    for (let i = 0; i < poolSize; i++) workers.push(worker());
    await Promise.all(workers);

    const results = [];
    const sourceStatus = [];
    for (const entry of perSource) {
      if (!entry) continue;
      sourceStatus.push(entry.status);
      for (const item of entry.items) results.push(item);
    }

    return { ok: true, query: key, page: pg, results, sourceStatus };
  }

  async function detail({ sourceId, detailId }) {
    assertEnabled();
    const { source } = getSource(sourceId);
    const idStr = String(detailId || '').trim();
    if (!idStr) throw new Error('缺少 detailId');
    const rule = source.detail;
    if (!rule || !rule.url) throw new Error(`影视源 ${source.name} 未配置详情规则`);

    const detailUrl = renderUrlTemplate(rule.url, { baseUrl: source.baseUrl, detailId: idStr });
    const resp = await requestSource(source, detailUrl);
    const ctx = makeCtx(source, { result: resp.data, detailId: idStr });

    const name = rule.name ? toStr(await runRule(rule.name, ctx)) : '';
    const coverRaw = rule.cover ? toStr(await runRule(rule.cover, ctx)) : '';
    const intro = rule.intro ? toStr(await runRule(rule.intro, ctx)) : '';
    const rawLines = rule.lines ? await runRule(rule.lines, ctx, { list: true }) : [];
    const rawEpisodes = rule.episodes ? await runRule(rule.episodes, ctx, { list: true }) : [];

    const normalized = normalizeLinesAndEpisodes(rawLines, rawEpisodes, source.baseUrl);
    const videoKey = `${source.id}:${idStr}`;
    const history = store && typeof store.getVideoHistory === 'function'
      ? store.getVideoHistory(videoKey)
      : null;
    const favorite = store && typeof store.isVideoFavorite === 'function'
      ? store.isVideoFavorite(videoKey)
      : false;

    return {
      ok: true,
      key: videoKey,
      sourceId: source.id,
      sourceName: source.name,
      detailId: idStr,
      name,
      cover: coverRaw ? resolveUrl(coverRaw, source.baseUrl) : '',
      intro,
      lines: normalized.lines,
      episodes: normalized.episodes,
      history,
      favorite,
    };
  }

  async function play({ sourceId, detailId = '', lineIndex = 0, epIndex = 0, episodeUrl = '' } = {}) {
    assertEnabled();
    const { source } = getSource(sourceId);
    let targetEpUrl = String(episodeUrl || '').trim();

    if (!targetEpUrl && detailId) {
      const d = await detail({ sourceId: source.id, detailId });
      const line = d.episodes[Number(lineIndex) || 0] || d.episodes[0] || [];
      const ep = line[Number(epIndex) || 0];
      if (ep && ep.url) targetEpUrl = ep.url;
    }
    if (!targetEpUrl) throw new Error('缺少可播放的剧集地址');

    const playCfg = source.play || { mode: 'direct' };
    const mode = String(playCfg.mode || 'direct').toLowerCase();

    if (mode === 'sniff') {
      const pageUrl = resolveUrl(targetEpUrl, source.baseUrl);
      return {
        ok: true,
        mode: 'sniff',
        sourceId: source.id,
        pageUrl,
        match: playCfg.match || '',
        allowedHosts: source.allowedHosts,
        headers: source.headers,
        note: '当前源需要隐藏 WebView2 嗅探（将在 V2 启用）',
      };
    }

    let streamUrl = targetEpUrl;
    if (mode === 'parse') {
      if (playCfg.url) {
        const parseUrl = renderUrlTemplate(playCfg.url, {
          baseUrl: source.baseUrl,
          episodeUrl: targetEpUrl,
          detailId,
        });
        const resp = await requestSource(source, parseUrl);
        const extracted = await runRule(playCfg.stream || playCfg.result || '$.url', makeCtx(source, {
          result: resp.data,
          episodeUrl: targetEpUrl,
          detailId,
        }));
        streamUrl = toStr(extracted);
      } else if (playCfg.rule) {
        const extracted = await runRule(playCfg.rule, makeCtx(source, {
          result: targetEpUrl,
          episodeUrl: targetEpUrl,
          detailId,
        }));
        streamUrl = toStr(extracted);
      }
      if (!streamUrl) throw new Error('解析规则未返回播放地址');
    }

    const absStreamUrl = resolveUrl(streamUrl, source.baseUrl);
    const sess = proxy.createSession({
      sourceId: source.id,
      url: absStreamUrl,
      headers: source.headers,
      allowedHosts: source.allowedHosts,
      adFilter: source.adFilter,
    });

    return {
      ok: true,
      mode: 'proxy',
      sourceId: source.id,
      sessionId: sess.sessionId,
      proxyPath: sess.proxyPath,
      isHls: sess.isHls,
      streamHost: hostLabel(absStreamUrl),
    };
  }

  // ---------------------------------------------------------------- 历史与收藏

  function listHistory(limit = 100) {
    assertEnabled();
    return store && typeof store.listVideoHistory === 'function' ? store.listVideoHistory(limit) : [];
  }

  function saveHistory(entry) {
    assertEnabled();
    if (!entry || !entry.sourceId || !entry.detailId) throw new Error('历史记录缺少 sourceId 或 detailId');
    const key = store.putVideoHistory(entry);
    return { ok: true, key, history: listHistory() };
  }

  function removeHistory(key) {
    assertEnabled();
    const removed = store.removeVideoHistory(key);
    return { ok: true, removed, history: listHistory() };
  }

  function clearHistory() {
    assertEnabled();
    const cleared = store.clearVideoHistory();
    return { ok: true, cleared, history: [] };
  }

  function listFavorites() {
    assertEnabled();
    return store && typeof store.listVideoFavorites === 'function' ? store.listVideoFavorites() : [];
  }

  function toggleFavorite(item, remove = false) {
    assertEnabled();
    if (!item || !item.sourceId || !item.detailId) throw new Error('收藏缺少 sourceId 或 detailId');
    const key = String(item.key || `${item.sourceId}:${item.detailId}`);
    if (remove) {
      store.removeVideoFavorite(key);
    } else {
      store.putVideoFavorite({ ...item, key });
    }
    return { ok: true, key, favorite: !remove, favorites: listFavorites() };
  }

  function close() {
    try { runner.close(); } catch { /* already closed */ }
  }

  return {
    sourcesDir: dir,
    isEnabled: () => !!enabled,
    proxy,
    listSources,
    importSources,
    toggleSource,
    deleteSource,
    exportSources,
    pingSource,
    subscribeUrl,
    refreshSubscription,
    removeSubscription,
    listSubscriptions,
    explore,
    search,
    detail,
    play,
    listHistory,
    saveHistory,
    removeHistory,
    clearHistory,
    listFavorites,
    toggleFavorite,
    close,
  };
}

// ---------------------------------------------------------------- 内部工具

function sanitizeId(raw) {
  return String(raw || '').trim().replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64);
}

function hostLabel(rawUrl) {
  try { return new URL(rawUrl).hostname.toLowerCase(); } catch { return ''; }
}

function normalizeHeaders(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (v !== undefined && v !== null && String(k).trim()) out[String(k).trim()] = String(v);
  }
  return out;
}

function normalizeAdFilter(raw) {
  if (!raw || typeof raw !== 'object') return { discontinuity: true, patterns: [] };
  return {
    discontinuity: raw.discontinuity !== false,
    patterns: Array.isArray(raw.patterns) ? raw.patterns.map(String) : [],
  };
}

function tryJson(text) {
  const t = String(text || '').trim();
  if (!t || (!t.startsWith('{') && !t.startsWith('['))) return undefined;
  try { return JSON.parse(t); } catch { return undefined; }
}

function toStr(val) {
  if (val === undefined || val === null) return '';
  if (Array.isArray(val)) return val.map((x) => (x == null ? '' : String(x).trim())).filter(Boolean).join(' ');
  return String(val).trim();
}

function normalizeLinesAndEpisodes(rawLines, rawEpisodes, baseUrl) {
  let lines = [];
  if (Array.isArray(rawLines)) lines = rawLines.map((x) => String(x || '').trim()).filter(Boolean);
  else if (typeof rawLines === 'string' && rawLines.trim()) lines = [rawLines.trim()];

  let groups = [];
  if (Array.isArray(rawEpisodes)) {
    if (rawEpisodes.length && Array.isArray(rawEpisodes[0])) {
      groups = rawEpisodes;
    } else {
      groups = [rawEpisodes];
    }
  } else if (typeof rawEpisodes === 'string' && rawEpisodes.trim()) {
    groups = [[rawEpisodes.trim()]];
  }

  const normalizedGroups = groups.map((group) => {
    if (!Array.isArray(group)) return [];
    const list = [];
    for (let i = 0; i < group.length; i++) {
      const ep = group[i];
      if (!ep) continue;
      if (typeof ep === 'string') {
        const dollar = ep.indexOf('$');
        const epName = dollar > 0 ? ep.slice(0, dollar).trim() : `第${i + 1}集`;
        const epUrl = dollar > 0 ? ep.slice(dollar + 1).trim() : ep.trim();
        if (epUrl) list.push({ name: epName, url: normalizeEpisodeUrl(epUrl, baseUrl) });
      } else if (typeof ep === 'object') {
        const epUrl = String(ep.url || '').trim();
        if (!epUrl) continue;
        const epName = String(ep.name || ep.title || `第${i + 1}集`).trim();
        list.push({ name: epName, url: normalizeEpisodeUrl(epUrl, baseUrl) });
      }
    }
    return list;
  });

  if (!lines.length) {
    lines = normalizedGroups.map((_, i) => (normalizedGroups.length === 1 ? '默认线路' : `线路 ${i + 1}`));
  }
  while (lines.length < normalizedGroups.length) {
    lines.push(`线路 ${lines.length + 1}`);
  }
  return { lines, episodes: normalizedGroups };
}

function normalizeEpisodeUrl(rawUrl, baseUrl) {
  if (/^https?:\/\//i.test(rawUrl) || rawUrl.startsWith('//') || rawUrl.startsWith('/')) {
    return resolveUrl(rawUrl, baseUrl);
  }
  return rawUrl;
}
