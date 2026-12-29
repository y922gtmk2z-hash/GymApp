# CLAUDE.md

Offline-first gym PWA for iPhone. Read `BRIEF.md` (purpose, principles and what's out of scope) before changing behaviour. This file is how it's built. `archive/` is history: never build from it.

## Hard constraints (never break)
- **No build step, no dependencies.** Plain HTML, CSS, ES modules. `package.json` exists only to name scripts; never add `dependencies`.
- **Static hosting on GitHub Pages under a sub-path.** All URLs relative (`./`, `js/...`). Hash routing only.
- **No backend, accounts, API keys, analytics or AI/LLM calls.** All logic is deterministic rules.
- **Offline-first.** Every shell file is precached by `sw.js`.
- **Data stays on device** (IndexedDB, localStorage fallback). Storage is kg; lb is display only.
- **No calorie counting.** No kcal fields, estimates or wording anywhere (a test enforces this).
- **No Apple Health integration.** Field names and units mirror Health for manual copying.

## Module rules
- `js/engine.js`, `js/stats.js`, `js/schema.js`, `js/charts.js`, `js/units.js`, `js/data.js`, `js/util.js`, `js/loading.js`, `js/csv.js`, `js/sample.js`, `js/bodymap.js`, `js/icons.js`, `js/streak.js`, `js/quick.js`, `js/routine.js`, `js/fill.js`, `js/rotation.js`, `js/schedule.js`, `js/away.js`, `js/place.js`, `js/coach.js`, `js/trends.js`, `js/goals.js`, `js/day.js`, `js/figure.js`, `js/howto.js`, `js/ready.js`, `js/steps.js`, `js/win.js`, `js/counting.js`, `js/ideas.js`, `js/balance.js`, `js/level.js`, `js/report.js`, `js/mine.js`, `js/suggest.js` are **pure and DOM-free**. They take `today`/`now` as arguments, never read the clock or the store. Tested in Node.
- Views (`js/views/*`) render with `h()` from `js/ui.js`, read `ctx.state`, and change state only via `ctx.commit(fn)`. Use `{ silent: true }` for keystroke-level edits so the view does not re-render under the cursor.
- Dates are local `YYYY-MM-DD` strings. Never `new Date('YYYY-MM-DD')`; use `util.parseDate`.

## One answer to each question
Every place that asks one of these uses the same function. Never work one out a second way, and don't patch a single exercise: `tests/yet.test.js` and `tests/progression.test.js` check the whole library.
- **Was that set better?** `worth()` (`js/stats.js`): estimated max, sets up to 20 reps counting. Records, best sets, trends and strength ask it; the level and a goal in kg stay at 12 reps or fewer. A record beats the best there's ever been and says what it beat (`beat`), from an exercise's third session (`BASELINE`). Lighter sessions (`eased`) make none, unless better than everything before. Marking one eased afterwards needs `recomputeAllPRs()`. What was really lifted comes before an estimate, and an estimate says it's one: "about", in whole numbers.
- **Which weights are there?** `gridOf()` (`js/units.js`): change weights with `nextRung()`, `addIncrement()`, `easeWeight()` or `lighten()`, and the `grid` from `suggestNext()`. Never under the bar (an EZ bar where `eitherBar()` says one can be used), never off the rack. Next one down far too light: same weight, fewer reps (`kept`). Next one up a big jump: more reps first (`repsToEarn()`, reason `earn`), and that's said from the start (`earn` on the suggestion). Reps in the range are what was asked: never call them short.
- **What's the next weight?** `nextFor()` (`js/steps.js`), asked by workouts, goals (`askFor()`), the line on a lift's page (`stepLine()`), the finish screen and today's win. What's promised is what the next workout opens with. It goes by the last time with reps like these (`likeReps()`, inside `historyAt()`), so heavy and light turns of a lift each go up on their own; with none lately, the weight is worked out from the other (reason `range`). It's shown, never asked: the weight is filled in and can be changed. A weight is earned on every set: lighter ones on the way up don't count (`setsMissing()`, reason `all_sets`). A set that was too heavy says what to use instead (`fromHeavy()`, `fit`), and one that was far too light goes up by more than a step, a quarter at most (`tooLight()`, `jump`), during a workout too.
- **How long will it take?** `estimateSessionSec(session, pace)` (`js/engine.js`), with `paceOf()`: this person's extra seconds per set, the middle one of their last 8 workouts, or null before 3. Views show it with `sessionMinutes()`/`aboutTime()`; `planCtx()` carries `pace` to anything that fits a workout to a time (filling, Shorten, Quick workout, `topUp()`). Trims are kept in standard seconds (`roomSec()`), so they undo exactly. A plan that only runs over at someone's own pace isn't a problem to fix: `longWorkouts()` (`js/coach.js`) asks whether to trim it or allow longer.
- **Is today for taking it easy?** `takingItEasy()` (`js/day.js`): a light workout, a lighter week, or the first days back. Anything that asks for more asks this first.
- **Can they do this yet?** `notYet()` (`js/goals.js`), inside `prefsOf()`: pull-ups, chin-ups, dips and Nordic curls are left out until done or picked. Search still finds them. Bodyweight big lifts get 6 to 12 reps in every style.
- **Could that number be a typing slip?** `doubt()` (`js/day.js`): a weight or reps far beyond the best, 525 for 52.5. Ask before it counts (`slip()`, and `settle()` for a whole workout), never correct it alone, and never ask twice about one said to be right.
- **Is it stuck?** `stalledLifts()` (`js/trends.js`): weeks without a gain, never two bad days.
- **How much stronger?** `overall()` (`js/trends.js`), the only source of that percentage. Every exercise with a weight against its own first session, big lifts counting double, so it agrees with the graph in kg. Starting or dropping an exercise, or changing place, never moves it.

## Layout
- Three tabs: Home, Workouts (`#/plan`, called Plan in the code and in this file), Progress. Don't add one. Settings sit behind the gear, and Back returns to the tab it was opened from (`ctx.lastTab`).
- `js/app.js` boots the store, router and service worker. In `js/views/`: `today`, `plan`, `progress`, `settings`, `history` (inside Progress), `workout` (overlay), `insight` and `banners` (the card on Home), `goals`, `coach`, `setup` (making and editing a plan), `edit` (picker and exercise lists), `mine` (My workouts, and what goes in and out of the plan), `quick`, `common` (helpers).
- Muscle pictures come from `bodymap.js`, drawn from `primary`/`secondary` muscles.
- How-tos are in `js/howto.js`, drawn by `js/figure.js`; a new library exercise needs one. They move: `between()` fills in the frames from the two poses, and `movesOf()` has the words and seconds for each half of a rep (lowering 2, lifting 1). One with more than two pictures has its moves in `MANY`. Look at a new one part-way, not just at its ends. `palm` bends a wrist. Two still pictures with Reduce Motion on. Show exercises with `howBtn()` or `exerciseInfo()`, so it's always one tap away.

## Exercises and weights
- Flags in `js/data.js`: `seldom` is found by search but never suggested until done, planned, a goal or a favourite (`quietIds()`, through `prefsOf()`). `noKit` is never suggested where the muscle has a weight (`worthwhile()`). Put new exercises after the staples: order is preference. Home starts with no equipment, so every muscle needs a `BW` option.
- **Forearms are optional**: pickable everywhere, but with no target until picked for extra work (`needsWork()`), so nothing calls them missing. Anything about what a plan should cover uses `MAIN_MUSCLES`.
- Both search boxes use `matchesSearch()`.
- Suggest exercises through `prefsOf()`; lists people choose from use `ruledOut()`.
- **What a number means** is `js/counting.js`: a barbell is the total, bar included (for `EITHER_BAR` exercises `barText()` gives what both bars weigh: never ask which, and don't add an EZ copy of an exercise; the same goes for a dumbbell or a kettlebell, `eitherBell()`, listed with the dumbbell first); dumbbells are the weight of one; one arm or leg at a time counts one side's reps, both sides being one set. Only the total lifted counts both (`timesLifted()`). Say it wherever a number is typed (`weightUnit()`, `repsUnit()`, `barText()`, `countHelp()`). A new dumbbell or one-sided exercise goes in its lists.
- **Assisted pull-ups** (`isAssisted()`): the weight is help, so less is harder. Compare with `isHarder()` and show with `loadText()`, never `>` or a percentage. No estimated max, volume, trend or goal.
- **Bodyweight and bands** are logged by reps: ask `usesWeight(ex, kit)`, write sets with `setText()`/`setsText()`, never "0 kg". Added weight is opt-in (`addedLine()`).
- **Holds** (`isTimed()`) keep seconds in `reps`, `repMin` and `repMax`, with `timed: true` once logged. Use `countText()`/`rangeText()`, `repStep()` and `inSeconds()`: ones logged as reps before version 10 are never compared with seconds. Start runs `activeWorkout.hold` (`holdState()`, `js/timer.js`); side planks do both sides for one set. One with a weight (farmer's hold) goes up by seconds, then weight, and has no estimated max, volume, trend or goal.
- `suggestNext()` needs `place`, `maxKg`, `today` and `dates` (it eases weights after 14+ days off), and never returns more than `maxKg`. Each place keeps its own weights for machines, cables, dumbbells and kettlebells (`historyAt()`). The working weight is `mainWeight()`, not the heaviest set. A new reason needs `REASON_TEXT` and an explanation in `js/day.js`. Add awkward cases to `tests/progression.test.js` before changing a rule.
- Lighter sessions mark sets `eased`, and tests mark them `test`, so `exerciseHistory()` skips both.
- **How ready for a bodyweight exercise** is `js/ready.js`: `readyFor()` for a first full one, `moreReps()` for more. It's a guess: word it as worth a try and show the lifts behind it (`liftsList()`).
- Something that hurts uses `painAlternatives()`, never `suggestAlternatives()`. An exercise being rested (`state.resting`) is replaced in planned weeks only, with the original kept as `was`; `use: null` means go without.

## The plan
- **A schedule of cards, nothing tied to a day.** `routine.cards` (`js/schedule.js`) is the order things come round: workouts, which can be on several cards, and rest days. What's in each is in `routine.sessions`, once. Without cards there's one rest after all the workouts (`cardsOf()`). Keep it to moving, adding and taking out cards.
- **Where someone is comes from history, never stored** (`whereIn()`, `js/rotation.js`), since `routine.from`. A workout done early takes the next one's place, around the rest cards (`bring()`); one that's missed is still next. A rest taken early is skipped once (`had`); a missed day counts as the rest when it was one workout away. Every change to the cards goes through `arrange()`. `routine.pick` goes first until done. A workout made on the spot counts as the one it matches by muscle (`dayLike()`).
- **Rest days** (`restOn()`) never block: Train anyway opens everything (`trainSheet()`), and it stays a rest day until something's started: never store the choice. Show them, don't explain them. A schedule fits `mostOf()` days a week; if the weekly goal is higher, Plan offers to change it (`goalFits()`). Never make one workout per training day.
- **Chosen rests** (`takeRest()`, `js/views/away.js`) are `state.away` ranges of one or two days (`isRest()`). They only make the plan wait: never pausing a goal or protecting the streak, so say what the week still needs (`weekNote()`). Part-way through a run of workouts, one takes the next rest card's place (`dayOff()`).
- **Time off** is a range of 3 days or more (`isAway()`; `isOff()` for any day off). It protects the streak only in weeks with 3+ days away: never say it's safe otherwise.
- `state.routine` is the one plan. Workouts are chosen by muscle (`day.muscles`), filled by `fill.js` and named after them unless `day.named`. `day.tuned` was edited by hand: never refill it. `buildWeek()` never trims or reorders the routine, and adds no cardio, steps or finishers.
- `state.plans[wk]` is what's been done plus one open session per workout, next first. `ensurePlan()` keeps it right on every render through `planNow()`: change the routine, goals or resting, never the week. One-off changes mark a session `edited`, and it waits its turn. Past weeks never change.
- Doing a workout somewhere else is `moveToPlace()` (`js/place.js`), for that day only, with the planned one kept as `session.usual`. Never on a test day, and never saved to the routine.
- Rests in a new plan are `DEFAULT_REST` (90 and 60 seconds) or `SHORT_REST` (30), picked in setup: keep 30 easy to choose. They change only through `setRest()` (`js/routine.js`), and nobody's rests change by themselves. Sessions are capped by `maxExercises()` and never keep one-set exercises.
- Changing what a workout trains is always `musclePick()` tiles: `editSession()` for the next one, `editDay()` for every time, `editMuscles()` during one. Exercises for muscles that stay are never touched (`pickMuscles()`).
- **Shuffle** (`shuffleDay()`) and **Worth a try** (`exerciseIdeas()`, two at most) are in `js/ideas.js`. Neither touches `keepIds()`, both count as edits by hand, always with Undo.
- **Your plan needs a tweak** (`js/balance.js`, `js/views/balance.js`) is one card, only when something's really wrong (`problems()`). `planCheck()` leaves out every change not needed to solve it, so never add a problem for a plan that could just be more even. Goals' lifts are never cut, and workouts change places before a rest moves or is added. A workout that's too long outweighs a muscle or two under target. What couldn't be fixed is in `left`: always say it, and only say "fixed" when it's empty. One fix must be enough, and a plan the app makes must never need one (`madeWell()`). While it's there, and the day it's answered, the coach waits.
- **Sets per muscle**: a whole set for the muscle an exercise is for, half for each that helps (`setShares()`). Plan lists only muscles under target, with "Reach my targets" (`topUp()`) under them: never show a shortfall without a way to act on it.
- **My workouts** (`#/plan/mine`) is every workout there is, and **My plan** (`#/plan`) the ones done regularly. Each is kept once: in `state.routine.sessions` when it's in the plan, in `state.mine` when it isn't. List them with `everyWorkout()` and move them only with `joinPlan()`, `leavePlan()` and `dropWorkout()` (`js/mine.js`). Out of the plan one takes no turns, needs no rest days and counts towards no targets; a finished one has `mine`, and counts as a planned workout only by its muscles (`dayLike()`): say which before it starts (`countsAs()`). When one was last done is `mineDone()`, in the plan or not.
- **Who made it:** `own: true` is one whose exercises they picked; any other gets the spark (`named()`), and changing an exercise or two doesn't lose it. `isTheirs()` is that or one made from answers: never refilled, retargeted or judged by size, and changed by `planCheck()`/`topUp()` only when the app's own can't solve it (`gently()`), with the changes seen first.
- **They're made** by `build()` from five answers, on one screen that fits 390×763 with every answer filled in: don't add a sixth, and say what the app already knows instead of asking. The answers stay on the workout, in the plan too: `muscles`, `minutes`, `kit` (some weights, or `[BARE]` for none; exercises that use them come first, shuffled or not, `lead` in `fill.js`), `heft` (its own reps and rests, `HEFT` in `engine.js`, whatever the training style) and `must`. So anything that picks an exercise for a workout uses `placeFor()` and `styleFor()`, never its place or the training style alone. Weights are shown from `nextFor()` and never stored. Rests and keeping a stand-in change these too. What's done today is `readyMine()`: stand-ins and lighter weeks are never saved into it.
- **Suggest one** is `suggestWorkout()` (`js/suggest.js`): of a few ideas, the one that leaves the plan with least to fix, and why. When nothing much is missing it says so. Nothing's kept until it's added.
- Say **My workouts** and **My plan**, never "suggested" for a workout. The main button on Home is **Today's workout**: the next in the plan, whoever made it.
- **Workouts outside the plan count for recovery** (`tiredNext()`, `js/balance.js`): when one yesterday was hard on muscles the next workout trains hard, Home offers another first, or a rest when none is easier on them. The plan's own workouts are spaced already, so it never asks about those, and it never changes anything by itself.
- What's rarely changed is behind More (`moreRow()`).
- **Learned changes** come from `js/coach.js`. Each shows its evidence and exactly what would change, at most once a week; after a no, that kind (the key up to its `:`) is quiet for 8 weeks. None acts by itself or is stated as certain. Apply with `applyEdits()`/`changePlan()`. Trials (`state.coach.trials`) hold the edits that undo them, one at a time, judged by `js/trends.js`. `undoEdits()` needs `ctx` for anything beyond sets and swaps.

## Goals (`state.liftGoals`, `js/goals.js`)
- A "goal" is always a number with a date. `builder.goal` is the **training style** and is never called a goal on screen.
- Milestones, lighter weeks and the test day are derived, never stored. Never ask for less than they've done (`weeksAhead()`). The first active goal with `plan: true` sets the lighter weeks (`plan.forGoal`), which are calendar weeks (`lastLighterWeek()`).
- Goals keep a day between two workouts with the same lift, rest cards counted (`twiceRound()`, `daysApart()`). All end through `finishGoal()`: `endEdits()` says what stays in the plan before the tap, with Undo.
- Where one is heading is `outlook()`, and what to do about it `goalOptions()` (`js/coach.js`). It's only behind when the plan and the pace both say so. Put off on Home, it's back after 2 weeks (`late:<id>`).
- Mark exercises from `goalRole()` with `goalLine()`, or `goalTag()` where only a name fits (not on Home's main card). Always say "Goal" in words. Smaller exercises aren't marked.
- Suggested ones are `suggestGoals()`/`recommend()`: quiet for 8 weeks after a no (`dismissed['goal:<exId>']`), and nothing starts by itself. Never for a lift that's short of its reps or easing back (`struggling()`).
- A bodyweight goal can start from 0. Until a first full rep (`fromNone()`) it trains the closest weighted lift (`buildWith()`), a try is asked for when `readyFor()` says so (`dismissed['tried:<exId>']`, 3 weeks), then `moveOn()` asks before the real thing joins the plan.

## During a workout
- Done logs **one set** (`logSet()`), then starts the rest. The panel is the only place a set is logged or changed; the list above is one line per set (`setLines()`), and tapping one puts it in the panel (`pick()`). Correcting one never restarts the rest. Don't put weights, reps or ticks back in the list. Only a past workout has fields to type in (`setTable()`).
- **A set below the range** offers less for the rest (`surprise()`), and the sets after it start from what was done (`follow()`), never from the number just missed. The finish screen says what's next for it (`fellShort()`, `shortCard()`).
- **A drop set (`drop: true`) is part of the set before it**, right after it in `sets`. Ask `isMain()` for sets in their own right: only the total lifted counts drop sets. Its button is beside Done on every set with a weight, never on a condition. What's typed is in `set.then`; it starts from `dropFor()`. Never planned or suggested.
- **The first time with a barbell** starts at the bar (`barOnly()`), and `buildCard()` offers the next step up after each good set. Anything else starts blank, a lift for either bar too: never guess a first weight.
- **How hard today** (`feelCard()`): Light (`ease()`), Normal or Push (`push()`), before the first set. Normal is what `nextFor()` promised. Change `activeWorkout.before` only through `setFeel()`, and pass exercises added later through `fitFeel()`. Never offer Push on a test day, after a layoff or in a lighter week. Ask `isLight()`: `feel: 'rough'` is an old name for light. `wentLight()` finds what to ask "Lighter on purpose?" about at the end.
- **Today's win** (`winOf()`, `js/win.js`): the one thing most worth getting, or nothing. Said on Home, over the set that decides it (`winSet()`), when it's got, and first on the finish screen. Never more than the plan fills in, never stored, no count of wins.
- **Records** are always said in words: the set and what it beat (`recordText()`, `recordsCard()`, `recordsSheet()`). Never a trophy or a count without a way to see what it's for. The finish screen shows the one most worth knowing (`rankedPRs()`).
- **Quick workout** opens on ready-made ones (`readyMade()`, `js/quick.js`): three exercises each, always at least two to choose from. A goal trained lately, in its test week or in a lighter week goes last and says why. They carry `extra`, so three exercises or fewer never count as a planned workout (`turns()`).
- Commit with `{ flush: true }`, which also journals to localStorage in case iOS kills the app. If Finish was forgotten, it ended at the last set logged (`endOf()`).
- **A past workout** is changed, or added when it was never logged (`logPast()`), in the same screen, and saved or left: never minimised half done. One from the plan gets `pastId()`, so it takes its turn as if logged that day, and `putWorkout()` puts it in place by date and works the records out again.
- `unlockAudio()` runs on every tap in a workout: iPhones only switch sound on as a finger lifts, and off again when the app is left.

## Home
- One screen: check it fits 390×763, with and without an insight, before adding anything. The strength bar, the insight, the workout whose turn it is, other ways to train side by side (`ways()`: My workouts, Something else, Rest today; after a workout, Rest tomorrow and Do more), a goal, then the strip of days. With an insight the strip folds into half a line. Trends and records belong in Progress.
- **Everything is said once.** The strip never names today (`said`): the main card or the Done today line does. The goal has no line while the insight is about it, and goal lifts aren't tagged on the main card.
- **The strength bar** (`strengthBar()`) is always at the top, straight under the greeting, whatever else is there.
- **One insight at most** (`js/views/insight.js`): what's happening, the numbers behind it, a button that acts on it and a way to put it off. Never fill the space, never add one without an action. `insights` (`banners.js`) is the order. Once one's answered nothing takes its place until tomorrow (`answeredToday()`), except a goal reached. The button is one tap only when it says exactly what will change (`act`).
- **Backups** are a small line, not an insight: after 3 workouts, then every 8 or once a month, one day a week at most (`askBackup()`).
- **The strip of days** (`weekCard()`; `dayStrip()`, `common.js`): a week ahead, no further, and two weeks back. The dates are a forecast (`daysAhead()`), never stored. Ones past the weekly goal are faint (`pastGoal()`), never today's. Tapping a day shows it underneath (`dayDetail()`), tapping that opens its exercises (`lookSheet()`), and tapping the day again closes it. An empty past day offers to add a workout (`pastSheet()`). It's the only place Home says what's coming: while it's folded, it's a tap away.
- The main card fills spare height with its exercises (`.hero-list`), so there's no blank half. Another day's exercises leave out what only holds today (At home, Shorten).
- Only a button in a sheet, or the main card's, starts a workout: anything that names one opens a sheet first.
- My workouts (`ownWorkouts()`: every workout, next one first) and resting have their own buttons, so Something else has only Quick workout and cardio. With no workouts it says Create workout. On a rest day all of them are in Train anyway, and mid-workout there are none.
- Everything done today shows (`doneCard()`), without a list of exercises. Afterwards there's Rest tomorrow and Do more (`moreSheet()`). Never say how far a rest leaves someone from the weekly goal unless they're choosing one (`weekNote()`).

## Progress
- Four sections: Strength, Goals, Training, Weight. Check in is only on Weight; waist and a weight target show only once used. Ranges show only once there's more than 3 months.
- **Strength** is `overall()`, the graph, then **one** list of exercises (`liftsCard()`). The chips narrow both to one area of the body. Each opens its own page (`renderLift()`), and Back returns to the same spot. Don't add another list of lifts. **History** (`historyCard()`, `sessionsOf()`) is under the graph: every session, lighter ones too, with that day's estimate.
- **The graph is in kg**, never percent (`strengthGraph()`): the lifts the level goes by (`mainLifts()`), averaged. **Every graph with an estimate** has a line for the heaviest really lifted (`y`: any set of a rep or more, except warm-ups, drop sets and lighter sessions) and the estimate shaded above it (`est`), evened out by `smooth()` in `js/charts.js`: only the drawing, and never the first or last. Numbers anywhere else aren't evened out, and levels and `overall()` go by the estimate. A lift counts at its first weight from the start, so starting one is never a jump. Levels are drawn across where they fit (`levelsFor()`), and the number for the next one is given once.
- **The level** is `strength()` (`js/level.js`): Weak, Capable, Strong or Powerful, over push, pull, squat and deadlift, from the last 12 weeks against `STANDARDS` by body weight, never stored. It needs `settings.standards`, a body weight and three sessions each of two movements. Lifts in `like` are rough conversions, used only without the real one. Always show the numbers behind it. Chest, back and legs have their own (`AREA_MOVES`); shoulders, arms and core have no sound standard: don't make one up.

## Look and words
- Tokens are in `styles.css`. One role per colour: blue = act or planned, green = done, violet = cardio, gold = records, orange = streak, amber = needs a look, red = destructive. One filled primary button per screen.
- Class names are global: check one isn't taken before using it.
- Icons come from `icon()`, never text glyphs. Sub-pages use `ctx.setTitle()`. Keep the top bar's padding: iPhones blur what's under the clock. Sheets and focus go through `sheet()`/`syncLayers()` (`js/ui.js`).
- Text is in `rem`: `applyTextSize()` follows the iPhone's text size and sets `.big-text` from 1.2x. Check new layouts at 1.5x.
- Reordering by `.grip` uses `dragToReorder()`. Keep the Up/Down buttons and arrow keys working too.
- No gym jargon ("Upper A", "deload", "est. max"). Suggestions can always be put off.

## Data
- One streak and no other game (`streak.js`), derived from history. Weekly goals are dated (`state.game`), so changing one never rewrites past weeks.
- What was removed on purpose or turned down is in `BRIEF.md` 5: don't bring it back unasked. Its old values (`rir`, body measurements) stay in the data and the CSV exports: never strip them.
- A finished workout stays in the journal until the database confirms it (`{ flush: true, finished: id }`). If the database fails, `db.js` saves to localStorage and reads that first next time. If saved data can't be opened, `store.init()` throws `DataUnavailable`: never start fresh over it. Upgrades keep the old document as `before:<userId>`.
- Documents are `state:<userId>`, and `meta` says which is current (`js/db.js`). One person per device now, but keep the format. `store.replace()` keeps the current id.
- **Export for Claude** (`report()`, `js/report.js`) is a text file, never a call to anything. It's read by something that's never seen the app: names, never ids, and `reading()` says what each number means, so a new way to log needs a line there.
- `js/sample.js` builds the example on the first screen. Keep it valid.

## iPhone limits
- The installed app has its own storage, which iOS clears if the app is deleted. Backups are the only protection.
- Nothing runs while the phone is locked, so timers work from timestamps and say "Rest over" on return. There's no beep then, or in silent mode.
- No vibration. Keeping the screen on needs iOS 18.4 once installed: check for it and fail quietly.
- Save files through the share sheet (`js/share.js`): downloads are unreliable in an installed app. Share the file alone: a title or text is saved as a second file. A backup is always one file with everything in it.
- Number fields need text of at least 16px, or the page zooms, and must accept a comma as well as a point.
- The home screen icon is `apple-touch-icon`, not the manifest's.

## Service worker
- When you add, remove or change any shell file, **bump `VERSION` in `sw.js`** and keep the `SHELL` list in sync. `tests/sw.test.js` fails if the list and disk differ.

## Schema
- Changing the state shape: bump `VERSION` in `js/schema.js`, add a `MIGRATIONS[n]` step, extend `validate()` and add a test in `tests/schema.test.js`.

## Commands
- Tests: `node --test` (Node 18+, no installs). Build plans and weeks in them with `tests/helpers.js`.
- Serve: `python3 -m http.server 8080` then open http://localhost:8080/.
- Icons: `node tools/make-icons.mjs` (only when the artwork changes).

## Workflow
- When what the app does changes, edit the line in `BRIEF.md` that describes it, and `README.md` if using it changes, in the same commit. Never add revision sections. Rules and numbers go here or in the code, not in the brief.
- Something new on Home replaces something, or doesn't go in.
- Keep the app runnable after every commit. Run the tests before committing.
