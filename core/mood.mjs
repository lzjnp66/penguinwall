/* M29 · Pass 1：先「听懂」这首歌，再让 Pass 2 去「画」（v1 §6.6，行 712–776）。
 *
 * 这一份只做情绪画像：歌词（+ M22 分析缓存里的真音频摘要）-> 一份 JSON
 *   {label, valence, arousal, palette[3], sections[{name,start,end,intensity}], motifs[]}
 * 校验不合格（坏 JSON / 缺字段 / 取值越界 / 段落不单调）或上游出错，一律**直接退启发式**，
 * 不重试烧 token（v1 §6.6 第 2 步），日志原文 `mood: fallback heuristic`。
 *
 * 没有音频数据时由 Pass 1 按歌词估，提示词要求「写明依据」（basis 字段）；启发式同样
 * 写明依据。有音频时摘要只从 M22 分析缓存取真值（audioSummaryOf），没就绪不编数字。
 *
 * Pass 2 带画像写渲染器属 C2；本轮（C1）画像只进库条目：可显示、可手改、可重新分析。
 * ini llm_mood_pass 由内核读：=0 时生成回单段（M24 行为），根本不会走到这里。
 *
 * 零 npm 依赖；复用 llm.mjs 已导出的地址归一化 / 歌词文本 / 音频摘要。
 *
 * 诊断日志（2026-11-23 前置缺陷修复起）：每次 Pass 1 有响应都落
 *   `mood: pass1 diag finish=<finish_reason> contentChars=N reasoningChars=N usage=<JSON>`
 *   `mood: pass1 raw(Nch): <脱敏+截断的原始 content（头700+尾500，换行转义）>`
 * 用来定性失败是「JSON 截断 / reasoning 混入 / 格式不符 / 校验过严」；key 绝不进日志。
 *
 * 配色分离提示词（2026-11-23，M29 收尾第二步）：上轮真 Pass 1 两首（燃/怅）都选
 * 「深蓝主色 + 暖金强调」，palette 色相差 [0]0.5°/[1]7.9°/[2]179.6°，主色差远小于
 * v1 §6.6 的 60° 判据。修法是改提示词让配色真正区分情绪（MOOD_SYSTEM 加「配色分离」
 * 硬约束：主色色相按 arousal/valence 落情绪区、强调色与主色环形差 ≥90°、basis 写明
 * 主色色相度数），**判据 ≥60° 一字不动**；示例 JSON 同步换成合规的暖主色样例。
 * 启发式 LABEL_PALETTES 不改（回落路径，其 palette[1] 分离本就过 B5b 判据）。
 */

import { endpointOf, lyricText, audioSummaryOf, NO_AUDIO_SUMMARY, transportJson } from './llm.mjs';

/**
 * Pass 1 只要一份小 JSON。v1 §6.6 原估 max_tokens=600（约为写脚本那次的 5–10%），
 * 2026-11-23 真网关实测定性后提到 2000。证据 → 结论 → 修法：
 * - 证据（qwen3.8-flash @ magpie 网关，诊断日志 mood: pass1 diag/raw，tests/m29/pass1-diag.mjs）：
 *   燃 wy:347230：finish=length，content 1236 字符在 motifs[1].visual 处截断，
 *     usage completion=2189 = reasoning 1587 + 正文 602；
 *   悲 wy:65538：finish=length，content 1181 字符在 avoid[3] 处截断，
 *     usage completion=2333 = reasoning 1731 + 正文 602。
 * - 结论：不是 reasoning 混入 content（reasoning 在 message.reasoning_content 单独给），
 *   不是格式不符（截断前都是合法 JSON），也不是校验器过严——是**正文 JSON 被 max_tokens
 *   截断**：该网关把 max_tokens 记在正文上（reasoning 另计，所以 completion 总数能超 600），
 *   而模型爱写两空格缩进的漂亮 JSON，整首曲的完整画像（6–9 段 + 2–5 母题 + avoid + basis）
 *   要 ~700–900 正文 token，600 差一口气，两首都在 602 正文 token 处戛然而止。
 * - 修法：上限提至 2000（完整画像估算的 ~2–3 倍余量，给更长曲目/更多段落留空间）。
 *   max_tokens 是上限不是消耗：实际 completion 仍 ~2200（大头是本来就有的 reasoning），
 *   不多烧 token；提示词仍要求 JSON 紧凑。不动 reasoning 参数（边车不发它，上游虽支持
 *   reasoning 档位但没有证据表明降档必要——截断与 reasoning 无关）；不换模型（现有模型
 *   的画像质量本身合格，燃=燃/悲=怅 判断都对）；不放宽 v1 字段约束（校验器没毛病）。
 *
 * 2026-11-24 收尾第四步再提 2000 → 8000。**上面那条「该网关把 max_tokens 记在正文上」
 * 只对 qwen 那条上游成立，不能跨上游搬运**（HANDOFF §4.5 第 17 条）：
 * - 证据（bailian-token-plan/deepseek-v4.1-flash-1017 @ 同一 magpie 网关，tests/m29/out/step4-*）：
 *   燃 Pass 1 HTTP 502 空回复；悲 finish=length，usage reasoning 1846 + 正文 154 = 2000。
 *   网关原话：the whole output spent on reasoning (the request's limit was 16000 tokens…)。
 * - 结论：**这条上游把 max_tokens 记在 reasoning + 正文合计上**，思考先吃额度，
 *   2000 档留给正文的不足 200 token，画像 JSON 必然写不完。
 * - 修法：提到 8000（画像正文 ~700–900 token，其余留给该上游的 reasoning 开销）。
 *   max_tokens 是上限不是消耗，对按正文计费的上游不多烧 token。
 */
