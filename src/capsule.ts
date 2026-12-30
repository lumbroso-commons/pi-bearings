import {
  formatCalendarRhythm,
  formatDeadlineSummary,
  formatDurationCompact,
  getDeadlineUrgencyBucket,
} from "./deadlines.ts";
import { isExternalSignalEnabled } from "./store.ts";
import {
  DEFAULT_CAPSULE_ATOMS,
  type BearingsAtomId,
  type BearingsSnapshot,
  type BearingsStoredContribution,
  type CapsuleRegimeKey,
  type PiServiceTierStateSnapshot,
  type SlowToolRecord,
} from "./types.ts";

export const RESUME_GAP_THRESHOLD_MS = 15 * 60_000;
export const HEARTBEAT_CAPSULE_INTERVAL_MS = 15 * 60_000;

export function getHumanIdleBucket(humanIdleMs: number | null): string {
  if (humanIdleMs === null) return "unknown";
  if (humanIdleMs < 5 * 60_000) return "<5m";
  if (humanIdleMs < 15 * 60_000) return "5m-15m";
  if (humanIdleMs < 60 * 60_000) return "15m-1h";
  if (humanIdleMs < 4 * 60 * 60_000) return "1h-4h";
  return ">4h";
}

function formatServiceTierSignature(
  serviceTier: PiServiceTierStateSnapshot | null,
  externalSignals: boolean | string[],
): string {
  if (!serviceTier || !isExternalSignalEnabled("pi-gear", externalSignals)) return "none";
  return [
    serviceTier.displayLabel ?? serviceTier.requestedTier,
    serviceTier.baselineTier && serviceTier.baselineTier !== serviceTier.requestedTier
      ? serviceTier.baselineTier
      : "",
    serviceTier.attribution ?? serviceTier.setter ?? "",
    serviceTier.paused ? "paused" : "",
  ].join("|");
}

function formatExternalSignature(snapshot: BearingsSnapshot): string {
  if (snapshot.externalSignals === false) return "off";
  const parts: string[] = [];
  for (const entry of snapshot.externalContributions) {
    if (!isExternalSignalEnabled(entry.id, snapshot.externalSignals)) continue;
    if (entry.cadence === "store_only" || entry.expired || entry.kind === "clear" || !entry.renderedSummary) {
      continue;
    }
    parts.push(`${entry.id}.${entry.key}=${entry.renderedSummary}`);
  }
  return parts.join("|") || "none";
}

export function computeCapsuleRegimeKey(snapshot: BearingsSnapshot): CapsuleRegimeKey {
  return {
    triggerSource: snapshot.triggerSource,
    ...(snapshot.triggerSender ? { triggerSender: snapshot.triggerSender } : {}),
    paneAttached: snapshot.paneAttached,
    terminalFocused: snapshot.terminalFocused,
    humanIdleBucket: getHumanIdleBucket(snapshot.humanIdleMs),
    cacheWarmth: snapshot.cacheWarmthCues ? snapshot.cacheWarmth : "unknown",
    rhythmBand: snapshot.rhythm.band,
    dateKey: snapshot.rhythm.dateKey,
    isWeekend: snapshot.rhythm.isWeekend,
    deadlineSignature: snapshot.activeDeadline
      ? `${snapshot.activeDeadline.label}@${snapshot.activeDeadline.targetTs}`
      : "none",
    deadlineUrgency: getDeadlineUrgencyBucket(snapshot.activeDeadline, snapshot.now),
    serviceTierSignature: formatServiceTierSignature(snapshot.serviceTier, snapshot.externalSignals),
    externalSignature: formatExternalSignature(snapshot),
    capsuleAtomsSignature: (snapshot.capsuleAtoms ?? DEFAULT_CAPSULE_ATOMS).join(","),
  };
}

