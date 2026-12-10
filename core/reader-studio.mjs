/* 阅读写源工作台（§3.6 R4）：书源/漫画源草稿校验、Legado 需改写规则扫描、分步调试日志器与被拦域名诊断。
 *
 * 严格约束：
 *   - 零第三方 npm 依赖，复用 rule-engine / legado-convert；
 *   - 全程严格执行 allowedHosts 静态白名单，绝不自动放行或绕过拦截；
 *   - 漫画调试仅探测图片地址连通性与重定向白名单，绝不缓存漫画大图；
 *   - 所有被拦域名（HTTP / 302 重定向 / @js: / 封面 / 章节链接 / 漫画图床）统一标为 level='blocked' 并归集到 blockedHosts[]。
 */

import {
  MAX_HTTP_TIMEOUT_MS,
  MIN_HTTP_TIMEOUT_MS,
  assertUrlAllowed,
  createRuleRunner,
  evalRule,
  fetchAllowed,
  normalizeAllowedHosts,
  normalizeHttpTimeoutMs,
  renderUrlTemplate,
  resolveUrl,
} from './rule-engine.mjs';
import {
  BOOK_SOURCE_SCHEMA,
  convertLegadoSource,
  isLegadoSource,
  scanBookSourceNeedsRewrite,
} from './legado-convert.mjs';
import { isCloudflareChallenge } from './webview-fetch.mjs';

export { BOOK_SOURCE_SCHEMA };

const VALID_TYPES = new Set(['text', 'comic']);
const VALID_STEPS = new Set(['all', 'validate', 'explore', 'search', 'detail', 'toc', 'content']);
const MAX_SNIPPET_CHARS = 1200;

