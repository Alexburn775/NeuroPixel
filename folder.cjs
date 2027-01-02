'use strict';
// NPF1: streaming multi-file folder archive for the CLI.
// Files are split with content-defined chunking. Each unique chunk is stored
// once as a complete single-file NPA produced by container.cjs, so codec
// selection happens by the actual packed size of that chunk. The manifest is
// JSON at the end of the archive and is covered by SHA-256 in the footer.
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const np = require('./container.cjs');

const MAGIC = 'NPF1';
const FOOTER_MAGIC = 'NPFE';
const VERSION = 1;
const HEADER_SIZE = 32;
const FOOTER_SIZE = 64;
const DEFAULT_MIN = 1024 * 1024;
const DEFAULT_TARGET = 4 * 1024 * 1024;
const DEFAULT_MAX = 16 * 1024 * 1024;
const MAX_ENTRIES = 1000000;
const MAX_MANIFEST = 64 * 1024 * 1024;
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', { fatal: true });

function valid(ok, message = 'Повреждён архив папки') {
  if (!ok) throw Error(message);
}
function sha256(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}
function isInside(parent, child) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..' + path.sep) && rel !== '..' && !path.isAbsolute(rel));
}
function safeRelativePath(value) {
  valid(typeof value === 'string' && value.length > 0 && value.length <= 4096, 'Некорректный путь в архиве');
  valid(!value.includes('\0') && !value.startsWith('/'), 'Некорректный путь в архиве');
  valid(!/^[A-Za-z]:/.test(value), 'Некорректный путь в архиве');
  const parts = value.split('/');
  valid(parts.every(part => part.length > 0 && part !== '.' && part !== '..'), 'Некорректный путь в архиве');
  valid(encoder.encode(value).length <= 4096, 'Слишком длинный путь в архиве');
  return value;
}
function chunkOptions(options = {}) {
  const min = options.chunkMin ?? DEFAULT_MIN;
  const target = options.chunkTarget ?? DEFAULT_TARGET;
  const max = options.chunkMax ?? DEFAULT_MAX;
  valid(Number.isSafeInteger(min) && Number.isSafeInteger(target) && Number.isSafeInteger(max), 'Некорректные параметры чанков');
  valid(min >= 4096 && min <= target && target <= max && max <= 16 * 1024 * 1024, 'Некорректные параметры чанков');
  return { min, target, max };
}
function makeGear() {
  const table = new Uint32Array(256);
  let x = 0x9e3779b9 >>> 0;
  for (let i = 0; i < 256; i++) {
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5;
    table[i] = x >>> 0;
  }
  return table;
}
const GEAR = makeGear();
function boundaryMask(length, target) {
  return length < target ? 0xffff : 0x3ffff;
}

async function collectEntries(root) {
  const entries = [];
  async function walk(absDir, relDir) {
    const names = (await fsp.readdir(absDir)).sort();
    for (const name of names) {
      valid(name.length > 0 && name !== '.' && name !== '..', 'Некорректное имя файла');
      const abs = path.join(absDir, name);
      const rel = relDir ? `${relDir}/${name}` : name;
      const st = await fsp.lstat(abs);
      const base = {
        path: rel,
        mtime: Math.trunc(st.mtimeMs),
        mode: st.mode & 0o7777,
      };
      if (st.isSymbolicLink()) {
        entries.push({ ...base, type: 'link', abs, target: await fsp.readlink(abs) });
      } else if (st.isDirectory()) {
        entries.push({ ...base, type: 'dir', abs });
        await walk(abs, rel);
      } else if (st.isFile()) {
        entries.push({ ...base, type: 'file', abs, size: st.size });
      } else {
        throw Error(`Неподдерживаемый тип записи: ${rel}`);
      }
      valid(entries.length <= MAX_ENTRIES, 'Слишком много записей');
    }
  }
  await walk(root, '');
  entries.sort((a, b) => a.path < b.path ? -1 : a.path > b.path ? 1 : 0);
  return entries;
}

function writeHeader(options) {
  const bytes = Buffer.alloc(HEADER_SIZE);
  bytes.write(MAGIC, 0, 'ascii');
  bytes[4] = VERSION;
  bytes.writeUInt32LE(HEADER_SIZE, 8);
  bytes.writeUInt32LE(options.min, 12);
  bytes.writeUInt32LE(options.target, 16);
  bytes.writeUInt32LE(options.max, 20);
  return bytes;
}
function writeFooter(manifestOffset, manifestBytes, fileCount, chunkCount) {
  const bytes = Buffer.alloc(FOOTER_SIZE);
  bytes.write(FOOTER_MAGIC, 0, 'ascii');
  bytes.writeBigUInt64LE(BigInt(manifestOffset), 4);
  bytes.writeBigUInt64LE(BigInt(manifestBytes.length), 12);
  bytes.writeUInt32LE(fileCount, 20);
  bytes.writeUInt32LE(chunkCount, 24);
  bytes.set(Buffer.from(sha256(manifestBytes), 'hex'), 28);
  return bytes;
}

