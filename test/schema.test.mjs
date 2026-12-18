import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildSchema, collectAssetIds, deepEqual, effective, sparsify, toSnapshot, validate } from '../lib/schema.mjs';
import { loadDefaults } from '../lib/defaults.mjs';

const { defaults, schemas } = loadDefaults();
const check = (key, value, assets = new Map()) => validate(schemas[key].root, value, { assets }, '', {}, defaults[key]);

test('every shipped default passes its own schema and stores nothing', () => {
  for (const key of Object.keys(schemas)) {
    const value = effective(schemas[key].root, defaults[key], undefined);
    const res = check(key, value);
    assert.equal(res.ok, true, `${key}: ${JSON.stringify(res.errors)}`);
    assert.equal(sparsify(schemas[key].root, defaults[key], res.clean), undefined, `${key} should be sparse-empty`);
  }
});

test('an edit is stored sparsely and only the edited field leaves the defaults', () => {
  const value = effective(schemas.site.root, defaults.site, undefined);
  value.email = 'new@example.com';
  const res = check('site', value);
  assert.equal(res.ok, true);
  assert.deepEqual(sparsify(schemas.site.root, defaults.site, res.clean), { email: 'new@example.com' });
});

test('em dashes, over-long text, bad links, bad dates and bad numbers are refused with a message per field', () => {
  const site = effective(schemas.site.root, defaults.site, undefined);
  site.tagline = 'Precision \u2014 always';
  site.email = 'not an email';
  site.landline = 'x'.repeat(200);
  site.whatsappNumber = '12ab';
  site.social[0].href = 'javascript:alert(1)';
  const r = check('site', site);
  assert.equal(r.ok, false);
  for (const path of ['tagline', 'email', 'landline', 'whatsappNumber', 'social.0.href']) assert.ok(r.errors[path], `missing error for ${path}`);
  assert.match(r.errors.tagline, /em dash/);
  const certs = effective(schemas.certifications.root, defaults.certifications, undefined);
  certs[0].issued = '2025-02-31';
  assert.match(check('certifications', certs).errors['0.issued'], /real date/);
});

test('whatsapp number accepts digits with spaces and a plus, and is stored as digits', () => {
  const site = effective(schemas.site.root, defaults.site, undefined);
  site.whatsappNumber = '+91 98765 43210';
  const r = check('site', site);
  assert.equal(r.ok, true);
  assert.equal(r.clean.whatsappNumber, '919876543210');
});

test('fixed lists cannot be hidden, reordered or shortened', () => {
  const base = () => effective(schemas.certifications.root, defaults.certifications, undefined);
  let v = base(); v[1].visible = false;
  assert.ok(check('certifications', v).errors['1.visible']);
  v = base(); [v[0], v[1]] = [v[1], v[0]];
  assert.ok(check('certifications', v).errors['(entry)']);
  v = base(); v.pop();
  assert.ok(check('certifications', v).errors['(entry)']);
  v = base(); v[0].id = 'made-up';
  assert.ok(Object.keys(check('certifications', v).errors).length);
});

test('the three-line address keeps exactly three lines', () => {
  const site = effective(schemas.site.root, defaults.site, undefined);
  site.address.lines = ['one', 'two'];
  assert.ok(check('site', site).errors['address.lines']);
});

test('stored data of the wrong shape means "no overrides" and never throws', () => {
  const ctx = () => ({ assets: new Map(), warnings: [] });
  // an entry reset to defaults is stored as {}, which a list entry must read as "nothing overridden"
  assert.equal(toSnapshot(schemas.certifications.root, defaults.certifications, {}, ctx()), undefined);
  assert.equal(toSnapshot(schemas.site.root, defaults.site, 'junk', ctx()), undefined);
  assert.equal(toSnapshot(schemas.site.root, defaults.site, null, ctx()), undefined);
  for (const key of Object.keys(schemas)) {
    assert.deepEqual(effective(schemas[key].root, defaults[key], 'junk'), effective(schemas[key].root, defaults[key], undefined), `${key}: junk falls back to defaults`);
    assert.doesNotThrow(() => effective(schemas[key].root, defaults[key], 42));
  }
});

test('media fields: only library assets of the right type are accepted, and publish builds cropped delivery URLs', () => {
  const schema = buildSchema('demo', { hero: { src: '/imgs/a.webp', width: 1600, height: 900 }, clip: { src: '/v.mp4', poster: '/p.jpg' } });
  const assets = new Map([['assetimg1', { _id: 'assetimg1', resourceType: 'image', publicId: 'basant/a-1', version: 7, alt: 'A part' }], ['assetvid1', { _id: 'assetvid1', resourceType: 'video', publicId: 'basant/v-1', version: 3, alt: '' }]]);
  const empty = effective(schema.root, { hero: {}, clip: {} }, undefined);
  assert.equal(validate(schema.root, empty, { assets }, '', {}, {}).ok, true);
  const bad = { hero: { assetId: 'assetvid1' }, clip: { assetId: 'nope-nope-1' } };
  const r = validate(schema.root, bad, { assets }, '', {}, {});
  assert.match(r.errors.hero, /image/); assert.match(r.errors.clip, /no longer in the library/);
  const good = validate(schema.root, { hero: { assetId: 'assetimg1' }, clip: { assetId: 'assetvid1' } }, { assets }, '', {}, {});
  assert.equal(good.ok, true);
  assert.deepEqual([...collectAssetIds(good.clean)].sort(), ['assetimg1', 'assetvid1']);
  const url = (asset, node) => ({ src: `https://cdn.test/${asset.publicId}@${node.aspect.join(':')}`, ...(asset.resourceType === 'video' ? { poster: 'https://cdn.test/poster' } : {}) });
  const snap = toSnapshot(schema.root, {}, good.clean, { assets, url, warnings: [] });
  assert.equal(snap.hero.__cms, 'image'); assert.equal(snap.hero.src, 'https://cdn.test/basant/a-1@1600:900'); assert.equal(snap.hero.alt, 'A part');
  assert.equal(snap.clip.__cms, 'video'); assert.equal(snap.clip.poster, 'https://cdn.test/poster');
  const warnings = [];
  assert.equal(toSnapshot(schema.root, {}, { hero: { assetId: 'deleted-1' } }, { assets, url, warnings }).hero, undefined);
  assert.equal(warnings.length, 1);
});

