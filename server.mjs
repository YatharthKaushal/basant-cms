// Basant CMS: Phase 0 spike. One job: prove that a button here can redeploy the website through a synq
// incoming webhook, and that the website build can call this service with a read token.
// No dependencies (Node 24: node:http, built-in fetch).
import { createServer } from 'node:http';
import { AppError, fail, html, newRequestId, ok, safeEqual, sameOrigin } from './http.mjs';
import { PAGE } from './page.mjs';

const env = (name) => (process.env[name] ?? '').trim();
const PORT = Number(env('PORT')) || 3000;
const COOLDOWN_MS = 60_000;
const HOOK_TIMEOUT_MS = 10_000;

let lastDeployAt = 0;
let deploying = false;

const configured = (value) => (value ? 'configured' : 'missing');

/* ------------------------------------------------------------------ auth */

/** HTTP Basic auth for the CMS pages and API. Fails closed: with no credentials configured nothing is reachable. */
function requireAdmin(req) {
  const user = env('ADMIN_USER');
  const password = env('ADMIN_PASSWORD');
  if (!user || !password) throw new AppError('SERVICE_UNAVAILABLE', 'Admin sign-in is not configured on the server (ADMIN_USER and ADMIN_PASSWORD).');
  const header = req.headers.authorization || '';
  const [scheme, encoded = ''] = header.split(' ');
  if (scheme?.toLowerCase() === 'basic') {
    const decoded = Buffer.from(encoded, 'base64').toString('utf8');
    const split = decoded.indexOf(':');
    if (split > 0 && safeEqual(decoded.slice(0, split), user) && safeEqual(decoded.slice(split + 1), password)) return;
  }
  throw new AppError('UNAUTHENTICATED', 'Sign in to continue.', { headers: { 'www-authenticate': 'Basic realm="Basant CMS", charset="UTF-8"' } });
}

function requireReadToken(req) {
  const token = env('CMS_READ_TOKEN');
  if (!token) throw new AppError('SERVICE_UNAVAILABLE', 'The read token is not configured on the server (CMS_READ_TOKEN).');
  const [scheme, value = ''] = (req.headers.authorization || '').split(' ');
  if (scheme?.toLowerCase() !== 'bearer' || !value || !safeEqual(value, token)) throw new AppError('UNAUTHENTICATED', 'A valid read token is required.');
}

/* ---------------------------------------------------------------- routes */

async function triggerDeploy(req, res, requestId) {
  if (!sameOrigin(req)) throw new AppError('FORBIDDEN', 'Requests from another site are not accepted.');
  const hook = env('DEPLOY_HOOK_URL');
  if (!hook) throw new AppError('SERVICE_UNAVAILABLE', 'The deploy webhook is not configured on the server (DEPLOY_HOOK_URL).');
  if (!env('DEPLOY_HOOK_SECRET')) throw new AppError('SERVICE_UNAVAILABLE', 'The deploy webhook secret is not configured on the server (DEPLOY_HOOK_SECRET).');
  let hookUrl;
  try {
    hookUrl = new URL(hook);
    if (hookUrl.protocol !== 'https:' && hookUrl.protocol !== 'http:') throw new Error('protocol');
  } catch {
    throw new AppError('SERVICE_UNAVAILABLE', 'DEPLOY_HOOK_URL is not a valid URL.');
  }

  const wait = COOLDOWN_MS - (Date.now() - lastDeployAt);
  if (deploying || wait > 0) {
    const seconds = Math.max(1, Math.ceil(wait / 1000));
    throw new AppError('RATE_LIMITED', deploying ? 'A build is already being triggered.' : `A build was just triggered. Wait ${seconds} seconds before triggering another.`, {
      details: { retryAfterSeconds: seconds },
      headers: { 'retry-after': String(seconds) },
    });
  }

  deploying = true;
  try {
    let upstream;
    try {
      // synq answers 404 (not 401) to a hook call without its secret, so a missing secret looks like a wrong URL
      const secret = env('DEPLOY_HOOK_SECRET');
      upstream = await fetch(hookUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...(secret ? { authorization: `Bearer ${secret}` } : {}) },
        body: '{}',
        signal: AbortSignal.timeout(HOOK_TIMEOUT_MS),
        redirect: 'manual',
      });
    } catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      throw new AppError('UPSTREAM_FAILED', timedOut ? 'The deploy service did not answer within 10 seconds.' : 'The deploy service could not be reached.', { details: { reason: timedOut ? 'timeout' : 'network' } });
    }
    const reply = await upstream.json().catch(() => null); // only a validated deployment id is ever passed on, never the body
    if (upstream.status < 200 || upstream.status >= 300) {
      const hint = [401, 403, 404].includes(upstream.status) ? ' Check that the webhook URL and its secret are correct and that the webhook still exists.' : '';
      throw new AppError('UPSTREAM_FAILED', `The deploy service refused the request (HTTP ${upstream.status}).${hint}`, { details: { upstreamStatus: upstream.status } });
    }
    const ref = reply?.data?.ref;
    lastDeployAt = Date.now();
    ok(res, requestId, {
      triggeredAt: new Date(lastDeployAt).toISOString(),
      upstreamStatus: upstream.status,
      deploymentId: typeof ref === 'string' && /^dep_[A-Za-z0-9_-]{6,40}$/.test(ref) ? ref : null,
      cooldownSeconds: COOLDOWN_MS / 1000,
    });
  } finally {
    deploying = false;
  }
}

