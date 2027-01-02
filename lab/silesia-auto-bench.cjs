'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const np = require('../container.cjs');
const manifest = require('./manifest.json');
const group = 'silesia';
const root = path.join(__dirname, '..', 'corpora', group);
const sha = data => crypto.createHash('sha256').update(data).digest('hex');

const baseline = {
  dickens: 2397310,
  mozilla: 14412904,
  mr: 2344197,
  nci: 1548536,
  ooffice: 2381196,
  osdb: 2390223,
  reymont: 1076523,
  samba: 3555801,
  sao: 4511924,
  webster: 6714861,
  'x-ray': 3749485,
  xml: 385635,
};

(async () => {
  let total = 0;
  let totalMs = 0;
  for (const name of Object.keys(manifest[group])) {
    const file = path.join(root, name);
    const input = fs.readFileSync(file);
    if (input.length !== manifest[group][name].size || sha(input) !== manifest[group][name].sha256) {
      throw new Error(`manifest mismatch ${name}`);
    }
    const started = Date.now();
    const out = np.pack(input, name, null, null, 'AUTO');
    const elapsed = Date.now() - started;
    const info = np.parse(out);
    const restored = np.unpack(out);
    const ok = Buffer.from(restored.data).equals(input);
    if (!ok) throw new Error(`roundtrip failed ${name}`);
    total += out.length;
    totalMs += elapsed;
    const segments = (np.segments(info) || []).map(segment => segment.method).join(' | ') || '-';
    const delta = out.length - baseline[name];
    console.log(JSON.stringify({
      name,
      n: input.length,
      total: out.length,
      codec: info.codec,
      ms: elapsed,
      baseline: baseline[name],
      delta,
      segments,
      ok,
    }), { flush: true });
  }
  console.log(JSON.stringify({ done: true, total, baselineTotal: Object.values(baseline).reduce((a, b) => a + b, 0), delta: total - Object.values(baseline).reduce((a, b) => a + b, 0), totalMs }), { flush: true });
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
