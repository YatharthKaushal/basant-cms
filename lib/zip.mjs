// A streaming ZIP writer (no dependency). Entries are "stored" (no compression: photos and films are already compressed,
// and the one JSON file is small), written with a data descriptor so a file of any size can be piped through without
// holding it in memory. Plain ZIP (not ZIP64): up to 65 535 entries and 4 GB, far beyond what this site holds.
const TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
  return t;
})();
export function crc32(buffer, crc = 0) {
  let c = ~crc >>> 0;
  for (let i = 0; i < buffer.length; i++) c = TABLE[(c ^ buffer[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

function dosDateTime(date) {
  const d = date.getFullYear() < 1980 ? new Date(1980, 0, 1) : date;
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}

/** Writes entries one after another into `out` (anything with write(buffer) and an optional drain), then the directory. */
export class ZipWriter {
  constructor(write) { this.write = write; this.offset = 0; this.central = []; this.stamp = dosDateTime(new Date()); }

  async #emit(buffer) { this.offset += buffer.length; await this.write(buffer); }

  /** `chunks` is a Buffer, string or any (async) iterable of Buffers. Returns the entry's size. */
  async add(name, chunks) {
    const nameBuf = Buffer.from(name.replace(/\\/g, '/').replace(/^\/+/, ''), 'utf8');
    const start = this.offset;
    const header = Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50, 0); header.writeUInt16LE(20, 4);
    header.writeUInt16LE(0x0800 | 0x0008, 6); // UTF-8 names, sizes follow in a data descriptor
    header.writeUInt16LE(0, 8); header.writeUInt16LE(this.stamp.time, 10); header.writeUInt16LE(this.stamp.date, 12);
    header.writeUInt16LE(nameBuf.length, 26);
    await this.#emit(Buffer.concat([header, nameBuf]));
    let crc = 0; let size = 0;
    const feed = async (chunk) => { const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk); crc = crc32(b, crc); size += b.length; await this.#emit(b); };
    if (Buffer.isBuffer(chunks) || typeof chunks === 'string') await feed(chunks);
    else for await (const chunk of chunks) await feed(chunk);
    const desc = Buffer.alloc(16);
    desc.writeUInt32LE(0x08074b50, 0); desc.writeUInt32LE(crc, 4); desc.writeUInt32LE(size, 8); desc.writeUInt32LE(size, 12);
    await this.#emit(desc);
    this.central.push({ nameBuf, crc, size, start });
    return size;
  }

  async finish() {
    const dirStart = this.offset;
    for (const e of this.central) {
      const h = Buffer.alloc(46);
      h.writeUInt32LE(0x02014b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(20, 6);
      h.writeUInt16LE(0x0800 | 0x0008, 8); h.writeUInt16LE(0, 10);
      h.writeUInt16LE(this.stamp.time, 12); h.writeUInt16LE(this.stamp.date, 14);
      h.writeUInt32LE(e.crc, 16); h.writeUInt32LE(e.size, 20); h.writeUInt32LE(e.size, 24);
      h.writeUInt16LE(e.nameBuf.length, 28); h.writeUInt32LE(e.start, 42);
      await this.#emit(Buffer.concat([h, e.nameBuf]));
    }
    const size = this.offset - dirStart;
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(this.central.length, 8); end.writeUInt16LE(this.central.length, 10);
    end.writeUInt32LE(size, 12); end.writeUInt32LE(dirStart, 16);
    await this.#emit(end);
  }
}
