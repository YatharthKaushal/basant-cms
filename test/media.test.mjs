// The upload guard: every picture and film slot has the frame the website really gives it, a crop is always made exactly that
// shape, files too small are refused, films are capped, and the delivery URLs say all of it. No database needed.
import assert from 'node:assert/strict';
import test from 'node:test';
import { ANNOTATIONS } from '../lib/annotations.mjs';
import { deliveryUrl } from '../lib/assets.mjs';
import { loadDefaults } from '../lib/defaults.mjs';
import { allFrames, frameFor } from '../lib/frames.mjs';
import { effective, sparsify, toSnapshot, validate } from '../lib/schema.mjs';
import { check, cropped, maxCrop, normalizeCrop, normalizeTrim } from '../web/lib/media-spec.js';

process.env.CLOUDINARY_CLOUD_NAME = 'demo';
const { defaults, schemas } = loadDefaults();

const slotsOf = (node, key, path = '', out = []) => {
  if (node.kind === 'image' || node.kind === 'video') out.push({ key, path, node });
  else if (node.kind === 'group') for (const [k, c] of Object.entries(node.fields)) slotsOf(c, key, path ? `${path}.${k}` : k, out);
  else if (node.kind === 'collection') for (const [k, c] of Object.entries(node.item.fields)) slotsOf(c, key, `${path}[].${k}`, out);
  return out;
};
const allSlots = Object.entries(schemas).flatMap(([key, s]) => slotsOf(s.root, key));
const find = (key, path) => allSlots.find((s) => s.key === key && s.path === path).node;

test('every picture and film slot has a measured frame, except the fallback picture and the share pictures (not on the page)', () => {
  assert.ok(allSlots.length >= 35, `found ${allSlots.length} slots`);
  const unmeasured = allSlots.filter((s) => s.node.frame.mode === 'declared' && s.key !== 'seo').map((s) => `${s.key}:${s.path}`);
  assert.deepEqual(unmeasured, ['industries:[].image'], 'a slot the site shows but nobody measured would crop to a guess');
  assert.ok(allSlots.filter((s) => s.key === 'seo').every((s) => s.node.frame.ratio > 1.9 && s.node.frame.minWidth === 1200), 'share pictures are 1200 x 630');
  for (const { node } of allSlots) {
    assert.ok(['frame', 'variable', 'natural', 'declared'].includes(node.frame.mode));
    assert.ok(node.frame.ratio || node.frame.ratioRange, 'a slot has a shape, or a range of shapes');
    assert.ok(!node.frame.mixed, 'the items of a list share one frame');
  }
});

test('the schema frame is the measured box, not the annotation: annotated aspects match the site within 3%', () => {
  for (const [key, ann] of Object.entries(ANNOTATIONS)) {
    for (const [path, over] of Object.entries(ann.fields || {})) {
      if (over.kind !== 'image' && over.kind !== 'video') continue;
      const frame = frameFor(key, path);
      if (!frame?.ratio) continue;
      const declared = over.aspect[0] / over.aspect[1];
      assert.ok(Math.abs(frame.ratio - declared) / declared <= 0.03, `${key}:${path} declares ${over.aspect.join(':')} but the site shows ${frame.ratio}`);
    }
  }
  assert.ok(allFrames().size > 30);
});

test('a slot the page sizes to the picture is cropped to the default picture\'s exact shape', () => {
  const photo = find('contact', 'photo.image');
  assert.equal(photo.frame.mode, 'natural');
  assert.ok(Math.abs(photo.frame.ratio - 1400 / 900) < 0.01, 'the MUVL photo is 1400 x 900, not the 16:9 its width/height attributes say');
  assert.equal(find('about', 'team.image').frame.mode, 'natural');
});

test('a crop of any shape becomes exactly the slot\'s shape and stays inside the picture', () => {
  const node = { kind: 'image', aspect: [16, 9], frame: { mode: 'frame', ratio: 16 / 9, minWidth: 700 } };
  const size = { width: 3000, height: 2000 };
  for (const crop of [{ x: 0.1, y: 0.1, w: 0.5, h: 0.9 }, { x: -0.5, y: 2, w: 3, h: 0.01 }, { x: 0.9, y: 0.9, w: 0.5, h: 0.5 }, { x: 0, y: 0, w: 0.001, h: 0.001 }]) {
    const c = normalizeCrop(node, size, crop);
    assert.ok(c.x >= 0 && c.y >= 0 && c.x + c.w <= 1.0001 && c.y + c.h <= 1.0001, JSON.stringify(c));
    assert.ok(Math.abs((c.w * size.width) / (c.h * size.height) - 16 / 9) < 0.01, `shape ${JSON.stringify(c)}`);
  }
  assert.equal(normalizeCrop(node, size, { x: 'a', y: 0, w: 1, h: 1 }), null);
  const tall = maxCrop(1000, 3000, 16 / 9);
  assert.ok(tall.w === 1 && tall.h < 0.2, 'a tall picture is cropped to a wide strip');
});

