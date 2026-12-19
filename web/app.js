// Basant CMS admin. Plain ES modules, no build step. Every screen handles loading, empty, error and success states, and
// every failed call is shown with the server's own message.
import { api, describe, get, patch, post, put, del, setSignedOutHandler } from './lib/api.js';
import { createEditor } from './lib/fields.js';
import { check } from './lib/media-spec.js';
import { ACCEPT, uploadFile } from './lib/upload.js';
import { busy, bytes, clear, confirmBox, h, modal, toast, when } from './lib/ui.js';

const root = document.getElementById('app');
const drawRoot = () => { root.className = ''; root.removeAttribute('role'); return clear(root); };
const S = { user: null, health: null, entries: [], websiteOrigin: '', dirtyGuard: null };

/* ------------------------------------------------------------ theme switch */
const SVG = 'http://www.w3.org/2000/svg';
function icon(paths) { const s = document.createElementNS(SVG, 'svg'); s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('fill', 'none'); s.setAttribute('stroke', 'currentColor'); s.setAttribute('stroke-width', '2'); s.setAttribute('stroke-linecap', 'round'); s.setAttribute('aria-hidden', 'true'); s.innerHTML = paths; return s; }
const systemDark = () => window.matchMedia('(prefers-color-scheme: dark)').matches;
const currentTheme = () => document.documentElement.dataset.theme || (systemDark() ? 'dark' : 'light');
function themeSwitch() {
  const button = h('button', { class: 'theme', type: 'button', title: 'Switch between light and dark', 'aria-label': 'Dark theme' },
    icon('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
    icon('<path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z"/>'));
  const paint = () => { const mode = currentTheme(); button.dataset.mode = mode; button.setAttribute('role', 'switch'); button.setAttribute('aria-checked', String(mode === 'dark')); };
  button.onclick = () => { const next = currentTheme() === 'dark' ? 'light' : 'dark'; document.documentElement.dataset.theme = next; try { localStorage.setItem('basant-cms-theme', next); } catch { /* storage blocked: applies for this visit only */ } paint(); };
  paint();
  return button;
}

/* ---------------------------------------------------------- drawer (phones) */
// On screens under 900 px the section list is a drawer under the top bar. body.nav-open is the one piece of state: the CSS draws the
// drawer, the dimmed backdrop and the scroll lock from it, so it cannot get out of step with the page.
function setNav(open) {
  document.body.classList.toggle('nav-open', open);
  const toggle = document.querySelector('.bar__menu');
  if (toggle) { toggle.setAttribute('aria-expanded', String(open)); toggle.setAttribute('aria-label', open ? 'Close the menu' : 'Open the menu'); }
}
// registered once for the whole page (shell() runs again on every screen): Escape closes the drawer unless a dialog is on top of it
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !document.body.classList.contains('nav-open') || document.querySelector('.scrim')) return;
  setNav(false); document.querySelector('.bar__menu')?.focus();
});
// turning the phone sideways (or widening the window) to the desktop layout leaves no drawer to close, so reset it
window.matchMedia('(min-width: 900px)').addEventListener('change', (event) => { if (event.matches) setNav(false); });

/* ---------------------------------------------------------------- routing */
const routes = [
  [/^\/$/, () => dashboard], [/^\/e\/([a-z0-9-]+)$/, (m) => () => editor(m[1])],
  [/^\/assets$/, () => assetsScreen], [/^\/releases$/, () => releasesScreen],
];
export function go(path, { replace = false } = {}) {
  if (S.dirtyGuard && !S.dirtyGuard()) return false;
  S.dirtyGuard = null;
  history[replace ? 'replaceState' : 'pushState']({}, '', path);
  render();
  return true;
}
window.addEventListener('popstate', () => { if (S.dirtyGuard && !S.dirtyGuard()) { history.pushState({}, '', S.here); return; } S.dirtyGuard = null; render(); });
window.addEventListener('beforeunload', (event) => { if (S.dirtyGuard && S.dirtyGuard.dirty?.()) { event.preventDefault(); event.returnValue = ''; } });
const link = (path, label, props = {}) => h('a', { href: path, ...props, onclick: (e) => { if (e.metaKey || e.ctrlKey || e.shiftKey) return; e.preventDefault(); go(path); setNav(false); } }, label);

setSignedOutHandler(() => {
  if (location.pathname === '/login') return;
  S.user = null; S.dirtyGuard = null;
  sessionStorage.setItem('cms-return', location.pathname);
  history.replaceState({}, '', '/login'); render();
  toast('Your session ended. Sign in again to continue.', 'error');
});

/* ------------------------------------------------------------------- boot */
async function boot() {
  const me = await get('/auth/me');
  if (me.ok) { S.user = me.data.user; await refreshEntries(); }
  else if (me.error.code !== 'UNAUTHENTICATED') return fatal(me.error, boot);
  render();
  pollHealth();
  setInterval(pollHealth, 60000);
}
async function pollHealth() {
  const res = await get('/health');
  S.health = res.ok ? res.data : res.error?.code === 'NETWORK' ? { offline: true } : res.data ?? { db: 'down' };
  if (res.ok) S.websiteOrigin = res.data.websiteOrigin;
  const banner = document.getElementById('health');
  if (banner) banner.replaceWith(healthBanner());
}
async function refreshEntries() {
  const res = await get('/entries');
  if (res.ok) S.entries = res.data;
  const count = document.getElementById('pub-count');
  if (count) count.textContent = String(S.entries.filter((e) => e.unpublished).length);
  return res;
}
function fatal(error, retry) {
  drawRoot().append(h('div', { class: 'login' }, h('div', { class: 'login__card' }, h('h1', null, error.code === 'NETWORK' ? 'No connection' : 'The CMS cannot start'), h('p', null, error.message), h('div', { class: 'row' }, h('button', { class: 'btn btn--primary', type: 'button', onclick: retry }, 'Try again')))));
}

/* ----------------------------------------------------------------- shell */
function healthBanner() {
  const hl = S.health;
  const msgs = [];
  if (hl?.offline) msgs.push('You appear to be offline. Changes cannot be saved until the connection is back.');
  else if (hl) {
    if (hl.db && hl.db !== 'up') msgs.push('The database is not reachable. Saving and publishing are unavailable until it is back.');
    if (hl.cloudinary === 'missing') msgs.push('File storage is not configured, so uploads are disabled.');
    if (hl.deployHook === 'missing') msgs.push('No deploy webhook is configured: publishing will not rebuild the website by itself.');
  }
  return h('div', { id: 'health' }, msgs.map((m) => h('div', { class: `banner${hl?.offline || hl?.db !== 'up' ? ' banner--error' : ''}`, role: 'status' }, m)));
}

