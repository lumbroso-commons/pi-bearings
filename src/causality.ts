import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import type { MidStreamOverlapRecord, SlowToolRecord, ToolLatencyStats } from "./types.ts";

export const BEARINGS_STATUS_KEY = "00-bearings-wrote" as const;
export const FOOTER_TICK_INTERVAL_MS = 15_000;
export const SLOW_TOOL_THRESHOLD_MS = 2_000;
const MAX_STORED_OVERLAPS = 200;
const MAX_STORED_ASSISTANT_ENDS = 200;
const MAX_PENDING_SLOW_TOOLS = 10;
const MAX_SAMPLES_PER_TOOL = 50;
const MIN_SAMPLES_FOR_ANOMALY = 3;
const MIN_ANOMALY_DURATION_MS = 1_000;

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

export function isSameLocalDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function formatClockHms(tsMs: number): string {
  const d = new Date(tsMs);
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
}

export function formatWrittenClock(tsMs: number, nowMs: number): string {
  const d = new Date(tsMs);
  const now = new Date(nowMs);
  if (isSameLocalDay(d, now)) {
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;
  }
  const month = d.toLocaleString("en-US", { month: "short" });
  return `${month} ${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
}

export function formatWrittenAge(deltaMs: number): string {
  const clamped = Math.max(0, deltaMs);
  if (clamped < 15_000) return "just now";
  const secs = Math.floor(clamped / 1000);
  if (secs < 60) return `${secs}s ago`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  if (hours < 24) return remMins > 0 ? `${hours}h ${remMins}m ago` : `${hours}h ago`;
  const days = Math.floor(hours / 24);
  return `${days}d ago`;
}

/**
 * Monochrome, zero-emoji footer chrome matching Strike №150.
 */
export function formatWrittenStatus(lastAssistantTs: number, nowMs: number): string {
  const clock = formatWrittenClock(lastAssistantTs, nowMs);
  const age = formatWrittenAge(nowMs - lastAssistantTs);
  return `Written at ${clock} (${age}) ·`;
}

/**
 * Scan session branch entries for the latest assistant message timestamp.
 */
export function findLatestAssistantTimestamp(entries: readonly SessionEntry[]): number | null {
  let latest: number | null = null;
  for (const entry of entries) {
    if (entry.type === "message" && entry.message.role === "assistant") {
      const msgTs = (entry.message as { timestamp?: unknown }).timestamp;
      if (typeof msgTs === "number" && Number.isFinite(msgTs)) {
        if (latest === null || msgTs > latest) latest = msgTs;
        continue;
      }
      const entryTs = Date.parse(entry.timestamp);
      if (Number.isFinite(entryTs) && (latest === null || entryTs > latest)) {
        latest = entryTs;
      }
    }
  }
  return latest;
}

export function formatOverlapAnnotation(record: MidStreamOverlapRecord): string {
  const deltaSec = Math.max(1, Math.round(record.overlapMs / 1000));
  return `[bearings-overlap: queued mid-stream at ${formatClockHms(record.userMsgTs)} (${deltaSec}s BEFORE preceding reply finished streaming at ${formatClockHms(record.prevAssistantEndMs)})]`;
}

export interface CausalityTrackerOptions {
  now?: () => number;
  slowToolThresholdMs?: number;
  toolAnomalyRatio?: number;
}

function computePercentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1));
  return sorted[idx] ?? 0;
}

function computeMedian(sorted: readonly number[]): number {
  if (sorted.length === 0) return 0;
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0;
  return Math.round(((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2);
}

/**
 * Tracks outbound assistant message timestamps, mid-stream queue overlap causality
 * (monotonic & prefix-cache-safe), and tool wall-clock execution durations.
 */
export class CausalityTracker {
  private readonly now: () => number;
  private slowToolThresholdMs: number;
  private toolAnomalyRatio: number;

  private lastAssistantMessageTs: number | null = null;
  private lastAssistantEndMs: number | null = null;
  private assistantEndByStartTs = new Map<number, number>();
  private pendingQueuedInput: { timestamp: number; streamingBehavior: "steer" | "followUp" } | null = null;
  private lastQueuedOverlapMs: number | null = null;

  /**
   * Monotonic map from user message timestamp -> mid-stream overlap record.
   * Once recorded, an entry is NEVER retracted so historical turns stay byte-identical
   * across subsequent turns (preserving KV-cache prefixes & preserved thinking signatures).
   */
  private monotonicOverlaps = new Map<number, MidStreamOverlapRecord>();

  private inFlightToolStarts = new Map<string, number>();
  private pendingSlowTools: SlowToolRecord[] = [];
  private recentSlowTools: SlowToolRecord[] = [];
  private toolDurationHistory = new Map<string, number[]>();

  constructor(options: CausalityTrackerOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.slowToolThresholdMs = options.slowToolThresholdMs ?? SLOW_TOOL_THRESHOLD_MS;
    this.toolAnomalyRatio = options.toolAnomalyRatio ?? 0;
  }

  setSlowToolThresholdMs(ms: number): void {
    if (Number.isFinite(ms) && ms >= 0) {
      this.slowToolThresholdMs = ms;
    }
  }

  setToolAnomalyRatio(ratio: number): void {
    if (Number.isFinite(ratio) && ratio >= 0) {
      this.toolAnomalyRatio = ratio;
    }
  }

  resetSession(): void {
    this.lastAssistantMessageTs = null;
    this.lastAssistantEndMs = null;
    this.assistantEndByStartTs.clear();
    this.pendingQueuedInput = null;
    this.lastQueuedOverlapMs = null;
    this.monotonicOverlaps.clear();
    this.inFlightToolStarts.clear();
    this.pendingSlowTools = [];
    this.recentSlowTools = [];
    this.toolDurationHistory.clear();
  }

  setLastAssistantEndMs(ts: number | null): void {
    this.lastAssistantEndMs = ts;
  }

  setLastAssistantMessageTs(ts: number | null): void {
    this.lastAssistantMessageTs = ts;
  }

  getLastAssistantMessageTs(): number | null {
    return this.lastAssistantMessageTs;
  }

  getLastAssistantEndMs(): number | null {
    return this.lastAssistantEndMs;
  }

  getLastQueuedOverlapMs(): number | null {
    return this.lastQueuedOverlapMs;
  }

  consumeLastQueuedOverlapMs(): number | null {
    const val = this.lastQueuedOverlapMs;
    this.lastQueuedOverlapMs = null;
    return val;
  }

  restoreOverlapRecord(record: MidStreamOverlapRecord): void {
    if (
      typeof record.userMsgTs === "number" &&
      typeof record.prevAssistantEndMs === "number" &&
      typeof record.overlapMs === "number" &&
      record.overlapMs > 0
    ) {
      this.monotonicOverlaps.set(record.userMsgTs, record);
      this.trimMap(this.monotonicOverlaps, MAX_STORED_OVERLAPS);
    }
  }

  recordQueuedInput(streamingBehavior: "steer" | "followUp", timestamp: number = this.now()): void {
    this.pendingQueuedInput = { timestamp, streamingBehavior };
  }

  recordAssistantMessageEnd(msgStartTs?: number, endedAtMs: number = this.now()): void {
    this.lastAssistantEndMs = endedAtMs;
    this.lastAssistantMessageTs =
      typeof msgStartTs === "number" && Number.isFinite(msgStartTs) ? msgStartTs : endedAtMs;

    if (typeof msgStartTs === "number" && Number.isFinite(msgStartTs)) {
      this.assistantEndByStartTs.set(msgStartTs, endedAtMs);
      this.trimMap(this.assistantEndByStartTs, MAX_STORED_ASSISTANT_ENDS);
    }
  }

  /**
   * Observe a finalized user message (`message_end` with `role === "user"`).
   * If the user message timestamp precedes the previous assistant completion timestamp,
   * returns the newly recorded `MidStreamOverlapRecord` (so the caller can persist it).
   */
  observeUserMessage(userMsgTs: number): MidStreamOverlapRecord | null {
    if (!Number.isFinite(userMsgTs)) return null;
    if (this.pendingQueuedInput && Math.abs(this.pendingQueuedInput.timestamp - userMsgTs) < 5_000) {
      this.pendingQueuedInput = null;
    }

    if (this.lastAssistantEndMs !== null && userMsgTs < this.lastAssistantEndMs) {
      const overlapMs = this.lastAssistantEndMs - userMsgTs;
      const record: MidStreamOverlapRecord = {
        userMsgTs,
        prevAssistantEndMs: this.lastAssistantEndMs,
        overlapMs,
      };
      this.monotonicOverlaps.set(userMsgTs, record);
      this.trimMap(this.monotonicOverlaps, MAX_STORED_OVERLAPS);
      this.lastQueuedOverlapMs = overlapMs;
      return record;
    }

    return null;
  }

  /**
   * Check whether a `before_agent_start` turn was queued prior to the last assistant end.
   */
  resolveBeforeAgentStartOverlap(nowMs: number = this.now()): number | null {
    if (this.pendingQueuedInput && this.lastAssistantEndMs !== null) {
      const queuedTs = this.pendingQueuedInput.timestamp;
      this.pendingQueuedInput = null;
      if (queuedTs < this.lastAssistantEndMs) {
        const overlapMs = this.lastAssistantEndMs - queuedTs;
        this.lastQueuedOverlapMs = overlapMs;
        return overlapMs;
      }
    }
    if (this.lastQueuedOverlapMs !== null) {
      const val = this.lastQueuedOverlapMs;
      this.lastQueuedOverlapMs = null;
      return val;
    }
    if (this.lastAssistantEndMs !== null && nowMs < this.lastAssistantEndMs) {
      return this.lastAssistantEndMs - nowMs;
    }
    return null;
  }

  /**
   * Deterministically annotate user messages that carry a recorded mid-stream overlap.
   * Safe for `context_with_system`: NEVER mutates system messages, NEVER retracts prior annotations,
   * and returns `undefined` when no overlapping messages exist in `messages`.
   */
  annotateOverlappingMessages(messages: readonly AgentMessage[]): AgentMessage[] | undefined {
    if (this.monotonicOverlaps.size === 0 || messages.length === 0) {
      return undefined;
    }

    let changed = false;
    const next = messages.slice();

    for (let i = 0; i < next.length; i++) {
      const m = next[i] as { role?: string; timestamp?: unknown; content?: unknown } | undefined;
      if (!m || m.role !== "user" || typeof m.timestamp !== "number") continue;
      const overlap = this.monotonicOverlaps.get(m.timestamp);
      if (!overlap) continue;

      const annotation = formatOverlapAnnotation(overlap);
      if (typeof m.content === "string") {
        if (m.content.includes("[bearings-overlap:")) continue;
        next[i] = { ...m, content: `${m.content}\n\n${annotation}` } as AgentMessage;
        changed = true;
      } else if (Array.isArray(m.content)) {
        const alreadyAnnotated = m.content.some(
          (part) =>
            part &&
            typeof part === "object" &&
            (part as { type?: unknown }).type === "text" &&
            typeof (part as { text?: unknown }).text === "string" &&
            ((part as { text: string }).text).includes("[bearings-overlap:"),
        );
        if (alreadyAnnotated) continue;

        const clonedContent = m.content.map((part) =>
          part && typeof part === "object" ? { ...(part as Record<string, unknown>) } : part,
        );
        let appended = false;
        for (let j = clonedContent.length - 1; j >= 0; j--) {
          const block = clonedContent[j] as { type?: string; text?: string } | undefined;
          if (block && block.type === "text" && typeof block.text === "string") {
            block.text = `${block.text}\n\n${annotation}`;
            appended = true;
            break;
          }
        }
        if (!appended) {
          clonedContent.push({ type: "text", text: annotation });
        }
        next[i] = { ...m, content: clonedContent } as AgentMessage;
        changed = true;
      }
    }

    return changed ? next : undefined;
  }

  recordToolStart(toolCallId: string, nowMs: number = this.now()): void {
    this.inFlightToolStarts.set(toolCallId, nowMs);
  }

  recordToolEnd(
    toolCallId: string,
    toolName: string,
    reportedDurationMs: number | undefined,
    isError: boolean,
    nowMs: number = this.now(),
  ): SlowToolRecord | null {
    const startMs = this.inFlightToolStarts.get(toolCallId);
    this.inFlightToolStarts.delete(toolCallId);

    const durationMs =
      typeof reportedDurationMs === "number" && Number.isFinite(reportedDurationMs)
        ? reportedDurationMs
        : startMs !== undefined
          ? Math.max(0, nowMs - startMs)
          : undefined;

    if (durationMs === undefined) {
      return null;
    }

    const rounded = Math.round(durationMs);
    const history = this.toolDurationHistory.get(toolName) ?? [];
    let anomalyRatio: number | undefined;
    if (this.toolAnomalyRatio > 0 && history.length >= MIN_SAMPLES_FOR_ANOMALY) {
      const sorted = [...history].sort((a, b) => a - b);
      const medianMs = computeMedian(sorted);
      if (medianMs > 0) {
        const ratio = rounded / medianMs;
        if (ratio >= this.toolAnomalyRatio && rounded >= MIN_ANOMALY_DURATION_MS) {
          anomalyRatio = Math.round(ratio * 10) / 10;
        }
      }
    }

    history.push(rounded);
    if (history.length > MAX_SAMPLES_PER_TOOL) {
      history.shift();
    }
    this.toolDurationHistory.set(toolName, history);

    const hitsThreshold = this.slowToolThresholdMs > 0 && rounded >= this.slowToolThresholdMs;
    if (!hitsThreshold && anomalyRatio === undefined) {
      return null;
    }

    const record: SlowToolRecord = {
      toolName,
      durationMs: rounded,
      isError,
      timestamp: nowMs,
      ...(anomalyRatio !== undefined ? { anomalyRatio } : {}),
    };
    this.pendingSlowTools.push(record);
    if (this.pendingSlowTools.length > MAX_PENDING_SLOW_TOOLS) {
      this.pendingSlowTools.shift();
    }
    this.recentSlowTools.push(record);
    if (this.recentSlowTools.length > MAX_PENDING_SLOW_TOOLS) {
      this.recentSlowTools.shift();
    }
    return record;
  }

  getToolStats(toolName: string): ToolLatencyStats | null {
    const history = this.toolDurationHistory.get(toolName);
    if (!history || history.length === 0) return null;
    const sorted = [...history].sort((a, b) => a - b);
    return {
      toolName,
      count: history.length,
      medianMs: computeMedian(sorted),
      p95Ms: computePercentile(sorted, 0.95),
      maxMs: sorted[sorted.length - 1] ?? 0,
      lastMs: history[history.length - 1] ?? 0,
    };
  }

  getAllToolStats(): ToolLatencyStats[] {
    const stats: ToolLatencyStats[] = [];
    for (const toolName of this.toolDurationHistory.keys()) {
      const s = this.getToolStats(toolName);
      if (s) stats.push(s);
    }
    stats.sort((a, b) => b.count - a.count || a.toolName.localeCompare(b.toolName));
    return stats;
  }

  peekPendingSlowTools(): SlowToolRecord[] {
    return this.pendingSlowTools.slice();
  }

  peekRecentSlowTools(): SlowToolRecord[] {
    return this.recentSlowTools.slice();
  }

  consumePendingSlowTools(): SlowToolRecord[] {
    const out = this.pendingSlowTools.slice();
    this.pendingSlowTools = [];
    return out;
  }

  private trimMap<K, V>(map: Map<K, V>, maxEntries: number): void {
    while (map.size > maxEntries) {
      const oldestKey = map.keys().next().value;
      if (oldestKey === undefined) break;
      map.delete(oldestKey);
    }
  }
}
