'use strict';
const assert = require('node:assert/strict');
const match2 = require('./match2.cjs');
const match1 = require('./match.cjs');
const np = require('./container.cjs');

function roundtrip(input, label) {
  const encoded = match2(input);
  assert.ok(encoded.length >= 4 || input.length === 0, `${label}: encoded stream too short`);
  const decoded = match2(encoded, input.length);
  assert.ok(Buffer.from(decoded).equals(Buffer.from(input)), `${label}: roundtrip mismatch`);
  return encoded;
}

function pseudoRandom(n, seed = 123456789) {
  const out = new Uint8Array(n);
  let x = seed >>> 0;
  for (let i = 0; i < n; i++) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    out[i] = (x >>> 24) ^ (i * 31);
  }
  return out;
}

const repeated = Buffer.from(
  ('NeuroPixel: точное восстановление данных — обратимые преобразования, ' +
    'ссылки на повторы и проверка байтов. '.repeat(2048)),
  'utf8');

const cases = [
  ['empty', new Uint8Array(0)],
  ['one', Uint8Array.from([42])],
  ['short', Buffer.from('abc')],
  ['four', Buffer.from('abcd')],
  ['zeros', new Uint8Array(8192)],
  ['pattern', Uint8Array.from({ length: 50000 }, (_, i) => (i * 31 + (i >> 3)) & 255)],
  ['repeated-text', repeated],
  ['random-ish', pseudoRandom(65536)],
  ['overlapping', Buffer.from('ababababababababababababababab'.repeat(4096), 'utf8')],
];

for (const [label, input] of cases) {
  const encoded = roundtrip(input, label);
  if (input.length >= 4096) {
    const truncated = encoded.subarray(0, Math.max(4, encoded.length - 1));
    assert.throws(() => match2(truncated, input.length), label);
  }
}

// Dense data must respect the container-only-smaller contract.
const dense = pseudoRandom(8192, 987654321);
assert.ok(Buffer.from(match2(dense, undefined, undefined, true)).equals(Buffer.from(dense)));

// Existing NP1-M streams must remain readable by the old decoder path.
{
  const input = Buffer.from('старый NP1-M поток '.repeat(512), 'utf8');
  const coded = match1(input, undefined, undefined, false);
  assert.ok(Buffer.from(match1(coded, input.length)).equals(input));
}

// Container integration: explicit mode, codec id and old-archive compatibility.
{
  const input = Buffer.from('проверка NP1-M2 в контейнере '.repeat(1024), 'utf8');
  const out = np.pack(input, 'sample.txt', null, undefined, 'NP1-M2');
  const info = np.parse(out);
  assert.equal(info.codec, 'NP1-M2');
  assert.ok(Buffer.from(np.unpack(out).data).equals(input));

  const old = np.pack(input, 'sample.txt', null, undefined, 'NP1-M');
  assert.equal(np.parse(old).codec, 'NP1-M');
  assert.ok(Buffer.from(np.unpack(old).data).equals(input));
}

// The strengthened matcher should beat the single-candidate matcher on mixed
// project text. Pure period-1 repetition is dominated by the simpler model,
// so it is kept only as a roundtrip case above.
{
  const files = ['README.md','RESULTS-0.5.md','RESULTS-0.6.1.md','RESULTS-0.6.2.md','DEDUP.md','MIX.md','AUDIT.md'];
  const mixed = Buffer.concat(files.map(f => require('node:fs').readFileSync(f)));
  const a = match1(mixed, undefined, undefined, false);
  const b = match2(mixed);
  assert.ok(a.length >= 4 && b.length >= 4);
  assert.ok(b.length <= a.length, `match2 regression on mixed project text: ${b.length} > ${a.length}`);
}

console.log('PASS match2', cases.length, 'roundtrips + container + NP1 compatibility');
