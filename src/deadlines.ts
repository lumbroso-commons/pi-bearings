import type { BearingsDeadline, CalendarRhythm } from "./types.ts";

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Format a compact duration (e.g. "45s", "12m", "1h 42m", "2d 3h").
 */
export function formatDurationCompact(ms: number): string {
  const clamped = Math.max(0, Math.floor(ms));
  const totalSeconds = Math.floor(clamped / 1000);
  if (totalSeconds < 60) {
    return `${totalSeconds}s`;
  }
  const totalMinutes = Math.floor(totalSeconds / 60);
  if (totalMinutes < 60) {
    return `${totalMinutes}m`;
  }
  const totalHours = Math.floor(totalMinutes / 60);
  const remMinutes = totalMinutes % 60;
  if (totalHours < 24) {
    return remMinutes > 0 ? `${totalHours}h ${remMinutes}m` : `${totalHours}h`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

/**
 * Compute deterministic local calendar & human day/night rhythm cues.
 */
export function computeCalendarRhythm(nowMs: number): CalendarRhythm {
  const d = new Date(nowMs);
  const dayNames = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
  const dayIdx = d.getDay();
  const dayLabel = dayNames[dayIdx] ?? "Day";
  const isWeekend = dayIdx === 0 || dayIdx === 6;

  const hours = d.getHours();
  const minutes = d.getMinutes();
  const timeLabel = `${pad2(hours)}:${pad2(minutes)}`;
  const dateKey = `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

  let band: CalendarRhythm["band"];
  if (hours < 5) band = "late-night";
  else if (hours < 8) band = "early-morning";
  else if (hours < 12) band = "morning";
  else if (hours < 17) band = "afternoon";
  else if (hours < 21) band = "evening";
  else band = "night";

  let zoneLabel = "";
  try {
    const parts = new Intl.DateTimeFormat("en-US", { timeZoneName: "short" }).formatToParts(d);
    const tzPart = parts.find((p) => p.type === "timeZoneName");
    if (tzPart?.value) {
      zoneLabel = tzPart.value;
    }
  } catch {
    zoneLabel = "";
  }

  return {
    dayLabel,
    timeLabel,
    zoneLabel,
    band,
    isWeekend,
    dateKey,
  };
}

export function formatCalendarRhythm(rhythm: CalendarRhythm): string {
  const clock = rhythm.zoneLabel ? `${rhythm.dayLabel} ${rhythm.timeLabel} ${rhythm.zoneLabel}` : `${rhythm.dayLabel} ${rhythm.timeLabel}`;
  return rhythm.isWeekend ? `${clock} (${rhythm.band}, weekend)` : `${clock} (${rhythm.band})`;
}

/**
 * Parse a relative duration like "+30m", "+1h30m", "+2d", "+45s".
 */
function parseRelativeDurationMs(spec: string): number | null {
  if (!spec.startsWith("+")) return null;
  const body = spec.slice(1).trim();
  if (!body) return null;

  const match = /^(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i.exec(body);
  if (!match) return null;

  const days = match[1] ? Number(match[1]) : 0;
  const hours = match[2] ? Number(match[2]) : 0;
  const mins = match[3] ? Number(match[3]) : 0;
  const secs = match[4] ? Number(match[4]) : 0;
  const totalMs = ((days * 24 + hours) * 60 + mins) * 60_000 + secs * 1000;
  return totalMs > 0 && Number.isFinite(totalMs) ? totalMs : null;
}

/**
 * Parse an ISO timestamp or local HH:MM[:SS] or +duration string into target epoch ms.
 */
export function parseDeadlineTime(spec: string, nowMs: number = Date.now()): number | null {
  const trimmed = spec.trim();
  if (!trimmed) return null;

  // 1. Relative duration (+30m, +1h30m, +2d)
  const relMs = parseRelativeDurationMs(trimmed);
  if (relMs !== null) {
    return nowMs + relMs;
  }

  // 2. Local clock time HH:MM or HH:MM:SS (24h)
  const clockMatch = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(trimmed);
  if (clockMatch) {
    const hh = Number(clockMatch[1]);
    const mm = Number(clockMatch[2]);
    const ss = clockMatch[3] ? Number(clockMatch[3]) : 0;
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59 && ss >= 0 && ss <= 59) {
      const target = new Date(nowMs);
      target.setHours(hh, mm, ss, 0);
      if (target.getTime() <= nowMs) {
        target.setDate(target.getDate() + 1);
      }
      return target.getTime();
    }
    return null;
  }

  // 3. Date-only YYYY-MM-DD -> local end of day 23:59:59
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (dateOnlyMatch) {
    const year = Number(dateOnlyMatch[1]);
    const month = Number(dateOnlyMatch[2]);
    const day = Number(dateOnlyMatch[3]);
    const d = new Date(year, month - 1, day, 23, 59, 59, 0);
    if (d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day) {
      return d.getTime();
    }
    return null;
  }

  // 4. Full ISO-8601 date/time string
  if (/^\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}/.test(trimmed)) {
    const parsed = Date.parse(trimmed);
    return Number.isFinite(parsed) ? parsed : null;
  }

  return null;
}

function stripQuotes(text: string): string {
  const trimmed = text.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'") && trimmed.length >= 2)
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

export interface ParsedDeadlineCommand {
  action: "clear" | "set";
  deadline?: BearingsDeadline;
}

/**
 * Parse `/bearings deadline ...` arguments:
 * - `clear`
 * - `<timeSpec> ["label"|label]`
 */
export function parseDeadlineArgs(
  rawArgs: string,
  nowMs: number = Date.now(),
): { ok: true; value: ParsedDeadlineCommand } | { ok: false; error: string } {
  const trimmed = rawArgs.trim();
  if (!trimmed) {
    return {
      ok: false,
      error: 'Usage: /bearings deadline <ISO | HH:MM | +duration> "<label>" | clear',
    };
  }
  if (trimmed.toLowerCase() === "clear") {
    return { ok: true, value: { action: "clear" } };
  }

  // Split first token (timeSpec) from remainder (label)
  const firstSpace = trimmed.search(/\s/);
  const timeToken = firstSpace === -1 ? trimmed : trimmed.slice(0, firstSpace);
  const labelPart = firstSpace === -1 ? "" : stripQuotes(trimmed.slice(firstSpace + 1));

  const targetTs = parseDeadlineTime(timeToken, nowMs);
  if (targetTs === null) {
    return {
      ok: false,
      error: `Could not parse deadline time "${timeToken}". Use ISO (2026-12-15T17:00), HH:MM (17:00), or +duration (+1h30m).`,
    };
  }

  return {
    ok: true,
    value: {
      action: "set",
      deadline: {
        label: labelPart || "deadline",
        targetTs,
        setAtTs: nowMs,
      },
    },
  };
}

export function getDeadlineUrgencyBucket(deadline: BearingsDeadline | null, nowMs: number): string {
  if (!deadline) return "none";
  const remaining = deadline.targetTs - nowMs;
  if (remaining <= 0) return "overdue";
  if (remaining < 15 * 60_000) return "<15m";
  if (remaining < 60 * 60_000) return "15m-1h";
  if (remaining < 24 * 60 * 60_000) return "1h-24h";
  return ">24h";
}

export function formatDeadlineSummary(deadline: BearingsDeadline, nowMs: number): string {
  const remaining = deadline.targetTs - nowMs;
  if (remaining <= 0) {
    return `"${deadline.label}" OVERDUE by ${formatDurationCompact(Math.abs(remaining))}`;
  }
  return `"${deadline.label}" in ${formatDurationCompact(remaining)}`;
}
