// The meeting engine: everything about how a meeting runs, with no DOM,
// sound or timers in it. The app calls tick() a few times a second with the
// current time and turns the events it returns into sounds and flashes, and
// draws the screen from snapshot(). All times are in milliseconds and come
// from the caller, so a throttled background tab never drifts and the tests
// can drive a whole meeting in a few lines.

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
/** The last stretch of a turn, when the clock goes red and blinks. */
export const FINAL_MS = 20 * SECOND;
/** Turns are never planned shorter than this. */
export const MIN_TURN_MS = 15 * SECOND;

/**
 * How a daily splits up: each person's time, and how much of the meeting is
 * left when the planned turns run out (which is when wrap-up starts).
 * Without a fixed per-person time, everyone gets an even share of the
 * meeting after setting the wrap-up time aside, in whole seconds.
 */
export function planTurns({ durationMs, wrapUpMs = 0, people, perPersonMs = 0 }) {
  if (!(people > 0)) return { perPersonMs: 0, turnsMs: 0, wrapUpAtMs: 0, fits: true };
  const auto = (durationMs - Math.max(0, wrapUpMs)) / people;
  const each = perPersonMs > 0 ? perPersonMs : Math.max(MIN_TURN_MS, Math.floor(auto / SECOND) * SECOND);
  const turnsMs = each * people;
  return {
    perPersonMs: each,
    turnsMs,
    wrapUpAtMs: Math.max(0, durationMs - turnsMs),
    fits: turnsMs < durationMs,
  };
}

/** A stopwatch that can be paused, driven by the caller's clock. */
class Stopwatch {
  constructor() {
    this.startedAt = null;
    this.before = 0;
  }
  get running() {
    return this.startedAt !== null;
  }
  elapsed(now) {
    return this.before + (this.running ? now - this.startedAt : 0);
  }
  start(now) {
    if (!this.running) this.startedAt = now;
  }
  pause(now) {
    if (this.running) {
      this.before += now - this.startedAt;
      this.startedAt = null;
    }
  }
}

/**
 * One meeting, from Start to the end of overtime.
 *
 * config:
 *   durationMs   length of the meeting
 *   people       number of speaker turns (0 for a meeting without turns)
 *   perPersonMs  fixed time per person, or 0 to split the time evenly
 *   wrapUpMs     with turns: time kept free at the end for wrap-up;
 *                without turns: "Wrapping up" starts with this much left
 *   remindersMs  extra reminders, as time left in the meeting
 *
 * Stages: "ready" (not started), "turns" (someone is speaking), "open" (a
 * meeting without turns), "wrapup". Overtime is not a stage; it is any
 * stage once the meeting's time has run out.
 */
export class Meeting {
  constructor(config) {
    this.durationMs = config.durationMs;
    this.people = Math.max(0, Math.floor(config.people || 0));
    if (this.people) {
      const plan = planTurns({ ...config, people: this.people });
      this.turnMs = plan.perPersonMs;
      this.wrapUpAtMs = plan.wrapUpAtMs;
    } else {
      this.turnMs = 0;
      const w = config.wrapUpMs || 0;
      this.wrapUpAtMs = w > 0 && w < this.durationMs ? w : 0;
    }
    const seen = new Set([this.wrapUpAtMs]);
    this.remindersMs = (config.remindersMs || [])
      .map((ms) => Math.round(ms))
      .filter((ms) => ms > 0 && ms < this.durationMs && !seen.has(ms) && seen.add(ms))
      .sort((a, b) => b - a);

    this.stage = "ready";
    this.wrapUpReason = null; // "scheduled" | "everyone-spoke"
    this.clock = new Stopwatch();
    this.turns = Array.from({ length: this.people }, () => ({ status: "pending", ms: 0, over: false }));
    this.current = -1;
    this.turnClock = null;
    this.turnExtraMs = 0;
    this.turnCues = new Set(); // "half" | "final" | "end" already fired this turn
    this.remindersFired = new Set();
    this.endFired = false;
    this.overMinutes = 0;
  }

  get started() {
    return this.stage !== "ready";
  }
  get running() {
    return this.clock.running;
  }
  meetingLeft(now) {
    return this.durationMs - this.clock.elapsed(now);
  }
  get turnDurationMs() {
    return this.turnMs + this.turnExtraMs;
  }
  turnLeft(now) {
    return this.turnClock ? this.turnDurationMs - this.turnClock.elapsed(now) : 0;
  }

  /** Starts the meeting, or resumes it after a pause. */
  start(now) {
    if (this.stage === "ready") {
      this.stage = this.people ? "turns" : "open";
      if (this.people) this.beginTurn(0);
    }
    this.clock.start(now);
    if (this.turnClock) this.turnClock.start(now);
    return [];
  }

  pause(now) {
    this.clock.pause(now);
    if (this.turnClock) this.turnClock.pause(now);
    return [];
  }

  toggle(now) {
    return this.running ? this.pause(now) : this.start(now);
  }

  beginTurn(index) {
    this.current = index;
    this.turns[index].status = "current";
    this.turnClock = new Stopwatch();
    this.turnExtraMs = 0;
    this.turnCues = new Set();
  }

  finishTurn(now) {
    if (!this.turnClock) return;
    const t = this.turns[this.current];
    t.ms = this.turnClock.elapsed(now);
    t.over = t.ms > this.turnDurationMs;
    t.status = "done";
    this.turnClock = null;
    this.current = -1;
  }

  skipRemainingTurns(now) {
    this.finishTurn(now);
    for (const t of this.turns) if (t.status === "pending") t.status = "skipped";
  }

