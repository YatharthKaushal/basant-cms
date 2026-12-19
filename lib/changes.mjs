// "What changed": compares two saved states of one page, field by field, so an editor can see the old value next to the new one.
//   Draft against live   the page as saved now, against what the latest release published (or the website's built-in content when nothing was published yet).
//   History entry        one history entry, against the entry before it.
// Both states are first turned into full values with the same effective() the editor uses, so "site default" and "edited to the same words" read the same.
import { AppError } from '../http.mjs';
import { assetsById, previewUrl, thumbUrl } from './assets.mjs';
import { db } from './db.mjs';
import { defaults } from './defaults.mjs';
import { collectAssetIds, deepEqual, effective, humanize } from './schema.mjs';

const MAX_TEXT = 600;
const text = (v) => { const s = typeof v === 'string' ? v : v == null ? '' : String(v); return s.length > MAX_TEXT ? `${s.slice(0, MAX_TEXT)}…` : s; };
const labelOf = (node, key) => node?.label || humanize(key);

function itemTitle(node, item, index) {
  const t = item?.[node.titleKey];
  return typeof t === 'string' && t.trim() ? t.trim().slice(0, 60) : `${node.itemLabel || 'Item'} ${index + 1}`;
}

function leafText(node, v) {
  if (node.kind === 'toggle') return v ? 'On' : 'Off';
  if (node.kind === 'lines' || node.kind === 'stringList') return text((v ?? []).join('\n'));
  if (node.kind === 'table') return text((v ?? []).map((row) => row.join(' | ')).join('\n'));
  return text(v);
}

function walk(node, a, b, path, out) {
  switch (node.kind) {
    case 'group':
      for (const [k, child] of Object.entries(node.fields)) walk(child, a?.[k], b?.[k], [...path, labelOf(child, k)], out);
      return;
    case 'collection': return walkList(node, a ?? [], b ?? [], path, out);
    case 'image': case 'video':
      if (!deepEqual(a ?? null, b ?? null)) out.push({ path, kind: 'media', media: node.kind, before: a ?? null, after: b ?? null });
      return;
    default:
      if (!deepEqual(a, b)) out.push({ path, kind: 'text', before: leafText(node, a), after: leafText(node, b) });
  }
}

function walkList(node, a, b, path, out) {
  const id = node.idKey;
  const sameItem = id ? (x, y) => x?.[id] !== undefined && x[id] === y?.[id] : (x, y, i, j) => i === j;
  const matchedB = new Set();
  a.forEach((x, i) => {
    const j = b.findIndex((y, jj) => !matchedB.has(jj) && sameItem(x, y, i, jj));
    const name = itemTitle(node, x, i);
    if (j < 0) { out.push({ path: [...path, name], kind: 'item', change: 'removed' }); return; }
    matchedB.add(j);
    const y = b[j];
    if ((x.visible !== false) !== (y.visible !== false)) out.push({ path: [...path, name], kind: 'item', change: y.visible === false ? 'hidden' : 'shown' });
    walk(node.item, x, y, [...path, itemTitle(node, y, j)], out);
  });
  b.forEach((y, j) => { if (!matchedB.has(j)) out.push({ path: [...path, itemTitle(node, y, j)], kind: 'item', change: 'added' }); });
  if (id && node.reorder) {
    const order = (list) => list.filter((x) => a.some((y) => y[id] === x[id]) && b.some((y) => y[id] === x[id])).map((x) => x[id]);
    const oa = order(a), ob = order(b);
    if (!deepEqual(oa, ob)) out.push({ path: [...path, 'Order'], kind: 'text', before: oa.map((k) => itemTitle(node, a.find((x) => x[id] === k), 0)).join(', '), after: ob.map((k) => itemTitle(node, b.find((x) => x[id] === k), 0)).join(', ') });
  }
}

/** Diff of two stored (sparse) states of one page. */
export async function diffStates(key, beforeState, afterState) {
  const schema = defaults().schemas[key];
  if (!schema) throw new AppError('NOT_FOUND', 'There is no such page or section.');
  const def = defaults().defaults[key];
  const before = effective(schema.root, def, beforeState?.data);
  const after = effective(schema.root, def, afterState?.data);
  const changes = [];
  walk(schema.root, before, after, [], changes);
  for (const s of schema.sections ?? []) {
    const was = beforeState?.sections?.[s.id] !== false, is = afterState?.sections?.[s.id] !== false;
    if (was !== is) changes.push({ path: ['Section: ' + s.label], kind: 'text', before: was ? 'Shown' : 'Hidden', after: is ? 'Shown' : 'Hidden' });
  }
  const ids = new Set([...collectAssetIds(beforeState?.data), ...collectAssetIds(afterState?.data)]);
  const found = ids.size ? await assetsById([...ids]) : new Map();
  const assets = {};
  for (const [id, a] of found) assets[id] = { id, name: String(a.publicId || '').split('/').pop(), alt: a.alt || '', width: a.width, height: a.height, resourceType: a.resourceType, thumb: thumbUrl(a), preview: previewUrl(a) };
  return { changes, assets };
}

/** The page as saved now against what is live. */
export async function changesAgainstLive(key) {
  if (!defaults().schemas[key]) throw new AppError('NOT_FOUND', 'There is no such page or section.');
  const database = await db();
  const [doc, latest] = await Promise.all([
    database.collection('entries').findOne({ _id: key }),
    database.collection('releases').find({}, { projection: { number: 1, state: 1 } }).sort({ number: -1 }).limit(1).toArray(),
  ]);
  const release = latest[0];
  if (release && !release.state) return { key, baseline: 'unknown', baselineLabel: `release ${release.number}`, changes: [], assets: {}, note: 'That release was published before changes were recorded, so it cannot be compared.' };
  const live = release ? (release.state[key] ?? { data: {} }) : { data: {} };
  const { changes, assets } = await diffStates(key, live, { data: doc?.data ?? {}, sections: doc?.sections });
  return { key, baseline: release ? 'release' : 'defaults', baselineLabel: release ? `release ${release.number}, what is live now` : 'the website\'s built-in content (nothing has been published yet)', changes, assets };
}

/** One history entry against the entry before it. */
export async function changesInRevision(key, version) {
  if (!defaults().schemas[key]) throw new AppError('NOT_FOUND', 'There is no such page or section.');
  const revisions = (await db()).collection('revisions');
  const [rev, prev] = await Promise.all([
    revisions.findOne({ key, version }),
    revisions.find({ key, version: { $lt: version } }).sort({ version: -1 }).limit(1).toArray(),
  ]);
  if (!rev) throw new AppError('NOT_FOUND', 'That version is no longer in the history.');
  const { changes, assets } = await diffStates(key, prev[0] ?? { data: {} }, rev);
  return { key, version, baseline: prev[0] ? 'previous' : 'defaults', baselineLabel: prev[0] ? `version ${prev[0].version}` : 'the website\'s built-in content', changes, assets };
}

/** True when the page as saved differs from what the latest release published. Pages with no release to compare fall back to version numbers. */
export function differsFromLive(doc, release, key) {
  if (!release) return Boolean(doc && (Object.keys(doc.data ?? {}).length || doc.sections));
  if (!release.state) return (doc?.version ?? 0) !== (release.versions?.[key] ?? 0);
  const live = release.state[key] ?? {};
  return !deepEqual(doc?.data ?? {}, live.data ?? {}) || !deepEqual(doc?.sections ?? {}, live.sections ?? {});
}
