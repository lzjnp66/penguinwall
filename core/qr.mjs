/* Pure-JS zero-dependency QR Code Model 2 encoder (Byte mode, ECC Level M, Versions 1-10).
 * Used locally to render NetEase login QR codes as crisp dark-on-white SVGs without ever sending
 * login codekeys to external QR image services.
 */

const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);

(function initGf() {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEcc(data, eccCount) {
  const gen = rsGeneratorPoly(eccCount);
  const res = new Uint8Array(eccCount);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ res[0];
    for (let j = 0; j < eccCount - 1; j++) res[j] = res[j + 1];
    res[eccCount - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < eccCount; j++) {
        res[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return res;
}

// Level M specifications for Versions 1..10
const VERSION_SPECS = [
  null,
  { version: 1, dataCw: 16, ecPerBlock: 10, blocks: [[1, 16]], align: [] },
  { version: 2, dataCw: 28, ecPerBlock: 16, blocks: [[1, 28]], align: [6, 18] },
  { version: 3, dataCw: 44, ecPerBlock: 26, blocks: [[1, 44]], align: [6, 22] },
  { version: 4, dataCw: 64, ecPerBlock: 18, blocks: [[2, 32]], align: [6, 26] },
  { version: 5, dataCw: 86, ecPerBlock: 24, blocks: [[2, 43]], align: [6, 30] },
  { version: 6, dataCw: 108, ecPerBlock: 16, blocks: [[4, 27]], align: [6, 34] },
  { version: 7, dataCw: 124, ecPerBlock: 18, blocks: [[4, 31]], align: [6, 22, 38] },
  { version: 8, dataCw: 154, ecPerBlock: 22, blocks: [[2, 38], [2, 39]], align: [6, 24, 42] },
  { version: 9, dataCw: 182, ecPerBlock: 22, blocks: [[3, 36], [2, 37]], align: [6, 26, 46] },
  { version: 10, dataCw: 216, ecPerBlock: 26, blocks: [[4, 43], [1, 44]], align: [6, 28, 50] },
];

function chooseSpec(byteLen) {
  for (let v = 1; v < VERSION_SPECS.length; v++) {
    const spec = VERSION_SPECS[v];
    const headerBits = v <= 9 ? (4 + 8) : (4 + 16);
    const totalBits = headerBits + byteLen * 8;
    if (Math.ceil(totalBits / 8) <= spec.dataCw) return spec;
  }
  throw new Error('QR payload too long (' + byteLen + ' bytes, max 213 bytes for V10-M)');
}

function encodeDataCodewords(bytes, spec) {
  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  pushBits(0b0100, 4); // Byte mode
  pushBits(bytes.length, spec.version <= 9 ? 8 : 16);
  for (let i = 0; i < bytes.length; i++) pushBits(bytes[i], 8);

  const maxBits = spec.dataCw * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);
  while (bits.length % 8 !== 0) bits.push(0);

  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (bits.length < maxBits) {
    pushBits(padBytes[padIdx % 2], 8);
    padIdx++;
  }

  const out = new Uint8Array(spec.dataCw);
  for (let i = 0; i < spec.dataCw; i++) {
    let b = 0;
    for (let k = 0; k < 8; k++) b = (b << 1) | bits[i * 8 + k];
    out[i] = b;
  }
  return out;
}

function interleaveBlocks(dataCw, spec) {
  const dataBlocks = [];
  const eccBlocks = [];
  let offset = 0;
  let maxDataLen = 0;

  for (const [count, len] of spec.blocks) {
    for (let i = 0; i < count; i++) {
      const slice = dataCw.subarray(offset, offset + len);
      offset += len;
      dataBlocks.push(slice);
      eccBlocks.push(rsComputeEcc(slice, spec.ecPerBlock));
      if (len > maxDataLen) maxDataLen = len;
    }
  }

  const result = [];
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) result.push(blk[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const ecc of eccBlocks) {
      result.push(ecc[i]);
    }
  }
  return Uint8Array.from(result);
}

function bchFormat(ecBits, maskPattern) {
  const data = ((ecBits & 0x3) << 3) | (maskPattern & 0x7);
  let rem = data << 10;
  const gen = 0x537;
  for (let i = 14; i >= 10; i--) {
    if ((rem >> i) & 1) rem ^= gen << (i - 10);
  }
  return (((data << 10) | rem) ^ 0x5412) & 0x7fff;
}

function bchVersion(version) {
  let rem = version << 12;
  const gen = 0x1f25;
  for (let i = 17; i >= 12; i--) {
    if ((rem >> i) & 1) rem ^= gen << (i - 12);
  }
  return ((version << 12) | rem) & 0x3ffff;
}

function createGrid(size, fill = false) {
  return Array.from({ length: size }, () => new Array(size).fill(fill));
}

function drawFinder(modules, isFn, row, col) {
  const size = modules.length;
  for (let dy = -1; dy <= 7; dy++) {
    for (let dx = -1; dx <= 7; dx++) {
      const y = row + dy;
      const x = col + dx;
      if (y < 0 || y >= size || x < 0 || x >= size) continue;
      const on =
        dy >= 0 && dy <= 6 && dx >= 0 && dx <= 6 &&
        (dy === 0 || dy === 6 || dx === 0 || dx === 6 || (dy >= 2 && dy <= 4 && dx >= 2 && dx <= 4));
      modules[y][x] = on;
      isFn[y][x] = true;
    }
  }
}

function drawAlignment(modules, isFn, cy, cx) {
  for (let dy = -2; dy <= 2; dy++) {
    for (let dx = -2; dx <= 2; dx++) {
      const y = cy + dy;
      const x = cx + dx;
      const on = Math.max(Math.abs(dy), Math.abs(dx)) !== 1;
      modules[y][x] = on;
      isFn[y][x] = true;
    }
  }
}

function drawFunctionPatterns(spec) {
  const size = 21 + 4 * (spec.version - 1);
  const modules = createGrid(size, false);
  const isFn = createGrid(size, false);

  drawFinder(modules, isFn, 0, 0);
  drawFinder(modules, isFn, 0, size - 7);
  drawFinder(modules, isFn, size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    const bit = i % 2 === 0;
    modules[6][i] = bit;
    isFn[6][i] = true;
    modules[i][6] = bit;
    isFn[i][6] = true;
  }

  // Alignment patterns
  const pos = spec.align;
  for (let i = 0; i < pos.length; i++) {
    for (let j = 0; j < pos.length; j++) {
      if ((i === 0 && j === 0) || (i === 0 && j === pos.length - 1) || (i === pos.length - 1 && j === 0)) {
        continue;
      }
      drawAlignment(modules, isFn, pos[i], pos[j]);
    }
  }

  // Dark module
  modules[4 * spec.version + 9][8] = true;
  isFn[4 * spec.version + 9][8] = true;

  // Reserve format info slots
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      isFn[8][i] = true;
      isFn[i][8] = true;
    }
  }
  for (let i = 0; i < 8; i++) {
    isFn[8][size - 1 - i] = true;
    if (i < 7) isFn[size - 1 - i][8] = true;
  }

  // Version info (V7+)
  if (spec.version >= 7) {
    const verBits = bchVersion(spec.version);
    for (let i = 0; i < 18; i++) {
      const bit = ((verBits >> i) & 1) === 1;
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      modules[a][b] = bit;
      isFn[a][b] = true;
      modules[b][a] = bit;
      isFn[b][a] = true;
    }
  }

  return { size, modules, isFn };
}

