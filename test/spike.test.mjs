// Runs the real server as a child process against a fake "synq webhook" and checks every state.
// Never contacts the real synq webhook: DEPLOY_HOOK_URL always points at a local fake here.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';

const AUTH = 'Basic ' + Buffer.from('editor:correct horse battery').toString('base64');
const BAD = 'Basic ' + Buffer.from('editor:wrong').toString('base64');
const TOKEN = 'test-read-token';

let hookStatus = 200;
let hookCalls = 0;
let hookDelay = 0;
const SECRET = 'hook-secret-value';
const hook = createServer((req, res) => {
  hookCalls++;
  const allowed = req.headers.authorization === `Bearer ${SECRET}`; // like synq: no secret, no hook (404)
  setTimeout(() => {
    if (!allowed) { res.writeHead(404, { 'content-type': 'application/json' }); return res.end('{"error":"Not found"}'); }
    res.writeHead(hookStatus, { 'content-type': 'application/json' });
    res.end(hookStatus === 200 ? '{"data":{"action":"deploy","ref":"dep_TestDeployment123"}}' : '{"error":"nope"}');
  }, hookDelay);
});

const servers = [];
async function start(env) {
  const port = 41000 + Math.floor(Math.random() * 2000);
  const child = spawn(process.execPath, ['server.mjs'], { cwd: new URL('..', import.meta.url), env: { PATH: process.env.PATH, PORT: String(port), ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  servers.push(child);
  for (;;) { // wait for the listening line
    const [chunk] = await once(child.stdout, 'data');
    if (String(chunk).includes('listening')) break;
  }
  return { base: `http://127.0.0.1:${port}`, child };
}

let hookUrl;
before(async () => {
  hook.listen(0, '127.0.0.1');
  await once(hook, 'listening');
  hookUrl = `http://127.0.0.1:${hook.address().port}/hooks/secret-path`;
});
after(() => { servers.forEach((s) => s.kill()); hook.close(); });

const api = (base, path, init = {}) => fetch(base + path, { redirect: 'manual', ...init });
const post = (base, headers = {}) => api(base, '/api/v1/deploy', { method: 'POST', headers: { authorization: AUTH, ...headers } });

function assertEnvelope(body) {
  assert.ok(typeof body.requestId === 'string' && body.requestId.length > 8, 'requestId present');
  if (body.ok) assert.ok('data' in body);
  else assert.ok(body.error && typeof body.error.code === 'string' && typeof body.error.message === 'string');
  assert.deepEqual(Object.keys(body).filter((k) => !['ok', 'data', 'meta', 'error', 'requestId'].includes(k)), [], 'no stray keys');
}

test('health is public, standard, and never reveals secrets', async () => {
  const { base } = await start({ ADMIN_USER: 'editor', ADMIN_PASSWORD: 'correct horse battery', DEPLOY_HOOK_URL: hookUrl, DEPLOY_HOOK_SECRET: SECRET, CMS_READ_TOKEN: TOKEN });
  const res = await api(base, '/api/v1/health');
  const body = await res.json();
  assert.equal(res.status, 200);
  assertEnvelope(body);
  assert.deepEqual(body.data, { service: 'basant-cms', phase: 'spike', deployHook: 'configured', readToken: 'configured', adminAuth: 'configured' });
  assert.ok(!JSON.stringify(body).includes('secret-path') && !JSON.stringify(body).includes(TOKEN));
  assert.equal(res.headers.get('x-request-id'), body.requestId);
});

test('page and deploy need sign-in; wrong password is refused', async () => {
  const { base } = await start({ ADMIN_USER: 'editor', ADMIN_PASSWORD: 'correct horse battery', DEPLOY_HOOK_URL: hookUrl, DEPLOY_HOOK_SECRET: SECRET });
  for (const headers of [{}, { authorization: BAD }]) {
    const page = await api(base, '/', { headers });
    assert.equal(page.status, 401);
    assert.match(page.headers.get('www-authenticate') ?? '', /Basic/);
    assertEnvelope(await page.json());
    const dep = await api(base, '/api/v1/deploy', { method: 'POST', headers });
    assert.equal(dep.status, 401);
  }
  const before = hookCalls;
  await api(base, '/api/v1/deploy', { method: 'POST', headers: { authorization: BAD } });
  assert.equal(hookCalls, before, 'no webhook call without a valid sign-in');
  const page = await api(base, '/', { headers: { authorization: AUTH } });
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.match(await page.text(), /Trigger website build/);
});

test('fails closed when admin credentials are not configured', async () => {
  const { base } = await start({ DEPLOY_HOOK_URL: hookUrl, DEPLOY_HOOK_SECRET: SECRET });
  const res = await api(base, '/', { headers: { authorization: AUTH } });
  const body = await res.json();
  assert.equal(res.status, 503);
  assert.equal(body.error.code, 'SERVICE_UNAVAILABLE');
});

test('deploy: success, then cooldown', async () => {
  hookStatus = 200; hookCalls = 0;
  const { base } = await start({ ADMIN_USER: 'editor', ADMIN_PASSWORD: 'correct horse battery', DEPLOY_HOOK_URL: hookUrl, DEPLOY_HOOK_SECRET: SECRET });
  const first = await post(base);
  const body = await first.json();
  assert.equal(first.status, 200);
  assertEnvelope(body);
  assert.equal(body.data.upstreamStatus, 200);
  assert.equal(body.data.deploymentId, 'dep_TestDeployment123');
  assert.ok(!Number.isNaN(Date.parse(body.data.triggeredAt)));
  assert.equal(hookCalls, 1);
  const second = await post(base);
  const limited = await second.json();
  assert.equal(second.status, 429);
  assertEnvelope(limited);
  assert.equal(limited.error.code, 'RATE_LIMITED');
  assert.ok(Number(second.headers.get('retry-after')) > 0 && limited.error.details.retryAfterSeconds > 0);
  assert.equal(hookCalls, 1, 'cooldown prevents a second build');
});

test('deploy: synq refuses (does not start a cooldown, does not leak the hook URL)', async () => {
  hookStatus = 500; hookCalls = 0;
  const { base } = await start({ ADMIN_USER: 'editor', ADMIN_PASSWORD: 'correct horse battery', DEPLOY_HOOK_URL: hookUrl, DEPLOY_HOOK_SECRET: SECRET });
  const res = await post(base);
  const body = await res.json();
  assert.equal(res.status, 502);
  assert.equal(body.error.code, 'UPSTREAM_FAILED');
  assert.equal(body.error.details.upstreamStatus, 500);
  assert.ok(!JSON.stringify(body).includes('secret-path'));
  hookStatus = 200;
  assert.equal((await post(base)).status, 200, 'retry after a refusal is allowed immediately');
});

test('deploy: wrong or missing secret gives synq\'s 404 and a helpful message', async () => {
  hookStatus = 200;
  const wrong = await start({ ADMIN_USER: 'editor', ADMIN_PASSWORD: 'correct horse battery', DEPLOY_HOOK_URL: hookUrl, DEPLOY_HOOK_SECRET: 'not-the-secret' });
  const res = await post(wrong.base);
  const body = await res.json();
  assert.equal(res.status, 502);
  assert.equal(body.error.details.upstreamStatus, 404);
  assert.match(body.error.message, /secret/);
  assert.ok(!JSON.stringify(body).includes('not-the-secret') && !JSON.stringify(body).includes(SECRET));
  const none = await start({ ADMIN_USER: 'editor', ADMIN_PASSWORD: 'correct horse battery', DEPLOY_HOOK_URL: hookUrl });
  const missing = await post(none.base);
  assert.equal(missing.status, 503);
  assert.match((await missing.json()).error.message, /DEPLOY_HOOK_SECRET/);
});

test('deploy: webhook unreachable', async () => {
  const { base } = await start({ ADMIN_USER: 'editor', ADMIN_PASSWORD: 'correct horse battery', DEPLOY_HOOK_URL: 'http://127.0.0.1:9/hook', DEPLOY_HOOK_SECRET: SECRET });
  const res = await post(base);
  const body = await res.json();
  assert.equal(res.status, 502);
  assert.equal(body.error.code, 'UPSTREAM_FAILED');
  assert.equal(body.error.details.reason, 'network');
});

test('deploy: webhook missing or invalid', async () => {
  for (const DEPLOY_HOOK_URL of [undefined, 'not a url', 'ftp://example.com/x']) {
    const { base } = await start({ ADMIN_USER: 'editor', ADMIN_PASSWORD: 'correct horse battery', ...(DEPLOY_HOOK_URL ? { DEPLOY_HOOK_URL } : {}) });
    const res = await post(base);
    const body = await res.json();
    assert.equal(res.status, 503, String(DEPLOY_HOOK_URL));
    assert.equal(body.error.code, 'SERVICE_UNAVAILABLE');
  }
});

test('deploy: cross-origin and wrong method are refused', async () => {
  hookCalls = 0;
  const { base } = await start({ ADMIN_USER: 'editor', ADMIN_PASSWORD: 'correct horse battery', DEPLOY_HOOK_URL: hookUrl, DEPLOY_HOOK_SECRET: SECRET });
  const cross = await post(base, { origin: 'https://evil.example' });
  assert.equal(cross.status, 403);
  assert.equal((await cross.json()).error.code, 'FORBIDDEN');
  assert.equal(hookCalls, 0);
  const get = await api(base, '/api/v1/deploy', { headers: { authorization: AUTH } });
  assert.equal(get.status, 405);
  assert.equal(get.headers.get('allow'), 'POST');
});

test('snapshot: bearer token required, timing-safe, standard envelope', async () => {
  const { base } = await start({ CMS_READ_TOKEN: TOKEN });
  const none = await api(base, '/api/v1/public/snapshot');
  assert.equal(none.status, 401);
  const wrong = await api(base, '/api/v1/public/snapshot', { headers: { authorization: 'Bearer nope' } });
  assert.equal(wrong.status, 401);
  const good = await api(base, '/api/v1/public/snapshot', { headers: { authorization: `Bearer ${TOKEN}` } });
  const body = await good.json();
  assert.equal(good.status, 200);
  assertEnvelope(body);
  assert.deepEqual(body.data, { schemaVersion: 1, releaseId: null, publishedAt: null, content: {} });
});

test('snapshot: 503 when the read token is not configured; unknown route is a 404 envelope', async () => {
  const { base } = await start({});
  const res = await api(base, '/api/v1/public/snapshot', { headers: { authorization: `Bearer ${TOKEN}` } });
  assert.equal(res.status, 503);
  const missing = await api(base, '/nope');
  const body = await missing.json();
  assert.equal(missing.status, 404);
  assertEnvelope(body);
});

test('deploy: slow webhook times out with a clear error', { timeout: 20000 }, async () => {
  hookDelay = 12000;
  const { base } = await start({ ADMIN_USER: 'editor', ADMIN_PASSWORD: 'correct horse battery', DEPLOY_HOOK_URL: hookUrl, DEPLOY_HOOK_SECRET: SECRET });
  const res = await post(base);
  const body = await res.json();
  hookDelay = 0;
  assert.equal(res.status, 502);
  assert.equal(body.error.details.reason, 'timeout');
});
