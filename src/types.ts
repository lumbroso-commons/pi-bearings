/**
 * Core protocol and situational-state types for pi-bearings (protocol: 1).
 * Zero external dependencies.
 */

export const BEARINGS_PROTOCOL_VERSION = 1 as const;
export const BEARINGS_VERSION = "0.4.1" as const;
export const BEARINGS_CAPABILITIES = ["visibility-human"] as const;
export const BEARINGS_REPORT_SCHEMA = "pi-bearings-report/v1" as const;
export const BEARINGS_REPORT_TEMPLATE_VERSION = "1" as const;

export type BearingsTriggerSource =
  | "human_interactive"
  | "peer_wake"
  | "async_callback"
  | "rpc_or_cron"
  | "headless_print";

export type BearingsNonHumanTriggerSource = Exclude<BearingsTriggerSource, "human_interactive">;

export type BearingsVerbosityMode = "quiet" | "verbose";

export type BearingsCacheWarmth = "warm" | "cold" | "unknown";

export type MultiplexerKind = "tmux" | "screen" | "zellij";

export const BEARINGS_ATOM_IDS = [
  "trigger",
  "human_idle",
  "resumed_after",
  "overlap",
  "local",
  "presence",
  "cache",
  "deadline",
  "slow_tools",
  "external",
  "session_id",
  "session_file",
  "pi_version",
] as const;

export type BearingsAtomId = (typeof BEARINGS_ATOM_IDS)[number];

export const DEFAULT_CAPSULE_ATOMS: readonly BearingsAtomId[] = [
  "trigger",
  "human_idle",
  "resumed_after",
  "overlap",
  "local",
  "presence",
  "cache",
  "deadline",
  "slow_tools",
  "external",
];

export const BEARINGS_FEEDBACK_KINDS = [
  "feature_request",
  "bandwidth_friction",
  "sensor_blind_spot",
  "codemode_ergonomics",
] as const;

export type BearingsFeedbackKind = (typeof BEARINGS_FEEDBACK_KINDS)[number];

export type BearingsFeedbackSource = "human" | "model_autonomous";

export interface BearingsDeadline {
  label: string;
  targetTs: number;
  setAtTs: number;
}

export interface BearingsTriggerClaim {
  protocol: 1;
  source: string;
  kind: BearingsNonHumanTriggerSource;
  sender?: string;
  sessionId?: string;
  ttlMs?: number;
  timestamp?: number;
}

export interface BearingsQueryEvent {
  protocol: 1;
  requester: string;
  sessionId?: string;
}

export interface BearingsHumanActiveEvent {
  protocol: 1;
  source: string;
  reason?: string;
  sessionId?: string;
  timestamp?: number;
}

export interface BearingsHumanPresenceEvent {
  protocol: 1;
  source: "pi-bearings";
  sessionId?: string;
  kind: "focus_in" | "keystroke" | "human_active";
  terminalFocused: boolean | null;
  lastKeystrokeAgeMs: number | null;
  humanIdleMs: number | null;
  timestamp: number;
}

export type BearingsContributionCadence = "on_change" | "when_non_empty" | "store_only";
export type BearingsContributionVisibility = "all" | "human";

/**
 * External extension contribution to the Bearings Information Store (`pi:bearings:contribute`, `protocol: 1`).
 * Readers ignore unknown fields; writers emit known fields only.
 */
