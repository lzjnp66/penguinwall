/* 企鹅壁纸 · 自定义歌词层模板（penguin.lyric/1）
 *
 * 把这个文件复制一份改，然后在 penguin-wall.ini 里写：
 *     lyric_layer=E:\my\layer.js          相对路径以 exe 所在目录为准
 * 或用命令行：--lyric-layer E:\my\layer.js
 *
 * 改完不用重启壁纸：换壁纸、重挂载（面板「重试挂载」）或下一次开机会读新文件，
 * 日志里会出现 `lyric: layer <路径> (字节数, 修改时间)`。
 *
 * ────────────────────────────── 必须保留的四件事 ──────────────────────────────
 * 1. 监听 window.chrome.webview 的两种消息：'penguin-clock'（时钟频率 = ini clock_hz，
 *    默认 30 Hz，白名单 25/30/50/60；消息带 clockHz 字段，别写死频率）和
 *    'penguin-lyric'（整份歌词文档，换歌或重挂载时重发）。
 *    M22 起 penguin-clock 可选带音频字段：bands[8]/energy/beat/audioIndex（分析就绪）
 *    或 audioPending:true（分析中/软关）；--no-audio 与老内核什么都不带。
 *    M23 起再可选带 styleIntensity（自动风格强度 0.5..1.4，缺省=1，老内核没有就忽略）。
 *    M34 起再可选带 motion（1=动效开，0=用户按了「暂停动画」，缺省=1）。动效无障碍
 *    两条轴任何一条说停就停：系统 prefers-reduced-motion（matchMedia）与 motion 字段；
 *    停的只是装饰动效（粒子柱/呼吸/beat/换行上浮），文字照常画且停在终态（全不透明）。
 * 2. 每秒回一条 'penguin-ack'，至少带 positionMs / seen / version —— 内核靠它量
 *    「页面时间 vs 播放器时间」的漂移，日志里的 `music: page drift=` 就是它。
 * 3. 暴露 window.penguinLyric.setDoc / setClock / position / hasDoc。
 * 4. VERSION 保持 'penguin.lyric/1'（契约版本）。以后契约升级会换号，内核日志里
 *    `lyric: page renderer <版本>` 会先把不匹配喊出来。
 *
 * ───────────────────────────── 文档长什么样 ─────────────────────────────
 *   { schema: 'lyra.lyric.v1', offsetMs,
 *     lines: [{ text, start, end, translation,
 *               words: [{ text, start, end }] }],   // words 恒非空，时间是秒
 *     source: { providerId, format, wordByWord } }
 * 想知道自己的歌解析成什么样，可以直接问边车：
 *     http://127.0.0.1:<边车端口>/v1/lyric?token=<core.json 里的>&source=wy&id=347230
 *
 * ───────────────────────────── 这一版画什么 ─────────────────────────────
 * 左对齐、紫到青的渐变扫光、翻译在上方、行下方一条细进度条、换行时轻微上浮淡入。
 * M22：分析就绪时整句随 energy 呼吸（涨缩 1.6%）、beat 一记击打（0.34s 衰减），
 * 屏幕底部左对齐一条 8 粒子柱（bands → 高度/色相）；没有音频字段时退回词时间节拍。
 * 想改成逐字弹跳、粒子、图片遮罩都随意，只要上面四件事还在。
 */