function shell(content, active) {
  const groups = {};
  for (const entry of S.entries) (groups[entry.group] ||= []).push(entry);
  const nav = h('nav', { class: 'nav', id: 'nav', 'aria-label': 'Sections' },
    h('p', { class: 'nav__who' }, 'Signed in as ', h('strong', null, S.user.username)),
    link('/', 'Overview', { 'aria-current': active === '/' ? 'page' : null }),
    Object.entries(groups).map(([group, entries]) => [h('h2', null, group), entries.map((e) => link(`/e/${e.key}`, [e.title, e.unpublished ? h('span', { class: 'dot', title: 'Not on the website yet. Open the page and choose What changed to see what is different.' }) : null], { 'aria-current': active === `/e/${e.key}` ? 'page' : null }))]),
    h('h2', null, 'Library'), link('/assets', 'Files', { 'aria-current': active === '/assets' ? 'page' : null }),
    h('h2', null, 'Website'), link('/releases', 'Publishing history', { 'aria-current': active === '/releases' ? 'page' : null }));
  const pending = S.entries.filter((e) => e.unpublished).length;
  // On a phone the bar keeps only what is needed: Menu, the logo mark, the theme switch, Sign out as an icon and Publish.
  // The labels with .bar__label are hidden by the CSS when there is no room; every control keeps its aria-label.
  const bar = h('header', { class: 'bar' },
    h('button', { class: 'btn btn--small bar__menu', type: 'button', 'aria-label': 'Open the menu', 'aria-controls': 'nav', 'aria-expanded': 'false', onclick: () => setNav(!document.body.classList.contains('nav-open')) },
      icon('<path d="M4 6h16M4 12h16M4 18h16"/>'), h('span', { class: 'bar__label' }, 'Menu')),
    link('/', [h('img', { src: '/logo-symbol.svg', alt: '' }), h('img', { src: '/logo-word.svg', alt: 'Basant' })], { class: 'bar__brand', 'aria-label': 'Basant CMS overview' }),
    h('span', { class: 'bar__title' }, 'Content'),
    h('span', { class: 'bar__spacer' }),
    themeSwitch(),
    h('span', { class: 'who' }, S.user.username),
    h('button', { class: 'btn btn--small bar__out', type: 'button', 'aria-label': 'Sign out', title: 'Sign out', onclick: signOut },
      icon('<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>'), h('span', { class: 'bar__label' }, 'Sign out')),
    h('button', { class: 'btn btn--small btn--primary bar__publish', type: 'button', onclick: openPublish }, 'Publish ', h('span', { id: 'pub-count' }, String(pending))));
  // taps outside the drawer land here and close it (it only exists on screen when the drawer is open)
  const backdrop = h('div', { class: 'nav-backdrop', 'aria-hidden': 'true', onclick: () => setNav(false) });
  return h('div', null, bar, healthBanner(), h('div', { class: 'layout' }, nav, h('main', { id: 'main' }, content)), backdrop);
}

async function signOut() {
  if (S.dirtyGuard && !S.dirtyGuard()) return;
  S.dirtyGuard = null;
  await post('/auth/logout');
  S.user = null; S.entries = [];
  history.replaceState({}, '', '/login'); render();
}

/* ------------------------------------------------------------------ render */
function render() {
  S.here = location.pathname + location.search;
  setNav(false);
  try {
    if (!S.user) return loginScreen();
    if (location.pathname === '/login') return go('/', { replace: true });
    const path = location.pathname;
    for (const [pattern, pick] of routes) {
      const m = pattern.exec(path);
      if (m) { const screen = pick(m); const view = h('div'); drawRoot().append(shell(view, path)); screen(view); window.scrollTo(0, 0); document.title = 'Basant CMS'; return; }
    }
    const view = h('div', null, h('h1', null, 'Page not found'), h('p', { class: 'lede' }, 'There is nothing at this address.'), h('p', null, link('/', 'Back to the overview')));
    drawRoot().append(shell(view, ''));
  } catch (error) {
    console.error(error);
    drawRoot().append(h('div', { class: 'login' }, h('div', { class: 'login__card' }, h('h1', null, 'Something went wrong'), h('p', null, 'This screen failed to draw. Reload the page; your saved work is safe.'), h('button', { class: 'btn btn--primary', type: 'button', onclick: () => location.reload() }, 'Reload'))));
  }
}

