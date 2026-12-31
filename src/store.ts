import {
  BEARINGS_PROTOCOL_VERSION,
  type BearingsContribution,
  type BearingsContributionCadence,
  type BearingsContributionVisibility,
  type BearingsStoredContribution,
} from "./types.ts";

export const CONTRIBUTION_ID_RE = /^[a-z0-9][a-z0-9_-]{0,31}$/;
export const CONTRIBUTION_KEY_RE = /^[a-z][a-z0-9_-]{0,15}$/;
export const MAX_CONTRIBUTION_RENDER_CHARS = 64;

const ANSI_ESCAPE_RE = /[\u001b\u009b](?:\[[0-9;?]*[ -/]*[@-~]|\][^\u0007\u001b]*(?:\u0007|\u001b\\))/g;

export function sanitizeContributionSummary(raw: string): {
  fullSummary: string;
  sanitizedSummary: string;
  renderedSummary: string;
  truncated: boolean;
} {
  const fullSummary = raw;
  const sanitizedSummary = raw
    .replace(ANSI_ESCAPE_RE, "")
    .replace(/[\r\n\t]+/g, " ")
    .replace(/·/g, ";")
    .replace(/\]/g, ")")
    .replace(/\s{2,}/g, " ")
    .trim();

  if (sanitizedSummary.length <= MAX_CONTRIBUTION_RENDER_CHARS) {
    return {
      fullSummary,
      sanitizedSummary,
      renderedSummary: sanitizedSummary,
      truncated: false,
    };
  }

  return {
    fullSummary,
    sanitizedSummary,
    renderedSummary: `${sanitizedSummary.slice(0, MAX_CONTRIBUTION_RENDER_CHARS - 1)}…`,
    truncated: true,
  };
}

export function isExternalSignalEnabled(id: string, externalSignals: boolean | string[]): boolean {
  if (externalSignals === true) return true;
  if (externalSignals === false) return false;
  return externalSignals.includes(id);
}

interface InternalEntry extends BearingsStoredContribution {
  lastEmittedRendered?: string;
}

/**
 * Passive Bearings Information Store for `pi:bearings:contribute` (`protocol: 1`).
 * Constitutional law: the capsule is a rendering; the store is the record; the capsule is never parsed back.
 *
 * Security / ownership note: in-process extensions share `pi.events` (last writer per `(id, key)`
 * wins unless the contributor passes `writerToken` or `sessionId`, in which case first-seen
 * binding rejects conflicting updates for that `id` within the session).
 */
export class BearingsInfoStore {
  private readonly now: () => number;
  /** Public ("all") contributions reachable by capsules, snapshot, details, and codemode. */
  private entries = new Map<string, InternalEntry>();
  /** Human-only ("human") contributions kept structurally separate for `/bearings doctor` only. */
  private humanOnlyEntries = new Map<string, InternalEntry>();
  private idBindings = new Map<string, { sessionId?: string; writerToken?: string }>();

  constructor(options: { now?: () => number } = {}) {
    this.now = options.now ?? (() => Date.now());
  }

  clear(): void {
    this.entries.clear();
    this.humanOnlyEntries.clear();
    this.idBindings.clear();
  }

