// The frame every picture and film slot has on the website, measured from the built site (defaults/slot-frames.json,
// written by scripts/frames-merge.mjs from scripts/measure-slots.mjs). The editor crops, sizes and checks uploads against
// these, so a replacement fits the same box the original did and the page layout cannot move.
import { readFileSync } from 'node:fs';

const FILE = new URL('../defaults/slot-frames.json', import.meta.url);
// slots the measurement never reached because they only show in a state the default site is not in: they use another slot's frame
const ALIASES = { 'media:announcements[].image': 'media:press.leadImage' };

let cache = null;
const template = (id) => id.replace(/\[\d+\]/g, '[]');

export function loadFrames(file = FILE) {
  let raw = {};
  try { raw = JSON.parse(readFileSync(file, 'utf8')).frames ?? {}; } catch { raw = {}; }
  const byTemplate = new Map();
  for (const [id, frame] of Object.entries(raw)) {
    const key = template(id);
    const list = byTemplate.get(key) ?? [];
    list.push(frame);
    byTemplate.set(key, list);
  }
  // one frame per list slot: items of a list share a layout. If they ever differ, the strictest values win
  const merged = new Map();
  for (const [key, list] of byTemplate) {
    const first = list[0];
    const ratios = list.map((f) => f.ratio).filter(Boolean);
    const mixed = ratios.length > 1 && Math.max(...ratios) / Math.min(...ratios) > 1.03;
    merged.set(key, {
      ...first,
      minWidth: Math.max(...list.map((f) => f.minWidth)),
      deliverWidth: Math.max(...list.map((f) => f.deliverWidth)),
      ...(first.maxDuration ? { maxDuration: Math.min(...list.map((f) => f.maxDuration ?? Infinity)) } : {}),
      ...(mixed ? { mixed: true } : {}),
    });
  }
  cache = { merged, raw };
  return cache;
}

/** The frame for one slot of one entry, or null when the site never shows the slot (it then keeps its declared frame). */
export function frameFor(entry, path) {
  const { merged } = cache ?? loadFrames();
  const id = `${entry}:${template(path)}`;
  return merged.get(id) ?? merged.get(ALIASES[id]) ?? null;
}

export const allFrames = () => (cache ?? loadFrames()).merged;

/** [w, h] whole numbers for a ratio, close enough (0.1%) that Cloudinary's ar_ matches the page's box. */
export function aspectOf(ratio) {
  const w = Math.round(ratio * 1000);
  const gcd = (a, b) => (b ? gcd(b, a % b) : a);
  const g = gcd(w, 1000);
  return [w / g, 1000 / g];
}
