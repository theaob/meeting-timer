import { test } from "node:test";
import assert from "node:assert/strict";
import { Meeting, planTurns, MINUTE, SECOND, FINAL_MS } from "../src/engine.js";

const daily = (people, extra = {}) =>
  new Meeting({ durationMs: 15 * MINUTE, people, wrapUpMs: 2 * MINUTE, remindersMs: [5 * MINUTE, 1 * MINUTE], ...extra });

/** Steps a meeting second by second, collecting the events it fires. */
function run(m, from, to, step = SECOND) {
  const events = [];
  for (let t = from + step; t <= to; t += step) {
    for (const e of m.tick(t)) events.push({ ...e, at: t });
  }
  return events;
}
const types = (events) => events.map((e) => e.type);

test("a 15 minute daily splits evenly after keeping 2 minutes for wrap-up", () => {
  const cases = { 8: "1:37", 9: "1:26", 10: "1:18" };
  for (const [people, each] of Object.entries(cases)) {
    const p = planTurns({ durationMs: 15 * MINUTE, wrapUpMs: 2 * MINUTE, people: Number(people) });
    const s = p.perPersonMs / SECOND;
    assert.equal(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`, each);
    assert.ok(p.fits);
    assert.ok(p.wrapUpAtMs >= 2 * MINUTE && p.wrapUpAtMs < 2 * MINUTE + people * SECOND);
  }
});

test("10 people: 78 s each, wrap-up starts with exactly 2:00 left", () => {
  const p = planTurns({ durationMs: 15 * MINUTE, wrapUpMs: 2 * MINUTE, people: 10 });
  assert.equal(p.perPersonMs, 78 * SECOND);
  assert.equal(p.wrapUpAtMs, 2 * MINUTE);
});

test("a fixed per-person time that doesn't fit leaves no wrap-up", () => {
  const p = planTurns({ durationMs: 15 * MINUTE, wrapUpMs: 2 * MINUTE, people: 10, perPersonMs: 2 * MINUTE });
  assert.equal(p.fits, false);
  assert.equal(p.wrapUpAtMs, 0);
});

test("turns are never shorter than 15 seconds", () => {
  assert.equal(planTurns({ durationMs: MINUTE, people: 50 }).perPersonMs, 15 * SECOND);
});

test("each turn cues halfway, in the last 20 seconds and at the end", () => {
  const m = daily(10);
  m.start(0);
  const ev = run(m, 0, 78 * SECOND);
  assert.deepEqual(types(ev), ["turn-half", "turn-final", "turn-end"]);
  assert.equal(ev[0].at, 39 * SECOND);
  assert.equal(ev[1].at, 78 * SECOND - FINAL_MS);
  assert.equal(ev[2].at, 78 * SECOND);
});

test("the snapshot goes amber halfway, red and blinking at the end, then overtime", () => {
  const m = daily(10);
  m.start(0);
  assert.equal(m.snapshot(10 * SECOND).phase, "ok");
  assert.equal(m.snapshot(40 * SECOND).phase, "warn");
  const last = m.snapshot(70 * SECOND);
  assert.equal(last.phase, "critical");
  assert.equal(last.final, true);
  const over = m.snapshot(90 * SECOND);
  assert.equal(over.phase, "over");
  assert.equal(over.clockMs, -12 * SECOND);
  assert.equal(over.final, false);
});

test("a whole daily on time: everyone speaks, wrap-up, time's up, overtime", () => {
  const m = daily(10);
  m.start(0);
  let t = 0;
  const handovers = [];
  for (let i = 0; i < 9; i++) {
    run(m, t, t + 78 * SECOND);
    t += 78 * SECOND;
    handovers.push(...m.next(t));
  }
  assert.equal(handovers.length, 9);
  assert.equal(handovers[8].isLast, true);
  // The last turn runs out exactly when wrap-up is due.
  const ev = run(m, t, 15 * MINUTE + 2 * MINUTE);
  assert.deepEqual(types(ev), ["turn-half", "turn-final", "turn-end", "wrapup", "reminder", "end", "overtime", "overtime"]);
  assert.equal(ev.find((e) => e.type === "wrapup").at, 13 * MINUTE);
  assert.equal(ev.find((e) => e.type === "reminder").msLeft, MINUTE);
  const s = m.snapshot(15 * MINUTE + 2 * MINUTE);
  assert.equal(s.stage, "wrapup");
  assert.equal(s.over, true);
  assert.equal(s.clockMs, -2 * MINUTE);
  assert.ok(s.turns.every((x) => x.status === "done"));
});

test("pressing Next after the last person starts wrap-up early", () => {
  const m = daily(3);
  m.start(0);
  m.next(10 * SECOND);
  m.next(20 * SECOND);
  const ev = m.next(30 * SECOND);
  assert.deepEqual(ev, [{ type: "wrapup", reason: "everyone-spoke" }]);
  assert.equal(m.snapshot(30 * SECOND).turn, null);
  assert.equal(m.snapshot(30 * SECOND).clockMs, 15 * MINUTE - 30 * SECOND);
  // The scheduled wrap-up doesn't announce it a second time.
  assert.ok(!types(run(m, 30 * SECOND, 14 * MINUTE)).includes("wrapup"));
});

test("when the turns run long, wrap-up cuts in and the rest are skipped", () => {
  const m = daily(10);
  m.start(0);
  m.next(5 * MINUTE); // person 1 talked for 5 minutes
  const ev = run(m, 5 * MINUTE, 13 * MINUTE);
  assert.ok(types(ev).includes("wrapup"));
  const s = m.snapshot(13 * MINUTE);
  assert.equal(s.stage, "wrapup");
  assert.deepEqual(s.turns.map((x) => x.status).slice(0, 3), ["done", "done", "skipped"]);
  assert.equal(s.turns[0].over, true);
  assert.equal(s.turns[1].over, true);
});

test("pausing stops both clocks", () => {
  const m = daily(10);
  m.start(0);
  m.pause(10 * SECOND);
  assert.deepEqual(run(m, 10 * SECOND, 10 * MINUTE), []);
  m.start(10 * MINUTE);
  const s = m.snapshot(10 * MINUTE + 5 * SECOND);
  assert.equal(s.turn.elapsedMs, 15 * SECOND);
  assert.equal(s.meetingLeftMs, 15 * MINUTE - 15 * SECOND);
});

test("Next while paused keeps the new turn paused", () => {
  const m = daily(4);
  m.start(0);
  m.pause(5 * SECOND);
  m.next(20 * SECOND);
  assert.equal(m.snapshot(60 * SECOND).turn.elapsedMs, 0);
});

test("+1 min gives the speaker more time and re-arms their cues", () => {
  const m = daily(10);
  m.start(0);
  run(m, 0, 80 * SECOND);
  m.addMinute(80 * SECOND);
  assert.equal(m.snapshot(80 * SECOND).turn.leftMs, 58 * SECOND);
  const ev = run(m, 80 * SECOND, 138 * SECOND);
  assert.deepEqual(types(ev), ["turn-final", "turn-end"]);
});

test("+1 min in overtime takes the meeting out of overtime", () => {
  const m = new Meeting({ durationMs: 2 * MINUTE });
  m.start(0);
  run(m, 0, 2 * MINUTE + 10 * SECOND);
  m.addMinute(2 * MINUTE + 10 * SECOND);
  const s = m.snapshot(2 * MINUTE + 10 * SECOND);
  assert.equal(s.over, false);
  assert.deepEqual(types(run(m, 2 * MINUTE + 10 * SECOND, 3 * MINUTE)), ["end"]);
});

test("a longer meeting: reminders, wrapping up at 5 minutes, end, overtime beeps", () => {
  const m = new Meeting({ durationMs: 30 * MINUTE, wrapUpMs: 5 * MINUTE, remindersMs: [10 * MINUTE, 5 * MINUTE, MINUTE] });
  m.start(0);
  assert.equal(m.snapshot(0).stage, "open");
  const ev = run(m, 0, 33 * MINUTE);
  assert.deepEqual(
    ev.map((e) => e.type + (e.strength ? e.strength : "") + (e.minutes ? e.minutes : "")),
    ["reminder2", "wrapup", "reminder3", "end", "overtime1", "overtime2", "overtime3"],
  );
  assert.equal(m.snapshot(21 * MINUTE).phase, "warn");
  assert.equal(m.snapshot(29.5 * MINUTE).phase, "critical");
});

test("waking from sleep fires only the latest cue", () => {
  const m = new Meeting({ durationMs: 30 * MINUTE, remindersMs: [10 * MINUTE, 5 * MINUTE, MINUTE] });
  m.start(0);
  assert.deepEqual(m.tick(29.5 * MINUTE), [{ type: "reminder", msLeft: MINUTE, strength: 3 }]);
  assert.deepEqual(m.tick(29.6 * MINUTE), []);
  const d = daily(10);
  d.start(0);
  assert.deepEqual(d.tick(78 * SECOND), [{ type: "turn-end", index: 0 }]);
});

test("time running out mid-turn ends the turn and skips the rest", () => {
  const m = new Meeting({ durationMs: 2 * MINUTE, people: 3, perPersonMs: 2 * MINUTE });
  m.start(0);
  const ev = run(m, 0, 2 * MINUTE);
  assert.ok(types(ev).includes("end"));
  const s = m.snapshot(2 * MINUTE);
  assert.equal(s.turn, null);
  assert.deepEqual(s.turns.map((x) => x.status), ["done", "skipped", "skipped"]);
});

test("nothing happens before Start", () => {
  const m = daily(10);
  assert.deepEqual(m.tick(5 * MINUTE), []);
  assert.deepEqual(m.next(5 * MINUTE), []);
  assert.equal(m.snapshot(5 * MINUTE).clockMs, 15 * MINUTE);
});