async function packFolder(sourceDir, archivePath, options = {}) {
  const root = path.resolve(sourceDir);
  const destination = path.resolve(archivePath);
  valid(!isInside(root, destination), 'Архив нельзя создавать внутри исходной папки');
  const rootStat = await fsp.lstat(root);
  valid(rootStat.isDirectory() && !rootStat.isSymbolicLink(), 'Источник должен быть каталогом');
  valid(!(await pathExists(destination)), 'Выберите новое имя. Файл уже существует.');

  const chunksCfg = chunkOptions(options);
  const mode = options.mode ?? 'AUTO';
  valid(['AUTO', 'MAX', 'DEDUP', 'MIX', 'NP1', 'NP1-M', 'NP1-M2', 'PCE', 'NP2'].includes(mode), 'Неизвестный режим папки');
  const collected = await collectEntries(root);

  const chunkByHash = new Map();
  const chunkRecords = [];
  const fileRecords = [];
  let position = 0;
  let dedupHits = 0;
  let dedupSaved = 0;
  let sourceBytes = 0;
  let packedChunkBytes = 0;

  const stream = fs.createWriteStream(destination, { flags: 'wx' });
  function writeAll(bytes) {
    return new Promise((resolve, reject) => {
      stream.write(bytes, error => error ? reject(error) : resolve());
    });
  }
  async function writeTracked(bytes) {
    const offset = position;
    await writeAll(bytes);
    position += bytes.length;
    return offset;
  }

  async function storeChunk(chunk) {
    const hash = sha256(chunk);
    const existing = chunkByHash.get(hash);
    if (existing !== undefined) {
      dedupHits++;
      dedupSaved += chunk.length;
      return existing;
    }
    const name = `chunk-${chunkRecords.length}.bin`;
    const packed = np.pack(chunk, name, null, undefined, mode);
    const parsed = np.parse(packed);
    const restored = np.unpack(packed);
    valid(Buffer.from(restored.data).equals(Buffer.from(chunk)), 'Ошибка проверки чанка');
    const offset = await writeTracked(packed);
    const record = {
      sha256: hash,
      rawSize: chunk.length,
      packedSize: packed.length,
      offset,
      codec: parsed.codec,
    };
    const index = chunkRecords.length;
    chunkRecords.push(record);
    chunkByHash.set(hash, index);
    packedChunkBytes += packed.length;
    return index;
  }

  try {
    await writeTracked(writeHeader(chunksCfg));
    for (const entry of collected) {
      if (entry.type === 'dir') {
        fileRecords.push({ path: entry.path, type: 'dir', mtime: entry.mtime, mode: entry.mode });
        continue;
      }
      if (entry.type === 'link') {
        valid(typeof entry.target === 'string' && entry.target.length > 0 && !entry.target.includes('\0'), 'Некорректная симлинка');
        fileRecords.push({ path: entry.path, type: 'link', target: entry.target, mtime: entry.mtime, mode: entry.mode });
        continue;
      }

      const fileHash = crypto.createHash('sha256');
      const refs = [];
      let pending = Buffer.alloc(0);
      let scan = 0;
      let fingerprint = 0;
      let readBytes = 0;

      const emit = async (chunk) => {
        if (!chunk.length) return;
        refs.push(await storeChunk(Buffer.from(chunk)));
      };

      for await (const block of fs.createReadStream(entry.abs, { highWaterMark: 64 * 1024 })) {
        const buf = Buffer.isBuffer(block) ? block : Buffer.from(block);
        fileHash.update(buf);
        readBytes += buf.length;
        pending = pending.length ? Buffer.concat([pending, buf]) : buf;
        let progressed = true;
        while (progressed) {
          progressed = false;
          if (pending.length >= chunksCfg.max) {
            const first = pending.subarray(0, chunksCfg.max);
            pending = pending.subarray(chunksCfg.max);
            await emit(first);
            scan = 0;
            fingerprint = 0;
            progressed = true;
            continue;
          }
          let boundary = -1;
          while (scan < pending.length) {
            fingerprint = ((fingerprint << 1) + GEAR[pending[scan]]) >>> 0;
            const length = scan + 1;
            if (length >= chunksCfg.min && (fingerprint & boundaryMask(length, chunksCfg.target)) === 0) {
              boundary = scan;
              break;
            }
            scan++;
          }
          if (boundary >= 0) {
            const chunk = pending.subarray(0, boundary + 1);
            pending = pending.subarray(boundary + 1);
            await emit(chunk);
            scan = 0;
            fingerprint = 0;
            progressed = true;
          }
        }
      }
      if (pending.length) await emit(pending);
      valid(readBytes === entry.size, `Файл изменился во время упаковки: ${entry.path}`);
      sourceBytes += readBytes;
      fileRecords.push({
        path: entry.path,
        type: 'file',
        size: readBytes,
        sha256: fileHash.digest('hex'),
        mtime: entry.mtime,
        mode: entry.mode,
        chunks: refs,
      });
      if (options.progress) options.progress({ path: entry.path, size: readBytes, files: fileRecords.length });
    }

    const manifest = Buffer.from(JSON.stringify({
      format: 'NPF1',
      version: VERSION,
      chunk: chunksCfg,
      files: fileRecords,
      chunks: chunkRecords,
    }), 'utf8');
    valid(manifest.length <= MAX_MANIFEST, 'Слишком большой manifest');
    const manifestOffset = position;
    await writeTracked(manifest);
    await writeTracked(writeFooter(manifestOffset, manifest, fileRecords.length, chunkRecords.length));
    await new Promise((resolve, reject) => stream.end(error => error ? reject(error) : resolve()));
  } catch (error) {
    stream.destroy();
    await fsp.unlink(destination).catch(() => {});
    throw error;
  }

  return {
    source: root,
    archive: destination,
    archiveBytes: position,
    sourceBytes,
    entries: fileRecords.length,
    uniqueChunks: chunkRecords.length,
    dedupHits,
    dedupSaved,
    packedChunkBytes,
  };
}

