// Cloudinary: signed direct uploads from the browser, a registry of uploaded files in MongoDB, and delivery URLs.
// No SDK: uploads are signed here (SHA-1 over the sorted parameters + secret) and the Admin API is called with Basic auth.
import { createHash, randomBytes } from 'node:crypto';
import { AppError } from '../http.mjs';
import { db } from './db.mjs';
import { defaults } from './defaults.mjs';
import { env } from './env.mjs';
import { collectAssetIds } from './schema.mjs';

const IMAGE = { ext: ['jpg', 'jpeg', 'png', 'webp', 'avif'], max: 10 * 1024 * 1024, label: 'JPG, PNG, WebP or AVIF up to 10 MB' };
const VIDEO = { ext: ['mp4', 'webm', 'mov'], max: 100 * 1024 * 1024, label: 'MP4, WebM or MOV up to 100 MB' };
const RULES = { image: IMAGE, video: VIDEO };

const cloud = () => env('CLOUDINARY_CLOUD_NAME');
const folder = () => env('CLOUDINARY_FOLDER', 'basant').replace(/^\/+|\/+$/g, '');
const apiBase = () => env('CLOUDINARY_API_BASE', 'https://api.cloudinary.com/v1_1'); // tests point this at a fake
export const uploadBase = () => env('CLOUDINARY_UPLOAD_BASE', 'https://api.cloudinary.com/v1_1');
export const cdnBase = () => env('CLOUDINARY_CDN_BASE', 'https://res.cloudinary.com');
export const rules = RULES;

export const cloudinaryConfigured = () => Boolean(cloud() && env('CLOUDINARY_API_KEY') && env('CLOUDINARY_API_SECRET'));
function requireCloudinary() {
  if (!cloudinaryConfigured()) throw new AppError('SERVICE_UNAVAILABLE', 'File storage is not configured on the server (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET). Existing files are still listed, but nothing can be uploaded or removed.');
}