/* ------------------------------------------------------------------- login */
function loginScreen() {
  document.title = 'Sign in · Basant CMS';
  const error = h('div', { class: 'note note--error', role: 'alert', hidden: true });
  const user = h('input', { id: 'u', type: 'text', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', required: true });
  const pass = h('input', { id: 'p', type: 'password', autocomplete: 'current-password', required: true });
  const button = h('button', { class: 'btn btn--primary', type: 'submit' }, 'Sign in');
  let timer;
  const form = h('form', { class: 'fields', novalidate: true, onsubmit: async (event) => {
    event.preventDefault();
    error.hidden = true;
    if (!user.value.trim() || !pass.value) { error.hidden = false; error.textContent = 'Enter your username and password.'; return; }
    const res = await busy(button, () => post('/auth/login', { username: user.value, password: pass.value }));
    if (res.ok) {
      S.user = res.data.user; pass.value = '';
      await refreshEntries();
      const back = sessionStorage.getItem('cms-return'); sessionStorage.removeItem('cms-return');
      history.replaceState({}, '', back && back !== '/login' ? back : '/'); render(); pollHealth();
      return;
    }
    error.hidden = false;
    error.textContent = describe(res.error, res.requestId);
    if (res.error.code === 'RATE_LIMITED') {
      let left = res.error.details?.retryAfterSeconds ?? 60;
      button.disabled = true; clearInterval(timer);
      timer = setInterval(() => { left--; button.textContent = left > 0 ? `Try again in ${left}s` : 'Sign in'; if (left <= 0) { clearInterval(timer); button.disabled = false; } }, 1000);
    }
    pass.focus(); pass.select();
  } },
    h('div', { class: 'field' }, h('label', { for: 'u' }, 'Username'), user),
    h('div', { class: 'field' }, h('label', { for: 'p' }, 'Password'), pass),
    error, button);
  drawRoot().append(h('div', { class: 'login' }, h('div', { class: 'login__card' }, h('img', { src: '/logo-word.svg', alt: 'Basant' }), h('div', null, h('h1', null, 'Sign in'), h('p', { class: 'lede' }, 'Basant website content')), form, healthBanner())));
  user.focus();
}

/* --------------------------------------------------------------- dashboard */
function dashboard(view) {
  document.title = 'Overview · Basant CMS';
  const pending = S.entries.filter((e) => e.unpublished);
  view.append(h('div', { class: 'head' }, h('div', null, h('h1', null, 'Overview'), h('p', { class: 'lede' }, 'Pick what to edit. Nothing reaches the website until you publish.')), h('div', { class: 'actions' }, h('button', { class: 'btn', type: 'button', onclick: () => openExport({}) }, 'Export'), h('button', { class: 'btn btn--primary', type: 'button', onclick: openPublish }, pending.length ? `Publish ${pending.length} change${pending.length === 1 ? '' : 's'}` : 'Publish'))));
  if (!S.entries.length) { view.append(h('div', { class: 'empty' }, 'Nothing to edit yet. Reload the page to try again.')); return; }
  const grid = h('div', { class: 'fields' });
  for (const e of S.entries) {
    grid.append(h('div', { class: 'card', style: 'margin:0' }, h('div', { class: 'row row--between' }, h('h2', null, link(`/e/${e.key}`, e.title)), e.unpublished ? h('span', { class: 'pill pill--y' }, 'Unpublished') : e.edited ? h('span', { class: 'pill pill--ok' }, 'Published') : h('span', { class: 'pill pill--g' }, 'Site default')), h('p', { class: 'lede' }, e.description), h('p', { class: 'hint', style: 'margin-top:8px' }, e.updatedAt ? `Last saved ${when(e.updatedAt)} by ${e.updatedBy}` : 'Never edited: the website shows its built-in content.')));
  }
  view.append(grid);
}

/* ------------------------------------------------------------------ export */
// Plain links: the browser downloads the answer (the server sends it as an attachment), so nothing is held in memory here.
function openExport({ key, title }) {
  const q = key ? `entries=${encodeURIComponent(key)}&` : '';
  const what = key ? `“${title}”` : 'every page';
  const option = (label, text, href) => h('div', { class: 'card', style: 'margin:0' }, h('div', { class: 'row row--between' }, h('div', null, h('strong', null, label), h('p', { class: 'hint', style: 'margin-top:4px' }, text)), h('a', { class: 'btn btn--small btn--primary', href }, 'Download')));
  modal(key ? `Export: ${title}` : 'Export', h('div', { class: 'fields' },
    h('p', { class: 'hint' }, 'What you download is what the CMS shows now: your edits over the website’s own content, saved or not yet published.'),
    option('Content and media (.zip)', `The text and settings of ${what} in content.json, with an index, and every picture and film it shows in its original format. Large films make this download take a while.`, `/api/v1/export?${q}media=1`),
    option('Content only (.json)', `The same content.json for ${what}, without the picture and film files.`, `/api/v1/export?${q}media=0`),
    key ? null : option('All files in the library (.zip)', 'Every uploaded photo and video in its original format, with an index of descriptions and sizes.', '/api/v1/export/files')));
}

/* ------------------------------------------------------------------ editor */
async function editor(key) {
  const view = document.getElementById('main');
  const skeleton = () => clear(view).append(h('div', { class: 'skeleton', style: 'height:34px;width:40%' }), h('div', { class: 'skeleton', style: 'height:16px;width:70%' }), h('div', { class: 'skeleton', style: 'height:260px;margin-top:16px' }));
  skeleton();
  const res = await get(`/entries/${key}`);
  if (!document.getElementById('main') || location.pathname !== `/e/${key}`) return;
  if (!res.ok) {
    clear(view).append(h('div', { class: 'note note--error', role: 'alert' }, res.error.code === 'NOT_FOUND' ? 'There is no such page to edit.' : describe(res.error, res.requestId)), h('div', { class: 'row' }, h('button', { class: 'btn', type: 'button', onclick: () => editor(key) }, 'Try again'), link('/', 'Back to the overview')));
    return;
  }
  const data = res.data;
  document.title = `${data.schema.title} · Basant CMS`;
  let version = data.version;
  const ed = createEditor({ schema: data.schema, defaults: data.defaults, value: data.value, sections: data.sections, assetRefs: data.assetRefs, websiteOrigin: S.websiteOrigin, pickAsset });
  const summary = h('div', { class: 'note note--error', role: 'alert', tabindex: '-1', hidden: true });
  const conflict = h('div', { class: 'note note--warn', role: 'alert', hidden: true });
  const status = h('span', { class: 'hint', role: 'status' }, data.updatedAt ? `Last saved ${when(data.updatedAt)} by ${data.updatedBy}` : 'Not edited yet: showing the website\'s built-in content.');
  const saveBtn = h('button', { class: 'btn btn--primary', type: 'button' }, 'Save changes');
  const revertBtn = h('button', { class: 'btn', type: 'button', onclick: async () => { if (!ed.isDirty() || await confirmBox('Discard your changes?', 'Everything you changed since the last save will be lost.', { confirm: 'Discard', danger: true })) { S.dirtyGuard = null; editor(key); } } }, 'Discard changes');
  const resetAll = h('button', { class: 'btn btn--link', type: 'button', onclick: async () => {
    if (!(await confirmBox('Reset this page to the website defaults?', 'All edits on this page are removed. This is saved right away, and the website changes once you publish.', { confirm: 'Reset to defaults', danger: true }))) return;
    const r = await post(`/entries/${key}/reset`);
    if (!r.ok) return toast(describe(r.error, r.requestId), 'error');
    S.dirtyGuard = null; toast('Reset to the website defaults.'); await refreshEntries(); editor(key);
  } }, 'Reset the whole page to defaults');

  const exportBtn = h('button', { class: 'btn', type: 'button', onclick: () => openExport({ key, title: data.schema.title }) }, 'Export');
  const changesBtn = h('button', { class: 'btn', type: 'button', onclick: () => openChanges(key, data.schema.title) }, 'What changed');
  const historyBtn = h('button', { class: 'btn', type: 'button', onclick: () => openHistory(key, data.schema.title, { dirty: ed.isDirty, onRestored: () => { S.dirtyGuard = null; refreshEntries().then(() => editor(key)); } }) }, 'History');

  const guard = () => !ed.isDirty() || window.confirm('You have unsaved changes on this page. Leave without saving?');
  guard.dirty = ed.isDirty;
  S.dirtyGuard = guard;

  async function save() {
    summary.hidden = true; conflict.hidden = true;
    const res2 = await busy(saveBtn, () => put(`/entries/${key}`, { version, ...ed.payload() }));
    if (res2.ok) {
      version = res2.data.version; ed.setErrors({}); ed.markSaved();
      status.textContent = `Saved ${when(res2.data.updatedAt)}. Publish to put it on the website.`;
      toast('Saved. Publish to put the change on the website.');
      refreshEntries().then(() => { const nav = document.querySelector('.nav'); if (nav) { /* refresh the unpublished dots */ const fresh = shell(h('div'), location.pathname).querySelector('.nav'); nav.replaceWith(fresh); } });
      return;
    }
    const error = res2.error;
    if (error.code === 'VALIDATION_FAILED') {
      const unplaced = ed.setErrors(error.fields || {});
      const lines = Object.entries(error.fields || {});
      clear(summary).append(h('strong', null, error.message), h('ul', null, lines.map(([p, m]) => h('li', null, h('button', { class: 'btn btn--link', type: 'button', onclick: () => ed.focus(p) }, p || 'This page'), `: ${m}`))), unplaced.length ? h('p', null, 'Some of these could not be placed on a field, so check the list above.') : null);
      summary.hidden = false; summary.focus(); window.scrollTo({ top: summary.getBoundingClientRect().top + window.scrollY - 90, behavior: 'smooth' });
      const first = lines.find(([p]) => p); if (first) setTimeout(() => ed.focus(first[0]), 350);
      return;
    }
    if (error.code === 'CONFLICT') {
      clear(conflict).append(h('strong', null, 'This page changed while you were editing.'), h('p', null, error.message), h('div', { class: 'row' },
        h('button', { class: 'btn btn--small', type: 'button', onclick: async () => { try { await navigator.clipboard.writeText(JSON.stringify(ed.payload().value, null, 2)); toast('Your edits were copied as JSON.'); } catch { toast('Copying is blocked by the browser.', 'error'); } } }, 'Copy my edits'),
        h('button', { class: 'btn btn--small btn--primary', type: 'button', onclick: () => { S.dirtyGuard = null; editor(key); } }, 'Reload and lose my edits')));
      conflict.hidden = false; conflict.scrollIntoView({ block: 'center' });
      return;
    }
    toast(describe(error, res2.requestId), 'error');
    summary.hidden = false; clear(summary).append(describe(error, res2.requestId));
  }
  saveBtn.onclick = save;
  const keySave = (event) => { if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') { event.preventDefault(); if (document.getElementById('main') && location.pathname === `/e/${key}` && !saveBtn.disabled) save(); } };
  document.addEventListener('keydown', keySave);
  const stop = new MutationObserver(() => { if (!document.body.contains(summary)) { document.removeEventListener('keydown', keySave); stop.disconnect(); } });
  stop.observe(document.body, { childList: true, subtree: true });

  clear(view).append(
    h('div', { class: 'crumb' }, link('/', 'Overview'), ' / ', data.schema.group),
    h('div', { class: 'head' }, h('div', null, h('h1', null, data.schema.title), data.schema.description ? h('p', { class: 'lede' }, data.schema.description) : null), h('div', { class: 'actions' }, exportBtn, changesBtn, historyBtn, resetAll)),
    summary, conflict, ed.el,
    h('div', { class: 'savebar' }, status, h('div', { class: 'row' }, revertBtn, saveBtn)));
}

/* ------------------------------------------------------- history and rollback */
const partLabel = (part) => (part === 'list' ? 'Items' : part === 'sections' ? 'Section switches' : part.replace(/[-_]/g, ' ').replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase()));

/* ------------------------------------------------------------ what changed */
const ITEM_CHANGE = { added: 'Added', removed: 'Removed', hidden: 'Hidden on the website', shown: 'Shown again on the website' };

/** One side of a change: text, a picture or film, or "the site default". */
function changeSide(change, side, assets) {
  const v = change[side];
  if (change.kind === 'media') {
    if (!v) return h('div', { class: 'chg__side chg__side--none' }, 'The site default picture');
    const a = assets[v.assetId];
    if (!a) return h('div', { class: 'chg__side chg__side--none' }, 'A file that is no longer in the library');
    const crop = v.crop ? ' · cropped' : '';
    const trim = v.trim ? ` · ${v.trim.start.toFixed(1)} s to ${v.trim.end.toFixed(1)} s` : '';
    return h('div', { class: 'chg__side' }, h('img', { class: 'chg__thumb', src: a.thumb, alt: a.alt || a.name, loading: 'lazy' }), h('div', { class: 'hint' }, `${a.name}${a.width ? ` · ${a.width}×${a.height}` : ''}${crop}${trim}`));
  }
  return h('div', { class: v ? 'chg__side' : 'chg__side chg__side--none' }, v || '(empty)');
}

/** What changed on a page: against what is live, or (with a version) what one history entry changed. */
async function openChanges(key, title, { version } = {}) {
  const body = h('div', null, h('div', { class: 'skeleton', style: 'height:140px' }));
  modal(version ? `What changed in version ${version}: ${title}` : `What changed: ${title}`, body, { wide: true });
  const res = await get(version ? `/entries/${key}/history/${version}/changes` : `/entries/${key}/changes`);
  if (!document.body.contains(body)) return;
  if (!res.ok) { clear(body).append(h('div', { class: 'note note--error', role: 'alert' }, describe(res.error, res.requestId))); return; }
  const { changes, assets, baselineLabel, note } = res.data;
  const intro = h('p', { class: 'hint' }, version ? `Compared with ${baselineLabel}.` : `Saved changes compared with ${baselineLabel}. Anything you have typed but not saved is not included.`);
  if (note) return void clear(body).append(intro, h('p', null, note));
  if (!changes.length) return void clear(body).append(intro, h('p', null, version ? 'This entry did not change any content.' : 'No differences: this page is the same as what is live.'));
  clear(body).append(intro, h('p', null, h('strong', null, `${changes.length} change${changes.length === 1 ? '' : 's'}`)), ...changes.map((c) => h('div', { class: 'chg' },
    h('div', { class: 'chg__path' }, c.path.join(' › ')),
    c.kind === 'item'
      ? h('span', { class: `pill${c.change === 'removed' || c.change === 'hidden' ? '' : ' pill--y'}` }, ITEM_CHANGE[c.change])
      : h('div', { class: 'chg__cols' }, h('div', null, h('div', { class: 'chg__tag' }, version ? 'Before this entry' : 'Live now'), changeSide(c, 'before', assets)), h('div', null, h('div', { class: 'chg__tag' }, version ? 'After this entry' : 'Saved draft'), changeSide(c, 'after', assets))))));
}

const actionText = (r) => (r.action === 'reset' ? 'Reset to the website defaults' : r.action === 'restore' ? (r.note || 'Restored an earlier version') : (r.note || 'Saved'));

/** Every earlier version of one page, with a button to put it back. */
async function openHistory(key, title, { dirty, onRestored }) {
  const body = h('div', null, h('div', { class: 'skeleton', style: 'height:140px' }));
  const dlg = modal(`History: ${title}`, body, { wide: true });
  const load = async () => {
    clear(body).append(h('div', { class: 'skeleton', style: 'height:140px' }));
    const res = await get(`/entries/${key}/history`);
    if (!document.body.contains(body)) return;
    if (!res.ok) { clear(body).append(h('div', { class: 'note note--error', role: 'alert' }, describe(res.error, res.requestId), ' ', h('button', { class: 'btn btn--link', type: 'button', onclick: load }, 'Try again'))); return; }
    if (!res.data.length) { clear(body).append(h('div', { class: 'empty' }, 'No changes have been saved on this page yet. Each save, reset and restore will be listed here.')); return; }
    const restore = async (r, button) => {
      const unsaved = dirty?.();
      if (!(await confirmBox(`Restore the version from ${when(r.at)}?`, `${title} goes back to how it was then. The version it replaces stays in this history, so you can undo this. It is saved right away; publish to put it on the website.${unsaved ? ' You have unsaved changes on this page, and they will be lost.' : ''}`, { confirm: 'Restore this version' }))) return;
      const out = await busy(button, () => post(`/entries/${key}/history/${r.version}/restore`));
      if (!out.ok) { toast(describe(out.error, out.requestId), 'error'); if (out.error.fields) clear(body).prepend(h('div', { class: 'note note--error', role: 'alert' }, out.error.message, h('ul', null, Object.entries(out.error.fields).map(([p, m]) => h('li', null, `${p}: ${m}`))))); return; }
      dlg.close();
      toast(out.data.dropped ? `Restored. ${out.data.dropped} picture${out.data.dropped === 1 ? ' was' : 's were'} deleted from the library since, so the site default is used there.` : 'Restored. Publish to put it on the website.');
      onRestored?.();
    };
    clear(body).append(h('p', { class: 'hint' }, `The last ${res.data.length} changes to this page, newest first.`), h('div', { style: 'overflow-x:auto' }, h('table', { class: 't t--stack' },
      h('thead', null, h('tr', null, ['When', 'By', 'What changed', ''].map((c) => h('th', null, c)))),
      h('tbody', null, res.data.map((r) => h('tr', null,
        h('td', null, when(r.at), r.current ? h('div', null, h('span', { class: 'pill pill--y' }, 'Current')) : null),
        h('td', null, r.by),
        h('td', null, h('strong', null, actionText(r)), r.changed.length ? h('div', { class: 'hint' }, r.changed.map(partLabel).join(', ')) : null),
        h('td', null, h('div', { class: 'row' }, h('button', { class: 'btn btn--small', type: 'button', onclick: () => openChanges(key, title, { version: r.version }) }, 'Details'), r.current ? null : h('button', { class: 'btn btn--small', type: 'button', onclick: (e) => restore(r, e.currentTarget) }, 'Restore')))))))));
  };
  load();
}

/** Put the pages back to an earlier release: as drafts to review, or straight away as a rollback of the live site. */
async function openRestoreRelease(release, { onDone }) {
  const body = h('div', { class: 'fields' }, h('div', { class: 'skeleton', style: 'height:90px' }));
  const dlg = modal(`Restore release #${release.number}`, body);
  const res = await post(`/releases/${release.id}/restore`, { dryRun: true });
  if (!document.body.contains(body)) return;
  if (!res.ok) { clear(body).append(h('div', { class: 'note note--error', role: 'alert' }, describe(res.error, res.requestId))); return; }
  const changes = res.data.changes;
  if (!changes.length) { clear(body).append(h('p', null, `Every page already matches release #${release.number}. There is nothing to restore.`)); return; }
  const asDrafts = h('input', { type: 'radio', name: 'restore-mode', checked: true });
  const live = h('input', { type: 'radio', name: 'restore-mode' });
  const go = h('button', { class: 'btn btn--primary', type: 'button' }, 'Restore as drafts');
  const out = h('div');
  const update = () => { go.textContent = live.checked ? 'Roll back the website now' : 'Restore as drafts'; };
  asDrafts.onchange = update; live.onchange = update;
  clear(body).append(
    h('p', null, `${changes.length} page${changes.length === 1 ? ' goes' : 's go'} back to how ${changes.length === 1 ? 'it was' : 'they were'} in release #${release.number}:`),
    h('ul', null, changes.map((c) => h('li', null, c.title))),
    h('label', { class: 'switch' }, asDrafts, h('span', null, h('strong', null, 'Restore as drafts. '), 'Review them, then publish when you are happy. The website does not change yet.')),
    h('label', { class: 'switch' }, live, h('span', null, h('strong', null, 'Roll back the website now. '), 'Restores the pages and publishes straight away as a new release, then rebuilds the website.')),
    h('p', { class: 'hint' }, 'Nothing is lost: what each page has now stays in that page\'s History, and this release stays in the list.'),
    out, h('div', { class: 'row' }, go));
  go.onclick = async () => {
    clear(out);
    const r = await busy(go, () => post(`/releases/${release.id}/restore`, { publish: live.checked }));
    if (!r.ok) {
      const f = r.error.fields ? Object.entries(r.error.fields) : [];
      out.append(h('div', { class: 'note note--error', role: 'alert' }, describe(r.error, r.requestId), f.length ? h('ul', null, f.map(([p, m]) => h('li', null, `${p}: ${m}`))) : null));
      return;
    }
    const t = r.data.published ? deployText(r.data.published.deploy) : null;
    out.append(h('div', { class: `note note--${t ? t.kind : 'ok'}`, role: 'status' }, h('strong', null, r.data.published ? `Rolled back: release #${r.data.published.number} is published. ` : 'Restored as drafts. '), t ? t.text : 'Review each page, then publish.',
      r.data.dropped ? h('p', null, `${r.data.dropped} picture${r.data.dropped === 1 ? ' was' : 's were'} deleted from the library since, so the site default is used there.`) : null));
    go.hidden = true; asDrafts.disabled = true; live.disabled = true;
    toast(r.data.published ? `Rolled back. Release #${r.data.published.number} published.` : 'Restored as drafts.');
    await refreshEntries();
    onDone?.();
  };
}

/* ----------------------------------------------------------- asset picking */
export function pickAsset(type, currentId, slot) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (asset) => { if (!done) { done = true; dlg.close(); resolve(asset); } };
    const dlg = modal(type === 'video' ? 'Choose a video' : 'Choose an image', libraryPanel({ type, currentId, slot, onPick: finish }), { wide: true, onClose: () => { if (!done) { done = true; resolve(null); } } });
  });
}