export const MOOD_MAX_TOKENS = 8000;

/** 情绪 → 默认三色（v1 §6.6 对照表的「下限提示」：冷郁/单色/暖粉/灰蓝琥珀/冷底亮橙/对撞色）。 */
export const LABEL_PALETTES = {
  '悲': ['#2b3a4a', '#6fa8b8', '#c9d6da'],
  '静': ['#3a3f44', '#a8b0b8', '#e8d9c0'],
  '甜': ['#5a3a44', '#f5a8c0', '#ffe8d0'],
  '怅': ['#3a4a5a', '#8a9ab0', '#d0a860'],
  '燃': ['#0b1d3a', '#ff7a1a', '#ffd166'],
  '躁': ['#1a0a2a', '#ff3a6a', '#3affd1'],
};

/** #rgb / #rrggbb -> 小写 #rrggbb；别的一律 null（palette 色值合法性门）。 */
export function normalizeHexColor(raw) {
  const text = String(raw === undefined || raw === null ? '' : raw).trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(text)) return text;
  if (/^#[0-9a-f]{3}$/.test(text)) {
    return '#' + text[1] + text[1] + text[2] + text[2] + text[3] + text[3];
  }
  return null;
}

/**
 * 画像校验 + 归一化（v1 §6.6：JSON 能解析、label/palette(3 色)/sections 齐、数值 0–1、
 * start<end；本轮再加：sections 时间单调不重叠、intensity 有界、motifs 非空）。
 * 兼容 v1 原文的别名 sections[].from/to/label -> start/end/name；motifs 收字符串或
 * {keyword,visual}。不合格回 null——调用方直接退启发式，不重试。
 */
export function validateMood(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  const label = typeof raw.label === 'string' ? raw.label.trim() : '';
  if (!label || label.length > 40) return null;

  const valence = Number(raw.valence);
  const arousal = Number(raw.arousal);
  if (!Number.isFinite(valence) || valence < 0 || valence > 1) return null;
  if (!Number.isFinite(arousal) || arousal < 0 || arousal > 1) return null;

  if (!Array.isArray(raw.palette) || raw.palette.length !== 3) return null;
  const palette = raw.palette.map(normalizeHexColor);
  if (palette.some((color) => !color)) return null;

  if (!Array.isArray(raw.sections) || raw.sections.length === 0 || raw.sections.length > 24) return null;
  const sections = [];
  for (const item of raw.sections) {
    if (!item || typeof item !== 'object') return null;
    const name = String(item.name !== undefined ? item.name : (item.label || '')).trim();
    const start = Number(item.start !== undefined ? item.start : item.from);
    const end = Number(item.end !== undefined ? item.end : item.to);
    const intensity = Number(item.intensity);
    if (!name || name.length > 40) return null;
    if (!Number.isFinite(start) || start < 0) return null;
    if (!Number.isFinite(end) || end <= start) return null;
    if (!Number.isFinite(intensity) || intensity < 0 || intensity > 1) return null;
    sections.push({ name, start, end, intensity });
  }
  sections.sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 1; i < sections.length; i++) {
    if (sections[i].start < sections[i - 1].end) return null;   // 时间单调：相邻不重叠（相接可以）
  }

  if (!Array.isArray(raw.motifs) || raw.motifs.length === 0 || raw.motifs.length > 12) return null;
  const motifs = [];
  for (const item of raw.motifs) {
    const keyword = typeof item === 'string'
      ? item.trim()
      : (item && typeof item === 'object' ? String(item.keyword || '').trim() : '');
    if (!keyword || keyword.length > 60) return null;
    const visual = item && typeof item === 'object' ? String(item.visual || '').trim() : '';
    motifs.push({ keyword, visual: visual.slice(0, 200) });
  }

  const mood = { label, valence, arousal, palette, sections, motifs };
  if (typeof raw.labelEn === 'string' && raw.labelEn.trim()) mood.labelEn = raw.labelEn.trim().slice(0, 40);
  const bpm = Number(raw.bpm);
  if (Number.isFinite(bpm) && bpm >= 0) mood.bpm = Math.round(bpm);
  if (Array.isArray(raw.avoid)) {
    const avoid = raw.avoid.filter((a) => typeof a === 'string' && a.trim()).map((a) => a.trim().slice(0, 80)).slice(0, 8);
    if (avoid.length) mood.avoid = avoid;
  }
  if (typeof raw.basis === 'string' && raw.basis.trim()) mood.basis = raw.basis.trim().slice(0, 600);
  if (typeof raw.source === 'string' && raw.source.trim()) mood.source = raw.source.trim().slice(0, 20);
  return mood;
}

