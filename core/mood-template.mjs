/* §13.10 情绪画像驱动的参数化歌词渲染器模板（零 LLM token）。
 *
 * 复用现有情绪画像（缓存/手改/Pass 1）或仅凭歌词+M22 离线音频分析跑 heuristicMood，
 * 直接在本地拼出一份完整可用的 `penguin.lyric/1` 渲染器，消耗 0 个大模型 token。
 *
 * 遵守全部硬契约与体验规范：
 * - `penguin.lyric/1` 四标记齐全 + `window.penguinLyric` + 每秒 `penguin-ack`；
 * - M34 动效无障碍两条轴（`motion` + `prefers-reduced-motion`）；
 * - M22 四档音频降级（`bands` / `beat` / `words` / `static`）+ `audioPending` 清零；
 * - M37 逐字门禁：`doc.source.wordByWord === false` 时整行点亮淡入，不做半行扫光；
 * - M39 空闲零重绘：暂停且平滑收敛后停止 `requestAnimationFrame`；
 * - §13.9 亮/暗双背景可见度：粒子/线条配暗对比衬底 + ≥2.5px 线宽 + 高不透明度。
 */

import { heuristicMood, validateMood, LABEL_PALETTES } from './mood.mjs';
import { checkScript } from './llm.mjs';

const MOTIF_MODES = [
  { re: /雨|泪|滴|雪|淋/, mode: 'rain' },
  { re: /跑|奔|飞|风|追|冲|自由|疾/, mode: 'speed' },
  { re: /夜|星|月|梦|空|海|云|睡/, mode: 'stars' },
  { re: /花|光|暖|阳|笑|甜|春|燃|火/, mode: 'embers' },
];

function pickMotifMode(mood) {
  const motifs = (mood && Array.isArray(mood.motifs)) ? mood.motifs : [];
  for (const m of motifs) {
    const text = String((m && (m.keyword || m)) || '') + ' ' + String((m && m.visual) || '');
    for (const entry of MOTIF_MODES) {
      if (entry.re.test(text)) return entry.mode;
    }
  }
  if (mood && mood.arousal >= 0.65) return 'speed';
  if (mood && mood.arousal <= 0.35) return 'stars';
  return 'embers';
}

function safePalette(mood) {
  if (mood && Array.isArray(mood.palette) && mood.palette.length === 3) {
    return mood.palette.map((c) => String(c));
  }
  const label = (mood && mood.label) || '静';
  return (LABEL_PALETTES[label] || LABEL_PALETTES['静']).slice();
}

