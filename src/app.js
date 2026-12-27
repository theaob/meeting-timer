// Wires the meeting engine to the page: setup form, running view, small
// window, sounds, keyboard and screen wake lock.

import { Meeting, planTurns, MINUTE } from "./engine.js";
import { formatClock, formatSpoken } from "./format.js";
import { describe } from "./describe.js";
import { load, save, meetingConfig } from "./settings.js";
import { createSound } from "./sound.js";
import { createMini } from "./mini.js";

const $ = (id) => document.getElementById(id);
const body = document.body;
const desktop = window.desktop || null; // set by the Windows app

let settings = load();
let meeting = null;
let notice = { text: "", until: 0 };
let loop = null;

const sound = createSound(() => settings);
const kindName = () => (settings.kind === "daily" ? "Daily" : "Meeting");
const store = () => save(settings);

// ---------- Setup ----------

const inputs = {
  people: $("people"),
  dailyMinutes: $("daily-minutes"),
  dailyWrapUp: $("daily-wrapup"),
  perPerson: $("per-person"),
  meetingMinutes: $("meeting-minutes"),
  meetingWrapUp: $("meeting-wrapup"),
  reminders: $("reminders"),
  voice: $("voice"),
  overtimeBeep: $("overtime-beep"),
};

function fillForm() {
  inputs.people.value = settings.daily.people;
  inputs.dailyMinutes.value = settings.daily.minutes;
  inputs.dailyWrapUp.value = settings.daily.wrapUp;
  inputs.perPerson.value = settings.daily.perPerson || "";
  inputs.meetingMinutes.value = settings.meeting.minutes;
  inputs.meetingWrapUp.value = settings.meeting.wrapUp;
  inputs.reminders.value = settings.reminders;
  inputs.voice.checked = settings.voice;
  inputs.overtimeBeep.checked = settings.overtimeBeep;
}

const num = (el, lo, hi, fallback) => {
  const n = Number(el.value);
  return el.value !== "" && Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fallback;
};

function readForm() {
  const d = settings.daily;
  d.people = Math.round(num(inputs.people, 1, 50, d.people));
  d.minutes = Math.round(num(inputs.dailyMinutes, 1, 240, d.minutes));
  d.wrapUp = num(inputs.dailyWrapUp, 0, 60, 0);
  d.perPerson = num(inputs.perPerson, 0, 60, 0);
  settings.meeting.minutes = Math.round(num(inputs.meetingMinutes, 1, 600, settings.meeting.minutes));
  settings.meeting.wrapUp = num(inputs.meetingWrapUp, 0, 60, 0);
  settings.reminders = inputs.reminders.value;
  settings.voice = inputs.voice.checked;
  settings.overtimeBeep = inputs.overtimeBeep.checked;
  store();
}

function renderSetup() {
  body.dataset.kind = settings.kind;
  document.querySelectorAll("[data-kind]").forEach((b) => {
    b.setAttribute("aria-checked", String(b.dataset.kind === settings.kind));
  });
  document.querySelectorAll(".lengths [data-minutes]").forEach((b) => {
    b.setAttribute("aria-pressed", String(Number(b.dataset.minutes) === settings.meeting.minutes));
  });

  const d = settings.daily;
  const plan = planTurns({ durationMs: d.minutes * MINUTE, wrapUpMs: d.wrapUp * MINUTE, people: d.people, perPersonMs: d.perPerson * MINUTE });
  const each = `<strong>${formatClock(plan.perPersonMs)}</strong> each`;
  $("daily-plan").innerHTML = plan.fits
    ? `${each}, then wrap-up with <strong>${formatClock(plan.wrapUpAtMs)}</strong> left`
    : `${each} is ${formatClock(plan.turnsMs)} in total, longer than the meeting. No time is left for wrap-up.`;
  $("daily-plan").classList.toggle("bad", !plan.fits);

  const m = settings.meeting;
  $("meeting-plan").innerHTML = m.wrapUp > 0 && m.wrapUp < m.minutes
    ? `"Wrapping up" with <strong>${formatClock(m.wrapUp * MINUTE)}</strong> left`
    : "No wrap-up notice";
  $("start").textContent = settings.kind === "daily" ? `Start daily · ${d.people} people` : `Start · ${formatClock(m.minutes * MINUTE)}`;
}

document.querySelectorAll("[data-kind]").forEach((b) =>
  b.addEventListener("click", () => {
    settings.kind = b.dataset.kind;
    store();
    renderSetup();
  }),
);

document.querySelectorAll(".lengths [data-minutes]").forEach((b) =>
  b.addEventListener("click", () => {
    inputs.meetingMinutes.value = b.dataset.minutes;
    readForm();
    renderSetup();
  }),
);

