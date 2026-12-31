// What the app asks about someone: who to compare them with, height, year of birth and weight. All optional, and none of it leaves the phone.
import { h, sheet, segmented, field, numInput } from '../ui.js';
import * as store from '../store.js';
import { fromKg, toKg } from '../units.js';
import { weightAt } from '../ready.js';
import { today as todayFn, parseNum, round, uid } from '../util.js';

const within = (v, lo, hi) => { const n = Math.round(parseNum(v) ?? 0); return n >= lo && n <= hi ? n : null; };

/** What's known already: {who, heightCm, born, weightKg}. weightKg only when it isn't logged yet. */
export const aboutNow = (st) => ({ who: st.settings.standards, heightCm: st.settings.heightCm, born: st.settings.born, weightKg: null });

export const whoField = (d, change, hint = null) => h('div.field', h('span.lab', 'Sex'),
  segmented({ label: 'Sex', value: d.who, options: [{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }], onChange: (v) => { d.who = v; change?.(); } }), hint ? h('small.hint', hint) : null);

/** Height and year of birth side by side, with weight in front when it's asked for. */
export function sizeFields(d, units, { weight = false, change } = {}) {
  const year = Number(todayFn().slice(0, 4));
  return h(weight ? 'div.grid3' : 'div.grid2',
    weight ? field(`Weight (${units})`, numInput({ value: d.weightKg ? round(fromKg(d.weightKg, units), 1) : '', label: `Your weight in ${units}`, onInput: (v) => { const n = parseNum(v); d.weightKg = n > 0 ? toKg(n, units) : null; change?.(); } })) : null,
    field('Height (cm)', numInput({ value: d.heightCm ?? '', decimal: false, label: 'Your height in centimetres', onInput: (v) => { d.heightCm = within(v, 100, 240); change?.(); } })),
    field('Year born', numInput({ value: d.born ?? '', decimal: false, label: 'The year you were born', onInput: (v) => { d.born = within(v, 1900, year - 5); change?.(); } })));
}

/** Put the answers in a state document. A weight is today's check-in. */
export function saveAbout(s, d) {
  Object.assign(s.settings, { standards: d.who, heightCm: d.heightCm, born: d.born });
  if (!(d.weightKg > 0)) return;
  const today = todayFn();
  const m = s.metrics.find((x) => x.date === today);
  if (m) m.weightKg = d.weightKg; else s.metrics.push({ id: uid(), date: today, weightKg: d.weightKg });
}

/** Asked for from where it's used. */
export function aboutSheet() {
  const st = store.get();
  const d = aboutNow(st);
  const known = weightAt(st.metrics, todayFn());
  const close = sheet('About you', h('div.stack',
    whoField(d),
    sizeFields(d, st.settings.units, { weight: !known }),
    h('p.small.muted', 'For your strength level and calories. It stays on your phone.'),
    h('div.sheet-foot', h('button.btn.primary.big.block', { type: 'button', onclick: () => { store.commit((s) => saveAbout(s, d)); close(); } }, 'Save'))));
}
