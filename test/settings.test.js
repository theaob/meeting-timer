import { test } from "node:test";
import assert from "node:assert/strict";
import { normalize, migrate, meetingConfig, load, save, DEFAULTS } from "../src/settings.js";
import { MINUTE } from "../src/engine.js";

const memory = (init = {}) => {
  const data = { ...init };
  return { getItem: (k) => data[k] ?? null, setItem: (k, v) => (data[k] = String(v)), data };
};

test("defaults are a 15 minute daily for 9 people with 2 minutes to wrap up", () => {
  const s = normalize(null);
  assert.equal(s.kind, "daily");
  assert.deepEqual(s.daily, { minutes: 15, people: 9, wrapUp: 2, perPerson: 0 });
  assert.deepEqual(s, normalize(DEFAULTS));
});

test("bad values are clamped or replaced", () => {
  const s = normalize({ kind: "x", daily: { minutes: -4, people: 500, wrapUp: "abc" }, meeting: { minutes: 1e6 } });
  assert.equal(s.kind, "daily");
  assert.equal(s.daily.minutes, 1);
  assert.equal(s.daily.people, 50);
  assert.equal(s.daily.wrapUp, 2);
  assert.equal(s.meeting.minutes, 600);
});

test("settings from the first version keep the people count and sound choices", () => {
  const store = memory({ "meeting-timer-settings": JSON.stringify({ people: 8, useSpeakers: true, wrapUp: 3, muted: true, voice: false }) });
  const s = load(store);
  assert.equal(s.daily.people, 8);
  assert.equal(s.daily.wrapUp, 3);
  assert.equal(s.muted, true);
  assert.equal(s.voice, false);
  assert.equal(migrate("nope"), null);
});

test("save and load round-trip", () => {
  const store = memory();
  const s = normalize({ kind: "meeting", meeting: { minutes: 45, wrapUp: 5 } });
  save(s, store);
  assert.deepEqual(load(store), s);
});

test("meetingConfig for a daily and for a longer meeting", () => {
  const d = meetingConfig(normalize(null));
  assert.deepEqual(d, { durationMs: 15 * MINUTE, people: 9, wrapUpMs: 2 * MINUTE, perPersonMs: 0, remindersMs: [5 * MINUTE, MINUTE] });
  const m = meetingConfig(normalize({ kind: "meeting", meeting: { minutes: 60, wrapUp: 5 } }));
  assert.deepEqual(m, { durationMs: 60 * MINUTE, people: 0, wrapUpMs: 5 * MINUTE, remindersMs: [5 * MINUTE, MINUTE] });
});
