> **Archived, for history only. Don't build from this.** This is the original brief and its 30 revisions, up to 25 December 2026. The current one is [`../BRIEF.md`](../BRIEF.md).

# Gym PWA: Project Brief

> For Claude Code. Build in the phases at the bottom, commit after each phase, and keep the app runnable at every step. See `PLAN.md` for the implementation plan.

**Revision 2 (2026-11-18):** adds a weight-loss phase driven by exercise only (no calorie counting): weight targets, cardio and step targets, progress measurement and rule-based plan suggestions. New or changed text is marked **[R2]**.

**Revision 8 (2026-12-23):** removes what wasn't earning its place. It overrides anything below that says otherwise. See 7f.

## 1. Purpose
A free, offline-first iPhone app (installable PWA) that:
1. builds my workout plan and gym schedule from what I want to train,
2. logs workouts with a rest timer,
3. tells me what to lift next using rules (no AI),
4. tracks progress over time,
5. **[R2]** helps me lose weight through exercise alone: I set a weight target, it suggests a plan (strength + cardio + daily steps), measures my progress against the target and suggests adjustments week by week. No food logging or calorie counting.

## 2. Hard constraints
- **Free to build, host and run.** Static site on GitHub Pages.
- **PWA, installed via Safari > Share > Add to Home Screen.** No App Store, no native build.
- **No backend, no accounts, no API keys, no AI/LLM calls.** All logic is deterministic rules.
- **Offline-first.** Fully usable with no signal (gyms are often basements).
- **No build step, no dependencies.** Plain HTML, CSS and ES modules. Must run by opening a static server and deploy as-is to GitHub Pages (relative paths, works under a sub-path like `/repo-name/`).
- **Data stays on the device** (IndexedDB). Single user, but keep the data model clean (a `user` profile object, no hard-coded assumptions) so friends could use it later.
- **No Apple Health integration.** Metric fields and units should align with Apple Health so I can copy figures across by hand (I have an Apple Watch).
- **[R2] No calorie counting.** No food logging, no calorie budgets, and no calories-burned estimates. Weight-loss progress is judged only from measured body weight and waist trends.

## 3. Defaults
- Units: **kg** (stored internally in kg; lb is a display setting).
- Theme: **dark first**, with Auto/Light options. Mobile-first, one-handed use, large tap targets, safe-area insets, no hover dependence.
- Mixed training environment: **Gym** and **Home** equipment profiles.

## 4. Core features

### 4.1 Exercise library
- Built-in library of about 80+ exercises.
- Each exercise: id, name, primary muscle, secondary muscles, required equipment tags, compound or isolation, movement pattern, suggested alternatives.
- Muscles: chest, back, shoulders, biceps, triceps, quads, hamstrings, glutes, calves, core.
- Equipment tags: barbell, rack, bench, dumbbell, cable, machine, pullup bar, bodyweight, kettlebell, bands. **[R2]** Plus cardio kit: treadmill, bike, rower, elliptical, stair machine, jump rope, outdoors.
- Library order doubles as preference order (best compounds first).
- User can add custom exercises. Search and filter by muscle and equipment.
- **[R2]** A separate list of about 12 cardio activities (walk, incline treadmill walk, run, bike, rower, elliptical, stair climber, jump rope, hike, kettlebell circuit, bodyweight circuit, swim) with equipment tags, impact level (low/high) and the intensities each suits (steady, intervals). Low-impact activities come first in preference order. User can add custom activities.

### 4.2 Equipment profiles
- **Gym** (everything on by default) and **Home** (default: dumbbells, bench, bodyweight, pull-up bar; **[R2]** plus outdoors; fully editable).
- User can add custom profiles. Each training day is assigned a profile, and the plan only uses exercises available in that profile.

### 4.3 Plan builder (the main feature)
**Inputs**
- Goal mode: **Muscle / Strength / General** (mixed is possible by changing mode between blocks).
- Focus per muscle: **Priority / Maintain / Minimal**.
- Training days this week (2-6): which weekdays, session length (30/45/60/90 min), profile per day (Gym/Home), preferred start time.
- Days vary week to week, so the builder is run per week with the last settings pre-filled.
- **[R2] Weight-loss phase** (on/off, works with any goal mode): when on, the builder also takes cardio days (weekdays, length, profile, start time) and whether to add cardio finishers to lifting sessions, and adds cardio sessions, finishers and a daily step target to the week (see 4.10).

**Rules engine (deterministic, unit-testable pure functions)**
1. **Weekly set targets per muscle**, by goal and focus (direct sets only):

   | Goal | Priority | Maintain | Minimal |
   |---|---|---|---|
   | Muscle | 12-14 | 8 | 4 |
   | Strength | 10 | 6 | 3 |
   | General | 10 | 7 | 4 |

2. **Split by number of days:**
   - 2: Full A / Full B
   - 3: Full A / B / C
   - 4: Upper / Lower / Upper / Lower
   - 5: Upper / Lower / Push / Pull / Legs
   - 6: Push / Pull / Legs x2
3. Spread each muscle's weekly sets evenly across the sessions where it appears. Drop an appearance if it would give fewer than 2 sets.
4. Pick exercises per muscle per session from the active profile's equipment:
   - 1-4 sets = 1 exercise; 5-8 = 2; 9+ = 3, maximum 4 sets per exercise.
   - Compounds first. Rotate exercises between appearances for variety (Strength mode keeps the main lift constant).
