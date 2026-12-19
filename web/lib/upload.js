// Sending a file to file storage: signed by the CMS, uploaded straight from the browser, then registered in the library.
// Also reads a file's real size before anything is sent, so a picture that cannot fit a slot is refused up front.
import { describe, post } from './api.js';
import { sizeMessage } from './media-spec.js';

export const ACCEPT = 'image/jpeg,image/png,image/webp,image/avif,video/mp4,video/webm,video/quicktime';
export const kindOf = (file) => (file.type.startsWith('video/') ? 'video' : 'image');

/** Width and height (and length, for a film) read from the file itself. Rejects when the browser cannot read it. */
export function readSize(file, url = URL.createObjectURL(file)) {
  return new Promise((resolve, reject) => {
    const fail = () => { URL.revokeObjectURL(url); reject(new Error('This file could not be read. It may be damaged, or in a format this browser cannot open.')); };
    if (kindOf(file) === 'video') {
      const video = document.createElement('video');
      video.preload = 'metadata'; video.muted = true;
      video.onloadedmetadata = () => { const out = { width: video.videoWidth, height: video.videoHeight, duration: video.duration, url }; resolve(out); };
      video.onerror = fail; video.src = url;
    } else {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight, url });
      img.onerror = fail; img.src = url;
    }
  });
}

/** Uploads one file. `onStatus(text, percent, bad)` reports progress. Resolves { ok, asset } or { ok: false, message }. */
export async function uploadFile(file, onStatus = () => {}) {
  const resourceType = kindOf(file);
  onStatus('Checking…', 0);
  const tooBig = sizeMessage(resourceType, file.size);
  if (tooBig) return { ok: false, message: tooBig };
  const sign = await post('/assets/sign', { resourceType, filename: file.name, bytes: file.size, mime: file.type });
  if (!sign.ok) return { ok: false, message: describe(sign.error, sign.requestId) };
  const form = new FormData();
  for (const [k, v] of Object.entries(sign.data.fields)) form.append(k, v);
  form.append('file', file);
  const sent = await new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', sign.data.uploadUrl);
    xhr.upload.onprogress = (e) => e.lengthComputable && onStatus(`Uploading ${Math.round((e.loaded / e.total) * 100)}%`, (e.loaded / e.total) * 100);
    xhr.onerror = () => resolve({ ok: false, message: 'The upload could not reach file storage. Check your connection and try again.' });
    xhr.onabort = () => resolve({ ok: false, message: 'The upload was cancelled.' });
    xhr.onload = () => {
      let body = null; try { body = JSON.parse(xhr.responseText); } catch { /* ignore */ }
      resolve(xhr.status >= 200 && xhr.status < 300 ? { ok: true } : { ok: false, message: body?.error?.message ? `File storage refused the upload: ${body.error.message}` : `File storage refused the upload (${xhr.status}).` });
    };
    xhr.send(form);
  });
  if (!sent.ok) return sent;
  onStatus('Saving…', 100);
  const reg = await post('/assets', { publicId: sign.data.publicId, resourceType });
  if (!reg.ok) return { ok: false, message: describe(reg.error, reg.requestId) };
  onStatus('Done', 100);
  return { ok: true, asset: reg.data };
}
