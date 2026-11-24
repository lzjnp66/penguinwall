// M29 收尾第七步：palette 命中判定——**接受等价颜色写法，但仍必须命中画像真色值**。
//
// 为什么改：第七步燃产物 G-ran-e 判 FAIL，实测不是产品没上色，是判据口径缺口。
//   画像 palette = ["#f45a28","#0e5d75","#f2efe6"]
//   脚本里写的是 rgb(244,90,40) / rgb(14,93,117) / rgb(242,239,230)
//   逐通道换算：244=F4 90=5A 40=28 → #f45a28，三个色**一个不差全用上了**。
//   原判据 `script.includes(hex)` 是纯字符串包含，认不出等价的 rgb()/rgba() 写法。
//
// 🚨 这不是放宽判据：意图「画像的 palette 真被脚本用上」一字未动，
//    仍然逐个色值比对 RGB 三通道，只是把「同一颜色的不同 CSS 写法」算作命中。
//    **不接受「脚本里有任意颜色」这种糊弄**——必须等于画像给的那个色。
//
// 支持：#rgb / #rrggbb（大小写不敏感）、rgb(r,g,b)、rgba(r,g,b,a)、
//       通道间任意空白、百分比形式的 rgb（如 rgb(95.7%,35.3%,15.7%)，按 255 折算四舍五入）。
// 不支持（如实不命中）：hsl()/hsla()、颜色关键字、var()——这些无法在不执行 CSS 的前提下
//    可靠等价判定，宁可判不命中也不猜。若将来模型改用 hsl，需另加换算并单独登记。

/** #rgb / #rrggbb → [r,g,b]；不合法返回 null。 */
export function hexToRgb(hex) {
  const s = String(hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(s)) {
    return [0, 1, 2].map((i) => parseInt(s[i] + s[i], 16));
  }
  if (/^[0-9a-fA-F]{6}$/.test(s)) {
    return [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16));
  }
  return null;
}

/** 脚本里所有 rgb()/rgba() 的 RGB 三通道（百分比按 255 折算）。 */
export function rgbTriplesIn(script) {
  const out = [];
  const re = /rgba?\(\s*([^)]*)\)/gi;
  let m;
  while ((m = re.exec(String(script || ''))) !== null) {
    const parts = m[1].split(',').map((x) => x.trim());
    if (parts.length < 3) continue;
    const ch = parts.slice(0, 3).map((p) => {
      if (/%$/.test(p)) return Math.round(parseFloat(p) * 255 / 100);
      const n = Number(p);
      return Number.isFinite(n) ? Math.round(n) : NaN;
    });
    if (ch.some((n) => !Number.isFinite(n) || n < 0 || n > 255)) continue;
    out.push(ch);
  }
  return out;
}

/**
 * 返回 palette 中**真被脚本用上**的那些色（原样返回画像给的字符串，便于报告）。
 * 命中口径：hex 原样出现（大小写不敏感）或脚本里存在 RGB 三通道完全相等的 rgb()/rgba()。
 */
export function paletteHits(palette, script) {
  const text = String(script || '');
  const lower = text.toLowerCase();
  const triples = rgbTriplesIn(text);
  return (palette || []).filter((c) => {
    const raw = String(c || '').trim();
    if (!raw) return false;
    if (lower.includes(raw.toLowerCase())) return true;   // hex 原样（含 #）
    const rgb = hexToRgb(raw);
    if (!rgb) return false;
    return triples.some((t) => t[0] === rgb[0] && t[1] === rgb[1] && t[2] === rgb[2]);
  });
}
