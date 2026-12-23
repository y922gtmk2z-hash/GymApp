# Gym

A free, offline-first workout app for iPhone, installed from Safari as a web app. It builds a weekly training plan from what you want to train, logs workouts with a rest timer, suggests what to lift next using simple rules, and tracks your progress. Everything stays on your phone. No account, no server, no AI.

- What it does: [`BRIEF.md`](BRIEF.md)
- How it is built: [`PLAN.md`](PLAN.md)

## Using it

1. **Set up my plan** (Home or Plan): pick a goal, your days and time, then the muscles for each day, such as chest & legs or just chest. Start from a ready-made week if you like. Exercises are filled in to fit your time and equipment; tap a day to swap, add or refresh them, or drag them into the order you want. Every week plans itself from then on. If you miss a day or cut one short, the app suggests how to still cover everything that week.
2. **Export** (Plan tab, top right) adds the week to Apple Calendar with an alert before each session.
3. **Home** tab > **Start workout**. Weights and reps are pre-filled from your last session using double progression. Tap the **Done** button after each set: it logs that one set and starts the rest timer. Finish saves the workout and flags PRs. No plan today? **Something else > Quick workout** makes one from your time, muscles and equipment.
4. **Progress** tab: your goals and lifts first, then training and past workouts, then weight. Tap **Check in** to log your weight, and your waist if you like. There is no food or calorie tracking.

More things you can do:

- **Training at home today?** Tap **At home** on today's workout. Exercises you can't do there are swapped for the same muscle, and it still counts as the planned workout. Tap again to go back. It uses the equipment under Settings > Equipment.
- **Do something else:** tap **Something else** on Home to swap in another workout from your week, make a quick one, or log cardio.
- **Change what you train:** tap **Edit** on today's workout (or the pencil during one, or any workout in your week). Its muscles are highlighted: tap to add one or take it out, and the exercises follow. It's for this week unless you choose **Every week**.
- **How-tos:** tap any exercise, or its picture with a **?**, for diagrams, steps and what to avoid. During a workout, tap **How to** beside the exercise.
- **Supersets and blocks:** in Plan > Goals, pair exercises to fit more into short sessions, and set a 4–6 week block with a deload in the last week. Export several weeks to Calendar at once.
- **Rest:** 30 seconds after every set to start with. Tap the countdown to change it, for every exercise or just that one. Your plan follows.
- **Move workouts around:** tap the row of days on Home to see your week. Drag a workout to another day, or onto another workout to swap them. It's for this week only unless you choose **Every week**. My plan works the same way, for every week.
- **Strength goals:** Progress > **Set a goal**, e.g. bench 100 kg by June. The app checks the pace is realistic, adds the lift to your plan twice a week, plans lighter weeks and a test day, and tells you if you're on track.
- **On the day:** feeling rough? Tap **Make it lighter** before the first set. If a set goes much better or worse than planned, you're offered a new weight for the rest. Tap **Why?** beside any weight to see how it was worked out.
- **Plan suggestions:** after a month or so the app notices habits: a day you keep missing, workouts that run long, an exercise you always swap. It shows what it saw and what would change, at most once a week. Nothing changes unless you say yes. After about two months it also spots stuck lifts and signs you need rest. You can try a change for a few weeks, then see if it worked before keeping it.
- **Time off:** Plan > **Going away?** pauses your plan and keeps your streak. After two weeks or more without lifting, weights start lighter and build back up in bigger steps.
- **If something hurts:** during a workout, tap **…** > **This hurts** to swap that exercise out for 2 to 4 weeks. The app asks before bringing it back.
- **In the gym:** −/+ buttons change the weight by the right step, warm-up sets are added to your first big lift, barbell lifts show the plates for each side, and setup notes (seat height, grip) stay with each exercise. Optionally log reps in reserve (in Settings) to fine-tune weight jumps. Interval sessions have a work/rest timer.
- **Your gear:** set the heaviest dumbbell and kettlebell for each equipment profile; progression then adds reps instead of weight you don't have. In the library, star favourites and mark exercises you never want to use.
- **Progress:** your most improved lifts, any that have stalled, a consistency calendar, and bodyweight exercises tracked by reps. Export sets, cardio and check-ins as CSV for a spreadsheet.
- **Your own exercises:** Settings > Exercises > **Add own**. Give it a name, main muscle and equipment; the rest is worked out.
- **Text size:** follows the size set in iPhone Settings.

Want to look around first? **Settings (the gear, top right) > Load sample data** fills the app with 12 weeks of example data (it replaces your data, so use it before you start or after a backup).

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
- **Back up regularly:** Settings > Backup > Export backup. Save the file to Files or iCloud Drive. Import restores it on any device. The app reminds you once 8 workouts aren't backed up, or after 30 days.
- Calendar: Plan > Export to Calendar adds your sessions to Apple Calendar with alerts (iOS web apps cannot send notifications on their own).

## Things to check on your iPhone

These can only be confirmed on a real device:

- Add to Home Screen, then open it in airplane mode: it should launch full screen.
- Start a workout, tick a set, lock the phone for 60 s, unlock: the countdown should be correct (or show **Rest over**).
- Export the week to Calendar, check the alerts, then export again: events should update, not duplicate. If your iOS version duplicates them, delete the old events before re-importing.

## Known iOS limits

- The rest-timer beep can't play while the phone is locked. When you unlock, the timer is still accurate and shows **Rest over**. The beep is also silenced by the ring/silent switch; the screen flash always works.
- Vibration isn't available to web apps on iPhone.
- Keeping the screen awake during a workout needs iOS 18.4 or newer when installed to the home screen.