5. **Rep ranges and rest by goal:**
   - Muscle: compounds 6-10 reps; isolations 10-15 reps.
   - Strength: compounds 3-6 reps; isolations 6-10 reps.
   - General: compounds 8-12 reps; isolations 10-15 reps.
   - Rest is 30s for everything until changed. The countdown changes it, for one exercise or all, and the plan follows.
6. **Time budget:** estimate session time (about 40s per set plus rest, plus 5 min warm-up). If over the chosen length, remove sets from the lowest-focus muscles first. **[R2]** When a session has a cardio finisher, the finisher's minutes come off the budget before the lifting is fitted.
7. Order each session as compounds first, then isolations, with core and calves last.
8. **Re-balance** whenever I swap an exercise, move a session or skip a day.
9. **Weekly re-plan:** propose next week's plan from what I actually did and apply progression. **[R2]** In a weight-loss phase this includes the weekly review in 4.10.

**Plan UI**
- Week calendar view with sessions as cards. **[R2]** Cardio sessions show as their own cards, and the daily step target is shown on the week.
- Edit a session by swapping exercises (suggest same-muscle, same-equipment alternatives), reordering, adding or removing sets, and moving a session to another day.
- Show planned sets per muscle against target (bars). **[R2]** Plus planned cardio minutes against the weekly cardio target.

### 4.4 Progression and deload
- **Double progression:** when all working sets hit the top of the rep range, add weight (barbell/machine/cable +2.5 kg, dumbbell +2 kg, in lb mode +5 lb) and reset to the bottom of the range. If all sets reach at least the bottom of the range, keep the weight and target +1 rep.
- Pre-fill each logged set with the suggested weight and reps, based on the most recent performance of that exercise.
- **Stall rule:** two consecutive sessions with at least half the sets below the minimum reps suggests a 10% drop on that lift.
- **Deload:** suggest a deload week after 6 consecutive training weeks, or on repeated stalls across lifts. A deload week means about 60% of sets and weights -10%. Show it as a suggestion the user can accept or dismiss, never forced.
- No history for an exercise means no suggestion; the user enters the first numbers.

### 4.5 Workout logger
- Start from today's planned session, or an ad-hoc workout.
- Per exercise: set rows with weight, reps and a done tick. Add or remove sets, swap the exercise, add an exercise, reorder, and add a note.
- Show previous performance and the target next to each exercise.
- Finish saves the workout with duration and detects PRs (estimated 1RM via Epley, plus heaviest weight and rep PRs).
- Workouts can be edited or deleted afterwards.
- Warm-up sets are flagged and excluded from volume and progression.
- **[R2] Cardio entries:** a workout can hold cardio entries (activity, minutes, optional distance in km, optional average heart rate in bpm, intensity: steady or intervals). Start a planned cardio session from Today, log a finisher at the end of a lifting session, or quick-log a cardio entry after the fact (for example, a walk tracked on the Apple Watch). Fields match the Apple Watch workout summary so figures can be copied across.

### 4.6 Rest timer
- Starts automatically when a set is ticked, using the exercise's rest time. Quick chips (30/45/60/90/120/180s) and a manual start.
- Sticky bar with countdown, +15s / -15s, skip.
- **Timestamp-based** (stores end time, never counts ticks), so it stays accurate when the screen locks or the app is backgrounded.
- On finish: audible beep via WebAudio (unlock audio on the first user tap), strong visual flash, and `navigator.vibrate` where available (not supported on iOS Safari).
- **Screen Wake Lock** during an active workout (re-acquire on visibility change).
- When returning to the app after the timer has elapsed, show "Rest over".
- Per-exercise default rest is overridable and remembered.

### 4.7 Calendar export (substitute for push notifications)
- iOS web apps can't schedule local notifications without a server, so export the plan to Apple Calendar.
- Generate a standards-compliant `.ics` file for the planned week/block: one event per session (title, exercise list in the description, duration from session length, start time from the plan, floating local time) with a `VALARM` (default 30 min before, configurable). **[R2]** Cardio sessions are exported as events too.
- Download via Blob so Safari offers "Add to Calendar". Re-exporting should not duplicate events (stable UIDs).

### 4.8 Progress tracking
**Body metrics, manual, dated entries (back-dating allowed)**
- Weekly check-in (about 30 seconds): body weight, resting heart rate, waist (optional). **[R2]** In a weight-loss phase the check-in also asks for the daily step average for the past week (as shown in Apple Health), and waist becomes recommended. The app prompts for 3 or more weigh-ins a week, because the trend needs them.
- Optional fields matching Apple Health: HRV, VO2 max, average sleep, body fat %, plus tape measurements (chest, arms, thighs, hips).
- Units and naming aligned with Apple Health.
- Edit and delete entries.
- **[R2]** Optional profile fields: height (cm) and birth year. They are used only for the BMI sanity check on a weight target and for heart-rate zones.

**Training progress (auto-captured, no data entry)**
- Estimated 1RM per exercise over time, PR history, weekly sets per muscle against target, sessions per week, total volume. **[R2]** Plus weekly cardio minutes against target.

**Views**
- SVG line charts (no chart library) with range selector: 4 weeks / 3 months / 6 months / 1 year / all. Body weight shows raw points plus a 7-day rolling average.
- Targets for any metric or lift, shown as a line on the chart with a progress bar.
- Home weekly summary: sessions done vs planned, PRs hit, change in key metrics vs the previous period. **[R2]** Plus cardio minutes and average steps against their targets.

