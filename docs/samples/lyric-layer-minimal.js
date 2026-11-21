/* 企鹅壁纸 · 最小歌词层（penguin.lyric/1）——教程里的那份「能跑的最小骨架」。
 *
 * 比 assets/lyric/layer-template.js 短一半，只做四件必须做的事：
 *   1. 监听 penguin-clock（时钟频率 = ini clock_hz，默认 30 Hz；消息带 clockHz）和 penguin-lyric（整份文档）
 *   2. 每秒回一条 penguin-ack
 *   3. 暴露 window.penguinLyric = { version, setDoc, setClock, position, hasDoc }
 *   4. 自己建一层 canvas 盖在页面最上面（position:fixed + z-index）
 * 效果：当前行逐字弹跳 + 已唱部分渐变扫光 + 上一行暗色、翻译在下面。
 * 注意：下面每个字「唱到就弹一下」的那段，就是节拍层的最小实现——没有音频、没有频谱也能跟着
 *       歌动。内置渲染器把它做成了 `window.penguinLyric.beat()`（0..1 的脉冲），细节见教程 5.6。
 *
 * 用法：面板「设置 → 歌词 → 歌词渲染器 → 选择文件…」选它，
 *       或者 lyric-sandbox.html?layer=lyric-layer-minimal.js 先在浏览器里看。
 */