export function sanitizeBookSourceId(raw) {
  return String(raw || '').trim().replace(/[^a-zA-Z0-9._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64);
}

/**
 * 校验书源 / 漫画源草稿（JSON 字符串或对象），支持自动预览转换 Legado 源；返回结构化结果，不抛异常。
 */
export function validateBookSourceDraft(rawInput) {
  const errors = [];
  const warnings = [];
  let raw = rawInput;
  let fromLegado = false;

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) {
      return { ok: false, source: null, errors: ['源 JSON 内容不能为空'], warnings, needsRewrite: [], fromLegado: false };
    }
    try {
      raw = JSON.parse(trimmed);
    } catch (err) {
      return {
        ok: false,
        source: null,
        errors: ['JSON 语法错误：' + String((err && err.message) || err)],
        warnings,
        needsRewrite: [],
        fromLegado: false,
      };
    }
  }

  if (Array.isArray(raw)) {
    if (raw.length === 1 && raw[0] && typeof raw[0] === 'object') {
      raw = raw[0];
    } else {
      return { ok: false, source: null, errors: ['书源工作台一次仅编辑调试单条源对象'], warnings, needsRewrite: [], fromLegado: false };
    }
  }

  if (!raw || typeof raw !== 'object') {
    return { ok: false, source: null, errors: ['书源根节点必须是 JSON 对象'], warnings, needsRewrite: [], fromLegado: false };
  }

  if (isLegadoSource(raw)) {
    fromLegado = true;
    const conv = convertLegadoSource(raw);
    if (!conv.ok) {
      return {
        ok: false,
        source: null,
        errors: [conv.error || 'Legado 书源转换失败'],
        warnings,
        needsRewrite: [],
        fromLegado: true,
      };
    }
    raw = conv.source;
    if (conv.needsRewrite && conv.needsRewrite.length) {
      warnings.push(`检测到 ${conv.needsRewrite.length} 项复杂 Legado 规则需改写，已保留原文并高亮标出`);
    }
  }

  if (raw.schema !== BOOK_SOURCE_SCHEMA) {
    errors.push(`schema 必须为 "${BOOK_SOURCE_SCHEMA}"（当前：${String(raw.schema || '(空)')}）`);
  }

  const id = sanitizeBookSourceId(raw.id);
  if (!id) errors.push('缺少有效的 id（建议使用字母、数字、下划线或短横线）');

  const name = String(raw.name || '').trim();
  if (!name) errors.push('缺少 name（书源显示名称）');

  const baseUrlRaw = String(raw.baseUrl || '').trim();
  let parsedBase = null;
  if (!baseUrlRaw) {
    errors.push('缺少 baseUrl');
  } else {
    try {
      parsedBase = new URL(baseUrlRaw);
      if (parsedBase.protocol !== 'http:' && parsedBase.protocol !== 'https:') {
        errors.push('baseUrl 仅支持 http:// 或 https:// 协议');
      }
    } catch {
      errors.push('baseUrl 不是有效的 URL：' + baseUrlRaw);
    }
  }

  const rawType = raw.type === undefined ? 'text' : String(raw.type || '').trim().toLowerCase();
  if (!VALID_TYPES.has(rawType)) {
    errors.push(`type 仅支持 text / comic（当前：${rawType || '(空)'}）`);
  }
  const type = rawType === 'comic' ? 'comic' : 'text';

  if (raw.allowedHosts !== undefined && !Array.isArray(raw.allowedHosts)) {
    errors.push('allowedHosts 必须是字符串数组');
  }
  const normalizedHosts = normalizeAllowedHosts({
    baseUrl: parsedBase ? parsedBase.toString() : '',
    allowedHosts: Array.isArray(raw.allowedHosts) ? raw.allowedHosts : [],
  });

  for (const sectionName of ['explore', 'search', 'detail', 'toc', 'content']) {
    const sec = raw[sectionName];
    if (sec !== undefined && sec !== null && (typeof sec !== 'object' || Array.isArray(sec))) {
      errors.push(`${sectionName} 必须是对象`);
    }
  }

  if (!raw.explore && !raw.search) {
    warnings.push('建议至少配置 explore 或 search 规则，否则无法发现或搜索书籍');
  }
  if (!raw.toc || !raw.toc.list) {
    warnings.push('未配置 toc.list，可能无法读取章节目录');
  }
  if (type === 'comic') {
    if (!raw.content || !raw.content.images) {
      warnings.push('漫画源（type=comic）未配置 content.images 规则');
    }
  } else if (!raw.content || !raw.content.text) {
    warnings.push('文字源（type=text）未配置 content.text 规则');
  }

  scanJsSecurity(raw, '', warnings);
  const needsRewrite = scanBookSourceNeedsRewrite(raw);

  let validTimeoutMs;
  if (raw.timeoutMs !== undefined && raw.timeoutMs !== null && raw.timeoutMs !== '') {
    const rawTimeout = Number(raw.timeoutMs);
    if (!Number.isFinite(rawTimeout) || rawTimeout < MIN_HTTP_TIMEOUT_MS || rawTimeout > MAX_HTTP_TIMEOUT_MS) {
      errors.push(`timeoutMs 须为 ${MIN_HTTP_TIMEOUT_MS}～${MAX_HTTP_TIMEOUT_MS} 之间的毫秒数（1～60 秒）`);
    } else {
      validTimeoutMs = Math.round(rawTimeout);
    }
  }

  if (errors.length > 0) {
    return { ok: false, source: null, errors, warnings, needsRewrite, fromLegado };
  }

  const cleanSource = {
    ...raw,
    schema: BOOK_SOURCE_SCHEMA,
    id,
    name,
    group: String(raw.group || (type === 'comic' ? '漫画' : '小说')).trim() || '小说',
    type,
    enabled: raw.enabled !== false,
    baseUrl: baseUrlRaw.replace(/\/+$/, ''),
    allowedHosts: normalizedHosts,
    headers: normalizeHeaders(raw.headers),
    replaceRules: Array.isArray(raw.replaceRules) ? raw.replaceRules : [],
    needsRewrite,
  };
  if (validTimeoutMs !== undefined) cleanSource.timeoutMs = validTimeoutMs;
  else delete cleanSource.timeoutMs;

  return { ok: true, source: cleanSource, errors: [], warnings, needsRewrite, fromLegado };
}

function scanJsSecurity(node, pathPrefix, warnings) {
  if (typeof node === 'string') {
    if (/(?:@js:|<js>)/i.test(node)) {
      if (/\b(?:require|child_process)\b|\bprocess\s*\.|\bfs\s*\.|\bfetch\s*\(/.test(node)) {
        warnings.push(`${pathPrefix || '规则'} 的 @js 脚本疑似包含沙箱禁止的 Node/fetch API，请改用 pw.http / pw.html / pw.crypto`);
      }
    }
    return;
  }
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) scanJsSecurity(node[i], `${pathPrefix}[${i}]`, warnings);
    return;
  }
  if (node && typeof node === 'object') {
    for (const [k, v] of Object.entries(node)) {
      scanJsSecurity(v, pathPrefix ? `${pathPrefix}.${k}` : k, warnings);
    }
  }
}

/**
 * 创建阅读书源/漫画源分步调试日志器。
 */