export interface BearingsContribution {
  protocol: 1;
  /** Per-extension / per-event identifier (`[a-z0-9][a-z0-9_-]{0,31}`), e.g. `"pi-tribune"`. */
  id: string;
  /** Stable channel key within the contributor (`[a-z][a-z0-9_-]{0,15}`), e.g. `"verdicts"`. */
  key: string;
  /** Lifecycle discriminant (`"set"` sets/updates; `"clear"` retracts from capsules while preserving store details). */
  kind?: "set" | "clear";
  /** Visibility scope: `"all"` (default) or `"human"` (`/bearings doctor` only; unreachable from Worker/JSONL/codemode). */
  visibility?: BearingsContributionVisibility;
  /** Compact single-line value (`<= 64` chars at capsule render; full sanitized string kept in store). */
  summary?: string | null;
  /** Capsule emission cadence when opted in via `externalSignals`. Default `"on_change"`. */
  cadence?: BearingsContributionCadence;
  /** Structured telemetry exposed in `/bearings doctor` and (when `visibility !== "human"`) `codemode` `bearings_telemetry`. */
  details?: Record<string, unknown>;
  /** Optional staleness horizon in ms; absent = session-scoped. */
  ttlMs?: number;
  /** Optional first-seen emitter token binding this `id` within the session. */
  writerToken?: string;
  sessionId?: string;
  /** Unix epoch milliseconds. */
  timestamp: number;
}

export interface BearingsStoredContribution {
  id: string;
  key: string;
  kind: "set" | "clear";
  visibility: BearingsContributionVisibility;
  fullSummary: string;
  sanitizedSummary: string;
  renderedSummary: string;
  truncated: boolean;
  cadence: BearingsContributionCadence;
  details?: Record<string, unknown>;
  ttlMs?: number;
  sessionId?: string;
  timestamp: number;
  updatedAt: number;
  expired: boolean;
}

export interface BearingsTurnEvent {
  protocol: 1;
  source: "pi-bearings";
  capabilities?: readonly string[];
  sessionId?: string;
  triggerSource: BearingsTriggerSource;
  triggerSender?: string;
  humanPresent: boolean;
  humanIdleMs: number | null;
  paneAttached: boolean | null;
  terminalFocused: boolean | null;
  lastKeystrokeAgeMs: number | null;
  editorDraftLength: number;
  draftStartedBeforePrevEndMs: number | null;
  interveningNonHumanTurns: number;
  interveningNonHumanAgeMs: number | null;
  cacheWarmth: BearingsCacheWarmth;
  cacheTtlSec: number | null;
  queuedBeforePrevEndMs: number | null;
  activeDeadline: BearingsDeadline | null;
  timestamp: number;
}

/**
 * Subset of pi:service-tier:state (pi-gear RFC-0001, protocol: 1) consumed passively.
 */
export interface PiServiceTierStateSnapshot {
  protocol: 1;
  source: string;
  requestedTier: "async" | "flex" | "standard" | "priority" | "ultrafast";
  displayLabel?: string;
  baselineTier?: string;
  attribution?: "human" | "model" | "schedule" | (string & {});
  setter?: "human" | "model";
  strict?: boolean;
  paused?: boolean;
  provider?: string;
  modelId?: string;
  sessionId?: string;
  verification?: string;
  timestamp: number;
}

export interface TriggerFallbackPattern {
  pattern: RegExp;
  kind: BearingsNonHumanTriggerSource;
}

export interface TmuxAttachmentState {
  sessionAttached: boolean;
  windowActive: boolean;
  paneActive: boolean;
  paneAttached: boolean;
  sampledAt: number;
}

export interface EnvironmentPresence {
  ssh: boolean;
  multiplexer: MultiplexerKind | null;
}

export interface SlowToolRecord {
  toolName: string;
  durationMs: number;
  isError: boolean;
  timestamp: number;
  anomalyRatio?: number;
}

export interface ToolLatencyStats {
  toolName: string;
  count: number;
  medianMs: number;
  p95Ms: number;
  maxMs: number;
  lastMs: number;
}

export interface MidStreamOverlapRecord {
  userMsgTs: number;
  prevAssistantEndMs: number;
  overlapMs: number;
}

export interface CalendarRhythm {
  dayLabel: string;
  timeLabel: string;
  zoneLabel: string;
  band: "late-night" | "early-morning" | "morning" | "afternoon" | "evening" | "night";
  isWeekend: boolean;
  dateKey: string;
}

