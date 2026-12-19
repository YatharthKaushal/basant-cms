// "What changed" and the sidebar dot: compared by content against what is live, with old and new values side by side. No database needed.
import assert from 'node:assert/strict';
import test from 'node:test';
import { diffStates, differsFromLive } from '../lib/changes.mjs';
import { loadDefaults } from '../lib/defaults.mjs';

loadDefaults();

test('a text edit shows the old and the new words, with the field named', async () => {
  const { changes } = await diffStates('contact', { data: {} }, { data: { photo: { caption: 'A new caption' } } });
  assert.equal(changes.length, 1);
  assert.equal(changes[0].kind, 'text');
  assert.match(changes[0].before, /MUVL component/);
  assert.equal(changes[0].after, 'A new caption');
  assert.ok(changes[0].path.length >= 1);
});

test('editing a field back to its default reads as no change', async () => {
  const live = { data: { photo: { caption: 'Changed' } } };
  const { changes } = await diffStates('contact', live, { data: {} });
  assert.equal(changes.length, 1);
  assert.equal(changes[0].after.includes('MUVL component'), true);
  assert.deepEqual((await diffStates('contact', { data: {} }, { data: {} })).changes, []);
});

test('a list: an added machine, a hidden one and a new order are each named', async () => {
  const base = (await diffStates('machines', { data: {} }, { data: {} })).changes;
  assert.deepEqual(base, []);
  const { changes } = await diffStates('machines', { data: {} }, { data: [
    { id: 'cmm', visible: false }, { id: 'variaxis-c600' }, { id: 'haas-ec400' }, { id: 'item-abc123', model: 'Test Lathe', visible: true },
  ] });
  const kinds = changes.map((c) => `${c.kind}:${c.change ?? ''}`);
  assert.ok(kinds.includes('item:added'), kinds.join());
  assert.ok(kinds.includes('item:hidden'), kinds.join());
  assert.ok(changes.some((c) => c.path.at(-1) === 'Order'), 'a new order is reported');
});

test('the sidebar dot follows content, not version numbers', () => {
  const live = { number: 3, versions: { contact: 2 }, state: { contact: { data: { photo: { caption: 'Live' } } } } };
  assert.equal(differsFromLive({ version: 9, data: { photo: { caption: 'Live' } } }, live, 'contact'), false, 'same content, higher version: no dot');
  assert.equal(differsFromLive({ version: 3, data: { photo: { caption: 'Draft' } } }, live, 'contact'), true);
  assert.equal(differsFromLive({ version: 4, data: {} }, live, 'contact'), true, 'reset after publishing a change differs from live');
  assert.equal(differsFromLive({ version: 4, data: {} }, undefined, 'contact'), false, 'nothing published and nothing edited: no dot (a save followed by a reset)');
  assert.equal(differsFromLive({ version: 1, data: { photo: { caption: 'x' } } }, undefined, 'contact'), true);
  assert.equal(differsFromLive(undefined, live, 'quality'), false, 'a page never edited and never published');
  assert.equal(differsFromLive({ version: 2, data: {} }, { number: 1, versions: { contact: 1 } }, 'contact'), true, 'an old release without recorded state falls back to versions');
});

test('where a file is used: the slot is named by the page, section and field the editor sees', async () => {
  const { locate } = await import('../lib/usage.mjs');
  const { schemas } = loadDefaults();
  const found = [];
  locate(schemas.quality.root, { scanner: { image: { assetId: 'asset_x' } } }, [], found);
  assert.equal(found.length, 1);
  assert.equal(found[0].assetId, 'asset_x');
  assert.match(found[0].field, /Scanner/);
  const list = [];
  locate(schemas.services.root, { items: [{ image: { assetId: 'asset_a' } }, { image: { assetId: 'asset_b' } }] }, [], list);
  assert.deepEqual(list.map((f) => f.assetId), ['asset_a', 'asset_b']);
  assert.notEqual(list[0].field, list[1].field, 'each list item is named separately');
});

test('a slot nobody changed counts as using the website file; a chosen file takes it over', async () => {
  const { locateDefaults } = await import('../lib/usage.mjs');
  const { defaults, schemas } = loadDefaults();
  const unchanged = [];
  locateDefaults(schemas.quality.root, defaults.quality, undefined, [], unchanged);
  assert.ok(unchanged.some((f) => f.source === defaults.quality.scanner.image.src && /Scanner/.test(f.field)));
  const changed = [];
  locateDefaults(schemas.quality.root, defaults.quality, { scanner: { image: { assetId: 'asset_x' } } }, [], changed);
  assert.ok(!changed.some((f) => f.source === defaults.quality.scanner.image.src), 'the chosen file replaces the default there');
  const list = [];
  locateDefaults(schemas.services.root, defaults.services, undefined, [], list);
  assert.ok(list.filter((f) => /Service picture/.test(f.field)).length >= 4, 'every card of a list is found');
});