export function createReaderDebugger({
  reader = null,
  runner = null,
  lookup = null,
  transport = null,
  webviewBridge = null,
  log = null,
} = {}) {
  const ownsRunner = !runner;
  const effectiveRunner = runner || createRuleRunner({ log, lookup, transport, webviewBridge });

  function logMsg(msg) {
    if (typeof log === 'function') log(msg);
  }

  async function debugSource(opts = {}) {
    if (reader && typeof reader.isEnabled === 'function' && !reader.isEnabled()) {
      const err = new Error('阅读功能已关闭（reader_enabled=0）');
      err.code = 'READER_DISABLED';
      throw err;
    }

    const rawStep = String(opts.step || 'all').toLowerCase();
    const step = VALID_STEPS.has(rawStep) ? rawStep : 'all';

    let draftInput = opts.source;
    if ((draftInput === undefined || draftInput === null || draftInput === '') && opts.sourceId && reader) {
      const list = reader.listSources();
      const hit = list.find((s) => s.id === sanitizeBookSourceId(opts.sourceId));
      if (!hit) {
        return {
          ok: false,
          step,
          source: null,
          errors: ['找不到指定的已保存书源：' + opts.sourceId],
          warnings: [],
          blockedHosts: [],
          needsRewrite: [],
          logs: [makeLog(step, 'validate', 'error', '找不到指定的已保存书源：' + opts.sourceId)],
          summary: { total: 1, ok: 0, warn: 0, error: 1, blocked: 0, rewrite: 0 },
          artifacts: {},
        };
      }
      draftInput = hit;
    }

    const validation = validateBookSourceDraft(draftInput);
    const logs = [];
    const blockedHosts = [];
    const recordBlocked = (host) => {
      const h = String(host || '').trim().toLowerCase();
      if (h && !blockedHosts.includes(h)) blockedHosts.push(h);
    };

    const pushLog = (entry) => {
      logs.push(entry);
      if (entry.blockedHost) recordBlocked(entry.blockedHost);
    };

    for (const w of validation.warnings) {
      pushLog(makeLog('validate', 'schema', 'warn', w));
    }

    const needsRewrite = Array.isArray(validation.needsRewrite) ? validation.needsRewrite : [];
    for (const rw of needsRewrite) {
      pushLog(makeLog('validate', 'needs-rewrite', 'warn', `${rw.field}: ${rw.reason}`, {
        rule: rw.rule,
        rewriteField: rw.field,
      }));
    }

    if (!validation.ok) {
      for (const e of validation.errors) {
        pushLog(makeLog('validate', 'schema', 'error', e));
      }
      return {
        ok: false,
        step,
        source: null,
        errors: validation.errors,
        warnings: validation.warnings,
        blockedHosts,
        needsRewrite,
        logs,
        summary: summarizeLogs(logs, needsRewrite.length),
        artifacts: {},
      };
    }

    const source = validation.source;
    const effectiveTimeoutMs = normalizeHttpTimeoutMs(
      opts.timeoutMs !== undefined && opts.timeoutMs !== null && opts.timeoutMs !== ''
        ? opts.timeoutMs
        : source.timeoutMs,
      undefined
    );
    pushLog(makeLog('validate', 'schema', 'ok',
      `源 "${source.name}" (${source.id}, ${source.type}) 校验通过`
        + (effectiveTimeoutMs ? `（超时 ${effectiveTimeoutMs}ms）` : ''),
      {
        allowedHosts: source.allowedHosts,
        url: source.baseUrl,
      }));

    if (step === 'validate') {
      return buildResult(step, source, validation.warnings, blockedHosts, needsRewrite, logs, {});
    }

    const artifacts = {
      categoryId: String(opts.categoryId || '').trim(),
      detailUrl: String(opts.detailUrl || '').trim(),
      tocUrl: String(opts.tocUrl || '').trim(),
      chapterUrl: String(opts.chapterUrl || '').trim(),
      exploreCount: 0,
      searchCount: 0,
      chapterCount: 0,
      imageCount: 0,
      contentLength: 0,
    };

    const runExplore = step === 'all' || step === 'explore';
    const runSearch = step === 'all' || step === 'search';
    const runDetail = step === 'all' || step === 'detail';
    const runToc = step === 'all' || step === 'toc';
    const runContent = step === 'all' || step === 'content';

    let cfChallengeUrl = '';
    let cfChallengeHost = '';

    const runRule = (rule, ctx, rOpts = {}) => evalRule(rule, ctx, { ...rOpts, ruleRunner: effectiveRunner });

    const checkUrlWhitelist = (stepName, stageName, rawUrl, label, ruleText = '') => {
      const abs = resolveUrl(String(rawUrl || '').trim(), source.baseUrl);
      if (!abs) return '';
      try {
        assertUrlAllowed(abs, source.allowedHosts, source.id);
        return abs;
      } catch (err) {
        if (err && err.code === 'HOST_BLOCKED') {
          pushLog(makeLog(stepName, stageName, 'blocked', `${label} 域名被拦截：${err.blockedHost || hostOf(abs)}`, {
            url: abs,
            blockedHost: err.blockedHost || hostOf(abs),
            allowedHosts: source.allowedHosts,
            rule: ruleText,
          }));
        } else {
          pushLog(makeLog(stepName, stageName, 'warn', `${label} 地址校验失败：${String((err && err.message) || err)}`, {
            url: abs,
            rule: ruleText,
          }));
        }
        return '';
      }
    };

    const doFetch = async (stepName, stageName, rawUrl, ruleText = '') => {
      const started = Date.now();
      try {
        const reqOpts = {
          url: rawUrl,
          method: 'GET',
          headers: source.headers,
          allowedHosts: source.allowedHosts,
          sourceId: source.id,
          sourceName: source.name,
          timeoutMs: effectiveTimeoutMs,
          log: logMsg,
          lookup,
          transport,
        };
        const res = webviewBridge && typeof webviewBridge.fetchWithShield === 'function'
          ? await webviewBridge.fetchWithShield({
            ...reqOpts,
            interactive: opts.interactive !== false,
            fetchAllowedFn: fetchAllowed,
          })
          : await fetchAllowed(reqOpts);
        const isCf = !!res.cfChallenge || isCloudflareChallenge(res);
        const parsed = tryJson(res.body);
        const ms = Date.now() - started;
        if (isCf) {
          if (!cfChallengeUrl) cfChallengeUrl = res.url || String(rawUrl || '');
          if (!cfChallengeHost) cfChallengeHost = hostOf(cfChallengeUrl);
          const cfMsg = res.shieldCancelled
            ? `HTTP ${res.statusCode} · ${ms}ms（已取消 ${cfChallengeHost || '目标站'} 的 Cloudflare 人机验证）`
            : `HTTP ${res.statusCode} · ${ms}ms（命中 Cloudflare 人机验证，请点击「网页过盾」手动验证）`;
          pushLog(makeLog(stepName, stageName, 'warn', cfMsg, {
            url: res.url,
            statusCode: res.statusCode,
            ms,
            rule: ruleText,
            rawSnippet: truncate(res.body, MAX_SNIPPET_CHARS),
            cfChallenge: true,
            viaWebView: !!res.viaWebView,
          }));
        } else {
          pushLog(makeLog(stepName, stageName, res.statusCode >= 400 ? 'warn' : 'ok',
            `HTTP ${res.statusCode} · ${ms}ms${res.viaWebView ? '（WebView2 代抓）' : ''}`, {
              url: res.url,
              statusCode: res.statusCode,
              ms,
              rule: ruleText,
              rawSnippet: truncate(res.body, MAX_SNIPPET_CHARS),
              viaWebView: !!res.viaWebView,
            }));
        }
        return {
          url: res.url,
          statusCode: res.statusCode,
          ms,
          text: res.body,
          data: parsed !== undefined ? parsed : res.body,
          cfChallenge: isCf,
          viaWebView: !!res.viaWebView,
        };
      } catch (err) {
        const ms = Date.now() - started;
        if (err && err.code === 'HOST_BLOCKED') {
          pushLog(makeLog(stepName, stageName, 'blocked', err.message, {
            url: String(rawUrl || ''),
            ms,
            blockedHost: err.blockedHost || hostOf(rawUrl),
            allowedHosts: source.allowedHosts,
            rule: ruleText,
          }));
        } else {
          pushLog(makeLog(stepName, stageName, 'error', String((err && err.message) || err), {
            url: String(rawUrl || ''),
            ms,
            rule: ruleText,
          }));
        }
        throw err;
      }
    };

    const makeCtx = (extra = {}) => {
      const ctx = {
        result: extra.result !== undefined ? extra.result : null,
        baseUrl: source.baseUrl,
        allowedHosts: source.allowedHosts,
        sourceId: source.id,
        headers: source.headers,
        key: extra.key || '',
        page: extra.page != null ? extra.page : 1,
        categoryId: extra.categoryId != null ? extra.categoryId : '',
        detailUrl: extra.detailUrl || '',
      };
      if (effectiveTimeoutMs !== undefined) ctx.timeoutMs = effectiveTimeoutMs;
      return ctx;
    };

    const evalLogged = async (stepName, stageName, rule, ctx, rOpts = {}) => {
      try {
        return await runRule(rule, ctx, rOpts);
      } catch (err) {
        if (err && err.code === 'HOST_BLOCKED') {
          pushLog(makeLog(stepName, stageName, 'blocked', err.message, {
            blockedHost: err.blockedHost || '',
            allowedHosts: source.allowedHosts,
            rule: typeof rule === 'string' ? rule : '',
          }));
        } else {
          pushLog(makeLog(stepName, stageName, 'error', `${stageName} 规则执行失败：${String((err && err.message) || err)}`, {
            rule: typeof rule === 'string' ? rule : '',
          }));
        }
        return null;
      }
    };

    async function extractCards(stepName, ruleSet, bodyData, extraVars) {
      const rawList = await evalLogged(stepName, 'list', ruleSet.list, makeCtx({ ...extraVars, result: bodyData }), { list: true });
      const rows = Array.isArray(rawList) ? rawList : (rawList ? [rawList] : []);
      const cards = [];
      for (const row of rows.slice(0, 10)) {
        const rCtx = makeCtx({ ...extraVars, result: row });
        const title = toStr(await evalLogged(stepName, 'name', ruleSet.name, rCtx));
        const dRaw = toStr(await evalLogged(stepName, 'detailUrl', ruleSet.detailUrl, rCtx));
        if (!title && !dRaw) continue;
        const author = ruleSet.author ? toStr(await evalLogged(stepName, 'author', ruleSet.author, rCtx)) : '';
        const coverRaw = ruleSet.cover ? toStr(await evalLogged(stepName, 'cover', ruleSet.cover, rCtx)) : '';
        const cover = coverRaw ? checkUrlWhitelist(stepName, 'cover-whitelist', coverRaw, '封面图') : '';
        const detailUrl = dRaw ? checkUrlWhitelist(stepName, 'detail-whitelist', dRaw, '详情页') : '';
        cards.push({ name: title || dRaw, author, cover, detailUrl: detailUrl || (dRaw ? resolveUrl(dRaw, source.baseUrl) : '') });
      }
      return { totalRows: rows.length, cards };
    }

    // ---- 1. 发现（explore）
    if (runExplore) {
      const exp = source.explore;
      if (!exp || (!exp.url && !(Array.isArray(exp.categories) && exp.categories.length))) {
        pushLog(makeLog('explore', 'config', step === 'explore' ? 'error' : 'warn', '未配置 explore 发现规则，已跳过'));
      } else {
        const cats = Array.isArray(exp.categories) ? exp.categories : [];
        const activeCat = artifacts.categoryId || (cats[0] ? String(cats[0].id || cats[0].name || '') : '');
        artifacts.categoryId = activeCat;
        let tpl = exp.url || '';
        if ((!tpl || tpl === '{{categoryId}}') && activeCat && /^https?:\/\//i.test(activeCat)) {
          tpl = activeCat;
        }
        const targetUrl = renderUrlTemplate(tpl, {
          baseUrl: source.baseUrl,
          categoryId: activeCat,
          page: 1,
        });
        try {
          const resp = await doFetch('explore', 'fetch', targetUrl, tpl);
          const { totalRows, cards } = await extractCards('explore', exp, resp.data, { categoryId: activeCat, page: 1 });
          artifacts.exploreCount = totalRows;
          if (cards[0] && cards[0].detailUrl && !artifacts.detailUrl) {
            artifacts.detailUrl = cards[0].detailUrl;
          }
          pushLog(makeLog('explore', 'extract', cards.length ? 'ok' : 'warn',
            `提取列表 ${totalRows} 条，有效样本 ${cards.length} 条`, {
              count: totalRows,
              rule: exp.list || '',
              extractedPreview: previewJson(cards.slice(0, 3)),
            }));
        } catch { /* logged by doFetch */ }
      }
    }

    // ---- 2. 搜索（search）
    if (runSearch) {
      const sch = source.search;
      if (!sch || !sch.url) {
        pushLog(makeLog('search', 'config', step === 'search' ? 'error' : 'warn', '未配置 search.url，已跳过'));
      } else {
        const query = String(opts.query || '测试').trim();
        const searchUrl = renderUrlTemplate(sch.url, { baseUrl: source.baseUrl, key: query, page: 1 });
        try {
          const resp = await doFetch('search', 'fetch', searchUrl, sch.url);
          const { totalRows, cards } = await extractCards('search', sch, resp.data, { key: query, page: 1 });
          artifacts.searchCount = totalRows;
          if (cards[0] && cards[0].detailUrl && !artifacts.detailUrl) {
            artifacts.detailUrl = cards[0].detailUrl;
          }
          pushLog(makeLog('search', 'extract', cards.length ? 'ok' : 'warn',
            `搜索 "${query}" 命中 ${totalRows} 条`, {
              count: totalRows,
              rule: sch.list || '',
              extractedPreview: previewJson(cards.slice(0, 3)),
            }));
        } catch { /* logged by doFetch */ }
      }
    }

    // ---- 3. 详情（detail）
    let detailResp = null;
    if (runDetail || (step === 'all' && source.detail)) {
      if (!artifacts.detailUrl) {
        pushLog(makeLog('detail', 'input', step === 'detail' ? 'error' : 'warn', '未获取到 detailUrl，请先跑通发现/搜索或手动填入 detailUrl'));
      } else {
        try {
          const absDetail = resolveUrl(artifacts.detailUrl, source.baseUrl);
          detailResp = await doFetch('detail', 'fetch', absDetail, 'detail');
          const dRule = source.detail || {};
          const dCtx = makeCtx({ result: detailResp.data, detailUrl: absDetail });
          const bName = dRule.name ? toStr(await evalLogged('detail', 'name', dRule.name, dCtx)) : '';
          const bAuthor = dRule.author ? toStr(await evalLogged('detail', 'author', dRule.author, dCtx)) : '';
          const bCoverRaw = dRule.cover ? toStr(await evalLogged('detail', 'cover', dRule.cover, dCtx)) : '';
          const bCover = bCoverRaw ? checkUrlWhitelist('detail', 'cover-whitelist', bCoverRaw, '详情封面') : '';
          const bIntro = dRule.intro ? toStr(await evalLogged('detail', 'intro', dRule.intro, dCtx)) : '';
          const rawToc = dRule.tocUrl ? toStr(await evalLogged('detail', 'tocUrl', dRule.tocUrl, dCtx)) : absDetail;
          const absToc = rawToc ? resolveUrl(rawToc, absDetail) : absDetail;
          if (absToc) {
            const allowedToc = checkUrlWhitelist('detail', 'toc-whitelist', absToc, '目录页', dRule.tocUrl || '');
            if (allowedToc) artifacts.tocUrl = allowedToc;
          }
          pushLog(makeLog('detail', 'extract', 'ok', `详情解析：${bName || '(未命名)'}`, {
            extractedPreview: previewJson({ name: bName, author: bAuthor, cover: bCover, intro: truncate(bIntro, 180), tocUrl: artifacts.tocUrl || absToc }),
          }));
        } catch { /* logged by doFetch */ }
      }
    }

    // ---- 4. 目录（toc）
    if (runToc) {
      const tocRule = source.toc || {};
      const targetTocUrl = artifacts.tocUrl || artifacts.detailUrl;
      if (!tocRule.list) {
        pushLog(makeLog('toc', 'config', step === 'toc' ? 'error' : 'warn', '未配置 toc.list，已跳过目录调试'));
      } else if (!targetTocUrl) {
        pushLog(makeLog('toc', 'input', step === 'toc' ? 'error' : 'warn', '缺少 tocUrl / detailUrl，无法调试目录'));
      } else {
        try {
          const absToc = resolveUrl(targetTocUrl, source.baseUrl);
          const tocResp = (detailResp && detailResp.url === absToc)
            ? detailResp
            : await doFetch('toc', 'fetch', absToc, tocRule.url || tocRule.list);
          const rawItems = await evalLogged('toc', 'list', tocRule.list, makeCtx({ result: tocResp.data }), { list: true });
          const rows = Array.isArray(rawItems) ? rawItems : (rawItems ? [rawItems] : []);
          const chapters = [];
          for (const row of rows.slice(0, 10)) {
            const rCtx = makeCtx({ result: row });
            const cTitle = toStr(await evalLogged('toc', 'name', tocRule.name, rCtx));
            const cUrlRaw = toStr(await evalLogged('toc', 'url', tocRule.url, rCtx));
            if (!cTitle && !cUrlRaw) continue;
            const cUrl = cUrlRaw ? resolveUrl(cUrlRaw, absToc) : '';
            if (cUrl && chapters.length === 0) {
              checkUrlWhitelist('toc', 'chapter-whitelist', cUrl, '章节链接', tocRule.url || '');
            }
            chapters.push({ title: cTitle || `第 ${chapters.length + 1} 章`, url: cUrl });
          }
          if (tocRule.nextPage) {
            const nextRaw = toStr(await evalLogged('toc', 'nextPage', tocRule.nextPage, makeCtx({ result: tocResp.data })));
            if (nextRaw) checkUrlWhitelist('toc', 'nextpage-whitelist', resolveUrl(nextRaw, absToc), '目录分页', tocRule.nextPage);
          }
          artifacts.chapterCount = rows.length;
          if (chapters[0] && chapters[0].url && !artifacts.chapterUrl) {
            artifacts.chapterUrl = chapters[0].url;
          }
          pushLog(makeLog('toc', 'extract', chapters.length ? 'ok' : 'warn',
            `目录解析共 ${rows.length} 章，样本 ${chapters.length} 条`, {
              count: rows.length,
              rule: tocRule.list,
              extractedPreview: previewJson(chapters.slice(0, 3)),
            }));
        } catch { /* logged by doFetch */ }
      }
    }

    // ---- 5. 正文 / 漫画图片与图床白名单（content）
    if (runContent) {
      const cRule = source.content || {};
      const chUrl = artifacts.chapterUrl;
      if (!chUrl) {
        pushLog(makeLog('content', 'input', step === 'content' ? 'error' : 'warn', '缺少 chapterUrl，请先跑通目录或手动填入章节 URL'));
      } else {
        try {
          const absCh = resolveUrl(chUrl, source.baseUrl);
          const chResp = await doFetch('content', 'fetch', absCh, source.type === 'comic' ? (cRule.images || '') : (cRule.text || ''));
          if (source.type === 'comic') {
            if (!cRule.images) {
              pushLog(makeLog('content', 'config', 'error', '漫画源未配置 content.images 规则'));
            } else {
              const rawImgs = await evalLogged('content', 'images', cRule.images, makeCtx({ result: chResp.data }), { list: true });
              const arr = Array.isArray(rawImgs) ? rawImgs : (rawImgs ? [rawImgs] : []);
              const allowedImgs = [];
              for (const entry of arr) {
                const u = toStr(entry);
                if (!u) continue;
                const absImg = resolveUrl(u, absCh);
                const okUrl = checkUrlWhitelist('content', 'image-whitelist', absImg, '漫画图片', cRule.images);
                if (okUrl) allowedImgs.push(okUrl);
              }
              artifacts.imageCount = arr.length;
              pushLog(makeLog('content', 'extract', allowedImgs.length ? 'ok' : 'warn',
                `漫画图片共 ${arr.length} 张（白名单放行 ${allowedImgs.length} 张，不落盘缓存）`, {
                  count: arr.length,
                  rule: cRule.images,
                  extractedPreview: previewJson(allowedImgs.slice(0, 3)),
                }));
              if (opts.checkImages !== false && allowedImgs.length > 0) {
                try {
                  const imgReq = {
                    url: allowedImgs[0],
                    method: 'GET',
                    headers: source.headers,
                    allowedHosts: source.allowedHosts,
                    sourceId: source.id,
                    sourceName: source.name,
                    timeoutMs: effectiveTimeoutMs,
                    log: logMsg,
                    lookup,
                    transport,
                  };
                  const imgRes = webviewBridge && typeof webviewBridge.fetchWithShield === 'function'
                    ? await webviewBridge.fetchWithShield({ ...imgReq, interactive: false, fetchAllowedFn: fetchAllowed })
                    : await fetchAllowed(imgReq);
                  pushLog(makeLog('content', 'image-probe', imgRes.statusCode >= 400 ? 'warn' : 'ok',
                    `首图连通预检 HTTP ${imgRes.statusCode}${imgRes.viaWebView ? '（WebView2 代抓，未缓存图片）' : '（未缓存图片）'}`, {
                      url: imgRes.url,
                      statusCode: imgRes.statusCode,
                      viaWebView: !!imgRes.viaWebView,
                    }));
                } catch (imgErr) {
                  if (imgErr && imgErr.code === 'HOST_BLOCKED') {
                    pushLog(makeLog('content', 'image-probe', 'blocked',
                      `图床重定向或目标域名被拦截：${imgErr.blockedHost || hostOf(allowedImgs[0])}`, {
                        url: allowedImgs[0],
                        blockedHost: imgErr.blockedHost || hostOf(allowedImgs[0]),
                        allowedHosts: source.allowedHosts,
                      }));
                  } else {
                    pushLog(makeLog('content', 'image-probe', 'error', `首图探测失败：${String((imgErr && imgErr.message) || imgErr)}`, {
                      url: allowedImgs[0],
                    }));
                  }
                }
              }
            }
          } else {
            if (!cRule.text) {
              pushLog(makeLog('content', 'config', 'error', '文字源未配置 content.text 规则'));
            } else {
              const rawText = await evalLogged('content', 'text', cRule.text, makeCtx({ result: chResp.data }));
              const textStr = toStr(rawText);
              artifacts.contentLength = textStr.length;
              pushLog(makeLog('content', 'extract', textStr ? 'ok' : 'warn',
                `正文抽取 ${textStr.length} 字符`, {
                  count: textStr.length,
                  rule: cRule.text,
                  extractedPreview: truncate(textStr, 600),
                }));
            }
          }
          if (cRule.nextPage) {
            const nextRaw = toStr(await evalLogged('content', 'nextPage', cRule.nextPage, makeCtx({ result: chResp.data })));
            if (nextRaw) checkUrlWhitelist('content', 'nextpage-whitelist', resolveUrl(nextRaw, absCh), '正文分页', cRule.nextPage);
          }
        } catch { /* logged by doFetch */ }
      }
    }

    return buildResult(step, source, validation.warnings, blockedHosts, needsRewrite, logs, artifacts, {
      cfChallenge: !!cfChallengeUrl,
      challengeUrl: cfChallengeUrl,
      challengeHost: cfChallengeHost,
    });
  }

  function close() {
    if (ownsRunner) {
      try { effectiveRunner.close(); } catch { /* ignore */ }
    }
  }

  return { debugSource, close };
}

