// Suggestion banners on Today: deload, backup reminder. Suggestions only, never forced.
import { h, toast } from '../ui.js';
import * as store from '../store.js';
import * as E from '../engine.js';
import { addDays, daysBetween, isoDate } from '../util.js';
import { extras } from './today.js';
import { doExport } from './more.js';
import { backupState } from '../stats.js';
import { coachBanner, trialBanner } from './coach.js';
import { goalBanner } from './goals.js';
import { lightWeeks } from '../goals.js';
import { restingBanner } from './away.js';

function deloadBanner(ctx, { today, wk }) {
  const st = ctx.state;
  const next = addDays(wk, 7);
  if (st.dismissed?.deload === wk || st.lastDeloadWeek === next || st.lastDeloadWeek === wk) return null;
  // A goal already has a lighter week coming.
  if (lightWeeks(st.liftGoals).some((w) => w >= wk && w <= addDays(wk, 14))) return null;
  const s = E.deloadSuggestion(st.workouts, today, st.lastDeloadWeek);
  if (!s) return null;
  const why = s.reason === 'weeks' ? `You've trained ${s.weeks} weeks in a row.` : `${s.exIds.length} lifts have stalled recently.`;
  return h('div.banner.warn', { role: 'region', 'aria-label': 'Deload suggestion' },
    h('strong', 'Deload next week?'),
    h('span.small', `${why} A lighter week (about 60% of the sets, weights down 10%) helps you recover and come back stronger.`),
    h('div.row',
      h('button.btn.small.primary', { type: 'button', onclick: () => {
        store.commit((x) => {
          x.lastDeloadWeek = next;
          if (x.plans[next]) x.plans[next] = E.applyDeload(x.plans[next]);
        });
        toast('Next week will be a deload week');
      } }, 'Plan a deload'),
      h('button.btn.small', { type: 'button', onclick: () => store.commit((x) => { x.dismissed.deload = wk; }) }, 'Not now')));
}

function backupBanner(ctx, { today }) {
  const st = ctx.state;
  const b = backupState(st, st.lastExportAt ? isoDate(new Date(st.lastExportAt)) : null, today);
  if (!b.due) return null;
  if (st.dismissed?.backupReminder && daysBetween(st.dismissed.backupReminder, today) < 7) return null;
  return h('div.banner.info', { role: 'region', 'aria-label': 'Backup reminder' },
    h('strong', b.workouts > 1 ? `${b.workouts} workouts aren't backed up` : 'Back up your data'),
    h('span.small', b.days === null ? 'You haven\'t backed up yet.' : `Your last backup was ${b.days} days ago.`, ' They\'re only on this phone, and iOS can delete them if Safari data is cleared.'),
    h('div.row',
      h('button.btn.small.primary', { type: 'button', onclick: () => doExport(ctx) }, 'Export backup'),
      h('button.btn.small', { type: 'button', onclick: () => store.commit((x) => { x.dismissed.backupReminder = today; }) }, 'Later')));
}

extras.top.push(goalBanner, trialBanner, restingBanner, deloadBanner, coachBanner);
extras.bottom.push(backupBanner);