async function pathExists(target) {
  try {
    await fsp.lstat(target);
    return true;
  } catch (error) {
    if (error && error.code === 'ENOENT') return false;
    throw error;
  }
}

async function readHeaderAndFooter(archivePath) {
  const handle = await fsp.open(archivePath, 'r');
  try {
    const stat = await handle.stat();
    valid(stat.isFile() && stat.size >= HEADER_SIZE + FOOTER_SIZE, 'Файл слишком мал для архива папки');
    const header = Buffer.alloc(HEADER_SIZE);
    await handle.read(header, 0, HEADER_SIZE, 0);
    valid(header.toString('ascii', 0, 4) === MAGIC, 'Не NPF1 архив');
    valid(header[4] === VERSION, 'Неподдерживаемая версия NPF1');
    valid(header.readUInt32LE(8) === HEADER_SIZE, 'Повреждён заголовок NPF1');
    const chunk = {
      min: header.readUInt32LE(12),
      target: header.readUInt32LE(16),
      max: header.readUInt32LE(20),
    };
    chunkOptions(chunk);

    const footer = Buffer.alloc(FOOTER_SIZE);
    await handle.read(footer, 0, FOOTER_SIZE, stat.size - FOOTER_SIZE);
    valid(footer.toString('ascii', 0, 4) === FOOTER_MAGIC, 'Нет footer NPF1');
    const manifestOffset = Number(footer.readBigUInt64LE(4));
    const manifestLength = Number(footer.readBigUInt64LE(12));
    valid(Number.isSafeInteger(manifestOffset) && Number.isSafeInteger(manifestLength), 'Повреждён footer NPF1');
    valid(manifestOffset >= HEADER_SIZE && manifestLength > 0 && manifestLength <= MAX_MANIFEST, 'Повреждён footer NPF1');
    valid(manifestOffset + manifestLength === stat.size - FOOTER_SIZE, 'Повреждён footer NPF1');
    const manifestBytes = Buffer.alloc(manifestLength);
    const { bytesRead } = await handle.read(manifestBytes, 0, manifestLength, manifestOffset);
    valid(bytesRead === manifestLength, 'Короткий manifest');
    valid(sha256(manifestBytes) === footer.toString('hex', 28, 60), 'SHA-256 manifest не совпал');
    const manifest = JSON.parse(decoder.decode(manifestBytes));
    valid(manifest && manifest.format === 'NPF1' && manifest.version === VERSION, 'Повреждён manifest');
    valid(Array.isArray(manifest.files) && Array.isArray(manifest.chunks), 'Повреждён manifest');
    valid(manifest.files.length === footer.readUInt32LE(20), 'Повреждён manifest');
    valid(manifest.chunks.length === footer.readUInt32LE(24), 'Повреждён manifest');
    validateManifest(manifest, manifestOffset);
    return { handle, stat, header, chunk, manifest, manifestOffset };
  } catch (error) {
    await handle.close().catch(() => {});
    throw error;
  }
}

