/**
 * Core protocol and situational-state types for pi-bearings (protocol: 1).
 * Zero external dependencies.
 */

export const BEARINGS_PROTOCOL_VERSION = 1 as const;
export const BEARINGS_VERSION = "0.2.0" as const;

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

export interface BearingsTurnEvent {
  protocol: 1;
  source: "pi-bearings";
  sessionId?: string;
  triggerSource: BearingsTriggerSource;
  triggerSender?: string;
  humanIdleMs: number | null;
  paneAttached: boolean | null;
  terminalFocused: boolean | null;
  lastKeystrokeAgeMs: number | null;
  editorDraftLength: number;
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

export interface BearingsPersistedState {
  mode?: BearingsVerbosityMode;
  deadline?: BearingsDeadline | null;
  lastHumanInteractiveAt?: number;
  typingIndicator?: boolean;
  typingBrakeMs?: number;
  slowToolThresholdMs?: number;
  cacheWarmthCues?: boolean;
  lockModelOverrides?: boolean;
  lastModelReason?: string;
}

export interface BearingsSnapshot {
  now: number;
  triggerSource: BearingsTriggerSource;
  triggerSender?: string;
  humanIdleMs: number | null;
  resumeGapMs: number | null;
  paneAttached: boolean | null;
  windowActive: boolean | null;
  terminalFocused: boolean | null;
  lastKeystrokeAgeMs: number | null;
  editorDraftLength: number;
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
}
