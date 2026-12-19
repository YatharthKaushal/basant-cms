// Tiny DOM helpers. Text is always set as text, never as HTML.
export function h(tag, props, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue;
    if (name === 'class') el.className = value;
    else if (name === 'style') el.style.cssText = value;
    else if (name.startsWith('on') && typeof value === 'function') el.addEventListener(name.slice(2).toLowerCase(), value);
    else if (name === 'value' || name === 'checked' || name === 'disabled' || name === 'hidden' || name === 'selected') el[name] = value;
    else el.setAttribute(name, value === true ? '' : String(value));
  }
  append(el, children);
  return el;
}
function append(el, children) {
  for (const child of children.flat(Infinity)) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}
export const clear = (el) => { el.replaceChildren(); return el; };

/* toasts */
let toastHost;
export function toast(message, kind = 'ok') {
  if (!toastHost) { toastHost = h('div', { class: 'toasts', role: 'status', 'aria-live': 'polite' }); document.body.append(toastHost); }
  const el = h('div', { class: `toast${kind === 'error' ? ' toast--error' : ''}` }, message);
  toastHost.append(el);
  setTimeout(() => el.remove(), kind === 'error' ? 8000 : 4500);
}

/* modal dialog with focus handling; resolves nothing, the caller closes it */
export function modal(title, body, { wide = false, onClose } = {}) {
  const previous = document.activeElement;
  const heading = h('h2', { id: 'dlg-title' }, title);
  const closeBtn = h('button', { class: 'btn btn--small', type: 'button', onclick: () => close() }, 'Close');
  const box = h('div', { class: `dialog${wide ? ' dialog--wide' : ''}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dlg-title' }, h('div', { class: 'row row--between' }, heading, closeBtn), body);
  const scrim = h('div', { class: 'scrim', onmousedown: (event) => { if (event.target === scrim) close(); } }, box);
  const keys = (event) => {
    if (event.key === 'Escape') close();
    if (event.key === 'Tab') {
      const focusable = [...box.querySelectorAll('button, input, select, textarea, a[href], [tabindex]:not([tabindex="-1"])')].filter((n) => !n.disabled && n.offsetParent !== null);
      if (!focusable.length) return;
      const first = focusable[0], last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
      else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
    }
  };
  function close() { document.removeEventListener('keydown', keys); scrim.remove(); document.body.style.overflow = ''; previous?.focus?.(); onClose?.(); }
  document.addEventListener('keydown', keys);
  document.body.style.overflow = 'hidden';
  document.body.append(scrim);
  (box.querySelector('input, textarea, select') || closeBtn).focus();
  return { close, box };
}

/** Yes/no question as a dialog. Resolves true or false. */
export function confirmBox(title, message, { confirm = 'Confirm', danger = false, extra = null } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const finish = (value) => { if (!done) { done = true; dialog.close(); resolve(value); } };
    const body = h('div', { class: 'fields' }, h('p', null, message), extra, h('div', { class: 'row' },
      h('button', { class: `btn ${danger ? 'btn--danger' : 'btn--primary'}`, type: 'button', onclick: () => finish(true) }, confirm),
      h('button', { class: 'btn', type: 'button', onclick: () => finish(false) }, 'Cancel')));
    const dialog = modal(title, body, { onClose: () => { if (!done) { done = true; resolve(false); } } });
  });
}

/** Marks a button busy while a promise runs. */
export async function busy(button, work) {
  button.disabled = true; button.setAttribute('aria-busy', 'true');
  try { return await work(); } finally { button.disabled = false; button.removeAttribute('aria-busy'); }
}

export const when = (iso) => {
  if (!iso) return 'never';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString(undefined, { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
};
export const bytes = (n) => (n == null ? '' : n < 1024 * 1024 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