function libraryPanel({ type, currentId, onPick, slot }) {
  const state = { type: type || '', q: '', before: null, cloudinary: true, items: [] };
  const grid = h('div', { class: 'library' });
  const status = h('div', { role: 'status' });
  // choosing a file for a field picks one; on the Files screen any number can be selected for a bulk action
  const selected = new Map();
  const selectable = !onPick;
  const bulk = h('div', { class: 'bulk', role: 'region', 'aria-label': 'Selected files', hidden: true });
  const more = h('button', { class: 'btn', type: 'button', hidden: true, onclick: () => load(false) }, 'Load more');
  const note = h('div', { class: 'note note--warn', hidden: true });
  const search = h('input', { type: 'search', placeholder: 'Search by file name', 'aria-label': 'Search files', oninput: () => { clearTimeout(search.t); search.t = setTimeout(() => { state.q = search.value; load(true); }, 250); } });
  const typeSel = type ? null : h('select', { 'aria-label': 'File type', onchange: (e) => { state.type = e.target.value; load(true); } }, h('option', { value: '' }, 'All files'), h('option', { value: 'image' }, 'Images'), h('option', { value: 'video' }, 'Videos'));

  async function load(reset) {
    if (reset) { state.before = null; state.items = []; clear(grid); }
    clear(status).append(h('div', { class: 'skeleton', style: 'height:80px' }));
    const qs = new URLSearchParams({ ...(state.type ? { type: state.type } : {}), ...(state.q ? { q: state.q } : {}), ...(state.before ? { before: state.before } : {}) });
    const res = await get(`/assets?${qs}`);
    clear(status);
    if (!res.ok) { status.append(h('div', { class: 'note note--error', role: 'alert' }, describe(res.error, res.requestId), ' ', h('button', { class: 'btn btn--link', type: 'button', onclick: () => load(reset) }, 'Try again'))); return; }
    state.cloudinary = res.meta?.cloudinary !== false; state.before = res.meta?.cursor || null;
    note.hidden = state.cloudinary; note.textContent = state.cloudinary ? '' : 'File storage is not configured on the server, so new files cannot be uploaded. Files already in the library are still listed.';
    drop.hidden = !state.cloudinary || Boolean(slot); // choosing for a slot: new files go through that slot's own Upload button, which crops them first
    state.items.push(...res.data);
    for (const a of res.data) grid.append(card(a, a.id === currentId));
    more.hidden = !state.before;
    if (!state.items.length) status.append(h('div', { class: 'empty' }, state.q ? 'No files match that search.' : 'No files yet. Upload one above.'));
  }
  const card = (a, chosen) => assetCard(a, { chosen, onPick, slot, onChange: () => load(true), selection: selectable ? { has: (id) => selected.has(id), toggle: (asset, on) => { if (on) selected.set(asset.id, asset); else selected.delete(asset.id); renderBulk(); } } : null });
  function renderBulk() {
    bulk.hidden = !selected.size;
    grid.classList.toggle('library--selecting', selected.size > 0);
    if (!selected.size) return;
    const items = [...selected.values()];
    const downloadAll = h('button', { class: 'btn btn--small', type: 'button', onclick: () => downloadMany(items) }, 'Download');
    const deleteAll = h('button', { class: 'btn btn--small btn--danger', type: 'button', onclick: () => deleteMany(items, { after: (gone) => { for (const id of gone) selected.delete(id); renderBulk(); load(true); }, busyButton: deleteAll }) }, 'Delete');
    const all = state.items.length > 0 && state.items.every((a) => selected.has(a.id));
    clear(bulk).append(h('strong', null, `${selected.size} selected`),
      h('button', { class: 'btn btn--small', type: 'button', onclick: () => { for (const a of state.items) { if (all) selected.delete(a.id); else selected.set(a.id, a); } for (const box of grid.querySelectorAll('.asset__check input')) box.checked = !all; renderBulk(); } }, all ? 'Unselect shown' : 'Select all shown'),
      h('button', { class: 'btn btn--small', type: 'button', onclick: () => { selected.clear(); for (const box of grid.querySelectorAll('.asset__check input')) box.checked = false; renderBulk(); } }, 'Clear'),
      downloadAll, deleteAll);
  }
  const drop = uploader((asset) => { state.items.unshift(asset); clear(status); grid.prepend(card(asset, false)); });
  const slotNote = slot ? h('p', { class: 'hint' }, 'To add a new file, close this and use "Upload new" on the field: it shows the frame and crops the file before anything is uploaded. Files below are checked against this spot.') : null;
  const panel = h('div', { class: 'fields' }, note, slotNote, drop, h('div', { class: 'row' }, h('div', { style: 'flex:1;min-width:200px' }, search), typeSel), bulk, status, grid, h('div', { class: 'row' }, more));
  load(true);
  return panel;
}

