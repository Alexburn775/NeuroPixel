'use strict';
const assert = require('node:assert/strict');
const planes = require('./planes.cjs');
const np = require('./container.cjs');

function roundtrip(input, label) {
  const transformed = planes.transform(input);
  assert.ok(Buffer.from(planes.inverse(transformed, input.length)).equals(Buffer.from(input)), label);
  return transformed;
}

function pseudoRandom(n, seed = 2463534242) {
  const out = new Uint8Array(n);
  let x = seed >>> 0;
  for (let i = 0; i < n; i++) {
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    out[i] = x & 255;
  }
  return out;
}

const cases = [
  ['empty', new Uint8Array(0)],
  ['one', Uint8Array.from([7])],
  ['short', Buffer.from('abcd')],
  ['zeros', new Uint8Array(20000)],
  ['stride2', Uint8Array.from({ length: 50000 }, (_, i) => (i >> 1) & 255)],
  ['stride28', Uint8Array.from({ length: 50000 }, (_, i) => (i * 17 + (i >> 5)) & 255)],
  ['random', pseudoRandom(50000)],
];
for (const [label, input] of cases) roundtrip(input, label);

for (const stride of [1, 2, 3, 4, 28, 256]) {
  const input = Uint8Array.from({ length: 10331 }, (_, i) => (i * i + i * 7) & 255);
  const transformed = planes.transform(input, stride);
  assert.ok(Buffer.from(planes.inverse(transformed, input.length)).equals(Buffer.from(input)), `stride ${stride}`);
  const broken = Buffer.from(transformed);
  broken[4] ^= 1;
  assert.throws(() => planes.inverse(broken, input.length));
}

// MIX must use SP when it is the smallest actual path and must roundtrip it.
{
  const input = Buffer.alloc(200000);
  for (let i = 0; i < input.length; i++) input[i] = (i >> 8) ^ (i & 255) ^ ((i >> 3) * 7);
  const out = np.pack(input, 'records.bin', null, undefined, 'MAX');
  assert.ok(Buffer.from(np.unpack(out).data).equals(input));
  const info = np.parse(out);
  assert.equal(info.codec, 'MIX');
  assert.ok(np.segments(info).some(segment => segment.method.startsWith('SP')), JSON.stringify(np.segments(info)));
}

console.log('PASS planes', cases.length, 'roundtrips + strides + MIX SP');
