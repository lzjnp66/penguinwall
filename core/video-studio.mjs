/* 写源工作台（§3.5 V4）：源草稿校验、分步调试日志器与被拦域名诊断。
 *
 * 严格约束：
 *   - 零第三方 npm 依赖，复用 rule-engine / video-proxy / video-v2；
 *   - 全程严格执行 allowedHosts 静态白名单，绝不自动放行或绕过拦截；
 *   - 所有被拦域名（HTTP / 302 重定向 / @js: / m3u8 分片或 KEY / 嗅探页 / 弹幕）统一标为 level='blocked' 并归集到 blockedHosts[]。
 */

import {
  assertUrlAllowed,
  createRuleRunner,
  evalRule,
  fetchAllowed,
  normalizeAllowedHosts,
  renderUrlTemplate,
  resolveUrl,
} from './rule-engine.mjs';
import { rewriteM3u8 } from './video-proxy.mjs';
import { parseDanmakuPayload } from './video-v2.mjs';
import { isCloudflareChallenge } from './webview-fetch.mjs';

export const VIDEO_SOURCE_SCHEMA = 'penguin.video.source/1';
const VALID_PLAY_MODES = new Set(['direct', 'parse', 'sniff']);
const VALID_STEPS = new Set(['all', 'validate', 'explore', 'search', 'detail', 'play', 'danmaku']);
const MAX_SNIPPET_CHARS = 1200;

export function sanitizeSourceId(raw) {
  return String(raw || '').trim().replace(/[^\w.-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 64);
}

/**
 * 校验影视源草稿（JSON 字符串或对象），返回结构化校验结果，不抛异常。
 */
export function validateVideoSourceDraft(rawInput) {
  const errors = [];
  const warnings = [];
  let raw = rawInput;

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) {
      return { ok: false, source: null, errors: ['源 JSON 内容不能为空'], warnings };
    }
    try {
      raw = JSON.parse(trimmed);
    } catch (err) {
      return {
        ok: false,
        source: null,
        errors: ['JSON 语法错误：' + String((err && err.message) || err)],
        warnings,
      };
    }
  }

  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, source: null, errors: ['影视源根节点必须是 JSON 对象'], warnings };
  }

  if (raw.schema !== VIDEO_SOURCE_SCHEMA) {
    errors.push(`schema 必须为 "${VIDEO_SOURCE_SCHEMA}"（当前：${String(raw.schema || '(空)')}）`);
  }

  const id = sanitizeSourceId(raw.id);
  if (!id) errors.push('缺少有效的 id（建议使用字母、数字、下划线或短横线）');

  const name = String(raw.name || '').trim();
  if (!name) errors.push('缺少 name（站点显示名称）');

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

  const normalizedHosts = normalizeAllowedHosts({
    baseUrl: parsedBase ? parsedBase.toString() : '',
    allowedHosts: Array.isArray(raw.allowedHosts) ? raw.allowedHosts : [],
  });
  if (raw.allowedHosts !== undefined && !Array.isArray(raw.allowedHosts)) {
    errors.push('allowedHosts 必须是字符串数组');
  }

  const playCfg = raw.play && typeof raw.play === 'object' && !Array.isArray(raw.play)
    ? raw.play
    : (raw.play === undefined ? { mode: 'direct' } : null);
  if (!playCfg) {
    errors.push('play 必须是对象');
  } else {
    const mode = String(playCfg.mode || 'direct').toLowerCase();
    if (!VALID_PLAY_MODES.has(mode)) {
      errors.push(`play.mode 仅支持 direct / parse / sniff（当前：${mode}）`);
    }
    if (mode === 'parse' && !playCfg.url && !playCfg.rule) {
      warnings.push('play.mode=parse 但未配置 play.url 或 play.rule');
    }
  }

  for (const sectionName of ['explore', 'search', 'detail']) {
    const sec = raw[sectionName];
    if (sec !== undefined && sec !== null && (typeof sec !== 'object' || Array.isArray(sec))) {
      errors.push(`${sectionName} 必须是对象`);
    }
  }

  if (!raw.explore && !raw.search) {
    warnings.push('建议至少配置 explore 或 search 规则，否则无法获取片源列表');
  }
  if (!raw.detail || !raw.detail.url) {
    warnings.push('未配置 detail.url，选中影片后无法读取线路与选集');
  }

  scanJsSecurity(raw, '', warnings);

  if (errors.length > 0) {
    return { ok: false, source: null, errors, warnings };
  }

  const cleanSource = {
    ...raw,
    schema: VIDEO_SOURCE_SCHEMA,
    id,
    name,
    group: String(raw.group || '默认').trim() || '默认',
    enabled: raw.enabled !== false,
    baseUrl: baseUrlRaw.replace(/\/+$/, ''),
    allowedHosts: normalizedHosts,
    headers: normalizeHeaders(raw.headers),
    adFilter: normalizeAdFilter(raw.adFilter),
    play: { ...(playCfg || {}), mode: String((playCfg && playCfg.mode) || 'direct').toLowerCase() },
  };

  return { ok: true, source: cleanSource, errors: [], warnings };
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
 * 创建分步调试日志器。
 */
