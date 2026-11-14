/* 企鹅壁纸 · 歌词层（注入式，无依赖）
 *
 * 由内核推消息驱动，自己从不在页面上累加时间：
 *   收 {"type":"penguin-clock","positionMs":..,"playing":bool,"durationMs":..}
 *   收 {"type":"penguin-lyric","doc":{schema,offsetMs,lines:[{text,start,end,words:[{text,start,end}]}]}}
 * 每秒回一条 {"type":"penguin-ack","positionMs":..} 让内核量漂移。
 *
 * 用在两种地方：演示页直接 <script> 引入；真实场景壁纸由内核 AddScriptToExecuteOnDocumentCreated
 * 注入到第三方页面里，因此这里不能依赖页面自己的任何东西。
 */
(function () {
  if (window.penguinLyric) return;

  var VERSION = 'penguin.lyric/1';

  // ---------------------------------------------------------------- clock

  var clock = { pos: 0, at: 0, playing: false, duration: 0, seen: false };

  function now() {
    return window.performance && performance.now ? performance.now() : Date.now();
  }

  function position() {
    if (!clock.seen) return 0;
    if (!clock.playing) return clock.pos;
    return clock.pos + (now() - clock.at);
  }

  function setClock(message) {
    var pos = Number(message.positionMs) || 0;
    clock.duration = Number(message.durationMs) || 0;
    clock.playing = !!message.playing;
    // A seek or a pause lands here: trust the host, never our own accumulated time.
    clock.pos = pos;
    clock.at = now();
    clock.seen = true;
  }

  // ---------------------------------------------------------------- doc

  var doc = null;
  var dirty = true;

  function setDoc(next) {
    if (!next || !next.lines || !next.lines.length) {
      doc = null;
      dirty = true;
      return;
    }
    var offset = Number(next.offsetMs) || 0;
    doc = {
      offsetMs: offset,
      lines: next.lines.map(function (line) {
        var start = Number(line.start) || 0;
        var end = Number(line.end) || (start + 2);
        var words = (line.words && line.words.length ? line.words : null) || synthesize(line.text, start, end);
        return { text: line.text || '', start: start, end: end, words: words, translation: line.translation || '' };
      })
    };
    dirty = true;
  }

  // Line-level lyrics still get a usable word timeline: spread the text evenly, then push each
  // word's box by its share of the punctuation pauses (comma/period get a little more room).
  function synthesize(text, start, end) {
    var chars = String(text || '').split('');
    if (!chars.length) return [{ text: '', start: start, end: end }];
    var weights = chars.map(function (c) { return /[,，、;；]/.test(c) ? 2 : (/[.。!！?？]/.test(c) ? 3 : 1); });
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

  // ---------------------------------------------------------------- canvas

  var canvas = null, ctx = null, dpr = 1;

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
    s.pointerEvents = 'none';       // never eat the wallpaper's own clicks
    s.zIndex = '2147483000';
    s.contain = 'strict';
    (document.body || document.documentElement).appendChild(canvas);
    ctx = canvas.getContext('2d');
    resize();
  }

  function resize() {
    if (!canvas) return;
    dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(innerWidth * dpr);
    canvas.height = Math.round(innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    dirty = true;
  }

  addEventListener('resize', resize);

  // ---------------------------------------------------------------- draw

  function currentIndex(t) {
    if (!doc) return -1;
    var lines = doc.lines;
    var offset = doc.offsetMs / 1000;      // LyricDoc times are seconds, the clock is milliseconds
    for (var i = lines.length - 1; i >= 0; i--) {
      if (t >= lines[i].start - offset) return i;
    }
    return -1;
  }

  function fitFont(text, maxWidth, size) {
    var font = '700 ' + size + 'px "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';
    ctx.font = font;
    var width = ctx.measureText(text).width;
    if (width <= maxWidth) return font;
    var scaled = Math.max(14, Math.floor(size * maxWidth / width));
    return '700 ' + scaled + 'px "Microsoft YaHei", "PingFang SC", "Noto Sans SC", sans-serif';
  }

  function draw() {
    requestAnimationFrame(draw);
    if (!canvas || !ctx) return;
    if (!doc) {
      if (dirty) { ctx.clearRect(0, 0, innerWidth, innerHeight); dirty = false; }
      return;
    }

    var t = position() / 1000;
    var w = innerWidth, h = innerHeight;
    var lines = doc.lines;
    var idx = currentIndex(t);

    ctx.clearRect(0, 0, w, h);
    if (idx < 0) return;

    var size = Math.max(18, Math.round(h * 0.055));
    var baseY = h * 0.80;
    var gap = Math.round(size * 1.75);

    // One line above: dim, for context.
    if (idx > 0) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = fitFont(lines[idx - 1].text, w * 0.82, Math.round(size * 0.82));
      ctx.fillStyle = 'rgba(255,255,255,0.26)';
      ctx.shadowBlur = 0;
      ctx.fillText(lines[idx - 1].text, w / 2, baseY - gap);
    }

    var line = lines[idx];
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.font = fitFont(line.text, w * 0.9, size);

    var full = line.text;
    var fullWidth = ctx.measureText(full).width;
    var x = (w - fullWidth) / 2;
    var y = baseY;

    // Base layer: everything dim.
    ctx.fillStyle = 'rgba(255,255,255,0.42)';
    ctx.fillText(full, x, y);

    // Sung part: walk the words, clip to the width reached so far.
    var sungWidth = 0;
    for (var i = 0; i < line.words.length; i++) {
      var word = line.words[i];
      var width = ctx.measureText(word.text).width;
      if (t >= word.end) { sungWidth += width; continue; }
      if (t > word.start) {
        var part = (t - word.start) / Math.max(0.001, word.end - word.start);
        sungWidth += width * Math.max(0, Math.min(1, part));
      }
      break;
    }

    if (sungWidth > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x - 2, y - size, sungWidth + 4, size * 2);
      ctx.clip();
      ctx.fillStyle = '#8fe6ff';
      ctx.shadowColor = 'rgba(120,220,255,0.85)';
      ctx.shadowBlur = Math.round(size * 0.55);
      ctx.textAlign = 'left';
      ctx.fillText(full, x, y);
      ctx.restore();
    }

    if (line.translation) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '400 ' + Math.round(size * 0.52) + 'px "Microsoft YaHei", "PingFang SC", sans-serif';
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.shadowBlur = 0;
      ctx.fillText(line.translation, w / 2, y + Math.round(size * 0.95));
    }
  }

  // ---------------------------------------------------------------- host channel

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