export function regimesDiffer(a: CapsuleRegimeKey, b: CapsuleRegimeKey): boolean {
  return (
    a.triggerSource !== b.triggerSource ||
    a.triggerSender !== b.triggerSender ||
    a.paneAttached !== b.paneAttached ||
    a.terminalFocused !== b.terminalFocused ||
    a.humanIdleBucket !== b.humanIdleBucket ||
    a.cacheWarmth !== b.cacheWarmth ||
    a.rhythmBand !== b.rhythmBand ||
    a.dateKey !== b.dateKey ||
    a.isWeekend !== b.isWeekend ||
    a.deadlineSignature !== b.deadlineSignature ||
    a.deadlineUrgency !== b.deadlineUrgency ||
    a.serviceTierSignature !== b.serviceTierSignature ||
    a.externalSignature !== b.externalSignature ||
    a.capsuleAtomsSignature !== b.capsuleAtomsSignature
  );
}

/**
 * Decide whether a `[bearings: ...]` capsule should be appended on this turn.
 */
export function shouldEmitCapsule(
  snapshot: BearingsSnapshot,
  lastEmittedRegime: CapsuleRegimeKey | undefined,
  lastCapsuleAtMs: number | null,
  resumeGapThresholdMs: number = RESUME_GAP_THRESHOLD_MS,
): boolean {
  if (snapshot.mode === "verbose") {
    return true;
  }
  if (!lastEmittedRegime || lastCapsuleAtMs === null) {
    return true;
  }
  if (snapshot.resumeGapMs !== null && snapshot.resumeGapMs >= resumeGapThresholdMs) {
    return true;
  }
  if (snapshot.queuedBeforePrevEndMs !== null) {
    return true;
  }
  if (snapshot.draftStartedBeforePrevEndMs !== null) {
    return true;
  }
  if (snapshot.triggerSource === "human_interactive" && snapshot.interveningNonHumanTurns > 0) {
    return true;
  }
  if (snapshot.slowTools.length > 0) {
    return true;
  }
  if (snapshot.now - lastCapsuleAtMs >= HEARTBEAT_CAPSULE_INTERVAL_MS) {
    return true;
  }
  const currentRegime = computeCapsuleRegimeKey(snapshot);
  return regimesDiffer(currentRegime, lastEmittedRegime);
}

function formatToolDurationSec(ms: number): string {
  const sec = ms / 1000;
  return sec >= 10 ? `${Math.round(sec)}s` : `${sec.toFixed(1)}s`;
}

function formatSlowTools(tools: readonly SlowToolRecord[]): string {
  return tools
    .map((t) => {
      const base = `${t.toolName}:${formatToolDurationSec(t.durationMs)}${t.isError ? "(err)" : ""}`;
      return t.anomalyRatio !== undefined ? `${base}(~${t.anomalyRatio.toFixed(1)}x)` : base;
    })
    .join(",");
}

function formatPresenceParts(snapshot: BearingsSnapshot): string | null {
  const parts: string[] = [];
  if (snapshot.terminalFocused === true) parts.push("focused");
  else if (snapshot.terminalFocused === false) parts.push("unfocused");

  if (snapshot.paneAttached === true) parts.push("tmux=attached");
  else if (snapshot.paneAttached === false) {
    parts.push(snapshot.windowActive === false ? "tmux=window_inactive" : "tmux=detached");
  }

  if (snapshot.lastKeystrokeAgeMs !== null && snapshot.lastKeystrokeAgeMs < 120_000) {
    parts.push(`keystroke=${formatDurationCompact(snapshot.lastKeystrokeAgeMs)}`);
  }

  if (snapshot.environment.multiplexer && snapshot.environment.multiplexer !== "tmux") {
    parts.push(snapshot.environment.multiplexer);
  }
  if (snapshot.environment.ssh) {
    parts.push("ssh");
  }

  return parts.length > 0 ? parts.join(",") : null;
}

