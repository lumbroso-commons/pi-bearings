import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import { computeCalendarRhythm, formatDurationCompact, parseDeadlineTime } from "./deadlines.ts";
import { matchTriggerFallback } from "./presence.ts";
import type { BearingsTriggerSource, TriggerFallbackPattern } from "./types.ts";

export const LIFECYCLE_ENTRY_TYPE = "pi-bearings.lifecycle" as const;
export const DEFAULT_TIMELOG_GAP_THRESHOLD_MS = 5 * 60_000;

export type TimelogOrigin = "human" | "assistant" | "tool" | "injected" | "system";
export type TimelogGapKind = "idle" | "offline" | "unknown";

export interface BearingsLifecycleEntryData {
  kind: "start" | "shutdown";
  reason: string;
  ts: number;
}

export interface TimelogEntry {
  turnIndex: number;
  entryId: string;
  role: "user" | "assistant" | "toolResult" | "custom" | "compaction" | "gap";
  origin: TimelogOrigin;
  provenance: "observed" | "restored" | "summarized";
  customType?: string;
  triggerSource?: BearingsTriggerSource;
  triggerSender?: string;
  timestampMs: number;
  isoUtc: string;
  localClock: string;
  gapFromPrevMs: number | null;
  gapKind?: TimelogGapKind;
  gapDurationMs?: number;
  gapFromEntryId?: string;
  gapToEntryId?: string;
  durationMs?: number;
  toolNames?: string[];
  model?: string;
  tokensBefore?: number;
  firstKeptEntryId?: string | null;
  compactedBefore?: boolean;
  preview?: string;
}