const authHeader = () => `Basic ${Buffer.from(`${env('CLOUDINARY_API_KEY')}:${env('CLOUDINARY_API_SECRET')}`).toString('base64')}`;
const slug = (name) => name.replace(/\.[^.]+$/, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'file';
const extOf = (name) => (/\.([a-z0-9]{2,5})$/i.exec(name)?.[1] ?? '').toLowerCase();

/** Validates a file the browser wants to upload and returns signed upload parameters for it. */
export function signUpload({ resourceType, filename, bytes, mime }) {
  requireCloudinary();
  const rule = RULES[resourceType];
  if (!rule) throw new AppError('VALIDATION_FAILED', 'Choose image or video.', { fields: { resourceType: 'Choose image or video.' } });
  if (typeof filename !== 'string' || !rule.ext.includes(extOf(filename))) throw new AppError('UNSUPPORTED_MEDIA', `That file type is not accepted. Use ${rule.label}.`, { fields: { file: `Use ${rule.label}.` } });
  if (typeof mime === 'string' && mime && !mime.startsWith(`${resourceType}/`)) throw new AppError('UNSUPPORTED_MEDIA', `That file is not ${resourceType === 'image' ? 'an image' : 'a video'}.`, { fields: { file: `Use ${rule.label}.` } });
  if (!Number.isFinite(bytes) || bytes <= 0) throw new AppError('VALIDATION_FAILED', 'That file is empty.', { fields: { file: 'The file is empty.' } });
  if (bytes > rule.max) throw new AppError('PAYLOAD_TOO_LARGE', `That file is too large. Use ${rule.label}.`, { fields: { file: `Use ${rule.label}.` } });
  const publicId = `${folder()}/${slug(filename)}-${randomBytes(3).toString('hex')}`;
  const timestamp = Math.floor(Date.now() / 1000);
  const toSign = `public_id=${publicId}&timestamp=${timestamp}`;
  const signature = createHash('sha1').update(toSign + env('CLOUDINARY_API_SECRET')).digest('hex');
  return { uploadUrl: `${uploadBase()}/${cloud()}/${resourceType}/upload`, fields: { api_key: env('CLOUDINARY_API_KEY'), timestamp: String(timestamp), public_id: publicId, signature }, publicId, accepts: rule.label };
}

async function cloudinary(method, path, form) {
  let res;
  try {
    res = await fetch(`${apiBase()}/${cloud()}${path}`, { method, headers: { authorization: authHeader(), ...(form ? { 'content-type': 'application/x-www-form-urlencoded' } : {}) }, body: form, signal: AbortSignal.timeout(15000) });
  } catch (error) {
    throw new AppError('UPSTREAM_FAILED', error?.name === 'TimeoutError' ? 'The file service did not answer in time.' : 'The file service could not be reached.', { details: { reason: error?.name === 'TimeoutError' ? 'timeout' : 'network' } });
  }
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

const publicAsset = (doc) => ({ id: doc._id, publicId: doc.publicId, resourceType: doc.resourceType, format: doc.format, width: doc.width, height: doc.height, bytes: doc.bytes, duration: doc.duration ?? null, version: doc.version, alt: doc.alt || '', createdAt: doc.createdAt, createdBy: doc.createdBy, thumb: thumbUrl(doc) });

/** A small preview URL for the library grid. */
export function thumbUrl(asset) {
  if (!cloud()) return '';
  const base = `${cdnBase()}/${cloud()}`;
  return asset.resourceType === 'video'
    ? `${base}/video/upload/so_0,c_fill,ar_16:9,w_320,f_jpg/v${asset.version}/${asset.publicId}.jpg`
    : `${base}/image/upload/c_fill,ar_4:3,w_320,f_auto,q_auto/v${asset.version}/${asset.publicId}`;
}

/** The delivery URL(s) the website uses, cropped to the frame the default image has, so the layout box is identical. */
export function deliveryUrl(asset, node) {
  const [aw, ah] = node.aspect;
  const base = `${cdnBase()}/${cloud()}`;
  if (asset.resourceType === 'video') {
    return {
      src: `${base}/video/upload/c_fill,ar_${aw}:${ah},w_${node.width || 1920},q_auto/v${asset.version}/${asset.publicId}.mp4`,
      poster: `${base}/video/upload/so_0,c_fill,ar_${aw}:${ah},w_1600,f_jpg/v${asset.version}/${asset.publicId}.jpg`,
    };
  }
  const width = node.width || 1600;
  return {
    src: `${base}/image/upload/c_fill,g_auto,ar_${aw}:${ah},w_${width},f_auto,q_auto/v${asset.version}/${asset.publicId}`,
    // the size of the cropped picture, so a slot that had no size of its own (a founder portrait) still gets one
    width, height: Math.round((width * ah) / aw),
  };
}

/** Records an uploaded file after reading its real size and type from Cloudinary (the browser's numbers are not trusted). */
export async function registerAsset(user, { publicId, resourceType }) {
  requireCloudinary();
  if (!RULES[resourceType]) throw new AppError('VALIDATION_FAILED', 'Choose image or video.', { fields: { resourceType: 'Choose image or video.' } });
  if (typeof publicId !== 'string' || !publicId.startsWith(`${folder()}/`) || !/^[A-Za-z0-9/_-]{3,200}$/.test(publicId)) throw new AppError('VALIDATION_FAILED', 'That is not one of this site\'s uploads.', { fields: { publicId: 'Not a valid upload.' } });
  const assets = (await db()).collection('assets');
  const existing = await assets.findOne({ publicId });
  if (existing) return publicAsset(existing);
  const { status, body } = await cloudinary('GET', `/resources/${resourceType}/upload/${publicId}`);
  if (status === 404) throw new AppError('VALIDATION_FAILED', 'The upload was not found. Try uploading the file again.', { fields: { publicId: 'Upload not found.' } });
  if (status !== 200 || !body) throw new AppError('UPSTREAM_FAILED', 'The file service could not confirm the upload. Try again in a moment.', { details: { upstreamStatus: status } });
  const rule = RULES[resourceType];
  if (!rule.ext.includes(String(body.format || '').toLowerCase()) && !(body.format === 'mp4' || body.format === 'webm')) {
    await cloudinary('DELETE', `/resources/${resourceType}/upload`, new URLSearchParams({ 'public_ids[]': publicId }).toString()).catch(() => {});
    throw new AppError('UNSUPPORTED_MEDIA', `That file type is not accepted. Use ${rule.label}.`);
  }
  if (body.bytes > rule.max) {
    await cloudinary('DELETE', `/resources/${resourceType}/upload`, new URLSearchParams({ 'public_ids[]': publicId }).toString()).catch(() => {});
    throw new AppError('PAYLOAD_TOO_LARGE', `That file is too large. Use ${rule.label}.`);
  }
  const doc = { _id: `asset_${randomBytes(9).toString('base64url')}`, publicId, resourceType, format: body.format, width: body.width ?? null, height: body.height ?? null, bytes: body.bytes ?? null, duration: body.duration ?? null, version: body.version, alt: '', createdAt: new Date(), createdBy: user.username };
  try {
    await assets.insertOne(doc);
  } catch (error) {
    if (error?.code === 11000) return publicAsset(await assets.findOne({ publicId })); // registered twice at once
    throw error;
  }
  return publicAsset(doc);
}

export async function listAssets({ type, q, before }) {
  const filter = {};
  if (type === 'image' || type === 'video') filter.resourceType = type;
  if (q) filter.publicId = { $regex: String(q).slice(0, 60).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), $options: 'i' };
  if (before && !Number.isNaN(Date.parse(before))) filter.createdAt = { $lt: new Date(before) };
  const docs = await (await db()).collection('assets').find(filter).sort({ createdAt: -1 }).limit(41).toArray();
  const page = docs.slice(0, 40);
  return { items: page.map(publicAsset), next: docs.length > 40 ? page[page.length - 1].createdAt.toISOString() : null };
}

export async function updateAlt(id, alt) {
  const text = typeof alt === 'string' ? alt.replace(/\s+/g, ' ').trim() : '';
  if (text.length > 200) throw new AppError('VALIDATION_FAILED', 'Keep the description to 200 characters or fewer.', { fields: { alt: 'Keep this to 200 characters or fewer.' } });
  if (text.includes('\u2014')) throw new AppError('VALIDATION_FAILED', 'Use a comma, a colon or an en dash instead of an em dash.', { fields: { alt: 'Use a comma, a colon or an en dash instead of an em dash.' } });
  const result = await (await db()).collection('assets').findOneAndUpdate({ _id: id }, { $set: { alt: text } }, { returnDocument: 'after' });
  const doc = result?.value ?? result;
  if (!doc || !doc.publicId) throw new AppError('NOT_FOUND', 'That file is not in the library.');
  return publicAsset(doc);
}

/** Where an asset is used: draft entries and the published site. */
export async function usagesOf(asset) {
  const database = await db();
  const usages = [];
  const entries = await database.collection('entries').find({}).toArray();
  for (const entry of entries) if (collectAssetIds(entry.data).has(asset._id)) usages.push({ where: entry._id, kind: 'draft' });
  const latest = await database.collection('releases').find({}).sort({ number: -1 }).limit(1).toArray();
  if (latest[0] && JSON.stringify(latest[0].snapshot.content).includes(asset.publicId)) usages.push({ where: 'the published site', kind: 'published' });
  return usages;
}

export async function deleteAsset(id) {
  requireCloudinary();
  const assets = (await db()).collection('assets');
  const asset = await assets.findOne({ _id: id });
  if (!asset) throw new AppError('NOT_FOUND', 'That file is not in the library.');
  const usages = await usagesOf(asset);
  if (usages.length) throw new AppError('ASSET_IN_USE', `This file is still used (${usages.map((u) => u.where).join(', ')}). Replace it there, publish, then delete it.`, { details: { usages } });
  const { status } = await cloudinary('DELETE', `/resources/${asset.resourceType}/upload`, new URLSearchParams({ 'public_ids[]': asset.publicId }).toString());
  if (status !== 200 && status !== 404) throw new AppError('UPSTREAM_FAILED', 'The file service could not delete it. Nothing was removed.', { details: { upstreamStatus: status } });
  await assets.deleteOne({ _id: id });
}

/** Asset documents for a set of ids (Map id -> doc), for validating and publishing. */
export async function assetsById(ids) {
  const list = [...ids];
  if (!list.length) return new Map();
  const docs = await (await db()).collection('assets').find({ _id: { $in: list } }).toArray();
  return new Map(docs.map((d) => [d._id, d]));
}
export { defaults };