function hexToRgb(hex) {
  const m = String(hex || '').match(/^#?([0-9a-f]{6})$/i);
  if (!m) return [160, 210, 255];
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** 根据情绪画像纯本地生成完整的 `penguin.lyric/1` 歌词渲染器 JS 代码。 */
export function buildMoodTemplateScript({ song = {}, mood = null, lyrics = null, analysis = null } = {}) {
  const resolvedMood = validateMood(mood) || heuristicMood({ song, lyrics, analysis });
  const palette = safePalette(resolvedMood);
  const motifMode = pickMotifMode(resolvedMood);
  const label = String(resolvedMood.label || '静').replace(/[\r\n]/g, ' ').trim();
  const bpm = Number(resolvedMood.bpm) > 0 ? Math.round(Number(resolvedMood.bpm)) : 0;
  const arousal = Math.min(1, Math.max(0, Number(resolvedMood.arousal) || 0.5));
  const valence = Math.min(1, Math.max(0, Number(resolvedMood.valence) || 0.5));
  const sections = (Array.isArray(resolvedMood.sections) ? resolvedMood.sections : [])
    .slice(0, 24)
    .map((s) => ({
      name: String(s.name || ''),
      start: Number(s.start) || 0,
      end: Number(s.end) || 0,
      intensity: Math.min(1, Math.max(0.1, Number(s.intensity) || 0.5)),
    }));

  const cfg = {
    label,
    bpm,
    arousal,
    valence,
    motifMode,
    palette,
    primaryRgb: hexToRgb(palette[0]),
    accentRgb: hexToRgb(palette[1]),
    tintRgb: hexToRgb(palette[2]),
    sections,
  };

  const head = '// MOOD: ' + label + (bpm > 0 ? ' · ' + bpm + ' BPM' : '') + ' · 参数化模板（0 token）\n';
  const body = `(function () {
  var VERSION = 'penguin.lyric/1';
  var CFG = ${JSON.stringify(cfg)};
  var clock = { pos: 0, at: 0, playing: false, duration: 0, seen: false };
  var motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var motionIni = true;
  var doc = null, dirty = true, rafId = 0, drawCount = 0;
  var shownIndex = -2, shownAt = 0, lastDrawAt = 0, lastRenderPulse = 0;

  function motionOn() { return motionIni && !(motionQuery && motionQuery.matches); }
  function onMotionPrefChange() {
    if (doc) {
      dirty = true;
      scheduleDraw();
    }
  }
  if (motionQuery) {
    if (motionQuery.addEventListener) motionQuery.addEventListener('change', onMotionPrefChange);
    else if (motionQuery.addListener) motionQuery.addListener(onMotionPrefChange);
  }
  function now() { return (window.performance && performance.now) ? performance.now() : Date.now(); }
  function position() {
    if (!clock.seen || !clock.playing) return clock.pos;
    return clock.pos + (now() - clock.at);
  }
  function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }
  function rgba(rgb, a) {
    return 'rgba(' + rgb[0] + ',' + rgb[1] + ',' + rgb[2] + ',' + clamp01(a).toFixed(3) + ')';
  }

  var BEAT_DECAY = 0.34;
  var AUDIO_SMOOTH = 0.18;
  var AUDIO_EPS = 0.001;
  var audio = {
    mode: 'static', pending: false, index: -1,
    hasBands: false, hasBeat: false,
    energy: 0, bands: [0, 0, 0, 0, 0, 0, 0, 0],
    rawEnergy: 0, rawBands: [0, 0, 0, 0, 0, 0, 0, 0],
    beatAt: -1, beatIndex: -1, intensity: 1
  };

  function audioSettled() {
    if (Math.abs(audio.rawEnergy - audio.energy) > AUDIO_EPS) return false;
    for (var i = 0; i < 8; i++) if (Math.abs(audio.rawBands[i] - audio.bands[i]) > AUDIO_EPS) return false;
    return true;
  }
  function snapAudio() {
    audio.energy = audio.rawEnergy;
    for (var i = 0; i < 8; i++) audio.bands[i] = audio.rawBands[i];
  }
  function audioModeOf() {
    if (!doc) return 'static';
    if (audio.pending || (!audio.hasBands && !audio.hasBeat)) return 'words';
    return audio.hasBands ? 'bands' : 'beat';
  }
  function resetAudio() {
    audio.pending = false; audio.index = -1; audio.hasBands = false; audio.hasBeat = false;
    audio.energy = 0; audio.rawEnergy = 0; audio.beatAt = -1; audio.beatIndex = -1; audio.intensity = 1;
    for (var i = 0; i < 8; i++) { audio.bands[i] = 0; audio.rawBands[i] = 0; }
    audio.mode = audioModeOf();
  }
  function updateAudio(m) {
    var prevMode = audio.mode, prevPending = audio.pending, prevInt = audio.intensity;
    var prevBeatAt = audio.beatAt, prevRawE = audio.rawEnergy, prevRawB = audio.rawBands.slice();
    if (m.audioPending) {
      resetAudio(); audio.pending = true; audio.mode = audioModeOf();
      return prevMode !== audio.mode || !prevPending || prevRawE !== 0 || prevBeatAt !== -1;
    }
    var hasBands = m.bands && m.bands.length === 8 && typeof m.energy === 'number';
    var hasBeat = typeof m.beat === 'number';
    if (!hasBands && !hasBeat) {
      resetAudio();
      return prevMode !== audio.mode || prevPending || prevRawE !== 0 || prevBeatAt !== -1;
    }
    audio.pending = false; audio.hasBands = !!hasBands; audio.hasBeat = hasBeat;
    audio.index = typeof m.audioIndex === 'number' ? m.audioIndex : -1;
    var changed = prevPending || prevMode !== audioModeOf();
    if (hasBands) {
      var ne = clamp01(m.energy / 255);
      if (ne !== prevRawE) changed = true;
      audio.rawEnergy = ne;
      for (var i = 0; i < 8; i++) {
        var nb = clamp01((Number(m.bands[i]) || 0) / 255);
        if (nb !== prevRawB[i]) changed = true;
        audio.rawBands[i] = nb;
      }
    } else {
      audio.rawEnergy = 0;
      for (var j = 0; j < 8; j++) audio.rawBands[j] = 0;
    }
    audio.mode = audioModeOf();
    if (audio.mode !== prevMode) changed = true;
    if (typeof m.styleIntensity === 'number' && isFinite(m.styleIntensity)) {
      var ni = Math.min(1.4, Math.max(0.5, m.styleIntensity));
      if (ni !== prevInt) changed = true;
      audio.intensity = ni;
    }
    if (m.beat === 1 && audio.index !== audio.beatIndex) {
      audio.beatIndex = audio.index;
      audio.beatAt = position() / 1000;
      if (audio.beatAt !== prevBeatAt) changed = true;
    }
    return changed;
  }
  function smoothAudio(dt) {
    var k = 1 - Math.exp(-Math.min(0.1, Math.max(0, dt)) / AUDIO_SMOOTH);
    audio.energy += (audio.rawEnergy - audio.energy) * k;
    for (var i = 0; i < 8; i++) audio.bands[i] += (audio.rawBands[i] - audio.bands[i]) * k;
  }
  function audioPulse(t) {
    var env = audio.beatAt >= 0 ? Math.exp(-(t - audio.beatAt) / BEAT_DECAY) : 0;
    if (env < 0.001) env = 0;
    return Math.min(1, Math.max(audio.energy, env));
  }
  function lineBeat(line, t) {
    if (!line || !line.words || !line.words.length) return 0;
    var startedAt = -1, weight = 0;
    for (var i = 0; i < line.words.length; i++) {
      if (line.words[i].start > t) break;
      startedAt = line.words[i].start; weight = 0.62;
    }
    if (line.start <= t && (startedAt < 0 || line.start >= startedAt)) {
      startedAt = line.start; weight = 1;
    }
    return (startedAt < 0 || startedAt > t) ? 0 : weight * Math.exp(-(t - startedAt) / BEAT_DECAY);
  }
  function sectionIntensity(t) {
    for (var i = 0; i < CFG.sections.length; i++) {
      var s = CFG.sections[i];
      if (t >= s.start && t <= s.end) return s.intensity;
    }
    return 0.55;
  }

  function scheduleDraw() { if (!rafId) rafId = requestAnimationFrame(draw); }
  function setClock(m) {
    var pp = clock.pos, pl = clock.playing, pd = clock.duration, pm = motionIni, ws = clock.seen;
    clock.pos = Number(m.positionMs) || 0;
    clock.at = now();
    clock.playing = !!m.playing;
    clock.duration = Number(m.durationMs) || 0;
    clock.seen = true;
    if (typeof m.motion === 'number' || typeof m.motion === 'boolean') motionIni = m.motion !== 0 && m.motion !== false;
    var ac = updateAudio(m);
    var ch = !ws || clock.pos !== pp || clock.playing !== pl || clock.duration !== pd || motionIni !== pm || ac;
    if (doc && (clock.playing || ch || !audioSettled())) { dirty = true; scheduleDraw(); }
  }
  function synthesize(text, start, end) {
    var chars = String(text || '').split('');
    if (!chars.length) return [{ text: '', start: start, end: end }];
    var span = Math.max(0.2, end - start), step = span / chars.length, out = [];
    for (var i = 0; i < chars.length; i++) out.push({ text: chars[i], start: start + i * step, end: start + (i + 1) * step });
    return out;
  }
  function setDoc(next) {
    if (!next || !next.lines || !next.lines.length) {
      doc = null; resetAudio(); dirty = true; scheduleDraw(); return;
    }
    var wbw = !(next.source && next.source.wordByWord === false);
    doc = {
      offsetMs: Number(next.offsetMs) || 0,
      wordByWord: wbw,
      lines: next.lines.map(function (l) {
        var s = Number(l.start) || 0, e = Number(l.end) || (s + 2);
        return {
          text: l.text || '', start: s, end: e,
          translation: l.translation || '',
          words: (l.words && l.words.length) ? l.words : synthesize(l.text, s, e)
        };
      })
    };
    audio.mode = audioModeOf();
    dirty = true; scheduleDraw();
  }
  function currentIndex(t) {
    if (!doc) return -1;
    var off = doc.offsetMs / 1000, lines = doc.lines;
    for (var i = lines.length - 1; i >= 0; i--) if (t + off >= lines[i].start) return i;
    return -1;
  }

  var P_COUNT = 26;
  var particles = [];
  for (var pi = 0; pi < P_COUNT; pi++) {
    particles.push({
      x: (pi + 0.5) / P_COUNT,
      y: 0.58 + ((pi * 29) % 38) / 100,
      len: 0.025 + (pi % 4) * 0.012,
      r: 2.6 + (pi % 4) * 0.65,
      s: 0.6 + (pi % 5) * 0.22,
      useAccent: pi % 3 === 0
    });
  }

  var canvas = null, ctx = null, dpr = 1, widthCache = {};
  function measureCached(text, font) {
    var k = font + '|' + text;
    if (widthCache[k] !== undefined) return widthCache[k];
    ctx.font = font;
    var w = ctx.measureText(text).width;
    if (Object.keys(widthCache).length > 500) widthCache = {};
    widthCache[k] = w;
    return w;
  }
  function fitFont(text, maxW, size) {
    var font = '700 ' + size + 'px "Microsoft YaHei", "PingFang SC", sans-serif';
    var w = measureCached(text, font);
    if (w <= maxW || w <= 0) return font;
    var scaled = Math.max(14, Math.floor(size * maxW / w));
    return '700 ' + scaled + 'px "Microsoft YaHei", "PingFang SC", sans-serif';
  }
  function resize() {
    if (!canvas) return;
    dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    dirty = true; scheduleDraw();
  }
  function mount() {
    if (canvas) return;
    canvas = document.createElement('canvas');
    canvas.id = 'penguin-lyric-layer';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2147483647';
    (document.body || document.documentElement).appendChild(canvas);
    ctx = canvas.getContext('2d');
    resize();
    addEventListener('resize', resize);
    dirty = true; scheduleDraw();
  }

  function drawMotifs(w, h, dt, pulse, secInt) {
    if (!motionOn()) return;
    var speedGain = (0.55 + 1.25 * CFG.arousal) * (0.65 + 0.9 * pulse) * (0.55 + 0.7 * secInt) * audio.intensity;
    var step = clock.playing ? Math.min(0.05, Math.max(0, dt)) * speedGain : 0;
    var count = Math.max(10, Math.round(P_COUNT * (0.45 + 0.55 * secInt)));
    ctx.save();
    for (var i = 0; i < count; i++) {
      var p = particles[i];
      if (step > 0) {
        if (CFG.motifMode === 'speed') {
          p.x += 0.18 * p.s * step;
          if (p.x > 1.04) { p.x = -0.04; p.y = 0.60 + ((i * 31) % 36) / 100; }
        } else if (CFG.motifMode === 'rain') {
          p.y += 0.16 * p.s * step; p.x -= 0.03 * step;
          if (p.y > 0.99) { p.y = 0.54; p.x = (i + 0.5) / count; }
        } else if (CFG.motifMode === 'embers') {
          p.y -= 0.08 * p.s * step; p.x += Math.sin(p.y * 12 + i) * 0.02 * step;
          if (p.y < 0.54) { p.y = 0.98; p.x = (i + 0.5) / count; }
        } else {
          p.x += 0.02 * p.s * step;
          if (p.x > 0.98) p.x = 0.02;
        }
      }
      var x = p.x * w, y = p.y * h;
      var rgb = p.useAccent ? CFG.accentRgb : CFG.primaryRgb;
      var alpha = Math.min(0.90, 0.55 + 0.35 * secInt * (0.5 + 0.5 * pulse));
      if (CFG.motifMode === 'speed' || CFG.motifMode === 'rain') {
        var dx = CFG.motifMode === 'speed' ? -p.len * w * (0.7 + 0.6 * pulse) : p.len * w * 0.14;
        var dy = CFG.motifMode === 'speed' ? 0 : p.len * h * (0.8 + 0.6 * pulse);
        ctx.lineCap = 'round';
        ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + dx, y + dy);
        ctx.strokeStyle = 'rgba(8,12,22,0.48)'; ctx.lineWidth = 4.6; ctx.stroke();
        ctx.strokeStyle = rgba(rgb, alpha); ctx.lineWidth = 2.6; ctx.stroke();
      } else {
        var rad = p.r * (0.85 + 0.45 * pulse);
        ctx.beginPath(); ctx.arc(x, y, rad + 1.4, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(8,12,22,0.50)'; ctx.fill();
        ctx.beginPath(); ctx.arc(x, y, rad, 0, Math.PI * 2);
        ctx.fillStyle = rgba(rgb, alpha); ctx.fill();
      }
    }
    if (audio.mode === 'bands') {
      var bw = Math.round(w * 0.044), gap = Math.round(w * 0.012);
      var x0 = Math.round(w * 0.08), baseY = Math.round(h * 0.985);
      var maxH = h * (0.055 + 0.03 * secInt) * audio.intensity;
      ctx.lineWidth = 1.5;
      for (var b = 0; b < 8; b++) {
        var v = audio.bands[b], bh = Math.max(4, Math.round(maxH * v));
        var bx = x0 + b * (bw + gap), by = baseY - bh;
        ctx.fillStyle = rgba(b % 2 === 0 ? CFG.primaryRgb : CFG.accentRgb, 0.52 + 0.42 * v);
        ctx.fillRect(bx, by, bw, bh);
        ctx.strokeStyle = 'rgba(8,12,22,0.52)';
        ctx.strokeRect(bx + 0.5, by + 0.5, Math.max(1, bw - 1), Math.max(1, bh - 1));
      }
    }
    ctx.restore();
  }

  function draw() {
    rafId = 0;
    if (!canvas || !ctx) return;
    drawCount++;
    if (!doc) {
      if (dirty) { ctx.clearRect(0, 0, innerWidth, innerHeight); dirty = false; }
      shownIndex = -2; shownAt = 0; lastDrawAt = 0; return;
    }
    dirty = false;
    var t = position() / 1000, w = innerWidth, h = innerHeight, idx = currentIndex(t);
    var at = now(), dt = (at - (lastDrawAt || at)) / 1000;
    smoothAudio(dt); lastDrawAt = at;
    var settled = audioSettled();
    if (!clock.playing && settled) snapAudio();

    ctx.clearRect(0, 0, w, h);
    var secInt = sectionIntensity(t);
    if (idx < 0) {
      var idleP = motionOn() ? ((audio.mode === 'bands' || audio.mode === 'beat') ? audioPulse(t) : 0) : 0;
      drawMotifs(w, h, dt, idleP, secInt);
    } else {
      if (idx !== shownIndex) { shownIndex = idx; shownAt = at; }
      var line = doc.lines[idx];
      var pulse = motionOn()
        ? ((audio.mode === 'bands' || audio.mode === 'beat') ? audioPulse(t) : lineBeat(line, t)) * audio.intensity * (0.75 + 0.5 * secInt)
        : 0;
      lastRenderPulse = pulse;
      drawMotifs(w, h, dt, clamp01(pulse), secInt);

      var size = Math.max(18, Math.round(h * (0.048 + 0.008 * secInt)));
      var left = Math.round(w * 0.08), y = Math.round(h * 0.74), maxW = w * 0.84;
      var age = motionOn() ? Math.min(1, (at - shownAt) / 180) : 1;
      ctx.globalAlpha = 0.2 + 0.8 * age;
      y += (1 - age) * size * 0.42;

      if (idx > 0) {
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.font = fitFont(doc.lines[idx - 1].text, maxW, Math.round(size * 0.70));
        ctx.fillStyle = rgba(CFG.tintRgb, 0.34);
        ctx.fillText(doc.lines[idx - 1].text, left, y - size * 2.15);
      }
      if (line.translation) {
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.font = '400 ' + Math.round(size * 0.46) + 'px "Microsoft YaHei", "PingFang SC", sans-serif';
        ctx.fillStyle = rgba(CFG.tintRgb, 0.76);
        ctx.fillText(line.translation, left, y - size * 1.22);
      }

      ctx.font = fitFont(line.text, maxW, size);
      var full = line.text, fullW = measureCached(full, ctx.font);
      var scale = 1 + (0.012 + 0.014 * CFG.arousal) * clamp01(pulse);
      ctx.save(); ctx.translate(left, y); ctx.scale(scale, scale); ctx.translate(-left, -y);
      ctx.textAlign = 'left'; ctx.textBaseline = 'middle';

      if (!doc.wordByWord) {
        // M37 硬性判据：wordByWord=false 禁止半行扫光，整行统一淡入点亮
        var lineGrad = ctx.createLinearGradient(left, y, left + Math.max(1, fullW), y);
        lineGrad.addColorStop(0, CFG.palette[0]);
        lineGrad.addColorStop(1, CFG.palette[1]);
        ctx.fillStyle = lineGrad;
        ctx.fillText(full, left, y);
      } else {
        ctx.fillStyle = rgba(CFG.tintRgb, 0.42);
        ctx.fillText(full, left, y);
        var sung = 0;
        for (var i = 0; i < line.words.length; i++) {
          var wd = line.words[i], ww = measureCached(wd.text, ctx.font);
          if (t >= wd.end) { sung += ww; continue; }
          if (t > wd.start) sung += ww * clamp01((t - wd.start) / Math.max(0.001, wd.end - wd.start));
          break;
        }
        if (sung > 0) {
          var grad = ctx.createLinearGradient(left, y, left + Math.max(1, fullW), y);
          grad.addColorStop(0, CFG.palette[0]);
          grad.addColorStop(1, CFG.palette[1]);
          ctx.save(); ctx.beginPath(); ctx.rect(left - 2, y - size, sung + 4, size * 2); ctx.clip();
          ctx.fillStyle = grad; ctx.fillText(full, left, y);
          ctx.restore();
        }
      }
      if (fullW > 0) {
        var barY = y + size * 0.85, barH = Math.max(3, Math.round(size * (0.068 + 0.03 * clamp01(pulse))));
        var prog = doc.wordByWord ? clamp01(sung / fullW) : clamp01((t - line.start) / Math.max(0.2, line.end - line.start));
        ctx.fillStyle = 'rgba(8,12,22,0.46)'; ctx.fillRect(left, barY, fullW, barH);
        ctx.fillStyle = CFG.palette[1]; ctx.fillRect(left, barY, fullW * prog, barH);
        ctx.strokeStyle = 'rgba(8,12,22,0.50)'; ctx.lineWidth = 1;
        ctx.strokeRect(left + 0.5, barY + 0.5, Math.max(1, fullW - 1), Math.max(1, barH - 1));
      }
      ctx.restore(); ctx.globalAlpha = 1;
    }
    var rising = idx >= 0 && motionOn() && (at - shownAt) < 180;
    if (clock.playing || dirty || !settled || rising) scheduleDraw();
    else lastDrawAt = 0;
  }

  if (motionQuery) {
    if (motionQuery.addEventListener) motionQuery.addEventListener('change', function () { if (doc) { dirty = true; scheduleDraw(); } });
    else if (motionQuery.addListener) motionQuery.addListener(function () { if (doc) { dirty = true; scheduleDraw(); } });
  }
  if (window.chrome && window.chrome.webview && window.chrome.webview.addEventListener) {
    window.chrome.webview.addEventListener('message', function (e) {
      var m = e.data; if (!m || !m.type) return;
      if (m.type === 'penguin-clock') setClock(m);
      else if (m.type === 'penguin-lyric') setDoc(m.doc);
    });
  }
  setInterval(function () {
    if (!window.chrome || !window.chrome.webview || !window.chrome.webview.postMessage) return;
    try {
      var p = position();
      window.chrome.webview.postMessage(JSON.stringify({
        type: 'penguin-ack', version: VERSION, positionMs: p,
        audioMode: audio.mode, motion: motionOn() ? 1 : 0,
        index: currentIndex(p / 1000), seen: clock.seen
      }));
    } catch (e) { }
  }, 1000);
  window.penguinLyric = {
    version: VERSION, setClock: setClock, setDoc: setDoc, position: position,
    beat: function (s) {
      if (!doc) return 0;
      var t = typeof s === 'number' ? s : position() / 1000, idx = currentIndex(t);
      return idx < 0 ? 0 : lineBeat(doc.lines[idx], t);
    },
    audio: function () {
      var t = position() / 1000, bs = [];
      for (var i = 0; i < 8; i++) bs.push(Math.round(audio.bands[i] * 255));
      return {
        mode: audio.mode, pending: audio.pending, audioIndex: audio.index,
        energy: Math.round(audio.energy * 255), bands: bs,
        pulse: +((audio.mode === 'bands' || audio.mode === 'beat') ? audioPulse(t) : 0).toFixed(4),
        intensity: audio.intensity, motion: motionOn() ? 1 : 0,
        renderPulse: +lastRenderPulse.toFixed(4)
      };
    },
    idleStats: function () { return { raf: !!rafId, draws: drawCount }; },
    hasDoc: function () { return !!doc; }
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
  scheduleDraw();
})();
`;
  return head + body;
}

export function createMoodTemplate({ log, audio = null } = {}) {
  async function generate(request) {
    const started = Date.now();
    const song = (request && request.song) || {};
    const lyrics = (request && request.lyrics) || null;
    let rawAnalysis = null;
    if (audio && request && request.trackKey) {
      try { rawAnalysis = audio.analysis(String(request.trackKey)); }
      catch (error) { rawAnalysis = null; }
    }
    const providedMood = validateMood(request && request.mood);
    const mood = providedMood || heuristicMood({ song, lyrics, analysis: rawAnalysis });
    const source = providedMood ? (providedMood.source || 'cached') : 'heuristic';
    const script = buildMoodTemplateScript({ song, mood, lyrics, analysis: rawAnalysis });
    const warnings = checkScript(script);
    if (log) {
      log('mood-template: generated ' + script.length + ' chars (0 tokens, label=' + mood.label + ', source=' + source + ')');
    }
    return {
      script,
      mood,
      source,
      warnings,
      model: 'mood-template',
      usedModel: 'mood-template',
      promptVersion: 'mood-template-v1',
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
      retried: false,
      ms: Date.now() - started,
    };
  }

  return { generate };
}
