// Tiny DOM helpers and shared components.
import { iconSvg } from './icons.js';

/**
 * h('div.card#id', {onclick, class, style, ...attrs}, ...children)
 * Children may be strings, nodes, arrays, null/false (skipped).
 */
export function h(sel, attrs, ...children) {
  if (attrs === null || typeof attrs !== 'object' || attrs instanceof Node || Array.isArray(attrs)) {
    children.unshift(attrs);
    attrs = {};
  }
  const m = sel.match(/^([a-z0-9-]+)?((?:[.#][^.#]+)*)$/i);
  const tag = (m && m[1]) || 'div';
  const el = document.createElement(tag);
  if (m && m[2]) {
    for (const part of m[2].match(/[.#][^.#]+/g)) {
      if (part[0] === '.') el.classList.add(part.slice(1));
      else el.id = part.slice(1);
    }
  }
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className += (el.className ? ' ' : '') + v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (k === 'html') el.innerHTML = v;
    else if (k in el && typeof v !== 'string' && k !== 'list') el[k] = v;
    else if (v === true) el.setAttribute(k, '');
    else el.setAttribute(k, v);
  }
  append(el, children);
  return el;
}

function append(el, children) {
  for (const c of children) {
    if (c === null || c === undefined || c === false || c === true) continue;
    if (Array.isArray(c)) append(el, c);
    else el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
}

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

/** Line icon by name (see icons.js). */
export const icon = (name, cls = '') => h('span.ic' + cls, { html: iconSvg(name), 'aria-hidden': 'true' });

/** Segmented control. options: [{value,label}] */
export function segmented({ options, value, onChange, label, small = false }) {
  const wrap = h('div.segmented' + (small ? '.small' : ''), { role: 'radiogroup', 'aria-label': label });
  for (const o of options) {
    const b = h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(o.value === value),
      class: o.value === value ? 'on' : '',
      onclick: () => {
        for (const x of wrap.children) { x.classList.remove('on'); x.setAttribute('aria-checked', 'false'); }
        b.classList.add('on'); b.setAttribute('aria-checked', 'true');
        onChange(o.value);
      },
    }, o.label);
    wrap.append(b);
  }
  return wrap;
}

/** Numeric stepper. */
export function stepper({ value, min = -Infinity, max = Infinity, step = 1, onChange, label, format = (v) => v }) {
  let v = value;
  const out = h('output.stepper-val', { 'aria-live': 'polite' }, format(v));
  const set = (nv) => { v = Math.min(max, Math.max(min, nv)); out.textContent = format(v); onChange(v); };
  return h('div.stepper', { role: 'group', 'aria-label': label },
    h('button.btn.icon', { type: 'button', 'aria-label': `Decrease ${label}`, onclick: () => set(v - step) }, icon('minus')),
    out,
    h('button.btn.icon', { type: 'button', 'aria-label': `Increase ${label}`, onclick: () => set(v + step) }, icon('plus')),
  );
}

let toastTimer;
export function toast(msg, { action, onAction, ms = 3500 } = {}) {
  const root = document.getElementById('toast');
  clear(root);
  root.append(h('span', msg));
  if (action) root.append(h('button.btn.small', { onclick: () => { root.classList.remove('show'); onAction(); } }, action));
  root.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => root.classList.remove('show'), ms);
}

/** Sideways row of chips. The chosen one is always scrolled into view. */
export function chipScroll(attrs, ...children) {
  const row = h('div.chip-scroll', attrs, ...children);
  requestAnimationFrame(() => {
    const on = row.querySelector('[aria-pressed="true"]');
    if (on) row.scrollLeft = on.offsetLeft - row.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
  });
  return row;
}

const openSheets = () => [...document.querySelectorAll('.sheet-backdrop:not(.closing)')];

/** Only the top layer can be reached: the page sits behind the workout, which sits behind sheets. */
export function syncLayers() {
  const sheets = openSheets();
  sheets.forEach((s, i) => { s.inert = i < sheets.length - 1; });
  const overlay = document.getElementById('overlay');
  overlay.inert = sheets.length > 0;
  for (const el of document.querySelectorAll('.topbar, #view, .tabbar, #resume')) el.inert = sheets.length > 0 || !overlay.hidden;
}

/** Bottom sheet. content: Node or (close) => Node. Returns close(). Swipe the header down to dismiss. */
export function sheet(title, content, { onClose } = {}) {
  const prevFocus = document.activeElement;
  const backdrop = h('div.sheet-backdrop');
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    backdrop.classList.add('closing');
    backdrop.inert = true;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) backdrop.remove();
    else setTimeout(() => backdrop.remove(), 180);
    syncLayers();
    onClose?.();
    if (prevFocus?.isConnected && !openSheets().some((s) => !s.contains(prevFocus))) prevFocus.focus?.({ preventScroll: true });
  };
  const onKey = (e) => { if (e.key === 'Escape' && openSheets().pop() === backdrop) close(); };
  const body = typeof content === 'function' ? content(close) : content;
  const head = h('div.sheet-head',
    h('h2', title),
    h('button.btn.icon.round', { type: 'button', 'aria-label': 'Close', onclick: () => close() }, icon('close')));
  const panel = h('div.sheet', { role: 'dialog', 'aria-modal': 'true', 'aria-label': title, tabindex: '-1' }, head, h('div.sheet-body', body));
  dragToClose(head, panel, () => close());
  backdrop.append(panel);
  backdrop.addEventListener('click', (e) => { if (e.target === backdrop) close(); });
  document.addEventListener('keydown', onKey);
  document.getElementById('sheets').append(backdrop);
  syncLayers();
  // Focus the panel, not the first field: focusing a field would pop the keyboard or a date picker.
  requestAnimationFrame(() => { if (!closed && !panel.contains(document.activeElement)) (panel.querySelector('[data-autofocus]') || panel).focus({ preventScroll: true }); });
  return close;
}

function dragToClose(handle, panel, close) {
  let start = null;
  let dy = 0;
  let t0 = 0;
  handle.addEventListener('pointerdown', (e) => {
    if (e.target.closest('button')) return;
    start = e.clientY; dy = 0; t0 = e.timeStamp;
    handle.setPointerCapture?.(e.pointerId);
    panel.style.transition = 'none';
  });
  handle.addEventListener('pointermove', (e) => {
    if (start === null) return;
    dy = Math.max(0, e.clientY - start);
    panel.style.transform = dy ? `translateY(${dy}px)` : '';
  });
  const end = (e) => {
    if (start === null) return;
    start = null;
    panel.style.transition = '';
    const flick = dy > 30 && dy / Math.max(1, e.timeStamp - t0) > 0.5;
    if (e.type === 'pointerup' && (dy > 110 || flick)) close();
    else panel.style.transform = '';
  };
  handle.addEventListener('pointerup', end);
  handle.addEventListener('pointercancel', end);
}

/**
 * Drag rows into a new order by their `.grip`. Rows are the list's `.sortable` children.
 * onDrop(from, to) runs once, after the row settles. Rows only move visually until then.
 */
export function dragToReorder(list, onDrop) {
  let busy = false;
  list.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest('.grip');
    if (!grip || busy || e.button) return;
    e.preventDefault();
    busy = true;
    const rows = [...list.children].filter((r) => r.classList.contains('sortable'));
    const row = grip.closest('.sortable');
    const from = rows.indexOf(row);
    const scroller = list.closest('.sheet-body, #overlay');
    const foot = scroller?.querySelector('.sheet-foot, .dock');
    const head = scroller?.querySelector('.ov-head');
    const before = { top: row.getBoundingClientRect().top, h: list.offsetHeight, scroll: scroller?.scrollTop };
    list.classList.add('sorting'); // also folds an open row, so every row is a similar height
    row.classList.add('lifted');
    // Fill the space a folded row leaves, so nothing moves under the finger.
    const lost = before.h - list.offsetHeight;
    if (lost > 0) {
      list.style.paddingBottom = `${lost}px`;
      if (scroller) scroller.scrollTop = before.scroll;
      const above = Math.min(lost, Math.max(0, before.top - row.getBoundingClientRect().top));
      list.style.paddingTop = `${above}px`;
      list.style.paddingBottom = `${lost - above}px`;
      if (scroller) scroller.scrollTop = before.scroll;
    }
    const listTop = () => list.getBoundingClientRect().top;
    const boxes = rows.map((r) => { const b = r.getBoundingClientRect(); return { top: b.top - listTop(), h: b.height }; });
    const { h: height } = boxes[from];
    const gap = rows.length > 1 ? boxes[1].top - boxes[0].top - boxes[0].h : 0;
    const last = boxes[boxes.length - 1];
    const held = Math.min(height, Math.max(0, e.clientY - listTop() - boxes[from].top));
    let y = e.clientY;
    let to = from;
    let frame = 0;
    let canScroll = false;

    const place = () => {
      const top = Math.min(last.top + last.h - height, Math.max(boxes[0].top, y - held - listTop()));
      row.style.transform = `translateY(${top - boxes[from].top}px)`;
      const mid = (b) => b.top + b.h / 2;
      const up = boxes.filter((b, k) => k < from && top < mid(b)).length;
      const down = boxes.filter((b, k) => k > from && top + height > mid(b)).length;
      to = from - up + down;
      rows.forEach((r, k) => {
        if (k === from) return;
        const shift = k < from && k >= to ? height + gap : k > from && k <= to ? -(height + gap) : 0;
        r.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };
    // Near an edge, scroll so long lists can be crossed in one drag.
    const tick = () => {
      if (scroller) {
        const box = scroller.getBoundingClientRect();
        const bottom = foot ? Math.min(box.bottom, foot.getBoundingClientRect().top) : box.bottom;
        const roof = head ? head.getBoundingClientRect().bottom : box.top;
        const past = y < roof + 56 ? y - roof - 56 : y > bottom - 56 ? y - bottom + 56 : 0;
        // Picked up at the edge: wait until it leaves, or is pushed further towards it.
        if (!past || (y - e.clientY) * past > 0 && Math.abs(y - e.clientY) > 8) canScroll = true;
        // Never past the list itself: there's nowhere to drop beyond it.
        const b = list.getBoundingClientRect();
        if (canScroll && ((past < 0 && b.top + boxes[0].top < roof) || (past > 0 && b.top + last.top + last.h > bottom))) {
          scroller.scrollTop += Math.max(-12, Math.min(12, past / 5));
          place();
        }
      }
      frame = requestAnimationFrame(tick);
    };
    const move = (ev) => { if (ev.pointerId === e.pointerId) { y = ev.clientY; place(); } };
    const end = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      cancelAnimationFrame(frame);
      grip.removeEventListener('pointermove', move);
      grip.removeEventListener('pointerup', end);
      grip.removeEventListener('pointercancel', end);
      if (ev.type === 'pointercancel') { to = from; for (const r of rows) r.style.transform = ''; }
      const slot = to === from ? boxes[from].top : to < from ? boxes[to].top : boxes[to].top + boxes[to].h - height;
      list.classList.add('settling');
      row.style.transform = `translateY(${slot - boxes[from].top}px)`;
      setTimeout(() => {
        list.classList.remove('sorting', 'settling');
        row.classList.remove('lifted');
        for (const r of rows) r.style.transform = '';
        list.style.paddingTop = list.style.paddingBottom = '';
        busy = false;
        if (to !== from) onDrop(from, to);
      }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 160);
    };
    grip.setPointerCapture?.(e.pointerId);
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
    frame = requestAnimationFrame(tick);
  });
}