document.querySelectorAll("[data-step]").forEach((b) =>
  b.addEventListener("click", () => {
    const el = $(b.dataset.step);
    const next = Math.max(Number(el.min) || 1, (Number(el.value) || 0) + Number(b.dataset.by));
    el.value = Math.min(Number(el.max) || 600, next);
    readForm();
    renderSetup();
  }),
);

Object.values(inputs).forEach((el) =>
  el.addEventListener(el.type === "checkbox" ? "change" : "input", () => {
    readForm();
    renderSetup();
  }),
);

// Tidy what was typed (e.g. an empty box) once the field is left.
Object.values(inputs).forEach((el) => el.addEventListener("change", fillForm));

$("test-sound").addEventListener("click", () => {
  sound.unlock();
  sound.play("wrapUp");
  sound.say("Wrapping up", 1800);
});

// ---------- Running the meeting ----------

function startOrPause() {
  sound.unlock(); // inside a tap or key press, so the browser allows sound later
  const now = Date.now();
  if (!meeting) {
    readForm();
    meeting = new Meeting(meetingConfig(settings));
    meeting.start(now);
    body.dataset.view = "run";
    // In the Windows app the timer goes straight to the compact,
    // always-on-top window in the top-right corner.
    if (desktop) mini.open();
  } else {
    meeting.toggle(now);
  }
  wakeLock.sync();
  clearInterval(loop);
  loop = setInterval(tick, 250);
  render();
}

function next() {
  if (!meeting) return;
  sound.unlock();
  handle(meeting.next(Date.now()));
  render();
}

function addMinute() {
  if (!meeting) return;
  handle(meeting.addMinute(Date.now()));
  render();
}

function end() {
  meeting = null;
  clearInterval(loop);
  sound.hush();
  wakeLock.sync();
  mini.close();
  notice = { text: "", until: 0 };
  body.dataset.view = "setup";
  body.dataset.phase = "idle";
  body.classList.remove("final", "over", "running");
  document.title = "Meeting Timer";
  fillForm();
  renderSetup();
}

// The End button needs a second tap, so a stray tap on a phone doesn't
// throw the meeting away.
let endArmed = 0;
$("end").addEventListener("click", () => {
  if (Date.now() < endArmed) return end();
  endArmed = Date.now() + 3000;
  $("end").textContent = "Tap again to end";
  $("end").classList.add("armed");
  setTimeout(() => {
    $("end").textContent = "End";
    $("end").classList.remove("armed");
  }, 3000);
});

function tick() {
  if (!meeting) return;
  handle(meeting.tick(Date.now()));
  render();
}

function say(text, delay) {
  sound.say(text, delay);
}

function show(text, ms = 6000) {
  notice = { text, until: Date.now() + ms };
}

// What each event sounds and looks like.
function handle(events) {
  for (const e of events) {
    switch (e.type) {
      case "handover":
        sound.play("chime");
        say(e.isLast ? "Last speaker" : "Next speaker", 300);
        notice = { text: "", until: 0 };
        break;
      case "turn-half":
        sound.play("chime");
        break;
      case "turn-final":
        sound.play("beep");
        break;
      case "turn-end":
        sound.play("turnEnd");
        flash(true);
        break;
      case "wrapup":
        sound.play("wrapUp");
        say("Wrapping up", 1800);
        flash(true);
        break;
      case "reminder":
        sound.reminder(e.strength);
        show(`${formatSpoken(e.msLeft)} left`);
        flash(false);
        break;
      case "end":
        sound.play("end");
        say("Time's up", 3200);
        flash(true);
        break;
      case "overtime":
        if (settings.overtimeBeep) sound.play("overtime");
        show(`Over by ${e.minutes} min, please finish`);
        break;
      case "added":
        show(e.target === "turn" ? "+1 minute for this person" : "+1 minute added", 3000);
        break;
    }
  }
}

function flash(strong) {
  for (const b of new Set([body, mini.body()])) {
    if (!b) continue;
    b.classList.remove("flash", "strong");
    void b.offsetWidth; // restart the animation
    b.classList.add("flash");
    b.classList.toggle("strong", strong);
  }
}

function render() {
  if (!meeting) return;
  const now = Date.now();
  const snap = meeting.snapshot(now);
  const text = describe(snap, { kindName: kindName(), notice: now < notice.until ? notice.text : "" });

  body.dataset.phase = snap.phase;
  body.classList.toggle("running", snap.running);
  body.classList.toggle("final", snap.final);
  body.classList.toggle("over", snap.over);
  body.classList.toggle("wrapping", snap.stage === "wrapup" && !snap.over);

  $("run-label").textContent = text.label;
  $("clock").textContent = text.clock;
  $("bar-fill").style.width = `${snap.progress * 100}%`;
  $("run-line").textContent = text.line;
  $("cue").textContent = text.cue;
  $("pause").textContent = text.pause;
  $("next").textContent = text.next;
  $("next").hidden = !snap.turn;
  renderChips(snap);
  document.title = text.title;
  mini.render(snap, text);
}