  ingest(raw: unknown, currentSessionId?: string): BearingsStoredContribution | null {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
    const candidate = raw as Partial<BearingsContribution>;
    if (candidate.protocol !== BEARINGS_PROTOCOL_VERSION) return null;
    if (typeof candidate.id !== "string" || !CONTRIBUTION_ID_RE.test(candidate.id)) return null;
    if (typeof candidate.key !== "string" || !CONTRIBUTION_KEY_RE.test(candidate.key)) return null;
    if (typeof candidate.timestamp !== "number" || !Number.isFinite(candidate.timestamp)) return null;
    if (
      candidate.visibility !== undefined &&
      candidate.visibility !== "all" &&
      candidate.visibility !== "human"
    ) {
      // Fail closed on unrecognized visibility strings rather than silently defaulting to "all"
      return null;
    }
    if (candidate.sessionId && currentSessionId && candidate.sessionId !== currentSessionId) {
      return null;
    }

    const visibility: BearingsContributionVisibility = candidate.visibility ?? "all";

    const incomingWriterToken =
      typeof candidate.writerToken === "string" && candidate.writerToken.trim()
        ? candidate.writerToken.trim()
        : undefined;
    const existingBinding = this.idBindings.get(candidate.id);
    if (existingBinding) {
      if (
        existingBinding.writerToken !== undefined &&
        incomingWriterToken !== existingBinding.writerToken
      ) {
        return null;
      }
      if (
        existingBinding.sessionId !== undefined &&
        candidate.sessionId !== undefined &&
        candidate.sessionId !== existingBinding.sessionId
      ) {
        return null;
      }
    } else if (candidate.sessionId !== undefined || incomingWriterToken !== undefined) {
      this.idBindings.set(candidate.id, {
        ...(candidate.sessionId !== undefined ? { sessionId: candidate.sessionId } : {}),
        ...(incomingWriterToken !== undefined ? { writerToken: incomingWriterToken } : {}),
      });
    }

    const storeKey = `${candidate.id}:${candidate.key}`;
    const effectiveKind: "set" | "clear" =
      candidate.kind === "clear" || candidate.summary === null ? "clear" : "set";

    const cadence: BearingsContributionCadence =
      candidate.cadence === "when_non_empty" ||
      candidate.cadence === "store_only" ||
      candidate.cadence === "on_change"
        ? candidate.cadence
        : "on_change";

    const ttlMs =
      typeof candidate.ttlMs === "number" && Number.isFinite(candidate.ttlMs) && candidate.ttlMs > 0
        ? candidate.ttlMs
        : undefined;

    const details =
      candidate.details && typeof candidate.details === "object" && !Array.isArray(candidate.details)
        ? candidate.details
        : undefined;

    const rawSummary = typeof candidate.summary === "string" ? candidate.summary : "";
    const { fullSummary, sanitizedSummary, renderedSummary, truncated } =
      effectiveKind === "clear"
        ? { fullSummary: "", sanitizedSummary: "", renderedSummary: "", truncated: false }
        : sanitizeContributionSummary(rawSummary);

    const targetMap = visibility === "human" ? this.humanOnlyEntries : this.entries;
    const otherMap = visibility === "human" ? this.entries : this.humanOnlyEntries;
    // Ensure upgrading/downgrading an existing (id, key) across visibility tiers leaves no shadow copy.
    otherMap.delete(storeKey);
    const prev = targetMap.get(storeKey);
    const updatedAt = this.now();
    const entry: InternalEntry = {
      id: candidate.id,
      key: candidate.key,
      kind: effectiveKind,
      visibility,
      fullSummary,
      sanitizedSummary,
      renderedSummary,
      truncated,
      cadence,
      ...(details !== undefined ? { details } : {}),
      ...(ttlMs !== undefined ? { ttlMs } : {}),
      ...(candidate.sessionId ? { sessionId: candidate.sessionId } : {}),
      timestamp: candidate.timestamp,
      updatedAt,
      expired: false,
      ...(prev?.lastEmittedRendered !== undefined ? { lastEmittedRendered: prev.lastEmittedRendered } : {}),
    };

    targetMap.set(storeKey, entry);
    return this.toPublicEntry(entry, updatedAt);
  }

  /**
   * Returns strictly `visibility: "all"` entries. `"human"` entries never enter
   * `BearingsSnapshot`, `CustomMessageEntry.details`, `codemode`, or capsules.
   */
  getAllEntries(nowMs: number = this.now()): BearingsStoredContribution[] {
    const out: BearingsStoredContribution[] = [];
    for (const key of [...this.entries.keys()].sort()) {
      const entry = this.entries.get(key);
      if (entry) out.push(this.toPublicEntry(entry, nowMs));
    }
    return out;
  }