function formatServiceTierPart(serviceTier: PiServiceTierStateSnapshot): string {
  const label = serviceTier.displayLabel ?? serviceTier.requestedTier;
  const extras: string[] = [];
  if (serviceTier.baselineTier && serviceTier.baselineTier !== serviceTier.requestedTier) {
    extras.push(`baseline=${serviceTier.baselineTier}`);
  }
  const attr = serviceTier.attribution ?? serviceTier.setter;
  if (attr) {
    extras.push(attr);
  }
  if (serviceTier.paused) {
    extras.push("paused");
  }
  return extras.length > 0 ? `gear=${label} (${extras.join(", ")})` : `gear=${label}`;
}

export interface FormatCapsuleOptions {
  resumeGapThresholdMs?: number;
  externalSegments?: readonly string[];
}

/**
 * Format the append-only hidden model-facing `[bearings: ...]` capsule.
 * Constitutional law: the capsule is a rendering; the store is the record; never parsed back.
 * Uses `snapshot.capsuleAtoms` allowlist when set (never arbitrary user/model format strings).
 */
export function formatBearingsCapsule(
  snapshot: BearingsSnapshot,
  optionsOrThreshold: number | FormatCapsuleOptions = RESUME_GAP_THRESHOLD_MS,
): string {
  const opts: FormatCapsuleOptions =
    typeof optionsOrThreshold === "number"
      ? { resumeGapThresholdMs: optionsOrThreshold }
      : optionsOrThreshold;
  const resumeGapThresholdMs = opts.resumeGapThresholdMs ?? RESUME_GAP_THRESHOLD_MS;
  const atoms: readonly BearingsAtomId[] = snapshot.capsuleAtoms ?? DEFAULT_CAPSULE_ATOMS;
  const segments: string[] = [];

  for (const atom of atoms) {
    switch (atom) {
      case "trigger": {
        segments.push(
          snapshot.triggerSender
            ? `trigger=${snapshot.triggerSource} (sender=${snapshot.triggerSender})`
            : `trigger=${snapshot.triggerSource}`,
        );
        break;
      }
      case "human_idle": {
        if (snapshot.triggerSource !== "human_interactive") {
          segments.push(
            snapshot.humanIdleMs !== null
              ? `human_idle=${formatDurationCompact(snapshot.humanIdleMs)}`
              : "human_idle=none",
          );
        }
        break;
      }
      case "resumed_after": {
        if (
          snapshot.triggerSource === "human_interactive" &&
          snapshot.resumeGapMs !== null &&
          snapshot.resumeGapMs >= resumeGapThresholdMs
        ) {
          segments.push(`resumed_after=${formatDurationCompact(snapshot.resumeGapMs)}`);
        }
        break;
      }
      case "overlap": {
        if (snapshot.queuedBeforePrevEndMs !== null) {
          const sec = Math.max(1, Math.round(snapshot.queuedBeforePrevEndMs / 1000));
          segments.push(`queued_mid_stream=${sec}s_before_prev_end`);
        } else if (snapshot.draftStartedBeforePrevEndMs !== null) {
          segments.push("draft_started=before_prev_turn");
        }
        if (snapshot.triggerSource === "human_interactive" && snapshot.interveningNonHumanTurns > 0) {
          const agePart =
            snapshot.interveningNonHumanAgeMs !== null
              ? ` (${formatDurationCompact(snapshot.interveningNonHumanAgeMs)}_ago)`
              : "";
          segments.push(`intervening_non_human=${snapshot.interveningNonHumanTurns}${agePart}`);
        }
        break;
      }
      case "local": {
        segments.push(`local=${formatCalendarRhythm(snapshot.rhythm)}`);
        break;
      }
      case "presence": {
        const presence = formatPresenceParts(snapshot);
        if (presence) segments.push(`presence=${presence}`);
        break;
      }
      case "cache": {
        if (snapshot.cacheWarmthCues && snapshot.cacheWarmth === "cold" && snapshot.cacheTtlSec !== null) {
          segments.push(`cache=cold (>${formatDurationCompact(snapshot.cacheTtlSec * 1000)})`);
        }
        break;
      }
      case "deadline": {
        if (snapshot.activeDeadline) {
          segments.push(`deadline=${formatDeadlineSummary(snapshot.activeDeadline, snapshot.now)}`);
        }
        break;
      }
      case "slow_tools": {
        if (snapshot.slowTools.length > 0) {
          segments.push(`slow_tools=${formatSlowTools(snapshot.slowTools)}`);
        }
        break;
      }
      case "external": {
        if (snapshot.serviceTier && isExternalSignalEnabled("pi-gear", snapshot.externalSignals)) {
          segments.push(formatServiceTierPart(snapshot.serviceTier));
        }
        if (opts.externalSegments && opts.externalSegments.length > 0) {
          segments.push(...opts.externalSegments);
        }
        break;
      }
      case "session_id": {
        if (snapshot.provenance.sessionId) {
          segments.push(`session_id=${snapshot.provenance.sessionId}`);
        }
        break;
      }
      case "session_file": {
        if (snapshot.provenance.sessionFile) {
          segments.push(`session_file=${snapshot.provenance.sessionFile}`);
        }
        break;
      }
      case "pi_version": {
        segments.push(`pi=${snapshot.provenance.piVersion}`);
        break;
      }
    }
  }

  return `[bearings: ${segments.join(" · ")}]`;
}

