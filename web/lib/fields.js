// The generic editor: renders any entry from the schema the server sends. Values are edited in place; the editor never
// guesses a field's kind. Paths ("social.0.href") are identical to the paths the server uses for its errors.
import { adjustMedia } from './crop.js';
import { check, maxCrop, normalizeCrop, normalizeTrim, slotMaxSeconds, slotRange, slotRatio } from './media-spec.js';
import { readSize, uploadFile } from './upload.js';
import { bytes, h } from './ui.js';

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const join = (parent, key) => (parent === '' ? String(key) : `${parent}.${key}`);
let uid = 0;

export function createEditor({ schema, defaults, value, sections, assetRefs, websiteOrigin, pickAsset }) {
  const state = { root: clone(value), sections: clone(sections) };
  const baseline = () => JSON.stringify({ r: state.root, s: state.sections });
  let saved = baseline();
  const registry = new Map(); // path -> { setError(message), focus() }
  const refs = { ...assetRefs };

  const register = (path, entry) => registry.set(path, entry);
  const unregister = (prefix) => { for (const key of [...registry.keys()]) if (key === prefix || key.startsWith(`${prefix}.`)) registry.delete(key); };

  /* ---------------------------------------------------------- field shell */
  function shell(node, path, control, { count, onReset, showReset, errorHost }) {
    const id = `f${++uid}`;
    const error = h('div', { class: 'error', id: `${id}-e`, role: 'alert', hidden: true });
    const label = h('label', { for: id }, node.label, count ? count.el : null);
    const reset = h('button', { class: 'btn btn--link', type: 'button', hidden: !showReset(), onclick: () => onReset() }, 'Reset to default');
    const wrap = h('div', { class: 'field' }, h('div', { class: 'row row--between' }, label, reset), control(id, `${id}-e`), node.hint ? h('div', { class: 'hint' }, node.hint) : null, error);
    register(path, {
      setError(message) { error.hidden = !message; error.textContent = message || ''; wrap.classList.toggle('field--invalid', Boolean(message)); const input = wrap.querySelector('input, textarea, select'); if (input) message ? input.setAttribute('aria-invalid', 'true') : input.removeAttribute('aria-invalid'); },
      focus() { (wrap.querySelector('input, textarea, select, button') || wrap).focus(); wrap.scrollIntoView({ block: 'center', behavior: 'smooth' }); },
    });
    return { wrap, refreshReset: () => { reset.hidden = !showReset(); } };
  }

  const counter = (max, initial) => {
    if (!max) return null;
    const el = h('span', { class: 'count' });
    const set = (n) => { el.textContent = `${n} / ${max}`; el.classList.toggle('count--over', n > max); };
    set(initial);
    return { el, set };
  };

  /* --------------------------------------------------------------- leaves */
  function textField(node, holder, key, def, path) {
    const kind = node.kind;
    const isArea = kind === 'textarea';
    const count = counter(node.max, String(holder[key] ?? '').length);
    let built;
    const control = (id, errId) => {
      const input = h(isArea ? 'textarea' : 'input', {
        id, class: 'ctl', value: holder[key] ?? '', 'aria-describedby': errId, maxlength: node.max ? node.max + 40 : undefined,
        type: isArea ? undefined : kind === 'email' ? 'email' : kind === 'link' ? 'text' : 'text', inputmode: kind === 'digits' ? 'numeric' : kind === 'email' ? 'email' : undefined,
        placeholder: kind === 'date' ? 'yyyy-mm-dd' : kind === 'link' ? '/path or https://…' : undefined, autocomplete: 'off', spellcheck: kind === 'text' || isArea ? 'true' : 'false',
        oninput: () => { holder[key] = input.value; count?.set(input.value.length); built.refreshReset(); },
      });
      return input;
    };
    const differs = () => def !== undefined && (holder[key] ?? '') !== (def ?? '');
    built = shell(node, path, control, {
      count, showReset: differs,
      onReset: () => { holder[key] = def ?? ''; const input = built.wrap.querySelector('.ctl'); input.value = holder[key]; count?.set(String(holder[key]).length); built.refreshReset(); },
    });
    return built.wrap;
  }

  function selectField(node, holder, key, def, path) {
    let built;
    built = shell(node, path, (id, errId) => h('select', { id, class: 'ctl', 'aria-describedby': errId, onchange: (e) => { holder[key] = e.target.value; built.refreshReset(); } },
      node.options.map((option) => h('option', { value: option, selected: holder[key] === option }, option))),
    { showReset: () => def !== undefined && (holder[key] ?? '') !== def, onReset: () => { holder[key] = def ?? node.options[0]; built.wrap.querySelector('.ctl').value = holder[key]; built.refreshReset(); } });
    return built.wrap;
  }

  function numberField(node, holder, key, def, path) {
    let built;
    built = shell(node, path, (id, errId) => h('input', { id, type: 'number', class: 'ctl', value: holder[key] ?? '', min: node.min, max: node.max, 'aria-describedby': errId, oninput: (e) => { holder[key] = e.target.value === '' ? null : Number(e.target.value); built.refreshReset(); } }),
      { showReset: () => def !== undefined && holder[key] !== def, onReset: () => { holder[key] = def ?? null; built.wrap.querySelector('.ctl').value = def ?? ''; built.refreshReset(); } });
    return built.wrap;
  }

  function toggleField(node, holder, key, def, path) {
    const box = h('input', { type: 'checkbox', checked: Boolean(holder[key]), onchange: (e) => { holder[key] = e.target.checked; } });
    const error = h('div', { class: 'error', role: 'alert', hidden: true });
    register(path, { setError(m) { error.hidden = !m; error.textContent = m || ''; }, focus() { box.focus(); } });
    return h('div', { class: 'field' }, h('label', { class: 'switch' }, box, node.label), node.hint ? h('div', { class: 'hint' }, node.hint) : null, error);
  }

  /** Fixed-size or flexible list of one-line texts. */
  function linesField(node, holder, key, def, path) {
    const list = holder[key];
    const box = h('div', { class: 'fields' });
    const flexible = node.kind === 'stringList';
    const error = h('div', { class: 'error', role: 'alert', hidden: true });
    register(path, { setError(m) { error.hidden = !m; error.textContent = m || ''; }, focus() { box.querySelector('input')?.focus(); } });
    const draw = () => {
      unregister(`${path}.`); // children only
      for (const k of [...registry.keys()]) if (k.startsWith(`${path}.`)) registry.delete(k);
      box.replaceChildren(...[...list.map((line, i) => {
        const p = join(path, i);
        const count = counter(node.max, String(line).length);
        const holderLine = { v: line };
        const sync = () => { list[i] = holderLine.v; };
        const input = h('input', { type: 'text', class: 'ctl', value: line, 'aria-label': `${node.label}, line ${i + 1}`, autocomplete: 'off', oninput: () => { holderLine.v = input.value; sync(); count?.set(input.value.length); } });
        const err = h('div', { class: 'error', role: 'alert', hidden: true });
        register(p, { setError(m) { err.hidden = !m; err.textContent = m || ''; input.classList.toggle('bad', Boolean(m)); wrapRow.classList.toggle('field--invalid', Boolean(m)); }, focus() { input.focus(); input.scrollIntoView({ block: 'center' }); } });
        const wrapRow = h('div', { class: 'field' }, h('div', { class: 'row' }, h('div', { style: 'flex:1;min-width:0' }, input), flexible ? h('button', { class: 'iconbtn', type: 'button', 'aria-label': `Remove line ${i + 1}`, disabled: list.length <= node.min, onclick: () => { list.splice(i, 1); draw(); } }, '×') : null), count ? h('div', { class: 'row row--between' }, h('span'), count.el) : null, err);
        return wrapRow;
      }), flexible ? h('div', null, h('button', { class: 'btn btn--small', type: 'button', disabled: list.length >= node.items, onclick: () => { list.push(''); draw(); box.querySelectorAll('input')[list.length - 1]?.focus(); } }, 'Add line')) : null].filter(Boolean));
    };
    draw();
    const reset = h('button', { class: 'btn btn--link', type: 'button', hidden: same(list, def ?? list), onclick: () => { list.splice(0, list.length, ...clone(def)); draw(); reset.hidden = true; } }, 'Reset to default');
    box.addEventListener('input', () => { reset.hidden = same(list, def ?? list); });
    return h('div', { class: 'field' }, h('div', { class: 'row row--between' }, h('span', { class: 'label' }, node.label), reset), box, node.hint ? h('div', { class: 'hint' }, node.hint) : null, error);
  }

  function tableField(node, holder, key, def, path) {
    const rows = holder[key];
    const box = h('div', { class: 'table' });
    const error = h('div', { class: 'error', role: 'alert', hidden: true });
    register(path, { setError(m) { error.hidden = !m; error.textContent = m || ''; }, focus() { box.querySelector('input')?.focus(); } });
    const draw = () => {
      for (const k of [...registry.keys()]) if (k.startsWith(`${path}.`)) registry.delete(k);
      box.replaceChildren(...rows.map((row, r) => h('div', { class: 'table__row', style: `--cols:${node.cols}` }, row.map((cell, c) => {
        const p = join(join(path, r), c);
        const input = h('input', { type: 'text', class: 'ctl', value: cell, 'aria-label': `${node.label}, row ${r + 1}, column ${c + 1}${node.headers?.[c] ? ` (${node.headers[c]})` : ''}`, placeholder: node.headers?.[c], autocomplete: 'off', oninput: () => { row[c] = input.value; } });
        register(p, { setError(m) { input.classList.toggle('bad', Boolean(m)); input.title = m || ''; input.setAttribute('aria-invalid', m ? 'true' : 'false'); if (m) { error.hidden = false; error.textContent = m; } }, focus() { input.focus(); input.scrollIntoView({ block: 'center' }); } });
        return input;
      }))));
    };
    draw();
    return h('div', { class: 'field' }, h('span', { class: 'label' }, node.label), box, node.hint ? h('div', { class: 'hint' }, node.hint) : null, error);
  }

  /* ---------------------------------------------------------- image/video */
  // A picture or film slot. Whatever is chosen or uploaded goes through the crop dialog first, which shows the exact frame the
  // website gives this slot; the crop is stored with the slot, so the site always gets a file of the right shape and size.
  function mediaField(node, holder, key, def, path) {
    const isVideo = node.kind === 'video';
    const ratio = slotRatio(node);
    const range = slotRange(node);
    const [aw, ah] = node.aspect;
    const frame = h('div', { class: 'frame', style: `aspect-ratio:${ratio || 'auto'}${ratio ? '' : ';min-height:96px'}` });
    const caption = h('div', { class: 'hint' });
    const fitNote = h('div', { class: 'hint' });
    const error = h('div', { class: 'error', role: 'alert', hidden: true });
    const fileInput = h('input', { type: 'file', class: 'sr', accept: isVideo ? 'video/mp4,video/webm,video/quicktime' : 'image/jpeg,image/png,image/webp,image/avif', 'aria-label': `Upload a new ${node.kind}`, onchange: () => { const f = fileInput.files[0]; fileInput.value = ''; if (f) upload(f); } });
    const uploadBtn = h('button', { class: 'btn btn--small', type: 'button', onclick: () => fileInput.click() }, `Upload new ${node.kind}`);
    const chooseBtn = h('button', { class: 'btn btn--small', type: 'button' }, 'Choose from library');
    const adjustBtn = h('button', { class: 'btn btn--small', type: 'button', hidden: true }, isVideo ? 'Adjust clip and crop' : 'Adjust crop');
    const defaultBtn = h('button', { class: 'btn btn--small', type: 'button' }, 'Use site default');
    // the file shown now, in its original format: the library file when one is chosen, else the website's own file
    const downloadBtn = h('a', { class: 'btn btn--small', href: '#', hidden: true }, 'Download');
    const defaultFile = () => { const src = typeof def === 'string' ? def : def?.src; return src && src.startsWith('/') ? src : ''; };
    const defaultSrc = () => {
      const src = typeof def === 'string' ? def : def?.poster || def?.src;
      return src && /\.(webp|jpe?g|png|avif|svg)$/i.test(src) ? `${websiteOrigin}${src}` : '';
    };
    const size = (ref) => (ref?.width && ref?.height ? { width: ref.width, height: ref.height } : null);
    // the file laid out inside the frame the way the site will crop it
    const placed = (ref, crop) => {
      const dims = size(ref);
      const src = ref.preview || ref.thumb;
      if (!ratio || !dims || !ref.preview) return h('img', { src: ref.thumb, alt: ref.alt || '', loading: 'lazy', style: `object-fit:${ratio ? 'cover' : 'contain'}` });
      const c = crop || maxCrop(dims.width, dims.height, ratio);
      return h('img', { class: 'frame__crop', src, alt: ref.alt || '', style: `width:${100 / c.w}%;height:${100 / c.h}%;left:${(-c.x / c.w) * 100}%;top:${(-c.y / c.h) * 100}%` });
    };
    const draw = () => {
      const current = holder[key];
      frame.replaceChildren();
      fitNote.textContent = ''; fitNote.className = 'hint';
      const ref = current?.assetId ? refs[current.assetId] : null;
      if (current?.assetId && ref) {
        frame.append(placed(ref, current.crop));
        caption.textContent = `From the library: ${ref.publicId.split('/').pop()}${current.crop ? ' (cropped)' : ''}${current.trim ? ` (plays ${current.trim.start} to ${current.trim.end} s)` : ''}`;
        const fit = size(ref) ? check(node, size(ref), current.crop ? normalizeCrop(node, size(ref), current.crop) : null) : null;
        if (fit && fit.level !== 'ok') { fitNote.textContent = fit.message; fitNote.className = `error`; }
        else if (isVideo && ref.duration && ref.duration > (slotMaxSeconds(node) || Infinity) && !current.trim) { fitNote.textContent = `This film is ${Math.round(ref.duration)} s long. The page plays at most ${slotMaxSeconds(node)} s, so the first ${slotMaxSeconds(node)} s are used. Use "Adjust clip" to pick another part.`; }
      } else if (current?.assetId) {
        frame.append(h('div', { class: 'frame__empty' }, 'This file was removed from the library. It will not publish.'));
        caption.textContent = 'Choose another file or use the site default.';
      } else if (defaultSrc()) {
        frame.append(h('img', { src: defaultSrc(), alt: '', loading: 'lazy' }));
        caption.textContent = 'Using the site default.';
      } else {
        frame.append(h('div', { class: 'frame__empty' }, isVideo ? 'The site default video has no preview here.' : 'The site default has no preview here.'));
        caption.textContent = 'Using the site default.';
      }
      defaultBtn.hidden = !current;
      adjustBtn.hidden = !(current?.assetId && ref) || !ratio;
      const href = current?.assetId ? (ref ? `/api/v1/assets/${current.assetId}/download` : '') : defaultFile() ? `/api/v1/export/site-file?path=${encodeURIComponent(defaultFile())}` : '';
      downloadBtn.hidden = !href; if (href) downloadBtn.setAttribute('href', href);
    };
    const showError = (m) => { error.hidden = !m; error.textContent = m || ''; };
    const remember = (asset) => { refs[asset.id] = { id: asset.id, thumb: asset.thumb, preview: asset.preview, width: asset.width, height: asset.height, duration: asset.duration, alt: asset.alt, publicId: asset.publicId, resourceType: asset.resourceType }; };
    const finish = (asset, adjusted) => {
      remember(asset);
      holder[key] = { assetId: asset.id, ...(adjusted?.crop ? { crop: adjusted.crop } : {}), ...(adjusted?.trim ? { trim: adjusted.trim } : {}) };
      showError(''); draw();
    };

    // a file from the computer: read, check, position and crop it BEFORE anything is uploaded
    async function upload(file) {
      showError('');
      if (!file.type.startsWith(`${node.kind}/`)) { showError(`This spot needs ${isVideo ? 'a video (MP4, WebM or MOV)' : 'a picture (JPG, PNG, WebP or AVIF)'}.`); return; }
      if (file.size > (isVideo ? 100 : 10) * 1024 * 1024) { showError(`That file is ${bytes(file.size)}. ${isVideo ? 'Videos' : 'Pictures'} can be up to ${isVideo ? '100' : '10'} MB.`); return; }
      let info;
      try { info = await readSize(file); } catch (e) { showError(e.message); return; }
      const fit = check(node, info, null);
      if (fit.level === 'blocked') { URL.revokeObjectURL(info.url); showError(fit.message); return; }
      let adjusted = { crop: null, trim: null };
      if (ratio) {
        adjusted = await adjustMedia({ node, source: { url: info.url, width: info.width, height: info.height, duration: info.duration }, title: `Position the ${node.kind} for “${node.label}”` });
        if (!adjusted) { URL.revokeObjectURL(info.url); return; }
      } else if (isVideo) { adjusted = { crop: null, trim: normalizeTrim(node, info.duration, null) }; }
      URL.revokeObjectURL(info.url);
      for (const b of [uploadBtn, chooseBtn, adjustBtn, defaultBtn]) b.disabled = true;
      const res = await uploadFile(file, (text) => { caption.textContent = text; });
      for (const b of [uploadBtn, chooseBtn, adjustBtn, defaultBtn]) b.disabled = false;
      if (!res.ok) { showError(res.message); draw(); return; }
      finish(res.asset, adjusted);
    }
    chooseBtn.onclick = async () => {
      showError('');
      const asset = await pickAsset(isVideo ? 'video' : 'image', holder[key]?.assetId, node);
      if (!asset) return;
      remember(asset);
      const dims = size(refs[asset.id]);
      const fit = dims ? check(node, dims, null) : { level: 'ok' };
      if (fit.level === 'blocked') { showError(fit.message); return; }
      let adjusted = { crop: null, trim: isVideo ? normalizeTrim(node, asset.duration, null) : null };
      if (ratio) {
        adjusted = await adjustMedia({ node, source: { url: asset.preview, width: asset.width, height: asset.height, duration: asset.duration }, title: `Position the ${node.kind} for “${node.label}”` });
        if (!adjusted) return;
      }
      finish(asset, adjusted);
    };
    adjustBtn.onclick = async () => {
      const current = holder[key]; const ref = current?.assetId ? refs[current.assetId] : null;
      if (!ref || !ratio) return;
      const adjusted = await adjustMedia({ node, source: { url: ref.preview, width: ref.width, height: ref.height, duration: ref.duration }, start: { crop: current.crop, trim: current.trim } });
      if (adjusted) finish({ id: current.assetId, ...ref }, adjusted);
    };
    defaultBtn.onclick = () => { holder[key] = null; showError(''); draw(); };
    draw();
    register(path, { setError: showError, focus() { chooseBtn.focus(); chooseBtn.scrollIntoView({ block: 'center' }); } });
    const spec = ratio
      ? `Shown at ${aw}:${ah}${node.frame?.mode === 'declared' ? '' : ', as measured on the website'}; at least ${node.frame?.minWidth || 0} px wide is best.${isVideo ? ` Up to ${slotMaxSeconds(node)} s plays.` : ''}`
      : `This spot keeps the picture's own shape, between ${range[0]}:1 and ${range[1]}:1; anything outside that is trimmed.`;
    return h('div', { class: 'field' }, h('span', { class: 'label' }, node.label), frame, caption, fitNote, h('div', { class: 'row' }, uploadBtn, chooseBtn, adjustBtn, defaultBtn, downloadBtn, fileInput), node.hint ? h('div', { class: 'hint' }, node.hint) : null, h('div', { class: 'hint' }, spec), error);
  }

  /* -------------------------------------------------------------- group */
  function groupField(node, holder, key, def, path, top = false) {
    const body = h('div', { class: 'fields' }, Object.entries(node.fields).map(([k, child]) => mount(child, holder[key], k, def?.[k], join(path, k))));
    if (top) return body;
    return h('div', { class: 'sub' }, h('h3', null, node.label), body);
  }

  /* --------------------------------------------------------- collection */
  function collectionField(node, holder, key, def, path, top = false) {
    const items = holder[key];
    const open = new Set(items.length <= 3 ? items.map((_, i) => itemKey(items[i], i)) : []);
    function itemKey(item, i) { return node.idKey ? item[node.idKey] : `#${i}`; }
    const box = h('div', { class: 'items' });
    const error = h('div', { class: 'error', role: 'alert', hidden: true });
    register(path || '(entry)', { setError(m) { error.hidden = !m; error.textContent = m || ''; }, focus() { box.scrollIntoView({ block: 'center' }); } });
    const defItem = (item, i) => (node.idKey ? (Array.isArray(def) ? def.find((d) => d[node.idKey] === item[node.idKey]) : undefined) : Array.isArray(def) ? def[i] : undefined);

    const draw = () => {
      for (const k of [...registry.keys()]) if (k.startsWith(path ? `${path}.` : '')) { if (k !== (path || '(entry)') && k !== '(entry)') registry.delete(k); }
      box.replaceChildren(...[...items.map((item, i) => {
        const id = itemKey(item, i);
        const isOpen = open.has(id);
        // a positional list keeps its names in the website's content (a social link's platform): show that, not the first editable field
        const roKey = ['title', 'name', 'model', 'label'].find((k) => node.readonly?.includes(k));
        const title = String((roKey && defItem(item, i)?.[roKey]) || item[node.titleKey] || `${node.itemLabel} ${i + 1}`);
        const move = (delta) => { const j = i + delta; if (j < 0 || j >= items.length) return; [items[i], items[j]] = [items[j], items[i]]; draw(); };
        const builtIn = !!node.keepDefaults && Array.isArray(def) && def.some((d) => d[node.idKey] === item[node.idKey]);
        const hiddenErr = h('div', { class: 'error', role: 'alert', hidden: true });
        register(join(join(path, i), 'visible'), { setError(m) { hiddenErr.hidden = !m; hiddenErr.textContent = m || ''; }, focus() { box.scrollIntoView({ block: 'center' }); } });
        const idErr = node.idKey ? h('div', { class: 'error', role: 'alert', hidden: true }) : null;
        if (idErr) register(join(join(path, i), node.idKey), { setError(m) { idErr.hidden = !m; idErr.textContent = m || ''; }, focus() { box.scrollIntoView({ block: 'center' }); } });
        const head = h('div', { class: 'item__head' },
          h('button', { class: 'item__title', type: 'button', 'aria-expanded': isOpen, onclick: () => { isOpen ? open.delete(id) : open.add(id); draw(); } }, title, h('small', null, `${isOpen ? 'Hide' : 'Edit'} details`)),
          item.visible === false ? h('span', { class: 'pill pill--g' }, 'Hidden') : null,
          builtIn ? h('span', { class: 'pill pill--g' }, 'Built in') : null,
          node.hide ? h('label', { class: 'switch', title: builtIn ? 'Other pages use this item, so it always stays on.' : null }, h('input', { type: 'checkbox', disabled: builtIn, checked: item.visible !== false, onchange: (e) => { item.visible = e.target.checked; draw(); } }), 'Show') : null,
          node.reorder ? h('button', { class: 'iconbtn', type: 'button', 'aria-label': `Move ${title} up`, disabled: i === 0, onclick: () => move(-1) }, '↑') : null,
          node.reorder ? h('button', { class: 'iconbtn', type: 'button', 'aria-label': `Move ${title} down`, disabled: i === items.length - 1, onclick: () => move(1) }, '↓') : null,
          node.add && !builtIn ? h('button', { class: 'btn btn--small btn--danger', type: 'button', disabled: items.length <= node.min, onclick: () => { if (window.confirm(`Remove “${title}”?`)) { items.splice(i, 1); draw(); } } }, 'Remove') : null);
        const d = defItem(item, i);
        const body = isOpen ? h('div', { class: 'item__body' }, hiddenErr, idErr, Object.entries(node.item.fields).map(([k, child]) => mount(child, item, k, d?.[k], join(join(path, i), k)))) : null;
        return h('div', { class: `item${item.visible === false ? ' item--hidden' : ''}` }, head, body);
      }), node.add ? h('div', null, h('button', { class: 'btn btn--small', type: 'button', disabled: items.length >= node.max, onclick: () => addItem() }, `Add ${node.itemLabel}`)) : null].filter(Boolean));
    };
    function addItem() {
      const fresh = { visible: true };
      if (node.idKey) fresh[node.idKey] = '';
      const blank = (child) => child.kind === 'group' ? Object.fromEntries(Object.entries(child.fields).map(([k, c]) => [k, blank(c)])) : ['lines', 'stringList', 'table'].includes(child.kind) ? [] : child.kind === 'toggle' ? false : child.kind === 'image' || child.kind === 'video' ? null : child.kind === 'collection' ? [] : child.kind === 'number' ? null : child.kind === 'select' ? child.options[0] : '';
      for (const [k, child] of Object.entries(node.item.fields)) fresh[k] = blank(child);
      items.push(fresh);
      open.add(itemKey(fresh, items.length - 1));
      draw();
    }
    draw();
    const resetBtn = h('button', { class: 'btn btn--link', type: 'button', hidden: true });
    const wrap = h('div', { class: 'fields' }, top ? null : h('div', { class: 'row row--between' }, h('span', { class: 'label' }, node.label), resetBtn), node.hint ? h('div', { class: 'hint' }, node.hint) : null, box, error);
    return wrap;
  }

  /* ------------------------------------------------------------ dispatcher */
  function mount(node, holder, key, def, path, top = false) {
    switch (node.kind) {
      case 'group': return groupField(node, holder, key, def, path, top);
      case 'collection': return collectionField(node, holder, key, def, path, top);
      case 'image': case 'video': return mediaField(node, holder, key, def, path);
      case 'lines': case 'stringList': return linesField(node, holder, key, def, path);
      case 'table': return tableField(node, holder, key, def, path);
      case 'toggle': return toggleField(node, holder, key, def, path);
      case 'number': return numberField(node, holder, key, def, path);
      case 'select': return selectField(node, holder, key, def, path);
      default: return textField(node, holder, key, def, path);
    }
  }

  /* ------------------------------------------------------- page sections */
  const sectionsEl = schema.sections.length ? h('div', { class: 'card' }, h('h2', null, 'Sections on the page'), h('p', { class: 'lede' }, 'Switch a whole section off to hide it on the site. Its content is kept.'), h('div', { class: 'fields' }, schema.sections.map(({ id, label }) => h('label', { class: 'switch' }, h('input', { type: 'checkbox', checked: state.sections[id] !== false, onchange: (e) => { state.sections[id] = e.target.checked; } }), label)))) : null;

  const holder = { root: state.root };
  const el = h('div', null, sectionsEl, h('div', { class: 'card' }, mount(schema.root, holder, 'root', defaults, '', true)));
  state.rootHolder = holder;

  return {
    el,
    payload: () => ({ value: holder.root, sections: state.sections }),
    isDirty: () => baseline() !== saved,
    markSaved: () => { saved = baseline(); },
    /** errors: { path: message }. Returns the paths that no field on screen could show. */
    setErrors(errors) {
      for (const entry of registry.values()) entry.setError('');
      const unplaced = [];
      for (const [path, message] of Object.entries(errors || {})) {
        const entry = registry.get(path) || registry.get('(entry)');
        if (registry.get(path)) entry.setError(message); else unplaced.push(`${path}: ${message}`);
      }
      return unplaced;
    },
    focus(path) { registry.get(path)?.focus(); },
  };
}