function validateManifest(manifest, manifestOffset) {
  const paths = new Set();
  const byPath = new Map();
  for (const entry of manifest.files) {
    safeRelativePath(entry.path);
    valid(!paths.has(entry.path), 'Дубликат пути в manifest');
    paths.add(entry.path);
    byPath.set(entry.path, entry);
    const parts = entry.path.split('/');
    for (let i = 1; i < parts.length; i++) {
      const parent = parts.slice(0, i).join('/');
      const parentEntry = byPath.get(parent);
      // Parents may be implicit only if they are not files/links. A link or
      // file above the entry would make extraction follow attacker data.
      // Entries are usually sorted, but validate against the full map below.
      void parentEntry;
    }
    valid(Number.isSafeInteger(entry.mtime) && entry.mtime >= 0, 'Повреждён manifest');
    valid(Number.isSafeInteger(entry.mode) && entry.mode >= 0 && entry.mode <= 0o7777, 'Повреждён manifest');
    if (entry.type === 'file') {
      valid(Number.isSafeInteger(entry.size) && entry.size >= 0, 'Повреждён manifest');
      valid(/^[0-9a-f]{64}$/.test(entry.sha256), 'Повреждён manifest');
      valid(Array.isArray(entry.chunks), 'Повреждён manifest');
    } else if (entry.type === 'dir') {
      valid(true);
    } else if (entry.type === 'link') {
      valid(typeof entry.target === 'string' && entry.target.length > 0 && !entry.target.includes('\0'), 'Повреждён manifest');
    } else {
      valid(false, 'Неподдерживаемая запись в manifest');
    }
  }
  for (const entry of manifest.files) {
    const parts = entry.path.split('/');
    for (let i = 1; i < parts.length; i++) {
      const parent = byPath.get(parts.slice(0, i).join('/'));
      if (parent) valid(parent.type === 'dir', 'Путь проходит через файл или симлинку');
    }
  }

  let previousEnd = HEADER_SIZE;
  const hashes = new Set();
  for (const chunk of manifest.chunks) {
    valid(/^[0-9a-f]{64}$/.test(chunk.sha256), 'Повреждён чанк');
    valid(!hashes.has(chunk.sha256), 'Дубликат чанка в manifest');
    hashes.add(chunk.sha256);
    valid(Number.isSafeInteger(chunk.rawSize) && chunk.rawSize > 0, 'Повреждён чанк');
    valid(Number.isSafeInteger(chunk.packedSize) && chunk.packedSize > 0, 'Повреждён чанк');
    valid(Number.isSafeInteger(chunk.offset) && chunk.offset >= previousEnd, 'Повреждён порядок чанков');
    valid(chunk.offset + chunk.packedSize <= manifestOffset, 'Чанк выходит за manifest');
    valid(typeof chunk.codec === 'string' && chunk.codec.length > 0, 'Повреждён чанк');
    previousEnd = chunk.offset + chunk.packedSize;
  }
  for (const entry of manifest.files) {
    if (entry.type !== 'file') continue;
    let total = 0;
    for (const index of entry.chunks) {
      valid(Number.isInteger(index) && index >= 0 && index < manifest.chunks.length, 'Повреждён индекс чанка');
      total += manifest.chunks[index].rawSize;
    }
    valid(total === entry.size, 'Размер файла не совпадает с чанками');
  }
}

async function folderInfo(archivePath) {
  const opened = await readHeaderAndFooter(path.resolve(archivePath));
  try {
    const { manifest, stat, chunk } = opened;
    const sourceBytes = manifest.files.reduce((sum, e) => sum + (e.type === 'file' ? e.size : 0), 0);
    const referencedChunks = new Set();
    for (const e of manifest.files) if (e.type === 'file') for (const i of e.chunks) referencedChunks.add(i);
    const uniqueRaw = manifest.chunks.reduce((sum, c) => sum + c.rawSize, 0);
    const uniquePacked = manifest.chunks.reduce((sum, c) => sum + c.packedSize, 0);
    return {
      format: 'NPF1',
      version: VERSION,
      archive: path.resolve(archivePath),
      archiveBytes: stat.size,
      entries: manifest.files.length,
      files: manifest.files.filter(e => e.type === 'file').length,
      dirs: manifest.files.filter(e => e.type === 'dir').length,
      links: manifest.files.filter(e => e.type === 'link').length,
      sourceBytes,
      uniqueChunks: manifest.chunks.length,
      referencedChunks: referencedChunks.size,
      uniqueRawBytes: uniqueRaw,
      uniquePackedBytes: uniquePacked,
      dedupSaved: sourceBytes - uniqueRaw,
      chunk,
      codecs: [...new Set(manifest.chunks.map(c => c.codec))].sort(),
    };
  } finally {
    await opened.handle.close();
  }
}