(function () {
  var VERSION = 'penguin.lyric/1';

  // ---------------------------------------------------------------- 时钟与文档

  var clock = { pos: 0, at: 0, playing: false, duration: 0, seen: false };

  function now() {
    return (window.performance && performance.now) ? performance.now() : Date.now();
  }

  function position() {
    if (!clock.seen) return clock.pos;
    if (!clock.playing) return clock.pos;
    return clock.pos + (now() - clock.at);
  }

  function setClock(message) {
    var prevPos = clock.pos;
    var prevPlaying = clock.playing;
    var prevDuration = clock.duration;
    var prevMotion = motionIni;
    var wasSeen = clock.seen;

    var pos = Number(message.positionMs) || 0;
    clock.pos = pos;
    clock.at = now();
    clock.playing = !!message.playing;
    clock.duration = Number(message.durationMs) || 0;
    clock.seen = true;
    // M34（可选字段，老内核没有）：用户「暂停动画」按钮的状态（ini ui_motion）。
    if (typeof message.motion === 'number' || typeof message.motion === 'boolean')
      motionIni = message.motion !== 0 && message.motion !== false;
    var audioChanged = updateAudio(message);
    var changed = !wasSeen || clock.pos !== prevPos || clock.playing !== prevPlaying
      || clock.duration !== prevDuration || motionIni !== prevMotion || audioChanged;
    if (doc && (clock.playing || changed || !audioSettled())) {
      dirty = true;
      scheduleDraw();
    }
  }

  // ---- 动效无障碍（M34） --------------------------------------------------------
  // canvas 动画由 JS 驱动，CSS 媒体查询管不到：这里自己读两条轴——系统
  // prefers-reduced-motion（matchMedia 每帧实时读）与用户暂停（motion 字段）。
  // 任何一条说停，装饰动效（粒子柱/呼吸/beat/换行上浮淡入）就停；歌词文字与已唱
  // 高亮是必要内容照常画，元素停在终态（全不透明，不留 opacity:0）。缺省动效开。
  var motionQuery = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : null;
  var motionIni = true;
  var lastRenderPulse = 0;

  function motionOn() {
    return motionIni && !(motionQuery && motionQuery.matches);
  }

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

  var doc = null;
  var dirty = true;
  var rafId = 0;
  var drawCount = 0;

  function scheduleDraw() {
    if (!rafId) rafId = requestAnimationFrame(draw);
  }

  function setDoc(next) {
    if (!next || !next.lines || !next.lines.length) {
      doc = null;
      resetAudio();          // 没有文档 = 静态档，音频值一并清掉
      dirty = true;
      scheduleDraw();
      return;
    }
    var offset = Number(next.offsetMs) || 0;
    doc = {
      offsetMs: offset,
      lines: next.lines.map(function (line) {
        var start = Number(line.start) || 0;
        var end = Number(line.end) || (start + 2);
        var words = (line.words && line.words.length) ? line.words : synthesize(line.text, start, end);
        return {
          text: line.text || '',
          start: start,
          end: end,
          words: words,
          translation: line.translation || ''
        };
      })
    };
    audio.mode = audioModeOf();   // 文档到位后档位可能从 static 升回 bands/beat/words
    dirty = true;
    scheduleDraw();
  }

  // 只有逐行歌词时，按字数摊开，标点后面多留一点 —— 和内置渲染器同一套规则。
  function synthesize(text, start, end) {
    var chars = String(text || '').split('');
    if (!chars.length) return [{ text: '', start: start, end: end }];
    var weights = chars.map(function (c) {
      return /[,，、;；]/.test(c) ? 2 : (/[.。!！?？]/.test(c) ? 3 : 1);
    });
    var total = weights.reduce(function (a, b) { return a + b; }, 0);
    var span = Math.max(0.2, end - start);
    var words = [];
    var t = start;
    for (var i = 0; i < chars.length; i++) {
      var d = span * weights[i] / total;
      words.push({ text: chars[i], start: t, end: t + d });
      t += d;
    }
    return words;
  }

  function currentIndex(t) {
    if (!doc) return -1;
    var offset = doc.offsetMs / 1000;
    var lines = doc.lines;
    for (var i = lines.length - 1; i >= 0; i--) {
      if (t + offset >= lines[i].start) return i;
    }
    return -1;
  }

  // ---------------------------------------------------------------- 画布

  var canvas = null, ctx = null, dpr = 1, lastDrawAt = 0;
  var shownIndex = -2, shownAt = 0;

  function mount() {
    if (canvas) return;
    canvas = document.createElement('canvas');
    canvas.id = 'penguin-lyric-layer';
    canvas.setAttribute('aria-hidden', 'true');
    var s = canvas.style;
    s.position = 'fixed';
    s.left = '0';
    s.top = '0';
    s.width = '100%';
    s.height = '100%';
    s.pointerEvents = 'none';
    s.zIndex = '2147483647';
    (document.body || document.documentElement).appendChild(canvas);
    ctx = canvas.getContext('2d');
    resize();
    addEventListener('resize', resize);
    dirty = true;
    scheduleDraw();
  }

  function resize() {
    if (!canvas) return;
    dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    dirty = true;
    scheduleDraw();
  }

  // ---- 节拍层（M21） -----------------------------------------------------------
  // 没有音频也要动：词时间就是节拍，每个字开始时一记击打，指数衰减成 0..1 的脉冲。
  // M22 已把真频段挂上 penguin-clock（bands/energy/beat，见下方 audio 段）；
  // 这一层是 audioPending / 无音频字段时的兜底。
  var BEAT_DECAY = 0.34;
  var BEAT_LINE_WEIGHT = 1.0;
  var BEAT_WORD_WEIGHT = 0.62;

  function lineBeat(line, t) {
    if (!line || !line.words || !line.words.length) return 0;
    var startedAt = -1;
    var weight = 0;
    for (var i = 0; i < line.words.length; i++) {
      var start = line.words[i].start;
      if (start > t) break;
      startedAt = start;
      weight = BEAT_WORD_WEIGHT;
    }
    if (line.start <= t && (startedAt < 0 || line.start >= startedAt)) {
      startedAt = line.start;
      weight = BEAT_LINE_WEIGHT;
    }
    if (startedAt < 0 || startedAt > t) return 0;
    return weight * Math.exp(-(t - startedAt) / BEAT_DECAY);
  }

  // ---- 音频（M22） -------------------------------------------------------------
  // v1 §5.6 的默认映射（内核只给原始值，平滑与映射都在渲染器侧）：
  //   energy(0..255) → 呼吸/缩放（沿用本模板 M21 的涨缩门限 1.6%，光晕/阴影同一套公式）
  //   bands[8](各 0..255) → 8 个粒子柱的高度/色相（低频青 → 高频紫，对数频段顺序）
  //   beat(0/1) → 一记击打：权重 1.0、按 BEAT_DECAY=0.34s 指数衰减（不是硬切）
  // 降级链（v1 §5.7，四档都要能跑）：
  //   bands  分析就绪：bands+energy+beat 全在 → 真频段映射
  //   beat   只有 beat 字段（没有 bands/energy）→ 只用节拍脉冲，不画粒子柱
  //   words  audioPending:true 或压根没有音频字段（分析中/软关/--no-audio/老内核）
  //          → 退回 M21 词时间节拍层；**pending 期间绝不沿用上一帧的音频值**
  //   static 没有歌词文档 → 什么都不画
  // 暂停冻结：beat 包络按 position()（唯一真相）算；energy/bands 朝同一帧收敛后静止。
  // 性能预算（v1 §5.8/§6.1）：粒子柱只是 8 个 fillRect，不开 shadowBlur/filter。

  var AUDIO_SMOOTH = 0.18;       // 秒：平滑时间常数（渲染器侧默认，教程里可调）
  var AUDIO_BAR_HUE0 = 190;      // 第 0 段（低频）色相：青
  var AUDIO_BAR_HUE_STEP = 16;   // 每段往紫走 16°（8 段 190..302）
  var AUDIO_EPS = 0.001;         // 平滑收敛判定阈值

  var audio = {
    mode: 'static', pending: false, index: -1,
    hasBands: false, hasBeat: false,
    energy: 0, bands: [0, 0, 0, 0, 0, 0, 0, 0],   // 平滑后的 0..1
    rawEnergy: 0, rawBands: [0, 0, 0, 0, 0, 0, 0, 0],
    beatAt: -1, beatIndex: -1,
    intensity: 1        // M23：自动风格强度（styleIntensity，0.5..1.4；缺省/老内核=1）
  };

  function clamp01(v) { return v < 0 ? 0 : (v > 1 ? 1 : v); }

  function audioSettled() {
    if (Math.abs(audio.rawEnergy - audio.energy) > AUDIO_EPS) return false;
    for (var i = 0; i < 8; i++) {
      if (Math.abs(audio.rawBands[i] - audio.bands[i]) > AUDIO_EPS) return false;
    }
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
    audio.pending = false; audio.index = -1;
    audio.hasBands = false; audio.hasBeat = false;
    audio.energy = 0; audio.rawEnergy = 0;
    audio.beatAt = -1; audio.beatIndex = -1;
    audio.intensity = 1;   // M23：pending/无字段先回 1，绝不沿用上一首的强度
    for (var i = 0; i < 8; i++) { audio.bands[i] = 0; audio.rawBands[i] = 0; }
    audio.mode = audioModeOf();
  }

  function updateAudio(message) {
    var prevMode = audio.mode;
    var prevPending = audio.pending;
    var prevIntensity = audio.intensity;
    var prevBeatAt = audio.beatAt;
    var prevRawE = audio.rawEnergy;
    var prevRawB = audio.rawBands.slice();

    if (message.audioPending) { resetAudio(); audio.pending = true; audio.mode = audioModeOf(); return prevMode !== audio.mode || !prevPending || prevRawE !== 0 || prevBeatAt !== -1; }
    var hasBands = message.bands && message.bands.length === 8
      && typeof message.energy === 'number';
    var hasBeat = typeof message.beat === 'number';
    if (!hasBands && !hasBeat) { resetAudio(); return prevMode !== audio.mode || prevPending || prevRawE !== 0 || prevBeatAt !== -1; }   // 老内核 / --no-audio：无音频字段
    audio.pending = false;
    audio.hasBands = !!hasBands; audio.hasBeat = hasBeat;
    audio.index = typeof message.audioIndex === 'number' ? message.audioIndex : -1;
    var changed = prevPending || prevMode !== audioModeOf();
    if (hasBands) {
      var nextE = clamp01(message.energy / 255);
      if (nextE !== prevRawE) changed = true;
      audio.rawEnergy = nextE;
      for (var i = 0; i < 8; i++) {
        var nextB = clamp01((Number(message.bands[i]) || 0) / 255);
        if (nextB !== prevRawB[i]) changed = true;
        audio.rawBands[i] = nextB;
      }
    } else {
      if (prevRawE !== 0) changed = true;
      audio.rawEnergy = 0;
      for (var j = 0; j < 8; j++) {
        if (prevRawB[j] !== 0) changed = true;
        audio.rawBands[j] = 0;
      }
    }
    audio.mode = audioModeOf();
    if (audio.mode !== prevMode) changed = true;
    // M23（可选字段，老内核没有）：整首歌的自动风格强度，乘在脉冲与粒子柱高度上。
    if (typeof message.styleIntensity === 'number' && isFinite(message.styleIntensity)) {
      var nextInt = Math.min(1.4, Math.max(0.5, message.styleIntensity));
      if (nextInt !== prevIntensity) changed = true;
      audio.intensity = nextInt;
    }
    // beat=1 且是新的一帧才算一记击打；包络起点记在位置时间上（暂停即冻结）。
    if (message.beat === 1 && audio.index !== audio.beatIndex) {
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

  // 真音频脉冲 = max(能量呼吸, beat 包络)，0..1——与 M21 脉冲同一个量纲，
  // 下游的涨缩/渐变/阴影门限（0.5 等）原样复用，不另起一套。
  function audioPulse(t) {
    var env = audio.beatAt >= 0 ? Math.exp(-(t - audio.beatAt) / BEAT_DECAY) : 0;
    if (env < 0.001) env = 0;
    return Math.min(1, Math.max(audio.energy, env));
  }

  // bands → 8 个粒子柱 + 波浪连接线：高度 = 频段值 × 上限，色相按段序从青到紫。
  // 配暗色对比描边/外晕以确保在亮/暗壁纸下都清晰可辨；左对齐底部窄带，不碰文字区。
  function drawAudioBars(w, h, pulse) {
    if (!motionOn()) return;   // M34：粒子柱是持续动画，动效暂停/系统减弱时不画
    if (audio.mode !== 'bands') return;
    var p = clamp01(typeof pulse === 'number' ? pulse : 0);
    var bw = Math.round(w * 0.045), gap = Math.round(w * 0.012);
    var x0 = Math.round(w * 0.08);
    var baseY = Math.round(h * 0.985), maxH = h * 0.072 * audio.intensity;   // M23 强度
    var pts = [];
    ctx.save();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(8,12,22,0.55)';
    for (var i = 0; i < 8; i++) {
      var v = audio.bands[i];
      var bh = Math.max(4, Math.round(maxH * v));
      var bx = x0 + i * (bw + gap);
      var by = baseY - bh;
      ctx.fillStyle = 'hsla(' + (AUDIO_BAR_HUE0 + i * AUDIO_BAR_HUE_STEP) + ',90%,'
        + Math.round(54 + 24 * v) + '%,' + (0.48 + 0.48 * v).toFixed(3) + ')';
      ctx.fillRect(bx, by, bw, bh);
      ctx.strokeRect(bx + 0.5, by + 0.5, Math.max(1, bw - 1), Math.max(1, bh - 1));
      pts.push(bx + bw * 0.5, by - 3);
    }
    // 顶部平滑连接音频波浪线（双层：暗对比衬底 + 高亮前景，兼顾亮/暗壁纸）
    if (pts.length >= 4) {
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(pts[0], pts[1]);
      for (var k = 2; k < pts.length - 2; k += 2) {
        var mx = (pts[k] + pts[k + 2]) * 0.5;
        var my = (pts[k + 1] + pts[k + 3]) * 0.5;
        ctx.quadraticCurveTo(pts[k], pts[k + 1], mx, my);
      }
      ctx.lineTo(pts[pts.length - 2], pts[pts.length - 1]);
      ctx.strokeStyle = 'rgba(8,12,22,0.48)';
      ctx.lineWidth = 4.4 + 1.4 * p;
      ctx.stroke();
      ctx.strokeStyle = 'rgba(166,247,255,' + (0.78 + 0.20 * p).toFixed(3) + ')';
      ctx.lineWidth = 2.2 + 1.2 * p;
      ctx.stroke();
    }
    ctx.restore();
  }

  // ---- 轻量背景星尘粒子池（16 枚预分配复用，零每帧对象分配，M39 空闲停表） ----
  var SPARK_COUNT = 16;
  var sparks = [];
  for (var si = 0; si < SPARK_COUNT; si++) {
    sparks.push({
      rx: (si + 0.5) / SPARK_COUNT,
      ry: 0.70 + ((si * 37) % 27) / 100,
      r: 2.4 + (si % 4) * 0.65,
      vx: ((si % 2 === 0 ? 1 : -1) * (0.012 + (si % 5) * 0.004)),
      vy: -(0.022 + (si % 3) * 0.012),
      hue: 185 + ((si * 19) % 100)
    });
  }

  function stepAndDrawSparks(w, h, dt, pulse) {
    if (!motionOn()) return;
    var p = clamp01(typeof pulse === 'number' ? pulse : 0);
    var gain = (0.65 + 1.15 * p) * audio.intensity;
    var advance = clock.playing ? Math.min(0.05, Math.max(0, dt)) * gain : 0;
    ctx.save();
    for (var i = 0; i < SPARK_COUNT; i++) {
      var sp = sparks[i];
      if (advance > 0) {
        sp.rx += sp.vx * advance;
        sp.ry += sp.vy * advance;
        if (sp.ry < 0.62) { sp.ry = 0.98; sp.rx = ((i + 0.5) / SPARK_COUNT + (sp.rx * 0.31)) % 1; }
        if (sp.rx < 0.04) sp.rx = 0.92;
        else if (sp.rx > 0.94) sp.rx = 0.06;
      }
      var x = sp.rx * w;
      var y = sp.ry * h;
      var rad = sp.r * (0.85 + 0.45 * p);
      var alpha = Math.min(0.92, 0.58 + 0.34 * p);
      ctx.beginPath();
      ctx.arc(x, y, rad + 1.3, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(8,12,22,0.52)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x, y, rad, 0, Math.PI * 2);
      ctx.fillStyle = 'hsla(' + sp.hue + ',90%,78%,' + alpha.toFixed(3) + ')';
      ctx.fill();
    }
    ctx.restore();
  }

  function fitFont(text, maxWidth, size) {
    var font = '700 ' + size + 'px "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';
    ctx.font = font;
    var width = ctx.measureText(text).width;
    if (width <= maxWidth || width <= 0) return font;
    var scaled = Math.max(14, Math.floor(size * maxWidth / width));
    return '700 ' + scaled + 'px "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';
  }

  function draw() {
    rafId = 0;
    if (!canvas || !ctx) return;
    drawCount++;
    if (!doc) {
      if (dirty) { ctx.clearRect(0, 0, innerWidth, innerHeight); dirty = false; }
      shownIndex = -2;
      shownAt = 0;
      lastDrawAt = 0;
      return;
    }
    dirty = false;

    var t = position() / 1000;
    var w = innerWidth, h = innerHeight;
    var idx = currentIndex(t);

    var at = now();
    var dt = (at - (lastDrawAt || at)) / 1000;
    smoothAudio(dt);
    lastDrawAt = at;
    var settled = audioSettled();
    if (!clock.playing && settled) snapAudio();

    ctx.clearRect(0, 0, w, h);
    if (idx < 0) {
      var idlePulse = motionOn() ? ((audio.mode === 'bands' || audio.mode === 'beat') ? audioPulse(t) : 0) : 0;
      stepAndDrawSparks(w, h, dt, idlePulse);
      drawAudioBars(w, h, idlePulse);
    } else {
      if (idx !== shownIndex) { shownIndex = idx; shownAt = at; }

      var line = doc.lines[idx];
      // 脉冲来源按降级链选：真频段（bands/beat 档）用音频能量与节拍包络，
      // words 档（audioPending / 无音频字段）退回 M21 词时间。同一个 0..1 量纲，门限共用。
      // M34：动效暂停/系统减弱时脉冲归零——呼吸缩放、渐变增亮、beat 击打全停。
      var pulse = motionOn()
        ? ((audio.mode === 'bands' || audio.mode === 'beat') ? audioPulse(t) : lineBeat(line, t)) * audio.intensity   // M23 强度
        : 0;
      lastRenderPulse = pulse;   // M34：门控后真正画出去的脉冲（audio() 快照可验动效是否真停）
      stepAndDrawSparks(w, h, dt, pulse);
      var size = Math.max(18, Math.round(h * 0.052));
      var left = Math.round(w * 0.08);
      var y = Math.round(h * 0.74);
      var maxWidth = w * 0.84;

      // 换行时轻微上浮淡入。M34：动效暂停/系统减弱时直接停在终态（age=1：全不透明、
      // 不上浮）——绝不把文字留在 opacity:0.15 的半截状态。
      var age = motionOn() ? Math.min(1, (at - shownAt) / 180) : 1;
      var rise = (1 - age) * size * 0.5;
      ctx.globalAlpha = 0.15 + 0.85 * age;
      y += rise;

      // 上一行：更暗，压在上面当上下文
      if (idx > 0) {
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = fitFont(doc.lines[idx - 1].text, maxWidth, Math.round(size * 0.72));
        ctx.fillStyle = 'rgba(220,232,255,0.20)';
        ctx.shadowBlur = 0;
        ctx.fillText(doc.lines[idx - 1].text, left, y - size * 2.2);
      }

      // 翻译：这一版放在歌词上方
      if (line.translation) {
        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = '400 ' + Math.round(size * 0.46) + 'px "Microsoft YaHei", "PingFang SC", sans-serif';
        ctx.fillStyle = 'rgba(198,218,255,0.62)';
        ctx.shadowBlur = 0;
        ctx.fillText(line.translation, left, y - size * 1.25);
      }

      ctx.font = fitFont(line.text, maxWidth, size);
      var full = line.text;
      var fullWidth = ctx.measureText(full).width;

      // 节拍：整句随字轻微涨缩，字与字之间是衰减不是硬切
      var beatScale = 1 + 0.016 * pulse;
      ctx.save();
      ctx.translate(left, y);
      ctx.scale(beatScale, beatScale);
      ctx.translate(-left, -y);

      // 底色：整句都是暗的
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(226,236,255,0.34)';
      ctx.fillText(full, left, y);

      // 已唱部分：逐字走一遍，算出唱到哪
      var sung = 0;
      for (var i = 0; i < line.words.length; i++) {
        var word = line.words[i];
        var width = ctx.measureText(word.text).width;
        if (t >= word.end) { sung += width; continue; }
        if (t > word.start) {
          sung += width * Math.min(1, Math.max(0, (t - word.start) / Math.max(0.001, word.end - word.start)));
        }
        break;
      }

      if (sung > 0) {
        var gradient = ctx.createLinearGradient(left, y, left + Math.max(1, fullWidth), y);
        gradient.addColorStop(0, pulse > 0.5 ? '#dcc2ff' : '#c4a1ff');
        gradient.addColorStop(1, pulse > 0.5 ? '#a6f7ff' : '#6ff0ff');
        ctx.save();
        ctx.beginPath();
        ctx.rect(left - 2, y - size, sung + 4, size * 2);
        ctx.clip();
        ctx.fillStyle = gradient;
        ctx.shadowColor = 'rgba(150,200,255,0.75)';
        ctx.shadowBlur = Math.round(size * (0.3 + 0.55 * pulse));
        ctx.fillText(full, left, y);
        ctx.restore();
      }

      // 行下方一条进度条（亮/暗壁纸通用对比度）：暗底槽 + 亮描边 + 紫青渐变进度
      if (fullWidth > 0) {
        var barY = y + size * 0.85;
        var barH = Math.max(3, Math.round(size * (0.068 + 0.036 * pulse)));
        var ratio = Math.min(1, sung / fullWidth);
        var filledW = fullWidth * ratio;
        ctx.shadowBlur = 0;
        ctx.fillStyle = 'rgba(8,12,22,0.46)';
        ctx.fillRect(left, barY, fullWidth, barH);
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 1;
        ctx.strokeRect(left + 0.5, barY + 0.5, Math.max(1, fullWidth - 1), Math.max(1, barH - 1));
        if (filledW > 0.5) {
          var barGrad = ctx.createLinearGradient(left, barY, left + Math.max(1, fullWidth), barY);
          var barAlpha = Math.min(1, 0.86 + 0.14 * pulse).toFixed(3);
          barGrad.addColorStop(0, 'rgba(196,161,255,' + barAlpha + ')');
          barGrad.addColorStop(1, 'rgba(111,240,255,' + barAlpha + ')');
          ctx.fillStyle = barGrad;
          ctx.fillRect(left, barY, filledW, barH);
          ctx.strokeStyle = 'rgba(8,12,22,0.48)';
          ctx.lineWidth = 1;
          ctx.strokeRect(left + 0.5, barY + 0.5, Math.max(1, filledW - 1), Math.max(1, barH - 1));
        }
      }

      ctx.restore();
      ctx.globalAlpha = 1;

      // 真频段档：屏幕底部左对齐那条 8 粒子柱 + 波浪线（bands → 高度/色相）。words/beat/static 档不画。
      drawAudioBars(w, h, pulse);
    }

    var rising = idx >= 0 && motionOn() && (at - shownAt) < 180;
    if (clock.playing || dirty || !settled || rising) scheduleDraw();
    else lastDrawAt = 0;
  }

  // ---------------------------------------------------------------- 与内核的通道

  function connect() {
    if (!window.chrome || !window.chrome.webview || !window.chrome.webview.addEventListener) return false;
    window.chrome.webview.addEventListener('message', function (event) {
      var message = event.data;
      if (!message || !message.type) return;
      if (message.type === 'penguin-clock') setClock(message);
      else if (message.type === 'penguin-lyric') setDoc(message.doc);
    });
    return true;
  }

  function ack() {
    if (!window.chrome || !window.chrome.webview || !window.chrome.webview.postMessage) return;
    try {
      var p = position();
      window.chrome.webview.postMessage(JSON.stringify({
        type: 'penguin-ack',
        version: VERSION,
        positionMs: p,
        // M22：当前降级档位（bands/beat/words/static），可选字段，老内核不认识就忽略。
        audioMode: audio.mode,
        // M34：当前动效状态（两条轴合成后），可选字段，老内核不认识就忽略。
        motion: motionOn() ? 1 : 0,
        index: currentIndex(p / 1000),
        offsetMs: doc ? doc.offsetMs : null,
        lines: doc ? doc.lines.length : 0,
        first: doc && doc.lines.length ? doc.lines[0].start : null,
        last: doc && doc.lines.length ? doc.lines[doc.lines.length - 1].start : null,
        seen: clock.seen
      }));
    } catch (e) { }
  }

  window.penguinLyric = {
    version: VERSION,
    setClock: setClock,
    setDoc: setDoc,
    position: position,
    beat: function (seconds) {
      if (!doc) return 0;
      var t = typeof seconds === 'number' ? seconds : position() / 1000;
      var idx = currentIndex(t);
      return idx < 0 ? 0 : lineBeat(doc.lines[idx], t);
    },
    // M22 音频状态的只读快照（附加 API，契约仍是 penguin.lyric/1）：
    // mode 四档降级；energy/bands 是平滑后的 0..255；pulse 是当前合成脉冲 0..1。
    audio: function () {
      var t = position() / 1000;
      var bands = [];
      for (var i = 0; i < 8; i++) bands.push(Math.round(audio.bands[i] * 255));
      return {
        mode: audio.mode, pending: audio.pending, audioIndex: audio.index,
        energy: Math.round(audio.energy * 255), bands: bands,
        pulse: +((audio.mode === 'bands' || audio.mode === 'beat') ? audioPulse(t) : 0).toFixed(4),
        intensity: audio.intensity,   // M23：当前自动风格强度（快照只加不改）
        motion: motionOn() ? 1 : 0,   // M34：动效两条轴合成后的状态（快照只加不改）
        renderPulse: +lastRenderPulse.toFixed(4)   // M34：门控后真正画出去的脉冲（0=动效真停了）
      };
    },
    idleStats: function () { return { raf: !!rafId, draws: drawCount }; },
    hasDoc: function () { return !!doc; }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }
  connect();
  setInterval(ack, 1000);
  scheduleDraw();
})();
