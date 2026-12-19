// The public-assets audit (docs/public-assets-coverage.md): every placement of a content picture or film that used to be
// hard-coded in a page is now a slot with a measured frame, the lists the pages index by position stay fixed, and the
// captions beside those pictures are editable. No database needed.
import assert from 'node:assert/strict';
import test from 'node:test';
import { deliveryUrl } from '../lib/assets.mjs';
import { loadDefaults } from '../lib/defaults.mjs';
import { effective, sparsify, toSnapshot, validate } from '../lib/schema.mjs';

process.env.CLOUDINARY_CLOUD_NAME = 'demo';
const { defaults, schemas } = loadDefaults();

const SLOTS = [
  ['infrastructure', 'floor.clips', 'video'],
  ['quality', 'hero.video', 'video'],
  ['media', 'hero.video', 'video'],
  ['quality', 'certifications.awardImage', 'image'],
  ['home', 'quality.image', 'image'],
  ['industries-page', 'hero.image', 'image'],
  ['quality', 'traceability.photos', 'image'],
];

test('the hard-coded placements are slots with a measured frame', () => {
  const ok = (key, path, kind) => {
    const root = schemas[key].root;
    if (path === 'floor.clips') {
      const list = root.fields.floor.fields.clips;
      assert.equal(list.kind, 'collection');
      assert.equal(list.fixed, true, 'the clip row has four clips: its count is locked');
      assert.equal(list.item.fields.video.kind, 'video');
      assert.equal(list.item.fields.video.frame.mode, 'frame', 'the clips are square boxes');
      assert.ok(Math.abs(list.item.fields.video.frame.ratio - 1) < 0.01);
      assert.ok(list.item.fields.video.frame.maxDuration >= 20);
      return;
    }
    if (path === 'traceability.photos') {
      const list = root.fields.traceability.fields.photos;
      assert.equal(list.fixed, true, 'the two photos under the steps are locked');
      assert.equal(list.item.fields.image.kind, kind);
      assert.notEqual(list.item.fields.image.frame.mode, 'declared');
      assert.ok(list.item.fields.caption, 'the caption is editable beside the photo');
      return;
    }
    const slot = path.split('.').reduce((n, k) => n.fields[k], root);
    assert.equal(slot.kind, kind, `${key}:${path}`);
    assert.notEqual(slot.frame.mode, 'declared', `${key}:${path} must be measured on the built site`);
  };
  for (const [key, path, kind] of SLOTS) ok(key, path, kind);
});

test('captions and screen-reader descriptions that sit beside editable pictures are editable', () => {
  const text = (key, path) => path.split('.').reduce((n, k) => n.fields[k], schemas[key].root);
  for (const [key, path] of [
    ['about', 'hero.caption'], ['about', 'timeline.awardCaption'], ['about', 'timeline.awardLinkLabel'], ['about', 'leadership.photoCaption'], ['about', 'team.caption'],
    ['infrastructure', 'hero.caption'], ['infrastructure', 'hero.footageLabel'], ['infrastructure', 'metrology.caption'],
    ['quality', 'hero.caption'], ['quality', 'hero.videoLabel'], ['quality', 'cmm.imageCaption'],
    ['media', 'hero.caption'], ['media', 'hero.videoLabel'], ['home', 'hero.videoLabel'], ['home', 'film.videoLabel'],
  ]) {
    const node = text(key, path);
    assert.ok(node && ['text', 'textarea'].includes(node.kind), `${key}:${path} is editable text`);
    assert.ok(node.max > 0, 'it has a length limit');
  }
});

test('the Industries page header is its own entry (the industries list keeps its shape)', () => {
  assert.ok(schemas['industries-page'], 'entry exists');
  assert.equal(schemas.industries.root.kind, 'collection');
  assert.equal(schemas.industries.root.fixed, true);
  assert.match(defaults['industries-page'].hero.image.src, /^\/imgs\/photos\//);
});

test('one clip can be replaced; the rest stay as they are and the snapshot carries a film', () => {
  const schema = schemas.infrastructure;
  const asset = { _id: 'asset_abcdefghij', resourceType: 'video', publicId: 'basant/clip', version: 1, width: 1080, height: 1920, duration: 90 };
  const assets = new Map([[asset._id, asset]]);
  const value = effective(schema.root, defaults.infrastructure, undefined);
  value.floor.clips[1].video = { assetId: asset._id };
  const res = validate(schema.root, value, { assets }, '', {}, defaults.infrastructure);
  assert.equal(res.ok, true, JSON.stringify(res.errors));
  const sparse = sparsify(schema.root, defaults.infrastructure, res.clean);
  assert.deepEqual(Object.keys(sparse), ['floor'], 'only the floor section is stored');
  const snap = toSnapshot(schema.root, defaults.infrastructure, sparse, { assets, url: deliveryUrl, warnings: [] });
  const clip = snap.floor.clips.find((c) => c.id === defaults.infrastructure.floor.clips[1].id);
  assert.equal(clip.video.__cms, 'video');
  assert.match(clip.video.src, /ar_1:1/, 'cropped square, like the box on the page');
  assert.ok(snap.floor.clips.length === defaults.infrastructure.floor.clips.length, 'still four clips');
});