(function () {
  var VERSION = 'penguin.lyric/1';

  // ---------------------------------------------------------------- 时钟
  // 内核按 ini clock_hz（默认 30 Hz，白名单 25/30/50/60）推真实播放位置，消息带 clockHz；
  // 两次推送之间用 performance.now() 自己插值，千万不要用 setInterval 自己累加时间——
  // 那样一暂停/拖动就全歪了。这份最小骨架不读音频字段（M22 的 bands/energy/beat 见教程 5.7）。
  var clock = { pos: 0, at: 0, playing: false, seen: false };

  function now() { return (window.performance && performance.now) ? performance.now() : Date.now(); }

  function position() {
    if (!clock.seen || !clock.playing) return clock.pos;
    return clock.pos + (now() - clock.at);
  }

  function setClock(message) {
    clock.pos = Number(message.positionMs) || 0;
    clock.at = now();
    clock.playing = !!message.playing;
    clock.seen = true;
  }

  // ---------------------------------------------------------------- 文档
  var doc = null;

  function setDoc(next) {
    if (!next || !next.lines || !next.lines.length) { doc = null; return; }
    var offset = Number(next.offsetMs) || 0;
    doc = {
      offsetMs: offset,
      lines: next.lines.map(function (line) {
        var start = Number(line.start) || 0;
        var end = Number(line.end) || (start + 2);
        // 逐行歌词也要有字级时间：按字数摊开，标点后面多留一点。
        var words = (line.words && line.words.length) ? line.words : spread(line.text, start, end);
        return { text: line.text || '', start: start, end: end, words: words,
                 translation: line.translation || '' };
      })
    };
  }

  function spread(text, start, end) {
    var chars = String(text || '').split('');
    if (!chars.length) return [{ text: '', start: start, end: end }];
    var weights = chars.map(function (c) {
      return /[,，、;；]/.test(c) ? 2 : (/[.。!！?？]/.test(c) ? 3 : 1);
    });
    var total = weights.reduce(function (a, b) { return a + b; }, 0);
    var span = Math.max(0.2, end - start);
    var words = [];
    var at = start;
    for (var i = 0; i < chars.length; i++) {
      var d = span * weights[i] / total;
      words.push({ text: chars[i], start: at, end: at + d });
      at += d;
    }
    return words;
  }

  function indexAt(seconds) {
    if (!doc) return -1;
    var shift = doc.offsetMs / 1000;          // 正数 = 歌词整体提前
    var t = seconds + shift;
    for (var i = doc.lines.length - 1; i >= 0; i--) {
      if (t >= doc.lines[i].start) return i;
    }
    return -1;
  }

  // ---------------------------------------------------------------- 画布
  var canvas = null, ctx = null, dpr = 1, shown = -2, shownAt = 0;

  function mount() {
    if (canvas) return;
    canvas = document.createElement('canvas');
    canvas.id = 'penguin-lyric-layer';
    canvas.setAttribute('aria-hidden', 'true');
    var style = canvas.style;
    style.position = 'fixed';
    style.left = style.top = '0';
    style.width = style.height = '100%';
    style.pointerEvents = 'none';             // 别抢壁纸自己的点击
    style.zIndex = '2147483000';              // 页面里几乎没人比它高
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
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);   // 之后都按 CSS 像素算
  }

  function draw() {
    requestAnimationFrame(draw);
    if (!canvas || !ctx) return;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    if (!doc) return;

    var seconds = position() / 1000;
    var index = indexAt(seconds);
    if (index < 0) return;
    if (index !== shown) { shown = index; shownAt = now(); }

    var line = doc.lines[index];
    var w = innerWidth, h = innerHeight;
    var size = Math.max(18, Math.round(h * 0.062));
    var baseY = Math.round(h * 0.72);
    var font = function (px, weight) {
      return (weight || 700) + ' ' + Math.round(px) + 'px "Microsoft YaHei", "PingFang SC", sans-serif';
    };

    // 整块背景微微压暗，让字在任何壁纸上都看得清（不想压就删这一段）
    var wash = ctx.createLinearGradient(0, baseY - h * 0.3, 0, h);
    wash.addColorStop(0, 'rgba(0,0,0,0)');
    wash.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, baseY - h * 0.3, w, h * 0.3);

    // 上一行：暗一点，做上下文
    if (index > 0) {
      ctx.font = font(size * 0.6, 500);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = 'rgba(255,255,255,0.24)';
      ctx.fillText(doc.lines[index - 1].text, w / 2, baseY - size * 1.7);
    }

    // 当前行：逐字画，每个字按它自己的时间弹一下
    ctx.font = font(size);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    var widths = line.words.map(function (word) { return ctx.measureText(word.text).width; });
    var total = widths.reduce(function (a, b) { return a + b; }, 0);
    var x = (w - total) / 2;

    // 换行后 220 ms 的入场：整体上浮 + 淡入
    var age = Math.min(1, (now() - shownAt) / 220);
    var lift = (1 - age) * size * 0.6;
    ctx.globalAlpha = 0.2 + 0.8 * age;

    for (var i = 0; i < line.words.length; i++) {
      var word = line.words[i];
      var sung = seconds + doc.offsetMs / 1000 >= word.start;   // 唱到这个字了吗
      var bounce = 0;
      if (sung) {
        var since = (seconds + doc.offsetMs / 1000) - word.start;
        bounce = -Math.sin(Math.min(1, since / 0.22) * Math.PI) * size * 0.22;  // 弹 220 ms
      }
      ctx.fillStyle = sung ? '#8fe6ff' : 'rgba(255,255,255,0.34)';
      ctx.shadowColor = sung ? 'rgba(120,220,255,0.8)' : 'rgba(0,0,0,0)';
      ctx.shadowBlur = sung ? size * 0.45 : 0;
      ctx.fillText(word.text, x, baseY + lift + bounce);
      x += widths[i];
    }
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;

    // 翻译
    if (line.translation) {
      ctx.font = font(size * 0.42, 400);
      ctx.textAlign = 'center';
      ctx.fillStyle = 'rgba(255,255,255,0.55)';
      ctx.fillText(line.translation, w / 2, baseY + size * 1.15);
    }
  }

  // ---------------------------------------------------------------- 与内核通话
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
      var ms = position();
      window.chrome.webview.postMessage(JSON.stringify({
        type: 'penguin-ack',
        version: VERSION,
        positionMs: ms,
        index: indexAt(ms / 1000),
        offsetMs: doc ? doc.offsetMs : null,
        lines: doc ? doc.lines.length : 0,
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

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount);
  else mount();
  connect();
  setInterval(ack, 1000);
  requestAnimationFrame(draw);
})();
