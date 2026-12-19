// The crop-and-trim dialog. It shows the exact frame the website gives the picture or film (same shape, with the part that
// every screen shows marked), and lets the person move and zoom the file inside it. It will not confirm a file that is too
// small for the spot. What it returns is stored on the slot; the server makes it exact again and the site is served that crop.
import { check, maxCrop, normalizeCrop, normalizeTrim, slotMaxSeconds, slotRatio } from './media-spec.js';
import { h, modal } from './ui.js';

const fmt = (n) => (Math.round(n * 10) / 10).toString();

/**
 * node: the schema node of the slot (with its measured `frame`).
 * source: { url, width?, height?, duration? } the whole, uncropped file (a library preview or a local blob).
 * start: { crop, trim } what the slot has now, if anything.
 * Resolves { crop, trim } (either may be null) or null when cancelled.
 */
export function adjustMedia({ node, source, start = {}, title }) {
  return new Promise((resolve) => {
    const isVideo = node.kind === 'video';
    const ratio = slotRatio(node);
    const state = { w: source.width || 0, h: source.height || 0, duration: source.duration || 0, zoom: 1, cx: 0.5, cy: 0.5, trim: null };
    let finished = false;
    const done = (value) => { if (finished) return; finished = true; dialog.close(); resolve(value); };

    const media = isVideo
      ? h('video', { class: 'cropper__media', src: source.url, muted: true, loop: true, playsinline: true, preload: 'auto', draggable: 'false' })
      : h('img', { class: 'cropper__media', src: source.url, alt: '', draggable: 'false' });
    const safe = node.frame?.visible ? h('div', { class: 'cropper__safe', style: `left:${((1 - node.frame.visible[0]) / 2) * 100}%;right:${((1 - node.frame.visible[0]) / 2) * 100}%;top:${((1 - node.frame.visible[1]) / 2) * 100}%;bottom:${((1 - node.frame.visible[1]) / 2) * 100}%` }, h('span', null, 'Always visible')) : null;
    const frame = h('div', { class: 'cropper', tabindex: 0, role: 'group', 'aria-label': 'Move the picture with the arrow keys; plus and minus zoom', style: `aspect-ratio:${ratio};--ratio:${ratio}` }, media, safe); // --ratio lets the phone CSS cap the frame's height
    const slider = h('input', { type: 'range', min: 1, max: 6, step: 0.01, value: 1, 'aria-label': 'Zoom' });
    const status = h('div', { class: 'cropper__status', role: 'status' });
    const confirm = h('button', { class: 'btn btn--primary', type: 'button' }, 'Use this crop');
    const reset = h('button', { class: 'btn', type: 'button' }, 'Reset');

    // the crop rectangle for the current zoom and position, exactly the slot's shape
    const rect = () => {
      const base = maxCrop(state.w, state.h, ratio);
      const w = base.w / state.zoom; const h2 = base.h / state.zoom;
      const x = Math.min(1 - w, Math.max(0, state.cx - w / 2)); const y = Math.min(1 - h2, Math.max(0, state.cy - h2 / 2));
      return { x, y, w, h: h2 };
    };
    const paint = () => {
      if (!state.w || !state.h) return;
      const r = rect();
      state.cx = r.x + r.w / 2; state.cy = r.y + r.h / 2;
      Object.assign(media.style, { width: `${100 / r.w}%`, height: `${100 / r.h}%`, left: `${(-r.x / r.w) * 100}%`, top: `${(-r.y / r.h) * 100}%` });
      const exact = normalizeCrop(node, { width: state.w, height: state.h }, r);
      const fit = check(node, { width: state.w, height: state.h }, exact);
      status.className = `cropper__status cropper__status--${fit.level}`;
      status.textContent = fit.level === 'ok' ? `Sharp: ${fit.pxWidth} px wide on a spot that needs ${fit.min} px.` : fit.message;
      confirm.disabled = fit.level === 'blocked';
    };

    // start from what the slot has: a stored crop gives back its zoom and centre
    const begin = () => {
      if (start.crop && state.w) {
        const base = maxCrop(state.w, state.h, ratio);
        state.zoom = Math.min(6, Math.max(1, base.w / start.crop.w));
        state.cx = start.crop.x + start.crop.w / 2; state.cy = start.crop.y + start.crop.h / 2;
      } else { state.zoom = 1; state.cx = 0.5; state.cy = 0.5; }
      slider.value = state.zoom;
      paint();
    };
    if (isVideo) {
      media.addEventListener('loadedmetadata', () => { state.w = media.videoWidth; state.h = media.videoHeight; state.duration = media.duration; setupTrim(); begin(); });
    } else if (state.w && state.h) { /* size known */ } else {
      media.addEventListener('load', () => { state.w = media.naturalWidth; state.h = media.naturalHeight; begin(); });
    }

    // drag to move, wheel / slider / keys to zoom
    let drag = null;
    frame.addEventListener('pointerdown', (e) => { drag = { x: e.clientX, y: e.clientY, cx: state.cx, cy: state.cy }; frame.setPointerCapture(e.pointerId); frame.classList.add('cropper--drag'); });
    frame.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const r = rect(); const box = frame.getBoundingClientRect();
      state.cx = drag.cx - ((e.clientX - drag.x) / box.width) * r.w; state.cy = drag.cy - ((e.clientY - drag.y) / box.height) * r.h;
      paint();
    });
    const release = () => { drag = null; frame.classList.remove('cropper--drag'); };
    frame.addEventListener('pointerup', release); frame.addEventListener('pointercancel', release);
    frame.addEventListener('wheel', (e) => { e.preventDefault(); state.zoom = Math.min(6, Math.max(1, state.zoom * (e.deltaY < 0 ? 1.08 : 1 / 1.08))); slider.value = state.zoom; paint(); }, { passive: false });
    slider.addEventListener('input', () => { state.zoom = Number(slider.value); paint(); });
    frame.addEventListener('keydown', (e) => {
      const r = rect(); const step = 0.03;
      const move = { ArrowLeft: [-step * r.w * 10, 0], ArrowRight: [step * r.w * 10, 0], ArrowUp: [0, -step * r.h * 10], ArrowDown: [0, step * r.h * 10] }[e.key];
      if (move) { e.preventDefault(); state.cx += move[0]; state.cy += move[1]; paint(); }
      else if (e.key === '+' || e.key === '=') { state.zoom = Math.min(6, state.zoom * 1.1); slider.value = state.zoom; paint(); }
      else if (e.key === '-') { state.zoom = Math.max(1, state.zoom / 1.1); slider.value = state.zoom; paint(); }
    });
    reset.onclick = () => { start = {}; begin(); if (isVideo) { state.trim = null; setupTrim(); } };

    // films: the part that plays, never longer than the page was built for
    const cap = slotMaxSeconds(node);
    const from = h('input', { type: 'number', min: 0, step: 0.1, 'aria-label': 'Start (seconds)' });
    const to = h('input', { type: 'number', min: 0.5, step: 0.1, 'aria-label': 'End (seconds)' });
    const trimNote = h('div', { class: 'hint' });
    const play = h('button', { class: 'btn btn--small', type: 'button' }, 'Play');
    const here = h('input', { type: 'range', min: 0, max: 1, step: 0.05, value: 0, 'aria-label': 'Position in the film' });
    const setupTrim = () => {
      const t = normalizeTrim(node, state.duration, state.trim ?? start.trim);
      state.trim = t ?? { start: 0, end: state.duration };
      from.value = state.trim.start; to.value = state.trim.end; here.max = state.duration || 1;
      showTrim();
    };
    const showTrim = () => {
      const t = normalizeTrim(node, state.duration, { start: Number(from.value), end: Number(to.value) });
      const length = (t ? t.end - t.start : state.duration);
      trimNote.textContent = `The film is ${fmt(state.duration)} s long. The clip that plays is ${fmt(length)} s (the page takes at most ${cap} s).${state.duration > cap ? ` Choose which part: set Start and End, or play the film and press Start here and End here.` : ''}`;
    };
    const readTrim = () => { const t = normalizeTrim(node, state.duration, { start: Number(from.value), end: Number(to.value) }); state.trim = t ?? { start: 0, end: state.duration }; from.value = state.trim.start; to.value = state.trim.end; showTrim(); };
    from.onchange = readTrim; to.onchange = readTrim;
    play.onclick = () => { if (media.paused) { media.currentTime = Number(from.value) || 0; media.play(); play.textContent = 'Pause'; } else { media.pause(); play.textContent = 'Play'; } };
    if (isVideo) {
      media.addEventListener('timeupdate', () => { here.value = media.currentTime; if (!media.paused && media.currentTime >= Number(to.value)) media.currentTime = Number(from.value) || 0; });
      here.oninput = () => { media.pause(); play.textContent = 'Play'; media.currentTime = Number(here.value); };
    }
    const trimUi = isVideo ? h('div', { class: 'fields' },
      h('div', { class: 'row' }, play, h('div', { style: 'flex:1;min-width:160px' }, here)),
      h('div', { class: 'row' },
        h('label', { class: 'cropper__num' }, 'Start (s)', from), h('button', { class: 'btn btn--small', type: 'button', onclick: () => { from.value = fmt(media.currentTime); readTrim(); } }, 'Start here'),
        h('label', { class: 'cropper__num' }, 'End (s)', to), h('button', { class: 'btn btn--small', type: 'button', onclick: () => { to.value = fmt(media.currentTime); readTrim(); } }, 'End here')),
      trimNote) : null;

    confirm.onclick = () => {
      const exact = normalizeCrop(node, { width: state.w, height: state.h }, rect());
      const whole = exact && exact.w >= 0.9995 && exact.h >= 0.9995;
      const trim = isVideo ? normalizeTrim(node, state.duration, state.trim) : null;
      done({ crop: whole ? null : exact, trim });
    };
    const lead = node.frame?.mode === 'natural'
      ? 'The page sizes this spot to the picture, so it is cropped to the exact shape of the picture it replaces. That keeps the page layout unchanged.'
      : node.frame?.mode === 'variable'
        ? 'The page shows this spot at different shapes on different screens. Keep the important part inside the dashed area, which every screen shows.'
        : 'The frame below is the box this picture has on the website. Drag to move the picture and use the slider to zoom.';
    const dialog = modal(title || (isVideo ? 'Position the film' : 'Position the picture'), h('div', { class: 'fields' },
      h('p', { class: 'hint' }, lead),
      frame, h('div', { class: 'row' }, h('span', { class: 'label' }, 'Zoom'), h('div', { style: 'flex:1;min-width:160px' }, slider)), status, trimUi,
      h('div', { class: 'row dialog__actions' }, confirm, reset, h('button', { class: 'btn', type: 'button', onclick: () => done(null) }, 'Cancel'))), { wide: true, onClose: () => { if (!finished) { finished = true; resolve(null); } } });
    if (!isVideo && state.w && state.h) begin();
  });
}