/** 模型输出 -> JSON 对象：去围栏、找第一个配平的 {…}（字符串感知），解析失败回 null。 */
export function parseMoodJson(text) {
  let code = String(text || '').replace(/^\uFEFF/, '').trim();
  const fenced = code.match(/```[a-zA-Z0-9]*[ \t]*\r?\n([\s\S]*?)```/);
  if (fenced) code = fenced[1].trim();
  else code = code.replace(/^```[a-zA-Z0-9]*[ \t]*\r?\n?/, '').replace(/```$/, '').trim();
  const start = code.indexOf('{');
  if (start < 0) return null;
  let depth = 0, inString = false, escaped = false;
  for (let i = start; i < code.length; i++) {
    const ch = code[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (ch === '\\') escaped = true;
      else if (ch === '"') inString = false;
      continue;
    }
    if (ch === '"') inString = true;
    else if (ch === '{') depth++;
    else if (ch === '}') {
      depth--;
      if (depth === 0) {
        try { return JSON.parse(code.slice(start, i + 1)); }
        catch (error) { return null; }
      }
    }
  }
  return null;
}

// ---------------------------------------------------------------- 启发式（Pass 1 的回落，不烧 token）

/** 情绪关键词表（启发式用；命中即计入依据，绝不假装听见节拍）。 */
const WARM_WORDS = ['阳光', '微笑', '甜', '爱', '拥抱', '花开', '暖', '晴', '希望', '梦想', '自由', '飞翔', '海阔天空', '幸福', '笑'];
const COLD_WORDS = ['泪', '哭', '心碎', '孤独', '冷', '夜', '雨', '离别', '再见', '思念', '伤', '痛', '黑', '遗憾', '忘'];
const HIGH_WORDS = ['奔跑', '燃烧', '燃', '冲', '爆发', '疯狂', '呐喊', '飞', '战', '快', '热血', '咆哮'];
const LOW_WORDS = ['慢', '轻', '静', '睡', '梦', '安静', '呼吸', '飘', '沉', '缓缓'];
const MOTIF_VISUALS = [
  ['雨', '下落粒子 + 细密斜线'],
  ['泪', '缓慢下沉的光点'],
  ['奔跑', '横向速度线'],
  ['飞', '横向速度线 + 云层推进'],
  ['海', '云层推进 + 横向波光'],
  ['天空', '云层推进'],
  ['夜', '稀疏星点 + 大面积留白'],
  ['风', '飘忽的细尘'],
  ['花', '向上飘的暖色微粒'],
  ['阳光', '呼吸级暖光晕'],
  ['梦', '正弦呼吸 + 逐字淡入'],
  ['自由', '横向速度线 + 开阔留白'],
];

const clamp01 = (n) => Math.min(1, Math.max(0, n));
const round2 = (n) => Math.round(n * 100) / 100;

/** 明暗/唤醒 -> 六个情绪词之一（启发式决策，v1 对照表只给方向）。 */
export function labelOf(valence, arousal) {
  if (arousal >= 0.65) return valence >= 0.5 ? '燃' : '躁';
  if (arousal <= 0.35) return valence >= 0.5 ? '甜' : '悲';
  return valence >= 0.5 ? '静' : '怅';
}