function assetCard(a, { chosen, onPick, onChange, slot, selection }) {
  // when choosing for a slot: will this file look sharp in that spot?
  const fit = slot && a.width && a.height ? check(slot, { width: a.width, height: a.height }, null) : null;
  const thumb = h('div', { class: 'asset__thumb' }, a.thumb ? h('img', { src: a.thumb, alt: a.alt || '', loading: 'lazy' }) : null);
  const name = a.publicId.split('/').pop();
  const body = [thumb, h('div', { class: 'asset__meta' }, h('strong', null, name), h('span', null, `${a.resourceType === 'video' ? 'Video' : 'Image'}${a.width ? ` · ${a.width}×${a.height}` : ''} · ${bytes(a.bytes)}`))];
  if (a.usage) body.push(h('div', { class: 'asset__meta asset__meta--tight' }, usageBadge(a)));
  if (fit && fit.level !== 'ok') body.push(h('div', { class: 'asset__meta' }, h('span', { class: `fit fit--${fit.level}` }, fit.level === 'blocked' ? 'Too small for this spot' : 'A little small for this spot')));
  const card = h('div', { class: `asset${chosen ? ' asset--chosen' : ''}${fit?.level === 'blocked' ? ' asset--blocked' : ''}` });
  if (onPick) card.append(h('button', { class: 'pick', type: 'button', 'aria-label': `Use ${name}`, onclick: () => (fit?.level === 'blocked' ? toast(fit.message, 'error') : onPick(a)) }, body));
  else card.append(...body);
  card.classList.add('asset--actions');
  if (selection) {
    const box = h('input', { type: 'checkbox', checked: selection.has(a.id), 'aria-label': `Select ${name}`, onchange: () => { selection.toggle(a, box.checked); card.classList.toggle('asset--selected', box.checked); } });
    card.classList.toggle('asset--selected', box.checked);
    card.append(h('label', { class: 'asset__check', title: 'Select' }, box));
  }
  card.append(kebab(`Actions for ${name}`, [
    { label: 'Where it is used', run: () => showUsage(a) },
    { label: a.alt ? 'Edit description' : 'Add description', run: () => editAlt(a, onChange) },
    { label: 'Download original', href: `/api/v1/assets/${a.id}/download` },
    { label: 'Delete', danger: true, run: () => removeAsset(a, onChange) },
  ]));
  return card;
}
/** "In use" / "Not on any page" for a library card, from the counts the list sends. */
function usageBadge(a) {
  const u = a.usage || { draft: 0, published: 0, history: 0, default: 0 };
  const on = u.draft + u.published;
  const text = on ? (u.published ? 'Live on the site' : 'Chosen on a page, not live yet') : u.default ? `Website default, ${u.default} place${u.default === 1 ? '' : 's'}` : u.history ? 'Only in page history' : 'Not on any page';
  return h('button', { class: `usage usage--${on ? (u.published ? 'live' : 'draft') : u.default ? 'live' : u.history ? 'history' : 'none'}`, type: 'button', title: 'See where this file is used', onclick: (e) => { e.stopPropagation(); showUsage(a); } }, text);
}
const openLink = (key, dlg) => { const a = link(`/e/${key}`, 'Open page', { class: 'btn btn--small' }); a.addEventListener('click', () => dlg.close()); return a; };
/** Where a file is used, each with a link to open that page. */
async function showUsage(a) {
  const name = a.publicId.split('/').pop();
  const body = h('div', { class: 'fields' }, h('div', { class: 'skeleton', style: 'height:80px' }));
  const dlg = modal(`Where it is used: ${name}`, body, { wide: true });
  const res = await get(`/assets/${a.id}/usages`);
  if (!document.body.contains(body)) return;
  if (!res.ok) { clear(body).append(h('div', { class: 'note note--error', role: 'alert' }, describe(res.error, res.requestId))); return; }
  const rows = res.data;
  const footnote = h('p', { class: 'hint' }, '"Website default" means the page shows this picture because nothing else is chosen there. Choose another file on that page to replace it; this copy stays in the library. Deleting a file that is only in page history means that history entry can no longer bring the picture back.');
  if (!rows.length) { clear(body).append(h('p', null, 'This file is not chosen on any page and is not in any page history.'), footnote); return; }
  const byKey = new Map();
  for (const r of rows) { const list = byKey.get(r.key) ?? []; list.push(r); byKey.set(r.key, list); }
  clear(body).append(...[...byKey.entries()].map(([key, list]) => h('div', { class: 'chg' },
    h('div', { class: 'row row--between' }, h('strong', null, list[0].title), openLink(key, dlg)),
    h('ul', { class: 'usage__list' }, list.map((r) => h('li', null, h('span', { class: `pill${r.kind === 'published' || r.kind === 'default' ? ' pill--ok' : r.kind === 'draft' ? ' pill--y' : ' pill--g'}` }, r.kind === 'history' ? `History v${r.version}` : r.kind === 'published' ? `Live (release ${r.version})` : r.kind === 'default' ? 'Website default' : 'Chosen'), ' ', r.field || 'Whole page'))))), footnote);
}

