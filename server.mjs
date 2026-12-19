// Basant CMS: the API and the admin screens in one dependency-light Node service.
// Every API answer uses the envelope from http.mjs. Pages and files are served from web/.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AppError, fail, newRequestId, ok, safeEqual, sameOrigin } from './http.mjs';
import * as assets from './lib/assets.mjs';
import { authorize, clientIp, ensureAdminFromEnv, login, logout, requireUser } from './lib/auth.mjs';
import { closeDb, db, dbStatus } from './lib/db.mjs';
import { defaults, loadDefaults } from './lib/defaults.mjs';
import { COOLDOWN_SECONDS, deployConfigured, triggerDeploy } from './lib/deploy.mjs';
import { env } from './lib/env.mjs';
import { changesAgainstLive, changesInRevision } from './lib/changes.mjs';
import { usageCounts, usageIndex } from './lib/usage.mjs';
import { getEntry, listEntries, resetEntry, saveEntry } from './lib/entries.mjs';
import { downloadUrlFor, streamEntriesExport, streamLibraryExport, streamSiteFile } from './lib/export.mjs';
import { listHistory, restoreRelease, restoreRevision } from './lib/history.mjs';
import { latestSnapshot, listReleases, publish, retryDeploy } from './lib/releases.mjs';

const WEB = fileURLToPath(new URL('./web/', import.meta.url));
const MAX_BODY = 1024 * 1024;
const configured = (value) => (value ? 'configured' : 'missing');

/* ------------------------------------------------------------ request body */
async function readJson(req) {
  if (!(req.headers['content-type'] || '').toLowerCase().startsWith('application/json')) throw new AppError('UNSUPPORTED_MEDIA', 'Send the request as JSON.');
  const declared = Number(req.headers['content-length'] || 0);
  if (declared > MAX_BODY) throw new AppError('PAYLOAD_TOO_LARGE', 'That request is too large.');
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new AppError('PAYLOAD_TOO_LARGE', 'That request is too large.');
    chunks.push(chunk);
  }
  try {
    const value = JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null');
    return value;
  } catch {
    throw new AppError('VALIDATION_FAILED', 'The request is not valid JSON.');
  }
}

/* ------------------------------------------------------------------ static */
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.woff2': 'font/woff2', '.svg': 'image/svg+xml', '.json': 'application/json', '.png': 'image/png', '.ico': 'image/x-icon' };
const websiteOrigin = () => env('WEBSITE_ORIGIN', 'https://aerospace.synquic.tech').replace(/\/+$/, '');
const csp = () => [
  "default-src 'none'", "script-src 'self'", "style-src 'self' 'unsafe-inline'", "font-src 'self'",
  `img-src 'self' data: blob: https://res.cloudinary.com ${websiteOrigin()}`, "media-src 'self' blob: https://res.cloudinary.com",
  "connect-src 'self' https://api.cloudinary.com", "form-action 'self'", "base-uri 'none'", "frame-ancestors 'none'",
].join('; ');
const SECURITY = { 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'same-origin' };
const fileCache = new Map();

async function serveStatic(req, res, pathname) {
  const wanted = pathname === '/' ? '/index.html' : pathname;
  const safe = normalize(wanted).replace(/^([/\\])+/, '');
  if (safe.startsWith('..') || safe.includes('\0')) throw new AppError('NOT_FOUND', 'Nothing here.');
  let path = join(WEB, safe);
  let type = TYPES[extname(path)];
  let body;
  try {
    body = fileCache.get(path) ?? (await readFile(path));
    if (!env('NO_FILE_CACHE')) fileCache.set(path, body);
  } catch {
    // an unknown path under no extension is a screen of the single-page app
    if (extname(wanted)) throw new AppError('NOT_FOUND', 'Nothing here.');
    path = join(WEB, 'index.html');
    type = TYPES['.html'];
    body = fileCache.get(path) ?? (await readFile(path).catch(() => null));
    if (!body) throw new AppError('NOT_FOUND', 'The admin screens are not installed on this server.');
  }
  const font = extname(path) === '.woff2';
  res.writeHead(200, { ...SECURITY, 'content-type': type ?? 'application/octet-stream', 'content-security-policy': csp(), 'cache-control': font ? 'public, max-age=31536000, immutable' : 'no-cache', 'content-length': body.length });
  res.end(req.method === 'HEAD' ? undefined : body);
}