/** M22 分析行（GET /v1/audio/analysis 形状）-> 启发式要的特征。没就绪回 null。 */
export function featuresFromAnalysis(analysis) {
  if (!analysis || analysis.ready !== true || !analysis.data
      || !(analysis.fps > 0) || !(analysis.frames > 0)) return null;
  const bytes = Buffer.from(String(analysis.data), 'base64');
  const frames = Math.min(Math.floor(analysis.frames), Math.floor(bytes.length / 10));
  if (frames <= 0) return null;
  const fps = analysis.fps;
  const durationSec = frames / fps;

  let energySum = 0, beats = 0;
  const bandSums = [0, 0, 0, 0, 0, 0, 0, 0];
  for (let j = 0; j < frames; j++) {
    energySum += bytes[j * 10 + 8];
    if (bytes[j * 10 + 9]) beats++;
    for (let b = 0; b < 8; b++) bandSums[b] += bytes[j * 10 + b];
  }
  const bandTotal = bandSums.reduce((a, b) => a + b, 0);
  // 亮度照 v1 §6.6：8 段里高频 3 段的能量占比。
  const brightness = bandTotal > 0 ? (bandSums[5] + bandSums[6] + bandSums[7]) / bandTotal : 0;

  // 约 4s 一窗的能量段落（与 audioSummaryOf 同一粗分口径）。
  const step = Math.max(1, Math.floor(frames / Math.min(100, Math.max(1, Math.round(durationSec * 2)))));
  const envelope = [];
  for (let i = 0; i < frames; i += step) {
    let sum = 0, n = 0;
    for (let j = i; j < Math.min(i + step, frames); j++) { sum += bytes[j * 10 + 8]; n++; }
    envelope.push(sum / n);
  }
  const secPerPoint = step / fps;
  const windowPoints = Math.max(1, Math.round(4 / secPerPoint));
  const peak = envelope.reduce((a, b) => Math.max(a, b), 0);
  const windows = [];
  for (let i = 0; i < envelope.length; i += windowPoints) {
    const slice = envelope.slice(i, i + windowPoints);
    const avg = slice.reduce((a, b) => a + b, 0) / slice.length;
    const name = peak <= 0 ? '安静' : (avg < peak * 0.3 ? '安静' : (avg >= peak * 0.7 ? '副歌' : '主歌'));
    const start = i * secPerPoint;
    const end = Math.min(durationSec, (i + slice.length) * secPerPoint);
    const last = windows[windows.length - 1];
    if (last && last.name === name) { last.end = end; last.sum += avg * slice.length; last.n += slice.length; }
    else windows.push({ name, start, end, sum: avg * slice.length, n: slice.length });
  }
  if (windows.length > 1 && windows[windows.length - 1].name === '安静') {
    windows[windows.length - 1].name = '尾奏';
  }
  return {
    bpm: Number(analysis.bpm) || 0,
    meanEnergy: energySum / frames,
    brightness,
    beatPerMin: durationSec > 0 ? beats / durationSec * 60 : 0,
    durationSec,
    peak,
    windows: windows.slice(0, 24),
  };
}

/** 歌词 -> 关键词命中与母题（启发式的「曲意」来源；没词就落到歌名/通用母题）。 */
function motifsFromLyrics(song, lyrics) {
  const lines = (lyrics && Array.isArray(lyrics.lines)) ? lyrics.lines : [];
  const text = lines.map((l) => String((l && l.text) || '')).join('\n');
  const motifs = [];
  for (const [word, visual] of MOTIF_VISUALS) {
    let count = 0, at = text.indexOf(word);
    while (at >= 0 && count < 99) { count++; at = text.indexOf(word, at + word.length); }
    if (count > 0) motifs.push({ keyword: word, visual, count });
  }
  motifs.sort((a, b) => b.count - a.count);
  const picked = motifs.slice(0, 3).map((m) => ({ keyword: m.keyword, visual: m.visual }));
  if (!picked.length) {
    const title = String((song && song.name) || '').trim();
    if (title) picked.push({ keyword: title.slice(0, 60), visual: '逐字淡入 + 随词时间的轻脉冲' });
    else picked.push({ keyword: '歌词', visual: '逐字淡入 + 呼吸级缩放' });
  }
  return { motifs: picked, hits: motifs };
}

/** 歌词行间隔 > 2.5s 视为段落断开（v1 §6.6 第 1 步的切段口径）。 */
export function sectionsFromLyrics(lyrics, durationSec) {
  const lines = (lyrics && Array.isArray(lyrics.lines)) ? lyrics.lines.filter((l) => l && Number.isFinite(Number(l.start))) : [];
  if (!lines.length) {
    const end = Number(durationSec) > 0 ? Number(durationSec) : 180;
    return [{ name: '全曲', start: 0, end, intensity: 0.5 }];
  }
  const groups = [];
  let current = [lines[0]];
  for (let i = 1; i < lines.length; i++) {
    const prevEnd = Number(lines[i - 1].end) || Number(lines[i - 1].start);
    if (Number(lines[i].start) - prevEnd > 2.5) { groups.push(current); current = [lines[i]]; }
    else current.push(lines[i]);
  }
  groups.push(current);
  const densities = groups.map((g) => {
    const start = Number(g[0].start);
    const end = Math.max(Number(g[g.length - 1].end) || Number(g[g.length - 1].start), start + 1);
    return g.length / (end - start);
  });
  const maxDensity = densities.reduce((a, b) => Math.max(a, b), 0) || 1;
  return groups.slice(0, 24).map((g, i) => {
    const start = Number(g[0].start);
    const end = Math.max(Number(g[g.length - 1].end) || Number(g[g.length - 1].start), start + 0.5);
    return {
      name: '段' + (i + 1),
      start: round2(start),
      end: round2(end),
      intensity: round2(clamp01(0.35 + 0.45 * (densities[i] / maxDensity))),
    };
  });
}

