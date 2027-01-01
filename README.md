# Gym

A free workout app for iPhone that works offline. It says which workout is next, fills in the weights, logs your sets, and shows how much stronger you're getting. Everything stays on your phone. No account, no server, no AI.

- What it's for, and what it leaves out: [`BRIEF.md`](BRIEF.md)
- How it's built: [`CLAUDE.md`](CLAUDE.md)

## Using it

1. **Set up my plan:** choose a training style, how often and how long you train, your rests, and the muscles for each workout. The app fills in the exercises. Had the app before? Tap **Restore backup** instead.
2. **Today's workout** on Home starts the one the app suggests: weights and reps are filled in. Tap **Done** after each set to log it and start the rest timer. If you get fewer than planned, the next set starts from what you just did.
   - **Drop set:** carrying on at a lighter weight? Tap **Drop set** beside **Done**, set the second weight and reps, then tap **Done** once for both. It starts from the weight you dropped to last time. Forgot one? Tap the set in the list, then **Add a drop set**.
3. **Progress:** how much stronger you are, every exercise, your goals, past workouts and weight.

### Your plan
- **Schedule:** a list of cards, workouts and rest days, that repeats from the top. Drag to move one, or add and take out as many as you like. Miss a day and the same workout is still next.
- **Your days:** Home shows what's coming on each day for the next week, if you keep to your plan. Miss one and the rest move along. Tap a day for a summary, then tap the summary for its exercises, which you can also do today instead. A faint day is extra: your weekly goal is met by then. Scroll back to see what you did.
- **Change a workout:** **Edit** on Home changes the next one. In Workouts, changes are for every time. Tap muscles to add or take them out (forearms too), or **Shuffle** for other exercises.
- **Needs a tweak:** when something's really wrong, Workouts says so. **Fix it** puts it right, and **See every change** shows how. Only muscles under target are listed: **Reach my targets** shows what would get them there, and the line below opens the full table.
- **Training style** (Workouts > **More**): fitness, muscle or strength, extra work for some muscles, paired exercises for short sessions, or a 4 to 6 week block.
- **My workouts** (Workouts > **My workouts**) has every workout, and a spark marks the ones the app made. **Create workout:** say what to train (or **Choose for me**), what equipment you've got, how long, how heavy and anything it must have, then tap **Build it**, or **Pick my own** to choose the exercises yourself. Each exercise comes with a weight worked out from what you've lifted before, and one you haven't done is set on its first set. Turn on **Add to my plan** to do it regularly. Start any of them, any day, from **My workouts** on Home.
- **My plan** is the ones you do regularly, in order. **Add** puts in one of your workouts, a new one or a rest day, or tap **Suggest one** for a workout made for what your plan is missing. Tap a workout to change it, take it out of the plan (it stays in My workouts) or delete it. The app keeps an eye on the whole plan, and asks before changing a workout you added.
- **At home today?** Tap **At home** on Home. Exercises change to ones you can do there, for that day only. With fewer worth doing, it's shorter.
- **Rest days and time off:** tap **Rest today** on Home, or **Rest tomorrow** after a workout. Fancy training on a rest day? **Train anyway** offers any of your workouts, a quick one or cardio, and it stays a rest day until you start. Longer breaks go in Workouts > **More** > **Time off**: weeks with 3 or more days away don't break your streak, and weights start lighter after two weeks.

### In the gym
- **Light, Normal or Push:** choose before the first set. Light has less weight and a set fewer, and doesn't count towards your strength. Push adds a set to your two main lifts and tries the next weight where you've nearly earned it.
- **Weights:** reach the top of the reps on every set and the weight goes up next time. If you worked up to a weight, it asks for that weight on every set before going up. If a set was far too heavy or far too light, it goes straight to a weight that fits. Where the next weight is a big jump, a few extra reps come first, and it says how many. Tap **Why?** to see how a weight was worked out.
- **First time with an exercise:** barbell lifts start with just the bar, and the app offers the next step up after each set. For curls and everything else, enter a weight you can control. From the second time on, weights are filled in.
- **What to enter:** barbells are the total with the bar. For curls and skull crushers that can be an EZ bar (the zigzag one, usually 7 to 10 kg). Dumbbells are the weight of one. For one arm or leg at a time, count one side's reps. On an assisted pull-up machine, enter the help it gives.
- **Today's win:** Home names the one thing most worth getting, such as "1 more rep on barbell row". The app points at the set that decides it, and says when you've got it.
- **Typed it wrong?** A weight or reps far beyond your best is checked with you before it's saved.
- **Finishing early?** The app says how many sets are left. Stop before halfway and it can put the same workout next again.
- **Too heavy?** As soon as a set falls below its reps, the app offers a lighter weight for the rest. The finish screen says what happens next time.
- **Fix a set:** tap it in the list, change it in the panel at the bottom, then **Save**. **…** adds or takes out sets.
- **Forgot to log a workout?** Tap that day on Home, then the workout you did. Change the date or sets of any other from Progress > Sessions > **Edit workout**.
- **Rest:** 90 seconds after big lifts and 60 after small ones (3 minutes and 90 seconds for strength), or 30 seconds for everything if you pick it in setup. Tap the countdown to change it for that exercise or all of them, or use Settings > During a workout.
- **Bodyweight:** only reps are asked for. Tap **Add weight** for a belt or vest. Planks have a timer: it counts up the first time, then down from your target.
- **How to:** a moving picture at the speed to lift, steps and what to avoid, for every built-in exercise.
- **Something hurts?** Tap **…** > **This hurts** to swap that exercise for a few weeks.
- **How long it takes:** after three workouts, times go by your own pace, so they get closer to what your workouts really take.
- **Short on time?** Tap **Shorten** for fewer sets, or **Something else** > **Quick workout** for one of about 15 minutes. Quick ones are extra: your plan carries on where it was. **Save to My workouts** keeps one to do again.