test('a picture too small for its spot is refused, a slightly small one is flagged', () => {
  const node = { kind: 'image', aspect: [16, 9], frame: { mode: 'frame', ratio: 16 / 9, minWidth: 1000 } };
  assert.equal(check(node, { width: 1600, height: 900 }).level, 'ok');
  assert.equal(check(node, { width: 900, height: 600 }).level, 'soft');
  const small = check(node, { width: 500, height: 500 });
  assert.equal(small.level, 'blocked');
  assert.match(small.message, /Too small/);
  // zooming into a big picture can make the used part too small
  assert.equal(check(node, { width: 4000, height: 3000 }, { x: 0, y: 0, w: 0.1, h: 0.1 }).level, 'blocked');
});

test('a slot that takes any shape in a range keeps the picture\'s own shape and trims the rest', () => {
  const logo = { kind: 'image', aspect: [3, 2], frame: { mode: 'natural', ratio: null, ratioRange: [0.8, 4], minWidth: 160 } };
  assert.equal(cropped(logo, { width: 600, height: 300 }).crop, null);
  const wide = cropped(logo, { width: 2000, height: 200 });
  assert.equal(wide.ratio, 4);
  assert.ok(wide.crop.w < 1);
  assert.equal(find('home', 'clients.items[].logo').frame.ratioRange[1], 4);
});

test('a film never plays longer than the page allows, and never past its end', () => {
  const clip = { kind: 'video', frame: { ratio: 16 / 9, maxDuration: 20 } };
  assert.deepEqual(normalizeTrim(clip, 90, null), { start: 0, end: 20 }, 'a long film is cut to the cap');
  assert.equal(normalizeTrim(clip, 12, null), null, 'a short film plays whole');
  assert.deepEqual(normalizeTrim(clip, 90, { start: 40, end: 400 }), { start: 40, end: 60 });
  assert.deepEqual(normalizeTrim(clip, 50, { start: 49.9, end: 50 }), { start: 49.5, end: 50 }, 'the shortest clip is half a second, kept inside the file');
  assert.deepEqual(normalizeTrim(clip, 50, { start: 10, end: 10.1 }), { start: 0, end: 20 }, 'an empty clip is replaced by the start of the film');
  assert.ok(find('home', 'hero.video').frame.maxDuration >= 20);
});

const ASSET = 'asset_abcdefghij';
const image = (width, height, extra = {}) => ({ _id: ASSET, resourceType: 'image', publicId: 'basant/p', version: 3, width, height, ...extra });
const ctxFor = (asset) => ({ assets: new Map([[ASSET, asset]]) });

test('saving: a crop drawn at the wrong shape is made exact, a too-small file is rejected with a plain message', () => {
  const schema = schemas.about;
  const value = effective(schema.root, defaults.about, undefined);
  value.hero.image = { assetId: ASSET, crop: { x: 0, y: 0, w: 0.5, h: 0.5 } };
  const ok = validate(schema.root, value, ctxFor(image(4000, 3000)), '', {}, defaults.about);
  assert.equal(ok.ok, true, JSON.stringify(ok.errors));
  const c = ok.clean.hero.image.crop;
  assert.ok(Math.abs((c.w * 4000) / (c.h * 3000) - find('about', 'hero.image').frame.ratio) < 0.01);
  const tooSmall = validate(schema.root, value, ctxFor(image(300, 200)), '', {}, defaults.about);
  assert.equal(tooSmall.ok, false);
  assert.match(tooSmall.errors['hero.image'], /Too small for this spot/);
  value.hero.image = { assetId: ASSET, crop: { x: 'left', y: 0, w: 1, h: 1 } };
  assert.equal(validate(schema.root, value, ctxFor(image(4000, 3000)), '', {}, defaults.about).ok, false);
});

