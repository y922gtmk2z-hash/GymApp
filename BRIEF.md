# Gym app: brief

What the app is for, what it does and what it leaves out. How it's built, and the exact rules, are in [`CLAUDE.md`](CLAUDE.md). How to use it is in [`README.md`](README.md). Earlier versions are in [`archive/`](archive/).

**Keep this current:** when something changes, edit the line that describes it. Don't add revisions underneath.

## 1. Purpose
A training partner for getting strong again. It does three things:
1. **Says what to do next:** which workout, which exercises, what weight.
2. **Logs it fast,** mid-set, one-handed, tired and with no signal.
3. **Shows you're getting stronger,** in real numbers, and how your goals are going.

It's for one person, on one iPhone, training at a gym and at home on days that change every week.

## 2. Principles
- **Minimal.** Few steps, one thing at a time. If a screen feels busy, something comes off it.
- **Anything added has to earn its place.** A new thing on Home replaces something, or doesn't go in. The same question is worth asking everywhere else.
- **It suggests, you decide.** Every suggestion shows why, can be put off, and changes nothing without a tap. Changes can be undone. The next workout and its weights are filled in, and can always be changed.
- **Say it only when it's worth acting on.** No insight means no card. No problem with the plan means no message.
- **Honest.** Estimates are called estimates. Nothing is promised to work. Progress is strength, never turning up.
- **Plain words.** No gym jargon. Say "Goal", not a symbol.
- **One answer to each question.** Every screen uses the same rule, so two of them never disagree. Problems are fixed for every exercise, not one at a time.

## 3. Hard limits
- Free to build, host and run: a static site on GitHub Pages, added to the iPhone home screen.
- No build step and no dependencies.
- No server, accounts, keys, analytics or AI. Everything is fixed rules.
- Works fully offline.
- Data stays on the phone, with a backup file you can export and restore, and a readable one to give to an AI by hand.
- No food or calorie counting, and no Apple Health connection. Calories burned are a rough estimate, only in Progress. Units match Health, so numbers can be copied by hand.

## 4. What it does

### The plan
- **A schedule of cards,** workouts and rest days, that repeats from the top. Cards can be moved, added and taken out. No weekdays: miss a day and the same workout is still next.
- **Workouts are built from muscles,** to fit the time and equipment, and stop at what's worth doing: about 15 to 20 sets in an hour, never three presses in a row or squats and deadlifts together. Finishing early is fine. How long they take is learned from the last few. Exercises can be swapped, shuffled, reordered or picked by hand.
- **Training style** (fitness, muscle or strength) sets the reps and sets. Some muscles can get extra work. Forearms are there to pick, but never expected.
- **It speaks up when something's really wrong:** a goal nothing trains, the same muscles hard two days running (full-body workouts get a rest day between them), a workout that's far too big. One tap fixes it, and it says what it couldn't fix. Only muscles short of their target are listed, and one button shows what would get them there.
- **A plan the app makes needs no fixing.**
- **My workouts is everything there is to do,** whoever made it. A spark marks the ones the app made. **My plan** is the ones done regularly, in order, with rest days. Any workout can go in the plan or come out of it, and be done on any day.
- **Making one:** answer a few questions, on one screen and already answered: what to train, what equipment, how long, how heavy, and anything it must have. The app chooses the exercises, or they can be picked by hand. Weights and reps are filled in from what's been lifted before, worked out again each time. A heavy workout and a light one each go up on their own.
- **Making a plan:** let the app build it all, or choose what goes in. It can suggest one more workout, made for what the plan is missing, and says why.
- **The app looks after the whole plan,** whoever made the workouts. It changes its own first, and never someone's own without showing what would change. Workouts outside the plan don't count towards rest days or targets, but if one tired the muscles that are up next, it offers a different workout first the day after.
- **Real life:** do today's workout at home (shorter, rather than six kinds of push-up), take a rest day or train on one, book time off, or swap out an exercise that hurts.

