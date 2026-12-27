// Text helpers shared by the screens and the tests.

/**
 * "14:59", "1:02:03", or "+0:42" in overtime. Rounds up while counting
 * down, so the clock shows 15:00 at the start and 0:00 only once time is
 * really up.
 */
export function formatClock(ms) {
  const totalSec = ms < 0 ? Math.floor(-ms / 1000) : Math.ceil(ms / 1000);
  const over = ms < 0 && totalSec > 0;
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n) => String(n).padStart(2, "0");
  return (over ? "+" : "") + (h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`);
}

/** "5 minutes", "1 minute", "30 seconds", "1.5 minutes". */
export function formatSpoken(ms) {
  if (ms < 60 * 1000) {
    const s = Math.round(ms / 1000);
    return s === 1 ? "1 second" : `${s} seconds`;
  }
  const m = Math.round((ms / 60000) * 10) / 10;
  return m === 1 ? "1 minute" : `${m} minutes`;
}

/** "5, 1" or "10 5 1" → [5, 1] (minutes). Ignores anything that isn't a positive number. */
export function parseMinutesList(text) {
  return String(text ?? "")
    .split(/[\s,;]+/)
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0);
}
