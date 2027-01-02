'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const folder = require('./folder.cjs');

const sha256 = data => crypto.createHash('sha256').update(data).digest('hex');
function assertTreeEqual(aRoot, bRoot, rel = '') {
  const aEntries = fs.readdirSync(path.join(aRoot, rel)).sort();
  const bEntries = fs.readdirSync(path.join(bRoot, rel)).sort();
  assert.deepEqual(aEntries, bEntries, `entries differ in ${rel || '.'}`);
  for (const name of aEntries) {
    const child = rel ? `${rel}/${name}` : name;
    const aPath = path.join(aRoot, child);
    const bPath = path.join(bRoot, child);
    const aStat = fs.lstatSync(aPath);
    const bStat = fs.lstatSync(bPath);
    assert.equal(bStat.isSymbolicLink(), aStat.isSymbolicLink(), child);
    if (aStat.isSymbolicLink()) {
      assert.equal(fs.readlinkSync(bPath), fs.readlinkSync(aPath), child);
    } else if (aStat.isDirectory()) {
      assert.ok(bStat.isDirectory(), child);
      assertTreeEqual(aRoot, bRoot, child);
    } else {
      assert.ok(bStat.isFile(), child);
      assert.equal(fs.readFileSync(bPath).length, aStat.size, child);
      assert.equal(sha256(fs.readFileSync(bPath)), sha256(fs.readFileSync(aPath)), child);
      assert.equal(bStat.mode & 0o7777, aStat.mode & 0o7777, `${child} mode`);
      assert.equal(Math.trunc(bStat.mtimeMs), Math.trunc(aStat.mtimeMs), `${child} mtime`);
    }
  }
}

(async () => {
  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'neuropixel-folder-'));
  try {
    const source = path.join(tmp, 'tree');
    const archive = path.join(tmp, 'tree.npf');
    const restored = path.join(tmp, 'restored');
    await fsp.mkdir(path.join(source, 'empty'), { recursive: true });
    await fsp.mkdir(path.join(source, 'docs/sub'), { recursive: true });

    const repeated = Buffer.from('NeuroPixel folder archive: повторяющиеся данные, версии и проверки. '.repeat(9000), 'utf8');
    await fsp.writeFile(path.join(source, 'docs/readme.txt'), repeated);
    await fsp.writeFile(path.join(source, 'docs/readme-copy.txt'), repeated);
    const shifted = Buffer.concat([Buffer.from('prefix!'), repeated.subarray(0, repeated.length - 1000)]);
    await fsp.writeFile(path.join(source, 'docs/sub/shifted.txt'), shifted);
    await fsp.writeFile(path.join(source, 'docs/sub/binary.bin'), Buffer.from(Array.from({ length: 250000 }, (_, i) => (i >> 2) ^ (i & 255))));
    await fsp.writeFile(path.join(source, 'empty-file'), Buffer.alloc(0));
    await fsp.writeFile(path.join(source, 'random.bin'), crypto.randomBytes(70000));
    await fsp.symlink('docs/readme.txt', path.join(source, 'latest-readme'));

    for (const rel of ['docs/readme.txt', 'docs/sub/binary.bin']) {
      const file = path.join(source, rel);
      await fsp.chmod(file, 0o640);
      const date = new Date('2024-02-03T04:05:06.000Z');
      await fsp.utimes(file, date, date);
    }

    const packed = await folder.packFolder(source, archive, {
      chunkMin: 8192,
      chunkTarget: 32768,
      chunkMax: 131072,
    });
    assert.ok(packed.archiveBytes > 0);
    assert.ok(packed.dedupSaved > 0, JSON.stringify(packed));
    assert.ok(packed.uniqueChunks >= 2);

    const info = await folder.folderInfo(archive);
    assert.equal(info.format, 'NPF1');
    assert.ok(info.files >= 5);
    assert.ok(info.links >= 1);
    assert.ok(info.dedupSaved > 0);

    const unpacked = await folder.unpackFolder(archive, restored);
    assert.ok(unpacked.files >= 5);
    assertTreeEqual(source, restored);

    // CLI smoke test uses a separate destination outside the source tree.
    const cliArchive = path.join(tmp, 'cli.npf');
    execFileSync(process.execPath, ['cli.cjs', 'folder-pack', source, cliArchive], { encoding: 'utf8' });
    const cliInfo = JSON.parse(execFileSync(process.execPath, ['cli.cjs', 'folder-info', cliArchive], { encoding: 'utf8' }));
    assert.equal(cliInfo.format, 'NPF1');
    const cliRestored = path.join(tmp, 'cli-restored');
    execFileSync(process.execPath, ['cli.cjs', 'folder-unpack', cliArchive, cliRestored], { encoding: 'utf8' });
    assertTreeEqual(source, cliRestored);

    // Destination inside the source tree must be rejected before writing.
    await assert.rejects(folder.packFolder(source, path.join(source, 'inside.npf')), /внутри исходной папки/);

    // Corrupting any byte of the manifest must be caught by its SHA-256 footer.
    const broken = path.join(tmp, 'broken.npf');
    const bytes = await fsp.readFile(archive);
    const footer = bytes.subarray(bytes.length - folder.FOOTER_SIZE);
    const manifestOffset = Number(footer.readBigUInt64LE(4));
    bytes[manifestOffset] ^= 1;
    await fsp.writeFile(broken, bytes);
    await assert.rejects(folder.folderInfo(broken), /SHA-256|Поврежд/);

    console.log('PASS folder', JSON.stringify({
      archiveBytes: packed.archiveBytes,
      sourceBytes: packed.sourceBytes,
      uniqueChunks: packed.uniqueChunks,
      dedupHits: packed.dedupHits,
      dedupSaved: packed.dedupSaved,
    }));
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true });
  }
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