### 4.9 Settings and backup
- Units (kg/lb), theme, default rest times, alarm lead time for calendar export, equipment profile editor.
- **JSON export/import of all data**, with schema `version` and migration support. Import validates before overwriting.
- Request `navigator.storage.persist()`. Show a gentle "back up your data" reminder if no export in 30 days (iOS can purge storage if the app is deleted or Safari data is cleared).

### 4.10 [R2] Weight loss (exercise only)
**Setting a target**
- Inputs: target weight and either a target date or a pace (0.25 / 0.5 / 0.75 % of body weight per week, default 0.5 %). The start weight is the current 7-day average.
- A feasibility check before the goal is saved:
  - The required pace is computed. Over 1 % of body weight per week is flagged as too fast, and the app offers the date that a 0.5 % pace gives.
  - If height is set and the target BMI would be under 18.5, the app warns.
- The user can also set a waist target.

**Suggested plan (deterministic rules)**
- **Strength training stays in the plan.** Set targets and progression are unchanged, to hold onto muscle while losing weight.
- **Weekly cardio minutes:**
  - Start at the larger of 60 minutes and what the user says they do now.
  - Build by +15 min per week up to 150 minutes.
  - After that, change only through the weekly review, up to a cap of 300 minutes. That range matches the WHO activity guideline of 150-300 minutes of moderate activity a week.