function drawFormatBits(modules, maskPattern) {
  const size = modules.length;
  // ECC Level M = 0b00
  const fmt = bchFormat(0b00, maskPattern);
  for (let k = 0; k < 15; k++) {
    const bit = ((fmt >> (14 - k)) & 1) === 1;
    // Top-left copy
    if (k < 6) modules[8][k] = bit;
    else if (k === 6) modules[8][7] = bit;
    else if (k === 7) modules[8][8] = bit;
    else if (k === 8) modules[7][8] = bit;
    else modules[14 - k][8] = bit;

    // Bottom-left + top-right copy
    if (k < 7) modules[size - 1 - k][8] = bit;
    else modules[8][size - 15 + k] = bit;
  }
}

function placeCodewords(modules, isFn, codewords) {
  const size = modules.length;
  const totalBits = codewords.length * 8;
  let bitIdx = 0;

  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j;
        const upward = ((right + 1) & 2) === 0;
        const y = upward ? (size - 1 - vert) : vert;
        if (isFn[y][x]) continue;
        let bit = false;
        if (bitIdx < totalBits) {
          bit = ((codewords[bitIdx >> 3] >> (7 - (bitIdx & 7))) & 1) === 1;
          bitIdx++;
        }
        modules[y][x] = bit;
      }
    }
  }
}

