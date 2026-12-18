import assert from 'node:assert/strict';
import { test } from 'node:test';
import { effective, sparsify, toSnapshot, validate } from '../lib/schema.mjs';
import { loadDefaults } from '../lib/defaults.mjs';

const { defaults, schemas } = loadDefaults();
const check = (key, value, assets = new Map()) => validate(schemas[key].root, value, { assets }, '', {}, defaults[key]);
const ASSET = 'asset_abcdefgh';
const asset = { _id: ASSET, resourceType: 'image', publicId: 'basant/x-1', version: 1, alt: 'x' };
const ctx = { assets: new Map([[ASSET, asset]]), url: (a, node) => ({ src: `https://cdn.test/${a.publicId}`, width: node.width, height: Math.round((node.width * node.aspect[1]) / node.aspect[0]) }), warnings: [] };

function slots(node, path = '', out = []) {
  if (node.kind === 'image' || node.kind === 'video') out.push({ path, node });
  for (const [k, c] of Object.entries(node.fields || {})) slots(c, path ? `${path}.${k}` : k, out);
  if (node.item) slots(node.item, `${path}[]`, out);
  return out;
}

test('every page entry exists and every photo or film slot states the frame it is cropped to', () => {
  for (const key of ['machines', 'planned-machines', 'home', 'about', 'industries', 'infrastructure', 'quality', 'careers']) assert.ok(schemas[key], `${key} has a schema`);
  const all = Object.entries(schemas).flatMap(([key, s]) => slots(s.root).map((x) => ({ key, ...x })));
  assert.ok(all.length >= 25, `expected many media slots, found ${all.length}`);
  for (const slot of all) assert.ok(slot.node.aspect.length === 2 && slot.node.aspect.every((n) => n > 0), `${slot.key}.${slot.path} has an aspect`);
});

test('a list of cards takes the frame the page crops to, not the first photo\'s size', () => {
  const aspect = (key, p) => slots(schemas[key].root).find((s) => s.path === p).node.aspect;
  // the frame is the box the built site really gives the picture (defaults/slot-frames.json), not what the annotation guessed
  assert.deepEqual(aspect('about', 'values.items[].media'), [8, 5]);
  assert.deepEqual(aspect('infrastructure', 'software.items[].media'), [8, 5]);
  assert.deepEqual(aspect('quality', 'cmm.footage'), [1, 1]);
  assert.deepEqual(aspect('home', 'film.videoPortrait'), [4, 5]);
});

test('empty founder photo, link and milestone slots can be filled, and publish sends a sized picture', () => {
  const value = effective(schemas.about.root, defaults.about, undefined);
  value.leadership.people[0].photo = { assetId: ASSET };
  value.leadership.people[0].linkedin = 'https://www.linkedin.com/in/someone';
  value.timeline.milestones = [{ visible: true, date: '2015-04-01', title: 'Plant commissioned', text: 'First machine.' }, { visible: true, date: '', title: 'Not dated yet', text: '' }];
  const res = check('about', value, ctx.assets);
  assert.equal(res.ok, true, JSON.stringify(res.errors));
  const snap = toSnapshot(schemas.about.root, defaults.about, sparsify(schemas.about.root, defaults.about, res.clean), ctx);
  const photo = snap.leadership.people[0].photo;
  assert.equal(photo.__cms, 'image');
  assert.equal(photo.width, photo.height, 'a square slot is published square');
  assert.ok(photo.width > 0);
  assert.equal(snap.timeline.milestones.length, 2);
});

test('machines keep their optional source fields and long capacity text (nested fields use the widest item)', () => {
  const value = effective(schemas.machines.root, defaults.machines, undefined);
  assert.equal(check('machines', value).ok, true);
  const list = schemas.machines.root;
  assert.equal(list.add && list.reorder && list.hide, true, 'machines can be added, reordered and hidden');
  assert.equal(list.keepDefaults, true, 'the three built-in machines other pages quote cannot be removed or hidden');
});

test('a machine on order needs a valid status', () => {
  const value = [{ visible: true, model: 'Mazak X', type: '5-axis', capacity: 'X 500', status: 'Planned', expectedCommissioning: '' }];
  assert.equal(check('planned-machines', value).ok, true);
  value[0].status = 'Delivered';
  const bad = check('planned-machines', value);
  assert.equal(bad.ok, false);
  assert.match(Object.values(bad.errors)[0], /Ordered, Planned/);
});

test('section switches are declared for the pages that have sections', () => {
  for (const key of ['home', 'about', 'infrastructure', 'quality', 'careers']) assert.ok(schemas[key].sections.length >= 5, `${key} has section switches`);
});
