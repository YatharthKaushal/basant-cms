// Merges the two site measurements (scripts/measure-slots.mjs in the website: a wide and a tall marker picture) into
// defaults/slot-frames.json, the frame every picture and film slot has on the real site.
//   mode 'frame'     the page crops the picture to a fixed box (CSS aspect-ratio): the upload is cropped to that box
//   mode 'variable'  the box changes with the screen but the picture is always cropped to it: cropped to the default picture's shape
//   mode 'natural'   the page lets the picture decide its own box: cropped to the default picture's exact shape, so the page cannot shift
// Also reads each default film's length (from the file) so an upload cannot be longer than the page was built for.
//   node scripts/frames-merge.mjs <slots.json> <raw-wide.json> <raw-tall.json> <website public dir> [out]
import { closeSync, openSync, readFileSync, readSync, writeFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const [, , slotsFile, wideFile, tallFile, publicDir, out = new URL('../defaults/slot-frames.json', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')] = process.argv;
if (!slotsFile || !wideFile || !tallFile || !publicDir) throw new Error('usage: node scripts/frames-merge.mjs <slots.json> <raw-wide.json> <raw-tall.json> <website public dir> [out]');
const slots = JSON.parse(readFileSync(slotsFile, 'utf8'));
const wide = JSON.parse(readFileSync(wideFile, 'utf8'));
const tall = JSON.parse(readFileSync(tallFile, 'utf8'));

/** Length in seconds of an mp4, read from its movie header (no tools needed). */
function mp4Seconds(file) {
  try {
    const size = statSync(file).size;
    const fd = openSync(file, 'r');
    const read = (pos, len) => { const b = Buffer.alloc(len); readSync(fd, b, 0, len, pos); return b; };
    let pos = 0;
    const find = (start, end, wanted) => {
      let p = start;
      while (p + 8 <= end) {
        const head = read(p, 8); let len = head.readUInt32BE(0); const type = head.toString('latin1', 4, 8);
        if (len === 1) len = Number(read(p + 8, 8).readBigUInt64BE(0)) ; else if (len === 0) len = end - p;
        if (type === wanted) return { start: p + 8, end: p + len };
        if (len < 8) break;
        p += len;
      }
      return null;
    };
    const moov = find(pos, size, 'moov');
    const mvhd = moov && find(moov.start, moov.end, 'mvhd');
    let seconds = null;
    if (mvhd) {
      const b = read(mvhd.start, 32);
      const v = b[0];
      seconds = v === 1 ? Number(b.readBigUInt64BE(24)) / b.readUInt32BE(20) : b.readUInt32BE(16) / b.readUInt32BE(12);
    }
    closeSync(fd);
    return seconds && Number.isFinite(seconds) ? seconds : null;
  } catch { return null; }
}

const near = (a, b, tol) => Math.abs(a - b) / Math.max(a, b) <= tol;
const round = (n, d = 3) => Math.round(n * 10 ** d) / 10 ** d;
const frames = {};
const notes = [];
for (const slot of slots) {
  const w = wide.slots[slot.id]; const t = tall.slots[slot.id];
  if (!w?.found || !t?.found) { notes.push(`not on any page: ${slot.id}`); continue; }
  const vps = Object.keys(w.box).filter((vp) => t.box[vp]);
  // does the box follow the picture? (it differs between the wide and the tall picture at some screen width)
  const follows = vps.some((vp) => !near(w.box[vp][0] / w.box[vp][1], t.box[vp][0] / t.box[vp][1], 0.03));
  const ratios = vps.map((vp) => w.box[vp][0] / w.box[vp][1]);
  const spread = Math.max(...ratios) / Math.min(...ratios);
  const biggest = vps.reduce((best, vp) => (w.box[vp][0] > (w.box[best]?.[0] ?? 0) ? vp : best), vps[0]);
  const widest = Math.max(...vps.map((vp) => Math.max(w.box[vp][0], t.box[vp][0])));
  const natural = w.natural && w.natural[1] ? w.natural : null;
  const defaultW = slot.defaultWidth && slot.defaultHeight ? [slot.defaultWidth, slot.defaultHeight] : null;
  // the shape the page was designed around: the default file itself (a width/height attribute on the picture is only a placeholder before it loads)
  const designShape = natural ?? defaultW;
  let mode = follows ? 'natural' : spread > 1.06 ? 'variable' : 'frame';
  let ratio; let ratioRange = null;
  if (mode === 'frame') ratio = w.box[biggest][0] / w.box[biggest][1];
  else if (designShape) ratio = designShape[0] / designShape[1];
  else { ratio = null; ratioRange = [0.8, 4]; } // nothing to copy the shape from (a logo): any shape in this range
  // the part of the picture every screen shows, when the page crops it (object-fit: cover) to a box that is not its own shape
  let visible = null;
  if (mode === 'variable' && ratio && /^(cover)$/.test(w.fit) && /^50% 50%$/.test(w.pos ?? '50% 50%')) {
    const fx = Math.min(...vps.map((vp) => Math.min(1, w.box[vp][0] / w.box[vp][1] / ratio)));
    const fy = Math.min(...vps.map((vp) => Math.min(1, ratio / (w.box[vp][0] / w.box[vp][1]))));
    if (fx < 0.98 || fy < 0.98) visible = [round(fx, 2), round(fy, 2)];
  }
  const frame = { mode, ratio: ratio ? round(ratio) : null, ...(visible ? { visible } : {}), ...(ratioRange ? { ratioRange } : {}), minWidth: Math.max(160, Math.ceil(widest / 10) * 10), fit: w.fit };
  frame.deliverWidth = Math.min(2400, Math.max(640, Math.ceil((frame.minWidth * 2) / 100) * 100));
  if (slot.kind === 'video') {
    const file = slot.defaultSrc && slot.defaultSrc.endsWith('.mp4') ? join(publicDir, slot.defaultSrc) : null;
    const seconds = file ? mp4Seconds(file) : null;
    frame.maxDuration = seconds ? Math.min(180, Math.max(20, Math.ceil(seconds * 2))) : 60;
    if (seconds) frame.defaultSeconds = round(seconds, 1);
  }
  frames[slot.id] = frame;
}
writeFileSync(out, JSON.stringify({ viewports: wide.viewports, frames }, null, 1));
console.log(`frames-merge: ${Object.keys(frames).length}/${slots.length} slots -> ${out}`);
const count = (m) => Object.values(frames).filter((f) => f.mode === m).length;
console.log(`  frame ${count('frame')}, variable ${count('variable')}, natural ${count('natural')}; ${notes.length} slot(s) not shown on the site:`);
for (const n of notes) console.log(`  - ${n}`);