function maskCond(mask, y, x) {
  switch (mask) {
    case 0: return (y + x) % 2 === 0;
    case 1: return y % 2 === 0;
    case 2: return x % 3 === 0;
    case 3: return (y + x) % 3 === 0;
    case 4: return (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0;
    case 5: return ((y * x) % 2) + ((y * x) % 3) === 0;
    case 6: return (((y * x) % 2) + ((y * x) % 3)) % 2 === 0;
    case 7: return (((y + x) % 2) + ((y * x) % 3)) % 2 === 0;
    default: return false;
  }
}

function applyMask(baseModules, isFn, maskPattern) {
  const size = baseModules.length;
  const out = createGrid(size, false);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      out[y][x] = isFn[y][x] ? baseModules[y][x] : (baseModules[y][x] !== maskCond(maskPattern, y, x));
    }
  }
  drawFormatBits(out, maskPattern);
  return out;
}

function penaltyScore(modules) {
  const size = modules.length;
  let score = 0;

  // 1. Adjacent same-color runs in rows and columns
  for (let y = 0; y < size; y++) {
    let runColor = modules[y][0];
    let runLen = 1;
    for (let x = 1; x < size; x++) {
      if (modules[y][x] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = modules[y][x];
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }

  for (let x = 0; x < size; x++) {
    let runColor = modules[0][x];
    let runLen = 1;
    for (let y = 1; y < size; y++) {
      if (modules[y][x] === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) score += 3 + (runLen - 5);
        runColor = modules[y][x];
        runLen = 1;
      }
    }
    if (runLen >= 5) score += 3 + (runLen - 5);
  }

  // 2. 2x2 blocks of same color
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const c = modules[y][x];
      if (c === modules[y][x + 1] && c === modules[y + 1][x] && c === modules[y + 1][x + 1]) {
        score += 3;
      }
    }
  }

  // 3. Finder-like patterns (1:1:3:1:1 with 4 light modules before or after)
  const checkLine = (getBit) => {
    for (let i = 0; i <= size - 11; i++) {
      const p1 = getBit(i) && !getBit(i + 1) && getBit(i + 2) && getBit(i + 3) && getBit(i + 4)
        && !getBit(i + 5) && getBit(i + 6)
        && !getBit(i + 7) && !getBit(i + 8) && !getBit(i + 9) && !getBit(i + 10);
      const p2 = !getBit(i) && !getBit(i + 1) && !getBit(i + 2) && !getBit(i + 3)
        && getBit(i + 4) && !getBit(i + 5) && getBit(i + 6) && getBit(i + 7) && getBit(i + 8)
        && !getBit(i + 9) && getBit(i + 10);
      if (p1 || p2) score += 40;
    }
  };
  for (let y = 0; y < size; y++) checkLine((x) => modules[y][x]);
  for (let x = 0; x < size; x++) checkLine((y) => modules[y][x]);

  // 4. Dark module proportion
  let dark = 0;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (modules[y][x]) dark++;
    }
  }
  const percent = (dark * 100) / (size * size);
  const k = Math.floor(Math.abs(percent - 50) / 5);
  score += k * 10;

  return score;
}

export function encodeQrMatrix(text) {
  const input = String(text || '');
  if (!input) throw new Error('QR payload is empty');
  const bytes = Buffer.from(input, 'utf8');
  const spec = chooseSpec(bytes.length);
  const dataCw = encodeDataCodewords(bytes, spec);
  const allCw = interleaveBlocks(dataCw, spec);

  const { size, modules, isFn } = drawFunctionPatterns(spec);
  placeCodewords(modules, isFn, allCw);

  let bestMask = 0;
  let bestModules = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask++) {
    const candidate = applyMask(modules, isFn, mask);
    const score = penaltyScore(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestMask = mask;
      bestModules = candidate;
    }
  }

  return {
    version: spec.version,
    size,
    mask: bestMask,
    modules: bestModules,
  };
}

function escapeAttr(text) {
  return String(text || '')
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export function renderQrSvg(text, { quiet = 4, label = '登录二维码' } = {}) {
  const q = Math.max(2, Math.min(8, Number(quiet) || 4));
  const { size, modules } = encodeQrMatrix(text);
  const total = size + q * 2;
  const parts = [];

  for (let y = 0; y < size; y++) {
    let runStart = -1;
    for (let x = 0; x <= size; x++) {
      const dark = x < size && modules[y][x];
      if (dark && runStart < 0) {
        runStart = x;
      } else if (!dark && runStart >= 0) {
        const len = x - runStart;
        parts.push('M' + (runStart + q) + ',' + (y + q) + 'h' + len + 'v1h-' + len + 'z');
        runStart = -1;
      }
    }
  }

  return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + total + ' ' + total
    + '" shape-rendering="crispEdges" stroke="none" role="img" aria-label="' + escapeAttr(label) + '">'
    + '<rect width="' + total + '" height="' + total + '" fill="#ffffff" stroke="none"/>'
    + '<path fill="#000000" stroke="none" d="' + parts.join('') + '"/>'
    + '</svg>';
}