/**
 * Drag a card between fixed slots by its `.grip`. Slots are the list's `.slot` children, cards are `.slot-item`.
 * onDrop(item, slotIndex) runs on release over another slot and returns false if it can't go there.
 */
export function dragToSlot(list, onDrop) {
  let busy = false;
  list.addEventListener('pointerdown', (e) => {
    const grip = e.target.closest('.grip');
    const item = grip?.closest('.slot-item');
    // An open day holds its own list of exercises, dragged separately.
    if (!item || grip.closest('.sortable') || busy || e.button) return;
    e.preventDefault();
    busy = true;
    const slots = [...list.querySelectorAll(':scope > .slot')];
    const from = slots.indexOf(item.closest('.slot'));
    const scroller = list.closest('.sheet-body');
    const foot = scroller?.querySelector('.sheet-foot');
    const top = () => list.getBoundingClientRect().top;
    const start = item.getBoundingClientRect().top - top();
    const held = e.clientY - top() - start;
    let y = e.clientY;
    let to = from;
    let frame = 0;
    let canScroll = false;
    list.classList.add('slotting');
    item.classList.add('lifted');
    const place = () => {
      const l = list.getBoundingClientRect();
      const at = Math.min(l.height - item.offsetHeight / 2, Math.max(-item.offsetHeight / 2, y - held - l.top));
      item.style.transform = `translateY(${at - start}px)`;
      const k = slots.findIndex((s) => y < s.getBoundingClientRect().bottom);
      to = k < 0 ? slots.length - 1 : k;
      slots.forEach((s, i) => s.classList.toggle('drop', i === to && i !== from));
    };
    const tick = () => {
      if (scroller) {
        const box = scroller.getBoundingClientRect();
        const bottom = foot ? Math.min(box.bottom, foot.getBoundingClientRect().top) : box.bottom;
        const past = y < box.top + 56 ? y - box.top - 56 : y > bottom - 56 ? y - bottom + 56 : 0;
        if (!past || (y - e.clientY) * past > 0 && Math.abs(y - e.clientY) > 8) canScroll = true;
        const l = list.getBoundingClientRect();
        if (canScroll && ((past < 0 && l.top < box.top) || (past > 0 && l.bottom > bottom))) { scroller.scrollTop += Math.max(-12, Math.min(12, past / 5)); place(); }
      }
      frame = requestAnimationFrame(tick);
    };
    const move = (ev) => { if (ev.pointerId === e.pointerId) { y = ev.clientY; place(); } };
    const end = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      cancelAnimationFrame(frame);
      for (const t of ['pointermove', 'pointerup', 'pointercancel']) grip.removeEventListener(t, t === 'pointermove' ? move : end);
      for (const s of slots) s.classList.remove('drop');
      busy = false;
      if (ev.type === 'pointerup' && to !== from && onDrop(item, to) !== false) return; // the list redraws itself
      list.classList.add('settling');
      item.style.transform = '';
      setTimeout(() => { list.classList.remove('slotting', 'settling'); item.classList.remove('lifted'); }, matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 160);
    };
    grip.setPointerCapture?.(e.pointerId);
    grip.addEventListener('pointermove', move);
    grip.addEventListener('pointerup', end);
    grip.addEventListener('pointercancel', end);
    frame = requestAnimationFrame(tick);
  });
}

