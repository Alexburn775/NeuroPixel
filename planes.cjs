'use strict';
// SP02: reversible byte-plane transform for MIX segments.
// The output is an intermediate stream, not a complete archive: magic SP02,
// stride (u16LE), original size (u32LE), one predictor mode per column,
// then residuals in column-major order. A terminal MIX codec compresses the
// whole intermediate stream. The inverse validates every header field before
// reconstructing the segment.
const MAGIC = 'SP02';
const HEADER = 10;
const MAX_STRIDE = 256;

function valid(ok) {
  if (!ok) throw Error('Повреждено преобразование SP');
}

function detectStride(a) {
  const n = a.length;
  if (n < 4) return 1;
  const max = Math.min(MAX_STRIDE, Math.floor(n / 2));
  const samples = Math.min(8192, Math.max(1, n - max));
  const scores = new Uint32Array(MAX_STRIDE + 1);
  for (let i = 0; i < samples; i++) {
    const j = Math.floor(i * (n - max) / samples);
    const x = a[j];
    for (let d = 1; d <= max; d++) if (x === a[j + d]) scores[d]++;
  }
  let best = 1;
  let mx = -1;
  for (let d = 1; d <= max; d++) if (scores[d] > mx) { mx = scores[d]; best = d; }
  return best;
}

function predictMode(a, column, stride) {
  const bins = new Uint32Array(1024);
  const step = Math.max(1, Math.floor(a.length / (stride * 16384)));
  for (let k = column + 2 * stride; k < a.length; k += step * stride) {
    const x = a[k];
    const p = a[k - stride];
    const q = a[k - 2 * stride];
    bins[x]++;
    bins[256 + ((x - p) & 255)]++;
    bins[512 + (x ^ p)]++;
    bins[768 + ((x - 2 * p + q) & 255)]++;
  }
  let best = 0;
  let mx = -Infinity;
  for (let mode = 0; mode < 4; mode++) {
    let score = 0;
    for (let i = 0; i < 256; i++) {
      const count = bins[mode * 256 + i];
      if (count) score += count * Math.log2(count);
    }
    if (score > mx) { mx = score; best = mode; }
  }
  return best;
}

function transform(input, stride = detectStride(input)) {
  const n = input.length;
  valid(Number.isInteger(stride) && stride >= 1 && stride <= MAX_STRIDE);
  const out = new Uint8Array(HEADER + stride + n);
  const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
  out.set([83, 80, 48, 50]); // SP02
  view.setUint16(4, stride, true);
  view.setUint32(6, n, true);

  let w = HEADER + stride;
  for (let j = 0; j < stride; j++) {
    const mode = j < n ? predictMode(input, j, stride) : 0;
    out[HEADER + j] = mode;
    let prev = 0;
    let prev2 = 0;
    for (let k = j; k < n; k += stride) {
      const x = input[k];
      out[w++] = mode === 0 ? x :
        mode === 1 ? (x - prev) & 255 :
        mode === 2 ? x ^ prev :
        (x - 2 * prev + prev2) & 255;
      prev2 = prev;
      prev = x;
    }
  }
  valid(w === out.length);
  return out;
}

function inverse(input, originalSize) {
  const n = originalSize;
  valid(Number.isSafeInteger(n) && n >= 0 && n <= 128000000);
  valid(input.length >= HEADER);
  valid(input[0] === 83 && input[1] === 80 && input[2] === 48 && input[3] === 50);
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  const stride = view.getUint16(4, true);
  valid(stride >= 1 && stride <= MAX_STRIDE);
  valid(view.getUint32(6, true) === n);
  valid(input.length === HEADER + stride + n);

  const out = new Uint8Array(n);
  let r = HEADER + stride;
  for (let j = 0; j < stride; j++) {
    const mode = input[HEADER + j];
    valid(mode <= 3);
    let prev = 0;
    let delta = 0;
    if (mode === 0) {
      for (let i = j; i < n; i += stride) out[i] = input[r++];
    } else if (mode === 1) {
      for (let i = j; i < n; i += stride) out[i] = prev = (prev + input[r++]) & 255;
    } else if (mode === 2) {
      for (let i = j; i < n; i += stride) out[i] = prev ^= input[r++];
    } else {
      for (let i = j; i < n; i += stride) {
        delta = (delta + input[r++]) & 255;
        out[i] = prev = (prev + delta) & 255;
      }
    }
  }
  valid(r === input.length);
  return out;
}

module.exports = { transform, inverse, detectStride, HEADER, MAX_STRIDE };
