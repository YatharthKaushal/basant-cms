// The schema engine. One entry of the website's built-in content (its "defaults") becomes an editable schema; nothing is
// retyped, so the editor can never drift from what the website actually renders.
//
//   buildSchema(key, defaults)        schema tree inferred from the default value, shaped by lib/annotations.mjs
//   effective(node, defaults, stored) what the editor shows: stored edits over defaults
//   validate(node, data, ctx)         { ok, errors: { 'path.to.field': message }, clean }
//   sparsify(node, defaults, clean)   only what differs from the defaults (what is stored)
//   toSnapshot(node, defaults, sparse, ctx)  the shape the website's resolver reads (adds image URLs, read-only fields)
//
// Field kinds: text, textarea, link, email, date, digits, number, toggle, lines (fixed count), stringList, table,
// image, video, group, collection.
import { ANNOTATIONS } from './annotations.mjs';

const EM_DASH = '\u2014';
const IMAGE_PATH = /\.(webp|jpe?g|png|avif)$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
export const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
export function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => deepEqual(x, b[i]));
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => deepEqual(a[k], b[k]));
}
export const humanize = (key) => {
  const words = String(key).replace(/[-_]/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
};
const joinPath = (parent, key) => (parent === '' ? String(key) : `${parent}.${key}`);

/* =================================================================== infer */

function textKind(key, value) {
  if (/^(href|link|url|[a-z]+Url)$/i.test(key) && (value === '' || /^(\/|https:\/\/|mailto:|tel:)/.test(value))) return 'link';
  if (/^e-?mail$/i.test(key)) return 'email';
  if (/^(issued|validThrough|date)$/i.test(key) && ISO_DATE.test(value)) return 'date';
  return value.length > 110 || value.includes('\n') ? 'textarea' : 'text';
}
const textMax = (kind, length) => (kind === 'textarea' ? Math.max(160, Math.ceil(length * 1.4) + 60) : kind === 'link' ? 500 : Math.max(30, Math.ceil(length * 1.5)));

import { aspectOf, frameFor } from './frames.mjs';
import { check, normalizeCrop, normalizeTrim } from '../web/lib/media-spec.js';

let ENTRY = ''; // the entry whose schema is being built, so a slot can find its measured frame

/**
 * Gives a picture or film slot the frame it really has on the site (lib/frames.mjs). A slot the site never shows keeps the
 * frame its annotation declares, marked 'declared'.
 */
function framed(node, path, over = {}) {
  const measured = frameFor(ENTRY, path);
  if (!measured) return { ...node, frame: { mode: 'declared', ratio: node.aspect[0] / node.aspect[1], minWidth: over.minWidth || 0 } };
  const ratio = measured.ratio ?? node.aspect[0] / node.aspect[1];
  return { ...node, aspect: aspectOf(ratio), width: measured.deliverWidth, frame: { ...measured, ratio } };
}

/** A picture or video slot declared in annotations.mjs. It must state its frame, so the site crops it to the box it replaces. */
function mediaLeaf(base, kind, over, path) {
  if (!Array.isArray(over.aspect) || over.aspect.length !== 2 || !over.aspect.every((n) => Number.isFinite(n) && n > 0)) {
    throw new Error(`annotations: the ${kind} slot "${path}" needs an aspect: [width, height] (the frame it fills on the site)`);
  }
  return framed({ ...base, kind, aspect: over.aspect, width: over.width || (kind === 'video' ? 1920 : 1600), optional: true, required: over.required === true }, path, over);
}

function inferLeaf(value, path, key, ann, over, base) {
  if (typeof value === 'string') {
    const kind = over.kind || textKind(key, value);
    if (kind === 'image' || kind === 'video') return mediaLeaf(base, kind, over, path);
    if (kind === 'select') {
      if (!Array.isArray(over.options) || !over.options.length) throw new Error(`annotations: the select "${path}" needs options`);
      return { ...base, kind, options: over.options, optional: false };
    }
    const empty = value === '';
    return { ...base, kind, optional: empty || over.optional === true, max: over.max || (empty ? (kind === 'textarea' ? 800 : kind === 'link' ? 500 : 120) : textMax(kind, value.length)) };
  }
  if (typeof value === 'number') return { ...base, kind: 'number', min: over.min, max: over.max };
  if (typeof value === 'boolean') return { ...base, kind: 'toggle' };
  if (value === null && (over.kind === 'image' || over.kind === 'video')) return mediaLeaf(base, over.kind, over, path);
  if (value === null && over.kind) return inferLeaf('', path, key, ann, over, base); // an optional slot that is empty today
  return null;
}

const NONE = new Set();
function infer(value, path, key, ann, optionalHint = false, opt = NONE) {
  if ((ann.exclude || []).includes(path)) return null;
  const over = ann.fields?.[path] || {};
  if (over.exclude) return null;
  const base = { label: over.label ?? ann.labels?.[path] ?? humanize(key), ...(over.hint ? { hint: over.hint } : {}) };
  const mark = (node) => (node && optionalHint ? { ...node, optional: true, unionOptional: true } : node);

  // an image or video object: { src, width, height, ... } or { src, poster, ... }
  if (isObj(value) && typeof value.src === 'string' && typeof value.width === 'number' && typeof value.height === 'number') {
    // the frame comes from the default's size unless the annotation states the frame the page really crops it to
    return mark(framed({ ...base, kind: 'image', aspect: over.aspect || [value.width, value.height], width: over.width || value.width, object: true, optional: true }, path));
  }
  // a photo object with no size of its own ({ src, alt, real }): the annotation must declare the slot and its frame
  if (isObj(value) && typeof value.src === 'string' && (over.kind === 'image' || over.kind === 'video')) {
    return mark({ ...mediaLeaf(base, over.kind, over, path), object: true });
  }
  if (isObj(value) && typeof value.src === 'string' && typeof value.poster === 'string') {
    return mark(framed({ ...base, kind: 'video', aspect: over.aspect || [16, 9], width: over.width || 1920, object: true, optional: true }, path));
  }
  if (typeof value === 'string' && over.kind === undefined && IMAGE_PATH.test(value)) return null; // an unannotated photo path is not editable
  if (typeof value === 'string' && over.kind === undefined && /\.mp4$/i.test(value)) return null;

  if (Array.isArray(value)) return mark(inferList(value, path, key, ann, over, base, opt));
  if (isObj(value)) {
    const fields = {};
    for (const [childKey, childValue] of Object.entries(value)) {
      const childPath = joinPath(path, childKey);
      const node = infer(childValue, childPath, childKey, ann, opt.has(childPath), opt);
      if (node) fields[childKey] = node;
    }
    return Object.keys(fields).length ? { ...base, kind: 'group', fields } : null;
  }
  return mark(inferLeaf(value, path, key, ann, over, base));
}

function inferList(value, path, key, ann, over, base, outerOpt = NONE) {
  const cfg = ann.collections?.[path] || {};
  const shape = value.length ? value : cfg.shape ? [cfg.shape] : [];
  if (!shape.length) return null; // an empty list with no declared item shape has nothing to edit
  const first = shape[0];

  if (typeof first === 'string') {
    const longest = Math.max(...shape.map((s) => s.length));
    const max = over.max || Math.max(30, Math.ceil(longest * 1.5));
    return value.length && (value.length <= 3 || over.lines)
      ? { ...base, kind: 'lines', count: value.length, max }
      : { ...base, kind: 'stringList', min: 1, max, items: Math.max(value.length * 2, 6) };
  }
  if (Array.isArray(first)) {
    const cols = first.length;
    const longest = Math.max(...shape.flat().map((s) => String(s).length));
    return { ...base, kind: 'table', cols, headers: cfg.headers, cellMax: Math.max(60, Math.ceil(longest * 1.5)), add: !!cfg.add, rows: value.length };
  }
  if (!isObj(first)) return null;

  // a list of records: one field per key seen in any item; a key missing from some items is optional
  // one example of every field any item has, at its widest (a nested group such as `capacity` is merged across items),
  // and the nested fields that only some items have, which are optional
  const itemPath = `${path}[]`;
  const union = {};
  const seen = new Map();
  const isPhoto = (v) => isObj(v) && typeof v.src === 'string';
  const absorb = (target, src, rel) => {
    for (const [k, v] of Object.entries(src)) {
      const r = rel ? `${rel}.${k}` : k;
      seen.set(r, (seen.get(r) || 0) + 1);
      if (!(k in target)) target[k] = clone(v);
      else if (isObj(target[k]) && isObj(v) && !isPhoto(v)) absorb(target[k], v, r);
      else if (typeof target[k] === 'string' && typeof v === 'string' && v.length > target[k].length) target[k] = v;
    }
  };
  for (const item of shape) absorb(union, item, '');
  const opt = new Set(outerOpt);
  for (const [r, n] of seen) if (n < shape.length) opt.add(joinPath(itemPath, r));
  const idKey = shape.every((item) => typeof item.id === 'string') ? 'id' : null;
  const fields = {};
  const readonly = [];
  for (const [k, v] of Object.entries(union)) {
    if (k === idKey) continue;
    const missingSomewhere = shape.some((item) => !(k in item));
    const node = infer(v, joinPath(itemPath, k), k, ann, missingSomewhere, opt);
    if (node && typeof v === 'string' && !node.fromAnnotation) {
      // size the limit from the longest value any item has, not just the first item's
      const longest = Math.max(...shape.map((item) => (typeof item[k] === 'string' ? item[k].length : 0)));
      if (ann.fields?.[joinPath(itemPath, k)]?.max === undefined && ['text', 'textarea'].includes(node.kind)) node.max = Math.max(node.max, textMax(node.kind, longest));
    }
    if (node) fields[k] = node;
    else readonly.push(k);
  }
  if (!Object.keys(fields).length) return null;
  const titleKey = ['title', 'name', 'model', 'label', 'id'].find((k) => k in fields || k === idKey) || Object.keys(fields)[0];
  // an item with no id whose other fields come from the default by position (social links keep their name and icon that way):
  // moving, hiding or adding items would put one item's link under another's name, so only the editable fields change
  const positional = !idKey && readonly.length > 0;
  const fixed = !!cfg.fixed || positional;
  const add = !!cfg.add && !fixed;
  return {
    ...base, kind: 'collection', idKey, titleKey, readonly, fixed, add, keepDefaults: !!cfg.keepDefaults && !!idKey,
    reorder: !fixed, hide: !fixed, positional, itemLabel: cfg.itemLabel || 'item',
    min: add ? (value.length ? 1 : 0) : value.length, max: add ? cfg.max || Math.max(value.length + 12, 12) : value.length,
    item: { kind: 'group', fields },
  };
}

/** The editable schema of one entry, or null when it has nothing editable. `defaults` is the website's built-in value. */
export function buildSchema(key, defaults) {
  const ann = ANNOTATIONS[key] || {};
  ENTRY = key;
  const root = infer(defaults, '', key, ann);
  if (!root) return null;
  const sections = ann.sections ? Object.entries(ann.sections).map(([id, label]) => ({ id, label })) : [];
  return {
    key, root, sections,
    title: ann.title || humanize(key), group: ann.group || 'Content', description: ann.description || '',
    publishable: true,
  };
}

/* ================================================================ effective */

function itemFromDefault(node, d) {
  const out = {};
  if (node.idKey) out[node.idKey] = d?.[node.idKey];
  out.visible = true;
  for (const [k, child] of Object.entries(node.item.fields)) out[k] = effective(child, d?.[k], undefined);
  return out;
}

export function effective(node, def, stored) {
  switch (node.kind) {
    case 'group': {
      const out = {};
      for (const [k, child] of Object.entries(node.fields)) out[k] = effective(child, def?.[k], stored?.[k]);
      return out;
    }
    case 'collection':
      return Array.isArray(stored)
        ? clone(stored).map((item) => ({ visible: true, ...item }))
        : (Array.isArray(def) ? def : []).map((d) => itemFromDefault(node, d));
    case 'image':
    case 'video':
      return stored !== undefined ? clone(stored) : null;
    case 'lines':
    case 'stringList':
    case 'table':
      return clone(stored !== undefined ? stored : def ?? []);
    case 'toggle':
      return stored !== undefined ? stored : !!def;
    case 'number':
      return stored !== undefined ? stored : def ?? null;
    default:
      return stored !== undefined ? stored : def ?? '';
  }
}

/* ================================================================ validate */

const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
const multiLine = (s) => s.replace(/\r\n?/g, '\n').replace(/[ \t]+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
const NO_EM_DASH = 'Use a comma, a colon or an en dash instead of an em dash.';
const ASSET_ID = /^[A-Za-z0-9_-]{8,64}$/;

function validDate(value) {
  if (!ISO_DATE.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}
function validLink(value) {
  if (/\s/.test(value)) return false;
  if (value.startsWith('/')) return !value.startsWith('//') && !value.includes('\\');
  if (/^(mailto|tel):[^\s]+$/i.test(value)) return true;
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}

function leaf(node, value, path, errors) {
  const fail = (message) => { errors[path] = message; return undefined; };
  switch (node.kind) {
    case 'text': case 'textarea': case 'link': case 'email': case 'date': case 'digits': {
      if (typeof value !== 'string') return fail('Enter text.');
      let v = node.kind === 'textarea' ? multiLine(value) : oneLine(value);
      if (node.kind === 'digits') v = v.replace(/[\s()+-]/g, '');
      if (v === '') return node.optional ? '' : fail('This cannot be empty.');
      if (v.includes(EM_DASH)) return fail(NO_EM_DASH);
      if (v.length > node.max) return fail(`Keep this to ${node.max} characters or fewer (now ${v.length}).`);
      if (node.kind === 'link' && !validLink(v)) return fail('Use a path starting with / or a full https:// address.');
      if (node.kind === 'email' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v)) return fail('Enter a valid e-mail address.');
      if (node.kind === 'date' && !validDate(v)) return fail('Use a real date as yyyy-mm-dd.');
      if (node.kind === 'digits' && !/^[1-9]\d{7,14}$/.test(v)) return fail('Use digits only, with the country code (8 to 15 digits).');
      return v;
    }
    case 'number': {
      if (typeof value !== 'number' || !Number.isFinite(value)) return fail('Enter a number.');
      if (node.min !== undefined && value < node.min) return fail(`Use ${node.min} or more.`);
      if (node.max !== undefined && value > node.max) return fail(`Use ${node.max} or less.`);
      return value;
    }
    case 'toggle':
      return typeof value === 'boolean' ? value : fail('Choose on or off.');
    case 'select':
      return typeof value === 'string' && node.options.includes(value) ? value : fail(`Choose one of: ${node.options.join(', ')}.`);
    case 'lines': {
      if (!Array.isArray(value) || value.length !== node.count) return fail(`This needs exactly ${node.count} lines.`);
      const out = value.map((line, i) => leaf({ kind: 'text', max: node.max, optional: false }, line, `${path}.${i}`, errors));
      return out.some((v) => v === undefined) ? undefined : out;
    }
    case 'stringList': {
      if (!Array.isArray(value) || value.length < node.min || value.length > node.items) return fail(`Use between ${node.min} and ${node.items} entries.`);
      const out = value.map((line, i) => leaf({ kind: 'text', max: node.max, optional: false }, line, `${path}.${i}`, errors));
      return out.some((v) => v === undefined) ? undefined : out;
    }
    case 'table': {
      if (!Array.isArray(value) || value.length < 1 || value.length > (node.add ? node.rows + 12 : node.rows)) return fail(node.add ? 'Add at least one row.' : `This table has exactly ${node.rows} rows.`);
      if (!node.add && value.length !== node.rows) return fail(`This table has exactly ${node.rows} rows.`);
      const rows = value.map((row, r) => {
        if (!Array.isArray(row) || row.length !== node.cols) return fail(`Row ${r + 1} needs ${node.cols} cells.`);
        const cells = row.map((cell, c) => leaf({ kind: 'text', max: node.cellMax, optional: false }, cell, `${path}.${r}.${c}`, errors));
        return cells.some((v) => v === undefined) ? undefined : cells;
      });
      return rows.some((v) => v === undefined) ? undefined : rows;
    }
    case 'image': case 'video': {
      if (value === null || value === undefined) return null;
      if (!isObj(value) || typeof value.assetId !== 'string' || !ASSET_ID.test(value.assetId)) return fail('Choose a file from the library, or use the default.');
      const out = { assetId: value.assetId };
      const num = (n) => typeof n === 'number' && Number.isFinite(n);
      if (value.crop !== undefined && value.crop !== null) {
        const c = value.crop;
        if (!isObj(c) || ![c.x, c.y, c.w, c.h].every(num)) return fail('The crop is not valid. Adjust the picture again.');
        out.crop = { x: c.x, y: c.y, w: c.w, h: c.h };
      }
      if (value.trim !== undefined && value.trim !== null) {
        const t = value.trim;
        if (!isObj(t) || !num(t.start) || !num(t.end)) return fail('The start and end of the clip are not valid.');
        out.trim = { start: t.start, end: t.end };
      }
      return out;
    }
    default:
      return fail('This field cannot be edited.');
  }
}

/** Every `assetId` mentioned in a value (so the caller can load them once before validating). */
export function collectAssetIds(value, out = new Set()) {
  if (Array.isArray(value)) value.forEach((v) => collectAssetIds(v, out));
  else if (isObj(value)) {
    if (typeof value.assetId === 'string') out.add(value.assetId);
    else Object.values(value).forEach((v) => collectAssetIds(v, out));
  }
  return out;
}

/** ctx: { assets: Map(assetId -> { resourceType }) }. Returns { ok, errors, clean }. */
export function validate(node, data, ctx = { assets: new Map() }, path = '', errors = {}, defaults) {
  const clean = walk(node, data, path, errors, ctx, defaults);
  return { ok: Object.keys(errors).length === 0, errors, clean };
}

function walk(node, value, path, errors, ctx, def) {
  const here = (p) => p || '(entry)';
  switch (node.kind) {
    case 'group': {
      if (!isObj(value)) { errors[here(path)] = 'This section is missing.'; return undefined; }
      const out = {};
      for (const [k, child] of Object.entries(node.fields)) out[k] = walk(child, value[k], joinPath(path, k), errors, ctx, def?.[k]);
      return out;
    }
    case 'collection': {
      if (!Array.isArray(value)) { errors[here(path)] = 'This list is missing.'; return undefined; }
      if (value.length < node.min || value.length > node.max) {
        errors[here(path)] = node.add ? `Use between ${node.min} and ${node.max} items.` : `This list has exactly ${node.max} items.`;
        return undefined;
      }
      const defaultIds = node.idKey && Array.isArray(def) ? def.map((d) => d[node.idKey]) : [];
      const seen = new Set();
      const out = value.map((item, i) => {
        const p = joinPath(path, i);
        if (!isObj(item)) { errors[p] = 'This item is not valid.'; return undefined; }
        const clean = {};
        if (node.idKey) {
          let id = typeof item[node.idKey] === 'string' ? item[node.idKey] : '';
          if (!node.add && !defaultIds.includes(id)) errors[joinPath(p, node.idKey)] = 'This item does not exist in the list.';
          if (node.add && !defaultIds.includes(id) && !/^[a-z0-9][a-z0-9-]{2,39}$/.test(id)) id = `item-${Math.random().toString(36).slice(2, 8)}`;
          if (seen.has(id)) errors[joinPath(p, node.idKey)] = 'Two items share the same id.';
          seen.add(id);
          clean[node.idKey] = id;
        }
        clean.visible = item.visible === false ? false : true;
        if (node.keepDefaults && clean.visible === false && defaultIds.includes(clean[node.idKey])) errors[joinPath(p, 'visible')] = 'This item is used by other pages and cannot be hidden.';
        if (node.fixed && clean.visible === false) errors[joinPath(p, 'visible')] = 'This item cannot be hidden.';
        for (const [k, child] of Object.entries(node.item.fields)) {
          const matched = node.idKey ? (Array.isArray(def) ? def.find((d) => d[node.idKey] === clean[node.idKey]) : undefined) : Array.isArray(def) ? def[i] : undefined;
          const required = child.unionOptional && typeof matched?.[k] === 'string' && matched[k].trim() !== '';
          clean[k] = walk(required ? { ...child, optional: false } : child, item[k], joinPath(p, k), errors, ctx, matched?.[k]);
          // a new item has no default picture to fall back on
          if (!matched && child.required && (child.kind === 'image' || child.kind === 'video') && !clean[k] && !errors[joinPath(p, k)]) errors[joinPath(p, k)] = `Add a ${child.kind} for this ${node.itemLabel}.`;
        }
        return clean;
      });
      if ((node.fixed || node.keepDefaults) && node.idKey && Array.isArray(def) && !def.every((d) => seen.has(d[node.idKey]))) errors[here(path)] = 'The built-in items of this list cannot be removed.';
      if (node.fixed && node.idKey && Array.isArray(def)) {
        const order = out.map((o) => o?.[node.idKey]);
        if (!deepEqual(order, def.map((d) => d[node.idKey]))) errors[here(path)] = 'This list cannot be reordered.';
      }
      return out;
    }
    case 'image': case 'video': {
      const v = leaf(node, value, path, errors);
      if (v && !ctx.assets.has(v.assetId)) { errors[path] = 'That file is no longer in the library. Choose another or use the default.'; return undefined; }
      const asset = v && ctx.assets.get(v.assetId);
      if (v && asset.resourceType !== (node.kind === 'image' ? 'image' : 'video')) { errors[path] = `This needs ${node.kind === 'image' ? 'an image' : 'a video'}.`; return undefined; }
      if (!v) return v;
      // the frame the website shows this slot in: whatever was drawn is made exactly that shape, and a file too small to look sharp is refused
      const size = asset.width && asset.height ? { width: asset.width, height: asset.height } : null;
      const crop = size ? normalizeCrop(node, size, v.crop) : null;
      const fit = size ? check(node, size, crop) : { level: 'ok' };
      if (fit.level === 'blocked') { errors[path] = fit.message; return undefined; }
      const trim = node.kind === 'video' ? normalizeTrim(node, asset.duration, v.trim) : null;
      const clean = { assetId: v.assetId };
      if (crop && !(crop.x === 0 && crop.y === 0 && crop.w === 1 && crop.h === 1)) clean.crop = crop;
      if (trim) clean.trim = trim;
      return clean;
    }
    default:
      return leaf(node, value, path, errors);
  }
}

/* =============================================================== sparsify */

/** What differs from the defaults, or undefined when nothing does. `clean` comes from validate(). */
export function sparsify(node, def, clean) {
  switch (node.kind) {
    case 'group': {
      const out = {};
      for (const [k, child] of Object.entries(node.fields)) {
        const r = sparsify(child, def?.[k], clean?.[k]);
        if (r !== undefined) out[k] = r;
      }
      return Object.keys(out).length ? out : undefined;
    }
    case 'collection': {
      const base = (Array.isArray(def) ? def : []).map((d) => itemFromDefault(node, d));
      return deepEqual(base, clean) ? undefined : clean;
    }
    case 'image': case 'video':
      return clean ? clean : undefined;
    case 'lines': case 'stringList': case 'table':
      return deepEqual(def ?? [], clean) ? undefined : clean;
    case 'toggle':
      return !!def === clean ? undefined : clean;
    case 'number':
      return def === clean ? undefined : clean;
    default:
      return (def ?? '') === clean ? undefined : clean;
  }
}

/* ============================================================= to snapshot */

/** ctx: { assets: Map(assetId -> asset doc), url(asset, node) -> { src, poster? }, warnings: [] }. */
export function toSnapshot(node, def, sparse, ctx) {
  if (sparse === undefined || sparse === null) return undefined;
  // stored data of the wrong shape (an entry with no overrides is stored as {}) means "no overrides"
  if (node.kind === 'collection' && !Array.isArray(sparse)) return undefined;
  if (node.kind === 'group' && !isObj(sparse)) return undefined;
  switch (node.kind) {
    case 'group': {
      const out = {};
      for (const [k, child] of Object.entries(node.fields)) {
        const r = toSnapshot(child, def?.[k], sparse?.[k], ctx);
        if (r !== undefined) out[k] = r;
      }
      return out;
    }
    case 'collection': {
      return sparse.map((item, i) => {
        const matched = node.idKey ? (Array.isArray(def) ? def.find((d) => d[node.idKey] === item[node.idKey]) : undefined) : Array.isArray(def) ? def[i] : undefined;
        const out = {};
        if (node.idKey) out[node.idKey] = item[node.idKey];
        if (item.visible === false) out.visible = false;
        for (const [k, child] of Object.entries(node.item.fields)) {
          const r = toSnapshot(child, matched?.[k], item[k], ctx);
          if (r !== undefined) out[k] = r;
        }
        // fields editors cannot change are carried over from the default item, so the website sees whole items
        for (const k of node.readonly) if (matched && k in matched) out[k] = matched[k];
        return out;
      });
    }
    case 'image': case 'video': {
      const asset = ctx.assets.get(sparse.assetId);
      if (!asset) { ctx.warnings.push(`A ${node.kind} was removed from the library and was left at its default.`); return undefined; }
      return { __cms: node.kind, ...ctx.url(asset, node, sparse), alt: asset.alt || undefined };
    }
    default:
      return sparse;
  }
}