test('publishing: the website gets a crop-aware URL at the slot\'s exact shape, never upscaled', () => {
  const node = find('about', 'hero.image');
  const asset = image(4000, 3000);
  const withCrop = deliveryUrl(asset, node, { assetId: ASSET, crop: { x: 0.1, y: 0.2, w: 0.5, h: 0.2813 } });
  assert.match(withCrop.src, /\/image\/upload\/c_crop,x_0\.1000,y_0\.\d{4},w_0\.5000,h_0\.\d{4}\/c_fill,ar_\d+:\d+,w_\d+,f_auto,q_auto\/v3\/basant\/p$/);
  assert.equal(withCrop.width / withCrop.height > 1.99 && withCrop.width / withCrop.height < 2.01, true, 'about hero is 2:1');
  const none = deliveryUrl(asset, node, { assetId: ASSET });
  assert.match(none.src, /c_fill,g_auto,ar_\d+:\d+/);
  const tiny = deliveryUrl(image(900, 600), node, { assetId: ASSET });
  assert.ok(tiny.width <= 900, `asked for ${tiny.width} px from a 900 px file`);
});

test('publishing a film: the clip and the crop are in the URL, the poster is the first frame of the clip', () => {
  const node = find('home', 'hero.video');
  const film = { _id: ASSET, resourceType: 'video', publicId: 'basant/v', version: 2, width: 1920, height: 1080, duration: 90 };
  const url = deliveryUrl(film, node, { assetId: ASSET, trim: { start: 5, end: 15 } });
  assert.match(url.src, /\/video\/upload\/so_5,eo_15\/c_fill,ar_\d+:\d+,w_\d+,q_auto\/v2\/basant\/v\.mp4$/);
  assert.match(url.poster, /so_5\/c_fill,ar_\d+:\d+/);
  const auto = deliveryUrl(film, node, { assetId: ASSET });
  assert.match(auto.src, new RegExp(`so_0,eo_${node.frame.maxDuration}/`), 'a long film with no choice is cut to the cap');
});

test('a full save and release carries the crop to the snapshot', () => {
  const schema = schemas.services;
  const value = effective(schema.root, defaults.services, undefined);
  const key = Object.keys(schema.root.fields.items.item.fields).find((k) => schema.root.fields.items.item.fields[k].kind === 'image');
  value.items[0][key] = { assetId: ASSET, crop: { x: 0.1, y: 0.1, w: 0.6, h: 0.6 } };
  const assets = new Map([[ASSET, image(3000, 2000)]]);
  const res = validate(schema.root, value, { assets }, '', {}, defaults.services);
  assert.equal(res.ok, true, JSON.stringify(res.errors));
  const snap = toSnapshot(schema.root, defaults.services, sparsify(schema.root, defaults.services, res.clean), { assets, url: deliveryUrl, warnings: [] });
  assert.equal(snap.items[0][key].__cms, 'image');
  assert.match(snap.items[0][key].src, /c_crop/);
});

test('machines: built-in ones stay, new ones need a photo, everything else can be added', () => {
  const schema = schemas.machines;
  const base = effective(schema.root, defaults.machines, undefined);
  const assets = new Map([[ASSET, image(1600, 900)]]);
  const add = (extra) => ({ visible: true, id: '', type: 'Lathe', model: 'Doosan Puma', use: 'Turning.', bestFor: 'Shafts.', image: null, alt: 'A lathe', caption: 'Doosan Puma', capacity: { label: 'Bar', value: '65 mm', sourceLabel: '', sourceUrl: '' }, ...extra });
  const without = validate(schema.root, [...base, add({})], { assets }, '', {}, defaults.machines);
  assert.equal(without.ok, false);
  assert.match(without.errors['3.image'], /Add a image/);
  const withPhoto = validate(schema.root, [...base, add({ image: { assetId: ASSET } })], { assets }, '', {}, defaults.machines);
  assert.equal(withPhoto.ok, true, JSON.stringify(withPhoto.errors));
  assert.equal(withPhoto.clean.length, 4);
  assert.match(withPhoto.clean[3].id, /^item-/, 'a new machine gets its own id');
  const hidden = structuredClone(base); hidden[0].visible = false;
  assert.equal(validate(schema.root, hidden, { assets }, '', {}, defaults.machines).ok, false, 'a built-in machine cannot be hidden');
  assert.equal(validate(schema.root, base.slice(1), { assets }, '', {}, defaults.machines).ok, false, 'a built-in machine cannot be removed');
  const moved = [base[2], base[0], base[1]];
  assert.equal(validate(schema.root, moved, { assets }, '', {}, defaults.machines).ok, true, 'but they can be reordered');
});