/* ------------------------------------------------------------------ routes */
function requireReadToken(req) {
  const token = env('CMS_READ_TOKEN');
  if (!token) throw new AppError('SERVICE_UNAVAILABLE', 'The read token is not configured on the server (CMS_READ_TOKEN).');
  const [scheme, value = ''] = (req.headers.authorization || '').split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !value || !safeEqual(value, token)) throw new AppError('UNAUTHENTICATED', 'A valid read token is required.');
}

let adminReady = false;
async function ensureAdmin() {
  if (adminReady) return;
  const result = await ensureAdminFromEnv();
  adminReady = true;
  if (result !== 'unchanged' && result !== 'skipped') console.log(JSON.stringify({ level: 'info', message: `admin user ${result}` }));
}

const match = (pathname, pattern) => {
  const m = pattern.exec(pathname);
  return m ? m.slice(1).map(decodeURIComponent) : null;
};

async function api(req, res, requestId, pathname) {
  const method = req.method;
  const only = (...allowed) => {
    if (!allowed.includes(method)) throw new AppError('METHOD_NOT_ALLOWED', `${method} is not allowed here.`, { headers: { allow: allowed.join(', ') } });
  };
  const mutating = method !== 'GET' && method !== 'HEAD';
  if (mutating && !sameOrigin(req)) throw new AppError('FORBIDDEN', 'Requests from another site are not accepted.');
  let m;

  if (pathname === '/api/v1/health') {
    only('GET');
    const database = await dbStatus();
    const body = { service: 'basant-cms', db: database, cloudinary: configured(assets.cloudinaryConfigured()), deployHook: configured(deployConfigured()), readToken: configured(env('CMS_READ_TOKEN')), websiteOrigin: websiteOrigin(), entries: Object.keys(defaults().schemas).length };
    return ok(res, requestId, body, undefined, database === 'up' ? 200 : 503);
  }

  if (pathname === '/api/v1/public/snapshot') {
    only('GET');
    requireReadToken(req);
    const snapshot = await latestSnapshot();
    if (!snapshot) throw new AppError('NOT_FOUND', 'Nothing has been published yet.');
    return ok(res, requestId, snapshot);
  }

  if (pathname === '/api/v1/auth/login') {
    only('POST');
    await ensureAdmin();
    const body = await readJson(req);
    const result = await login(req, { username: body?.username, password: body?.password });
    res.setHeader('set-cookie', result.setCookie);
    return ok(res, requestId, { user: result.user });
  }
  if (pathname === '/api/v1/auth/logout') {
    only('POST');
    res.setHeader('set-cookie', await logout(req));
    return ok(res, requestId, { signedOut: true });
  }
  if (pathname === '/api/v1/auth/me') {
    only('GET');
    return ok(res, requestId, { user: await requireUser(req) });
  }

  // everything below needs a signed-in user
  if (pathname === '/api/v1/entries') {
    only('GET');
    await authorize(req, 'content:read');
    return ok(res, requestId, await listEntries());
  }
  if ((m = match(pathname, /^\/api\/v1\/entries\/([a-z0-9-]+)$/))) {
    only('GET', 'PUT');
    const user = await authorize(req, method === 'GET' ? 'content:read' : 'content:write', m[0]);
    if (method === 'GET') return ok(res, requestId, await getEntry(m[0]));
    return ok(res, requestId, await saveEntry(user, m[0], await readJson(req)));
  }
  if ((m = match(pathname, /^\/api\/v1\/entries\/([a-z0-9-]+)\/reset$/))) {
    only('POST');
    const user = await authorize(req, 'content:write', m[0]);
    return ok(res, requestId, await resetEntry(user, m[0]));
  }

  if ((m = match(pathname, /^\/api\/v1\/entries\/([a-z0-9-]+)\/changes$/))) {
    only('GET');
    await authorize(req, 'content:read', m[0]);
    return ok(res, requestId, await changesAgainstLive(m[0]));
  }
  if ((m = match(pathname, /^\/api\/v1\/entries\/([a-z0-9-]+)\/history\/(\d+)\/changes$/))) {
    only('GET');
    await authorize(req, 'content:read', m[0]);
    return ok(res, requestId, await changesInRevision(m[0], Number(m[1])));
  }
  if ((m = match(pathname, /^\/api\/v1\/entries\/([a-z0-9-]+)\/history$/))) {
    only('GET');
    await authorize(req, 'content:read', m[0]);
    return ok(res, requestId, await listHistory(m[0]));
  }
  if ((m = match(pathname, /^\/api\/v1\/entries\/([a-z0-9-]+)\/history\/(\d+)\/restore$/))) {
    only('POST');
    const user = await authorize(req, 'content:write', m[0]);
    return ok(res, requestId, await restoreRevision(user, m[0], Number(m[1])));
  }

  if (pathname === '/api/v1/assets') {
    only('GET', 'POST');
    if (method === 'GET') {
      await authorize(req, 'assets:read');
      const url = new URL(req.url, 'http://x');
      const page = await assets.listAssets({ type: url.searchParams.get('type'), q: url.searchParams.get('q'), before: url.searchParams.get('before') });
      const index = await usageIndex();
      return ok(res, requestId, page.items.map((a) => ({ ...a, usage: usageCounts(index.get(a.id)) })), { cursor: page.next, cloudinary: assets.cloudinaryConfigured() });
    }
    const user = await authorize(req, 'assets:write');
    return ok(res, requestId, await assets.registerAsset(user, (await readJson(req)) ?? {}), undefined, 201);
  }
  if (pathname === '/api/v1/assets/sign') {
    only('POST');
    await authorize(req, 'assets:write');
    return ok(res, requestId, assets.signUpload((await readJson(req)) ?? {}));
  }
  if ((m = match(pathname, /^\/api\/v1\/assets\/([A-Za-z0-9_-]+)\/download$/))) {
    only('GET');
    await authorize(req, 'assets:read');
    const location = await downloadUrlFor(m[0]);
    res.writeHead(302, { location, 'cache-control': 'no-store' });
    return res.end();
  }
  if (pathname === '/api/v1/export/site-file') {
    only('GET');
    await authorize(req, 'content:read');
    return streamSiteFile(res, new URL(req.url, 'http://x').searchParams.get('path') || '');
  }
  if (pathname === '/api/v1/export/files') {
    only('GET');
    const user = await authorize(req, 'assets:read');
    return streamLibraryExport(res, user);
  }
  if (pathname === '/api/v1/export') {
    only('GET');
    const user = await authorize(req, 'content:read');
    const url = new URL(req.url, 'http://x');
    const keys = (url.searchParams.get('entries') || '').split(',').map((k) => k.trim()).filter(Boolean);
    if (keys.some((k) => !/^[a-z0-9-]+$/.test(k))) throw new AppError('VALIDATION_FAILED', 'Name the pages to export by their keys, separated by commas, or leave it out for all pages.');
    return streamEntriesExport(res, user, { keys, withMedia: url.searchParams.get('media') !== '0' });
  }
  if ((m = match(pathname, /^\/api\/v1\/assets\/([A-Za-z0-9_-]+)\/usages$/))) {
    only('GET');
    await authorize(req, 'assets:read');
    return ok(res, requestId, (await usageIndex()).get(m[0]) ?? []);
  }
  if ((m = match(pathname, /^\/api\/v1\/assets\/([A-Za-z0-9_-]+)$/))) {
    only('PATCH', 'DELETE');
    await authorize(req, 'assets:write', m[0]);
    if (method === 'DELETE') { await assets.deleteAsset(m[0]); return ok(res, requestId, { deleted: true }); }
    return ok(res, requestId, await assets.updateAlt(m[0], ((await readJson(req)) ?? {}).alt));
  }

  if (pathname === '/api/v1/releases') {
    only('GET', 'POST');
    if (method === 'GET') { await authorize(req, 'releases:read'); return ok(res, requestId, await listReleases(), { deployHook: configured(deployConfigured()) }); }
    const user = await authorize(req, 'releases:publish');
    return ok(res, requestId, await publish(user, ((await readJson(req)) ?? {}).note), undefined, 201);
  }
  if ((m = match(pathname, /^\/api\/v1\/releases\/(rel_\d+)\/deploy$/))) {
    only('POST');
    await authorize(req, 'releases:publish');
    return ok(res, requestId, await retryDeploy(m[0]));
  }
  if ((m = match(pathname, /^\/api\/v1\/releases\/(rel_\d+)\/restore$/))) {
    only('POST');
    const user = await authorize(req, 'releases:publish');
    const body = (await readJson(req)) ?? {};
    return ok(res, requestId, await restoreRelease(user, m[0], { publish: body.publish === true, dryRun: body.dryRun === true, note: typeof body.note === 'string' ? body.note : '' }, publish));
  }
  if (pathname === '/api/v1/deploy') {
    only('POST');
    await authorize(req, 'releases:publish');
    return ok(res, requestId, { ...(await triggerDeploy({ cooldown: true })), cooldownSeconds: COOLDOWN_SECONDS });
  }

  throw new AppError('NOT_FOUND', 'Nothing here.');
}

