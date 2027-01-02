'use strict';
// NP1-M2. Binary context mixing with a bounded multi-candidate match chain.
// This is a separate stream format from NP1-M: existing NP1-M streams remain
// readable by match.cjs. The decoder rebuilds the same chain from bytes it has
// already decoded, so candidate positions are never stored in the stream.
const tables = require('./tables.json');
const squash = Uint16Array.from(tables.sigmoid);
const stretch = Int16Array.from(tables.log);
const clamp = (n, l, h) => Math.min(h, Math.max(l, n));

const CONTEXTS = 7;
const MATCH_FEATURES = 3;
const FEATURES = CONTEXTS + MATCH_FEATURES;
const MAX_CANDIDATES = 4;
const CHAIN_SCAN = 8;
const BACK_SCAN = 64;
const HEAD_BITS = 21;
const RING_BITS = 22;
const RING_SIZE = 1 << RING_BITS;
const RING_MASK = RING_SIZE - 1;

function matchStrength(streak) {
  return 120 + 42 * (31 - Math.clz32(Math.min(streak || 1, 1024)));
}

function match2Code(input, size, progress, onlySmaller = false) {
  const reading = size !== undefined;
  const n = reading ? size : input.length;
  const limited = !reading && onlySmaller;
  if (limited && n <= 4) return input;

  const result = new Uint8Array(reading || limited ? n : (n * 2 + 16));
  let out = 0;
  let pos = 0;
  let low = 0;
  let high = 0xffffffff;
  let x = 0;

  function take() {
    if (pos >= input.length) throw Error('Короткий поток NP1-M2');
    return input[pos++];
  }
  if (reading) for (let j = 0; j < 4; j++) x = (x * 256 + take()) >>> 0;

  const banks = [512, 131072, 8388608, 8388608, 8388608, 8388608, 8388608]
    .map(size => new Uint8Array(size));
  const weights = new Int32Array(256 * FEATURES);
  const adjust = new Int32Array(256 * 33);
  const initialWeights = [410, 715, 715, 715, 715, 715, 715, 2400, 1200, 1200];
  for (let k = 0; k < weights.length; k++) weights[k] = initialWeights[k % FEATURES];

  const idx = new Uint32Array(CONTEXTS);
  const features = new Int32Array(FEATURES);
  const head = new Uint32Array(1 << HEAD_BITS);
  const prev = new Uint32Array(RING_SIZE);
  const candPtr = new Uint32Array(MAX_CANDIDATES);
  const candVal = new Uint8Array(MAX_CANDIDATES);
  const candStreak = new Uint32Array(MAX_CANDIDATES);
  const candActive = new Uint8Array(MAX_CANDIDATES);
  let candCount = 0;

  const past = reading ? result : input;
  let hist = 0;
  let older = 0;

  function selectCandidates(i, oldHead, a) {
    candCount = 0;
    candActive.fill(0);
    if (i < 4) return;

    const found = [];
    let p = oldHead;
    let scanned = 0;
    while (p && scanned < CHAIN_SCAN && i - p < RING_SIZE - 1) {
      scanned++;
      if (p >= 4 && p < i &&
          past[p - 1] === a &&
          past[p - 2] === ((hist >>> 8) & 255) &&
          past[p - 3] === ((hist >>> 16) & 255) &&
          past[p - 4] === (hist >>> 24)) {
        let back = 4;
        const limit = Math.min(BACK_SCAN, p, i);
        while (back < limit && past[p - 1 - back] === past[i - 1 - back]) back++;
        found.push({ ptr: p, back, dist: i - p });
      }
      p = prev[p & RING_MASK];
    }
    if (!found.length) return;

    found.sort((u, v) => (v.back - u.back) || (u.dist - v.dist));
    const seen = new Set();
    for (const item of found) {
      const value = past[item.ptr];
      if (value === undefined || seen.has(value)) continue;
      seen.add(value);
      candPtr[candCount] = item.ptr;
      candVal[candCount] = value;
      candStreak[candCount] = 4 + item.back;
      candActive[candCount] = 1;
      candCount++;
      if (candCount === MAX_CANDIDATES) break;
    }
  }

  for (let i = 0; i < n; i++) {
    if (progress && !(i % 262144)) progress(i, n);

    const a = hist & 255;
    const b = hist & 65535;
    const c3 = hist & 0xffffff;
    const h3 = Math.imul(c3, 0x9e3779b1) >>> 18;
    const h4 = Math.imul(hist, 0x9e3779b1) >>> 18;
    const h6 = Math.imul(hist ^ Math.imul(older & 0xffff, 0x85ebca6b), 0xc2b2ae35) >>> 18;
    const h8 = Math.imul(hist ^ Math.imul(older, 0x85ebca6b), 0xc2b2ae35) >>> 18;

    if (i >= 4) {
      const key = (Math.imul(hist, 0x9e3779b1) >>> 11) & ((1 << HEAD_BITS) - 1);
      const oldHead = head[key];
      if (!candCount) selectCandidates(i, oldHead, a);
      head[key] = i;
      prev[i & RING_MASK] = oldHead;
    }

    const candidateValue = new Uint8Array(MAX_CANDIDATES);
    let node = 1;
    for (let j = 7; j >= 0; j--) {
      idx[0] = node * 2;
      idx[1] = (a * 256 + node) * 2;
      idx[2] = ((b & 16383) * 256 + node) * 2;
      idx[3] = (h3 * 256 + node) * 2;
      idx[4] = (h4 * 256 + node) * 2;
      idx[5] = (h6 * 256 + node) * 2;
      idx[6] = (h8 * 256 + node) * 2;

      const unit = (a >> 3) * 8 + j;
      const w = unit * FEATURES;
      let logit = 0;
      for (let k = 0; k < CONTEXTS; k++) {
        const c = banks[k];
        const t = idx[k];
        const f = stretch[c[t + 1]] - stretch[c[t]];
        features[k] = f;
        logit += weights[w + k] * f;
      }

      let best = 0;
      let second = 0;
      let vote = 0;
      let seenBest = false;
      let seenSecond = false;
      for (let k = 0; k < candCount; k++) {
        if (!candActive[k]) continue;
        const guess = (candVal[k] >>> j) & 1;
        const signed = (guess ? 1 : -1) * matchStrength(candStreak[k]);
        candidateValue[k] = guess;
        if (!seenBest) {
          best = signed;
          seenBest = true;
        } else if (!seenSecond) {
          second = signed;
          seenSecond = true;
        }
        vote += signed;
        if (k === MAX_CANDIDATES - 1) break;
      }
      features[7] = best;
      features[8] = second;
      features[9] = clamp(vote, -4096, 4096);

      for (let k = 7; k < FEATURES; k++) logit += weights[w + k] * features[k];

      const p0 = squash[clamp(768 + (logit >> 12), 0, 1536)];
      const slot = unit * 33 + ((p0 + 512) >> 10);
      const p = clamp(p0 + (adjust[slot] >> 6), 1, 32767);
      const split = low + Math.floor((high - low) * p / 32768);
      const bit = reading ? +(x <= split) : ((input[i] >>> j) & 1);

      for (let k = 0; k < candCount; k++) {
        if (candActive[k] && candidateValue[k] !== bit) candActive[k] = 0;
      }

      if (bit) high = split; else low = split + 1;
      while ((low >>> 24) === (high >>> 24)) {
        if (reading) {
          x = ((x << 8) | take()) >>> 0;
        } else {
          if (limited && out + 5 >= n) return input;
          if (out + 4 >= result.length) throw Error('Превышен размер потока');
          result[out++] = low >>> 24;
        }
        low = (low << 8) >>> 0;
        high = ((high << 8) | 255) >>> 0;
      }

      const err = bit * 32768 - p;
      adjust[slot] = clamp(adjust[slot] + err, -131072, 131072);
      for (let k = 0; k < CONTEXTS; k++) {
        const delta = err * features[k];
        weights[w + k] = clamp(weights[w + k] + Math.trunc(delta / 131072), -8192, 12288);
        const t = idx[k];
        const c = banks[k];
        if (c[t + bit] === 255) { c[t] >>= 1; c[t + 1] >>= 1; }
        c[t + bit]++;
        if (c[t + 1 - bit] > 6) c[t + 1 - bit] = 4 + (c[t + 1 - bit] >> 1);
      }
      for (let k = 7; k < FEATURES; k++) {
        weights[w + k] = clamp(
          weights[w + k] + Math.trunc(err * features[k] / 131072), -8192, 12288);
      }
      node = 2 * node + bit;
    }

    const v = node & 255;
    if (reading) result[i] = v;

    // Keep only candidates whose bits matched the whole byte. Their source
    // pointer advances by one byte now that the current byte is known to the
    // decoder as well as to the encoder.
    let kept = 0;
    for (let k = 0; k < candCount; k++) {
      if (!candActive[k]) continue;
      candPtr[k]++;
      candStreak[k] = Math.min(candStreak[k] + 1, 1 << 20);
      candVal[k] = past[candPtr[k]];
      if (kept !== k) {
        candPtr[kept] = candPtr[k];
        candVal[kept] = candVal[k];
        candStreak[kept] = candStreak[k];
        candActive[kept] = 1;
      }
      kept++;
    }
    candCount = kept;
    candActive.fill(0, candCount);

    older = (older << 8) | (hist >>> 24);
    hist = (hist << 8) | v;
  }

  if (reading) {
    if (pos !== input.length) throw Error('Лишние байты в NP1-M2');
    return result;
  }
  result.set([low >>> 24, low >>> 16, low >>> 8, low], out);
  return result.slice(0, out + 4);
}

module.exports = match2Code;