### Goals and progress
- **Goals:** Progress suggests some, or set your own, such as bench press 60 kg by June. The app trains it, plans lighter weeks and a test day, and says when you'll get there. Ahead or behind, it offers what to do about it. Lifts for a goal are marked.
- **Can't do a pull-up yet?** Set a goal and put 0 for what you can do now. The plan puts assisted pull-ups first (or lat pulldowns, if your gym has no machine for it), brings the help down as you get stronger, and asks you to try one when you're close.
- **Overall strength** has five graphs. Tap to switch:
  - **Level:** your strength level over time, from 1 (Weak) to 4 (Powerful). 2.5 is half-way from level 2 to level 3.
  - **Gain:** how much stronger you are than when you started, across all your exercises with a weight.
  - **Lifts:** a line each for your push, pull, squat and deadlift lifts, in what you really lifted.
  - **Average:** the average of those lifts. The shaded part is about what you could lift once.
  - **Volume:** all the weight you've lifted, with a bar for each week.

  All five go back to when you started. After a month you can choose 1 month, 3 months, a year or since you started. Gain then says how much stronger you are than back then.
- Tap Chest, Back, Shoulders, Arms, Legs or Core for just that. Tap an exercise for its graph, next weight, history and records. Tap a date in its history to see or correct that workout.
- **Level:** Weak, Capable, Strong or Powerful, for your weight, at the top of Home. It's a guide: published standards differ.
- **Sessions:** your latest workouts, and sessions, calories or cardio for each week. Calories are a rough guide to what you burned on top of resting: good for comparing your own weeks, not for deciding what to eat. Tap a workout to see about how many each exercise took.
- **Weight:** tap **Check in** to log it, and your waist if you like.
- **Suggestions:** one card at a time on Home. **Not now** puts it off. No card means nothing needs you.

### Settings (the gear, top right)
- **You:** your sex, height and year of birth, all optional. Sex is for your strength level, and all three make calories a bit closer.
- **Equipment:** what each place has, and its heaviest dumbbell and kettlebell. Home starts with none.
- **Exercises:** add your own, star favourites, and mark any you never want.
- **Export for Claude** (in Backup): your goals, plan and every workout in one readable file. Attach it to a chat with Claude, or any other AI, to ask what's working and what to change. It has your weight and notes in it, and goes nowhere unless you share it.
- **Spreadsheet export:** sets, cardio and check-ins as CSV files.

Want to look around first? Tap **Example** on the first screen for 12 weeks of example data. **Settings > Erase all data** clears it, once you've typed ERASE in capitals.

## Run it locally

No install or build step. From the repository folder:

```sh
python3 -m http.server 8080
```

Open http://localhost:8080/. Any static file server works.

Run the tests (Node 18 or newer, no packages needed):

```sh
node --test
```

## Deploy to GitHub Pages

1. Push the repository to GitHub.
2. Go to **Settings > Pages**.
3. Under **Build and deployment**, set **Source** to **Deploy from a branch**, pick `main` and `/ (root)`, and save.
4. After a minute the app is live at `https://<your-user>.github.io/<repo-name>/`.

All paths are relative, so it works under the repository sub-path as is. The `.nojekyll` file stops GitHub from processing the files.

**Updating:** push to `main`. The app checks for a new version on launch and when you come back to it, and shows **Update ready > Reload**. If you miss that, close and reopen the app, or tap **Update ready** in Settings (the gear shows a dot). If you change any app file, bump `VERSION` in `sw.js` so phones pick up the change.

## Install on iPhone

1. Open the GitHub Pages URL in **Safari** (it must be Safari).
2. Tap **Share**, then **Add to Home Screen**, then **Add**.
3. Launch it from the home screen icon. It opens full screen.
4. Open it once with a signal so everything is cached. After that it works with no signal at all.

## Your data

- Data is stored on the phone in the app's own storage. Deleting the home-screen app or clearing Safari website data deletes it.
- **Back up regularly:** Settings > Backup > **Export backup** makes one file with everything in it. Save it to iCloud Drive. On a new phone, open the app and tap **Restore backup** on the first screen. Restoring over what's there can be undone straight after. The app reminds you after your first 3 workouts, then after every 8 or once a month.

## Things to check on your iPhone

These can only be confirmed on a real device:

- Add to Home Screen, then open it in airplane mode: it should launch full screen.
- Start a workout, tick a set, lock the phone for 60 s, unlock: the countdown should be correct (or show **Rest over**).

## Known iOS limits

- The rest-timer beep can't play while the phone is locked. When you unlock, the timer is still accurate and shows **Rest over**. The beep is also silenced by the ring/silent switch (test it in Settings > During a workout); the screen flash always works.
- Vibration isn't available to web apps on iPhone.
- Keeping the screen awake during a workout needs iOS 18.4 or newer when installed to the home screen.
