// Standard response helper: every endpoint answers with exactly one of these two shapes.
//   success: { ok: true,  data, meta?, requestId }
//   failure: { ok: false, error: { code, message, fields?, details? }, requestId }
// Nothing else is ever written to a response body by the API.
import { randomUUID, timingSafeEqual, createHash } from 'node:crypto';

/** code → HTTP status. The only error codes the API uses. */
export const ERRORS = {
  VALIDATION_FAILED: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  NOT_FOUND: 404,
  METHOD_NOT_ALLOWED: 405,
  CONFLICT: 409,
  ASSET_IN_USE: 409,
  PAYLOAD_TOO_LARGE: 413,
  UNSUPPORTED_MEDIA: 415,
  RATE_LIMITED: 429,
  INTERNAL: 500,
  UPSTREAM_FAILED: 502,
  SERVICE_UNAVAILABLE: 503,
};

/** Thrown anywhere in a handler; the router turns it into a failure envelope. */
export class AppError extends Error {
  constructor(code, message, extra = {}) {
    super(message);
    this.code = code;
    this.extra = extra;
  }
}

const BASE_HEADERS = {
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'x-robots-tag': 'noindex, nofollow',
};

export const newRequestId = () => randomUUID();

function write(res, status, body, headers = {}) {
  if (res.headersSent) return;
  res.writeHead(status, { ...BASE_HEADERS, 'content-type': 'application/json; charset=utf-8', 'x-request-id': body.requestId, ...headers });
  res.end(JSON.stringify(body));
}

export function ok(res, requestId, data, meta, status = 200) {
  write(res, status, { ok: true, data, ...(meta ? { meta } : {}), requestId });
}

export function fail(res, requestId, code, message, { fields, details, headers } = {}) {
  const status = ERRORS[code] ?? 500;
  write(res, status, { ok: false, error: { code, message, ...(fields ? { fields } : {}), ...(details !== undefined ? { details } : {}) }, requestId }, headers);
}

/** HTML pages share the same security headers. */
export function html(res, status, body, headers = {}) {
  if (res.headersSent) return;
  res.writeHead(status, {
    ...BASE_HEADERS,
    'content-type': 'text/html; charset=utf-8',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    ...headers,
  });
  res.end(body);
}

const digest = (value) => createHash('sha256').update(String(value)).digest();
/** Constant-time string comparison (both sides are hashed first, so length does not leak). */
export const safeEqual = (a, b) => timingSafeEqual(digest(a), digest(b));

/** A browser request from another site carries a foreign Origin; same-origin and non-browser requests pass. */
export function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  try {
    const host = req.headers['x-forwarded-host'] || req.headers.host;
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
