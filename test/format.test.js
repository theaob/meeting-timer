import { test } from "node:test";
import assert from "node:assert/strict";
import { formatClock, formatSpoken, parseMinutesList } from "../src/format.js";

test("formatClock counts down, then up in overtime", () => {
  assert.equal(formatClock(15 * 60000), "15:00");
  assert.equal(formatClock(15 * 60000 - 1), "15:00");
  assert.equal(formatClock(59_001), "1:00");
  assert.equal(formatClock(0), "0:00");
  assert.equal(formatClock(-500), "0:00");
  assert.equal(formatClock(-42_000), "+0:42");
  assert.equal(formatClock(3_723_000), "1:02:03");
});

test("formatSpoken", () => {
  assert.equal(formatSpoken(5 * 60000), "5 minutes");
  assert.equal(formatSpoken(60000), "1 minute");
  assert.equal(formatSpoken(30000), "30 seconds");
});

test("parseMinutesList", () => {
  assert.deepEqual(parseMinutesList("5, 1"), [5, 1]);
  assert.deepEqual(parseMinutesList("10 5;1 x -2 0"), [10, 5, 1]);
  assert.deepEqual(parseMinutesList(""), []);
});
