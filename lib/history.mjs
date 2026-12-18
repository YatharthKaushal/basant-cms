// History and rollback.
//   Entry history   every change to a page (save, reset, restore) keeps a copy of the page's state, newest 50 per page.
//   Release restore a release keeps the editor state it was published from, so the pages can be put back to it, either as
//                   drafts to review, or straight away as a new release (a rollback of the live site).
// Nothing is ever overwritten without a copy: a restore is itself a new change, with its own history entry.
import { AppError } from '../http.mjs';
import { assetsById } from './assets.mjs';
import { db } from './db.mjs';
import { defaults } from './defaults.mjs';
import { collectAssetIds, deepEqual, effective, sparsify, validate } from './schema.mjs';

const KEEP = 50;
const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** Which top-level parts of a page differ between two states (for the history list). */
export function changedParts(before, after) {
  const a = before ?? {}, b = after ?? {};
  if (Array.isArray(a) || Array.isArray(b)) return deepEqual(a, b) ? [] : ['list'];
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  return [...keys].filter((k) => !deepEqual(a[k], b[k]));
}

/** Writes one history entry. Best effort: a failure here is logged and never blocks the change that was just saved. */
export async function recordRevision({ key, version, data, sections, by, action, previous, note }) {
  try {
    const revisions = (await db()).collection('revisions');
    const changed = [...changedParts(previous?.data, data)];
    if (!deepEqual(previous?.sections ?? {}, sections ?? {})) changed.push('sections');
    await revisions.insertOne({ key, version, data: data ?? {}, ...(sections ? { sections } : {}), at: new Date(), by, action, changed: changed.slice(0, 12), ...(note ? { note } : {}) });
    const old = await revisions.find({ key }, { projection: { version: 1 } }).sort({ version: -1 }).skip(KEEP).limit(1).toArray();
    if (old[0]) await revisions.deleteMany({ key, version: { $lte: old[0].version } });
  } catch (error) {
    console.error(JSON.stringify({ level: 'error', msg: 'history entry not written', key, version, error: String(error?.message ?? error) }));
  }
}

function schemaFor(key) {
  const schema = defaults().schemas[key];
  if (!schema) throw new AppError('NOT_FOUND', 'There is no such page or section.');
  return schema;
}

/** Newest first. */
export async function listHistory(key) {
  schemaFor(key);
  const database = await db();
  const [docs, current] = await Promise.all([
    database.collection('revisions').find({ key }, { projection: { data: 0, sections: 0 } }).sort({ version: -1 }).limit(KEEP).toArray(),
    database.collection('entries').findOne({ _id: key }, { projection: { version: 1 } }),
  ]);
  return docs.map((r) => ({ version: r.version, at: r.at, by: r.by, action: r.action, changed: r.changed ?? [], note: r.note ?? null, current: r.version === current?.version }));
}

/** A stored asset reference whose file was deleted from the library becomes "use the site default" (null). */
function dropMissingAssets(value, assets, tally) {
  if (Array.isArray(value)) return value.map((v) => dropMissingAssets(v, assets, tally));
  if (isObj(value)) {
    if (typeof value.assetId === 'string') {
      if (assets.has(value.assetId)) return value;
      tally.dropped++;
      return null;
    }
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, dropMissingAssets(v, assets, tally)]));
  }
  return value;
}

/** Checks a stored state against today's schema and works out what would be saved. Throws when it can no longer be valid. */
async function prepare(key, state) {
  const schema = schemaFor(key);
  const def = defaults().defaults[key];
  const data = state?.data ?? {};
  const assets = await assetsById(collectAssetIds(data));
  const tally = { dropped: 0 };
  const cleaned = dropMissingAssets(data, assets, tally);
  const value = effective(schema.root, def, cleaned);
  const result = validate(schema.root, value, { assets }, '', {}, def);
  if (!result.ok) {
    throw new AppError('VALIDATION_FAILED', `${schema.title} cannot be restored: it no longer passes the checks.`, { fields: Object.fromEntries(Object.entries(result.errors).map(([k, v]) => [`${key}.${k}`, v])), details: { entries: [key] } });
  }
  const sparse = sparsify(schema.root, def, result.clean) ?? {};
  const sections = {};
  for (const { id } of schema.sections) if (state?.sections?.[id] === false) sections[id] = false;
  return { key, title: schema.title, data: sparse, sections: Object.keys(sections).length ? sections : undefined, dropped: tally.dropped };
}

