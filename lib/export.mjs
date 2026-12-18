// Downloads: one page, a few pages or the whole site as a ZIP (content.json + every picture and film in its original
// format), the whole file library as a ZIP, or a single library file.
//
// content.json holds an `index` (what is in the file, and which page uses which picture or film) and `entries` (every
// page's text and settings exactly as the editor shows them, edits over the website defaults). Every picture and film
// slot is replaced by { source, file, alt }, where `file` is the path of the file inside the ZIP.
//   source "library"   a file uploaded in the CMS, delivered in the format it was uploaded in
//   source "website"   the website's own picture or film that the page still shows (never replaced in the CMS)
//   source "external"  a picture hosted elsewhere: only its address is kept
import { Readable } from 'node:stream';
import { AppError } from '../http.mjs';
import { assetsById, cdnBase, cloudinaryConfigured } from './assets.mjs';
import { db } from './db.mjs';
import { defaults } from './defaults.mjs';
import { env } from './env.mjs';
import { collectAssetIds, effective } from './schema.mjs';
import { ZipWriter } from './zip.mjs';

const cloud = () => env('CLOUDINARY_CLOUD_NAME');
const websiteOrigin = () => env('WEBSITE_ORIGIN', '').replace(/\/+$/, '');
const day = () => new Date().toISOString().slice(0, 10);
const safeName = (text) => String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'file';

/** The original, untouched file of a library asset, as a browser download named after the file. */
export const originalUrl = (asset, attachmentName) =>
  `${cdnBase()}/${cloud()}/${asset.resourceType}/upload/${attachmentName ? `fl_attachment:${encodeURIComponent(safeName(attachmentName)).slice(0, 80)}/` : ''}v${asset.version}/${asset.publicId}.${asset.format}`;

export async function downloadUrlFor(id) {
  if (!cloudinaryConfigured()) throw new AppError('SERVICE_UNAVAILABLE', 'File storage is not configured on the server.');
  const asset = await (await db()).collection('assets').findOne({ _id: id });
  if (!asset) throw new AppError('NOT_FOUND', 'That file is not in the library.');
  return originalUrl(asset, asset.publicId.split('/').pop());
}

/* ------------------------------------------------------------------ walking an entry */

function rewrite(node, value, def, ctx, path) {
  switch (node.kind) {
    case 'group': {
      const out = { ...(value && typeof value === 'object' ? value : {}) };
      for (const [k, child] of Object.entries(node.fields)) out[k] = rewrite(child, value?.[k], def?.[k], ctx, path ? `${path}.${k}` : k);
      return out;
    }
    case 'collection':
      return (Array.isArray(value) ? value : []).map((item, i) => {
        const d = node.idKey ? (Array.isArray(def) ? def.find((x) => x?.[node.idKey] === item?.[node.idKey]) : undefined) : Array.isArray(def) ? def[i] : undefined;
        // fields the editor never changes (a social link's name and icon, a machine's id) come from the website default
        const out = { ...Object.fromEntries((node.readonly ?? []).filter((k) => d && k in d).map((k) => [k, d[k]])), ...item };
        for (const [k, child] of Object.entries(node.item.fields)) out[k] = rewrite(child, item?.[k], d?.[k], ctx, `${path}[${i}].${k}`);
        return out;
      });
    case 'image':
    case 'video':
      return mediaRef(node, value, def, ctx, path);
    default:
      return value;
  }
}

function mediaRef(node, value, def, ctx, path) {
  const kind = node.kind;
  if (value && typeof value === 'object' && value.assetId) {
    const asset = ctx.assets.get(value.assetId);
    if (!asset) return { source: 'library', kind, missing: true, note: 'This file is no longer in the library.' };
    // the file is the original; the crop and clip say which part of it the website shows
    return { source: 'library', kind, file: ctx.library(asset, path), alt: value.alt || asset.alt || '', ...(value.crop ? { crop: value.crop } : {}), ...(value.trim ? { clip: value.trim } : {}) };
  }
  const src = typeof def === 'string' ? def : def?.src;
  if (!src) return null;
  const ref = { source: 'website', kind, file: ctx.site(src, path, kind), ...(def?.alt ? { alt: def.alt } : {}) };
  if (def?.poster) ref.poster = ctx.site(def.poster, path, 'image');
  if (ref.file === null) return { source: 'external', kind, url: src };
  return ref;
}