/**
 * 启发式画像（v1 §6.6：BPM/能量算 arousal、默认三色；没音频按歌词估并写明依据）。
 * 有真分析就用真数字（亮度=高频 3 段占比）；没有就明说「这次没有音频数据」。
 */
export function heuristicMood({ song, lyrics, analysis } = {}) {
  const features = featuresFromAnalysis(analysis);
  const { motifs, hits } = motifsFromLyrics(song, lyrics);
  const lines = (lyrics && Array.isArray(lyrics.lines)) ? lyrics.lines : [];

  let valence, arousal, sections, basis;
  if (features) {
    // arousal ≈ BPM + 能量 + 节拍密度；valence ≈ 亮度（高频占比）。bpm=0 是没测出，取中性不猜慢歌。
    const bpmNorm = features.bpm > 0 ? clamp01(features.bpm / 160) : 0.5;
    const energyNorm = clamp01(features.meanEnergy / 200);
    const densityNorm = clamp01(features.beatPerMin / 180);
    arousal = round2(clamp01(0.4 * bpmNorm + 0.4 * energyNorm + 0.2 * densityNorm));
    valence = round2(clamp01(0.2 + 0.8 * features.brightness));
    sections = features.windows.map((w) => ({
      name: w.name,
      start: round2(w.start),
      end: round2(Math.max(w.end, w.start + 0.5)),
      intensity: round2(features.peak > 0 ? clamp01((w.sum / w.n) / features.peak) : 0.5),
    }));
    // 相邻窗合并后仍可能相接不重叠；把强度钳进 [0.1,1]，尾奏淡出。
    sections = sections.map((s, i) => ({
      ...s,
      intensity: round2(Math.min(1, Math.max(0.1, s.intensity))),
      ...(i === sections.length - 1 && s.name === '尾奏' ? { intensity: Math.min(s.intensity, 0.25) } : {}),
    }));
    basis = '启发式（无模型参与）：真音频摘要 BPM≈' + features.bpm + '（0=没测出）、能量均值 '
      + features.meanEnergy.toFixed(1) + '(0–255)、亮度 ' + features.brightness.toFixed(3)
      + '（高频 3 段占比）、节拍密度 ' + features.beatPerMin.toFixed(0) + ' 拍/分 → arousal=' + arousal
      + '、valence=' + valence + '；段落按 4s 能量窗粗分，母题取自歌词关键词。';
  } else {
    const text = lines.map((l) => String((l && l.text) || '')).join('\n');
    const countHits = (words) => words.reduce((sum, w) => {
      let n = 0, at = text.indexOf(w);
      while (at >= 0 && n < 99) { n++; at = text.indexOf(w, at + w.length); }
      return sum + n;
    }, 0);
    const warm = countHits(WARM_WORDS), cold = countHits(COLD_WORDS);
    const high = countHits(HIGH_WORDS), low = countHits(LOW_WORDS);
    valence = round2(Math.min(0.95, Math.max(0.05, 0.5 + 0.08 * (warm - cold))));
    arousal = round2(Math.min(0.95, Math.max(0.05, 0.5 + 0.1 * (high - low))));
    let densityNote = '';
    if (lines.length >= 2) {
      const span = (Number(lines[lines.length - 1].end) || Number(lines[lines.length - 1].start)) - Number(lines[0].start);
      if (span > 0) {
        const perMin = lines.length / (span / 60);
        if (perMin > 30) { arousal = round2(clamp01(arousal + 0.08)); densityNote = '；行密度 ' + perMin.toFixed(0) + ' 行/分（偏密，唤醒 +0.08）'; }
        else if (perMin < 10) { arousal = round2(clamp01(arousal - 0.08)); densityNote = '；行密度 ' + perMin.toFixed(0) + ' 行/分（偏疏，唤醒 −0.08）'; }
        else densityNote = '；行密度 ' + perMin.toFixed(0) + ' 行/分';
      }
    }
    const durationSec = Number(song && song.durationMs) > 0 ? Number(song.durationMs) / 1000 : 0;
    sections = sectionsFromLyrics(lyrics, durationSec);
    const hitWords = hits.slice(0, 4).map((m) => '「' + m.keyword + '」×' + m.count).join('、');
    basis = '启发式（无模型参与）：这次没有音频数据，按歌词估——'
      + (hitWords ? '关键词命中 ' + hitWords : '未命中情绪关键词，明暗/唤醒取中性 0.5 附近')
      + ' → valence=' + valence + '、arousal=' + arousal + densityNote
      + '；段落按行间隔 >2.5s 切（' + sections.length + ' 段），强度按行密度相对值。';
  }

  const label = labelOf(valence, arousal);
  const mood = {
    label,
    valence,
    arousal,
    palette: LABEL_PALETTES[label].slice(),
    sections,
    motifs,
    basis,
    source: 'heuristic',
  };
  if (features && features.bpm > 0) mood.bpm = features.bpm;
  return validateMood(mood) || mood;
}