  /**
   * Dedicated human-only accessor for `/bearings doctor` UI rendering ONLY.
   * Never invoked by snapshot builders, capsules, `codemode`, or feedback reports.
   */
  getHumanOnlyEntries(nowMs: number = this.now()): BearingsStoredContribution[] {
    const out: BearingsStoredContribution[] = [];
    for (const key of [...this.humanOnlyEntries.keys()].sort()) {
      const entry = this.humanOnlyEntries.get(key);
      if (entry) out.push(this.toPublicEntry(entry, nowMs));
    }
    return out;
  }

  /**
   * Build capsule-ready namespaced segments (`${id}.${key}=${renderedSummary}`) according to
   * `externalSignals` allowlist, `ttlMs`, and `cadence`. Sorted deterministically by `${id}:${key}`
   * so extension load order never changes capsule ordering.
   */
  getCapsuleSegments(
    externalSignals: boolean | string[],
    nowMs: number = this.now(),
    options: { verbose?: boolean; heartbeat?: boolean } = {},
  ): string[] {
    if (externalSignals === false) return [];
    const segments: string[] = [];

    for (const storeKey of [...this.entries.keys()].sort()) {
      const entry = this.entries.get(storeKey);
      if (!entry) continue;
      if (!isExternalSignalEnabled(entry.id, externalSignals)) continue;
      if (entry.cadence === "store_only") continue;
      const expired = this.isExpired(entry, nowMs);
      if (expired || entry.kind === "clear" || !entry.renderedSummary) {
        delete entry.lastEmittedRendered;
        continue;
      }

      if (entry.cadence === "on_change" && !options.verbose && !options.heartbeat) {
        if (entry.lastEmittedRendered === entry.renderedSummary) {
          continue;
        }
      }

      segments.push(`${entry.id}.${entry.key}=${entry.renderedSummary}`);
      entry.lastEmittedRendered = entry.renderedSummary;
    }

    return segments;
  }

  /**
   * Compute a stable signature of active external capsule contributions for `CapsuleRegimeKey`.
   */
  getRegimeSignature(externalSignals: boolean | string[], nowMs: number = this.now()): string {
    if (externalSignals === false) return "off";
    const parts: string[] = [];
    for (const storeKey of [...this.entries.keys()].sort()) {
      const entry = this.entries.get(storeKey);
      if (!entry) continue;
      if (!isExternalSignalEnabled(entry.id, externalSignals)) continue;
      if (entry.cadence === "store_only") continue;
      if (this.isExpired(entry, nowMs) || entry.kind === "clear" || !entry.renderedSummary) continue;
      parts.push(`${entry.id}.${entry.key}=${entry.renderedSummary}`);
    }
    return parts.join("|") || "none";
  }

  private isExpired(entry: InternalEntry, nowMs: number): boolean {
    if (entry.ttlMs === undefined) return false;
    return nowMs - entry.updatedAt > entry.ttlMs;
  }

  private toPublicEntry(entry: InternalEntry, nowMs: number): BearingsStoredContribution {
    return {
      id: entry.id,
      key: entry.key,
      kind: entry.kind,
      visibility: entry.visibility,
      fullSummary: entry.fullSummary,
      sanitizedSummary: entry.sanitizedSummary,
      renderedSummary: entry.renderedSummary,
      truncated: entry.truncated,
      cadence: entry.cadence,
      ...(entry.details !== undefined ? { details: entry.details } : {}),
      ...(entry.ttlMs !== undefined ? { ttlMs: entry.ttlMs } : {}),
      ...(entry.sessionId ? { sessionId: entry.sessionId } : {}),
      timestamp: entry.timestamp,
      updatedAt: entry.updatedAt,
      expired: this.isExpired(entry, nowMs),
    };
  }
}