export function confirmSheet(title, message, { ok = 'OK', danger = false } = {}) {
  return new Promise((resolve) => {
    let done = false;
    const close = sheet(title, (close) => h('div.stack',
      h('p', message),
      h('div.row.end',
        h('button.btn', { type: 'button', onclick: () => { done = true; close(); resolve(false); } }, 'Cancel'),
        h('button.btn' + (danger ? '.danger' : '.primary'), { type: 'button', onclick: () => { done = true; close(); resolve(true); } }, ok))),
    { onClose: () => { if (!done) resolve(false); } });
    void close;
  });
}

/** Labelled field wrapper. */
export function field(label, input, hint) {
  const id = input.id || 'f-' + Math.random().toString(36).slice(2, 9);
  input.id = id;
  return h('div.field', h('label', { for: id }, label), input, hint ? h('small.hint', hint) : null);
}

export function numInput({ value, decimal = true, placeholder = '', onInput, label, cls = '' }) {
  return h('input' + cls, {
    type: 'text', inputmode: decimal ? 'decimal' : 'numeric', pattern: decimal ? undefined : '[0-9]*',
    value: value ?? '', placeholder, autocomplete: 'off', 'aria-label': label,
    oninput: (e) => onInput?.(e.target.value),
  });
}

export function empty(title, text, action, ic = 'dumbbell') {
  return h('div.empty', h('div.empty-icon', icon(ic)), h('h2', title), text ? h('p.muted', text) : null, action || null);
}

/** Progress bar. `mark`: a target to show as a tick on the track. */
export function bar(value, max, { cls = '', label, mark = null } = {}) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return h('div.bar' + cls, { role: 'progressbar', 'aria-valuenow': String(Math.round(value)), 'aria-valuemin': '0', 'aria-valuemax': String(Math.round(max)), 'aria-label': label },
    h('div.bar-fill', { style: { width: pct + '%' } }),
    mark !== null && max > 0 ? h('i.mark', { style: { left: `${Math.min(100, (mark / max) * 100)}%` } }) : null);
}
