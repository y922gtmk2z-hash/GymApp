// The one thing worth knowing today, at the top of Home, with a way to act on it. What there is to say is decided elsewhere (banners.js).
// x = { key, tone: 'info'|'warn'|'good', about, title, text, acts: [{label, run, opens?}], no?: {label?, run, say?}, always? }
//   opens: only leads somewhere, so the question is still open. no: how it's put off, and what's said about it. always: worth saying even after another one today.
import { h, sheet, toast } from '../ui.js';
import * as store from '../store.js';
import { clone } from '../util.js';
import { icon } from './common.js';

/** What other modules can say, most important first. Each: (ctx, {today, wk}) => an insight or null. Home shows one. */
export const insights = [];

/** Once one is answered, that's it for the day: nothing takes its place until tomorrow. */
export const answeredToday = (s, today) => { s.dismissed.insight = today; };
export const quietToday = (st, today) => st.dismissed.insight === today;

export function insightCard(x, today) {
  const seen = () => store.commit((s) => answeredToday(s, today), { silent: true });
  // Marked after it's done, so undoing it brings the question back.
  const act = (a, after) => () => { after?.(); a.run(); if (!a.opens) store.commit((s) => answeredToday(s, today)); };
  const no = (after) => () => {
    after?.();
    const { dismissed, coach, resting } = clone(store.get());
    seen();
    x.no.run?.();
    store.commit(() => {});
    toast(x.no.say || 'Hidden until tomorrow', { action: 'Undo', ms: 7000, onAction: () => store.commit((s) => { Object.assign(s, { dismissed, coach, resting }); }) });
  };
  const [main, ...rest] = x.acts;
  const more = () => {
    const close = sheet(x.title, h('div.stack', h('p.small', x.text),
      x.acts.map((a) => h('button.btn.block', { type: 'button', onclick: act(a, () => close()) }, a.label)),
      x.no ? h('button.btn.block', { type: 'button', onclick: no(() => close()) }, x.no.label || 'Not now') : null));
  };
  return h('section.banner.insight.' + x.tone, { 'aria-label': `Worth knowing: ${x.title}` },
    h('span.about', x.about), h('h2', x.title), h('p.small.muted', x.text),
    h('div.row', h('button.btn.small.go', { type: 'button', onclick: act(main) }, main.label),
      x.no ? h('button.btn.small', { type: 'button', onclick: no() }, x.no.label || 'Not now') : null,
      rest.length === 1 && !x.no ? h('button.btn.small', { type: 'button', onclick: act(rest[0]) }, rest[0].label)
        : rest.length ? h('button.btn.icon.small', { type: 'button', 'aria-label': 'Other choices', onclick: more }, icon('more')) : null));
}