### The workout
- Forgot to log one? Tap the empty day on Home. The date and sets of any workout can be changed.
- One tap logs one set and starts the rest timer. Rest is 90 seconds after big lifts and 60 after small ones, 3 minutes and 90 seconds when training for strength, or 30 seconds when that's chosen in setup or since.
- Drop set, beside Done, adds more reps at a lighter weight to any set, and one tap logs both. It adds to the total lifted, never to weights, records or levels.
- Sets are logged and corrected in one place, the panel at the bottom. Tap a set in the list to bring it there.
- **Weights and reps are filled in** from the second time. The first time, barbell lifts start with the bar and build up. Reach the top of the reps on every set and the weight goes up next time. Working up to a weight, or finding one far too heavy or light, is used to find the right one sooner. Only weights that exist are suggested. A big jump is earned with a few extra reps first.
- **Stopped early?** What's done is saved, and the same workout can come round again next.
- **A set that falls short** brings an offer of less weight for the rest, and the finish screen says what happens next time.
- **Today's win:** the one set most worth getting, such as one more rep that earns the next weight. It's said on Home, on that set and at the finish. When nothing's close, nothing's said.
- **Light, Normal or Push** before the first set. Light sessions don't count against you.
- **A number that can't be right is asked about** before it's saved, such as 525 kg after 50.
- It says what each number means: with the bar, for one dumbbell, for one side. For curls and the like, which can be done with a barbell or an EZ bar, it says what both weigh and never asks which one.
- Bodyweight exercises ask for reps. Holds are timed: counting up the first time, then down from what you're aiming for.
- Every built-in exercise has a moving picture, steps and what to avoid. Hard moves, such as pull-ups, aren't suggested until they've been done or chosen.
- **Quick workout:** about 15 minutes, ready-made for your goals and for what's rested, or choose your own. One worth doing again can be saved to My workouts.

### Goals
- A goal is a number with a date, such as bench press 60 kg by June. Up to three at once. It's reached when it's really done, never on an estimate.
- The plan trains it, with a day between, lighter weeks and a test day. The app says where it's heading and what can be done about it.
- It suggests goals from recent lifts, with a realistic number and date, and never for a lift that's having a hard time.
- A bodyweight goal can start from none: it trains the closest lift until a first full rep is likely. For a pull-up that's the assisted machine, with less help as you get stronger.
- When a goal ends, it says what stays in the plan.

### Progress
- **Overall strength,** one graph at a time: the level first, then how much stronger in percent over the dates on show, a line for each main lift, the average of those, and all the weight lifted, week by week. All cover the same dates, back to the start.
- **One area of the body** has its percentage and a graph in kg: a line for the heaviest really lifted, and a shaded, evened-out estimate of what you could lift once.
- **Strength level:** Weak, Capable, Strong or Powerful for your weight, with the lifts behind it. On its graph it has a decimal, so 2.5 is half-way to the next.
- **One list of exercises:** best set, how far it's come, and whether it's stuck. Each has its own page: what was really lifted first, then the estimated max, as a guide, which counts every set and never drops for one day of fewer reps. Its history is under the graph: every date, with the sets.
- Records say what was lifted and what it beat. They start from an exercise's third session, and on small exercises only more weight counts.
- **Sessions:** the latest workouts, sessions, cardio and about how many calories were burned each week, and sets per muscle. A past workout's details say about how many each exercise took.
- One weekly streak, based on a weekly goal that rest days don't break.

### Home
One screen, no scrolling: how strong you are, at most one insight, today's workout, then the other choices (one of my own, something else, or rest today), and the days: what's planned on each for a week ahead, and what was done by scrolling back. Days past the weekly goal are faint, so three days a week never looks like six. The dates ahead are a forecast. They move along when a day is missed. Nothing is said twice.

### Secondary
Body weight, waist and cardio can be logged. They don't drive the plan.

## 5. Out of scope
- **Never:** AI coaching in the app, accounts or sync, food tracking or calorie targets, Apple Health, push notifications, social features, several people on one phone, progress photos.
- **Built, then removed. Don't bring back unasked:** the weight-loss phase with cardio and step targets, points, badges, quests and shields, monthly and yearly reviews, weekdays and start times, catching up on missed workouts, calendar export, and body measurements other than weight and waist. Anything already logged is kept in the data and exports.
- **Considered and turned down:**
  - Schedule patterns, presets or a "days on, days off" setting: moving cards is simpler.
  - A "Balance my plan" button with a list of changes to tick.
  - A list of next weights in Progress, and a question for each increase.
  - Slow-lowering reps for a first pull-up.
  - Stretches added to workouts.
  - A fourth tab for goals.
  - Reps left after each set: an extra tap every set, and the reps done already set the weight. It was built, then removed.
  - One long Progress page in place of its four sections.
  - Strength levels for shoulders, arms and core: there's no sound standard.

## 6. How to tell it's working
- Nothing on Home needs scrolling at 390 × 763, with or without an insight.
- Starting the next workout takes two taps at most, and logging a set as planned takes one.
- What the app says goes up next time is what the next workout opens with, on Normal.
- The rest timer is right after the phone has been locked.
- The app opens and works in airplane mode.
- Nothing is lost if the app closes mid-workout. A backup restores everything, only a real one can, and a restore can be undone.
- Going up in weight never looks like getting weaker, and nothing is called stuck or on track before there's enough to know.
- A new plan hits none of the app's own warnings.
- Calories burned are always "about", only in Progress, and never a target.

Most of these are covered by the tests (`node --test`). The timer after locking and airplane mode need checking on the phone.
