import { describe, expect, it } from "vitest";
import {
  computeCalendarRhythm,
  formatDeadlineSummary,
  formatDurationCompact,
  parseDeadlineArgs,
  parseDeadlineTime,
} from "../src/deadlines.ts";

describe("Deadlines & Calendar Rhythms", () => {
  it("parses relative +duration, local HH:MM (rolling past times to tomorrow), and ISO timestamps", () => {
    const now = new Date(2026, 11, 15, 14, 0, 0).getTime(); // Dec 15 14:00 local

    expect(parseDeadlineTime("+90m", now)).toBe(now + 90 * 60_000);
    expect(parseDeadlineTime("+1h30m", now)).toBe(now + 90 * 60_000);
    expect(parseDeadlineTime("+2d", now)).toBe(now + 2 * 24 * 60 * 60_000);

    // 17:00 today is in the future
    const expected1700 = new Date(2026, 11, 15, 17, 0, 0).getTime();
    expect(parseDeadlineTime("17:00", now)).toBe(expected1700);

    // 09:00 already passed at 14:00 -> tomorrow 09:00
    const expectedTomorrow0900 = new Date(2026, 11, 16, 9, 0, 0).getTime();
    expect(parseDeadlineTime("09:00", now)).toBe(expectedTomorrow0900);

    // ISO timestamp
    expect(parseDeadlineTime("2026-12-15T20:00:00Z", now)).toBe(Date.parse("2026-12-15T20:00:00Z"));

    // Invalid time
    expect(parseDeadlineTime("not-a-time", now)).toBeNull();
  });

  it("parses /bearings deadline commands with quoted/unquoted labels and clear", () => {
    const now = 1_797_350_000_000;

    const setQuoted = parseDeadlineArgs('+2h "TACL submission"', now);
    expect(setQuoted).toEqual({
      ok: true,
      value: {
        action: "set",
        deadline: {
          label: "TACL submission",
          targetTs: now + 2 * 60 * 60_000,
          setAtTs: now,
        },
      },
    });

    const setUnquoted = parseDeadlineArgs("+45m release gate", now);
    expect(setUnquoted.ok).toBe(true);
    if (setUnquoted.ok) {
      expect(setUnquoted.value.deadline?.label).toBe("release gate");
    }

    expect(parseDeadlineArgs("clear", now)).toEqual({
      ok: true,
      value: { action: "clear" },
    });

    const bad = parseDeadlineArgs("bogus", now);
    expect(bad.ok).toBe(false);
  });

  it("formats upcoming and overdue deadlines cleanly", () => {
    const now = 1_000_000;
    const deadline = { label: "demo", targetTs: now + 65 * 60_000, setAtTs: now };
    expect(formatDeadlineSummary(deadline, now)).toBe('"demo" in 1h 5m');
    expect(formatDeadlineSummary(deadline, deadline.targetTs + 12 * 60_000)).toBe(
      '"demo" OVERDUE by 12m',
    );
    expect(formatDurationCompact(45_000)).toBe("45s");
  });

  it("computes local day/night and weekend calendar rhythms", () => {
    const sundayNight = new Date(2026, 11, 13, 23, 30, 0).getTime(); // Dec 13 2026 is Sunday
    const r = computeCalendarRhythm(sundayNight);
    expect(r.dayLabel).toBe("Sun");
    expect(r.isWeekend).toBe(true);
    expect(r.band).toBe("night");

    const mon3am = new Date(2026, 11, 14, 3, 15, 0).getTime();
    const r2 = computeCalendarRhythm(mon3am);
    expect(r2.dayLabel).toBe("Mon");
    expect(r2.isWeekend).toBe(false);
    expect(r2.band).toBe("late-night");
  });
});