/* A vertical three-dot button with a small menu. One menu is open at a time; Escape, a click elsewhere or choosing an item closes it. */
let openMenu = null;
function closeMenu() {
  if (!openMenu) return;
  openMenu.menu.hidden = true; openMenu.btn.setAttribute('aria-expanded', 'false'); openMenu.wrap.closest('.asset')?.classList.remove('asset--menu');
  openMenu = null;
}
document.addEventListener('click', (e) => { if (openMenu && !openMenu.wrap.contains(e.target)) closeMenu(); });
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && openMenu) { const { btn } = openMenu; closeMenu(); btn.focus(); e.stopPropagation(); }
}, true);
function kebab(label, items) {
  const menu = h('div', { class: 'menu', role: 'menu', hidden: true });
  const btn = h('button', { class: 'kebab', type: 'button', 'aria-label': label, 'aria-haspopup': 'menu', 'aria-expanded': 'false', onclick: (e) => {
    e.stopPropagation();
    const wasOpen = openMenu?.menu === menu;
    closeMenu();
    if (wasOpen) return;
    menu.hidden = false; btn.setAttribute('aria-expanded', 'true'); wrap.closest('.asset')?.classList.add('asset--menu');
    openMenu = { menu, btn, wrap };
    // a card at the edge of the screen: slide the menu back inside it
    menu.style.right = '0px';
    const box = menu.getBoundingClientRect();
    if (box.left < 8) menu.style.right = `${box.left - 8}px`;
    else if (box.right > window.innerWidth - 8) menu.style.right = `${box.right - window.innerWidth + 8}px`;
    menu.querySelector('[role=menuitem]').focus();
  } }, h('span', { class: 'kebab__dots', 'aria-hidden': 'true' }));
  const wrap = h('div', { class: 'kebab-wrap' }, btn, menu);
  for (const item of items) {
    const cls = `menu__item${item.danger ? ' menu__item--danger' : ''}`;
    menu.append(item.href
      ? h('a', { class: cls, role: 'menuitem', href: item.href, onclick: () => closeMenu() }, item.label)
      : h('button', { class: cls, type: 'button', role: 'menuitem', onclick: () => { closeMenu(); item.run(); } }, item.label));
  }
  menu.addEventListener('keydown', (e) => {
    const entries = [...menu.querySelectorAll('[role=menuitem]')]; const at = entries.indexOf(document.activeElement);
    if (e.key === 'ArrowDown') { e.preventDefault(); entries[(at + 1) % entries.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); entries[(at - 1 + entries.length) % entries.length].focus(); }
    else if (e.key === 'Tab') closeMenu();
  });
  return wrap;
}