export function createVideoDebugger({
  video = null,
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
    if (video && typeof video.isEnabled === 'function' && !video.isEnabled()) {
      const err = new Error('影视功能已关闭（video_enabled=0）');
      err.code = 'VIDEO_DISABLED';
      throw err;
    }

    const rawStep = String(opts.step || 'all').toLowerCase();
    const step = VALID_STEPS.has(rawStep) ? rawStep : 'all';

    let draftInput = opts.source;
    if ((draftInput === undefined || draftInput === null || draftInput === '') && opts.sourceId && video) {
      const list = video.listSources();
      const hit = list.find((s) => s.id === sanitizeSourceId(opts.sourceId));
      if (!hit) {
        return {
          ok: false,
          step,
          source: null,
          errors: ['找不到指定的已保存影视源：' + opts.sourceId],
          warnings: [],
          blockedHosts: [],
          logs: [makeLog(step, 'validate', 'error', '找不到指定的已保存影视源：' + opts.sourceId)],
          summary: { total: 1, ok: 0, warn: 0, error: 1, blocked: 0 },
          artifacts: {},
        };
      }
      draftInput = hit;
    }

    const validation = validateVideoSourceDraft(draftInput);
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
        logs,
        summary: summarizeLogs(logs),
        artifacts: {},
      };
    }

    const source = validation.source;
    pushLog(makeLog('validate', 'schema', 'ok', `源 "${source.name}" (${source.id}) 校验通过`, {
      allowedHosts: source.allowedHosts,
      url: source.baseUrl,
    }));

    if (step === 'validate') {
      return buildResult(true, step, source, validation.warnings, blockedHosts, logs, {});
    }

    const artifacts = {
      categoryId: String(opts.categoryId || '').trim(),
      detailId: String(opts.detailId || '').trim(),
      episodeUrl: String(opts.episodeUrl || '').trim(),
      exploreCount: 0,
      searchCount: 0,
      episodeCount: 0,
      danmakuCount: 0,
    };

    const runExplore = step === 'all' || step === 'explore';
    const runSearch = step === 'all' || step === 'search';
    const runDetail = step === 'all' || step === 'detail';
    const runPlay = step === 'all' || step === 'play';
    const runDanmaku = step === 'all' || step === 'danmaku';

    let cfChallengeUrl = '';
    let cfChallengeHost = '';

    const runRule = (rule, ctx, rOpts = {}) => evalRule(rule, ctx, { ...rOpts, ruleRunner: effectiveRunner });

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
            ? `HTTP ${res.statusCode} · ${ms}ms（已取消 ${cfChallengeHost || '目标站'} 的人机验证）`
            : `HTTP ${res.statusCode} · ${ms}ms（命中人机验证，请点击「网页过盾」手动验证）`;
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

    const makeCtx = (extra = {}) => ({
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
    });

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
        throw err;
      }
    };

    const pg = Math.max(1, Number(opts.page) || 1);

    // 1. 发现（explore）
    if (runExplore) {
      const rule = source.explore;
      if (!rule || (!rule.url && !rule.listUrl)) {
        pushLog(makeLog('explore', 'skip', step === 'explore' ? 'warn' : 'info', '未配置 explore 规则，跳过发现测试'));
      } else {
        try {
          let categories = [];
          let firstResp = null;
          if (rule.url) {
            const catUrl = renderUrlTemplate(rule.url, { baseUrl: source.baseUrl, categoryId: artifacts.categoryId, page: pg });
            firstResp = await doFetch('explore', 'categories-http', catUrl, rule.url);
            if (rule.categories) {
              const rawCats = await evalLogged('explore', 'categories', rule.categories,
                makeCtx({ result: firstResp.data, page: pg }), { list: true });
              const arr = Array.isArray(rawCats) ? rawCats : (rawCats ? [rawCats] : []);
              for (const item of arr) {
                const cCtx = makeCtx({ result: item, page: pg });
                const cname = toStr(await evalLogged('explore', 'categoryName', rule.categoryName, cCtx));
                const cid = toStr(await evalLogged('explore', 'categoryId', rule.categoryId, cCtx));
                if (cname || cid) categories.push({ id: cid || cname, name: cname || cid });
              }
              pushLog(makeLog('explore', 'categories', categories.length ? 'ok' : 'warn',
                `解析到 ${categories.length} 个分类`, {
                  count: categories.length,
                  rule: rule.categories,
                  extractedPreview: previewJson(categories.slice(0, 5)),
                }));
            }
          }

          if (!artifacts.categoryId && categories.length) {
            artifacts.categoryId = categories[0].id;
          }

          let listResp = firstResp;
          if (rule.listUrl) {
            const listUrl = renderUrlTemplate(rule.listUrl, {
              baseUrl: source.baseUrl,
              categoryId: artifacts.categoryId,
              page: pg,
            });
            if (!firstResp || listUrl !== firstResp.url) {
              listResp = await doFetch('explore', 'list-http', listUrl, rule.listUrl);
            }
          }

          if (listResp && rule.list) {
            const cards = await extractCardsLogged('explore', source, rule, listResp.data,
              { categoryId: artifacts.categoryId, page: pg }, evalLogged);
            artifacts.exploreCount = cards.length;
            pushLog(makeLog('explore', 'list', cards.length ? 'ok' : 'warn',
              `抽取到 ${cards.length} 条发现卡片`, {
                count: cards.length,
                rule: rule.list,
                extractedPreview: previewJson(cards.slice(0, 3)),
              }));
            if (!artifacts.detailId && cards.length) {
              artifacts.detailId = cards[0].detailId;
            }
          }
        } catch {
          // 详细 error / blocked 日志已写入 logs
        }
      }
    }

    // 2. 搜索（search）
    if (runSearch) {
      const query = String(opts.query || '').trim();
      const rule = source.search;
      if (!rule || !rule.url) {
        pushLog(makeLog('search', 'skip', step === 'search' ? 'warn' : 'info', '未配置 search.url，跳过搜索测试'));
      } else if (!query) {
        pushLog(makeLog('search', 'skip', step === 'search' ? 'warn' : 'info', '未提供测试关键词 query，跳过搜索请求'));
      } else {
        try {
          const searchUrl = renderUrlTemplate(rule.url, { baseUrl: source.baseUrl, key: query, page: pg });
          const resp = await doFetch('search', 'http', searchUrl, rule.url);
          const cards = await extractCardsLogged('search', source, rule, resp.data, { key: query, page: pg }, evalLogged);
          artifacts.searchCount = cards.length;
          pushLog(makeLog('search', 'list', cards.length ? 'ok' : 'warn',
            `关键词 "${query}" 抽取到 ${cards.length} 条搜索结果`, {
              count: cards.length,
              rule: rule.list,
              extractedPreview: previewJson(cards.slice(0, 3)),
            }));
          if (!artifacts.detailId && cards.length) {
            artifacts.detailId = cards[0].detailId;
          }
        } catch {
          // logged
        }
      }
    }

    // 3. 详情（detail）
    if (runDetail) {
      const rule = source.detail;
      if (!rule || !rule.url) {
        pushLog(makeLog('detail', 'skip', step === 'detail' ? 'warn' : 'info', '未配置 detail.url，跳过详情测试'));
      } else if (!artifacts.detailId) {
        pushLog(makeLog('detail', 'skip', step === 'detail' ? 'warn' : 'info', '缺少 detailId（请填写 detailId 或先跑通发现/搜索）'));
      } else {
        try {
          const detailUrl = renderUrlTemplate(rule.url, { baseUrl: source.baseUrl, detailId: artifacts.detailId });
          const resp = await doFetch('detail', 'http', detailUrl, rule.url);
          const ctx = makeCtx({ result: resp.data, detailId: artifacts.detailId });
          const name = rule.name ? toStr(await evalLogged('detail', 'name', rule.name, ctx)) : '';
          const coverRaw = rule.cover ? toStr(await evalLogged('detail', 'cover', rule.cover, ctx)) : '';
          const intro = rule.intro ? toStr(await evalLogged('detail', 'intro', rule.intro, ctx)) : '';
          const rawLines = rule.lines ? await evalLogged('detail', 'lines', rule.lines, ctx, { list: true }) : [];
          const rawEpisodes = rule.episodes ? await evalLogged('detail', 'episodes', rule.episodes, ctx, { list: true }) : [];
          const norm = normalizeLinesAndEpisodes(rawLines, rawEpisodes, source.baseUrl);
          const totalEps = norm.episodes.reduce((sum, g) => sum + g.length, 0);
          artifacts.episodeCount = totalEps;

          if (coverRaw) {
            const absCover = resolveUrl(coverRaw, source.baseUrl);
            try {
              assertUrlAllowed(absCover, source.allowedHosts, source.id, logMsg);
            } catch (err) {
              if (err && err.code === 'HOST_BLOCKED') {
                pushLog(makeLog('detail', 'cover-whitelist', 'blocked',
                  `封面域名未在白名单内：${err.blockedHost}`, {
                    url: absCover,
                    blockedHost: err.blockedHost,
                    allowedHosts: source.allowedHosts,
                  }));
              }
            }
          }

          pushLog(makeLog('detail', 'extract', totalEps > 0 ? 'ok' : 'warn',
            `详情《${name || artifacts.detailId}》解析出 ${norm.lines.length} 条线路、共 ${totalEps} 集`, {
              count: totalEps,
              extractedPreview: previewJson({
                name,
                lines: norm.lines,
                sampleEpisodes: (norm.episodes[0] || []).slice(0, 3),
                intro: truncate(intro, 120),
              }),
            }));

          if (!artifacts.episodeUrl) {
            const lineIdx = Math.max(0, Number(opts.lineIndex) || 0);
            const epIdx = Math.max(0, Number(opts.epIndex) || 0);
            const line = norm.episodes[lineIdx] || norm.episodes[0] || [];
            const ep = line[epIdx] || line[0];
            if (ep && ep.url) artifacts.episodeUrl = ep.url;
          }
        } catch {
          // logged
        }
      }
    }

    // 4. 播放与流/m3u8 白名单预检（play）
    if (runPlay) {
      const playCfg = source.play || { mode: 'direct' };
      const mode = String(playCfg.mode || 'direct').toLowerCase();
      if (!artifacts.episodeUrl) {
        pushLog(makeLog('play', 'skip', step === 'play' ? 'warn' : 'info', '缺少 episodeUrl（请填写剧集地址或先跑通详情）'));
      } else if (mode === 'sniff') {
        const pageUrl = resolveUrl(artifacts.episodeUrl, source.baseUrl);
        try {
          assertUrlAllowed(pageUrl, source.allowedHosts, source.id, logMsg);
          pushLog(makeLog('play', 'sniff-whitelist', 'ok',
            `嗅探页地址通过白名单检查（match=${playCfg.match || '(默认规则)'}）`, {
              url: pageUrl,
              allowedHosts: source.allowedHosts,
            }));
        } catch (err) {
          pushLog(makeLog('play', 'sniff-whitelist', err && err.code === 'HOST_BLOCKED' ? 'blocked' : 'error',
            err.message, {
              url: pageUrl,
              blockedHost: (err && err.blockedHost) || hostOf(pageUrl),
              allowedHosts: source.allowedHosts,
            }));
        }
      } else {
        let streamUrl = artifacts.episodeUrl;
        let parseFailed = false;
        if (mode === 'parse') {
          try {
            if (playCfg.url) {
              const parseUrl = renderUrlTemplate(playCfg.url, {
                baseUrl: source.baseUrl,
                episodeUrl: artifacts.episodeUrl,
                detailId: artifacts.detailId,
              });
              const resp = await doFetch('play', 'parse-http', parseUrl, playCfg.url);
              const extracted = await evalLogged('play', 'parse-extract', playCfg.stream || playCfg.result || '$.url',
                makeCtx({ result: resp.data, episodeUrl: artifacts.episodeUrl, detailId: artifacts.detailId }));
              streamUrl = toStr(extracted);
            } else if (playCfg.rule) {
              const extracted = await evalLogged('play', 'parse-rule', playCfg.rule,
                makeCtx({ result: artifacts.episodeUrl, episodeUrl: artifacts.episodeUrl, detailId: artifacts.detailId }));
              streamUrl = toStr(extracted);
            }
            if (!streamUrl) {
              parseFailed = true;
              pushLog(makeLog('play', 'parse-extract', 'error', '解析规则未返回播放地址'));
            } else {
              pushLog(makeLog('play', 'parse-extract', 'ok', '解析出播放流地址', {
                url: streamUrl,
                extractedPreview: streamUrl,
              }));
            }
          } catch {
            parseFailed = true;
          }
        }

        if (!parseFailed && streamUrl) {
          const absStreamUrl = resolveUrl(streamUrl, source.baseUrl);
          try {
            assertUrlAllowed(absStreamUrl, source.allowedHosts, source.id, logMsg);
            pushLog(makeLog('play', 'stream-whitelist', 'ok', '流入口地址通过静态白名单校验', {
              url: absStreamUrl,
              allowedHosts: source.allowedHosts,
            }));

            if (opts.checkStream !== false) {
              const streamResp = await doFetch('play', 'stream-probe', absStreamUrl);
              const isExtM3u = /^\s*#EXTM3U\b/m.test(streamResp.text || '');
              let pathIsM3u8 = false;
              try {
                pathIsM3u8 = /\.m3u8$/i.test(new URL(streamResp.url || absStreamUrl).pathname);
              } catch {
                pathIsM3u8 = /\.m3u8$/i.test(String(streamResp.url || absStreamUrl).split(/[?#]/, 1)[0]);
              }
              if (isExtM3u) {
                try {
                  const rewritten = rewriteM3u8(streamResp.text, streamResp.url, {
                    proxyPrefix: '/v1/video/hls?sid=debug',
                    allowedHosts: source.allowedHosts,
                    sourceId: source.id,
                    log: logMsg,
                    adFilter: source.adFilter,
                    adFilterEnabled: true,
                  });
                  pushLog(makeLog('play', 'm3u8-check', 'ok',
                    `m3u8 内部分片/密钥域全部在白名单内（去广告剔除 ${rewritten.adStats.removedCount} 片）`, {
                      url: streamResp.url,
                      extractedPreview: truncate(rewritten.text, 600),
                    }));
                } catch (err) {
                  pushLog(makeLog('play', 'm3u8-check', err && err.code === 'HOST_BLOCKED' ? 'blocked' : 'error',
                    `m3u8 内部地址被拦截：${String((err && err.message) || err)}`, {
                      url: streamResp.url,
                      blockedHost: (err && err.blockedHost) || '',
                      allowedHosts: source.allowedHosts,
                    }));
                }
              } else if (pathIsM3u8) {
                pushLog(makeLog('play', 'm3u8-check', 'warn',
                  '上游返回的不是有效 #EXTM3U 清单（可能为防盗链或解析页 HTML）', {
                    url: streamResp.url,
                    statusCode: streamResp.statusCode,
                  }));
              }
            }
          } catch (err) {
            if (!(err && err.alreadyLogged) && err && err.code === 'HOST_BLOCKED' && !logs.some((l) => l.step === 'play' && l.blockedHost === err.blockedHost)) {
              pushLog(makeLog('play', 'stream-whitelist', 'blocked', err.message, {
                url: absStreamUrl,
                blockedHost: err.blockedHost || hostOf(absStreamUrl),
                allowedHosts: source.allowedHosts,
              }));
            }
          }
        }
      }
    }

    // 5. 源自带弹幕（danmaku）
    if (runDanmaku) {
      if (!source.danmaku) {
        pushLog(makeLog('danmaku', 'skip', 'info', '未配置源自带 danmaku 规则'));
      } else {
        const dmCfg = source.danmaku;
        const tpl = typeof dmCfg === 'string' ? dmCfg : (dmCfg.url || '');
        if (!tpl) {
          pushLog(makeLog('danmaku', 'skip', 'warn', 'danmaku.url 为空'));
        } else {
          try {
            const dmUrl = renderUrlTemplate(tpl, {
              baseUrl: source.baseUrl,
              detailId: artifacts.detailId,
              episodeUrl: artifacts.episodeUrl,
              epIndex: String(opts.epIndex || 0),
            });
            const resp = await doFetch('danmaku', 'http', dmUrl, tpl);
            if (typeof dmCfg === 'object' && dmCfg.list) {
              const rows = await evalLogged('danmaku', 'list', dmCfg.list,
                makeCtx({ result: resp.data, detailId: artifacts.detailId, episodeUrl: artifacts.episodeUrl }), { list: true });
              const arr = Array.isArray(rows) ? rows : (rows ? [rows] : []);
              artifacts.danmakuCount = arr.length;
              pushLog(makeLog('danmaku', 'parse', 'ok', `解析到 ${arr.length} 条源弹幕`, {
                count: arr.length,
                extractedPreview: previewJson(arr.slice(0, 3)),
              }));
            } else {
              const parsed = parseDanmakuPayload(resp.text);
              artifacts.danmakuCount = parsed.items.length;
              pushLog(makeLog('danmaku', 'parse', 'ok', `识别格式 ${parsed.format}，共 ${parsed.items.length} 条弹幕`, {
                count: parsed.items.length,
                extractedPreview: previewJson(parsed.items.slice(0, 3)),
              }));
            }
          } catch {
            // logged
          }
        }
      }
    }

    const summary = summarizeLogs(logs);
    const ok = summary.error === 0 && summary.blocked === 0 && !cfChallengeUrl;
    return buildResult(ok, step, source, validation.warnings, blockedHosts, logs, artifacts, summary, {
      cfChallenge: !!cfChallengeUrl,
      challengeUrl: cfChallengeUrl,
      challengeHost: cfChallengeHost,
    });
  }

  async function extractCardsLogged(stepName, source, ruleSet, bodyData, ctxVars, evalLogged) {
    const ctx = {
      result: bodyData,
      baseUrl: source.baseUrl,
      allowedHosts: source.allowedHosts,
      sourceId: source.id,
      headers: source.headers,
      key: ctxVars.key || '',
      page: ctxVars.page != null ? ctxVars.page : 1,
      categoryId: ctxVars.categoryId != null ? ctxVars.categoryId : '',
      detailId: '',
      episodeUrl: '',
    };
    const rawList = await evalLogged(stepName, 'list', ruleSet.list, ctx, { list: true });
    const rows = Array.isArray(rawList) ? rawList : (rawList ? [rawList] : []);
    const out = [];
    for (const row of rows) {
      const rCtx = { ...ctx, result: row };
      const name = toStr(await evalLogged(stepName, 'name', ruleSet.name, rCtx));
      const detailId = toStr(await evalLogged(stepName, 'detailId', ruleSet.detailId, rCtx));
      if (!name && !detailId) continue;
      const coverRaw = toStr(await evalLogged(stepName, 'cover', ruleSet.cover, rCtx));
      const remark = toStr(await evalLogged(stepName, 'remark', ruleSet.remark, rCtx));
      out.push({
        detailId: detailId || name,
        name: name || detailId,
        cover: coverRaw ? resolveUrl(coverRaw, source.baseUrl) : '',
        remark,
      });
    }
    return out;
  }

  function close() {
    if (ownsRunner) {
      try { effectiveRunner.close(); } catch { /* ignore */ }
    }
  }

  return { debugSource, close };
}

function buildResult(ok, step, source, warnings, blockedHosts, logs, artifacts, summary = null, extra = {}) {
  return {
    ok,
    step,
    source,
    errors: [],
    warnings,
    blockedHosts,
    logs,
    summary: summary || summarizeLogs(logs),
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
    rawSnippet: extra.rawSnippet || '',
    extractedPreview: extra.extractedPreview || '',
    count: extra.count !== undefined ? extra.count : null,
    cfChallenge: !!extra.cfChallenge,
    viaWebView: !!extra.viaWebView,
  };
}

function summarizeLogs(logs) {
  const s = { total: logs.length, ok: 0, warn: 0, error: 0, blocked: 0 };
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

function normalizeAdFilter(raw) {
  if (!raw || typeof raw !== 'object') return { discontinuity: true, patterns: [] };
  return {
    discontinuity: raw.discontinuity !== false,
    patterns: Array.isArray(raw.patterns) ? raw.patterns.map(String) : [],
  };
}

function normalizeLinesAndEpisodes(rawLines, rawEpisodes, baseUrl) {
  let lines = [];
  if (Array.isArray(rawLines)) lines = rawLines.map((x) => String(x || '').trim()).filter(Boolean);
  else if (typeof rawLines === 'string' && rawLines.trim()) lines = [rawLines.trim()];

  let groups = [];
  if (Array.isArray(rawEpisodes)) {
    groups = (rawEpisodes.length && Array.isArray(rawEpisodes[0])) ? rawEpisodes : [rawEpisodes];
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
        if (epUrl) list.push({ name: epName, url: normalizeEpUrl(epUrl, baseUrl) });
      } else if (typeof ep === 'object') {
        const epUrl = String(ep.url || '').trim();
        if (!epUrl) continue;
        const epName = String(ep.name || ep.title || `第${i + 1}集`).trim();
        list.push({ name: epName, url: normalizeEpUrl(epUrl, baseUrl) });
      }
    }
    return list;
  });

  if (!lines.length) {
    lines = normalizedGroups.map((_, i) => (normalizedGroups.length === 1 ? '默认线路' : `线路 ${i + 1}`));
  }
  while (lines.length < normalizedGroups.length) lines.push(`线路 ${lines.length + 1}`);
  return { lines, episodes: normalizedGroups };
}

function normalizeEpUrl(rawUrl, baseUrl) {
  if (/^https?:\/\//i.test(rawUrl) || rawUrl.startsWith('//') || rawUrl.startsWith('/')) {
    return resolveUrl(rawUrl, baseUrl);
  }
  return rawUrl;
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