// ---------------------------------------------------------------- Pass 1 提示词

const MOOD_SYSTEM = `你是「企鹅壁纸」的情绪分析师。读一首歌的歌词与（可选的）音频摘要，只输出一份情绪画像 JSON：不写代码、不解释、不要 markdown 围栏。

字段与取值（硬约束）：
{"label":"一个中文情绪词（悲/静/甜/怅/燃/躁 之一，也可自拟）","labelEn":"英文对应词","valence":0.48,"arousal":0.72,"bpm":120,"palette":["#ff7a1a","#1f6f8f","#f2f7ff"],"sections":[{"name":"主歌","start":0,"end":42,"intensity":0.35}],"motifs":[{"keyword":"歌词里的词","visual":"对应的视觉母题"}],"avoid":["俗套做法"],"basis":"判断依据（含主色色相与情绪区）"}
- valence=明暗倾向（0 冷郁，1 暖亮），arousal=唤醒度（0 平静，1 激烈），都必须是 0–1 的数字。
- palette 恰好 3 个 #rrggbb 色值：palette[0]=主色、palette[1]=强调色、palette[2]=点缀，禁止彩虹渐变。
- 配色分离（硬约束：色相由情绪决定，不许凭个人审美把每首歌都配成同一个样子）：
  - 主色 palette[0] 的色相 H（HSV 色相，0–360°）必须落在情绪区：arousal≥0.6 → 暖区 H∈[0,60]（红/橙/金）且饱和度 S≥0.55；arousal≤0.4 → 冷区 H∈[180,270]（青/蓝/蓝紫）且 S≤0.60；0.4<arousal<0.6 → valence≥0.5 用暖粉区 H∈[300,360]，valence<0.5 用灰绿区 H∈[90,180]。
  - 强调色 palette[1] 与主色的色相差（环形差 min(|ΔH|,360−|ΔH|)）≥90°，形成冷暖对撞；点缀 palette[2] 用近白或近黑（S≤0.15）。
  - 「深蓝底 + 暖金强调」不是万能模板：高唤起（arousal≥0.6）的歌主色必须是暖色，深蓝只能当强调色；低唤起（arousal≤0.4）的歌主色必须是冷色，暖金只能当强调色。这样不同情绪的歌主色色相自然拉开 ≥60°。
  - basis 里写明主色色相度数与所在情绪区（例：「主色 H=28° 暖区，arousal 0.72≥0.6」）。
- sections 按时间顺序覆盖全曲（单位秒）：start<end、相邻不重叠、intensity 0–1（副歌最高、主歌收敛、尾奏淡出）。
- motifs 1–6 个：keyword 必须来自歌词或歌名，visual 写怎么画（雨→下落粒子、奔跑→横向速度线、转身→画面左推）。
- 有音频摘要时：BPM/能量/亮度一律用摘要里的真值，不许编数字。
- 没有音频数据时：只按歌词判断 valence/arousal，并在 basis 里写明依据（命中哪些词、为什么这么估）；不许假装有节拍数据，bpm 字段省略。
- basis 必填：一两句话说清判断依据（有音频写用了哪些真值，没音频写按歌词怎么估）。
- 整个画像 JSON 不超过 1500 token，尽量紧凑（色值数组写一行），只输出 JSON 本身。`;

