import { describe, expect, it } from "vitest";

import { istDayStart, nextOccurrenceOfHour, nextRunAfter, scheduleNextRun } from "./schedule";

// 14 Dec 2026 10:00 IST == 04:30 UTC
const NOW = new Date("2026-12-14T04:30:00.000Z");

describe("backup schedule", () => {
  it("finds the start of the IST day", () => {
    expect(new Date(istDayStart(NOW)).toISOString()).toBe("2026-12-13T18:30:00.000Z");
    // 23:00 UTC on 13 Dec is already 14 Dec 04:30 IST
    expect(new Date(istDayStart(new Date("2026-12-13T23:00:00Z"))).toISOString()).toBe(
      "2026-12-13T18:30:00.000Z",
    );
  });

  it("uses today when the run hour is still ahead, otherwise tomorrow", () => {
    // 22:00 IST today
    expect(nextOccurrenceOfHour(NOW, 22).toISOString()).toBe("2026-12-14T16:30:00.000Z");
    // 02:00 IST has passed → tomorrow 02:00 IST
    expect(nextOccurrenceOfHour(NOW, 2).toISOString()).toBe("2026-12-14T20:30:00.000Z");
  });

  it("schedules the run hour N days after the last run", () => {
    // ran 14 Dec 02:05 IST, every 7 days at 02:00 → 21 Dec 02:00 IST
    const ranAt = new Date("2026-12-13T20:35:00.000Z");
    expect(nextRunAfter(ranAt, 7, 2).toISOString()).toBe("2026-12-20T20:30:00.000Z");
  });

  it("falls back to the next run hour when the computed date has passed", () => {
    const longAgo = new Date("2026-11-01T00:00:00.000Z");
    expect(
      scheduleNextRun({ now: NOW, lastRunAt: longAgo, intervalDays: 7, runHourIst: 2 }).toISOString(),
    ).toBe("2026-12-14T20:30:00.000Z");
    expect(
      scheduleNextRun({ now: NOW, lastRunAt: null, intervalDays: 7, runHourIst: 2 }).toISOString(),
    ).toBe("2026-12-14T20:30:00.000Z");
  });
});
