'use strict';
const assert = require('node:assert/strict');
const np = require('./container.cjs');
const createD5Split = require('./d5split.cjs');
const fixture = require('./lab/stage5.cjs');
const d5split = createD5Split({ dedup: require('./dedup.cjs')({ match: require('./match.cjs'), inspect: np.inspect }), crc: np.crc });

function check(input, label) {
  const split = d5split.split(input);
  if (!split) return false;
  const restored = d5split.restore(split, input.length, np.crc(input));
  assert.ok(Buffer.from(restored).equals(Buffer.from(input)), label);
  const broken = Buffer.from(split);
  broken[broken.length - 1] ^= 1;
  assert.throws(() => d5split.restore(broken, input.length, np.crc(input)), label);
  return true;
}

let successes = 0;
for (const label of ['edited', 'splice', 'shift', 'unique']) {
  if (check(fixture(label), label)) successes++;
}
check(Buffer.from('повторяющаяся версия файла '.repeat(4096), 'utf8'), 'repeated');
check(new Uint8Array(100000), 'zeros');

{
  const base = Buffer.alloc(300000);
  for (let i = 0; i < base.length; i++) base[i] = (i * 73 ^ (i >> 3)) & 255;
  const changed = Buffer.from(base);
  for (let k = 0; k < 500; k++) changed[(k * 104729) % changed.length] ^= k + 1;
  check(Buffer.concat([base, changed]), 'two versions');
}

assert.ok(successes >= 3, `expected D5S candidates, got ${successes}`);
console.log('PASS d5split', successes, 'project fixtures + synthetic roundtrips');