/** Saves a prepared state as the page's new current version and records it in the history. */
async function apply(user, prepared, { action, note }) {
  const entries = (await db()).collection('entries');
  const before = await entries.findOne({ _id: prepared.key });
  const now = new Date();
  const update = {
    $set: { data: prepared.data, updatedAt: now, updatedBy: user.username, ...(prepared.sections ? { sections: prepared.sections } : {}) },
    $inc: { version: 1 }, $setOnInsert: { createdAt: now },
    ...(prepared.sections ? {} : { $unset: { sections: '' } }),
  };
  // an upsert cannot unset on insert, so a missing entry is created first
  if (!before) await entries.updateOne({ _id: prepared.key }, { $setOnInsert: { data: {}, version: 0, createdAt: now } }, { upsert: true });
  const res = await entries.findOneAndUpdate({ _id: prepared.key }, update, { returnDocument: 'after' });
  const doc = res?.value ?? res;
  await recordRevision({ key: prepared.key, version: doc.version, data: prepared.data, sections: prepared.sections, by: user.username, action, previous: before, note });
  return doc.version;
}

/** Puts one page back to how it was at an earlier version. The state it replaces stays in the history. */
export async function restoreRevision(user, key, version) {
  schemaFor(key);
  if (!Number.isInteger(version) || version < 1) throw new AppError('VALIDATION_FAILED', 'Choose a version to restore.');
  const database = await db();
  const revision = await database.collection('revisions').findOne({ key, version });
  if (!revision) throw new AppError('NOT_FOUND', 'That version is no longer in the history.');
  const prepared = await prepare(key, revision);
  const newVersion = await apply(user, prepared, { action: 'restore', note: `Restored version ${version}` });
  return { version: newVersion, restoredFrom: version, dropped: prepared.dropped };
}

const sameState = (doc, state) => deepEqual(doc?.data ?? {}, state?.data ?? {}) && deepEqual(doc?.sections ?? {}, state?.sections ?? {});

/**
 * Puts every page back to the state of an earlier release.
 *   dryRun   only reports which pages would change
 *   publish  also publishes the result as a new release (a rollback of the live site)
 * All pages are checked first; if any cannot be restored, nothing is changed.
 */
export async function restoreRelease(user, id, { publish: publishNow = false, dryRun = false, note = '' } = {}, publishFn) {
  const database = await db();
  const release = await database.collection('releases').findOne({ _id: id }, { projection: { snapshot: 0 } });
  if (!release) throw new AppError('NOT_FOUND', 'There is no such release.');
  if (!release.state) throw new AppError('CONFLICT', `Release ${release.number} was published before restoring was possible, so its page data was not kept.`);
  const docs = await database.collection('entries').find({}).toArray();
  const byKey = new Map(docs.map((d) => [d._id, d]));
  const { schemas } = defaults();

  const changes = Object.keys(schemas).filter((key) => !sameState(byKey.get(key), release.state[key]));
  const report = changes.map((key) => ({ key, title: schemas[key].title }));
  if (dryRun) return { number: release.number, changes: report, published: null, dropped: 0 };

  const prepared = [];
  const failures = {};
  for (const key of changes) {
    try { prepared.push(await prepare(key, release.state[key])); } catch (error) {
      if (error instanceof AppError && error.fields) Object.assign(failures, error.fields); else throw error;
    }
  }
  if (Object.keys(failures).length) throw new AppError('VALIDATION_FAILED', 'This release cannot be restored: some pages no longer pass the checks.', { fields: failures });

  for (const p of prepared) await apply(user, p, { action: 'restore', note: `Restored from release ${release.number}` });
  const dropped = prepared.reduce((n, p) => n + p.dropped, 0);
  let published = null;
  if (publishNow) published = await publishFn(user, (note || `Rolled back to release ${release.number}`).slice(0, 200));
  return { number: release.number, changes: report, published, dropped };
}