/** 行间隔 >2.5s 的粗切段提示（给模型「段落表」而不是平铺 120 行，v1 §6.6 第 1 步）。 */
function sectionHint(lyrics) {
  const lines = (lyrics && Array.isArray(lyrics.lines)) ? lyrics.lines : [];
  if (lines.length < 2) return '';
  const parts = [];
  let start = Number(lines[0].start) || 0;
  let prevEnd = Number(lines[0].end) || start;
  for (let i = 1; i < lines.length; i++) {
    const s = Number(lines[i].start) || 0;
    if (s - prevEnd > 2.5) {
      parts.push(start.toFixed(0) + '–' + prevEnd.toFixed(0) + 's');
      start = s;
    }
    prevEnd = Number(lines[i].end) || s;
  }
  parts.push(start.toFixed(0) + '–' + prevEnd.toFixed(0) + 's');
  return parts.slice(0, 24).join(' / ');
}

/** Pass 1 的两条 message（导出给单测核对提示词，不必连网）。 */
export function buildMoodMessages({ song, lyrics, summary, hasAudio, durationMs }) {
  const meta = [];
  if (song && (song.name || song.singer)) meta.push('歌：' + [song.name, song.singer].filter(Boolean).join(' - '));
  if (song && song.album) meta.push('专辑：' + song.album);
  const seconds = Number(durationMs) > 0 ? Number(durationMs) / 1000
    : (song && Number(song.durationMs) > 0 ? Number(song.durationMs) / 1000 : 0);
  if (seconds > 0) meta.push('时长≈' + seconds.toFixed(0) + 's（决定配几个起伏）');
  const hint = sectionHint(lyrics);
  const user = [
    meta.join('\n') || '歌：（未命名）',
    '',
    '歌词文档（lyra.lyric.v1，时间是秒）：',
    lyricText(lyrics) || '（这首歌没有歌词文档：按歌名与常识估，basis 里写明）',
    ...(hint ? ['', '段落提示（按行间隔 >2.5s 粗切，仅供参考）：' + hint] : []),
    '',
    '音频摘要：',
    hasAudio && summary ? summary : NO_AUDIO_SUMMARY,
    '',
    '现在输出这份情绪画像 JSON。只输出 JSON 本身。',
  ].join('\n');
  return [
    { role: 'system', content: MOOD_SYSTEM },
    { role: 'user', content: user },
  ];
}

// ---------------------------------------------------------------- Pass 1 调用

function contentText(message) {
  if (!message) return '';
  const content = message.content !== undefined ? message.content : message.text;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((p) => (typeof p === 'string' ? p : (p && p.text) || '')).join('');
  return '';
}

function snippet(text) {
  const flat = String(text || '').replace(/\s+/g, ' ').trim();
  return flat.length > 200 ? flat.slice(0, 200) + '…' : (flat || '（空）');
}

/**
 * M29 前置缺陷诊断（2026-11-23）：Pass 1 的原始响应落日志，用来定性「JSON 被截断 /
 * reasoning 文本混入 / 格式不符 / 校验器过严」。此前失败只有一句「画像 JSON 不合格」，
 * 原始输出没落盘，根因只能猜。规则：
 * - 脱敏：key 只出现在请求头，响应体理论上没有它；保险起见见到 key 原文一律换 [redacted]。
 * - 截断：保头 700 + 尾 500 字符（中段标省略量）——头看格式/混入，尾看是否戛然而止。
 * - 换行转义成 \n 保持单行（边车日志按行收集，多行会被拆散）。
 */
function rawForLog(raw, key) {
  let text = String(raw || '');
  if (key) text = text.split(key).join('[redacted]');
  const head = 700, tail = 500;
  if (text.length > head + tail) {
    text = text.slice(0, head) + '…[中段省略 ' + (text.length - head - tail) + ' 字符]…' + text.slice(-tail);
  }
  return text.replace(/\\/g, '\\\\').replace(/\r/g, '\\r').replace(/\n/g, '\\n');
}

/** usage 紧凑落日志（含 completion_tokens_details.reasoning_tokens，若上游给）。 */
function usageForLog(usage) {
  if (!usage || typeof usage !== 'object') return 'none';
  try { return JSON.stringify(usage); } catch (error) { return 'unserializable'; }
}

function clampInt(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number) || number === 0) return fallback;
  return Math.min(max, Math.max(min, Math.round(number)));
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

/**
 * Pass 1 调用器。任何失败（连不上 / HTTP 错 / 200 包错误 / 坏 JSON / 校验不合格）都
 * **只发一次请求**然后退启发式——不重试、不换模型（v1 §6.6：不重试烧 token）。
 * key 只在请求头里出现一次，绝不进日志。
 */
