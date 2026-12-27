// Alerts: tones made with the Web Audio API, spoken announcements with the
// browser's own speech, and vibration on Android phones. Nothing to load,
// so it works offline and in the Windows app.

const NOTES = {
  // Soft two-note chime: handover and halfway through a turn.
  chime: [[523, 0, 0.2], [784, 0.15, 0.35]],
  // One short beep as a turn enters its last 20 seconds.
  beep: [[880, 0, 0.12]],
  // Two even notes when a turn's time is up.
  turnEnd: [[587, 0, 0.2], [587, 0.3, 0.3]],
  // Falling three-note figure, twice: "wrap-ping up".
  wrapUp: [0, 0.9].flatMap((o) => [[784, o, 0.25], [659, o + 0.25, 0.25], [523, o + 0.5, 0.4]]),
  // Insistent alarm, about three seconds.
  end: [0, 1, 2, 3, 4, 5].flatMap((i) => [[988, i * 0.5, 0.18], [784, i * 0.5 + 0.2, 0.18]]),
  // Low two-note figure for each minute of overtime.
  overtime: [[440, 0, 0.25], [330, 0.3, 0.4]],
};

const VOLUME = { chime: 0.3, beep: 0.25, turnEnd: 0.35, wrapUp: 0.45, end: 0.5, overtime: 0.35, reminder: 0.35 };

const VIBRATE = {
  chime: [80],
  beep: [100],
  turnEnd: [250, 120, 250],
  wrapUp: [400, 200, 400],
  end: [600, 200, 600, 200, 600],
  overtime: [300],
};

/**
 * prefs() returns { muted, voice } at the moment a sound plays, so the
 * mute button takes effect straight away.
 */
export function createSound(prefs) {
  let ctx = null;
  let mediaUnlocked = false;

  // Browsers only allow audio after a tap or key press, so the app calls
  // this from every button press.
  function unlock() {
    // iPhone: a "playback" session (Safari 17+) keeps sounding when the
    // ring/silent switch is on silent.
    try {
      if (navigator.audioSession) navigator.audioSession.type = "playback";
    } catch {}
    if (!ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      ctx = new Ctx();
    }
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    // Older iOS: playing an <audio> element once during a tap moves the page
    // onto the media channel, which ignores the silent switch.
    if (!mediaUnlocked) {
      mediaUnlocked = true;
      try {
        const el = new Audio(silentWav());
        el.setAttribute("playsinline", "");
        el.play()?.catch(() => {});
      } catch {}
    }
  }

  function tones(notes, volume) {
    if (prefs().muted || !ctx) return;
    const t0 = ctx.currentTime + 0.05;
    for (const [freq, offset, dur] of notes) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = freq;
      const start = t0 + offset;
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(volume, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(gain).connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur + 0.05);
    }
  }

  // Vibrates even when muted, so a phone on the table still buzzes.
  function vibrate(pattern) {
    try {
      navigator.vibrate?.(pattern);
    } catch {}
  }

  /** Plays one of the named alerts above. */
  function play(name) {
    vibrate(VIBRATE[name]);
    tones(NOTES[name], VOLUME[name]);
  }

  /** Rising chime, once to three times: later reminders chime more. */
  function reminder(count) {
    vibrate(Array(count).fill([200, 150]).flat());
    const notes = [];
    for (let i = 0; i < count; i++) notes.push([660, i * 0.45, 0.3], [880, i * 0.45 + 0.15, 0.35]);
    tones(notes, VOLUME.reminder);
  }

  // Waits a moment so the words don't talk over the chime.
  function say(text, delayMs = 0) {
    const p = prefs();
    if (p.muted || !p.voice || !("speechSynthesis" in window)) return;
    setTimeout(() => {
      try {
        speechSynthesis.cancel();
        speechSynthesis.speak(new SpeechSynthesisUtterance(text));
      } catch {}
    }, delayMs);
  }

  function hush() {
    try {
      speechSynthesis.cancel();
    } catch {}
  }

  return { unlock, play, reminder, say, hush };
}

// A tenth of a second of silence as a WAV data URL.
function silentWav() {
  const rate = 8000;
  const samples = rate / 10;
  const v = new DataView(new ArrayBuffer(44 + samples));
  const str = (o, t) => [...t].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0, "RIFF");
  v.setUint32(4, 36 + samples, true);
  str(8, "WAVE");
  str(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, 1, true);
  v.setUint32(24, rate, true);
  v.setUint32(28, rate, true);
  v.setUint16(32, 1, true);
  v.setUint16(34, 8, true);
  str(36, "data");
  v.setUint32(40, samples, true);
  for (let i = 0; i < samples; i++) v.setUint8(44 + i, 128);
  let bin = "";
  new Uint8Array(v.buffer).forEach((b) => (bin += String.fromCharCode(b)));
  return "data:audio/wav;base64," + btoa(bin);
}
