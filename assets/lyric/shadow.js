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

    function lum(style) {
      var s = String(style || '').trim();
      var r, g, b;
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
        if (q.length > 3 && parseFloat(q[3]) === 0) return null;   // 全透明，不用画
        r = parseFloat(q[0]); g = parseFloat(q[1]); b = parseFloat(q[2]);
      }
      if (!isFinite(r) || !isFinite(g) || !isFinite(b)) return null;
      return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
    }

    p.fillText = function (text, x, y) {
      // 不能 parseFloat(this.font)：'600 40px "Microsoft YaHei"' 取到的是字重 600，
      // 尺寸会变成 600，模糊半径跟着爆掉，阴影摊成一片看不见（2026-11-26 实测 0% 暗像素）。
      var px = /(\d+(?:\.\d+)?)px/.exec(this.font);
      var size = px ? parseFloat(px[1]) : 32;
      if (!text || size < MIN) return fill.apply(this, arguments);
      var l = lum(this.fillStyle);
      if (l === null) return fill.apply(this, arguments);
      var c0 = this.shadowColor, b0 = this.shadowBlur, x0 = this.shadowOffsetX, y0 = this.shadowOffsetY;
      this.shadowColor = (l > 0.55 ? 'rgba(0,0,0,' : 'rgba(255,255,255,') + ALPHA + ')';
      this.shadowBlur = Math.max(2, size * BLUR);
      this.shadowOffsetX = 0;
      this.shadowOffsetY = size * DY;
      var out = fill.apply(this, arguments);
      this.shadowColor = c0; this.shadowBlur = b0; this.shadowOffsetX = x0; this.shadowOffsetY = y0;
      return out;
    };
    p.__penguinShadow = true;
  } catch (e) { console.warn('penguin shadow: ' + (e && e.message)); }
})();
