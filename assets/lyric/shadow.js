/* 给每个字垫一层柔和阴影（不是描边）。
 *
 * 为什么：白字压白壁纸看不清。硬描边试过（v1.1.2/v1.1.3），被判观感不合格回滚了；
 * 阴影是剪映那种做法——只在字下面压一层半透明，不改字形边缘。
 * 亮字配深影、暗字配浅影：写死黑影会让深色歌词糊成一团。
 *
 * 注入顺序：这段排在渲染器**前面**（Lyrics.ShadowScript 由 Engine 拼在最前），
 * 所以内置渲染器和 AI 生成的动画层都吃得到。
 * 关掉：ini lyric_shadow=0。
 */
(function () {
  try {
    var p = CanvasRenderingContext2D.prototype;
    var fill = p.fillText;
    // 强度由内核按 ini lyric_shadow_strength（0–100）算好塞在前面：
    //   window.__penguinShadow = {alpha, blur, dy}
    var CFG = (typeof window !== 'undefined' && window.__penguinShadow) || {};
    var ALPHA = typeof CFG.alpha === 'number' ? CFG.alpha : 0.78;   // 阴影浓度
    var BLUR = typeof CFG.blur === 'number' ? CFG.blur : 0.18;      // 模糊半径 = 字号 × 这个比例
    var DY = typeof CFG.dy === 'number' ? CFG.dy : 0.04;            // 竖向偏移 = 字号 × 这个比例
    var MIN = 16;         // 小于这个字号不动（多半不是歌词）

    function parseColor(style) {
      var s = String(style || '').trim();
      var r, g, b, a = 1;
      if (s.charAt(0) === '#') {
        var hex = s.slice(1);
        if (hex.length === 3) hex = hex[0] + hex[0] + hex[1] + hex[1] + hex[2] + hex[2];
        if (hex.length < 6) return null;
        r = parseInt(hex.slice(0, 2), 16);
        g = parseInt(hex.slice(2, 4), 16);
        b = parseInt(hex.slice(4, 6), 16);
      } else {
        var m = /rgba?\(([^)]+)\)/.exec(s);
        if (!m) return null;
        var q = m[1].split(',');
        if (q.length > 3) {
          a = parseFloat(q[3]);
          if (!isFinite(a)) a = 1;
          a = a < 0 ? 0 : (a > 1 ? 1 : a);
        }
        if (a <= 0) return null;   // 全透明，不用画
        r = parseFloat(q[0]); g = parseFloat(q[1]); b = parseFloat(q[2]);
      }
      if (!isFinite(r) || !isFinite(g) || !isFinite(b)) return null;
      return { l: (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255, a: a };
    }

    function recordBleed(ctx, blur, ox, oy) {
      var b = blur > 0 ? blur : 0;
      var o = Math.max(Math.abs(ox || 0), Math.abs(oy || 0));
      if (b <= 0 && o <= 0) return;
      var scale = 1;
      try {
        if (typeof ctx.getTransform === 'function') {
          var m = ctx.getTransform();
          var dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
          var sx = Math.hypot(m.a, m.b) / dpr;
          var sy = Math.hypot(m.c, m.d) / dpr;
          scale = Math.max(1, sx || 1, sy || 1);
        }
      } catch (e) { }
      var bleed = Math.min(96, Math.max(24, Math.ceil((b * 2.5 + o) * scale) + 8));
      ctx.__pwShadowBleed = Math.max(ctx.__pwShadowBleed || 0, bleed);
    }

    p.fillText = function (text, x, y) {
      // 不能 parseFloat(this.font)：'600 40px "Microsoft YaHei"' 取到的是字重 600，
      // 尺寸会变成 600，模糊半径跟着爆掉，阴影摊成一片看不见（2026-11-26 实测 0% 暗像素）。
      var px = /(\d+(?:\.\d+)?)px/.exec(this.font);
      var size = px ? parseFloat(px[1]) : 32;
      if (!text || size < MIN) {
        if (this.shadowBlur > 0) recordBleed(this, this.shadowBlur, this.shadowOffsetX, this.shadowOffsetY);
        return fill.apply(this, arguments);
      }
      if (this.globalAlpha <= 0.02) return fill.apply(this, arguments);
      var c = parseColor(this.fillStyle);
      if (c === null || c.a <= 0.02) return fill.apply(this, arguments);
      var c0 = this.shadowColor, b0 = this.shadowBlur, x0 = this.shadowOffsetX, y0 = this.shadowOffsetY;
      var effA = +(ALPHA * Math.min(1, c.a * 1.4)).toFixed(3);
      var blur = Math.max(2, size * BLUR);
      var dy = size * DY;
      this.shadowColor = (c.l > 0.55 ? 'rgba(0,0,0,' : 'rgba(255,255,255,') + effA + ')';
      this.shadowBlur = blur;
      this.shadowOffsetX = 0;
      this.shadowOffsetY = dy;
      recordBleed(this, Math.max(b0 || 0, blur), Math.max(Math.abs(x0 || 0), 0), Math.max(Math.abs(y0 || 0), Math.abs(dy)));
      var out = fill.apply(this, arguments);
      this.shadowColor = c0; this.shadowBlur = b0; this.shadowOffsetX = x0; this.shadowOffsetY = y0;
      return out;
    };

    if (!p.__pwClearGuard) {
      var origClear = p.clearRect;
      p.clearRect = function (x, y, w, h) {
        var cv = this.canvas;
        var isLyric = cv && (cv.id === 'penguin-lyric-layer' || cv.__pwLyricCanvas === true
          || (typeof window !== 'undefined' && window.__pwIsLyricOnlyPage === true));
        if (isLyric && w > 0 && h > 0) {
          var dpr = (typeof window !== 'undefined' && window.devicePixelRatio) || 1;
          var cw = cv.width / dpr;
          var ch = cv.height / dpr;
          if (cw > 0 && ch > 0 && (x > 1 || y > 1 || w < cw - 2 || h < ch - 2)) {
            var pad = Math.max(24, this.__pwShadowBleed || 0);
            var nx = Math.floor(x - pad);
            var ny = Math.floor(y - pad);
            var nw = Math.ceil(x + w + pad) - nx;
            var nh = Math.ceil(y + h + pad) - ny;
            return origClear.call(this, nx, ny, nw, nh);
          }
        }
        return origClear.apply(this, arguments);
      };
      p.__pwClearGuard = true;
    }
    p.__penguinShadow = true;
  } catch (e) { console.warn('penguin shadow: ' + (e && e.message)); }
})();
