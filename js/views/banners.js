// What Home can say, most important first (insight.js shows one). Suggestions only, never forced.
import { toast } from '../ui.js';
import * as store from '../store.js';
import * as E from '../engine.js';
import { addDays, clone, daysBetween, isoDate } from '../util.js';
import { insights } from './insight.js';
import { doExport } from './settings.js';
import { askBackup, backupState } from '../stats.js';
import * as C from '../coach.js';
import { coachInsight, trialInsight } from './coach.js';
import { closerInsight, goalInsight, headingInsight, firstGoalInsight } from './goals.js';
import { lightWeeks } from '../goals.js';
import { lastLighterWeek } from '../rotation.js';
import { restingInsight, wasAwayInsight } from './away.js';
import { tiredInsight } from './balance.js';

/** After "Not now". */
const LIGHTER_QUIET = 21;
/** A lighter week every so often. Quiet if the coach has just asked about recovery. */
function lighterInsight(ctx, { today, wk }) {
  const st = ctx.state;
  const next = addDays(wk, 7);
  if ((st.dismissed?.deload && daysBetween(st.dismissed.deload, wk) < LIGHTER_QUIET) || st.lastDeloadWeek > wk || st.plans[wk]?.deload) return null;
  if ((st.coach?.log || []).some((x) => x.key === 'slip' && daysBetween(x.date, today) < 28)) return null;
  // A goal already has a lighter week coming.
  if (lightWeeks(st.liftGoals).some((w) => w >= wk && w <= addDays(wk, 14))) return null;
  const s = E.deloadSuggestion(st.workouts, today, lastLighterWeek(st, wk));
  if (!s) return null;
  return { key: 'lighter', tone: 'warn', about: 'Recovery', title: 'Time for a lighter week?',
    text: `${s.reason === 'weeks' ? `It's been ${s.weeks} weeks without a lighter one.` : `${s.exIds.length} lifts haven't gone up in 3 weeks or more.`} Fewer sets and a bit less weight helps you recover.`,
    acts: [{ label: 'Make next week lighter', run: () => {
      const was = clone({ lastDeloadWeek: st.lastDeloadWeek, dismissed: st.dismissed });
      store.commit((x) => { x.lastDeloadWeek = next; });
      toast('Next week will be lighter', { action: 'Undo', ms: 7000, onAction: () => store.commit((x) => { Object.assign(x, was); }) });
    } }],
    no: { run: () => store.commit((x) => { x.dismissed.deload = wk; }), say: `Hidden for ${LIGHTER_QUIET / 7} weeks` } };
}

/** Not about training, so it stays a small line of its own, once a week at most, and nothing else asks. */
export function backupLine(ctx, today) {
  const st = ctx.state;
  const b = backupState(st, st.lastExportAt ? isoDate(new Date(st.lastExportAt)) : null, today);
  const { backupReminder: asked, backupLater: later } = st.dismissed || {};
  if (!askBackup(b, { asked, later }, today)) return null;
  if (asked !== today) store.commit((x) => { x.dismissed.backupReminder = today; }, { silent: true });
  return { count: b.workouts === 1 ? '1 workout' : `${b.workouts} workouts`, title: b.workouts > 1 ? `${b.workouts} workouts aren't backed up` : 'Back up your data',
    text: `${b.days === null ? 'You haven\'t backed up yet.' : `Your last backup was ${b.days} days ago.`} They're only on this phone, and iOS can delete them if Safari data is cleared.`,
    save: () => doExport(ctx), later: () => store.commit((x) => { x.dismissed.backupLater = today; }) };
}

const coach = (rules) => (ctx, at) => coachInsight(ctx, at, rules);
// Only worth knowing today, then goals with a date (something better to train before a later date), recovery, how a change went, chances to do better, then tidying up the plan.
insights.push(tiredInsight, wasAwayInsight, goalInsight, closerInsight, headingInsight('late'), coach(C.RECOVERY), restingInsight, lighterInsight, trialInsight, headingInsight('early'), coach(C.PROGRESS), firstGoalInsight, coach(C.HABITS));
