// Starts a website build through the synq incoming webhook. Synq answers 404 (not 401) to a call without the secret, so a
// missing secret looks like a wrong URL: the error message says so.
import { AppError } from '../http.mjs';
import { env } from './env.mjs';

const TIMEOUT_MS = 10_000;
const COOLDOWN_MS = 60_000;
let lastAt = 0;
let running = false;

export const deployConfigured = () => Boolean(env('DEPLOY_HOOK_URL') && env('DEPLOY_HOOK_SECRET'));

/** Calls the webhook. `cooldown: true` (the manual button) refuses a second call within a minute. */
export async function triggerDeploy({ cooldown = false } = {}) {
  const hook = env('DEPLOY_HOOK_URL');
  if (!hook) throw new AppError('SERVICE_UNAVAILABLE', 'The deploy webhook is not configured on the server (DEPLOY_HOOK_URL).');
  const secret = env('DEPLOY_HOOK_SECRET');
  if (!secret) throw new AppError('SERVICE_UNAVAILABLE', 'The deploy webhook secret is not configured on the server (DEPLOY_HOOK_SECRET).');
  let url;
  try {
    url = new URL(hook);
    if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new Error('protocol');
  } catch {
    throw new AppError('SERVICE_UNAVAILABLE', 'DEPLOY_HOOK_URL is not a valid URL.');
  }
  const wait = COOLDOWN_MS - (Date.now() - lastAt);
  if (running || (cooldown && wait > 0)) {
    const seconds = Math.max(1, Math.ceil(wait / 1000));
    throw new AppError('RATE_LIMITED', running ? 'A build is already being triggered.' : `A build was just triggered. Wait ${seconds} seconds before triggering another.`, { details: { retryAfterSeconds: seconds }, headers: { 'retry-after': String(seconds) } });
  }
  running = true;
  try {
    let res;
    try {
      res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${secret}` }, body: '{}', signal: AbortSignal.timeout(TIMEOUT_MS), redirect: 'manual' });
    } catch (error) {
      const timedOut = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      throw new AppError('UPSTREAM_FAILED', timedOut ? 'The deploy service did not answer within 10 seconds.' : 'The deploy service could not be reached.', { details: { reason: timedOut ? 'timeout' : 'network' } });
    }
    const reply = await res.json().catch(() => null); // only a validated deployment id leaves this function, never the body
    if (res.status < 200 || res.status >= 300) {
      const hint = [401, 403, 404].includes(res.status) ? ' Check that the webhook URL and its secret are correct and that the webhook still exists.' : '';
      throw new AppError('UPSTREAM_FAILED', `The deploy service refused the request (HTTP ${res.status}).${hint}`, { details: { upstreamStatus: res.status } });
    }
    lastAt = Date.now();
    const ref = reply?.data?.ref;
    return { triggeredAt: new Date(lastAt).toISOString(), upstreamStatus: res.status, deploymentId: typeof ref === 'string' && /^dep_[A-Za-z0-9_-]{6,40}$/.test(ref) ? ref : null };
  } finally {
    running = false;
  }
}
export const COOLDOWN_SECONDS = COOLDOWN_MS / 1000;
