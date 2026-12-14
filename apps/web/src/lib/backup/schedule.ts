/** Backup schedule maths. India Standard Time is a fixed UTC+05:30 (no DST). */

const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;

/** UTC instant of 00:00 IST on the IST calendar day that contains `date`. */
export function istDayStart(date: Date): number {
  const istMs = date.getTime() + IST_OFFSET_MS;
  return Math.floor(istMs / DAY_MS) * DAY_MS - IST_OFFSET_MS;
}

/** The next time the clock reads `runHourIst`:00 IST, strictly after `now`. */
export function nextOccurrenceOfHour(now: Date, runHourIst: number): Date {
  let at = istDayStart(now) + runHourIst * HOUR_MS;
  if (at <= now.getTime()) at += DAY_MS;
  return new Date(at);
}

/** Run hour on the IST day that is `intervalDays` after the day of `ranAt`. */
export function nextRunAfter(ranAt: Date, intervalDays: number, runHourIst: number): Date {
  return new Date(istDayStart(ranAt) + intervalDays * DAY_MS + runHourIst * HOUR_MS);
}

/**
 * Next scheduled run for saved settings: `intervalDays` after the last run,
 * or the next run hour when there was no run yet (or that date has passed).
 */
export function scheduleNextRun(params: {
  now: Date;
  lastRunAt: Date | null;
  intervalDays: number;
  runHourIst: number;
}): Date {
  const { now, lastRunAt, intervalDays, runHourIst } = params;
  if (lastRunAt) {
    const candidate = nextRunAfter(lastRunAt, intervalDays, runHourIst);
    if (candidate.getTime() > now.getTime()) return candidate;
  }
  return nextOccurrenceOfHour(now, runHourIst);
}

/** e.g. "Mon, 21 Dec 2026, 02:00 IST" */
export function formatIst(value: string | Date | null | undefined): string {
  if (!value) return "—";
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "—";
  return `${new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(date)} IST`;
}