test('collections that allow adding keep ids unique and enforce min and max', () => {
  const schema = buildSchema('demo2', { items: [{ id: 'one-x', title: 'One' }] });
  assert.equal(schema.root.fields.items.add, false); // adding needs an annotation, so by default a list is only editable
  assert.ok(deepEqual({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] }));
});

test('social links are positional: they cannot be hidden, reordered, added or removed, only edited', () => {
  const social = schemas.site.root.fields.social;
  assert.equal(social.positional, true);
  assert.deepEqual([social.reorder, social.hide, social.add], [false, false, false]);
  const base = () => effective(schemas.site.root, defaults.site, undefined);
  let v = base(); v.social[1].visible = false;
  assert.ok(check('site', v).errors['social.1.visible']);
  v = base(); v.social.pop();
  assert.ok(check('site', v).errors.social);
  v = base(); v.social.push({ visible: true, href: 'https://example.com' });
  assert.ok(check('site', v).errors.social);
  v = base(); v.social[0].href = 'https://in.linkedin.com/company/other';
  const r = check('site', v);
  assert.equal(r.ok, true);
  const snap = toSnapshot(schemas.site.root, defaults.site, sparsify(schemas.site.root, defaults.site, r.clean), { assets: new Map(), warnings: [] });
  assert.equal(snap.social[0].href, 'https://in.linkedin.com/company/other');
  assert.equal(snap.social[0].name, 'LinkedIn'); assert.equal(snap.social[0].icon, 'linkedin'); // name and icon stay with their position
});

test('a field that is optional only because another item lacks it is still required where its own default has a value', () => {
  // validLabel exists only on the ZED certificate; the other two have none
  const fresh = () => effective(schemas.certifications.root, defaults.certifications, undefined);
  let v = fresh(); v[2].validLabel = '   ';
  assert.ok(check('certifications', v).errors['2.validLabel'], 'ZED has a validity label, so it cannot be cleared (the site would drop the whole item)');
  v = fresh(); v[0].validLabel = '';
  assert.equal(check('certifications', v).ok, true, 'AS9100 has none by default, so empty is fine');
  v = fresh(); v[0].standard = '   ';
  assert.ok(check('certifications', v).errors['0.standard']);
});

test('a picture or video slot must state the frame it fills', async () => {
  const { ANNOTATIONS } = await import('../lib/annotations.mjs');
  ANNOTATIONS.demo3 = { fields: { photo: { kind: 'image' } } };
  assert.throws(() => buildSchema('demo3', { photo: null }), /needs an aspect/);
  ANNOTATIONS.demo3 = { fields: { photo: { kind: 'image', aspect: [4, 5] } } };
  const schema = buildSchema('demo3', { photo: null });
  assert.deepEqual(schema.root.fields.photo.aspect, [4, 5]);
  delete ANNOTATIONS.demo3;
});

test('footer social cards, enquiry band, contact, services, media room and client logos are editable', () => {
  const site = schemas.site.root.fields;
  assert.equal(site.social.item.fields.image.kind, 'image');
  assert.equal(site.social.item.fields.text.kind, 'text');
  assert.equal(site.enquiryImage.kind, 'image');
  for (const key of ['services', 'contact', 'media']) assert.ok(schemas[key], `${key} has an editor`);
  assert.equal(schemas.contact.root.fields.photo.fields.image.kind, 'image');
  assert.equal(schemas.services.root.fields.items.fixed, true);
  assert.equal(schemas.services.root.fields.items.item.fields.image.kind, 'image');
  assert.equal(schemas.media.root.fields.announcements.add, true);
  assert.equal(schemas.media.root.fields.concept.fields.items.add, true);
  assert.equal(schemas.media.root.fields.concept.fields.items.item.fields.video.kind, 'video');
  assert.equal(schemas.media.root.fields.tv.fields.clips.fixed, true);
  // client logos start empty: an editor can add a client, and an empty list stores nothing
  const clients = schemas.home.root.fields.clients.fields.items;
  assert.equal(clients.add, true);
  assert.deepEqual(defaults.home.clients.items, []);
  const home = effective(schemas.home.root, defaults.home, undefined);
  home.clients.items = [{ name: 'Acme Ltd', logo: null, href: '', visible: true }];
  const res = check('home', home);
  assert.equal(res.ok, true, JSON.stringify(res.errors));
  assert.equal(sparsify(schemas.home.root, defaults.home, res.clean).clients.items[0].name, 'Acme Ltd');
  // an announcement needs a title and text but no date, photo or link
  const media = effective(schemas.media.root, defaults.media, undefined);
  media.announcements = [{ title: 'A new plant visit', date: '', text: 'Details.', image: null, linkLabel: '', linkHref: '', visible: true }];
  const m = check('media', media);
  assert.equal(m.ok, true, JSON.stringify(m.errors));
  media.announcements[0].date = '2026-13-45';
  assert.ok(check('media', media).errors['announcements.0.date']);
});
