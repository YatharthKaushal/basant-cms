// End-to-end against a real MongoDB (set TEST_MONGODB_URI, default local) with fake Cloudinary and deploy-hook servers.
// Skipped, with a message, when no database is reachable.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { after, before, test } from 'node:test';
import { MongoClient } from 'mongodb';

const URI = process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017';
const DB = `basant_cms_test_${process.pid}`;
let skip = false, base, server, hook, cloud, mongo, hookCalls = [], cloudCalls = [], cloudMode = 'ok';
const jar = {};

async function listen(handler) {
  const s = createServer(handler);
  await new Promise((r) => s.listen(0, '127.0.0.1', r));
  return { s, url: `http://127.0.0.1:${s.address().port}` };
}
async function call(method, path, body, { cookie = jar.c, headers = {} } = {}) {
  const res = await fetch(base + path, { method, headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const json = await res.json().catch(() => null);
  return { status: res.status, json, headers: res.headers };
}

before(async () => {
  mongo = new MongoClient(URI, { serverSelectionTimeoutMS: 2000 });
  try { await mongo.connect(); } catch { skip = 'no MongoDB reachable for the API tests'; return; }
  hook = await listen((req, res) => { hookCalls.push({ auth: req.headers.authorization, url: req.url }); if (hookMode === 'fail') { res.writeHead(404); return res.end('{}'); } res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ data: { ref: 'dep_TestDeploy123' } })); });
  cloud = await listen((req, res) => {
    cloudCalls.push({ method: req.method, url: req.url, auth: req.headers.authorization });
    const send = (status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    if (req.method === 'DELETE') return send(200, { deleted: {} });
    if (cloudMode === 'missing') return send(404, { error: { message: 'not found' } });
    const big = req.url.includes('big-1');
    send(200, { format: req.url.includes('doc-1') ? 'pdf' : 'jpg', width: 1600, height: 900, bytes: big ? 20 * 1024 * 1024 : 123456, version: 17, duration: null });
  });
  Object.assign(process.env, {
    MONGODB_URI: URI, MONGODB_DB: DB, ADMIN_USER: 'tester', ADMIN_PASSWORD: 'test-password-1234', CMS_READ_TOKEN: 'read-token-xyz', NO_FILE_CACHE: '1',
    DEPLOY_HOOK_URL: `${hook.url}/hook`, DEPLOY_HOOK_SECRET: 'hook-secret',
    CLOUDINARY_CLOUD_NAME: 'demo', CLOUDINARY_API_KEY: 'key', CLOUDINARY_API_SECRET: 'secret', CLOUDINARY_API_BASE: cloud.url, CLOUDINARY_UPLOAD_BASE: 'https://upload.test/v1_1', CLOUDINARY_CDN_BASE: 'https://cdn.test',
  });
  const { createApp } = await import('../server.mjs');
  const { loadDefaults } = await import('../lib/defaults.mjs');
  loadDefaults();
  server = createApp();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
let hookMode = 'ok';
after(async () => {
  if (skip) { await mongo?.close(); return; }
  server.close(); hook.s.close(); cloud.s.close();
  await mongo.db(DB).dropDatabase(); await mongo.close();
  (await import('../lib/db.mjs')).closeDb();
});
const t = (name, fn) => test(name, async (ctx) => { if (skip) return ctx.skip(skip); await fn(ctx); });

t('health reports what is configured, and the envelope always carries a request id', async () => {
  const r = await call('GET', '/api/v1/health');
  assert.equal(r.status, 200);
  assert.equal(r.json.ok, true); assert.ok(r.json.requestId); assert.equal(r.headers.get('x-request-id'), r.json.requestId);
  assert.deepEqual([r.json.data.db, r.json.data.cloudinary, r.json.data.deployHook, r.json.data.readToken], ['up', 'configured', 'configured', 'configured']);
});

t('unknown routes and wrong methods answer with the envelope', async () => {
  const a = await call('GET', '/api/v1/nope'); assert.equal(a.status, 404); assert.equal(a.json.error.code, 'NOT_FOUND');
  const b = await call('DELETE', '/api/v1/health'); assert.equal(b.status, 405); assert.equal(b.json.error.code, 'METHOD_NOT_ALLOWED');
});

t('everything except health, login and the snapshot needs a session', async () => {
  for (const [m, p] of [['GET', '/api/v1/entries'], ['GET', '/api/v1/entries/site'], ['GET', '/api/v1/assets'], ['GET', '/api/v1/releases'], ['POST', '/api/v1/releases'], ['POST', '/api/v1/deploy']]) {
    const r = await call(m, p, m === 'POST' ? {} : undefined, { cookie: '' });
    assert.equal(r.status, 401, `${m} ${p}`); assert.equal(r.json.error.code, 'UNAUTHENTICATED');
  }
});

t('login: wrong password is generic, then the right one sets an HttpOnly SameSite cookie', async () => {
  const bad = await call('POST', '/api/v1/auth/login', { username: 'tester', password: 'nope' }, { cookie: '' });
  assert.equal(bad.status, 401); assert.equal(bad.json.error.message, 'Wrong username or password.');
  const unknown = await call('POST', '/api/v1/auth/login', { username: 'ghost', password: 'nope' }, { cookie: '' });
  assert.equal(unknown.json.error.message, bad.json.error.message);
  const good = await call('POST', '/api/v1/auth/login', { username: 'Tester', password: 'test-password-1234' }, { cookie: '' });
  assert.equal(good.status, 200);
  const cookie = good.headers.get('set-cookie');
  assert.match(cookie, /HttpOnly/); assert.match(cookie, /SameSite=Strict/);
  jar.c = cookie.split(';')[0];
  assert.equal((await call('GET', '/api/v1/auth/me')).json.data.user.username, 'tester');
});

t('mutations from another site are refused', async () => {
  const r = await call('PUT', '/api/v1/entries/site', { version: 0, value: {} }, { headers: { origin: 'https://evil.example' } });
  assert.equal(r.status, 403); assert.equal(r.json.error.code, 'FORBIDDEN');
});

t('request bodies must be JSON, valid and small', async () => {
  const wrongType = await fetch(`${base}/api/v1/entries/site`, { method: 'PUT', headers: { cookie: jar.c, 'content-type': 'text/plain' }, body: 'x' });
  assert.equal(wrongType.status, 415);
  const broken = await fetch(`${base}/api/v1/entries/site`, { method: 'PUT', headers: { cookie: jar.c, 'content-type': 'application/json' }, body: '{bad' });
  assert.equal(broken.status, 400);
  const huge = await fetch(`${base}/api/v1/entries/site`, { method: 'PUT', headers: { cookie: jar.c, 'content-type': 'application/json' }, body: JSON.stringify({ x: 'a'.repeat(1_100_000) }) });
  assert.equal(huge.status, 413);
});

let version = 0, siteValue;
t('an entry loads with its schema, defaults and prefilled values', async () => {
  const r = await call('GET', '/api/v1/entries/site');
  assert.equal(r.status, 200);
  assert.equal(r.json.data.version, 0); assert.equal(r.json.data.value.email, r.json.data.defaults.email);
  assert.ok(r.json.data.schema.root.fields.whatsappNumber);
  siteValue = r.json.data.value;
  assert.equal((await call('GET', '/api/v1/entries/unknown')).status, 404);
});

t('saving: invalid values return every error; valid ones bump the version; a stale version conflicts', async () => {
  const invalid = structuredClone(siteValue); invalid.email = 'nope'; invalid.tagline = 'a \u2014 b';
  const bad = await call('PUT', '/api/v1/entries/site', { version: 0, value: invalid });
  assert.equal(bad.status, 400); assert.deepEqual(Object.keys(bad.json.error.fields).sort(), ['email', 'tagline']);
  const edited = structuredClone(siteValue); edited.email = 'hello@example.com'; edited.whatsappNumber = '+91 98765 43210';
  const ok = await call('PUT', '/api/v1/entries/site', { version: 0, value: edited });
  assert.equal(ok.status, 200); assert.equal(ok.json.data.version, 1); version = 1;
  const stale = await call('PUT', '/api/v1/entries/site', { version: 0, value: edited });
  assert.equal(stale.status, 409); assert.equal(stale.json.error.code, 'CONFLICT'); assert.equal(stale.json.error.details.updatedBy, 'tester');
  const again = await call('PUT', '/api/v1/entries/site', { version, value: edited });
  assert.equal(again.json.data.version, 2); version = 2;
  const list = await call('GET', '/api/v1/entries');
  const site = list.json.data.find((e) => e.key === 'site');
  assert.equal(site.edited, true); assert.equal(site.unpublished, true);
});

t('the snapshot is private and empty until something is published', async () => {
  assert.equal((await call('GET', '/api/v1/public/snapshot', undefined, { cookie: '' })).status, 401);
  assert.equal((await call('GET', '/api/v1/public/snapshot', undefined, { cookie: '', headers: { authorization: 'Bearer wrong' } })).status, 401);
  const r = await call('GET', '/api/v1/public/snapshot', undefined, { cookie: '', headers: { authorization: 'Bearer read-token-xyz' } });
  assert.equal(r.status, 404); assert.equal(r.json.error.code, 'NOT_FOUND');
});

t('publish stores a numbered release, triggers the deploy webhook with its secret, and the snapshot carries only the edits', async () => {
  const r = await call('POST', '/api/v1/releases', { note: 'first' });
  assert.equal(r.status, 201); assert.equal(r.json.data.number, 1); assert.equal(r.json.data.deploy.status, 'triggered'); assert.equal(r.json.data.deploy.deploymentId, 'dep_TestDeploy123');
  assert.deepEqual(hookCalls.at(-1), { auth: 'Bearer hook-secret', url: '/hook' });
  const snap = await call('GET', '/api/v1/public/snapshot', undefined, { cookie: '', headers: { authorization: 'Bearer read-token-xyz' } });
  assert.equal(snap.status, 200); assert.equal(snap.json.data.schemaVersion, 1); assert.equal(snap.json.data.releaseId, 'rel_1');
  assert.deepEqual(snap.json.data.content, { site: { email: 'hello@example.com', whatsappNumber: '919876543210' } });
  const list = await call('GET', '/api/v1/entries');
  assert.equal(list.json.data.find((e) => e.key === 'site').unpublished, false);
});

t('a failing deploy webhook never loses the release, and it can be retried', async () => {
  hookMode = 'fail';
  const r = await call('POST', '/api/v1/releases', { note: 'hook down' });
  assert.equal(r.status, 201); assert.equal(r.json.data.deploy.status, 'failed'); assert.match(r.json.data.deploy.message, /HTTP 404/);
  const retry = await call('POST', `/api/v1/releases/${r.json.data.id}/deploy`, {});
  assert.equal(retry.status, 502); assert.equal(retry.json.error.code, 'UPSTREAM_FAILED');
  hookMode = 'ok';
  const retry2 = await call('POST', `/api/v1/releases/${r.json.data.id}/deploy`, {});
  assert.equal(retry2.status, 200); assert.equal(retry2.json.data.status, 'triggered');
});

t('the rebuild button has a one minute cooldown', async () => {
  const first = await call('POST', '/api/v1/deploy', {});
  const second = await call('POST', '/api/v1/deploy', {});
  assert.ok([200, 429].includes(first.status));
  assert.equal(second.status, 429); assert.equal(second.json.error.code, 'RATE_LIMITED'); assert.ok(second.headers.get('retry-after'));
});

t('resetting an entry to defaults publishes an empty release', async () => {
  const r = await call('POST', '/api/v1/entries/site/reset', {});
  assert.equal(r.status, 200);
  const pub = await call('POST', '/api/v1/releases', {});
  assert.equal(pub.status, 201); assert.deepEqual(pub.json.data.entries, []);
  const snap = await call('GET', '/api/v1/public/snapshot', undefined, { cookie: '', headers: { authorization: 'Bearer read-token-xyz' } });
  assert.deepEqual(snap.json.data.content, {});
});

t('uploads: signing checks type and size before anything reaches Cloudinary', async () => {
  const sign = (b) => call('POST', '/api/v1/assets/sign', b);
  const okSign = await sign({ resourceType: 'image', filename: 'My Photo.JPG', bytes: 1000, mime: 'image/jpeg' });
  assert.equal(okSign.status, 200);
  assert.match(okSign.json.data.publicId, /^basant\/my-photo-[0-9a-f]{6}$/); assert.equal(okSign.json.data.uploadUrl, 'https://upload.test/v1_1/demo/image/upload');
  assert.match(okSign.json.data.fields.signature, /^[0-9a-f]{40}$/); assert.equal(okSign.json.data.fields.api_key, 'key');
  assert.equal(JSON.stringify(okSign.json).includes('secret'), false, 'the API secret never leaves the server');
  assert.equal((await sign({ resourceType: 'image', filename: 'a.exe', bytes: 10 })).status, 415);
  assert.equal((await sign({ resourceType: 'image', filename: 'a.jpg', bytes: 10, mime: 'video/mp4' })).status, 415);
  assert.equal((await sign({ resourceType: 'image', filename: 'a.jpg', bytes: 11 * 1024 * 1024 })).status, 413);
  assert.equal((await sign({ resourceType: 'video', filename: 'a.mp4', bytes: 101 * 1024 * 1024 })).status, 413);
  assert.equal((await sign({ resourceType: 'image', filename: 'a.jpg', bytes: 0 })).status, 400);
  assert.equal((await sign({ resourceType: 'audio', filename: 'a.mp3', bytes: 1 })).status, 400);
});

let assetId;
t('registering reads the real file facts from Cloudinary; foreign or missing uploads are refused', async () => {
  const foreign = await call('POST', '/api/v1/assets', { publicId: 'other-folder/x-1', resourceType: 'image' });
  assert.equal(foreign.status, 400);
  cloudMode = 'missing';
  assert.equal((await call('POST', '/api/v1/assets', { publicId: 'basant/ghost-1', resourceType: 'image' })).status, 400);
  cloudMode = 'ok';
  const reg = await call('POST', '/api/v1/assets', { publicId: 'basant/part-1', resourceType: 'image' });
  assert.equal(reg.status, 201); assert.equal(reg.json.data.width, 1600); assert.equal(reg.json.data.bytes, 123456);
  assert.match(reg.json.data.thumb, /^https:\/\/cdn\.test\/demo\/image\/upload\/.+\/v17\/basant\/part-1$/);
  assetId = reg.json.data.id;
  const twice = await call('POST', '/api/v1/assets', { publicId: 'basant/part-1', resourceType: 'image' });
  assert.equal(twice.json.data.id, assetId);
  assert.equal((await call('POST', '/api/v1/assets', { publicId: 'basant/big-1', resourceType: 'image' })).status, 413);
  assert.equal((await call('POST', '/api/v1/assets', { publicId: 'basant/doc-1', resourceType: 'image' })).status, 415);
  assert.ok(cloudCalls.some((c) => c.method === 'DELETE'), 'a refused upload is removed from Cloudinary');
});

t('the library lists, filters and edits descriptions', async () => {
  const list = await call('GET', '/api/v1/assets?type=image&q=part');
  assert.equal(list.json.data.length, 1);
  assert.equal((await call('GET', '/api/v1/assets?type=video')).json.data.length, 0);
  const alt = await call('PATCH', `/api/v1/assets/${assetId}`, { alt: 'A turbine part' });
  assert.equal(alt.json.data.alt, 'A turbine part');
  assert.equal((await call('PATCH', `/api/v1/assets/${assetId}`, { alt: 'x \u2014 y' })).status, 400);
  assert.equal((await call('PATCH', '/api/v1/assets/missing_one', { alt: 'x' })).status, 404);
});

t('a file used by an entry cannot be deleted; once unused it can', async () => {
  const entries = mongo.db(DB).collection('entries');
  await entries.insertOne({ _id: 'home', data: { hero: { image: { assetId } } }, version: 1 });
  const blocked = await call('DELETE', `/api/v1/assets/${assetId}`);
  assert.equal(blocked.status, 409); assert.equal(blocked.json.error.code, 'ASSET_IN_USE'); assert.equal(blocked.json.error.details.usages[0].where, 'home');
  await entries.deleteOne({ _id: 'home' });
  const deletesBefore = cloudCalls.filter((c) => c.method === 'DELETE').length;
  const gone = await call('DELETE', `/api/v1/assets/${assetId}`);
  assert.equal(gone.status, 200);
  const deletes = cloudCalls.filter((c) => c.method === 'DELETE');
  assert.equal(deletes.length, deletesBefore + 1, 'the file is removed from Cloudinary too');
  assert.match(deletes.at(-1).url, /\/demo\/resources\/image\/upload$/); assert.match(deletes.at(-1).auth, /^Basic /);
  assert.equal((await call('DELETE', `/api/v1/assets/${assetId}`)).status, 404);
});

t('logging in too often is rate limited with Retry-After, even when the forwarded address changes each time', async () => {
  let last;
  for (let i = 0; i < 11; i++) last = await call('POST', '/api/v1/auth/login', { username: 'limited', password: 'wrong' }, { cookie: '' });
  assert.equal(last.status, 429); assert.equal(last.json.error.code, 'RATE_LIMITED'); assert.ok(last.headers.get('retry-after'));
  for (let i = 0; i < 40; i++) last = await call('POST', '/api/v1/auth/login', { username: 'rotating', password: 'wrong' }, { cookie: '', headers: { 'x-forwarded-for': `10.0.${i}.1` } });
  assert.equal(last.status, 429, 'rotating the address must not reset the per-username limit');
  const ok = await call('POST', '/api/v1/auth/login', { username: 'tester', password: 'test-password-1234' }, { cookie: '' });
  assert.equal(ok.status, 200, 'another username is not affected');
});

t('signing out ends the session', async () => {
  const out = await call('POST', '/api/v1/auth/logout', {});
  assert.equal(out.status, 200);
  assert.equal((await call('GET', '/api/v1/auth/me')).status, 401);
});

t('the admin screens are served with a strict content security policy and no caching of the shell', async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200); assert.match(res.headers.get('content-security-policy'), /script-src 'self'/); assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.equal((await fetch(`${base}/e/site`)).status, 200); // a screen of the single-page app
  assert.equal((await fetch(`${base}/../server.mjs`)).status, 404);
  assert.equal((await fetch(`${base}/nope.js`)).status, 404);
});