function buildResult(step, source, warnings, blockedHosts, needsRewrite, logs, artifacts, extra = {}) {
  const summary = summarizeLogs(logs, needsRewrite.length);
  const ok = summary.error === 0 && summary.blocked === 0 && needsRewrite.length === 0 && !extra.cfChallenge;
  return {
    ok,
    step,
    source,
    errors: [],
    warnings,
    blockedHosts,
    needsRewrite,
    logs,
    summary,
    artifacts,
    cfChallenge: !!extra.cfChallenge,
    challengeUrl: extra.challengeUrl || '',
    challengeHost: extra.challengeHost || '',
  };
}

function makeLog(step, stage, level, message, extra = {}) {
  return {
    ts: Date.now(),
    step,
    stage,
    level,
    message: String(message || ''),
    url: extra.url || '',
    statusCode: extra.statusCode || 0,
    ms: extra.ms || 0,
    blockedHost: extra.blockedHost || '',
    allowedHosts: Array.isArray(extra.allowedHosts) ? extra.allowedHosts : [],
    rule: extra.rule || '',
    rewriteField: extra.rewriteField || '',
    rawSnippet: extra.rawSnippet || '',
    extractedPreview: extra.extractedPreview || '',
    count: extra.count !== undefined ? extra.count : null,
    cfChallenge: !!extra.cfChallenge,
    viaWebView: !!extra.viaWebView,
  };
}