async function route(req, res, requestId) {
  const { pathname } = new URL(req.url, 'http://localhost');
  const method = req.method;
  const only = (...allowed) => {
    if (!allowed.includes(method)) throw new AppError('METHOD_NOT_ALLOWED', `${method} is not allowed here.`, { headers: { allow: allowed.join(', ') } });
  };

  if (pathname === '/api/v1/health') {
    only('GET');
    return ok(res, requestId, { service: 'basant-cms', phase: 'spike', deployHook: configured(env('DEPLOY_HOOK_URL') && env('DEPLOY_HOOK_SECRET')), readToken: configured(env('CMS_READ_TOKEN')), adminAuth: configured(env('ADMIN_USER') && env('ADMIN_PASSWORD')) });
  }

  if (pathname === '/api/v1/public/snapshot') {
    only('GET');
    requireReadToken(req);
    // Spike: nothing is published yet. The website build only needs to see that this call works.
    return ok(res, requestId, { schemaVersion: 1, releaseId: null, publishedAt: null, content: {} });
  }

  if (pathname === '/') {
    only('GET');
    requireAdmin(req);
    return html(res, 200, PAGE);
  }

  if (pathname === '/api/v1/deploy') {
    only('POST');
    requireAdmin(req);
    return triggerDeploy(req, res, requestId);
  }

  throw new AppError('NOT_FOUND', 'Nothing here.');
}

/* ---------------------------------------------------------------- server */

const server = createServer(async (req, res) => {
  const requestId = newRequestId();
  const started = Date.now();
  try {
    await route(req, res, requestId);
  } catch (error) {
    if (error instanceof AppError) {
      fail(res, requestId, error.code, error.message, error.extra);
    } else {
      console.error(JSON.stringify({ level: 'error', requestId, message: String(error?.message ?? error), stack: error?.stack }));
      fail(res, requestId, 'INTERNAL', 'Something went wrong on the server. Quote this reference if it keeps happening.');
    }
  } finally {
    // one line per request; never the Authorization header, the hook URL or any body
    console.log(JSON.stringify({ level: 'info', requestId, method: req.method, path: new URL(req.url, 'http://localhost').pathname, status: res.statusCode, ms: Date.now() - started }));
  }
});

server.requestTimeout = 15_000;
server.headersTimeout = 10_000;
server.listen(PORT, () => console.log(JSON.stringify({ level: 'info', message: `basant-cms spike listening on :${PORT}` })));

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
