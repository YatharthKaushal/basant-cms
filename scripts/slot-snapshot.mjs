// Builds a snapshot in which every picture and film slot holds a unique marker file, by running a real editor save and
// release through validate, sparsify and toSnapshot, plus the list of slots. The website is built from it and
// scripts/measure-slots.mjs (in the website) reads off the exact box each slot gets, so a slot's frame comes from the
// website's own layout and not from a number someone typed. Only the slots change, so every other part of the page is the default.
//   node scripts/slot-snapshot.mjs <snapshot.gen.json out> <slots.json out> [probe: wide|tall]
import { writeFileSync } from 'node:fs';
import { ANNOTATIONS } from '../lib/annotations.mjs';
import { loadDefaults } from '../lib/defaults.mjs';
import { clone, effective, sparsify, toSnapshot, validate } from '../lib/schema.mjs';

const [, , snapshotOut, slotsOut, probe = 'wide'] = process.argv;
if (!snapshotOut || !slotsOut) throw new Error('usage: node scripts/slot-snapshot.mjs <snapshot out> <slots out> [wide|tall]');
const { defaults, schemas } = loadDefaults();
const slots = [];
const assets = new Map();
const isObj = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);
const PROBE_RATIO = probe === 'tall' ? 0.5 : 2.4;

function claim(key, path, node, def) {
  const id = `${key}:${path}`;
  const marker = id.replace(/[^a-z0-9]+/gi, '_');
  const src = typeof def === 'string' ? def : def?.src ?? '';
  slots.push({ id, key, path, kind: node.kind, aspect: node.aspect, width: node.width, required: !!node.required, defaultSrc: src, defaultPoster: def?.poster ?? '', defaultWidth: def?.width ?? null, defaultHeight: def?.height ?? null, marker });
  assets.set(marker, { resourceType: node.kind, marker, alt: id });
  return { assetId: marker };
}

// fill every media slot of the editor's full value, adding one sample item to an empty list that can grow
function fill(key, node, value, def, path) {
  if (node.kind === 'image' || node.kind === 'video') return claim(key, path, node, def);
  if (node.kind === 'group') {
    const out = isObj(value) ? { ...value } : {};
    for (const [k, child] of Object.entries(node.fields)) out[k] = fill(key, child, out[k], def?.[k], path ? `${path}.${k}` : k);
    return out;
  }
  if (node.kind === 'collection') {
    let items = Array.isArray(value) ? value : [];
    if (!items.length) {
      const shape = ANNOTATIONS[key]?.collections?.[path]?.shape;
      const sample = (k, v) => (v !== '' ? v : node.item.fields[k]?.kind === 'date' ? '2020-01-01' : node.item.fields[k]?.kind === 'link' ? '/' : node.item.fields[k]?.kind === 'email' ? 'a@b.co' : `Sample ${k}`);
      if (shape) items = [{ visible: true, ...Object.fromEntries(Object.entries(clone(shape)).map(([k, v]) => [k, sample(k, v)])) }];
    }
    return items.map((item, i) => {
      const out = { ...item };
      const matched = node.idKey ? (Array.isArray(def) ? def.find((d) => d[node.idKey] === item[node.idKey]) : undefined) : Array.isArray(def) ? def[i] : undefined;
      for (const [k, child] of Object.entries(node.item.fields)) out[k] = fill(key, child, out[k], matched?.[k], `${path}[${i}].${k}`);
      return out;
    });
  }
  return value;
}

const url = (asset, node) => {
  const slug = asset.marker;
  const tag = probe === 'tall' ? 'tall' : 'wide';
  return node.kind === 'video' ? { src: `https://slot.test/${tag}/${slug}.mp4`, poster: `https://slot.test/${tag}/${slug}.jpg` } : { src: `https://slot.test/${tag}/${slug}.jpg`, width: 1600, height: Math.round(1600 / PROBE_RATIO) };
};

const content = {};
const problems = [];
for (const [key, schema] of Object.entries(schemas)) {
  const before = slots.length;
  const full = fill(key, schema.root, effective(schema.root, defaults[key], undefined), defaults[key], '');
  if (slots.length === before) continue;
  const result = validate(schema.root, full, { assets }, '', {}, defaults[key]);
  if (!result.ok) { problems.push(`${key}: ${JSON.stringify(result.errors).slice(0, 300)}`); continue; }
  const sparse = sparsify(schema.root, defaults[key], result.clean);
  const out = toSnapshot(schema.root, defaults[key], sparse ?? {}, { assets, url, warnings: [] });
  if (out && Object.keys(out).length) content[key] = out;
}
if (problems.length) throw new Error(`the marker content did not validate:\n${problems.join('\n')}`);
writeFileSync(snapshotOut, JSON.stringify({ schemaVersion: 1, releaseId: 'slot-measure', content }));
writeFileSync(slotsOut, JSON.stringify(slots, null, 1));
console.log(`slot-snapshot: ${slots.length} slots in ${Object.keys(content).length} entries (${probe} probe)`);