function summarizeLogs(logs, rewriteCount = 0) {
  const s = { total: logs.length, ok: 0, warn: 0, error: 0, blocked: 0, rewrite: rewriteCount };
  for (const item of logs) {
    if (item.level === 'ok') s.ok++;
    else if (item.level === 'warn') s.warn++;
    else if (item.level === 'error') s.error++;
    else if (item.level === 'blocked') s.blocked++;
  }
  return s;
}

function normalizeHeaders(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (v !== undefined && v !== null && String(k).trim()) out[String(k).trim()] = String(v);
  }
  return out;
}

function tryJson(text) {
  const t = String(text || '').trim();
  if (!t || (!t.startsWith('{') && !t.startsWith('['))) return undefined;
  try { return JSON.parse(t); } catch { return undefined; }
}

function toStr(val) {
  if (val === undefined || val === null) return '';
  if (Array.isArray(val)) return val.map((x) => (x == null ? '' : String(x).trim())).filter(Boolean).join('\n');
  if (typeof val === 'object') return '';
  return String(val).trim();
}

function hostOf(rawUrl) {
  try { return new URL(String(rawUrl || '')).hostname.toLowerCase(); } catch { return ''; }
}

function truncate(s, max) {
  const str = String(s || '');
  return str.length > max ? str.slice(0, max) + '…' : str;
}

function previewJson(val) {
  try {
    return truncate(JSON.stringify(val, null, 2), MAX_SNIPPET_CHARS);
  } catch {
    return '';
  }
}