/** Download several originals: one file after another, so the browser treats them as one allowed batch. */
async function downloadMany(items) {
  toast(`Downloading ${items.length} file${items.length === 1 ? '' : 's'}. If your browser asks to allow multiple downloads, choose Allow.`);
  for (const a of items) {
    const link = h('a', { href: `/api/v1/assets/${a.id}/download`, download: '' });
    document.body.append(link); link.click(); link.remove();
    await new Promise((r) => setTimeout(r, 450));
  }
}
/** Delete several files. A file that is still on a page is kept and reported, the rest are deleted. */
async function deleteMany(items, { after, busyButton }) {
  // look first: a file in use is never offered for deletion
  const checked = await Promise.all(items.map(async (a) => { const r = await get(`/assets/${a.id}/usages`); return { a, usages: r.ok ? blockingPlaces(r.data) : [] }; }));
  const blocked = checked.filter((c) => c.usages.length);
  items = checked.filter((c) => !c.usages.length).map((c) => c.a);
  if (!items.length) { showInUse(blocked); return; }
  const list = h('ul', { class: 'bulk__list' }, items.slice(0, 8).map((a) => h('li', null, a.publicId.split('/').pop())), items.length > 8 ? h('li', null, `and ${items.length - 8} more`) : null);
  const keptNote = blocked.length ? h('div', { class: 'note note--warn' }, h('strong', null, `${blocked.length} selected file${blocked.length === 1 ? ' is' : 's are'} in use and will be kept:`), h('ul', { class: 'bulk__list' }, blocked.map(({ a, usages }) => h('li', null, `${a.publicId.split('/').pop()}: replace it in ${[...new Set(usages.map((u) => `${u.title}${u.field ? ` (${u.field})` : ''}`))].join('; ')}`)))) : null;
  const ok = await confirmBox(`Delete ${items.length} file${items.length === 1 ? '' : 's'}?`, 'They are removed from the library and from file storage. This cannot be undone.', { confirm: `Delete ${items.length}`, danger: true, extra: h('div', null, list, keptNote) });
  if (!ok) return;
  const gone = []; const kept = []; const failed = [];
  await busy(busyButton, async () => {
    for (const a of items) {
      const r = await del(`/assets/${a.id}`);
      if (r.ok) gone.push(a.id);
      else if (r.error.code === 'ASSET_IN_USE') kept.push({ a, usages: r.error.details?.usages || [] });
      else failed.push({ a, message: describe(r.error, r.requestId) });
    }
    return { ok: true };
  });
  if (gone.length) toast(`${gone.length} file${gone.length === 1 ? '' : 's'} deleted.`);
  if (kept.length || failed.length) {
    modal('Some files were not deleted', h('div', { class: 'fields' },
      kept.length ? h('div', null, h('p', null, h('strong', null, 'Still in use, so kept:')), h('ul', null, kept.map(({ a, usages }) => h('li', null, `${a.publicId.split('/').pop()}: ${usages.map((u) => `${u.title}${u.field ? ` (${u.field})` : ''}`).join('; ') || 'in use'}`)))) : null,
      failed.length ? h('div', null, h('p', null, h('strong', null, 'Could not be deleted:')), h('ul', null, failed.map(({ a, message }) => h('li', null, `${a.publicId.split('/').pop()}: ${message}`)))) : null));
  }
  after(gone);
}
async function editAlt(a, done) {
  const input = h('input', { type: 'text', value: a.alt || '', maxlength: 200, 'aria-label': 'Description for screen readers', autocomplete: 'off' });
  const err = h('div', { class: 'error', role: 'alert', hidden: true });
  const save = h('button', { class: 'btn btn--primary', type: 'button' }, 'Save');
  const dlg = modal('Describe this file', h('div', { class: 'fields' }, h('p', { class: 'hint' }, 'A short sentence for people who cannot see the picture. It becomes the alt text on the website.'), input, err, h('div', { class: 'row' }, save)));
  save.onclick = async () => { err.hidden = true; const r = await busy(save, () => patch(`/assets/${a.id}`, { alt: input.value })); if (r.ok) { dlg.close(); toast('Description saved.'); done(); } else { err.hidden = false; err.textContent = r.error.fields?.alt || describe(r.error, r.requestId); } };
}
/** The places that block deleting a file: chosen on a page, or live on the site. */
const blockingPlaces = (usages) => usages.filter((u) => u.kind === 'draft' || u.kind === 'published');
/** "Cannot delete while in use": every page and field to replace it in, each with a link to that page. */
function showInUse(items) {
  const body = h('div', { class: 'fields' }, h('p', null, items.length === 1 ? 'This file cannot be deleted while it is in use. Replace it in these places first, publish, then delete it:' : `These ${items.length} files cannot be deleted while they are in use. Replace each in the places listed, publish, then delete them:`));
  const dlg = modal('This file is in use', body, { wide: true });
  for (const { a, usages } of items) {
    const byKey = new Map();
    for (const u of usages) { const list = byKey.get(u.key ?? u.title) ?? []; list.push(u); byKey.set(u.key ?? u.title, list); }
    body.append(h('div', { class: 'chg' }, h('div', { class: 'chg__path' }, a.publicId.split('/').pop()),
      ...[...byKey.values()].map((list) => h('div', { class: 'usage__page' },
        h('div', { class: 'row row--between' }, h('strong', null, list[0].title), list[0].key ? openLink(list[0].key, dlg) : null),
        h('ul', { class: 'usage__list' }, list.map((u) => h('li', null, h('span', { class: `pill${u.kind === 'published' ? ' pill--ok' : ' pill--y'}` }, u.kind === 'published' ? 'Live' : 'Chosen'), ' ', u.field || 'The whole page')))))));
  }
}
async function removeAsset(a, done) {
  const name = a.publicId.split('/').pop();
  const found = await get(`/assets/${a.id}/usages`);
  const usages = found.ok ? found.data : [];
  if (blockingPlaces(usages).length) { showInUse([{ a, usages: blockingPlaces(usages) }]); return; }
  const notes = [];
  if (usages.some((u) => u.kind === 'history')) notes.push('It is also kept in page history, so those history entries can no longer bring the picture back.');
  if (usages.some((u) => u.kind === 'default')) notes.push('The website keeps showing its own built-in copy where it uses this picture; only the library copy goes.');
  if (!(await confirmBox('Delete this file?', `${name} will be removed from the library and from file storage. This cannot be undone.`, { confirm: 'Delete', danger: true, extra: notes.length ? h('p', { class: 'hint' }, notes.join(' ')) : null }))) return;
  const r = await del(`/assets/${a.id}`);
  if (r.ok) { toast('File deleted.'); done(); return; }
  if (r.error.code === 'ASSET_IN_USE') { showInUse([{ a, usages: r.error.details?.usages || [] }]); return; }
  toast(describe(r.error, r.requestId), 'error');
}

/* ------------------------------------------------------------------ uploads */
function uploader(onDone) {
  const input = h('input', { type: 'file', multiple: true, accept: ACCEPT, class: 'sr', onchange: () => take(input.files) });
  const list = h('div', { class: 'uploads' });
  const zone = h('div', { class: 'drop', ondragover: (e) => { e.preventDefault(); zone.classList.add('drop--over'); }, ondragleave: () => zone.classList.remove('drop--over'), ondrop: (e) => { e.preventDefault(); zone.classList.remove('drop--over'); take(e.dataTransfer.files); } },
    h('p', null, h('strong', null, 'Drop files here'), ' or '), h('button', { class: 'btn btn--small', type: 'button', onclick: () => input.click() }, 'Choose files'),
    h('p', { class: 'hint', style: 'margin-top:8px' }, 'Images: JPG, PNG, WebP or AVIF up to 10 MB. Videos: MP4, WebM or MOV up to 100 MB.'), input, list);
  async function take(files) {
    for (const file of [...files]) await one(file);
    input.value = '';
  }
  async function one(file) {
    const bar = h('div', null); const line = h('div', { class: 'upload' }, h('div', { class: 'row row--between' }, h('strong', null, file.name), h('span', null, 'Checking…')), h('div', { class: 'progress' }, bar));
    list.append(line);
    const set = (text, pct, bad) => { line.firstChild.lastChild.textContent = text; if (pct !== undefined) bar.style.width = `${pct}%`; if (bad) line.firstChild.lastChild.className = 'error'; };
    const res = await uploadFile(file, (text, pct) => set(text, pct));
    if (!res.ok) { set(res.message, 0, true); return; }
    set('Done', 100); setTimeout(() => line.remove(), 2500);
    onDone(res.asset);
  }
  return zone;
}

