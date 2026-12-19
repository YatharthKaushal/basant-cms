// The Capabilities pages: the wording of the hub and of each capability page is editable, the counts the pages lay out by
// stay fixed, an edit is stored alone, and the facts-built glance tables are not editable. No database needed.
import assert from 'node:assert/strict';
import test from 'node:test';
import { loadDefaults } from '../lib/defaults.mjs';
import { effective, sparsify, validate } from '../lib/schema.mjs';

const { defaults, schemas } = loadDefaults();
const PAGES = ['5-axis-machining', 'reverse-engineering-3d-scanning', 'cmm-precision-metrology', 'cad-cam-engineering', '3d-printing-prototyping'].map((s) => `cap-${s}`);

test('the hub and all five capability pages have a wording entry, in their own group', () => {
  for (const key of ['capabilities-hub', ...PAGES]) {
    assert.ok(schemas[key], `${key} exists`);
    assert.equal(schemas[key].group, 'Capabilities');
  }
});

test('lists the pages lay out by count are fixed, and the fact-built tables are not editable', () => {
  for (const key of PAGES) {
    const f = schemas[key].root.fields;
    for (const name of ['covers', 'process', 'faqs']) assert.equal(f[name].fixed, true, `${key}.${name} keeps its count`);
    assert.equal(f.glance, undefined, 'the technical summary comes from the verified facts');
  }
  const hub = schemas['capabilities-hub'].root.fields;
  assert.equal(hub.steps.fixed, true);
  assert.equal(hub.faq.fields.items.fixed, true);
  assert.equal(hub.hero.fields.title.count, 2, 'the headline keeps its two lines');
  assert.ok(hub.io.fields.rows.headers.length === 3 && hub.materials.fields.rows.headers.length === 3);
});

test('one edited sentence is the only thing stored, and the rest of the page stays the default', () => {
  const key = PAGES[0];
  const schema = schemas[key];
  const value = effective(schema.root, defaults[key], undefined);
  value.heading = 'A different subheading';
  const result = validate(schema.root, value, { assets: new Map() }, '', {}, defaults[key]);
  assert.ok(result.ok, JSON.stringify(result.errors));
  assert.deepEqual(sparsify(schema.root, defaults[key], result.clean), { heading: 'A different subheading' });
});

test('a headline cannot grow into a different layout, and an em dash is refused', () => {
  const key = 'capabilities-hub';
  const schema = schemas[key];
  const value = effective(schema.root, defaults[key], undefined);
  value.hero.title = ['A headline that is far, far too long for the line it sits on', value.hero.title[1]];
  assert.equal(validate(schema.root, value, { assets: new Map() }, '', {}, defaults[key]).ok, false);
  const dash = effective(schema.root, defaults[key], undefined);
  dash.hero.lead = 'Scan \u2014 then machine';
  assert.equal(validate(schema.root, dash, { assets: new Map() }, '', {}, defaults[key]).ok, false);
});
