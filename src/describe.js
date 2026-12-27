// Turns a meeting snapshot into the words on screen. Shared by the main
// view and the small window, and tested on its own.

import { formatClock } from "./format.js";
import { FINAL_MS } from "./engine.js";

/**
 * notice: a short message from a recent event ("5 minutes left"), shown in
 * place of the usual cue for a few seconds.
 */
export function describe(snap, { kindName = "Meeting", notice = "" } = {}) {
  const { turn } = snap;
  let label;
  if (snap.over) label = "Time's up";
  else if (turn) label = `Person ${turn.index + 1} of ${turn.count}`;
  else if (snap.stage === "wrapup") label = "Wrapping up";
  else label = kindName;
  if (snap.started && !snap.running) label += " · Paused";

  const clock = formatClock(snap.clockMs);
  const meetingLeft = formatClock(snap.meetingLeftMs);

  // The second line: how the whole meeting is doing while someone speaks.
  let line = "";
  if (turn) line = `${kindName} · ${meetingLeft} left`;
  else if (snap.over) line = `${kindName} is over time`;

  let cue = "";
  if (turn) {
    if (turn.leftMs <= 0) cue = turn.isLast ? "Time's up" : "Time's up, next person please";
    else if (turn.leftMs <= FINAL_MS) cue = "Last 20 seconds";
    else if (turn.elapsedMs >= turn.durationMs / 2) cue = "Wrap up";
  } else if (snap.over) cue = "Please finish";
  else if (snap.stage === "wrapup" && snap.wrapUpReason === "everyone-spoke") cue = "Everyone has spoken";
  if (notice) cue = notice;

  // The small window has room for one line under the clock: the cue if
  // there is one, otherwise the meeting's time left.
  const miniLine = cue || line;

  return {
    label,
    clock,
    line,
    cue,
    miniLine,
    next: turn && turn.isLast ? "Finish turns" : "Next person",
    miniNext: turn && turn.isLast ? "Finish" : "Next",
    pause: snap.running ? "Pause" : "Resume",
    title: `${clock} · ${turn ? `Person ${turn.index + 1}` : snap.over ? "Time's up" : label}`,
  };
}