/**
 * Format human-readable `/bearings` status output (Strike №150 compliant: zero emoji, zero seat names).
 */
export function formatBearingsStatusReport(version: string, snapshot: BearingsSnapshot): string {
  const parts: string[] = [
    `[pi-bearings v${version}]`,
    `mode=${snapshot.mode}`,
    snapshot.triggerSender
      ? `trigger=${snapshot.triggerSource} (${snapshot.triggerSender})`
      : `trigger=${snapshot.triggerSource}`,
    `human_present=${snapshot.humanPresent}`,
    snapshot.humanIdleMs !== null
      ? `human_idle=${formatDurationCompact(snapshot.humanIdleMs)}`
      : "human_idle=none",
  ];

  if (snapshot.terminalFocused !== null) {
    parts.push(`focus=${snapshot.terminalFocused ? "focused" : "unfocused"}`);
  }
  if (snapshot.paneAttached !== null) {
    parts.push(`tmux=${snapshot.paneAttached ? "attached" : "detached"}`);
  } else if (snapshot.environment.multiplexer) {
    parts.push(`mux=${snapshot.environment.multiplexer}`);
  }
  if (snapshot.environment.ssh) {
    parts.push("ssh");
  }
  if (snapshot.cacheWarmth !== "unknown") {
    parts.push(`cache=${snapshot.cacheWarmth}`);
  }
  if (snapshot.activeDeadline) {
    parts.push(`deadline=${formatDeadlineSummary(snapshot.activeDeadline, snapshot.now)}`);
  }
  if (snapshot.serviceTier) {
    parts.push(formatServiceTierPart(snapshot.serviceTier));
  }
  if (snapshot.slowTools.length > 0) {
    parts.push(`slow_tools=${formatSlowTools(snapshot.slowTools)}`);
  }

  return parts.join(" · ");
}

export interface BearingsDoctorInfo {
  version: string;
  snapshot: BearingsSnapshot;
  humanContributions?: readonly BearingsStoredContribution[];
  loadedConfigPaths: readonly string[];
  lockModelOverrides: boolean;
  typingIndicator: boolean;
  typingBrakeMs: number;
  slowToolThresholdMs: number;
  toolAnomalyRatio: number;
  footerStatus: boolean;
  cacheWarmingConditioning: boolean;
  allowAutonomousFeedbackReports: boolean;
  lastModelReason?: string;
}

function formatDoctorContributionSummary(entry: BearingsStoredContribution): string {
  if (entry.kind === "clear") return "(cleared)";
  if (entry.sanitizedSummary) return entry.sanitizedSummary;
  if (entry.details && Object.keys(entry.details).length > 0) {
    return JSON.stringify(entry.details);
  }
  return "(empty)";
}

/**
 * Multi-line monochrome diagnostic readout for `/bearings doctor` (Strike №150 compliant).
 */
