# CLAUDE.md

Offline-first gym PWA for iPhone. Read `BRIEF.md` (what) and `PLAN.md` (how) before changing behaviour.

## Hard constraints (never break)
- **No build step, no dependencies.** Plain HTML, CSS, ES modules. `package.json` exists only to name scripts; never add `dependencies`.
- **Static hosting on GitHub Pages under a sub-path.** All URLs relative (`./`, `js/...`). Hash routing only.
- **No backend, accounts, API keys, analytics or AI/LLM calls.** All logic is deterministic rules.
- **Offline-first.** Every shell file is precached by `sw.js`.
- **Data stays on device** (IndexedDB, localStorage fallback). Storage is kg; lb is display only.
- **No calorie counting.** No kcal fields, estimates or wording anywhere (a test enforces this).
- **No Apple Health integration.** Field names and units mirror Health for manual copying.

## Module rules
- `js/engine.js`, `js/stats.js`, `js/schema.js`, `js/charts.js`, `js/units.js`, `js/data.js`, `js/util.js`, `js/loading.js`, `js/csv.js`, `js/sample.js`, `js/bodymap.js`, `js/icons.js`, `js/streak.js`, `js/quick.js`, `js/routine.js`, `js/fill.js`, `js/rotation.js`, `js/away.js`, `js/place.js`, `js/coach.js`, `js/trends.js`, `js/goals.js`, `js/day.js`, `js/figure.js`, `js/howto.js`, `js/ready.js` are **pure and DOM-free**. They take `today`/`now` as arguments, never read the clock or the store. Tested in Node.
- Views (`js/views/*`) render with `h()` from `js/ui.js`, read `ctx.state`, and change state only via `ctx.commit(fn)`. Use `{ silent: true }` for keystroke-level edits so the view does not re-render under the cursor.
- Dates are local `YYYY-MM-DD` strings. Never `new Date('YYYY-MM-DD')`; use `util.parseDate`.