export function createMood({ log, audio = null }) {
  async function analyse(request) {
    const key = String((request && (request.key || request.apiKey)) || '').trim();
    const keyRequired = !(request && request.keyRequired === false);
    if (!key && keyRequired) throw new Error('没有 API Key（面板：歌词 → AI 写动画 → 密钥）');
    const model = String((request && request.model) || '').trim();
    if (!model) throw new Error('没有填模型名（面板：歌词 → AI 写动画 → 模型）');
    const endpoint = endpointOf(request && request.base);

    const song = (request && request.song) || {};
    const lyrics = (request && request.lyrics) || null;
    let rawAnalysis = null;
    if (audio && request && request.trackKey) {
      try { rawAnalysis = audio.analysis(String(request.trackKey)); }
      catch (error) { rawAnalysis = null; }
    }
    const summary = audioSummaryOf(rawAnalysis);
    const messages = buildMoodMessages({
      song, lyrics, summary,
      hasAudio: summary !== null,
      durationMs: request && request.durationMs,
    });
    const timeoutMs = clampInt(request && request.timeoutMs, 5000, 600000, 300000);
    const maxTokens = clampInt(request && request.maxTokens, 512, MOOD_MAX_TOKENS, MOOD_MAX_TOKENS);
    const started = Date.now();

    const fallback = (reason) => {
      if (log) log('mood: pass1 failed: ' + snippet(reason));
      const mood = heuristicMood({ song, lyrics, analysis: rawAnalysis });
      if (log) log('mood: fallback heuristic');
      return {
        ok: true, mood, source: 'heuristic', fallback: true,
        reason: snippet(reason), model, usage: null,
        ms: Date.now() - started, moodAt: Date.now(),
      };
    };

    // H27：Pass 1 也是受 llm_timeout（可达 600s）控制的非流式 chat，与 Pass 2 同走
    // transportJson（node:http/https）——undici 的隐式 300s headersTimeout 不再掺和；
    // 超时错误 name='AbortError'，下面的「超时（…s 没回话）」分类照走，退启发式不重试。
    let response, body;
    try {
      response = await transportJson(endpoint, {
        method: 'POST',
        headers: Object.assign({ 'content-type': 'application/json' }, key ? { authorization: 'Bearer ' + key } : {}),
        body: JSON.stringify({
          model,
          messages,
          stream: false,
          temperature: clampNumber(request && request.temperature, 0, 2, 0.4),
          max_tokens: maxTokens,
        }),
        timeoutMs,
      });
      body = response.body;
    } catch (error) {
      return fallback(error && error.name === 'AbortError'
        ? '超时（' + (timeoutMs / 1000).toFixed(0) + 's 没回话）'
        : ((error && (error.cause && error.cause.message)) || (error && error.message) || error));
    }

    if (!response.ok) return fallback('HTTP ' + response.status + '：' + snippet(body));
    let json;
    try { json = JSON.parse(body); }
    catch (error) { return fallback('接口回来的不是 JSON：' + snippet(body)); }
    if (json && json.error) return fallback('接口报错：' + snippet(body));
    const choice = json && Array.isArray(json.choices) ? json.choices[0] : null;
    const raw = contentText(choice && (choice.message || choice));
    const usage = (json && json.usage) || null;
    const finish = (choice && choice.finish_reason) || '?';
    // 诊断日志（每次有响应都落，成功/失败 alike）：finish_reason + usage + 原始 content
    // 脱敏截断原文。reasoning 模型（qwen3.8-flash 这类）把思考放 message.reasoning_content，
    // 不占 content——只记长度，不落原文（可能很长，且诊断只需要知道它吃了多少 token）。
    const reasoningText = String((choice && choice.message
      && (choice.message.reasoning_content || choice.message.reasoning)) || '');
    if (log) {
      log('mood: pass1 diag finish=' + finish + ' contentChars=' + raw.length
        + ' reasoningChars=' + reasoningText.length + ' usage=' + usageForLog(usage));
      log('mood: pass1 raw(' + raw.length + 'ch): ' + (rawForLog(raw, key) || '（空）'));
    }
    if (!raw.trim()) return fallback('模型没有返回内容（finish_reason=' + finish + '）');
    const parsed = parseMoodJson(raw);
    if (!parsed) return fallback('画像 JSON 不合格（解析不出配平 JSON：截断或混入非 JSON 文本）');
    const mood = validateMood(parsed);
    if (!mood) return fallback('画像 JSON 不合格（缺字段或取值越界）');

    if (log) {
      log('mood: pass1 ' + model + ' -> ' + mood.label
        + (usage ? ' tokens=' + (usage.prompt_tokens || '?') + '/' + (usage.completion_tokens || '?') : '')
        + ' finish=' + finish);
    }
    return {
      ok: true, mood, source: 'pass1', fallback: false,
      model: (json && json.model) || model, usage,
      ms: Date.now() - started, moodAt: Date.now(),
    };
  }

  return { analyse };
}