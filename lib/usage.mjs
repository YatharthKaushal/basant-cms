// Where each library file is used: chosen on a page (draft), in the live release (published), or only kept in a page's history.
// The website's own built-in pictures are not tracked here: a file shows as "not on any page" until an editor chooses it on one.
import { db } from './db.mjs';
import { defaults } from './defaults.mjs';
import { humanize } from './schema.mjs';

const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

function itemName(node, item, index) {
  const t = item?.[node.titleKey];
  return typeof t === 'string' && t.trim() ? t.trim().slice(0, 50) : `${node.itemLabel || 'Item'} ${index + 1}`;
}

/** Finds every picture or film slot in `value` that holds an asset, with the readable path to it. */
export function locate(node, value, path, found) {
  if (!node || value === undefined || value === null) return;
  if (node.kind === 'image' || node.kind === 'video') {
    if (isObj(value) && typeof value.assetId === 'string') found.push({ assetId: value.assetId, field: path.join(' › ') });
    return;
  }
  if (node.kind === 'group') {
    for (const [k, child] of Object.entries(node.fields)) locate(child, value?.[k], [...path, child.label || humanize(k)], found);
  } else if (node.kind === 'collection' && Array.isArray(value)) {
    value.forEach((item, i) => locate(node.item, item, [...path, itemName(node, item, i)], found));
  }
}

function add(index, found, base) {
  for (const f of found) {
    const list = index.get(f.assetId) ?? [];
    if (!list.some((u) => u.key === base.key && u.kind === base.kind && u.field === f.field && u.version === base.version)) list.push({ ...base, field: f.field });
    index.set(f.assetId, list);
  }
}

/** Slots that show the website's own picture or film (nothing chosen): the default's file path and where it sits. */
export function locateDefaults(node, def, stored, path, found) {
  if (!node) return;
  if (node.kind === 'image' || node.kind === 'video') {
    if (isObj(stored) && typeof stored.assetId === 'string') return;
    const src = typeof def === 'string' ? def : def?.src;
    if (typeof src === 'string' && src.startsWith('/')) found.push({ source: src, field: path.join(' › ') });
    return;
  }
  if (node.kind === 'group') {
    for (const [k, child] of Object.entries(node.fields)) locateDefaults(child, def?.[k], stored?.[k], [...path, child.label || humanize(k)], found);
  } else if (node.kind === 'collection' && Array.isArray(def)) {
    const storedList = Array.isArray(stored) ? stored : [];
    def.forEach((d, i) => {
      const s = node.idKey ? storedList.find((x) => x?.[node.idKey] === d?.[node.idKey]) : storedList[i];
      if (s?.visible === false) return;
      locateDefaults(node.item, d, s, [...path, itemName(node, d, i)], found);
    });
  }
}

/** Map of assetId -> [{ key, title, field, kind: 'draft' | 'published' | 'history' | 'default', version? }]. */
export async function usageIndex() {
  const database = await db();
  const schemas = defaults().schemas;
  const [entries, latest, revisions, seeded] = await Promise.all([
    database.collection('entries').find({}, { projection: { data: 1, version: 1 } }).toArray(),
    database.collection('releases').find({}, { projection: { number: 1, state: 1 } }).sort({ number: -1 }).limit(1).toArray(),
    database.collection('revisions').find({}, { projection: { key: 1, version: 1, data: 1 } }).toArray(),
    database.collection('assets').find({ source: { $exists: true } }, { projection: { source: 1 } }).toArray(),
  ]);
  const index = new Map();
  const scan = (key, data, base) => {
    const schema = schemas[key];
    if (!schema) return;
    const found = [];
    locate(schema.root, data, [], found);
    add(index, found, { key, title: schema.title, ...base });
  };
  const current = new Map(entries.map((e) => [e._id, e.version]));
  for (const e of entries) scan(e._id, e.data, { kind: 'draft' });
  // a file that is a copy of one the website ships with: where the website shows it unless an editor chose another
  const bySource = new Map(seeded.map((a) => [a.source, a._id]));
  if (bySource.size) {
    for (const [key, schema] of Object.entries(schemas)) {
      const found = [];
      locateDefaults(schema.root, defaults().defaults[key], entries.find((e) => e._id === key)?.data, [], found);
      for (const f of found) { const id = bySource.get(f.source); if (id) add(index, [{ assetId: id, field: f.field }], { key, title: schema.title, kind: 'default' }); }
    }
  }
  const release = latest[0];
  if (release?.state) for (const [key, s] of Object.entries(release.state)) scan(key, s?.data, { kind: 'published', version: release.number });
  // an entry in the history that is the page as it is now adds nothing
  for (const r of revisions) if (r.version !== current.get(r.key)) scan(r.key, r.data, { kind: 'history', version: r.version });
  return index;
}

export const usageCounts = (list = []) => ({
  draft: list.filter((u) => u.kind === 'draft').length,
  published: list.filter((u) => u.kind === 'published').length,
  history: list.filter((u) => u.kind === 'history').length,
  default: list.filter((u) => u.kind === 'default').length,
});
