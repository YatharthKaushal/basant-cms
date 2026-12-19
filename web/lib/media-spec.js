// How a picture or film must fit its slot. Pure functions, used by the editor (crop dialog, checks before upload) and by the
// server (validation on save, delivery URLs), so both always agree. A slot's `frame` (lib/frames.mjs) says what the website
// does with it:
//   frame     the page crops to a fixed box: the upload is cropped to that box
//   variable  the box changes with the screen but the picture is always cropped to it: cropped to the default picture's shape
//   natural   the page lets the picture set its own box: cropped to the default picture's exact shape, so nothing shifts
//   declared  the site never shows this slot in its default state: the frame its annotation declares
// A crop is { x, y, w, h }, each 0 to 1 of the source picture, so it holds for any size or screen density the file is served at.

/** Below this share of the width the site shows the slot at, a picture is refused; below the full width it is flagged as soft. */
export const HARD_MIN_SHARE = 0.8;
export const MIN_SECONDS = 0.5;

const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
const round4 = (n) => Math.round(n * 10000) / 10000;
const finite = (n) => typeof n === 'number' && Number.isFinite(n);

/** The width / height every upload for this slot is cropped to, or null when the slot takes any shape in a range. */
export function slotRatio(node) {
  if (node.frame?.ratioRange && !node.frame.ratio) return null;
  return node.frame?.ratio ?? node.aspect[0] / node.aspect[1];
}
export const slotRange = (node) => node.frame?.ratioRange ?? null;
export const slotMinWidth = (node) => node.frame?.minWidth ?? 0;
export const slotMaxSeconds = (node) => (node.kind === 'video' ? node.frame?.maxDuration ?? 60 : null);

/** The biggest file the site takes, in MB: a heavier picture or film slows the website down. */
export const MAX_MB = { image: 10, video: 100 };
/** The words shown when a file is too big (empty when it is fine). Same text in the editor and from the server. */
export function sizeMessage(kind, bytes) {
  const max = MAX_MB[kind === 'video' ? 'video' : 'image'];
  if (!(bytes > max * 1024 * 1024)) return '';
  const mb = bytes / 1024 / 1024;
  const noun = kind === 'video' ? 'film' : 'picture';
  return `This ${noun} is ${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB. ${noun === 'film' ? 'Films' : 'Pictures'} larger than ${max} MB slow the website down, so they are not accepted. Compress or resize it and try again.`;
}

/** The biggest centred crop of a source of the given size at `ratio`. */
export function maxCrop(width, height, ratio) {
  let w = width; let h = width / ratio;
  if (h > height) { h = height; w = height * ratio; }
  return { x: round4((width - w) / 2 / width), y: round4((height - h) / 2 / height), w: round4(w / width), h: round4(h / height) };
}

/**
 * A crop made exact: the slot's ratio, inside the picture. The editor sends what the person drew; whatever arrives,
 * this returns a rectangle that is exactly the shape of the slot's frame. Returns null for "no crop", i.e. the
 * centred maximum is used at delivery.
 */
export function normalizeCrop(node, size, crop) {
  const ratio = slotRatio(node);
  if (!ratio || !size?.width || !size?.height || !crop || ![crop.x, crop.y, crop.w, crop.h].every(finite)) return null;
  const { width: W, height: H } = size;
  let cw = clamp(crop.w, 0.01, 1) * W; // the width the person chose, in source pixels
  let ch = cw / ratio;
  if (ch > H) { ch = H; cw = H * ratio; }
  if (cw > W) { cw = W; ch = W / ratio; }
  const cx = clamp(crop.x + crop.w / 2, 0, 1) * W; const cy = clamp(crop.y + crop.h / 2, 0, 1) * H;
  const x = clamp(cx - cw / 2, 0, W - cw); const y = clamp(cy - ch / 2, 0, H - ch);
  return { x: round4(x / W), y: round4(y / H), w: round4(cw / W), h: round4(ch / H) };
}

/** The shape (width / height) the picture will have once cropped, and how wide it is in source pixels. */
export function cropped(node, size, crop) {
  const { width: W, height: H } = size;
  const range = slotRange(node);
  const ratio = slotRatio(node);
  if (ratio) {
    const c = crop ?? maxCrop(W, H, ratio);
    return { ratio, pxWidth: Math.floor(c.w * W), pxHeight: Math.floor(c.h * H), crop: c };
  }
  const own = W / H; // a slot that takes any shape in a range keeps the file's own shape, trimmed to the range
  const r = range ? clamp(own, range[0], range[1]) : own;
  const c = maxCrop(W, H, r);
  return { ratio: r, pxWidth: Math.floor(c.w * W), pxHeight: Math.floor(c.h * H), crop: own === r ? null : c };
}

/**
 * Is this file good enough for the slot? `level`: 'ok', 'soft' (usable, a little soft on the biggest screens) or 'blocked'
 * (too small: it would show blurred, so it is not accepted). `message` says what to do, in plain words.
 */
export function check(node, size, crop) {
  if (!size?.width || !size?.height) return { level: 'ok', message: '' };
  const { pxWidth, ratio, crop: used } = cropped(node, size, crop);
  const min = slotMinWidth(node);
  const need = Math.ceil(min * HARD_MIN_SHARE);
  if (pxWidth < need) {
    return { level: 'blocked', pxWidth, min, ratio, crop: used, message: `Too small for this spot: the part of the picture used is ${pxWidth} px wide and this spot needs at least ${need} px (${min} px or more is best). Choose a larger photo, or zoom out.` };
  }
  if (pxWidth < min) return { level: 'soft', pxWidth, min, ratio, crop: used, message: `A little small: ${pxWidth} px wide, and ${min} px or more keeps it sharp on large screens.` };
  return { level: 'ok', pxWidth, min, ratio, crop: used, message: '' };
}

/** The part of a film that plays: never longer than the slot allows, never past the end of the file. */
export function normalizeTrim(node, duration, trim) {
  const max = slotMaxSeconds(node);
  if (max === null) return null;
  const total = finite(duration) && duration > 0 ? duration : null;
  let start = finite(trim?.start) ? Math.max(0, trim.start) : 0;
  if (total !== null) start = Math.min(start, Math.max(0, total - MIN_SECONDS));
  let end = finite(trim?.end) ? trim.end : start + max;
  end = Math.min(end, start + max);
  if (total !== null) end = Math.min(end, total);
  if (end - start < MIN_SECONDS) { start = 0; end = total !== null ? Math.min(total, max) : max; }
  const whole = start === 0 && total !== null && end >= total - 0.05;
  if (whole) return null; // the whole file plays
  const r1 = (n) => Math.round(n * 10) / 10;
  return { start: r1(start), end: r1(end) };
}