## Layout
- Three tabs: Home, Plan, Progress. Settings sit behind the gear in the top bar (`#/settings`), and its back button returns to the tab it was opened from (`ctx.lastTab`). Strength goals are set and shown in Progress, not Plan. Don't add a tab.
- `js/app.js` boots the store, router and service worker. Views live in `js/views/` (`today`, `plan`, `progress`, `settings`, `history` inside Progress, `workout` overlay, `banners` for Today suggestions, `common` helpers).
- Shared exercise editing (picker, sets/reps/rest list) is `js/views/edit.js`; quick workout flow is `js/views/quick.js`.
- Muscle pictures come from `bodymap.js`, drawn from each exercise's `primary`/`secondary` muscles, so new and custom exercises get one for free.
- How-tos: `js/howto.js` holds steps and start/finish poses for every built-in exercise, drawn by `js/figure.js`. A new library exercise needs an entry (`tests/howto.test.js` fails without one). Show an exercise with `howBtn()` or `exerciseInfo()` from `common.js` so its how-to is always one tap away.
- **Workouts take turns; nothing is tied to a day.** `js/rotation.js` works out whose turn it is from history (`lastDone()`, `upNext()`): not done since `routine.since` first, in the plan's order, then least recent first. It's never stored. A day off changes nothing, so nothing is ever missed. Any change of order by hand (dragging in Plan, picking one in Something else) goes through `reorder()`. What's done today is never next again today, however it's ordered. A workout made on the spot or from an earlier plan counts as the plan's one it matches by muscle (`dayLike()`).
- **How many workouts and how many days a week are separate.** Three workouts can fill five days. Never make one workout per training day. After each has been done once comes a rest day (`restDay()`), counted from `routine.round`: set that whenever a workout is added or taken out. It's derived and never blocks: Train anyway is always there. The rule is shown where it matters, not explained in a tutorial: "Workout 2 of 3" (`roundNow()`) and "Then: Rest day" on Home, a row where it falls in Plan (`untilRest()`), and the finish screen.
- The workout dock's Done button logs **one set**, then starts the rest timer. Never make one tap complete an exercise.
- Rests are `DEFAULT_REST` (30s) until changed. Change them only through `setRest()` (`js/routine.js`), so settings, the plan and planned weeks never disagree.
- Doing a planned workout somewhere else goes through `moveToPlace()` (`js/place.js`): same session id, muscles and sets, for that day only (`session.placedOn`; `planNow()` puts it back the next day). The planned version is kept as `session.usual`, so going back is exact. Never offer it for a test day, and never save a session with `usual` to the routine.
- Time off: `state.away` ranges pause the plan on Home and protect the streak (a week with 3+ days away is skipped by it). The next workout simply waits. `suggestNext()` needs `today` and `dates` to ease weights back after 14+ days off.
- An exercise being rested (`state.resting`) is replaced in planned weeks only, with the original kept as `was`. The routine keeps the original. Use `prefsOf()` for anything that suggests exercises, so rested ones never appear.
- `state.routine` is the one plan: `sessions` in order, no weekdays. Each workout is chosen by muscle (`day.muscles`), filled by `fill.js`, and named after its muscles unless `day.named`. `day.tuned` means exercises were edited by hand: never refill those. `buildWeek` uses the routine as is: never trim or reorder it.
- `state.plans[wk]` for this week is what's been done plus one open session, without a date, per workout in the plan, next first. `ensurePlan()` (`js/views/plan.js`) brings it up to date on every render through `planNow()`, so change the routine, goals or resting and the rest follows: never rebuild by hand. Open ones come from `openSessions()`. A one-off change marks the session `edited`; it waits for its turn, across weeks, until done. Past weeks are never changed; those from before version 9 have dates.
- Only the plan decides what's planned: `buildWeek()` adds no cardio, steps or finishers. Cardio is logged, never scheduled; finished cardio sessions can still be in past weeks. Tests build weeks with `tests/helpers.js`.
- Learned changes to the plan come from `js/coach.js` (rules) and `js/views/coach.js` (screens). Every suggestion shows its evidence and exactly what would change, is asked at most once a week, and stays quiet for 8 weeks after a no. Never add one that acts by itself, and never state it as certain. Change the plan with `applyEdits()` / `changePlan()`; `aim` changes the weekly goal instead. Changes to what's trained can be tried first (`trial` weeks): `state.coach.trials` holds the edits that undo it, one trial runs at a time, and `js/trends.js` judges it.
- Strength goals (`state.liftGoals`, `js/goals.js`): milestones, lighter weeks and the test day are derived from the goal, never stored. The first active goal with `plan: true` sets the lighter weeks (`plan.forGoal`). The test comes forward if its week would run out first. Test-day sets carry `test`, so `exerciseHistory()` ignores them when suggesting weights. Lighter weeks are calendar weeks; read the last one with `lastLighterWeek()`.
- Suggested goals are `suggestGoals()` / `recommend()` (`js/goals.js`), shown in Progress only (`newGoal()`): one for each area of the body, a round number at a realistic pace, quiet for 8 weeks after a no (`dismissed['goal:<exId>']`). They open the goal sheet filled in; nothing starts by itself. A "goal" is always a number with a date. `builder.goal` is the **training style** (reps and sets) and is never called a goal on screen.
- Bodyweight and band exercises are logged by reps: ask `usesWeight(ex, kit)` (`js/units.js`) before showing a weight, and write sets with `setText()`/`setsText()`, never "0 kg". Added weight is opt-in (`addedLine()`). `isBodyweightOnly()` goes by the last session.
- Planks are held for seconds (`isTimed()`, `js/data.js`). Seconds live in `reps`, `repMin` and `repMax`, and a logged one carries `timed: true`. Show counts with `countText()`/`rangeText()`, step with `repStep()`, and check a finished one with `inSeconds()`: holds logged as reps before version 10 are kept but never compared with seconds.
- A plank's Start button runs a hold (`activeWorkout.hold`, `holdState()` in `js/timer.js`): 5 seconds to get into position, a countdown, then it logs the set and starts the rest. It works from timestamps, like the rest timer. Stopping early logs what was held; the row's tick logs one without the timer.
- How ready someone is for a bodyweight exercise is `js/ready.js`, from every lift that trains the same muscles (closest movement counts most) and their weight: `readyFor()` for a first full one, `moreReps()` for more. It's a guess: always word it as worth a try, show the lifts behind it (`liftsList()`), and let real reps decide. `MATCH` holds the closest weighted lift and the share of body weight it takes.
- A bodyweight goal can start from 0. Until the first full rep (`fromNone()`), `goalEdits()` trains the closest weighted lift instead (`buildWith()`), the workout asks for a try when `readyFor()` says so ("Not yet" sets `dismissed['tried:<exId>']`, quiet for 3 weeks), and `moveOn()` asks on Home before small sets of the real thing join the plan. No slow-lowering reps: the owner doesn't want them.
- Lighter sessions (rough days, lighter weeks) mark their sets `eased`, like `test`, so `exerciseHistory()` skips them and the next weight carries on from the usual one. A new `suggestNext()` reason needs `REASON_TEXT` and an explanation in `js/day.js`.
- Weights: `suggestNext()` needs `place` (the profile) and `maxKg`, and never returns more than `maxKg`. Each place keeps its own weights for machines, cables, dumbbells and kettlebells (`historyAt()`); workouts save `place`. The working weight is `mainWeight()`, not the heaviest set. Awkward cases live in `tests/progression.test.js`: add one there before changing a rule.
- Something that hurts uses `painAlternatives()`, never `suggestAlternatives()`: same muscle, different movement. `resting.use: null` means go without.
- Visual system lives in `styles.css` tokens. One role per colour: blue = act or planned, green = done, violet = cardio, gold = records, orange = streak, amber = needs a look, red = destructive. Never reuse one for decoration. Aim for one filled primary button per screen.
- Icons come from `icon()` (`js/icons.js`), never text glyphs like × or ›. Sub-pages set their title and back button with `ctx.setTitle()`. Sheets, focus and what's reachable go through `sheet()`/`syncLayers()` in `js/ui.js`.
- Text sizes are in `rem`: `applyTextSize()` in `js/app.js` scales the root to the iPhone's text size and sets `.big-text` from 1.2x. Check new layouts at 1.5x.
- Home is one screen: the workout whose turn it is, at most one suggestion as a line (`suggestions` in `today.js`, first one wins), then a line each for what's after it, something else and a goal, then the week. Everything done today shows, from the plan or not (`doneCard()`); when the main card is about something else, or only cardio was done, it's a line. After finishing, the only actions are the next session and Quick workout, side by side (`againRow()`): no Something else there. Cardio is logged from Quick workout too. The main card fills spare height with its exercises (`.hero-list`), as many as fit, so there's no blank half. Details open in sheets. Check it fits 390×763 before adding anything. Trends and records belong in Progress.
- Class names are global: check a tone or state name isn't already a component before reusing it.
- Workouts in Plan, and exercises in the plan and during a workout, are reordered by their `.grip` with `dragToReorder()` (`js/ui.js`). Keep the Up/Down buttons and arrow keys working too: dragging can't be the only way.
- Changing what a workout trains is always `musclePick()` tiles (`js/views/edit.js`): `editSession()` (`plan.js`) for the next one, from Home; `editDay()` (`setup.js`) for every time, from Plan; `editMuscles()` (`workout.js`) for a running one. Rules are `pickMuscles()`/`extraFor()` (`js/routine.js`): exercises for muscles that stay are never touched. Don't add a second way.
- Plan setup and editing is `js/views/setup.js`. No gym jargon in names or labels (no "Upper A", "Push", "Pull").
- One streak and no other game (`streak.js`), derived from history, never stored. Weekly goals are dated so changing one never rewrites past weeks. `state.game` holds those goals; the name is from when there was more.
- Removed on purpose, don't bring back unasked: XP, badges, the weight-loss phase, year and month reviews, several people, metrics beyond weight and waist (`BRIEF.md` 7f); weekdays, start times, moving and skipping days, catching up and the calendar export (7k). Old values stay in the data and the CSV exports, so never strip them.
- Suggestions (deload, backup reminder) are always dismissible, never forced.
- In-progress workouts commit with `{ flush: true }`, which also journals them synchronously to localStorage, so nothing is lost if iOS kills the app.
- A finished workout stays in that journal until the database confirms it (`commit(fn, { flush: true, finished: id })`). If the database fails, `db.js` saves to localStorage and reads it back first next time. If saved data can't be opened, `store.init()` throws `DataUnavailable` and the app says so: never start fresh over it. Upgrades keep the old document as `before:<userId>`. Covered by `tests/store.test.js`.
- Each document is `state:<userId>` and `meta` says which is current (`js/db.js`). One person per device now, but keep the format. `store.replace()` keeps the current id.
- Session time estimates include `CHANGEOVER_SEC` per exercise; sessions are capped by `maxExercises()` and never keep one-set exercises.
- `js/sample.js` builds deterministic demo data (Settings > Load sample data); keep it valid (`tests/schema.test.js`).

## Service worker
- When you add, remove or change any shell file, **bump `VERSION` in `sw.js`** and keep the `SHELL` list in sync. `tests/sw.test.js` fails if the list and disk differ.

## Schema
- Changing the state shape: bump `VERSION` in `js/schema.js`, add a `MIGRATIONS[n]` step, extend `validate()` and add a test in `tests/schema.test.js`.

## Commands
- Tests: `node --test` (Node 18+, no installs).
- Serve: `python3 -m http.server 8080` then open http://localhost:8080/.
- Icons: `node tools/make-icons.mjs` (only when the artwork changes).

## Workflow
- Keep the app runnable after every commit. Run the tests before committing.