  /** Hands over to the next person, or to wrap-up after the last one. */
  next(now) {
    if (this.stage !== "turns") return [];
    const following = this.current + 1;
    this.finishTurn(now);
    if (following >= this.people) return this.enterWrapUp(now, "everyone-spoke");
    this.beginTurn(following);
    if (this.running) this.turnClock.start(now);
    return [{ type: "handover", index: following, isLast: following === this.people - 1 }];
  }

  enterWrapUp(now, reason) {
    if (this.stage === "wrapup") return [];
    this.skipRemainingTurns(now);
    this.stage = "wrapup";
    this.wrapUpReason = reason;
    // A meeting that has already run out goes straight to the time's-up
    // alarm instead.
    return this.meetingLeft(now) > 0 ? [{ type: "wrapup", reason }] : [];
  }

  /**
   * One more minute for whoever is speaking, or for the meeting when nobody
   * is. Cues and reminders that are ahead again fire a second time.
   */
  addMinute(now) {
    if (!this.started) return [];
    if (this.turnClock) {
      this.turnExtraMs += MINUTE;
      const left = this.turnLeft(now);
      if (left > 0) this.turnCues.delete("end");
      if (left > FINAL_MS) this.turnCues.delete("final");
      if (left > this.turnDurationMs / 2) this.turnCues.delete("half");
      return [{ type: "added", target: "turn" }];
    }
    this.durationMs += MINUTE;
    const left = this.meetingLeft(now);
    for (const ms of this.remindersFired) if (ms < left) this.remindersFired.delete(ms);
    if (left > 0) {
      this.endFired = false;
      this.overMinutes = 0;
    }
    return [{ type: "added", target: "meeting" }];
  }

  /**
   * Checks the clocks and returns what happened since the last call. When
   * several cues were crossed at once (a laptop waking from sleep), only the
   * latest is reported so the room doesn't hear a string of chimes.
   */
  tick(now) {
    if (!this.started) return [];
    const events = [];

    if (this.turnClock) {
      const left = this.turnLeft(now);
      const crossed = [];
      if (left <= this.turnDurationMs / 2 && !this.turnCues.has("half")) crossed.push("half");
      if (left <= FINAL_MS && !this.turnCues.has("final")) crossed.push("final");
      if (left <= 0 && !this.turnCues.has("end")) crossed.push("end");
      crossed.forEach((c) => this.turnCues.add(c));
      if (crossed.length) events.push({ type: "turn-" + crossed[crossed.length - 1], index: this.current });
    }

    const left = this.meetingLeft(now);
    if (this.wrapUpAtMs && left <= this.wrapUpAtMs && this.stage !== "wrapup") {
      events.push(...this.enterWrapUp(now, "scheduled"));
    }

    const due = this.remindersMs.filter((ms) => left <= ms && !this.remindersFired.has(ms));
    due.forEach((ms) => this.remindersFired.add(ms));
    if (due.length && left > 0) {
      const ms = due[due.length - 1];
      // The last reminder chimes three times, the one before twice.
      const fromEnd = this.remindersMs.length - 1 - this.remindersMs.indexOf(ms);
      events.push({ type: "reminder", msLeft: ms, strength: Math.max(1, 3 - fromEnd) });
    }

    if (left <= 0 && !this.endFired) {
      this.endFired = true;
      if (this.stage !== "wrapup") {
        this.skipRemainingTurns(now);
        this.stage = "wrapup";
        this.wrapUpReason = "time-up";
      }
      events.push({ type: "end" });
    }

    if (left < 0 && this.running) {
      const minutes = Math.floor(-left / MINUTE);
      if (minutes > this.overMinutes) {
        this.overMinutes = minutes;
        events.push({ type: "overtime", minutes });
      }
    }
    return events;
  }

  /** Everything the screen needs to draw the meeting at this moment. */
  snapshot(now) {
    const meetingLeftMs = this.meetingLeft(now);
    const over = this.started && meetingLeftMs <= 0;
    const turn = this.turnClock
      ? {
          index: this.current,
          count: this.people,
          isLast: this.current === this.people - 1,
          durationMs: this.turnDurationMs,
          elapsedMs: this.turnClock.elapsed(now),
          leftMs: this.turnLeft(now),
        }
      : null;

    const clockMs = turn ? turn.leftMs : meetingLeftMs;
    const progress = turn
      ? turn.elapsedMs / turn.durationMs
      : this.clock.elapsed(now) / this.durationMs;

    // Colours: green on track, amber once it's time to wrap up, red at the
    // very end, and red background in overtime.
    let phase = "ok";
    if (over) phase = "over";
    else if (turn) {
      if (turn.leftMs <= 0) phase = "over";
      else if (turn.leftMs <= FINAL_MS) phase = "critical";
      else if (turn.elapsedMs >= turn.durationMs / 2) phase = "warn";
    } else if (this.started) {
      const last = this.remindersMs[this.remindersMs.length - 1];
      const firstWarn = Math.max(this.wrapUpAtMs, this.remindersMs[0] || 0);
      if (meetingLeftMs <= Math.max(FINAL_MS, last || 0)) phase = "critical";
      else if (this.stage === "wrapup" || meetingLeftMs <= firstWarn) phase = "warn";
    }

    return {
      stage: this.stage,
      wrapUpReason: this.wrapUpReason,
      started: this.started,
      running: this.running,
      over,
      people: this.people,
      turnMs: this.turnMs,
      turn,
      turns: this.turns.map((t) => ({ ...t })),
      clockMs,
      meetingLeftMs,
      durationMs: this.durationMs,
      progress: Math.max(0, Math.min(1, progress)),
      phase,
      final: this.running && clockMs > 0 && clockMs <= FINAL_MS,
    };
  }
}
