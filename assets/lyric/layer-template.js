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
 * 1. 监听 window.chrome.webview 的两种消息：'penguin-clock'（25 Hz 时钟）和
 *    'penguin-lyric'（整份歌词文档，换歌或重挂载时重发）。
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
    var pos = Number(message.positionMs) || 0;
    clock.pos = pos;
    clock.at = now();
    clock.playing = !!message.playing;
    clock.duration = Number(message.durationMs) || 0;
    clock.seen = true;
  }

  var doc = null;

  function setDoc(next) {
    if (!next || !next.lines || !next.lines.length) {
      doc = null;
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

  var canvas = null, ctx = null, dpr = 1;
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
  }

  function resize() {
    if (!canvas) return;
    dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  // ---- 节拍层（M21） -----------------------------------------------------------
  // 没有音频也要动：词时间就是节拍，每个字开始时一记击打，指数衰减成 0..1 的脉冲。
  // M22 之后 penguin-clock 会带上 bands/energy/beat，渲染器可以在有真数据时改用它。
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

  function fitFont(text, maxWidth, size) {
    var font = '700 ' + size + 'px "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';
    ctx.font = font;
    var width = ctx.measureText(text).width;
    if (width <= maxWidth || width <= 0) return font;
    var scaled = Math.max(14, Math.floor(size * maxWidth / width));
    return '700 ' + scaled + 'px "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';
  }

  function draw() {
    requestAnimationFrame(draw);
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    if (!doc) return;

    var t = position() / 1000;
    var w = innerWidth, h = innerHeight;
    var idx = currentIndex(t);
    if (idx < 0) return;
    if (idx !== shownIndex) { shownIndex = idx; shownAt = now(); }

    var line = doc.lines[idx];
    var pulse = lineBeat(line, t);          // 这一句里唱到每个字时的那一下
    var size = Math.max(18, Math.round(h * 0.052));
    var left = Math.round(w * 0.08);
    var y = Math.round(h * 0.74);
    var maxWidth = w * 0.84;

    // 换行时轻微上浮淡入
    var age = Math.min(1, (now() - shownAt) / 180);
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

    // 行下方一条细进度条（这一版新增的视觉效果）：每唱一个字长高一点点
    if (fullWidth > 0) {
      var barY = y + size * 0.85;
      var barH = Math.max(2, Math.round(size * (0.055 + 0.03 * pulse)));
      var ratio = Math.min(1, sung / fullWidth);
      ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(255,255,255,0.10)';
      ctx.fillRect(left, barY, fullWidth, barH);
      ctx.fillStyle = 'rgba(140,230,255,' + (0.7 + 0.3 * pulse).toFixed(3) + ')';
      ctx.fillRect(left, barY, fullWidth * ratio, barH);
    }

    ctx.restore();
    ctx.globalAlpha = 1;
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
    hasDoc: function () { return !!doc; }
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount);
  } else {
    mount();
  }
  connect();
  setInterval(ack, 1000);
  requestAnimationFrame(draw);
})();
