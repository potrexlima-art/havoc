/**
 * Minimal pure-TypeScript QR Code generator (Byte mode, EC level L, Versions 1–6)
 * so offline Hotspot pairing QR codes render crisply in SVG with zero external deps.
 */

const EXP_TABLE = new Uint8Array(512);
const LOG_TABLE = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    EXP_TABLE[i] = x;
    EXP_TABLE[i + 255] = x;
    LOG_TABLE[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return EXP_TABLE[LOG_TABLE[a] + LOG_TABLE[b]];
}

function rsGeneratorPoly(ecLen: number): number[] {
  let poly = [1];
  for (let i = 0; i < ecLen; i++) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = EXP_TABLE[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsEncode(data: number[], ecLen: number): number[] {
  const gen = rsGeneratorPoly(ecLen);
  const res = new Array(data.length + ecLen).fill(0);
  for (let i = 0; i < data.length; i++) res[i] = data[i];
  for (let i = 0; i < data.length; i++) {
    const coef = res[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j++) {
        res[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return res.slice(data.length);
}

// Version 1..6 EC-L table: [version, dataCodewords, ecCodewords, alignmentCenters]
const VERSION_TABLE: Array<[number, number, number, number[]]> = [
  [1, 19, 7, []],
  [2, 34, 10, [6, 18]],
  [3, 55, 15, [6, 22]],
  [4, 80, 20, [6, 26]],
  [5, 108, 26, [6, 30]],
  [6, 136, 18, [6, 34]], // 2 blocks of (68 data + 18 ec) for V6-L
];

function chooseVersion(byteLen: number): number {
  for (const [ver, dataCw] of VERSION_TABLE) {
    // 4-bit mode + 8-bit length + bytes + 4-bit terminator
    const neededBits = 12 + byteLen * 8;
    if (neededBits <= dataCw * 8) return ver;
  }
  return 6;
}

function encodeCodewords(bytes: Uint8Array, ver: number): number[] {
  const [, totalDataCw, ecCw] = VERSION_TABLE[ver - 1];
  const bits: number[] = [];
  const pushBits = (val: number, len: number) => {
    for (let i = len - 1; i >= 0; i--) bits.push((val >> i) & 1);
  };

  pushBits(0b0100, 4); // Byte mode
  const maxBytes = Math.min(bytes.length, totalDataCw - 2);
  pushBits(maxBytes, 8);
  for (let i = 0; i < maxBytes; i++) pushBits(bytes[i], 8);
  pushBits(0, Math.min(4, totalDataCw * 8 - bits.length));
  while (bits.length % 8 !== 0) bits.push(0);

  const dataCw: number[] = [];
  for (let i = 0; i < bits.length; i += 8) {
    let b = 0;
    for (let j = 0; j < 8; j++) b = (b << 1) | bits[i + j];
    dataCw.push(b);
  }
  let padIdx = 0;
  while (dataCw.length < totalDataCw) {
    dataCw.push(padIdx % 2 === 0 ? 0xec : 0x11);
    padIdx++;
  }

  if (ver === 6) {
    const b1 = dataCw.slice(0, 68);
    const b2 = dataCw.slice(68, 136);
    const ec1 = rsEncode(b1, ecCw);
    const ec2 = rsEncode(b2, ecCw);
    const out: number[] = [];
    for (let i = 0; i < 68; i++) {
      out.push(b1[i], b2[i]);
    }
    for (let i = 0; i < ecCw; i++) {
      out.push(ec1[i], ec2[i]);
    }
    return out;
  }

  const ec = rsEncode(dataCw, ecCw);
  return [...dataCw, ...ec];
}

// Precomputed 15-bit format strings for EC Level L (01) and Mask 0..7
const FORMAT_BITS_L = [
  0x77c4, 0x72f3, 0x7daa, 0x789d, 0x662f, 0x6318, 0x6c41, 0x6976,
];

export interface QrMatrix {
  size: number;
  modules: boolean[][];
}

export function generateQrMatrix(text: string): QrMatrix {
  const bytes = new TextEncoder().encode(text);
  const ver = chooseVersion(bytes.length);
  const size = ver * 4 + 17;
  const codewords = encodeCodewords(bytes, ver);

  const grid: Array<Array<boolean | null>> = Array.from({ length: size }, () =>
    Array<boolean | null>(size).fill(null),
  );

  const setFixed = (r: number, c: number, val: boolean) => {
    if (r >= 0 && r < size && c >= 0 && c < size) grid[r][c] = val;
  };

  const drawFinder = (r0: number, c0: number) => {
    for (let r = -1; r <= 7; r++) {
      for (let c = -1; c <= 7; c++) {
        if (r === -1 || r === 7 || c === -1 || c === 7) {
          setFixed(r0 + r, c0 + c, false);
        } else {
          const on =
            r === 0 ||
            r === 6 ||
            c === 0 ||
            c === 6 ||
            (r >= 2 && r <= 4 && c >= 2 && c <= 4);
          setFixed(r0 + r, c0 + c, on);
        }
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    setFixed(6, i, i % 2 === 0);
    setFixed(i, 6, i % 2 === 0);
  }

  // Alignment patterns
  const centers = VERSION_TABLE[ver - 1][3];
  for (const r0 of centers) {
    for (const c0 of centers) {
      if (grid[r0][c0] !== null) continue;
      for (let r = -2; r <= 2; r++) {
        for (let c = -2; c <= 2; c++) {
          const on =
            Math.abs(r) === 2 || Math.abs(c) === 2 || (r === 0 && c === 0);
          setFixed(r0 + r, c0 + c, on);
        }
      }
    }
  }

  // Dark module & reserve format info
  setFixed(4 * ver + 9, 8, true);
  for (let i = 0; i < 9; i++) {
    if (grid[8][i] === null) grid[8][i] = false;
    if (grid[i][8] === null) grid[i][8] = false;
  }
  for (let i = size - 8; i < size; i++) {
    if (grid[8][i] === null) grid[8][i] = false;
    if (grid[i][8] === null) grid[i][8] = false;
  }

  // Place data bits (mask 0: (r + c) % 2 === 0)
  const bitStream: boolean[] = [];
  for (const cw of codewords) {
    for (let b = 7; b >= 0; b--) bitStream.push(((cw >> b) & 1) === 1);
  }

  let bitIdx = 0;
  let up = true;
  const fixedMask = grid.map((row) => row.map((v) => v !== null));

  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const r = up ? size - 1 - step : step;
      for (let dc = 0; dc < 2; dc++) {
        const c = col - dc;
        if (fixedMask[r][c]) continue;
        const raw = bitIdx < bitStream.length ? bitStream[bitIdx++] : false;
        const invert = (r + c) % 2 === 0;
        grid[r][c] = invert ? !raw : raw;
      }
    }
    up = !up;
  }

  // Apply format info for EC-L mask 0
  const fmt = FORMAT_BITS_L[0];
  for (let i = 0; i < 15; i++) {
    const bit = ((fmt >> i) & 1) === 1;
    if (i < 6) grid[i][8] = bit;
    else if (i < 8) grid[i + 1][8] = bit;
    else grid[size - 15 + i][8] = bit;

    if (i < 8) grid[8][size - 1 - i] = bit;
    else if (i < 9) grid[8][15 - i] = bit;
    else grid[8][14 - i] = bit;
  }

  return {
    size,
    modules: grid.map((row) => row.map((v) => Boolean(v))),
  };
}