function newContext(assets, usage, files = new Map()) { // files: path in the zip -> { url, kind, usedBy: [] }
  const add = (path, url, kind, usedBy) => { const f = files.get(path) ?? { url, kind, usedBy: [] }; if (usedBy && !f.usedBy.includes(usedBy)) f.usedBy.push(usedBy); files.set(path, f); return path; };
  return {
    assets, files,
    library: (asset, usedBy) => add(`media/library/${asset.publicId.split('/').pop()}.${asset.format}`, originalUrl(asset), asset.resourceType, usedBy ? `${usage}: ${usedBy}` : undefined),
    site: (src, usedBy, kind) => (src.startsWith('/') ? add(`media/website${src}`, `${websiteOrigin()}${src}`, kind, `${usage}: ${usedBy}`) : null),
  };
}

/* ------------------------------------------------------------------ the zip */

function makeWriter(res) {
  let closed = false;
  res.on('close', () => { closed = true; });
  const writer = new ZipWriter((buffer) => (closed ? Promise.resolve() : new Promise((resolve) => { if (res.write(buffer)) resolve(); else { res.once('drain', resolve); res.once('close', resolve); } })));
  return { writer, isClosed: () => closed };
}

async function* fetchFile(url, status) {
  let response;
  try { response = await fetch(url, { signal: AbortSignal.timeout(10 * 60 * 1000) }); } catch { status.error = 'could not be reached'; return; }
  if (!response.ok || !response.body) { status.error = `the server answered ${response.status}`; return; }
  for await (const chunk of Readable.fromWeb(response.body)) yield chunk;
}

/** Writes every file of `ctx.files` into the zip and returns the index rows (what was included, what failed). */
export async function addFiles(zip, isClosed, files) {
  const rows = [];
  for (const [path, file] of files) {
    if (isClosed()) break;
    const status = {};
    // A failed download must not leave a half file: buffer nothing, but write the entry only when the first byte arrives
    const iterator = fetchFile(file.url, status)[Symbol.asyncIterator]();
    const first = await iterator.next();
    if (first.done) { rows.push({ file: path, kind: file.kind, usedBy: file.usedBy, status: 'failed', note: status.error ?? 'the file is empty' }); continue; }
    const bytes = await zip.add(path, (async function* () { yield first.value; for (;;) { const n = await iterator.next(); if (n.done) return; yield n.value; } })());
    rows.push({ file: path, kind: file.kind, usedBy: file.usedBy, bytes, status: 'included' });
  }
  return rows;
}