function renderChips(snap) {
  const chips = $("chips");
  chips.hidden = !snap.people;
  const items = snap.turns.map((t, i) => {
    const li = document.createElement("li");
    li.className = t.status + (t.over ? " over" : "");
    const n = document.createElement("span");
    n.textContent = String(i + 1);
    li.append(n);
    if (t.status === "done") {
      const took = document.createElement("span");
      took.className = "took";
      took.textContent = formatClock(t.ms);
      li.append(took);
      li.title = t.over ? "Went over their time" : "Finished in time";
    } else if (t.status === "skipped") {
      li.title = "Didn't get a turn";
    } else if (t.status === "current") {
      li.setAttribute("aria-current", "step");
    }
    return li;
  });
  chips.replaceChildren(...items);
}

$("start").addEventListener("click", startOrPause);
$("pause").addEventListener("click", startOrPause);
$("next").addEventListener("click", next);
$("plus").addEventListener("click", addMinute);

// ---------- Small window ----------

const mini = createMini({
  template: $("mini-template"),
  compactHost: $("compact"),
  desktop,
  onKey,
  onAction(name) {
    if (name === "pause") startOrPause();
    else if (name === "next") next();
    else if (name === "expand") mini.close();
  },
  onClose() {
    $("away").hidden = true;
    body.classList.remove("away");
  },
});

async function openMini() {
  sound.unlock(); // this click also counts as the tap that allows sound
  if (!(await mini.open())) {
    show("Allow pop-ups for this page to open the small window");
    render();
    return;
  }
  if (!desktop) {
    $("away").hidden = false;
    body.classList.add("away");
  }
  render();
}

function toggleMini() {
  if (mini.isOpen()) mini.close();
  else openMini();
}

// The small window is for laptops and desktops. On phones and tablets it
// would just open another tab, so they don't get the button.
const canMini = Boolean(desktop) || matchMedia("(hover: hover) and (pointer: fine)").matches;
$("mini").hidden = !canMini;
$("mini").addEventListener("click", toggleMini);
$("bring-back").addEventListener("click", () => mini.close());
if (desktop) $("mini").title = "Compact window that stays on top (P)";
else if (!("documentPictureInPicture" in window)) $("mini").title = "Small window (P). It stays on top in Chrome and Edge.";

// ---------- Mute, full screen, keys ----------

function renderMute() {
  $("mute").setAttribute("aria-pressed", String(settings.muted));
  $("mute").title = settings.muted ? "Unmute (M)" : "Mute (M)";
}

function toggleMute() {
  settings.muted = !settings.muted;
  if (settings.muted) sound.hush();
  store();
  renderMute();
}

function toggleFullscreen() {
  if (document.fullscreenElement) document.exitFullscreen();
  else document.documentElement.requestFullscreen?.().catch(() => {});
}

$("mute").addEventListener("click", toggleMute);
$("fullscreen").addEventListener("click", toggleFullscreen);
if (!document.documentElement.requestFullscreen) $("fullscreen").hidden = true;

// Shared by the page and the small window. Tag names rather than
// instanceof, which fails for elements in the other window.
function onKey(e) {
  const tag = e.target?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || e.metaKey || e.ctrlKey || e.altKey) return;
  const key = e.key.toLowerCase();
  if (e.code === "Space") {
    if (tag === "BUTTON" || tag === "SUMMARY") return; // they handle their own Space
    e.preventDefault();
    startOrPause();
  } else if (key === "n" || key === "arrowright") next();
  else if (key === "r" && meeting) end();
  else if (key === "f") toggleFullscreen();
  else if (key === "m") toggleMute();
  else if (key === "p" && canMini) toggleMini();
}
document.addEventListener("keydown", onKey);

// ---------- Keep the screen on while a meeting runs ----------

const wakeLock = {
  lock: null,
  async sync() {
    const want = Boolean(meeting?.running) && document.visibilityState === "visible";
    try {
      if (want && !this.lock && "wakeLock" in navigator) {
        this.lock = await navigator.wakeLock.request("screen");
        this.lock.addEventListener("release", () => (this.lock = null));
      } else if (!want && this.lock) {
        await this.lock.release();
        this.lock = null;
      }
    } catch {
      this.lock = null; // not supported or refused; the timer still works
    }
  },
};
document.addEventListener("visibilitychange", () => wakeLock.sync());

// ---------- Go ----------

fillForm();
renderSetup();
renderMute();