export interface BearingsProvenanceAtoms {
  sessionId?: string;
  sessionFile?: string;
  cwd: string;
  piVersion: string;
  piBearingsVersion: string;
  nodeVersion: string;
  platform: string;
  arch: string;
  harnessEntry?: string;
}

export interface BearingsPersistedState {
  mode?: BearingsVerbosityMode;
  deadline?: BearingsDeadline | null;
  lastHumanInteractiveAt?: number;
  nonHumanTurnsSinceLastHuman?: number;
  lastNonHumanAt?: number | null;
  lastNonHumanEndMs?: number | null;
  typingIndicator?: boolean;
  typingBrakeMs?: number;
  slowToolThresholdMs?: number;
  toolAnomalyRatio?: number;
  cacheWarmthCues?: boolean;
  externalSignals?: boolean | string[];
  capsuleAtoms?: BearingsAtomId[] | null;
  lockModelOverrides?: boolean;
  lastModelReason?: string;
}

export interface BearingsSnapshot {
  now: number;
  triggerSource: BearingsTriggerSource;
  triggerSender?: string;
  humanPresent: boolean;
  humanIdleMs: number | null;
  resumeGapMs: number | null;
  paneAttached: boolean | null;
  windowActive: boolean | null;
  terminalFocused: boolean | null;
  lastKeystrokeAgeMs: number | null;
  editorDraftLength: number;
  draftStartedBeforePrevEndMs: number | null;
  interveningNonHumanTurns: number;
  interveningNonHumanAgeMs: number | null;
  environment: EnvironmentPresence;
  cacheWarmth: BearingsCacheWarmth;
  cacheTtlSec: number | null;
  cacheWarmthCues: boolean;
  queuedBeforePrevEndMs: number | null;
  lastAssistantEndMs: number | null;
  lastAssistantMessageTs: number | null;
  activeDeadline: BearingsDeadline | null;
  slowTools: SlowToolRecord[];
  rhythm: CalendarRhythm;
  serviceTier: PiServiceTierStateSnapshot | null;
  externalContributions: BearingsStoredContribution[];
  externalSignals: boolean | string[];
  capsuleAtoms: BearingsAtomId[] | null;
  toolAnomalyRatio: number;
  provenance: BearingsProvenanceAtoms;
  mode: BearingsVerbosityMode;
}

export interface CapsuleRegimeKey {
  triggerSource: BearingsTriggerSource;
  triggerSender?: string;
  paneAttached: boolean | null;
  terminalFocused: boolean | null;
  humanIdleBucket: string;
  cacheWarmth: BearingsCacheWarmth;
  rhythmBand: string;
  dateKey: string;
  isWeekend: boolean;
  deadlineSignature: string;
  deadlineUrgency: string;
  serviceTierSignature: string;
  externalSignature: string;
  capsuleAtomsSignature: string;
}

export interface BearingsFeedbackProposal {
  kind: BearingsFeedbackKind;
  title: string;
  observedFriction: string;
  epistemicWhy: string;
  alternativesConsidered: string;
  falsifierOrRisk: string;
  author: string;
}

export interface BearingsFeedbackReport {
  schema: typeof BEARINGS_REPORT_SCHEMA;
  templateVersion: typeof BEARINGS_REPORT_TEMPLATE_VERSION;
  id: string;
  generatedAt: string;
  source: BearingsFeedbackSource;
  harnessTelemetry: {
    piBearingsVersion: string;
    piVersion: string;
    nodeVersion: string;
    platform: string;
    arch: string;
    provider: string;
    modelId: string;
    thinkingLevel?: string;
    serviceTier?: string;
    triggerSource: BearingsTriggerSource;
    turnCount: number;
    experienceWindow?: {
      fromEntry?: string;
      toEntry?: string;
      modelsInWindow?: string[];
      mixedModels?: boolean;
    };
  };
  proposal: BearingsFeedbackProposal;
}