- **How the cardio minutes are spread:**
  - Optional 10-15 min finishers on lifting days (taken out of the session's time budget).
  - The rest goes into standalone cardio sessions on the chosen cardio days, each at least 20 minutes and no longer than that day's length.
  - Activities are picked from the day's equipment profile, low impact first, and rotated for variety.
  - Mostly steady, Zone 2 work. At most one interval session a week, only from week 4 of the phase, and never the day before a lower-body or full-body lifting day.
- **Daily steps:** start at the baseline plus 1,000, capped at 10,000 by default (editable). Change through the weekly review in steps of 1,000.
- **Heart-rate guide:** if birth year and resting heart rate are known, show a Zone 2 bpm range (Karvonen method: HRmax = 208 − 0.7 × age, Zone 2 = resting HR + 60-70 % of the reserve). Otherwise show "conversational pace (RPE 3-4)".

**Measuring progress**
- The weight trend is the least-squares slope over the last 21 days. It needs at least 4 weigh-ins in the last 14 days, or the app asks for more weigh-ins instead of guessing.
- Goal card:
  - start weight, current 7-day average and target
  - % of the way to the target
  - actual pace per week vs target pace
  - projected date at the current trend
- Weight chart: the raw points, the 7-day average, a straight goal line from start to target date, and the target line.
- Waist chart, weekly cardio minutes vs target, average steps vs target.

**Weekly review (suggestions, never forced)**
Once a week, after the check-in, the app proposes one of the following. The user can accept or dismiss it.
- **Need more data:** fewer than 4 weigh-ins in the last 14 days.
- **Do the current plan first:** last week's logged cardio minutes were under 80 % of the plan, or steps were under 90 % of the target. The app doesn't step up a plan that isn't being done.
- **On track:** the pace is at least 75 % of the target pace and no more than 1 % of body weight a week. No change.
- **Step up:** two reviews in a row below 50 % of the target pace (or gaining) while the plan was followed. The app alternates between two changes, within the caps: daily steps +1,000, then cardio +30 min a week.
- **Ease off:** two reviews in a row losing more than 1 % of body weight a week. Cardio −30 min a week. Lifting stays the same.
- **Recomposition:** weight is flat but waist is down at least 1 cm over 4 weeks. The app treats this as progress and doesn't step up.
- **Strength warning:** during the phase, estimated 1RM is down 5 % or more on 3 or more lifts compared with 4 weeks ago. The app suggests easing the pace and keeping the lifting volume.
- **Levers maxed:** steps and cardio are both at their caps and the pace is still too slow. The app offers to move the target date to match the current trend. It says plainly that exercise alone has limits and that diet is outside this app.
- **Goal reached:** the 7-day average is at or below the target. The app offers to end the phase, keep the current cardio and steps as a maintenance plan, and set a new target.

## 5. Navigation
Bottom tab bar: **Today** (planned session, week strip, weekly summary) · **Plan** (builder, calendar, export) · **Progress** (metrics, lifts, volume) · **More** (library, profiles, settings, backup). The active workout is a full-screen overlay with the rest timer pinned. **[R2]** Today also shows the step target, the cardio minutes for the week, and the weekly-review card. Progress gets a Weight goal section.

## 6. Technical spec
- Files: `index.html`, `styles.css`, ES modules (`app.js`, `data.js`, `engine.js`, `db.js`, `charts.js`, `ics.js`, `util.js`, view modules), `manifest.webmanifest`, `sw.js`, icons. **[R2]** Plus `weight.js` (weight-loss rules, pure and DOM-free like `engine.js`).
- `engine.js` must be **pure and DOM-free** so it can be tested in Node. Include a small test script covering split selection, volume allocation, equipment filtering, time budgeting and progression and deload rules. **[R2]** Plus tests for the target feasibility check, cardio allocation, trend calculation and every weekly-review outcome.
- Storage: IndexedDB with a versioned state document. LocalStorage fallback.
- Service worker: cache the app shell, versioned cache name, cache-first with update-on-next-load. Relative paths only so it works under a GitHub Pages sub-path.
- iOS PWA essentials: `apple-mobile-web-app-capable`, status bar style, `apple-touch-icon` (180px PNG), 192 and 512 icons, `viewport-fit=cover`, safe-area padding, `theme-color`, standalone display, prevent double-tap zoom on controls, numeric `inputmode` on weight and rep fields.
- Accessibility: sufficient contrast, labels on inputs, large touch targets.
- Include `README.md` (how to deploy to GitHub Pages and install on iPhone) and a `CLAUDE.md` with these constraints.

## 7. Data model (sketch)
```
state {
  version, user { name, heightCm?, birthYear? },            // [R2] height, birthYear
  settings { units, theme, restDefaults, alarmMinutes, stepCap },  // [R2] stepCap
  profiles [ { id, name, equipment[] } ],
  customExercises [], customActivities [],                    // [R2] customActivities
  plan { weekStart, goal, focus{muscle: priority|maintain|minimal},
         deload, days[{date, profileId, minutes, startTime}],
         sessions[{id, date, name, profileId, exercises[{exId, sets, repMin, repMax, restSec}],
                   cardio[{activityId, minutes, intensity, finisher}] }],   // [R2]
         stepTarget, cardioTargetMin },                                     // [R2]
  workouts [ { id, date, sessionId?, name, durationSec,
               exercises[{exId, note, sets[{kg, reps, done, warmup}]}],
               cardio[{activityId, minutes, distanceKm?, avgHr?, intensity}] } ],  // [R2]
  metrics [ { date, weightKg, restingHr, waistCm, hrv, vo2max, sleepHrs, bodyFatPct,
              stepsAvg, ... } ],                                            // [R2] stepsAvg
  targets { metricOrLiftKey: value },
  weightGoal { active, startDate, startKg, targetKg, targetDate, pacePct,   // [R2]
               baselineSteps, baselineCardioMin, levels{cardioMin, steps},
               cardioDays[{weekday, minutes, profileId, startTime}], finishers,
               reviews[{weekStart, pacePct, kind, changes, accepted}] } | null,
  lastExportAt, lastDeloadWeek
}
```

## 7a. [R3] Overhaul (2026-12-22)
- **Muscle pictures:** every exercise and session shows a flat body map of the muscles worked; each cardio activity has an icon.
- **Done button:** always on screen during a workout. One tap logs one set (reps and weight adjustable first) and starts the rest timer, including after warm-ups (45 s).
- **My plan:** edit any session for this week or every week, or build a plan from scratch (1-7 days, any exercises, sets, reps, rest). Progression and deloads still apply. Switch back to the auto plan at any time.
- **Quick workout:** a stand-alone session from time, muscles and equipment, with shuffle and swap. Not tied to the plan.
- **Home:** weekly-goal ring, level and XP, weekly streak with shields for missed weeks, three weekly quests, muscle map of the week, lift gains and badges. Streaks are weekly so rest days never break them, and XP is capped.
- **Short on time / machine taken:** shorten today's session; swap mid-exercise and keep finished sets.
- **Backup prompt** in the workout summary after 3 or more workouts without a backup.

## 7b. [R4] Plans by muscle, and a week that adapts (2026-12-23)
Replaces the split-based auto plan and the separate "My plan" of R3.
- **Setup:** goal, then days, time and place, then muscles for each day (for example chest & legs, or just chest). Ready-made weeks fill it in; any day can be changed. Exercises are chosen to fit, stay the same each week so weights progress, and can be refreshed, swapped or edited.
- **Names** say what is trained: "Chest & legs", "Back", "Full body".
- **Advice, never blocks:** muscles missing from the week, and the same muscle two days running.
- **Adapting week:** a missed, skipped or shortened workout prompts one suggestion that still covers every muscle: reworked remaining days, or a free day. Time limits hold, back-to-back days for a muscle are avoided, priority muscles go last when room runs out. Quick workouts count.
- What doesn't fit is named, and goes first next week. The usual plan returns the following Monday.
- The muscle map on Home shows done, started, to come and missing.

## 7c. [R5] Pick another workout, and how-tos (2026-12-23)
- **Pick another workout:** Home can swap today's workout for any other in this week's plan, or train on a rest day. The two swap days, for this week only, with undo. Finished workouts can be repeated as an extra. From today's exercise list you can also start with any exercise.
- **How-tos:** every built-in exercise has start and finish diagrams in the flat muscle-map style with worked muscles lit, four short steps and one thing to avoid. Cardio activities have steps and their icon. Custom exercises show muscles and the user's setup notes.
- A how-to is one tap from wherever an exercise appears, including mid-workout and when choosing or swapping. It works offline.

## 7d. [R6] A plan that learns (2026-12-23)
- **Rest timers:** 30 seconds unless changed. Change this rest, this exercise or every exercise from the countdown.
- **Time off:** book it or say so afterwards. Nothing there is missed, streaks hold, and weights ease back in after two weeks or more.
- **This hurts:** rests an exercise and swaps in another for as long as needed.
- **Plan suggestions:** missed days, workouts running long, repeated swaps, stuck muscles, stuck lifts, slipping lifts and goals falling behind. Each shows its evidence and exactly what would change. At most one a week, quiet for 8 weeks after a no, and nothing changes without a yes.
- **Trials:** try a change for 4 to 6 weeks, see whether it worked, then keep it or go back.
- **Strength goals:** up to three, each with milestones, lighter weeks and a test day.
- **On the day:** a light workout doesn't set back the next one (7zb). A set far off the plan offers a new weight. "Why?" explains any weight.
- **Your record:** monthly review, year in review, this time last year, lifetime totals. In Progress, with a dismissible nudge on Home.

## 7e. [R7] Move workouts between days (2026-12-23, replaced by 7k)
- The week is seven fixed days, rest days included. Dropping a workout on a free day moves it; dropping it on another workout swaps the two. Start times stay with the day in a swap.
- **Home:** a "Next" line under today's workout. It and the row of days open "This week", where moves are for this week only, with Undo and "Every week". Past, away and finished days are locked.
- **My plan:** the same layout, for every week. Rest days have a button to add a workout.
- Dragging is never the only way: tap a workout to pick a day, or use the arrow keys.

## 7g. [R9] Edit by muscle (2026-12-23)
- Every workout is tied to its muscles, and there is one way to change them: the muscle tiles, with what's on highlighted. It opens from today's workout, the week list, the plan and the workout itself.
- Adding a muscle adds two exercises (legs: one each) and touches nothing else. Taking one out removes its exercises; tapping again brings the same ones back in place. Sets already done always stay.
- Saved for this week as you go. "Every week" is offered afterwards, not asked.
- On the week list, tapping a workout edits it; Move is inside, for anyone not dragging.

## 7j. [R12] At home today (2026-12-23)
- One tap on today's workout switches it to the other place's equipment. What can be done there stays; the rest becomes the closest exercise for the same muscle. With three or more places it asks which.
- It counts as the planned workout, applies to that day only, and going back restores it exactly.

## 7i. [R11] Three tabs (2026-12-23)
- Home, Plan and Progress. "More" is gone: settings, exercises, equipment and backup are behind the gear, top right, with a dot when an update is ready.
- Progress opens on goals and lifts, then training (with past workouts), then weight. Strength goals moved here from Plan.
- The streak sits on Home's week line, not in the top bar.

## 7h. [R10] One-screen Home (2026-12-23)
- Home fits one screen: the week strip, today's workout (Start, Edit, Shorten), then single lines for something else, what's next, days this week and the main strength goal.
- At most one suggestion at a time, as one line that opens the question. The next one waits its turn.
- "Something else" holds the week's other workouts, quick workout and cardio. The weekly goal, its ring and the muscle map open from the week line.

## 7k. [R13] Workouts take turns (2026-12-23)
Training days vary each week, so workouts no longer have one.
- **Home shows whichever workout is next**, with when it (or its muscles) was last trained. A day off changes nothing: you pick up where you left off.
- Finishing a workout sends it to the back. Doing another one first, from Something else, leaves the rest in order. The order can be dragged in Plan.
- A change on Home is for the next time only, however far off that is, with "Every time" offered afterwards. A change in Plan is for every time.
- How often to train is the weekly goal, asked in setup. It drives the streak and the sets per muscle in a week. After four weeks below it, the app offers a lower one.
- Lighter weeks are still calendar weeks. A strength goal's test comes forward if its week would otherwise run out.
- **Gone:** weekdays and start times, moving and skipping days, catching up on missed workouts, looking through other weeks, and the calendar export.
- The first plan is the old one in weekday order. Past weeks and workouts are kept exactly as they were.

## 7l. [R14] Fewer workouts, and rest days (2026-12-23)
- How many workouts are in the plan is up to the user, and separate from how often they train. Setup suggests three for anyone training five days or more. "Choose" on Plan cuts the list down in one go.
- Once every workout has been done, the next day is a rest day on Home, with "Train anyway". The weekly goal leaves room for it.
- The rest day can be seen coming: Home says "Workout 2 of 3" and lists it under "Then", Plan shows it where it falls in the order, and finishing the last workout says it's next.
- A workout done today is marked "Done today" in Plan and is never "Next" until tomorrow, even after dragging it to the top or making a new plan.
- Home shows everything done today: planned, quick and cardio. Tap one for its details. Quick workout starts from Home in one tap. After finishing, Home offers two things: the next session, or a quick workout. "Something else" is only there before training.
- Home has no blank half: the main card lists its exercises, or the best sets once it's done, the next workout follows, and the week shows its days.

## 7m. [R15] Suggested goals, training style, and reps for bodyweight (2026-12-23)
- "Goal and focus" in Plan is now "Training style": how workouts are built. A goal is always a number with a date, in Progress.
- Progress suggests goals from recent sets: up to three, one for each area of the body, with where you are now, the number and the date. Tap to check, change and start it, or say no to it for 8 weeks.
- Changing the style leaves the reps of a goal lift alone.
- Bodyweight and band exercises ask for reps only. Weight can be added for a belt or vest, and taken off again.
- Plank and side plank ask for seconds: 30 to 60, going up 5 at a time. Ones logged as reps before stay as they were, and don't count towards the longest hold.
- Planks have a countdown: 5 seconds to get into position, then the hold. At zero it beeps, logs the set and starts the rest. Stopping early logs the seconds held.
- A bodyweight goal can start from 0. The plan trains the closest lift with a weight instead (lat pulldown for pull-ups, bench press for push-ups), 3 sets of 6 to 10, twice a week. After the first full rep, Home offers to add small sets of the real thing. Rough guide: 8 weeks to the first, then about one more a month.
- When to try is worked out from every lift for the same muscles: a pulldown of about 0.8 of body weight (one small study: best pulldown is 0.75 to 0.8 of best pull-up), or a bench press of about 0.65 for push-ups (you lift roughly 65 to 75% of yourself). Without those, a 10% gain across the lifts or 6 weeks of training is enough to have a go. Studies differ and so do people, so it always says worth a try. "Not yet" keeps it quiet for 3 weeks.
- For any bodyweight exercise done for reps, the workout suggests more when the other lifts have moved on (half their gain counts, plus any weight lost) since the current best was first reached. At most 3 more at a time.

## 7n. [R16] Insights on Home, and goals you can act on (2026-12-24)
- Home opens with one insight when there is one: what's happening, the numbers behind it, and a button that acts. "Not now" puts it off: 2 weeks for a goal that's behind, 8 weeks for a change to the plan. Nothing replaces it that day. No insight, no card.
- Order: goals with a date, recovery, how a change went, chances to do better, tidying up the plan.
- New ones: ahead of a goal; rests too short; a stuck lift that comes late; an exercise that got easy; a muscle getting too little; training more days than the weekly goal; a first goal worth setting.
- Goals have their own section in Progress, shown first. The main goal shows where you are, where the plan has you by now, and when you'll get there at this pace, with the choices beside it. Doing more is a 4-week trial, checked at the end and never promised to work.
- The finish screen says where the workout leaves the goal.
- Left out: streak warnings, a weekly review, and guesses about sleep or food.

## 7o. [R17] Next weights you can see (2026-12-24)
- Weights already went up by themselves, but only showed mid-workout. Now the finish screen says what goes up next time, or which exercise is nearly there.
- Each lift's page in Progress says its next weight and how many reps away it is. Tap it for its last sessions and what it takes. **[R28]** This was a list at the top of Progress > Lifts. **[R29]** Lifts is now Strength.
- An exercise is "finding your level" for its first 3 sessions, and again after 8 weeks without it.
- No question for each increase: the weight is filled in and can be changed. Nothing on Home.

## 7p. [R18] Choose your own rest days (2026-12-24)
- After a workout, Home says what tomorrow holds, with "Rest instead". On the day, "Rest today" is in Something else. "Going away?" in Plan is now "Time off", and starts at one day.
- The next workout waits: nothing is skipped. A rest day chosen during a round takes the place of the one after it.
- One or two days off are rest days. They don't protect the streak, so the app says how much training the week still needs. Three or more in a week do.
- "Next session" after finishing is now "Do it now", because it read as tomorrow's plan.
- Left out: fixed weekdays, bank holidays, skipping a workout.

## 7q. [R19] What to enter (2026-12-24)
- Barbell weights are the total, bar included. They always were in the sums; now the app says so and adds it up: "40 kg in total: 20 kg bar + 10 each side". A weight lighter than the bar asks whether the bar was counted.
- Dumbbell weights are for one dumbbell. Reps for anything done with each arm or leg are for one side, and both sides make one set.
- It's said where the number is typed ("kg with bar", "kg each", "per arm"), in one line on the exercise, and with an example in How to.
- Nothing already logged is changed: the app can't tell which way it was counted.
- The total lifted counts both dumbbells and both sides, for past workouts too: it's worked out, never stored.
- The side plank timer does the first side, gives 8 seconds to switch, then does the second for as long as the first was held. That's one set.

## 7r. [R20] Fresh exercises, and a sound that works (2026-12-24)
- Opening a workout in Plan has "Shuffle": other exercises for the same muscles, with the same sets, in the same places. It takes the place of "Pick others", which rebuilt the workout, lost changes made by hand and could drop a goal's lift. Lifts a goal or a trial is built on stay.
- Under the exercises, "Worth a try" suggests two others at most, each with what it replaces and why: a movement the plan lacks, a favourite that isn't in it, a change from a smaller exercise done for months, or one never done. "Not now" hides them for 4 weeks. Big lifts aren't offered a change for its own sake, because that's where progress shows.
- The rest sound is switched on with every tap in a workout, so it comes back after leaving the app. Settings has a button to test it. It can't play in silent mode or while the phone is locked.
- Lifts with a goal show it, "Goal: 60 kg by 21 Feb", in the plan, in workouts and wherever exercises are chosen. Ones that carry over say so: "Helps barbell bench press". That's the same movement, or another big lift for the same main muscle. Until a first pull-up, the lift that builds up to it says that. On Home it's "Goal" or "Helps goal" after the name, in words, and the goal's own line starts with "Goal:".

## 7s. [R21] Strength level (2026-12-24)
- One line on Home says how strong the owner is: Weak, Capable, Strong or Powerful, with a bar in four parts and how much stronger they are than when they started. It measures strength and nothing else. It isn't a return of XP or badges: turning up doesn't move it.
- Behind a tap are push, pull, squat and deadlift, each with its own level, the lift behind it and where the next level starts. The overall level is their average.
- Levels are set by estimated one-rep maxes against body weight, for men or women. For a man of 80 kg, Capable, Strong and Powerful start at 60, 80 and 100 kg on the bench press, 55, 75 and 95 kg on a row or pulldown, 80, 100 and 120 kg on the squat and 100, 120 and 160 kg on the deadlift. For a woman of 65 kg: 32.5, 42.5 and 52.5; 32.5, 45 and 57.5; 50, 65 and 80; 60, 80 and 100. They rise with body weight, but more slowly. Published tables disagree, so these are a guide and the app says so.
- The best of the last 12 weeks counts, from at least three sessions of a lift. The app asks once whether to compare with men or women, and for a weight if there isn't one. "Not now" hides it for 4 weeks.
- Everything already on Home stays. While there's an insight, the week, a goal and strength share a line.

## 7t. [R22] Clearer Home (2026-12-24)
- The goal's line says "Goal:", and the green card says how many lifts went up on last time instead of the total lifted, which stays in Details.
- Rest days show as a moon in the week's strip. Home doesn't say how far short of the weekly goal a rest leaves the owner: that's said once, when it's chosen.
- While the strength level is being found, the line says how many sessions are left.
- The date is gone from the top, where the iPhone blurred it, and the title sits lower. The workout after a rest day isn't named twice. Where a goal stands is a whole number, because it's an estimate.
- After a workout, the two buttons are "Next in your plan" with the workout's name, and "Quick workout" with nothing above it. The green card no longer lists exercises: they're in Details.
- "Next in your plan" opens the workout to look at, with Edit and Start workout. One tap never starts a workout unless the button says Start.

## 7u. [R23] Ready-made quick workouts (2026-12-24)
- Quick workout opens on a few to choose from, about 15 minutes and three exercises each. "Choose my own" opens the old setup, with time, muscles and equipment.
- Each goal gets one: its lift, then two exercises for the muscles that help it. They're marked "Recommended".
- If those muscles were trained today or yesterday, it goes last and says so. The same in the week of a goal's test, and in lighter weeks. A goal whose lift is being rested gets none.
- There are always at least two. The others are for the muscles rested longest; with no goals, upper body, legs and full body.
- They're on top of the plan: they count towards the week and the goal, but never take a planned workout's turn. With a fourth exercise added, one counts like any other workout.
- They use the equipment where the plan is, with a switch to the other place. Tapping one shows it first, with Shuffle, Edit and Start. Shuffle never changes the goal's lift.

## 7v. [R24] A schedule you can move around (2026-12-24)
- The plan is one list of cards, workouts and rest days. The top one is next, and after the last it starts again. 2 on 2 off, or 3 on 1 off 2 on 1 off, is just how the cards are laid out.
- Drag any card, rest days too. "+ Rest day" adds one as often as you like. "+ Workout" adds one that's already there again, or a new one. A rest day's cross takes it out, with Undo.
- A workout that comes round twice is one workout: editing it changes both. Taking one out only takes out that card.
- Still no weekdays. Home follows the list. Missing a day changes nothing, except just before a rest day, when it counts as that rest.
- "Rest instead" and "Train instead" are for one day and never change the list: a rest taken early is skipped once and says "Already taken". A workout picked in Something else goes next, the others move back one, and the rest days stay where they are.
- When the rest days leave too few days for the weekly goal, Plan says so and offers to change the goal.
- Everyone's plan starts as it was: their workouts, then one rest day.
- Not built: patterns to pick from, several schedules, dates.

## 7w. [R25] Your plan needs a tweak (2026-12-24)
- For a plan someone made themselves. The app says when something's really wrong, at the top of Plan, and nothing when the plan's fine. No button to press.
- What counts: a goal that isn't trained, a muscle nothing trains, the same muscles hard two days running, a workout far bigger or smaller than the rest, too little for a main muscle.
- Three lines at most, each with what's wrong and what fixing it does. "Fix it" does it in one tap, with Undo. "Not now" hides those for 4 weeks. "See every change" has the detail.
- It changes only what it takes. Workouts change places before a rest day moves or one is added, and a workout is added only when nothing in the plan suits. Goals are put in first, twice each time round where that fits.
- Tried first and turned down as too complicated: a "Balance my plan" button with every change listed and a checkbox for the schedule.
- "Choose which workouts to keep" and the line on what's not in the plan are gone. A workout can be taken out by opening it.

## 7x. [R26] 28 more exercises (2026-12-24)
- 116 in all, each with drawings, four steps, what to avoid and what its numbers mean.
- **Gym (13):** assisted pull-up, dips, Smith machine squat and bench press, trap bar deadlift, T-bar row, close-grip pulldown, machine lateral raise, reverse pec deck, machine hip thrust, back extension, rope hammer curl, cable woodchop.
- **Home (15), all without equipment:** hands-raised, feet-raised and feet-raised pike push-ups, backpack row, backpack curl, face-down arm raise, bodyweight squat, reverse lunge, wall sit, single-leg hip hinge, sliding leg curl, side-lying leg raise, single-leg calf raise, bird dog, hollow hold.
- Home starts with no equipment. Places already saved stay as they are.
- A plan someone has doesn't change. The new ones turn up in search, Shuffle and Worth a try.
- Kit many gyms don't have, and the hardest moves, can always be found but aren't suggested until they've been done once. Stand-ins for having no equipment are never suggested where there's a weight for the same muscle.
- **Assisted pull-up:** the number is help, so it goes down as you get stronger. Records are the least help used, it adds nothing to the total lifted, and it says how close a first full pull-up is.
- Left out: shrugs and the inner-thigh machine (muscles the app doesn't track), and dumbbell exercises for home.

## 7y. [R27] Reach your targets (2026-12-24)
- **Home after a workout:** the next workout is named once. Its button says "Tomorrow", and "Need a break? Rest tomorrow" is a line with the goal and strength.
- **Sets per muscle:** exercises that also work a muscle count for half, in Plan and Progress. Bench press is work for triceps too.
- **Reach my targets:** when muscles are under target, one button shows exactly what would bring them up, in which workouts and how much longer they get. Nothing changes until it's confirmed, and it can be undone.
- Sets come out only for muscles with plenty, never from a goal's lift. If there's no room left, it says which muscles need another workout.

## 7z. [R28] What a record was for (2026-12-25)
- A past workout with a trophy says which lift, the set that did it and what it beat.
- "Lifts with a record" in Progress opens this week's records. Tapping one opens that lift.
- The finish screen uses the same words.
- **Your bests**, at the top of Progress > Lifts: the best set on every exercise in one list, by area of the body, with its date. Tapping one opens its chart. The heaviest is there too when that was a different set.

## 7za. [R29] Overall strength in Progress (2026-12-25)
- Progress opens on **Strength**: how much stronger the owner is overall, in percent since they started, with the last 4 weeks beside it, a graph and their level underneath. It starts after three sessions of one exercise.
- The graph is in kg: what they could lift once on their main lifts. Overall is the average of push, pull, squat and deadlift, the same way the level is an average. A lift started later counts at its first weight, so it's never a jump.
- The percentage covers everything with a weight, each exercise against its own start. Trying something new, dropping an exercise or using another gym's machine doesn't move it. The same number is on Home.
- Buttons above it show one area of the body instead: the same graph for just chest, back, shoulders, arms, legs or core, with only its exercises underneath. An exercise counts for its main muscle.
- The graph shows where the next strength level starts, as a line across it, or in words at the top while it's far off. Overall, chest (from bench press), back (rows, pulldowns and pull-ups) and legs (squat and deadlift) have a level. Shoulders, arms and core don't: there's no fair standard. The places are for the owner's weight now, so where an earlier level was passed is rough.
- Underneath, one list of every exercise by area of the body: best set, how far it's come, and any with no gain for 3 weeks or more. Ones not done for 6 weeks are behind a tap. Each has its own page with its chart, records, next weight and goal.
- This took the place of three ways to the same lift: Your bests, Getting stronger and choosing from a list.
- Goals come second. Check in is only on Weight, with the change on last week. The consistency calendar is gone, because Week by week already shows how often the owner trains.

## 7zb. [R30] Light, Normal or Push (2026-12-25)
- Before the first set, a workout asks how hard to go. **Normal** is the plan as it is and already chosen, so there's nothing to answer. Sets and weights change as it's tapped.
- **Light:** about 15% less weight and one set fewer on each exercise, for form or a rough day. It doesn't count towards the graph, the percentage or the next weights.
- **Push:** one more set on the two main lifts (goals first), and the next weight up on anything within 3 reps of earning it. Too heavy, and it offers the usual weight for the sets left. It isn't offered on a goal's test day or after two weeks off. After three pushed workouts in a row it suggests a normal one.
- None of it shows in a lighter week, which is light already.
- **Lighter on purpose?** Lifting clearly less than usual on Normal is asked about on the finish screen, only then. Yes leaves those exercises out. No, or no answer, counts them.

## 7f. [R8] Less of everything (2026-12-23)
Logging workouts, planning them and progress towards strength goals come first. These are gone:
- **The weight-loss phase** (4.10): cardio and step targets, finishers, planned cardio, weekly reviews and weigh-in nudges. Weigh-ins, the weight chart and a target line stay. Cardio can still be logged.
- **XP, levels, quests, shields and badges.** One weekly streak stays.
- **Your record:** monthly review, year in review, this time last year and lifetime totals. Stalled lifts moved next to Getting stronger.
- **People:** one person per device.
- **Metrics** other than weight and waist, plus height and birth year. Cardio is activity, minutes and intensity.
- **"OK" and "Great"** before a workout. Neither changed anything. How hard to go does (7zb).
- **The generated split.** Every week comes from the user's own plan.

Anything already logged stays in the saved data, in backups and in the CSV exports.

## 8. Out of scope (v1)
AI coach, accounts or sync, PT/client features, Apple Health integration, push notifications, social features, nutrition tracking. **[R2]** Also out: calorie counting, calorie-burn estimates, meal plans, and progress photos.

## 9. Build phases
1. **Scaffold:** PWA shell, manifest, service worker, icons, dark theme, tab navigation, IndexedDB state, JSON export/import. Verify installable on iPhone via GitHub Pages.
2. **Library and engine:** exercise data and `engine.js` with Node tests. **[R2]** Plus cardio activities and `weight.js` with Node tests.
3. **Plan builder UI and calendar export:** inputs, generated week, editing, `.ics`. **[R2]** Plus the weight-loss inputs, cardio sessions and finishers in the week.
4. **Logger and rest timer:** logging, suggestions, PR detection, timer, wake lock. **[R2]** Plus cardio entries and quick-log.
5. **Progress:** check-in, charts, lift progress, volume, targets, weekly summary. **[R2]** Plus the weight goal card, trend and projection, cardio and steps charts.
6. **Polish:** deload suggestions, backup reminder, empty states, accessibility pass, README. **[R2]** Plus the weekly-review flow.

## 10. Acceptance checks
- Installs to the iPhone home screen and launches full-screen offline after first load.
- Selecting 3 days, 45 min, chest Priority, Home profile produces a valid week using only home equipment and fits the time budget.
- Ticking a set starts the rest timer, and it stays accurate after locking the phone for 60s.
- Completing all top-of-range reps on a lift raises the suggested weight next session.
- Exported JSON re-imports to an identical state.
- Exported `.ics` opens in Apple Calendar with alerts, and re-export doesn't duplicate events.
- All engine tests pass in Node with no dependencies.
- **[R2]** Setting a target of 85 → 78 kg in 8 weeks is flagged as too fast and offers a later date at a 0.5 % pace.
- **[R2]** With the weight-loss phase on, 3 lifting days plus 2 cardio days gives a week where planned cardio minutes meet the week's cardio target, finishers fit inside each lifting session's time budget, and cardio uses only each day's profile equipment.
- **[R2]** The weekly review suggests a step-up after two slow reviews when the plan was followed, and suggests "do the current plan first" instead when logged cardio was under 80 % of the plan.
- **[R2]** No screen asks for or shows calories.
