import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { collectEntries } from '../lib/export.mjs';
import { ZipWriter, crc32 } from '../lib/zip.mjs';

/** Reads a ZIP back through its central directory and checks every CRC (stored entries only, which is all the writer makes). */
function readZip(buf) {
  const eocd = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  assert.ok(eocd >= 0, 'end of central directory');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let i = 0; i < count; i++) {
    assert.equal(buf.readUInt32LE(p), 0x02014b50);
    const crc = buf.readUInt32LE(p + 16), size = buf.readUInt32LE(p + 24), nameLen = buf.readUInt16LE(p + 28), local = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    assert.equal(buf.readUInt32LE(local), 0x04034b50);
    const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
    const data = buf.subarray(start, start + size);
    assert.equal(crc32(data), crc, `crc of ${name}`);
    files[name] = data;
    p += 46 + nameLen;
  }
  return files;
}

test('the zip writer produces a readable archive of stored files, streamed in pieces', async () => {
  const parts = [];
  const zip = new ZipWriter((b) => { parts.push(Buffer.from(b)); return Promise.resolve(); });
  await zip.add('a.txt', 'hello');
  const big = Buffer.alloc(300000, 7);
  await zip.add('media/b.bin', (async function* () { yield big.subarray(0, 100000); yield big.subarray(100000); })());
  await zip.add('ünï/c.json', JSON.stringify({ ok: true }));
  await zip.finish();
  const files = readZip(Buffer.concat(parts));
  assert.deepEqual(Object.keys(files), ['a.txt', 'media/b.bin', 'ünï/c.json']);
  assert.equal(files['a.txt'].toString(), 'hello');
  assert.equal(files['media/b.bin'].length, 300000);
  assert.equal(JSON.parse(files['ünï/c.json']).ok, true);
});

test('an export lists each page, replaces every picture and film by a file path and shares one file between pages', () => {
  const assets = new Map([['asset_img1', { _id: 'asset_img1', resourceType: 'image', publicId: 'basant/logo-ab12cd', format: 'png', version: 3, alt: 'A logo' }]]);
  process.env.CLOUDINARY_CLOUD_NAME = 'democloud';
  const docs = new Map([['site', { _id: 'site', version: 2, updatedBy: 'admin', updatedAt: new Date(), data: { enquiryImage: { assetId: 'asset_img1' } } }]]);
  const { entries, index, files } = collectEntries(['site', 'home'], docs, assets, true);
  assert.deepEqual(index.entries.map((e) => [e.key, e.edited]), [['site', true], ['home', false]]);
  // an edited slot points at the library file, in its original format
  assert.equal(entries.site.content.enquiryImage.source, 'library');
  assert.equal(entries.site.content.enquiryImage.file, 'media/library/logo-ab12cd.png');
  assert.match(files.get('media/library/logo-ab12cd.png').url, /democloud\/image\/upload\/v3\/basant\/logo-ab12cd\.png$/);
  // an unedited slot points at the website's own picture
  assert.equal(entries.site.content.social[0].image.source, 'website');
  assert.equal(entries.site.content.social[0].image.file, 'media/website/imgs/photos/factory-front.webp');
  // films carry their poster too
  const film = entries.home.content.hero.video;
  assert.equal(film.source, 'website'); assert.equal(film.kind, 'video'); assert.ok(film.file.endsWith('.mp4')); assert.ok(film.poster.endsWith('.webp'));
  assert.ok(files.has(film.file) && files.has(film.poster));
  // every file knows which page and field uses it
  assert.ok(files.get('media/library/logo-ab12cd.png').usedBy.some((u) => u.startsWith('Site and contact details')));
  assert.ok(entries.site.sections && entries.home.sections.film === true);
  // nothing left in the content looks like an editor-only { assetId } reference
  assert.ok(!JSON.stringify(entries).includes('assetId'));
});

test('a file that is gone from the library is reported, not dropped silently', () => {
  const docs = new Map([['site', { _id: 'site', version: 1, data: { enquiryImage: { assetId: 'asset_gone9' } } }]]);
  const { entries } = collectEntries(['site'], docs, new Map(), true);
  assert.equal(entries.site.content.enquiryImage.missing, true);
});

test('files are fetched into the zip; one that cannot be fetched is reported and never leaves a half file', async () => {
  const { addFiles } = await import('../lib/export.mjs');
  const server = createServer((req, res) => {
    if (req.url === '/ok.bin') { res.writeHead(200, { 'content-type': 'application/octet-stream' }); res.write(Buffer.alloc(70000, 1)); setTimeout(() => res.end(Buffer.alloc(70000, 2)), 10); } else { res.writeHead(404); res.end('no'); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const parts = [];
  const zip = new ZipWriter((b) => { parts.push(Buffer.from(b)); return Promise.resolve(); });
  const files = new Map([['media/ok.bin', { url: `${base}/ok.bin`, kind: 'image', usedBy: ['Home: hero'] }], ['media/gone.bin', { url: `${base}/gone.bin`, kind: 'image', usedBy: [] }], ['media/down.bin', { url: 'http://127.0.0.1:9/none', kind: 'video', usedBy: [] }]]);
  const rows = await addFiles(zip, () => false, files);
  await zip.finish();
  server.close();
  assert.deepEqual(rows.map((r) => [r.file, r.status]), [['media/ok.bin', 'included'], ['media/gone.bin', 'failed'], ['media/down.bin', 'failed']]);
  assert.equal(rows[0].bytes, 140000);
  assert.match(rows[1].note, /404/);
  const out = readZip(Buffer.concat(parts));
  assert.deepEqual(Object.keys(out), ['media/ok.bin']);
});

test('fields the editor never changes (a social link\'s name and icon) are still in the export', () => {
  const { entries } = collectEntries(['site'], new Map(), new Map(), true);
  assert.equal(entries.site.content.social[0].name, 'LinkedIn');
  assert.equal(entries.site.content.social[0].icon, 'linkedin');
});