export function formatBearingsDoctorReport(info: BearingsDoctorInfo): string {
  const { snapshot } = info;
  const atomsLabel = snapshot.capsuleAtoms ? snapshot.capsuleAtoms.join(",") : "(default)";
  const extSignalsLabel =
    typeof snapshot.externalSignals === "boolean"
      ? String(snapshot.externalSignals)
      : snapshot.externalSignals.join(",") || "(none)";

  const lines: string[] = [
    `[pi-bearings v${info.version}] doctor`,
    `mode=${snapshot.mode} · model_overrides=${info.lockModelOverrides ? "locked (human)" : "unlocked"}${info.lastModelReason ? ` · last_model_reason="${info.lastModelReason}"` : ""}`,
    `config=${info.loadedConfigPaths.length > 0 ? info.loadedConfigPaths.join(", ") : "(defaults only)"}`,
    `knobs: footerStatus=${info.footerStatus} · cacheWarming=${info.cacheWarmingConditioning} · cacheWarmthCues=${snapshot.cacheWarmthCues} · typingIndicator=${info.typingIndicator} · typingBrakeMs=${info.typingBrakeMs} · slowToolThresholdMs=${info.slowToolThresholdMs} · toolAnomalyRatio=${info.toolAnomalyRatio} · allowFeedback=${info.allowAutonomousFeedbackReports}`,
    `display: externalSignals=${extSignalsLabel} · capsuleAtoms=${atomsLabel}`,
    `trigger=${snapshot.triggerSource}${snapshot.triggerSender ? ` (${snapshot.triggerSender})` : ""} · human_present=${snapshot.humanPresent} · human_idle=${snapshot.humanIdleMs !== null ? formatDurationCompact(snapshot.humanIdleMs) : "none"} · keystroke=${snapshot.lastKeystrokeAgeMs !== null ? formatDurationCompact(snapshot.lastKeystrokeAgeMs) : "unobserved"} · editor_draft=${snapshot.editorDraftLength}ch`,
    `presence: focus=${snapshot.terminalFocused === null ? "unobserved" : snapshot.terminalFocused ? "focused" : "unfocused"} · mux=${snapshot.environment.multiplexer ?? "none"}${snapshot.paneAttached !== null ? ` (${snapshot.paneAttached ? "attached" : "detached"})` : ""} · ssh=${snapshot.environment.ssh}`,
    `cache: warmth=${snapshot.cacheWarmth}${snapshot.cacheTtlSec !== null ? ` (ttl=${snapshot.cacheTtlSec}s)` : ""} · local=${formatCalendarRhythm(snapshot.rhythm)}`,
    `provenance: pi=${snapshot.provenance.piVersion} · node=${snapshot.provenance.nodeVersion} · session=${snapshot.provenance.sessionId ?? "none"}`,
  ];

  if (snapshot.provenance.sessionFile) {
    lines.push(`session_file: ${snapshot.provenance.sessionFile}`);
  }
  if (snapshot.activeDeadline) {
    lines.push(`deadline: ${formatDeadlineSummary(snapshot.activeDeadline, snapshot.now)}`);
  }
  if (snapshot.slowTools.length > 0) {
    lines.push(`slow_tools: ${formatSlowTools(snapshot.slowTools)}`);
  }
  if (snapshot.serviceTier) {
    lines.push(`service_tier: ${formatServiceTierPart(snapshot.serviceTier)}`);
  }
  if (snapshot.externalContributions.length > 0) {
    const extList = snapshot.externalContributions
      .map((e) => `${e.id}.${e.key}=${formatDoctorContributionSummary(e)}${e.expired ? " [expired]" : ""}`)
      .join(" · ");
    lines.push(`store_plugins: ${extList}`);
  }
  if (info.humanContributions && info.humanContributions.length > 0) {
    const humanList = info.humanContributions
      .map((e) => `${e.id}.${e.key}=${formatDoctorContributionSummary(e)}${e.expired ? " [expired]" : ""}`)
      .join(" · ");
    lines.push(`store_plugins_human: ${humanList}`);
  }

  return lines.join("\n");
}