export interface BranchTimelogResult {
  entries: TimelogEntry[];
  totalEntries: number;
  sessionStartMs: number | null;
  latestMs: number | null;
  totalDurationMs: number;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

function formatLocalClock(tsMs: number): string {
  const d = new Date(tsMs);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

function extractTextPreview(content: unknown, maxChars = 120): string | undefined {
  let raw = "";
  if (typeof content === "string") {
    raw = content;
  } else if (Array.isArray(content)) {
    const parts: string[] = [];
    for (const part of content) {
      if (part && typeof part === "object" && (part as { type?: unknown }).type === "text") {
        const text = (part as { text?: unknown }).text;
        if (typeof text === "string") parts.push(text);
      }
    }
    raw = parts.join(" ");
  }
  const normalized = raw.replace(/\s+/g, " ").trim();
  if (!normalized) return undefined;
  return normalized.length > maxChars ? `${normalized.slice(0, maxChars - 1)}…` : normalized;
}

function getEntryTimestampMs(entry: SessionEntry): number | null {
  if (entry.type === "message") {
    const rawTs = (entry.message as { timestamp?: unknown }).timestamp;
    if (typeof rawTs === "number" && Number.isFinite(rawTs)) return rawTs;
  }
  const parsed = Date.parse(entry.timestamp);
  return Number.isFinite(parsed) ? parsed : null;
}

export interface BuildTimelogOptions {
  role?: "user" | "assistant" | "toolResult" | "custom" | "compaction" | "gap";
  turnStart?: number;
  turnEnd?: number;
  limit?: number;
  includePreview?: boolean;
  gapThresholdMs?: number;
  fallbackPatterns?: readonly TriggerFallbackPattern[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

/**
 * Project a Pi branch into a chronological timelog of turns/entries for `codemode` inspection.
 * Uses `entryId` as stable anchor (`turnIndex` is branch-relative across `/tree` switches),
 * records per-block model attribution, surfaces explicit `compaction` boundaries, emits typed
 * `gap` blocks (`idle` vs. `offline` vs. `unknown`) from `pi-bearings.lifecycle` markers, and
 * shares `matchTriggerFallback` origin typing so timelog & `humanIdleMs` stay consistent.
 */
export function buildBranchTimelog(
  branchEntries: readonly SessionEntry[],
  options: BuildTimelogOptions = {},
): BranchTimelogResult {
  const gapThresholdMs =
    typeof options.gapThresholdMs === "number" && Number.isFinite(options.gapThresholdMs)
      ? Math.max(0, options.gapThresholdMs)
      : DEFAULT_TIMELOG_GAP_THRESHOLD_MS;

  const all: TimelogEntry[] = [];
  let prevTs: number | null = null;
  let prevEntryId: string | null = null;
  let sawCompaction = false;
  let seq = 0;

  let hasLiveLifecycle = false;
  let sawOfflineBoundary = false;

  const maybeEmitGap = (currTs: number, currEntryId: string): void => {
    if (prevTs === null || prevEntryId === null) {
      sawOfflineBoundary = false;
      return;
    }
    const deltaMs = Math.max(0, currTs - prevTs);
    if (gapThresholdMs > 0 && deltaMs >= gapThresholdMs) {
      const gapKind: TimelogGapKind = sawOfflineBoundary
        ? "offline"
        : hasLiveLifecycle
          ? "idle"
          : "unknown";
      seq += 1;
      all.push({
        turnIndex: seq,
        entryId: `gap:${prevEntryId}->${currEntryId}`,
        role: "gap",
        origin: "system",
        provenance: gapKind === "idle" ? "observed" : "restored",
        timestampMs: prevTs,
        isoUtc: new Date(prevTs).toISOString(),
        localClock: formatLocalClock(prevTs),
        gapFromPrevMs: deltaMs,
        gapKind,
        gapDurationMs: deltaMs,
        gapFromEntryId: prevEntryId,
        gapToEntryId: currEntryId,
      });
    }
    sawOfflineBoundary = false;
  };

  for (const entry of branchEntries) {
    if (entry.type === "custom" && entry.customType === LIFECYCLE_ENTRY_TYPE && isRecord(entry.data)) {
      const lc = entry.data as Partial<BearingsLifecycleEntryData>;
      if (lc.kind === "shutdown") {
        if (lc.reason !== "reload") {
          sawOfflineBoundary = true;
          hasLiveLifecycle = false;
        }
      } else if (lc.kind === "start") {
        if (lc.reason === "resume" || lc.reason === "fork" || lc.reason === "new" || (lc.reason === "startup" && prevTs !== null)) {
          sawOfflineBoundary = true;
        }
        hasLiveLifecycle = true;
      }
      continue;
    }

    if (entry.type === "compaction") {
      sawCompaction = true;
      const ts = getEntryTimestampMs(entry);
      if (ts !== null) {
        maybeEmitGap(ts, entry.id);
        seq += 1;
        const gapFromPrevMs = prevTs !== null ? Math.max(0, ts - prevTs) : null;
        prevTs = ts;
        prevEntryId = entry.id;
        all.push({
          turnIndex: seq,
          entryId: entry.id,
          role: "compaction",
          origin: "system",
          provenance: "summarized",
          timestampMs: ts,
          isoUtc: new Date(ts).toISOString(),
          localClock: formatLocalClock(ts),
          gapFromPrevMs,
          tokensBefore: entry.tokensBefore,
          firstKeptEntryId: entry.firstKeptEntryId ?? null,
        });
      }
      continue;
    }

    if (entry.type !== "message" && entry.type !== "custom_message") continue;

    const ts = getEntryTimestampMs(entry);
    if (ts === null) continue;

    let role: TimelogEntry["role"];
    let origin: TimelogOrigin;
    let customType: string | undefined;
    let triggerSource: BearingsTriggerSource | undefined;
    let triggerSender: string | undefined;
    let durationMs: number | undefined;
    let toolNames: string[] | undefined;
    let model: string | undefined;
    let preview: string | undefined;

    if (entry.type === "custom_message") {
      role = "custom";
      customType = entry.customType;
      if (entry.customType.startsWith("pi-bearings:")) {
        origin = "system";
      } else {
        origin = "injected";
        triggerSource = "async_callback";
      }
      if (options.includePreview) {
        preview = extractTextPreview(entry.content);
      }
    } else {
      const msg = entry.message as unknown as Record<string, unknown>;
      const msgRole = msg.role;
      if (msgRole !== "user" && msgRole !== "assistant" && msgRole !== "toolResult") {
        continue;
      }
      role = msgRole;
      if (role === "user") {
        const text = extractTextPreview(msg.content, 400) ?? "";
        const fallback = matchTriggerFallback(text, options.fallbackPatterns);
        if (fallback) {
          origin = "injected";
          triggerSource = fallback.kind;
          triggerSender = fallback.sender;
        } else {
          origin = "human";
          triggerSource = "human_interactive";
        }
        if (options.includePreview) {
          preview = extractTextPreview(msg.content);
        }
      } else if (role === "assistant") {
        origin = "assistant";
        if (typeof msg.model === "string") {
          model = typeof msg.provider === "string" ? `${msg.provider}/${msg.model}` : msg.model;
        }
        if (Array.isArray(msg.content)) {
          const calls = msg.content
            .filter((c) => c && typeof c === "object" && (c as { type?: unknown }).type === "toolCall")
            .map((c) => (c as { name?: unknown }).name)
            .filter((n): n is string => typeof n === "string");
          if (calls.length > 0) toolNames = calls;
        }
        if (options.includePreview) {
          preview = extractTextPreview(msg.content);
        }
      } else {
        origin = "tool";
        if (typeof msg.toolName === "string") toolNames = [msg.toolName];
        if (typeof msg.durationMs === "number" && Number.isFinite(msg.durationMs)) {
          durationMs = Math.round(msg.durationMs);
        }
        if (options.includePreview) {
          preview = extractTextPreview(msg.content);
        }
      }
    }

    maybeEmitGap(ts, entry.id);
    seq += 1;
    const gapFromPrevMs = prevTs !== null ? Math.max(0, ts - prevTs) : null;
    prevTs = ts;
    prevEntryId = entry.id;

    all.push({
      turnIndex: seq,
      entryId: entry.id,
      role,
      origin,
      provenance: "restored",
      ...(customType ? { customType } : {}),
      ...(triggerSource ? { triggerSource } : {}),
      ...(triggerSender ? { triggerSender } : {}),
      timestampMs: ts,
      isoUtc: new Date(ts).toISOString(),
      localClock: formatLocalClock(ts),
      gapFromPrevMs,
      ...(durationMs !== undefined ? { durationMs } : {}),
      ...(toolNames ? { toolNames } : {}),
      ...(model ? { model } : {}),
      ...(sawCompaction ? { compactedBefore: true } : {}),
      ...(preview ? { preview } : {}),
    });
    sawCompaction = false;
  }

  const sessionStartMs = all.length > 0 ? all[0]!.timestampMs : null;
  const latestMs = all.length > 0 ? all[all.length - 1]!.timestampMs : null;
  const totalDurationMs =
    sessionStartMs !== null && latestMs !== null ? Math.max(0, latestMs - sessionStartMs) : 0;

  let filtered = all;
  if (options.role) {
    filtered = filtered.filter((e) => e.role === options.role);
  }
  if (typeof options.turnStart === "number" && Number.isFinite(options.turnStart)) {
    filtered = filtered.filter((e) => e.turnIndex >= options.turnStart!);
  }
  if (typeof options.turnEnd === "number" && Number.isFinite(options.turnEnd)) {
    filtered = filtered.filter((e) => e.turnIndex <= options.turnEnd!);
  }
  if (typeof options.limit === "number" && Number.isFinite(options.limit) && options.limit > 0) {
    filtered = filtered.slice(-Math.floor(options.limit));
  }

  return {
    entries: filtered,
    totalEntries: all.length,
    sessionStartMs,
    latestMs,
    totalDurationMs,
  };
}

export type TimeCalcOp =
  | { op: "now"; timeZone?: string }
  | { op: "parse"; input: string | number }
  | { op: "delta"; from: string | number; to: string | number }
  | { op: "add"; base: string | number; offsetMs?: number; duration?: string }
  | { op: "format_duration"; ms: number }
  | { op: "convert_tz"; timestamp: string | number; timeZone: string }
  | { op: "window_check"; timestamp?: string | number; startHHMM: string; endHHMM: string; timeZone?: string }
  | { op: "deadline_status"; target: string | number; now?: string | number };

function resolveTimestamp(input: string | number | undefined, nowMs: number): number | null {
  if (input === undefined) return nowMs;
  if (typeof input === "number") return Number.isFinite(input) ? input : null;
  const trimmed = input.trim();
  if (!trimmed) return null;
  if (/^\d{10,13}$/.test(trimmed)) {
    const num = Number(trimmed);
    return trimmed.length === 10 ? num * 1000 : num;
  }
  const deadlineParsed = parseDeadlineTime(trimmed, nowMs);
  if (deadlineParsed !== null) return deadlineParsed;
  const dateParsed = Date.parse(trimmed);
  return Number.isFinite(dateParsed) ? dateParsed : null;
}

function formatInTimeZone(tsMs: number, timeZone?: string): {
  formatted: string;
  hhmm: string;
  weekday: string;
  timeZone: string;
} {
  const tz = timeZone || Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const d = new Date(tsMs);
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    weekday: "short",
    hour12: false,
  }).formatToParts(d);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  const hh = get("hour") === "24" ? "00" : get("hour");
  const mm = get("minute");
  const ss = get("second");
  return {
    formatted: `${get("year")}-${get("month")}-${get("day")} ${hh}:${mm}:${ss} (${tz})`,
    hhmm: `${hh}:${mm}`,
    weekday: get("weekday"),
    timeZone: tz,
  };
}

function parseHhmmMinutes(hhmm: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm.trim());
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return null;
  return hh * 60 + mm;
}

/**
 * Execute deterministic batch temporal calculations for `bearings_time_calc` (`codemode`).
 */
export function executeTimeCalcBatch(
  ops: readonly TimeCalcOp[],
  nowMs: number = Date.now(),
): Array<Record<string, unknown>> {
  return ops.map((op) => {
    try {
      switch (op.op) {
        case "now": {
          const tzInfo = formatInTimeZone(nowMs, op.timeZone);
          return {
            ok: true,
            op: "now",
            epochMs: nowMs,
            isoUtc: new Date(nowMs).toISOString(),
            ...tzInfo,
            rhythm: computeCalendarRhythm(nowMs),
          };
        }
        case "parse": {
          const ts = resolveTimestamp(op.input, nowMs);
          if (ts === null) return { ok: false, op: "parse", error: `Unparseable timestamp: ${String(op.input)}` };
          return {
            ok: true,
            op: "parse",
            epochMs: ts,
            isoUtc: new Date(ts).toISOString(),
            rhythm: computeCalendarRhythm(ts),
          };
        }
        case "delta": {
          const fromMs = resolveTimestamp(op.from, nowMs);
          const toMs = resolveTimestamp(op.to, nowMs);
          if (fromMs === null || toMs === null) {
            return { ok: false, op: "delta", error: "Invalid from or to timestamp" };
          }
          const diffMs = toMs - fromMs;
          const absMs = Math.abs(diffMs);
          return {
            ok: true,
            op: "delta",
            diffMs,
            absMs,
            seconds: diffMs / 1000,
            minutes: diffMs / 60_000,
            hours: diffMs / 3_600_000,
            days: diffMs / 86_400_000,
            compact: `${diffMs < 0 ? "-" : ""}${formatDurationCompact(absMs)}`,
          };
        }
        case "add": {
          const baseMs = resolveTimestamp(op.base, nowMs);
          if (baseMs === null) return { ok: false, op: "add", error: "Invalid base timestamp" };
          let offset = typeof op.offsetMs === "number" && Number.isFinite(op.offsetMs) ? op.offsetMs : 0;
          if (op.duration) {
            const sign = op.duration.trim().startsWith("-") ? -1 : 1;
            const norm = op.duration.trim().replace(/^[+-]/, "");
            const target = parseDeadlineTime(`+${norm}`, 0);
            if (target === null) {
              return { ok: false, op: "add", error: `Invalid duration: ${op.duration}` };
            }
            offset += sign * target;
          }
          const resultMs = baseMs + offset;
          return {
            ok: true,
            op: "add",
            epochMs: resultMs,
            isoUtc: new Date(resultMs).toISOString(),
            rhythm: computeCalendarRhythm(resultMs),
          };
        }
        case "format_duration": {
          const ms = Number.isFinite(op.ms) ? op.ms : 0;
          return {
            ok: true,
            op: "format_duration",
            ms,
            compact: `${ms < 0 ? "-" : ""}${formatDurationCompact(Math.abs(ms))}`,
          };
        }
        case "convert_tz": {
          const ts = resolveTimestamp(op.timestamp, nowMs);
          if (ts === null) return { ok: false, op: "convert_tz", error: "Invalid timestamp" };
          const tzInfo = formatInTimeZone(ts, op.timeZone);
          return {
            ok: true,
            op: "convert_tz",
            epochMs: ts,
            isoUtc: new Date(ts).toISOString(),
            ...tzInfo,
          };
        }
        case "window_check": {
          const ts = resolveTimestamp(op.timestamp, nowMs);
          const startMin = parseHhmmMinutes(op.startHHMM);
          const endMin = parseHhmmMinutes(op.endHHMM);
          if (ts === null || startMin === null || endMin === null) {
            return { ok: false, op: "window_check", error: "Invalid timestamp or HH:MM window" };
          }
          const tzInfo = formatInTimeZone(ts, op.timeZone);
          const curMin = parseHhmmMinutes(tzInfo.hhmm)!;
          const inWindow =
            startMin <= endMin
              ? curMin >= startMin && curMin < endMin
              : curMin >= startMin || curMin < endMin;
          return {
            ok: true,
            op: "window_check",
            inWindow,
            hhmm: tzInfo.hhmm,
            timeZone: tzInfo.timeZone,
          };
        }
        case "deadline_status": {
          const refMs = resolveTimestamp(op.now, nowMs);
          const targetMs = resolveTimestamp(op.target, refMs ?? nowMs);
          if (refMs === null || targetMs === null) {
            return { ok: false, op: "deadline_status", error: "Invalid target or reference time" };
          }
          const remainingMs = targetMs - refMs;
          return {
            ok: true,
            op: "deadline_status",
            targetMs,
            remainingMs,
            overdue: remainingMs <= 0,
            compact: remainingMs <= 0 ? `OVERDUE by ${formatDurationCompact(Math.abs(remainingMs))}` : formatDurationCompact(remainingMs),
          };
        }
      }
    } catch (err) {
      return { ok: false, op: (op as { op?: string }).op ?? "unknown", error: err instanceof Error ? err.message : String(err) };
    }
  });
}
