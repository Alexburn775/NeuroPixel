'use strict';
// Fixed schema for data.cjs only. No external file input or output.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { createHash } = require('node:crypto');
const np = require('../container.cjs');
const logs = require('../data.cjs');
const read = name => fs.readFileSync(path.join(__dirname, '..', name));
const compress = data => zlib.brotliCompressSync(data, {
  params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 6 }
});

function columns(data) {
  let n = 0;
  for (const byte of data) if (byte === 10) n++;
  const times = Buffer.alloc(n * 4);
  const sensors = Buffer.alloc(n);
  const values = Buffer.alloc(n * 2);
  const flags = Buffer.alloc(n);
  let p = 0, prev = 0, header;
  for (let i = 0; i < n; i++) {
    const end = data.indexOf(10, p);
    const r = JSON.parse(data.toString('ascii', p, end));
    if (i === 0) header = { n, region: r.region, firmware: r.firmware };
    times.writeInt32LE(r.ts - prev, 4 * i);
    prev = r.ts;
    sensors.writeUInt8(Number(r.sensor.slice(5)), i);
    values.writeUInt16LE(Math.round(r.value * 100), 2 * i);
    flags[i] = Number(r.status === 'warn');
    p = end + 1;
  }
  // The byte limit cuts through the last row. Keep that suffix verbatim.
  return Buffer.concat([Buffer.from(JSON.stringify(header) + '\n'),
    times, sensors, values, flags, data.subarray(p)]);
}

function restore(src, length) {
  const start = src.indexOf(10) + 1;
  const { n, region, firmware } = JSON.parse(src.toString('ascii', 0, start - 1));
  assert(start > 0 && Number.isSafeInteger(n) && n > 0 && start + 8 * n <= src.length);
  const out = Buffer.alloc(length);
  let ts = 0, p = 0;
  for (let i = 0; i < n; i++) {
    ts += src.readInt32LE(start + 4 * i);
    const sensor = 'unit-' + src[start + 4 * n + i];
    const value = src.readUInt16LE(start + 5 * n + 2 * i) / 100;
    const status = src[start + 7 * n + i] ? 'warn' : 'ok';
    const line = JSON.stringify({ ts, sensor, value, status, region, firmware }) + '\n';
    assert(p + line.length <= length);
    p += out.write(line, p, undefined, 'ascii');
  }
  assert.equal(length - p, src.length - start - 8 * n);
  src.copy(out, p, start + 8 * n);
  return out;
}

const input = logs(100_000_000);
const sha256 = createHash('sha256').update(input).digest('hex');
assert.equal(sha256, 'c94164db30f768733dc2f1eab0d0593a350d5adca1c2768e18bc18e951bd83f6');
const demo = read('Demo-100MB.png');
const old = np.parse(demo);
assert.equal(old.checksum, np.crc(input));
const packed = compress(columns(input));
// Experimental ID 3 is local to this in-memory measurement.
const archive = np.packet(input, packed, old.filename, true, 3);
const png = Buffer.from(np.wrap(read('lake.png'), archive));
let pos = 8;
while (pos + 12 <= png.length && png.toString('ascii', pos + 4, pos + 8) !== 'npAX')
  pos += png.readUInt32BE(pos) + 12;
assert(pos + 12 <= png.length);
const end = pos + 8 + png.readUInt32BE(pos);
assert.equal(np.crc(png.subarray(pos + 4, end)), png.readUInt32BE(end));
const packet = png.subarray(pos + 8, end);
assert.equal(packet[4], 3);
assert.equal(np.crc(packet.subarray(0, -4)), packet.readUInt32BE(packet.length - 4));
const payload = packet.subarray(15 + packet.readUInt16BE(13), -4);
const restored = restore(zlib.brotliDecompressSync(payload), packet.readUInt32BE(5));
assert(restored.equals(input));
console.log(JSON.stringify({ node: process.version, sha256, input: input.length,
  brotli6: compress(input).length, np1: old.bytes.length, columnsBrotli6: packed.length,
  np1PNG: demo.length, experimentalPNG: png.length, equal: true }, null, 2));