function assertSafeDestination(root, relative) {
  safeRelativePath(relative);
  const target = path.resolve(root, ...relative.split('/'));
  valid(isInside(root, target) && target !== root, 'Путь выходит за каталог назначения');
  return target;
}

async function unpackFolder(archivePath, destinationDir, options = {}) {
  const archive = path.resolve(archivePath);
  const root = path.resolve(destinationDir);
  const opened = await readHeaderAndFooter(archive);
  const { handle, manifest } = opened;
  let writtenFiles = 0;
  let writtenBytes = 0;
  try {
    await fsp.mkdir(root, { recursive: true });
    const rootStat = await fsp.lstat(root);
    valid(rootStat.isDirectory() && !rootStat.isSymbolicLink(), 'Назначение должно быть каталогом');

    const dirs = [];
    for (const entry of manifest.files) {
      const target = assertSafeDestination(root, entry.path);
      if (entry.type === 'dir') {
        await fsp.mkdir(target, { recursive: true });
        dirs.push({ entry, target });
      }
    }

    for (const entry of manifest.files) {
      const target = assertSafeDestination(root, entry.path);
      const parent = path.dirname(target);
      await fsp.mkdir(parent, { recursive: true });
      const parentStat = await fsp.lstat(parent);
      valid(parentStat.isDirectory() && !parentStat.isSymbolicLink(), 'Родитель файла не каталог');

      if (entry.type === 'link') {
        await fsp.symlink(entry.target, target);
        continue;
      }
      if (entry.type === 'dir') continue;

      const stream = fs.createWriteStream(target, { flags: 'wx' });
      const fileHash = crypto.createHash('sha256');
      let total = 0;
      try {
        for (const index of entry.chunks) {
          const chunk = manifest.chunks[index];
          valid(chunk.packedSize <= 2 * chunk.rawSize + 4096, 'Подозрительный размер чанка');
          const packed = Buffer.alloc(chunk.packedSize);
          const { bytesRead } = await handle.read(packed, 0, packed.length, chunk.offset);
          valid(bytesRead === packed.length, 'Короткий чанк');
          const restored = np.unpack(packed);
          valid(restored.data.length === chunk.rawSize, 'Размер чанка не совпал');
          valid(sha256(restored.data) === chunk.sha256, 'SHA-256 чанка не совпал');
          if (chunk.codec) valid(restored.codec === chunk.codec, 'Кодек чанка не совпал');
          const data = Buffer.from(restored.data);
          fileHash.update(data);
          total += data.length;
          await new Promise((resolve, reject) => stream.write(data, error => error ? reject(error) : resolve()));
        }
        await new Promise((resolve, reject) => stream.end(error => error ? reject(error) : resolve()));
      } catch (error) {
        stream.destroy();
        await fsp.unlink(target).catch(() => {});
        throw error;
      }
      valid(total === entry.size, 'Размер восстановленного файла не совпал');
      valid(fileHash.digest('hex') === entry.sha256, 'SHA-256 файла не совпал');
      await fsp.chmod(target, entry.mode);
      const date = new Date(entry.mtime);
      await fsp.utimes(target, date, date);
      writtenFiles++;
      writtenBytes += total;
      if (options.progress) options.progress({ path: entry.path, size: total, files: writtenFiles });
    }

    for (const { entry, target } of [...dirs].sort((a, b) => b.entry.path.length - a.entry.path.length)) {
      await fsp.chmod(target, entry.mode);
      const date = new Date(entry.mtime);
      await fsp.utimes(target, date, date);
    }
  } finally {
    await handle.close();
  }
  return { destination: root, files: writtenFiles, bytes: writtenBytes };
}

module.exports = {
  packFolder,
  unpackFolder,
  folderInfo,
  HEADER_SIZE,
  FOOTER_SIZE,
  DEFAULT_MIN,
  DEFAULT_TARGET,
  DEFAULT_MAX,
};
