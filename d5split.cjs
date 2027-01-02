'use strict';
// D5S2: split a raw D5 stream into four homogeneous lanes for a terminal MIX
// codec. This is an intermediate transform, not an archive by itself:
// DS02 | original size u32LE | CRC32 u32LE |
// lane table (literal, ops, gaps, diff): raw length u32LE + stored length u32LE each
// followed by the four lane payloads in order. Unlike the DS01 laboratory
// prototype this module has no Zstd dependency; MIX compresses the whole
// intermediate stream with its terminal codec.
const HEADER = 12;
const LANE_HEADER = 16;
const LANES = 4;

function valid(ok) {
  if (!ok) throw Error('Повреждён поток D5S');
}

function makeReader(bytes) {
  let pos = 0;
  function integer() {
    let value = 0;
    for (let shift = 0; shift <= 28; shift += 7) {
      valid(pos < bytes.length);
      const byte = bytes[pos++];
      value += (byte & 127) * (2 ** shift);
      if (byte < 128) {
        valid(!shift || byte !== 0);
        return value;
      }
    }
    valid(false);
    return 0;
  }
  function take(count) {
    valid(count >= 0 && pos + count <= bytes.length);
    const out = bytes.subarray(pos, pos + count);
    pos += count;
    return out;
  }
  return {
    integer,
    take,
    get pos() { return pos; },
    get more() { return pos < bytes.length; },
  };
}

function createD5Split({ dedup, crc }) {
  valid(dedup && typeof dedup.encode === 'function' && typeof dedup.describe === 'function');
  valid(typeof crc === 'function');

  function split(input) {
    const raw = dedup.encode(input, undefined, 0);
    if (!raw) return null;
    const meta = dedup.describe(raw, input.length);
    if (meta.backend !== 'RAW') return null;

    const body = raw.subarray(28);
    const reader = makeReader(body);
    const literal = new Uint8Array(meta.literal);
    const ops = new Uint8Array(meta.stream - meta.literal);
    const gaps = new Uint8Array(3 * meta.changes + meta.patches);
    const diff = new Uint8Array(meta.changes);
    let written = 0;
    let litPos = 0;
    let opsPos = 0;
    let gapPos = 0;
    let diffPos = 0;

    function move(dst, at) {
      const from = reader.pos;
      const value = reader.integer();
      const length = reader.pos - from;
      valid(at + length <= dst.length);
      dst.set(body.subarray(from, reader.pos), at);
      return [value, at + length];
    }

    while (reader.more) {
      let tag;
      let distance;
      let edits;
      [tag, opsPos] = move(ops, opsPos);
      const length = Math.floor(tag / 4);
      const kind = tag % 4;
      valid(length > 0 && kind !== 3);
      if (kind === 0) {
        valid(litPos + length <= literal.length);
        literal.set(reader.take(length), litPos);
        litPos += length;
      } else {
        [distance, opsPos] = move(ops, opsPos);
        if (kind === 2) {
          [edits, opsPos] = move(ops, opsPos);
          let cursor = written;
          while (edits-- > 0) {
            let gap;
            [gap, gapPos] = move(gaps, gapPos);
            cursor += gap;
            valid(cursor < written + length && cursor >= distance);
            valid(diffPos < diff.length);
            diff[diffPos++] = reader.take(1)[0] ^ input[cursor - distance];
            cursor++;
          }
        }
      }
      written += length;
    }

    valid(written === input.length);
    valid(litPos === meta.literal);
    valid(diffPos === meta.changes);

    const lanes = [
      literal,
      ops.subarray(0, opsPos),
      gaps.subarray(0, gapPos),
      diff.subarray(0, diffPos),
    ];
    const rawTotal = lanes.reduce((sum, lane) => sum + lane.length, 0);
    const out = new Uint8Array(HEADER + LANES * LANE_HEADER + rawTotal);
    const view = new DataView(out.buffer, out.byteOffset, out.byteLength);
    out.set([68, 83, 48, 50]); // DS02
    view.setUint32(4, input.length, true);
    view.setUint32(8, crc(input) >>> 0, true);
    let at = HEADER;
    for (const lane of lanes) {
      view.setUint32(at, lane.length, true);
      view.setUint32(at + 4, lane.length, true);
      view.setUint32(at + 8, 0, true);
      view.setUint32(at + 12, 0, true);
      at += LANE_HEADER;
    }
    for (const lane of lanes) {
      out.set(lane, at);
      at += lane.length;
    }
    valid(at === out.length);
    return out;
  }

  function restore(input, expectedSize, expectedCrc) {
    const n = expectedSize;
    valid(Number.isSafeInteger(n) && n >= 0 && n <= 128000000);
    valid(input.length >= HEADER + LANES * LANE_HEADER);
    valid(input[0] === 68 && input[1] === 83 && input[2] === 48 && input[3] === 50);
    const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
    valid(view.getUint32(4, true) === n);
    if (expectedCrc !== undefined) valid(view.getUint32(8, true) === (expectedCrc >>> 0));

    const lanes = [];
    let headerAt = HEADER;
    let payloadAt = HEADER + LANES * LANE_HEADER;
    let rawTotal = 0;
    for (let i = 0; i < LANES; i++) {
      const rawLength = view.getUint32(headerAt, true);
      const storedLength = view.getUint32(headerAt + 4, true);
      const reserved1 = view.getUint32(headerAt + 8, true);
      const reserved2 = view.getUint32(headerAt + 12, true);
      valid(storedLength === rawLength);
      valid(reserved1 === 0 && reserved2 === 0);
      valid(rawLength <= n);
      rawTotal += rawLength;
      valid(rawTotal <= n + 64);
      valid(payloadAt + storedLength <= input.length);
      lanes.push(makeReader(input.subarray(payloadAt, payloadAt + storedLength)));
      payloadAt += storedLength;
      headerAt += LANE_HEADER;
    }
    valid(payloadAt === input.length);

    const [literal, ops, gaps, diff] = lanes;
    const out = new Uint8Array(n);
    let written = 0;
    while (ops.more) {
      const tag = ops.integer();
      const length = Math.floor(tag / 4);
      const kind = tag % 4;
      valid(length > 0 && kind !== 3 && written + length <= n);
      const end = written + length;
      if (kind === 0) {
        out.set(literal.take(length), written);
        written = end;
        continue;
      }
      const distance = ops.integer();
      valid(distance > 0 && distance <= written && length >= 24 && length <= (1 << 20));
      let edits = kind === 2 ? ops.integer() : 0;
      valid(edits >= 0 && edits <= length && (kind !== 2 || edits > 0));
      while (edits-- > 0) {
        const stop = written + gaps.integer();
        valid(stop < end);
        while (written < stop) {
          out[written] = out[written - distance];
          written++;
        }
        const delta = diff.take(1)[0];
        valid(delta !== 0);
        out[written] = out[written - distance] ^ delta;
        written++;
      }
      while (written < end) {
        out[written] = out[written - distance];
        written++;
      }
    }
    valid(written === n);
    valid(!literal.more && !gaps.more && !diff.more);
    valid(crc(out) === view.getUint32(8, true));
    return out;
  }

  return { split, restore, HEADER, LANE_HEADER, LANES };
}

module.exports = createD5Split;
