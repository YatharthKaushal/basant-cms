// Publishing: every edited entry is re-validated and turned into the exact shape the website reads, stored as an immutable
// numbered release, and then the website rebuild is triggered. The website pulls the latest release at build time.
import { AppError } from '../http.mjs';
import { assetsById, deliveryUrl } from './assets.mjs';
import { db } from './db.mjs';
import { defaults } from './defaults.mjs';
import { deployConfigured, triggerDeploy } from './deploy.mjs';
import { collectAssetIds, effective, toSnapshot, validate } from './schema.mjs';

let publishing = false;
const recent = [];
function throttlePublish() {
  const now = Date.now();
  while (recent.length && now - recent[0] > 60_000) recent.shift();
  if (recent.length >= 6) throw new AppError('RATE_LIMITED', 'Publishing too often. Wait a minute and try again.', { details: { retryAfterSeconds: 60 }, headers: { 'retry-after': '60' } });
  recent.push(now);
}

export async function publish(user, note) {
  const text = typeof note === 'string' ? note.replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  throttlePublish();
  if (publishing) throw new AppError('CONFLICT', 'A publish is already running. Wait a moment and try again.');
  publishing = true;
  try {
    const database = await db();
    const docs = await database.collection('entries').find({}).toArray();
    const { schemas, defaults: allDefaults } = defaults();
    const assets = await assetsById(new Set(docs.flatMap((d) => [...collectAssetIds(d.data)])));
    const ctx = { assets, url: deliveryUrl, warnings: [] };
    const content = {};
    const versions = {};
    const state = {}; // the editor data this release was published from, so it can be restored
    const failures = {};
    for (const doc of docs) {
      const schema = schemas[doc._id];
      if (!schema) continue; // an entry for a key the website no longer has
      versions[doc._id] = doc.version;
      state[doc._id] = { data: doc.data ?? {}, ...(doc.sections ? { sections: doc.sections } : {}) };
      // re-validate: the schema or an asset may have changed since the editor saved
      const value = effective(schema.root, allDefaults[doc._id], doc.data);
      const result = validate(schema.root, value, { assets }, '', {}, allDefaults[doc._id]);
      if (!result.ok) { failures[doc._id] = result.errors; continue; }
      const out = toSnapshot(schema.root, allDefaults[doc._id], doc.data ?? {}, ctx) ?? {};
      if (doc.sections) out.sections = doc.sections;
      if (Object.keys(out).length) content[doc._id] = out;
    }
    if (Object.keys(failures).length) {
      const first = Object.entries(failures)[0];
      throw new AppError('VALIDATION_FAILED', `Cannot publish: ${Object.keys(failures).join(', ')} no longer pass the checks. Open them and save again.`, { fields: Object.fromEntries(Object.entries(first[1]).map(([k, v]) => [`${first[0]}.${k}`, v])), details: { entries: Object.keys(failures) } });
    }

    const releases = database.collection('releases');
    const last = await releases.find({}, { projection: { number: 1 } }).sort({ number: -1 }).limit(1).toArray();
    const number = (last[0]?.number ?? 0) + 1;
    const publishedAt = new Date();
    const release = {
      _id: `rel_${number}`, number, note: text, createdAt: publishedAt, createdBy: user.username, versions, state, restorable: true, warnings: ctx.warnings,
      snapshot: { schemaVersion: 1, releaseId: `rel_${number}`, publishedAt: publishedAt.toISOString(), content },
      deploy: { status: deployConfigured() ? 'pending' : 'not-configured' },
    };
    try {
      await releases.insertOne(release);
    } catch (error) {
      if (error?.code === 11000) throw new AppError('CONFLICT', 'Another publish finished first. Reload and try again.');
      throw error;
    }
    release.deploy = await runDeploy(releases, release._id);
    return summary(release);
  } finally {
    publishing = false;
  }
}

async function runDeploy(releases, id) {
  if (!deployConfigured()) return { status: 'not-configured' };
  let deploy;
  try {
    const result = await triggerDeploy();
    deploy = { status: 'triggered', at: result.triggeredAt, deploymentId: result.deploymentId };
  } catch (error) {
    deploy = { status: 'failed', at: new Date().toISOString(), message: error instanceof AppError ? error.message : 'The deploy could not be started.' };
  }
  await releases.updateOne({ _id: id }, { $set: { deploy } });
  return deploy;
}

export async function retryDeploy(id) {
  const releases = (await db()).collection('releases');
  const release = await releases.findOne({ _id: id }, { projection: { _id: 1 } });
  if (!release) throw new AppError('NOT_FOUND', 'There is no such release.');
  if (!deployConfigured()) throw new AppError('SERVICE_UNAVAILABLE', 'The deploy webhook is not configured on the server.');
  const deploy = await runDeploy(releases, id);
  if (deploy.status === 'failed') throw new AppError('UPSTREAM_FAILED', deploy.message);
  return deploy;
}

const summary = (r) => ({ id: r._id, restorable: Boolean(r.restorable), number: r.number, note: r.note, createdAt: r.createdAt, createdBy: r.createdBy, deploy: r.deploy, warnings: r.warnings ?? [], entries: Object.keys(r.snapshot?.content ?? {}) });

export async function listReleases() {
  const docs = await (await db()).collection('releases').find({}, { projection: { snapshot: 0, state: 0 } }).sort({ number: -1 }).limit(30).toArray();
  return docs.map((r) => ({ id: r._id, restorable: Boolean(r.restorable), number: r.number, note: r.note, createdAt: r.createdAt, createdBy: r.createdBy, deploy: r.deploy, warnings: r.warnings ?? [], entries: Object.keys(r.versions ?? {}) }));
}

/** The latest release snapshot, or null when nothing was ever published. */
export async function latestSnapshot() {
  const docs = await (await db()).collection('releases').find({}, { projection: { snapshot: 1 } }).sort({ number: -1 }).limit(1).toArray();
  return docs[0]?.snapshot ?? null;
}