function assetsScreen(view) {
  document.title = 'Files · Basant CMS';
  // offered only once the library has a file: with none, there is nothing to download
  const dlAll = h('a', { class: 'btn', href: '/api/v1/export/files', title: 'Every file in its original format, with an index', hidden: true }, 'Download all files (.zip)');
  get('/assets').then((r) => { if (r.ok && r.data.length) dlAll.hidden = false; });
  view.append(h('div', { class: 'head' }, h('div', null, h('h1', null, 'Files'), h('p', { class: 'lede' }, 'Photos and videos for the website. Choose them from the page editors; the website crops each one to the same frame as the picture it replaces.')), h('div', { class: 'actions' }, dlAll)), libraryPanel({ type: '', currentId: null, onPick: null }));
}

/* ------------------------------------------------------------- publishing */
function deployText(deploy) {
  switch (deploy?.status) {
    case 'triggered': return { kind: 'ok', text: 'The website rebuild has started. The change is live in about two minutes.' };
    case 'not-configured': return { kind: 'warn', text: 'Published, but no deploy webhook is configured, so the website will pick this up at its next deployment.' };
    case 'failed': return { kind: 'error', text: `Published, but the rebuild could not be started: ${deploy.message}` };
    default: return { kind: 'warn', text: 'The rebuild is being started.' };
  }
}

async function openPublish() {
  if (S.dirtyGuard && S.dirtyGuard.dirty?.() && !window.confirm('You have unsaved changes on this page. They will not be published. Publish anyway?')) return;
  await refreshEntries();
  const pending = S.entries.filter((e) => e.unpublished);
  const note = h('input', { type: 'text', maxlength: 200, placeholder: 'For example: new certificate number', 'aria-label': 'Note for this release', autocomplete: 'off' });
  const out = h('div');
  const go = h('button', { class: 'btn btn--primary', type: 'button', disabled: !pending.length }, 'Publish to the website');
  const dlg = modal('Publish', h('div', { class: 'fields' },
    pending.length ? h('div', null, h('p', null, `${pending.length} page${pending.length === 1 ? ' has' : 's have'} changes that are not on the website yet:`), h('ul', null, pending.map((e) => h('li', null, e.title, ' ', h('button', { class: 'btn btn--link', type: 'button', onclick: () => openChanges(e.key, e.title) }, 'See what changed'))))) : h('p', null, 'Everything saved is already published. There is nothing new to put on the website.'),
    h('div', { class: 'field' }, h('label', { for: 'pn' }, 'Note (optional)'), note), out, h('div', { class: 'row' }, go)));
  note.id = 'pn';
  go.onclick = async () => {
    clear(out);
    const res = await busy(go, () => post('/releases', { note: note.value }));
    if (!res.ok) {
      const f = res.error.fields ? Object.entries(res.error.fields) : [];
      out.append(h('div', { class: 'note note--error', role: 'alert' }, describe(res.error, res.requestId), f.length ? h('ul', null, f.map(([p, m]) => h('li', null, `${p}: ${m}`))) : null));
      return;
    }
    const t = deployText(res.data.deploy);
    out.append(h('div', { class: `note note--${t.kind}`, role: 'status' }, h('strong', null, `Release ${res.data.number} published. `), t.text, res.data.warnings?.length ? h('ul', null, res.data.warnings.map((w) => h('li', null, w))) : null));
    go.hidden = true;
    toast(`Release ${res.data.number} published.`);
    await refreshEntries();
    if (location.pathname === '/' || location.pathname === '/releases') render();
  };
}

async function releasesScreen(view) {
  document.title = 'Publishing history · Basant CMS';
  const rebuild = h('button', { class: 'btn', type: 'button', onclick: () => busy(rebuild, async () => { const r = await post('/deploy'); if (r.ok) toast('Website rebuild started. It takes about two minutes.'); else toast(describe(r.error, r.requestId), 'error'); }) }, 'Rebuild the website now');
  const body = h('div', null, h('div', { class: 'skeleton', style: 'height:120px' }));
  view.append(h('div', { class: 'head' }, h('div', null, h('h1', null, 'Publishing history'), h('p', { class: 'lede' }, 'Every publish is kept as a numbered release. The website always builds from the latest one, and any earlier release can be restored.')), h('div', { class: 'actions' }, rebuild)), body);
  const res = await get('/releases');
  if (!document.body.contains(body)) return;
  if (!res.ok) { clear(body).append(h('div', { class: 'note note--error', role: 'alert' }, describe(res.error, res.requestId), ' ', h('button', { class: 'btn btn--link', type: 'button', onclick: () => { clear(view); releasesScreen(view); } }, 'Try again'))); return; }
  if (!res.data.length) { clear(body).append(h('div', { class: 'empty' }, 'Nothing has been published yet. The website shows its built-in content.')); return; }
  clear(body).append(h('div', { style: 'overflow-x:auto' }, h('table', { class: 't t--stack' }, h('thead', null, h('tr', null, ['Release', 'Published', 'By', 'Website rebuild', ''].map((c) => h('th', null, c)))), h('tbody', null, res.data.map((r) => {
    const t = deployText(r.deploy);
    const retry = r.deploy?.status === 'failed' ? h('button', { class: 'btn btn--small', type: 'button', onclick: (e) => busy(e.currentTarget, async () => { const x = await post(`/releases/${r.id}/deploy`); if (x.ok) { toast('Rebuild started.'); clear(view); releasesScreen(view); } else toast(describe(x.error, x.requestId), 'error'); }) }, 'Try the rebuild again') : null;
    const isLive = r.id === res.data[0].id;
    const restoreBtn = isLive ? null : r.restorable ? h('button', { class: 'btn btn--small', type: 'button', onclick: () => openRestoreRelease(r, { onDone: () => { clear(view); releasesScreen(view); } }) }, 'Restore') : h('span', { class: 'hint' }, 'Cannot restore (published before restoring existed)');
    return h('tr', null, h('td', null, h('strong', null, `#${r.number}`), isLive ? h('span', null, ' ', h('span', { class: 'pill pill--y' }, 'Live')) : null, r.note ? h('div', { class: 'hint' }, r.note) : null), h('td', null, when(r.createdAt)), h('td', null, r.createdBy), h('td', null, h('span', { class: `pill ${r.deploy?.status === 'triggered' ? 'pill--ok' : r.deploy?.status === 'failed' ? 'pill--r' : 'pill--g'}` }, r.deploy?.status === 'triggered' ? 'Started' : r.deploy?.status === 'failed' ? 'Failed' : 'Not configured'), t.kind === 'error' ? h('div', { class: 'hint' }, r.deploy.message) : null), h('td', null, h('div', { class: 'row' }, retry, restoreBtn)));
  })))));
}

boot();
