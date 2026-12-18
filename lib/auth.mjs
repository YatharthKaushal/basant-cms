// Sign-in: users in MongoDB (scrypt-hashed passwords) and server-side sessions behind an HttpOnly cookie.
// The admin comes from ADMIN_USER / ADMIN_PASSWORD (created or updated at start-up), so a deployment needs no shell
// access, and those two values are the only login: any other leftover admin is removed. `policy.can` is the one place a later role + attribute model plugs in.
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { AppError, safeEqual } from '../http.mjs';
import { db } from './db.mjs';
import { env, flag } from './env.mjs';

const COOKIE = 'basant_cms';
const SESSION_MS = 8 * 60 * 60 * 1000;
const TOUCH_MS = 60 * 1000;

/* ---------------------------------------------------------------- passwords */
export function hashPassword(password) {
  const salt = randomBytes(16);
  return `scrypt$${salt.toString('base64')}$${scryptSync(password, salt, 64).toString('base64')}`;
}
export function verifyPassword(password, stored) {
  const [scheme, salt, hash] = String(stored).split('$');
  if (scheme !== 'scrypt' || !salt || !hash) return false;
  const expected = Buffer.from(hash, 'base64');
  const actual = scryptSync(password, Buffer.from(salt, 'base64'), expected.length);
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/** One place for "may this user do this?". Today every active user may do everything. */
export const policy = {
  can: (user, _action, _resource) => Boolean(user && user.active !== false),
};

/* ------------------------------------------------------------------- users */
export const normalizeUsername = (value) => String(value ?? '').trim().toLowerCase();

export async function createUser({ username, password, role = 'admin', attributes = {}, source }) {
  const name = normalizeUsername(username);
  if (!/^[a-z0-9._-]{3,40}$/.test(name)) throw new AppError('VALIDATION_FAILED', 'A username is 3 to 40 letters, digits, dots, dashes or underscores.', { fields: { username: 'Use 3 to 40 letters, digits, dots, dashes or underscores.' } });
  if (typeof password !== 'string' || password.length < 12) throw new AppError('VALIDATION_FAILED', 'A password is at least 12 characters.', { fields: { password: 'Use at least 12 characters.' } });
  const now = new Date();
  await (await db()).collection('users').updateOne(
    { username: name },
    { $set: { passwordHash: hashPassword(password), role, attributes, active: true, updatedAt: now, ...(source ? { source } : {}) }, $setOnInsert: { username: name, createdAt: now } },
    { upsert: true },
  );
  return name;
}

/**
 * Makes the environment the only source of the admin login. Safe to call on every start.
 *   - creates the user, or re-hashes the password when it changed (ending that user's open sessions)
 *   - then, and only then, removes every other admin (an old username) together with their sessions, so a failed
 *     change (for example a password that is too short) can never lock everyone out.
 */
export async function ensureAdminFromEnv() {
  const username = normalizeUsername(env('ADMIN_USER'));
  const password = env('ADMIN_PASSWORD');
  if (!username || !password) return 'skipped';
  const database = await db();
  const users = database.collection('users');
  const existing = await users.findOne({ username });
  let result = 'unchanged';
  if (!(existing && verifyPassword(password, existing.passwordHash) && existing.active !== false)) {
    await createUser({ username, password, source: 'env' });
    result = existing ? 'updated' : 'created';
    const mine = await users.findOne({ username }, { projection: { _id: 1 } });
    if (existing && mine) await database.collection('sessions').deleteMany({ userId: mine._id });
  } else if (existing.source !== 'env') {
    await users.updateOne({ _id: existing._id }, { $set: { source: 'env' } });
  }
  const others = await users.find({ username: { $ne: username }, $or: [{ source: 'env' }, { source: { $exists: false } }] }, { projection: { _id: 1 } }).toArray();
  if (others.length) {
    const ids = others.map((u) => u._id);
    await database.collection('sessions').deleteMany({ userId: { $in: ids } });
    await users.deleteMany({ _id: { $in: ids } });
    console.log(JSON.stringify({ level: 'info', message: `removed ${others.length} admin login(s) that ADMIN_USER no longer names` }));
  }
  return result;
}

/* ----------------------------------------------------------- login throttle */
// Two counters: per client address + username, and per username alone. The address header can be set by the client, so
// the username counter is what stops a guesser who rotates it. (A deliberate lock-out of a real user is the accepted cost.)
const attempts = new Map(); // key -> { count, first }
const WINDOW_MS = 15 * 60 * 1000;
const LIMITS = { pair: 10, user: 30 };
function throttle(key, max) {
  const now = Date.now();
  const entry = attempts.get(key);
  if (!entry || now - entry.first > WINDOW_MS) return { blocked: false };
  return { blocked: entry.count >= max, retryAfter: Math.ceil((entry.first + WINDOW_MS - now) / 1000) };
}
const recordFailure = (key) => {
  const entry = attempts.get(key);
  if (!entry || Date.now() - entry.first > WINDOW_MS) attempts.set(key, { count: 1, first: Date.now() });
  else entry.count++;
  if (attempts.size > 5000) attempts.clear();
};
export const resetLoginThrottle = () => attempts.clear();

/* ---------------------------------------------------------------- sessions */
const sha = (value) => createHash('sha256').update(value).digest('hex');
export const clientIp = (req) => (req.headers['x-forwarded-for'] || '').toString().split(',')[0].trim() || req.socket.remoteAddress || 'local';

function cookieValue(req) {
  const match = (req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]+)`));
  return match ? match[1] : '';
}
const secureCookies = (req) => flag('COOKIE_SECURE') || req.headers['x-forwarded-proto'] === 'https' || Boolean(req.socket.encrypted);
const cookie = (req, value, maxAgeSeconds) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAgeSeconds}${secureCookies(req) ? '; Secure' : ''}`;

export async function login(req, { username, password }) {
  const name = normalizeUsername(username);
  const pairKey = `${clientIp(req)}|${name}`;
  const userKey = `user|${name}`;
  const limit = [throttle(pairKey, LIMITS.pair), throttle(userKey, LIMITS.user)].find((l) => l.blocked);
  if (limit) throw new AppError('RATE_LIMITED', `Too many sign-in attempts. Try again in ${Math.ceil(limit.retryAfter / 60)} minutes.`, { details: { retryAfterSeconds: limit.retryAfter }, headers: { 'retry-after': String(limit.retryAfter) } });
  const database = await db();
  const user = name && typeof password === 'string' ? await database.collection('users').findOne({ username: name }) : null;
  const good = user && user.active !== false && verifyPassword(password, user.passwordHash);
  if (!good) {
    recordFailure(pairKey); recordFailure(userKey);
    await new Promise((resolve) => setTimeout(resolve, 600)); // slows guessing; same message for a wrong name and a wrong password
    throw new AppError('UNAUTHENTICATED', 'Wrong username or password.');
  }
  attempts.delete(pairKey);
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  await database.collection('sessions').insertOne({ _id: sha(token), userId: user._id, username: user.username, createdAt: new Date(now), touchedAt: new Date(now), expiresAt: new Date(now + SESSION_MS), ip: clientIp(req), userAgent: String(req.headers['user-agent'] || '').slice(0, 200) });
  await database.collection('users').updateOne({ _id: user._id }, { $set: { lastLoginAt: new Date(now) } });
  return { user: publicUser(user), setCookie: cookie(req, token, SESSION_MS / 1000) };
}

export async function logout(req) {
  const token = cookieValue(req);
  if (token) await (await db()).collection('sessions').deleteOne({ _id: sha(token) }).catch(() => {});
  return cookie(req, '', 0);
}

const publicUser = (user) => ({ username: user.username, role: user.role ?? 'admin' });

/** The signed-in user, or throws UNAUTHENTICATED. Sliding 8-hour expiry. */
export async function requireUser(req) {
  const token = cookieValue(req);
  if (!token) throw new AppError('UNAUTHENTICATED', 'Sign in to continue.');
  const database = await db();
  const session = await database.collection('sessions').findOne({ _id: sha(token) });
  if (!session || session.expiresAt.getTime() < Date.now()) throw new AppError('UNAUTHENTICATED', 'Your session has ended. Sign in again.');
  const user = await database.collection('users').findOne({ _id: session.userId });
  if (!user || user.active === false) throw new AppError('UNAUTHENTICATED', 'This account is no longer active.');
  if (Date.now() - session.touchedAt.getTime() > TOUCH_MS) {
    await database.collection('sessions').updateOne({ _id: session._id }, { $set: { touchedAt: new Date(), expiresAt: new Date(Date.now() + SESSION_MS) } }).catch(() => {});
  }
  return publicUser(user);
}

/** Authenticates and authorises one action. */
export async function authorize(req, action, resource) {
  const user = await requireUser(req);
  if (!policy.can(user, action, resource)) throw new AppError('FORBIDDEN', 'You are not allowed to do that.');
  return user;
}

export { safeEqual };
