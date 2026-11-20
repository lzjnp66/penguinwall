// M30 像素判据：ffmpeg 把 PNG 解成 rgba，再按区域统计。
// 抄自 m30/spike/px.mjs 的解码路，但判据换成「白底窗口上的歌词描边」：
//   - white   ：min(r,g,b) >= 235（记事本/白底窗的纸面）
//   - cyan    ：b>=190 && g>=140 && b-r>=25（内置渲染器当前行 #8fe6ff/#b6f0ff + 青色光晕）
//   - color   ：max-min>=40 && max>=90（其它彩色描边/光晕）
//   - dark    ：max<=120（暗描边；记事本自己的光标/菜单字也是暗的，所以对照组判据不用 dark）
//   - uniformDark：max<=70 && max-min<=12（万一记事本开了深色主题，纸面是均匀深灰）
// 用法：
//   node px.mjs <png> [--band y0,y1] [--x x0,x1]     区域用 0..1 的比例
//   import { decode, regionStats, loadPng } from './px.mjs'
import { execFileSync } from 'node:child_process';
import { ffmpeg as ff } from '../lib/env.mjs';

/** 解 PNG → { w, h, data: Buffer(rgba) }。尺寸从 ffmpeg 的 stderr 里拿（-i 不带输出必然报错）。 */
export function loadPng(file) {
  let w = 0, h = 0;
  try {
    execFileSync(ff, ['-hide_banner', '-i', file], { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (e) {
    const m = /, (\d{2,5})x(\d{2,5})/.exec(String(e.stderr || ''));
    if (m) { w = +m[1]; h = +m[2]; }
  }
  const data = execFileSync(
    ff, ['-hide_banner', '-loglevel', 'error', '-i', file, '-f', 'rawvideo', '-pix_fmt', 'rgba', '-'],
    { maxBuffer: 512 * 1024 * 1024 });
  if (!w || !h) {
    if (data.length % 4 !== 0) throw new Error('px: bad raw size for ' + file);
    // 没解析到尺寸时按 16:9 常见分辨率猜不如直接报错：调用方都该拿到真实尺寸。
    throw new Error('px: cannot read dimensions of ' + file);
  }
  if (data.length !== w * h * 4) throw new Error('px: raw ' + data.length + ' != ' + (w * h * 4) + ' for ' + file);
  return { w, h, data };
}

/**
 * 区域统计。x/y 都是 0..1 比例（相对整张图）。
 * 返回各计数与占比；content = cyan+color+dark（「白纸上不该有的东西」）。
 */
export function regionStats(img, x0, y0, x1, y1) {
  const { w, h, data } = img;
  const lx = Math.max(0, Math.floor(x0 * w)), rx = Math.min(w, Math.ceil(x1 * w));
  const ty = Math.max(0, Math.floor(y0 * h)), by = Math.min(h, Math.ceil(y1 * h));
  let total = 0, white = 0, cyan = 0, color = 0, dark = 0, uniformDark = 0, bright = 0;
  for (let y = ty; y < by; y++) {
    for (let x = lx; x < rx; x++) {
      const i = (y * w + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      const max = Math.max(r, g, b), min = Math.min(r, g, b);
      total++;
      if (b >= 190 && g >= 140 && b - r >= 25) cyan++;
      else if (max <= 120) dark++;
      else if (max - min >= 40 && max >= 90) color++;
      else if (min >= 235) white++;
      if (max <= 70 && max - min <= 12) uniformDark++;
      if (min >= 160) bright++; // 深色主题记事本上的亮字退路判据
    }
  }
  const ratio = (n) => (total ? n / total : 0);
  return {
    total, white, cyan, color, dark, uniformDark, bright,
    content: cyan + color + dark,
    rWhite: ratio(white), rCyan: ratio(cyan), rColor: ratio(color), rDark: ratio(dark),
    rUniformDark: ratio(uniformDark), rContent: ratio(cyan + color + dark), rBright: ratio(bright),
    rInk: ratio(cyan + color), // 彩色描边（不含暗色）：对照组判据用它，避开记事本光标
  };
}

/** 整屏截图里「歌词带」的默认取法：工作区高度的 68%..93%，横向避开两侧 10%（滚动条/边缘）。 */
export function lyricBand(screen) {
  const wa = screen.workingArea, b = screen.bounds;
  const y0 = (wa.y + wa.height * 0.68 - b.y) / b.height;
  const y1 = (wa.y + wa.height * 0.93 - b.y) / b.height;
  return { x0: 0.10, y0, x1: 0.90, y1 };
}

export function statsOf(file, band) {
  const img = loadPng(file);
  const s = regionStats(img, band.x0, band.y0, band.x1, band.y1);
  s.w = img.w; s.h = img.h; s.file = file;
  return s;
}

/**
 * 窄带歌词描边计数：内置渲染器当前行 #8fe6ff / 光晕 #b6f0ff（亮青白：b≥240 g≥200 b−r≥30 r≥80）。
 * 给彩色网页壁纸（极光雪原）用——宽带的 cyan/color 会把极光本身当歌词；这个窄带只认真正的笔画。
 * 白底记事本上同样适用（Alma 聊天窗的深色文字/链接蓝 b<240 不匹配）。
 */
export function lyricCyanOf(file, band) {
  const img = loadPng(file);
  const { w, h, data } = img;
  const lx = Math.max(0, Math.floor(band.x0 * w)), rx = Math.min(w, Math.ceil(band.x1 * w));
  const ty = Math.max(0, Math.floor(band.y0 * h)), by = Math.min(h, Math.ceil(band.y1 * h));
  let n = 0, total = 0;
  for (let y = ty; y < by; y++) {
    for (let x = lx; x < rx; x++) {
      const i = (y * w + x) * 4;
      const r = data[i], g = data[i + 1], b = data[i + 2];
      total++;
      if (b >= 240 && g >= 200 && b - r >= 30 && r >= 80) n++;
    }
  }
  return { n, total, r: total ? n / total : 0, w, h, file };
}

/**
 * 粗笔画歌词计数：cyan 像素且左右相邻也是 cyan（横向 ≥3px 的实心笔画）。
 * 为什么不用裸 cyan：Win11 记事本会恢复用户自己的会话标签，里面的 ClearType 文字
 * 带 1px 宽的蓝/橙彩色 fringe（如 (138,213,249)），裸 cyan 会把用户的文字当歌词
 * （上一轮 overlay-off.png 的 824 个「ink」全是一行用户文本的 fringe）。
 * 歌词是大号实心笔画（≥3px），fringe 只有 1px——横向厚度一刀切开。
 * 实测：overlay-on=0.0239、overlay-off=0、focus-back=0.0352。
 */
export function lyricInkOf(file, band) {
  const img = loadPng(file);
  const { w, h, data } = img;
  const lx = Math.max(0, Math.floor(band.x0 * w)), rx = Math.min(w, Math.ceil(band.x1 * w));
  const ty = Math.max(0, Math.floor(band.y0 * h)), by = Math.min(h, Math.ceil(band.y1 * h));
  const cy = (x, y) => {
    if (x < 0 || x >= w || y < 0 || y >= h) return false;
    const i = (y * w + x) * 4;
    return data[i + 2] >= 190 && data[i + 1] >= 140 && data[i + 2] - data[i] >= 25;
  };
  let n = 0, thin = 0, total = 0;
  for (let y = ty; y < by; y++) {
    for (let x = lx; x < rx; x++) {
      total++;
      if (cy(x, y)) { if (cy(x - 1, y) && cy(x + 1, y)) n++; else thin++; }
    }
  }
  return { n, thin, total, r: total ? n / total : 0, w, h, file };
}

// ---------------------------------------------------------------- CLI
if (process.argv[1] && process.argv[1].replace(/\\/g, '/').endsWith('/px.mjs') && process.argv.length > 2) {
  const file = process.argv[2];
  let band = { x0: 0, y0: 0, x1: 1, y1: 1 };
  const bi = process.argv.indexOf('--band');
  if (bi > 0) { const [a, b] = process.argv[bi + 1].split(',').map(Number); band.y0 = a; band.y1 = b; }
  const xi = process.argv.indexOf('--x');
  if (xi > 0) { const [a, b] = process.argv[xi + 1].split(',').map(Number); band.x0 = a; band.x1 = b; }
  const s = statsOf(file, band);
  const pct = (n) => (100 * n).toFixed(3) + '%';
  console.log(JSON.stringify({
    file, w: s.w, h: s.h, band, total: s.total,
    white: pct(s.rWhite), cyan: pct(s.rCyan), color: pct(s.rColor), dark: pct(s.rDark),
    uniformDark: pct(s.rUniformDark), content: pct(s.rContent), ink: pct(s.rInk),
  }));
}