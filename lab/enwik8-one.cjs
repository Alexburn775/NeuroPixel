'use strict';
const fs = require('node:fs');
const crypto = require('node:crypto');
const np = require('../container.cjs');

const mode = process.argv[2];
if (!['AUTO', 'MAX', 'NP1-M', 'NP2', 'NP1-M2'].includes(mode)) {
  throw new Error(`usage: node lab/enwik8-one.cjs AUTO|MAX|NP1-M|NP2|NP1-M2`);
}
const input = fs.readFileSync('corpora/enwik8');
const expected = require('./manifest.json').enwik8.enwik8.sha256;
const actual = crypto.createHash('sha256').update(input).digest('hex');
if (actual !== expected) throw new Error('enwik8 manifest mismatch');

const started = Date.now();
const trace = [];
const out = np.pack(input, 'enwik8', null, null, mode, trace);
const packMs = Date.now() - started;
const info = np.parse(out);
const decodeStarted = Date.now();
const restored = np.unpack(out);
const decodeMs = Date.now() - decodeStarted;
const ok = Buffer.from(restored.data).equals(input);
const segments = (np.segments(info) || []).map(segment => ({
  method: segment.method,
  size: segment.size,
  stored: segment.stored,
}));
console.log(JSON.stringify({ mode, codec: info.codec, total: out.length, stored: info.bytes.length, packMs, decodeMs, ok, segments, trace }));
if (!ok) process.exitCode = 1;
