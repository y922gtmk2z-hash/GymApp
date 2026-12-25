> **Archived, for history only. Don't build from this.** This is an early review of the screens, most of which have changed since.

# UX review

The core journey works and is unchanged: **Home > Start workout > tap Done once per set > rest > Finish > reward**. The problem was hierarchy. Every screen gave everything the same weight, so the next action had to be hunted for.

Method: 43 screens and sheets walked at 390 px in both themes, repeated at 320 px, plus an automated accessibility scan (axe-core) and scripted runs of the main flows.

## Results

| | Before | After |
|---|---|---|
| Accessibility violations, dark / light (13 screens) | 40 / 71 | 0 / 0 |
| Plan, full scroll length | 1,968 px | 1,439 px |
| Progress > Body | 2,364 px | 1,374 px |
| Progress > Training | 2,678 px | 2,200 px |
| Progress > Lifts | 1,554 px | 1,530 px (now includes most improved lifts) |
| Home | 2,177 px | 1,555 px |

Lengths use the built-in sample data at 390 px. No real users were tested.

## Findings and what was done

### 1. The next action wasn't the loudest thing
- **Home** led with XP; today's session came second, with four competing buttons. Now: week strip, then today's session with one primary button and three equal secondary ones. Level and quests moved below. Most improved lifts and badges moved to Progress, where a tap on a lift opens its chart.
- **Rest** showed a small clock beside a Done button at full strength. Now the clock leads, and Done dims until rest is over (it still works). The logged set and its Undo no longer get cut off.
- **Plan** gave finished days as much room as today. Now each day is one row that opens on tap. Today is outlined with Start in view.

### 2. Colour didn't mean one thing
- "Done" was blue on the muscle map and calendar, green elsewhere. Most volume bars were amber, so nothing stood out.
- Now one role each: blue = act or planned, green = done, violet = cardio, gold = rewards, orange = streak, amber = needs a look, red = destructive.

### 3. Charts were hard to read
- Volume bars had no shared scale or target. They now share one scale with a tick at the target.
- Charts can be dragged to read any value. The range picker sits under the chart it controls.
- Duplicate metric pickers and overlapping Training cards were merged. Lifts open on the most improved, not the first alphabetically.

### 4. It felt like a web page, not an app
- Text characters stood in for icons. There is now one icon set.
- Sheets have a grab handle, swipe down to close, and a closing animation.
- More is grouped, with live hints such as backup status. Sub-pages have a back button.
- Light theme put white iPhone status text on a pale bar. It now has a dark strip behind it.

### 5. Bugs found on the way, now fixed
- Escape closed every open sheet at once.
- Opening a sheet could focus a form field, which can raise the keyboard.
- Older check-ins couldn't be opened or edited.
- Target progress changed when you changed the chart's date range.
- Remaining jargon in labels: "RIR", "Compound", "Isolation", "1RM".

### 6. Adding your own exercise asked for expert terms
- "Movement pattern" is gone; the app works it out from the name, muscle and type. It matches the built-in library at least 94% of the time (a test enforces this), and it only affects variety and swap suggestions.
- "Primary" and "secondary" muscles are now "Main muscle" and "Also works". Big and small lifts are explained.

### 7. Text ignored the iPhone's text size
- It now follows Settings, up to 1.5x (1.2x on the narrowest phones). At large sizes, side-by-side controls stack so nothing is cut off.

## Check on a real iPhone
Tested in Chromium only. These depend on iOS:
1. Text size: Settings > Display & Brightness > Text Size, then return to the app. Tested with a simulated value, not a real iPhone.
2. Status bar text in light theme, from the Home Screen icon.
3. Swiping a sheet down by its header.
4. The rounded number font (other systems fall back to the normal one).
5. Reaching Done with a thumb mid-set.

## Still to do: watch someone new use it
The one thing a screen review can't tell you. Ask one or two people who haven't seen the app. It takes about 10 minutes each. Say nothing while they try:
1. "Set up a plan for three days a week." *Watch:* do they finish without asking what a word means?
2. "Start today's workout and log two sets." *Watch:* do they tap Done once per set, and notice the rest clock?
3. "You logged the last set by mistake." *Watch:* do they find Undo?
4. "The machine is taken." *Watch:* do they find Swap?
5. "Are you getting stronger?" (load sample data first). *Watch:* do they go to Progress > Lifts?

Fix anything that stops someone.
