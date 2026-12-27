import { test } from "node:test";
import assert from "node:assert/strict";
import { Meeting, MINUTE, SECOND } from "../src/engine.js";
import { describe } from "../src/describe.js";

const daily = () => new Meeting({ durationMs: 15 * MINUTE, people: 10, wrapUpMs: 2 * MINUTE, remindersMs: [MINUTE] });
const at = (m, ms, opts) => describe(m.snapshot(ms), { kindName: "Daily", ...opts });

test("during a turn: who is speaking, the meeting's time left, and the cue", () => {
  const m = daily();
  m.start(0);
  let d = at(m, 10 * SECOND);
  assert.equal(d.label, "Person 1 of 10");
  assert.equal(d.clock, "1:08");
  assert.equal(d.line, "Daily · 14:50 left");
  assert.equal(d.cue, "");
  assert.equal(d.miniLine, "Daily · 14:50 left");
  assert.equal(at(m, 40 * SECOND).cue, "Wrap up");
  assert.equal(at(m, 60 * SECOND).cue, "Last 20 seconds");
  d = at(m, 80 * SECOND);
  assert.equal(d.clock, "+0:02");
  assert.equal(d.cue, "Time's up, next person please");
  assert.equal(d.miniLine, d.cue);
  assert.equal(d.title, "+0:02 · Person 1");
});

test("paused, last person, wrap-up and overtime", () => {
  const m = daily();
  m.start(0);
  m.pause(SECOND);
  assert.equal(at(m, 2 * SECOND).label, "Person 1 of 10 · Paused");
  assert.equal(at(m, 2 * SECOND).pause, "Resume");
  m.start(2 * SECOND);
  for (let i = 0; i < 9; i++) m.next(3 * SECOND + i);
  assert.equal(at(m, 20 * SECOND).next, "Finish turns");
  m.next(30 * SECOND);
  const w = at(m, 31 * SECOND);
  assert.equal(w.label, "Wrapping up");
  assert.equal(w.cue, "Everyone has spoken");
  assert.equal(w.line, "");
  m.tick(16 * MINUTE + SECOND); // paused for a second
  const o = at(m, 16 * MINUTE + SECOND);
  assert.equal(o.label, "Time's up");
  assert.equal(o.clock, "+1:00");
  assert.equal(o.cue, "Please finish");
});

test("a notice replaces the cue for a moment", () => {
  const m = new Meeting({ durationMs: 30 * MINUTE });
  m.start(0);
  const d = describe(m.snapshot(MINUTE), { kindName: "Meeting", notice: "+1 minute added" });
  assert.equal(d.label, "Meeting");
  assert.equal(d.cue, "+1 minute added");
});
