// Every call resolves to the server's envelope, never throws. Network trouble and unreadable answers become the
// client-only codes NETWORK and BAD_RESPONSE, so screens handle one shape.
const TIMEOUT_MS = 30000;
let onSignedOut = () => {};
export const setSignedOutHandler = (fn) => { onSignedOut = fn; };

export async function api(method, path, body) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  let res;
  try {
    res = await fetch(`/api/v1${path}`, {
      method, signal: controller.signal, credentials: 'same-origin',
      headers: body === undefined ? {} : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    clearTimeout(timer);
    const slow = error?.name === 'AbortError';
    return { ok: false, error: { code: 'NETWORK', message: slow ? 'The server took too long to answer. Check your connection and try again.' : 'Could not reach the server. Check your connection and try again.' }, requestId: '' };
  }
  clearTimeout(timer);
  let json = null;
  try { json = await res.json(); } catch { /* handled below */ }
  if (!json || typeof json.ok !== 'boolean') {
    return { ok: false, error: { code: 'BAD_RESPONSE', message: `The server sent an answer the CMS could not read (HTTP ${res.status}).` }, requestId: res.headers.get('x-request-id') || '' };
  }
  if (!json.ok && json.error?.code === 'UNAUTHENTICATED' && !path.startsWith('/auth/login')) onSignedOut();
  return json;
}
export const get = (path) => api('GET', path);
export const post = (path, body = {}) => api('POST', path, body);
export const put = (path, body) => api('PUT', path, body);
export const patch = (path, body) => api('PATCH', path, body);
export const del = (path) => api('DELETE', path);

/** One plain sentence for any failed envelope, with the request reference when the server logged it. */
export function describe(error, requestId) {
  const ref = requestId && error.code === 'INTERNAL' ? ` (reference ${requestId.slice(0, 8)})` : '';
  return `${error.message}${ref}`;
}
