// Editable entries: one MongoDB document per key, holding only what an editor changed (sparse overrides) plus a version
// number for conflict detection. The website's own defaults ship with this service (defaults.mjs).
import { AppError } from '../http.mjs';
import { assetsById, previewUrl, thumbUrl } from './assets.mjs';
import { db } from './db.mjs';
import { defaults } from './defaults.mjs';
import { differsFromLive } from './changes.mjs';
import { recordRevision } from './history.mjs';
import { collectAssetIds, effective, sparsify, validate } from './schema.mjs';

function schemaFor(key) {
  const schema = defaults().schemas[key];
  if (!schema) throw new AppError('NOT_FOUND', 'There is no such page or section to edit.');
  return schema;
}

const sectionMap = (schema, stored) => Object.fromEntries(schema.sections.map(({ id }) => [id, stored?.[id] !== false]));
const sectionsOut = (schema, input) => {
  const sparse = {};
  for (const { id } of schema.sections) if (input?.[id] === false) sparse[id] = false;
  return Object.keys(sparse).length ? sparse : undefined;
};

/** What the entry list shows. */
export async function listEntries() {
  const database = await db();
  const [docs, latest] = await Promise.all([
    database.collection('entries').find({}).toArray(),
    database.collection('releases').find({}, { projection: { number: 1, versions: 1, state: 1 } }).sort({ number: -1 }).limit(1).toArray(),
  ]);
  const byKey = new Map(docs.map((d) => [d._id, d]));
  return Object.values(defaults().schemas).map((schema) => {
    const doc = byKey.get(schema.key);
    return {
      key: schema.key, title: schema.title, group: schema.group, description: schema.description,
      edited: Boolean(doc && (Object.keys(doc.data ?? {}).length || doc.sections)),
      updatedAt: doc?.updatedAt ?? null, updatedBy: doc?.updatedBy ?? null,
      // compared by content, not by version number: saving and then resetting a page leaves it exactly as it is live
      unpublished: differsFromLive(doc, latest[0], schema.key),
    };
  });
}

/** Everything the editor needs for one entry: the schema, the defaults and the current values. */
export async function getEntry(key) {
  const schema = schemaFor(key);
  const def = defaults().defaults[key];
  const doc = await (await db()).collection('entries').findOne({ _id: key });
  const value = effective(schema.root, def, doc?.data);
  const assets = await assetsById(collectAssetIds(doc?.data));
  const refs = {};
  for (const id of collectAssetIds(doc?.data)) {
    const asset = assets.get(id);
    refs[id] = asset ? { id, thumb: thumbUrl(asset), preview: previewUrl(asset), width: asset.width, height: asset.height, duration: asset.duration ?? null, resourceType: asset.resourceType, alt: asset.alt || '', publicId: asset.publicId } : null;
  }
  return {
    key, schema, defaults: def, value, sections: sectionMap(schema, doc?.sections), assetRefs: refs,
    version: doc?.version ?? 0, updatedAt: doc?.updatedAt ?? null, updatedBy: doc?.updatedBy ?? null,
  };
}

export async function saveEntry(user, key, body) {
  const schema = schemaFor(key);
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw new AppError('VALIDATION_FAILED', 'Send the form values as JSON.');
  if (!Number.isInteger(body.version) || body.version < 0) throw new AppError('VALIDATION_FAILED', 'The version is missing. Reload the page and try again.', { fields: { version: 'Missing version.' } });
  const def = defaults().defaults[key];
  const assets = await assetsById(collectAssetIds(body.value));
  const { ok, errors, clean } = validate(schema.root, body.value, { assets }, '', {}, def);
  if (!ok) {
    const count = Object.keys(errors).length;
    throw new AppError('VALIDATION_FAILED', count === 1 ? 'One field needs fixing.' : `${count} fields need fixing.`, { fields: errors });
  }
  const sparse = sparsify(schema.root, def, clean) ?? {};
  const sections = sectionsOut(schema, body.sections);
  const now = new Date();
  const entries = (await db()).collection('entries');
  const set = { data: sparse, updatedAt: now, updatedBy: user.username };
  const update = { $set: set, $inc: { version: 1 }, ...(sections ? {} : { $unset: { sections: '' } }) };
  if (sections) set.sections = sections;

  let version;
  const previous = await entries.findOne({ _id: key });
  if (body.version === 0) {
    try {
      await entries.insertOne({ _id: key, data: sparse, ...(sections ? { sections } : {}), version: 1, updatedAt: now, updatedBy: user.username, createdAt: now });
      version = 1;
    } catch (error) {
      if (error?.code === 11000) throw await conflict(entries, key);
      throw error;
    }
  } else {
    const res = await entries.findOneAndUpdate({ _id: key, version: body.version }, update, { returnDocument: 'after' });
    const doc = res?.value ?? res;
    if (!doc || typeof doc.version !== 'number') throw await conflict(entries, key);
    version = doc.version;
  }
  // an optional short note travels with the history entry (it explains why the change was made)
  const note = typeof body.note === 'string' ? body.note.trim().slice(0, 300) : '';
  await recordRevision({ key, version, data: sparse, sections, by: user.username, action: 'save', previous, note });
  return { version, updatedAt: now, updatedBy: user.username, changed: Object.keys(sparse).length > 0 || Boolean(sections) };
}

async function conflict(entries, key) {
  const current = await entries.findOne({ _id: key }, { projection: { updatedAt: 1, updatedBy: 1, version: 1 } });
  return new AppError('CONFLICT', current ? `Someone else saved this at ${current.updatedAt.toISOString()} (${current.updatedBy}). Reload to see their changes before saving yours.` : 'This entry changed. Reload and try again.', { details: { updatedBy: current?.updatedBy ?? null, updatedAt: current?.updatedAt ?? null, version: current?.version ?? null } });
}

/** Clears every override of one entry (back to the website default). */
export async function resetEntry(user, key) {
  schemaFor(key);
  const entries = (await db()).collection('entries');
  const now = new Date();
  const previous = await entries.findOne({ _id: key });
  if (!previous) return { ok: true }; // never edited, nothing to reset
  const res = await entries.findOneAndUpdate({ _id: key }, { $set: { data: {}, updatedAt: now, updatedBy: user.username }, $unset: { sections: '' }, $inc: { version: 1 } }, { returnDocument: 'after' });
  const doc = res?.value ?? res;
  await recordRevision({ key, version: doc.version, data: {}, by: user.username, action: 'reset', previous });
  return { ok: true };
}
