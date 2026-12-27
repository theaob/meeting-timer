# Meeting Timer

A countdown for dailies and longer meetings. Everyone gets a turn, a
"Wrapping up" notice comes near the end, and an alarm sounds when time is up.
It runs in the browser with nothing to install, on a laptop, a meeting-room
screen or a phone on the table. There is also a small Windows app.

**Live:** https://theaob.github.io/meeting-timer/

## A daily

1. Choose **Daily**, set the number of people (and the length, 15 minutes by
   default).
2. The setup shows what everyone gets. For a 15-minute daily with 2 minutes
   kept for wrap-up, 10 people get 1:18 each, 9 get 1:26 and 8 get 1:37.
3. Press **Start**, then **Next person** (or `N`) at each handover.

During each turn:

- halfway through, a soft chime plays and **Wrap up** is shown;
- in the last 20 seconds the clock turns red and blinks, with a short beep;
- when the turn is up, a chime plays and the clock counts the extra time
  (`+0:12`) until someone presses Next.

Wrap-up starts when the planned turns run out, or as soon as the last person
finishes. If the turns run long, wrap-up starts on time anyway and the
people who didn't get a turn are crossed out. The row of numbered chips
shows how long each turn took, in red if it went over.

## A longer meeting

Choose **Meeting** and a length (30, 45, 60 or 90 minutes, or any number).
"Wrapping up" is shown and spoken 5 minutes before the end by default.

## For both

- **Reminders** (5 and 1 minutes left by default) chime and flash the
  screen. The last one chimes the most.
- **Time's up**: a louder alarm, a red screen, and a counter of how far over
  the meeting is, with a beep for every extra minute (can be turned off).
- **+1 min** gives the person speaking another minute, or the meeting when
  nobody is.
- **End** needs two taps, so a stray tap doesn't throw a meeting away.
- Spoken announcements ("Next speaker", "Wrapping up", "Time's up") can be
  turned off under **Options**. **Test sound** checks the room's volume.
- The screen stays on while the timer runs, and the browser tab shows the
  time left.
- Settings are remembered in the browser.

On a Skype or other video call, the person running the meeting shares their
screen with "share computer sound" turned on, so everyone sees the clock and
hears the alerts.

## Small window

On a laptop or desktop, the small-window button (or `P`) moves the timer into
a small window with only the time left, the cue and **Pause / Next**. In
Chrome and Edge it floats above every other window, so it stays visible while
you share your screen or present. Other browsers open it as a normal popup.
Close it, or press ⤢, to go back. It has no +1 min or End buttons, to keep
it small.

To keep the timer to yourself on a call, share one window (your slides)
rather than the whole screen.

## Windows app

`desktop/` is a small Electron app that shows the same page. When you press
**Start**, the window shrinks into the small layout in the top-right corner
and stays above every other window, including full-screen slide shows. ⤢
brings it back to full size and `P` shrinks it again. The timer and alerts
keep running while the window is minimised or covered.

The **Windows app** workflow builds a portable `MeetingTimer-<version>.exe`
(no install needed) on every push and pull request; download it from the
run's artifacts. Pushing a `v*` tag also attaches it to a GitHub release.
The `.exe` isn't code-signed, so Windows SmartScreen warns the first time:
choose **More info → Run anyway**.

To run or build it yourself:

```sh
cd desktop
npm ci
npm start      # run it
npm run dist   # on Windows: writes dist/MeetingTimer-<version>.exe
```

## On a phone

Open the link and use **Add to Home Screen** for an icon that opens full
screen. While a daily runs, **Next person** is a big button along the
bottom.

- **iPhone on silent**: the page asks Safari to treat it as media playback
  (Safari 17 and later), which should let the alerts sound with the silent
  switch on. Press **Test sound** once to check.
- **Vibration**: Android phones also vibrate on every alert, even when
  muted. iPhones don't let web pages vibrate.
- Turn ends, wrap-up and time's up make the whole screen pulse, so they are
  noticed without sound too.

## Keyboard

| Key         | Action                |
| ----------- | --------------------- |
| Space       | Start / pause         |
| N or →      | Next person           |
| P           | Small window          |
| F           | Full screen           |
| M           | Mute                  |
| R           | End the meeting       |

## How it's built

Plain HTML, CSS and JavaScript modules, with no build step, served as-is by
GitHub Pages. Opening `index.html` straight from disk doesn't work (browsers
don't load modules from `file://`); serve the folder instead, for example
with `python3 -m http.server`.

| File               | What it does                                               |
| ------------------ | ---------------------------------------------------------- |
| `src/engine.js`    | How a meeting runs: turns, wrap-up, reminders, overtime. No DOM. |
| `src/describe.js`  | The words on screen for a moment of the meeting.           |
| `src/settings.js`  | Settings saved in the browser, and the meeting they describe. |
| `src/format.js`    | Clock and text formatting.                                 |
| `src/sound.js`     | Tones, spoken announcements and vibration.                 |
| `src/mini.js`      | The small window and the Windows app's compact mode.       |
| `src/app.js`       | Connects all of the above to the page.                     |
| `desktop/`         | The Windows app.                                           |

Tests drive whole meetings through the engine, a second at a time:

```sh
node --test
```
