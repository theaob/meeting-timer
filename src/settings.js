// Settings remembered in the browser between visits, and the meeting
// config they describe. Everything here is plain data so it can be tested.

import { MINUTE } from "./engine.js";
import { parseMinutesList } from "./format.js";

const KEY = "meeting-timer/v2";
const OLD_KEY = "meeting-timer-settings";

export const DEFAULTS = Object.freeze({
  kind: "daily", // "daily" | "meeting"
  daily: { minutes: 15, people: 9, wrapUp: 2, perPerson: 0 },
  meeting: { minutes: 30, wrapUp: 5 },
  reminders: "5, 1",
  voice: true,
  overtimeBeep: true,
  muted: false,
});

const clamp = (n, lo, hi, fallback) => {
  const x = Number(n);
  return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : fallback;
};

/** Fills gaps and clamps anything out of range, so a bad value can't break a meeting. */
export function normalize(raw) {
  const s = raw && typeof raw === "object" ? raw : {};
  const d = s.daily || {};
  const m = s.meeting || {};
  return {
    kind: s.kind === "meeting" ? "meeting" : "daily",
    daily: {
      minutes: Math.round(clamp(d.minutes, 1, 240, DEFAULTS.daily.minutes)),
      people: Math.round(clamp(d.people, 1, 50, DEFAULTS.daily.people)),
      wrapUp: clamp(d.wrapUp, 0, 60, DEFAULTS.daily.wrapUp),
      perPerson: clamp(d.perPerson, 0, 60, 0),
    },
    meeting: {
      minutes: Math.round(clamp(m.minutes, 1, 600, DEFAULTS.meeting.minutes)),
      wrapUp: clamp(m.wrapUp, 0, 60, DEFAULTS.meeting.wrapUp),
    },
    reminders: typeof s.reminders === "string" ? s.reminders : DEFAULTS.reminders,
    voice: s.voice !== false,
    overtimeBeep: s.overtimeBeep !== false,
    muted: s.muted === true,
  };
}

/** Carries the people count and sound choices over from the first version. */
export function migrate(old) {
  if (!old || typeof old !== "object") return null;
  return normalize({
    daily: { people: old.people, wrapUp: old.useSpeakers ? old.wrapUp : undefined },
    reminders: old.reminders,
    voice: old.voice,
    overtimeBeep: old.overtimeBeep,
    muted: old.muted,
  });
}

/** The Meeting config for the chosen kind of meeting. */
export function meetingConfig(s) {
  const reminders = parseMinutesList(s.reminders).map((m) => m * MINUTE);
  if (s.kind === "meeting") {
    return { durationMs: s.meeting.minutes * MINUTE, people: 0, wrapUpMs: s.meeting.wrapUp * MINUTE, remindersMs: reminders };
  }
  return {
    durationMs: s.daily.minutes * MINUTE,
    people: s.daily.people,
    wrapUpMs: s.daily.wrapUp * MINUTE,
    perPersonMs: s.daily.perPerson * MINUTE,
    remindersMs: reminders,
  };
}

export function load(storage = globalThis.localStorage) {
  try {
    const saved = storage.getItem(KEY);
    if (saved) return normalize(JSON.parse(saved));
    const old = storage.getItem(OLD_KEY);
    if (old) return migrate(JSON.parse(old)) || normalize(null);
  } catch {}
  return normalize(null);
}

export function save(settings, storage = globalThis.localStorage) {
  try {
    storage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Private mode or storage turned off: settings just won't be remembered.
  }
}