async function route(req, res, requestId) {
  const { pathname } = new URL(req.url, 'http://localhost');
  if (pathname.startsWith('/api/')) return api(req, res, requestId, pathname);
  if (req.method !== 'GET' && req.method !== 'HEAD') throw new AppError('METHOD_NOT_ALLOWED', `${req.method} is not allowed here.`, { headers: { allow: 'GET, HEAD' } });
  return serveStatic(req, res, pathname);
}

/* ------------------------------------------------------------------ server */
function mongoToAppError(error) {
  const name = error?.name ?? '';
  if (/^Mongo(Server)?Selection|MongoNetwork|MongoNotConnected|MongoTopology/.test(name) || error?.code === 'ECONNREFUSED') return new AppError('SERVICE_UNAVAILABLE', 'The database is not reachable right now. Try again in a few seconds.');
  return null;
}

export function createApp() {
  const server = createServer(async (req, res) => {
    const requestId = newRequestId();
    const started = Date.now();
    try {
      await route(req, res, requestId);
    } catch (raw) {
      const error = raw instanceof AppError ? raw : mongoToAppError(raw) ?? raw;
      if (error instanceof AppError) {
        fail(res, requestId, error.code, error.message, error.extra);
      } else {
        console.error(JSON.stringify({ level: 'error', requestId, message: String(error?.message ?? error), stack: error?.stack }));
        fail(res, requestId, 'INTERNAL', 'Something went wrong on the server. Quote this reference if it keeps happening.');
      }
    } finally {
      const path = new URL(req.url, 'http://localhost').pathname;
      if (!/\.(js|css|woff2|svg|png|ico)$/.test(path)) console.log(JSON.stringify({ level: 'info', requestId, method: req.method, path, status: res.statusCode, ms: Date.now() - started, ip: clientIp(req) }));
    }
  });
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
  return server;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const PORT = Number(env('PORT')) || 3000;
  loadDefaults();
  const server = createApp();
  server.listen(PORT, () => console.log(JSON.stringify({ level: 'info', message: `basant-cms listening on :${PORT}`, entries: Object.keys(defaults().schemas) })));
  // best effort at start-up; sign-in tries again if the database was not ready yet
  ensureAdmin().catch((error) => console.log(JSON.stringify({ level: 'warn', message: `admin setup deferred: ${error?.message ?? error}` })));
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(async () => { await closeDb(); process.exit(0); }));
}
export { db };