function begin(res, name, type) {
  res.writeHead(200, { 'content-type': type, 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex, nofollow' });
}

const README = (scope) => `Basant CMS export (${scope}), ${new Date().toISOString()}

content.json   the text and settings of each page as shown in the CMS, and an "index" of what is in this file
media/library  files uploaded in the CMS, in the format they were uploaded in
media/website  the pictures and films the website itself still shows on these pages

In content.json every picture or film is { source, file, alt }; "file" is its path in this ZIP.
`;

/** Pure part of an entries export: the content.json body and the table of files to add. `docs` maps key -> stored entry. */
export function collectEntries(wanted, docs, assets, withMedia) {
  const { schemas, defaults: defs } = defaults();
  const entries = {};
  const index = { entries: [], media: [] };
  const files = new Map();
  for (const key of wanted) {
    const schema = schemas[key];
    const doc = docs.get(key);
    const ctx = newContext(assets, schema.title, files); // one shared file table, each page labels its own use of a file
    const value = effective(schema.root, defs[key], doc?.data);
    const content = rewrite(schema.root, value, defs[key], ctx, '');
    entries[key] = { title: schema.title, group: schema.group, sections: Object.fromEntries(schema.sections.map(({ id }) => [id, doc?.sections?.[id] !== false])), content };
    index.entries.push({ key, title: schema.title, group: schema.group, edited: Boolean(doc && (Object.keys(doc.data ?? {}).length || doc.sections)), version: doc?.version ?? 0, updatedAt: doc?.updatedAt ?? null, updatedBy: doc?.updatedBy ?? null });
  }
  return { entries, index, files };
}

/**
 * Streams an export. `keys` is a list of entry keys; `withMedia` false answers with the JSON file alone.
 * Errors before the first byte are normal API errors; after that a missing file is reported inside the index instead.
 */
export async function streamEntriesExport(res, user, { keys, withMedia }) {
  const { schemas } = defaults();
  const wanted = keys.length ? keys : Object.keys(schemas);
  for (const key of wanted) if (!schemas[key]) throw new AppError('NOT_FOUND', `There is no page or section called "${key}".`);
  const database = await db();
  const docs = new Map((await database.collection('entries').find({ _id: { $in: wanted } }).toArray()).map((d) => [d._id, d]));
  const ids = new Set();
  for (const d of docs.values()) for (const id of collectAssetIds(d.data)) ids.add(id);
  const assets = await assetsById(ids);

  const { entries, index, files } = collectEntries(wanted, docs, assets, withMedia);
  const scope = keys.length === 1 ? keys[0] : keys.length ? `${keys.length}-pages` : 'all';
  const meta = { format: 'basant-cms-export', version: 1, exportedAt: new Date().toISOString(), exportedBy: user.username, scope: wanted };
  const name = `basant-${scope}-${day()}`;

  if (!withMedia) {
    begin(res, `${name}.json`, 'application/json; charset=utf-8');
    // no files travel with it, so each picture and film is listed with the address it can be downloaded from
    index.media = [...files].map(([file, f]) => ({ file, kind: f.kind, usedBy: f.usedBy, url: f.url }));
    res.end(JSON.stringify({ ...meta, index, entries }, null, 2));
    return;
  }
  begin(res, `${name}.zip`, 'application/zip');
  const { writer, isClosed } = makeWriter(res);
  try {
    index.media = await addFiles(writer, isClosed, files);
    await writer.add('content.json', JSON.stringify({ ...meta, index, entries }, null, 2));
    await writer.add('README.txt', README(scope));
    await writer.finish();
    res.end();
  } catch (error) {
    console.log(JSON.stringify({ level: 'error', message: `export failed: ${error?.message ?? error}` }));
    res.destroy(); // headers are out already: cut the connection so the browser reports a failed download, not a short zip
  }
}

/** The whole file library as a ZIP: every file in its original format, and an index with descriptions and sizes. */
export async function streamLibraryExport(res, user) {
  if (!cloudinaryConfigured()) throw new AppError('SERVICE_UNAVAILABLE', 'File storage is not configured on the server.');
  const docs = await (await db()).collection('assets').find({}).sort({ createdAt: -1 }).toArray();
  if (!docs.length) throw new AppError('NOT_FOUND', 'The file library is empty, so there is nothing to download.');
  begin(res, `basant-files-${day()}.zip`, 'application/zip');
  const { writer, isClosed } = makeWriter(res);
  const ctx = newContext(new Map(), 'Files');
  const byPath = new Map();
  for (const a of docs) byPath.set(ctx.library(a), a);
  let rows;
  try { rows = await addFiles(writer, isClosed, ctx.files); } catch (error) { console.log(JSON.stringify({ level: 'error', message: `export failed: ${error?.message ?? error}` })); res.destroy(); return; }
  const index = rows.map((row) => { const a = byPath.get(row.file); return { file: row.file, status: row.status, ...(row.note ? { note: row.note } : {}), kind: a.resourceType, format: a.format, width: a.width ?? null, height: a.height ?? null, bytes: a.bytes ?? null, alt: a.alt || '', uploadedAt: a.createdAt ?? null }; });
  try {
  await writer.add('index.json', JSON.stringify({ format: 'basant-cms-files', version: 1, exportedAt: new Date().toISOString(), exportedBy: user.username, files: index }, null, 2));
  await writer.finish();
  res.end();
  } catch (error) { console.log(JSON.stringify({ level: 'error', message: `export failed: ${error?.message ?? error}` })); res.destroy(); }
}

/** One of the website's own pictures or films (the default a slot shows), downloaded in its original format. */
export async function streamSiteFile(res, path) {
  if (!/^\/(imgs|video|social)\/[A-Za-z0-9._\/-]+$/.test(path) || path.includes('..') || !websiteOrigin()) throw new AppError('VALIDATION_FAILED', 'That is not one of the website\'s pictures or films.');
  let upstream;
  try { upstream = await fetch(`${websiteOrigin()}${path}`, { signal: AbortSignal.timeout(10 * 60 * 1000) }); } catch { throw new AppError('UPSTREAM_FAILED', 'The website could not be reached.'); }
  if (!upstream.ok || !upstream.body) throw new AppError(upstream.status === 404 ? 'NOT_FOUND' : 'UPSTREAM_FAILED', 'The website does not have that file.');
  const name = path.split('/').pop();
  res.writeHead(200, { 'content-type': upstream.headers.get('content-type') || 'application/octet-stream', ...(upstream.headers.get('content-length') ? { 'content-length': upstream.headers.get('content-length') } : {}), 'content-disposition': `attachment; filename="${name}"`, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex, nofollow' });
  try { for await (const chunk of Readable.fromWeb(upstream.body)) { if (!res.write(chunk)) await new Promise((r) => { res.once('drain', r); res.once('close', r); }); } res.end(); } catch { res.destroy(); }
}
