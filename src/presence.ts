import type {
  CacheWarmingDecisionEvent,
  CacheWarmingDecisionEventResult,
  ExtensionContext,
  InputSource,
} from "@earendil-works/pi-coding-agent";
import {
  BEARINGS_PROTOCOL_VERSION,
  type BearingsCacheWarmth,
  type BearingsNonHumanTriggerSource,
  type BearingsTriggerClaim,
  type BearingsTriggerSource,
  type EnvironmentPresence,
  type TmuxAttachmentState,
  type TriggerFallbackPattern,
} from "./types.ts";

export const DEFAULT_CLAIM_TTL_MS = 30_000;
export const DEFAULT_TMUX_CACHE_TTL_MS = 3_000;
export const DEFAULT_FOCUS_WARMING_IDLE_MAX_MS = 120_000;
export const DEFAULT_AWAY_STOP_UNFOCUSED_IDLE_MS = 5 * 60_000;
export const DEFAULT_AWAY_STOP_IDLE_MS = 15 * 60_000;
export const CACHE_WARMING_MIN_SAVINGS_USD = 0.05;
export const FOCUSED_CONTINUATION_PROBABILITY = 0.45;

export const DEFAULT_FALLBACK_PATTERNS: readonly TriggerFallbackPattern[] = [];

export type ExecCommandFn = (
  command: string,
  args: string[],
  options?: { timeout?: number },
) => Promise<{ stdout: string; stderr: string; code: number | null; killed?: boolean }>;

export interface PresenceTrackerOptions {
  now?: () => number;
  fallbackPatterns?: readonly TriggerFallbackPattern[];
  tmuxCacheTtlMs?: number;
  awayStopUnfocusedMs?: number;
  awayStopIdleMs?: number;
}

interface PendingInputHint {
  source: InputSource;
  text: string;
  timestamp: number;
  streamingBehavior?: "steer" | "followUp";
}

interface StoredTriggerClaim {
  claim: BearingsTriggerClaim;
  receivedAt: number;
  expiresAt: number;
}

export interface TriggerResolution {
  triggerSource: BearingsTriggerSource;
  triggerSender?: string;
}

/**
 * Parse `tmux display-message -p` output.
 * Supports both 4-field `#{session_attached}:#{client_attached}:#{window_active}:#{pane_active}`
 * and 2-field `#{client_attached}:#{window_active}` test/legacy output.
 */
export function parseTmuxDisplayOutput(raw: string, nowMs: number): TmuxAttachmentState | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const parts = trimmed.split(":");

  if (parts.length >= 4) {
    const sessNum = Number(parts[0] || "0");
    const cliNum = Number(parts[1] || "0");
    const winNum = Number(parts[2] || "0");
    const paneNum = Number(parts[3] || "0");
    const sessionAttached = (Number.isFinite(sessNum) && sessNum > 0) || (Number.isFinite(cliNum) && cliNum > 0);
    const windowActive = Number.isFinite(winNum) && winNum > 0;
    const paneActive = Number.isFinite(paneNum) && paneNum > 0;
    return {
      sessionAttached,
      windowActive,
      paneActive,
      paneAttached: sessionAttached && windowActive,
      sampledAt: nowMs,
    };
  }

  if (parts.length >= 2) {
    const cliNum = Number(parts[0] || "0");
    const winNum = Number(parts[1] || "0");
    const sessionAttached = Number.isFinite(cliNum) && cliNum > 0;
    const windowActive = Number.isFinite(winNum) && winNum > 0;
    return {
      sessionAttached,
      windowActive,
      paneActive: windowActive,
      paneAttached: sessionAttached && windowActive,
      sampledAt: nowMs,
    };
  }

  return null;
}

/**
 * Passively detect SSH and terminal multiplexer environment variables (zero subprocesses).
 */
export function detectEnvironmentPresence(
  env: Record<string, string | undefined> = process.env,
): EnvironmentPresence {
  const ssh = Boolean(env.SSH_CONNECTION || env.SSH_TTY);
  const multiplexer: EnvironmentPresence["multiplexer"] = env.TMUX
    ? "tmux"
    : env.STY
      ? "screen"
      : env.ZELLIJ
        ? "zellij"
        : null;
  return { ssh, multiplexer };
}

/**
 * Evaluate prompt-cache warmth using Pi model catalog `promptCache.short` (seconds).
 * Never guesses when `promptCache` is unset on the active model.
 */
export function evaluateCacheWarmth(params: {
  modelPromptCacheShortSec?: number | undefined;
  lastAssistantEndMs: number | null;
  nowMs: number;
}): { cacheWarmth: BearingsCacheWarmth; cacheTtlSec: number | null } {
  const shortSec = params.modelPromptCacheShortSec;
  if (typeof shortSec !== "number" || !Number.isFinite(shortSec) || shortSec <= 0) {
    return { cacheWarmth: "unknown", cacheTtlSec: null };
  }
  if (params.lastAssistantEndMs === null) {
    return { cacheWarmth: "unknown", cacheTtlSec: shortSec };
  }
  const elapsedSec = Math.max(0, (params.nowMs - params.lastAssistantEndMs) / 1000);
  return {
    cacheWarmth: elapsedSec <= shortSec ? "warm" : "cold",
    cacheTtlSec: shortSec,
  };
}

/**
 * Match fallback text prefixes when no structured `pi:bearings:trigger` claim exists.
 */
export function matchTriggerFallback(
  text: string,
  patterns: readonly TriggerFallbackPattern[] = DEFAULT_FALLBACK_PATTERNS,
): { kind: BearingsNonHumanTriggerSource; sender?: string } | null {
  const trimmed = text.trimStart();
  if (!trimmed) return null;
  for (const entry of patterns) {
    const match = entry.pattern.exec(trimmed);
    if (match) {
      const sender = match[1]?.trim();
      return sender ? { kind: entry.kind, sender } : { kind: entry.kind };
    }
  }
  return null;
}

/**
 * Tracks DECSET 1004 terminal focus, keystrokes, tmux client attachment,
 * structured/fallback turn origin, and true human_interactive idle duration.
 */
export class PresenceTracker {
  private readonly now: () => number;
  private fallbackPatterns: readonly TriggerFallbackPattern[];
  private readonly tmuxCacheTtlMs: number;
  private awayStopUnfocusedMs: number;
  private awayStopIdleMs: number;

  private terminalFocused: boolean | null = null;
  private lastKeystrokeAt: number | null = null;
  private preKeystrokeRevertAt: number | null | undefined = undefined;
  private draftStartedAtMs: number | null = null;
  private preDraftStartedRevertAt: number | null | undefined = undefined;
  private lastHumanInteractiveAt: number | null = null;
  private nonHumanTurnsSinceLastHuman = 0;
  private lastNonHumanAtMs: number | null = null;
  private lastNonHumanEndMs: number | null = null;
  private cachedTmux: TmuxAttachmentState | null = null;
  private tmuxInFlight: Promise<TmuxAttachmentState | null> | null = null;
  private pendingClaim: StoredTriggerClaim | null = null;
  private pendingInput: PendingInputHint | null = null;

  constructor(options: PresenceTrackerOptions = {}) {
    this.now = options.now ?? (() => Date.now());
    this.fallbackPatterns = options.fallbackPatterns ?? DEFAULT_FALLBACK_PATTERNS;
    this.tmuxCacheTtlMs = options.tmuxCacheTtlMs ?? DEFAULT_TMUX_CACHE_TTL_MS;
    this.awayStopUnfocusedMs = options.awayStopUnfocusedMs ?? DEFAULT_AWAY_STOP_UNFOCUSED_IDLE_MS;
    this.awayStopIdleMs = options.awayStopIdleMs ?? DEFAULT_AWAY_STOP_IDLE_MS;
  }

  configure(options: {
    fallbackPatterns?: readonly TriggerFallbackPattern[];
    awayStopUnfocusedMs?: number;
    awayStopIdleMs?: number;
  }): void {
    if (options.fallbackPatterns !== undefined) {
      this.fallbackPatterns = options.fallbackPatterns;
    }
    if (options.awayStopUnfocusedMs !== undefined) {
      this.awayStopUnfocusedMs = options.awayStopUnfocusedMs;
    }
    if (options.awayStopIdleMs !== undefined) {
      this.awayStopIdleMs = options.awayStopIdleMs;
    }
  }

  resetSession(): void {
    this.lastHumanInteractiveAt = null;
    this.nonHumanTurnsSinceLastHuman = 0;
    this.lastNonHumanAtMs = null;
    this.lastNonHumanEndMs = null;
    this.draftStartedAtMs = null;
    this.preDraftStartedRevertAt = undefined;
    this.preKeystrokeRevertAt = undefined;
    this.pendingClaim = null;
    this.pendingInput = null;
  }

  restoreLastHumanInteractiveAt(ts: number | null | undefined, authoritative = false): void {
    if (typeof ts === "number" && Number.isFinite(ts)) {
      if (authoritative) {
        this.lastHumanInteractiveAt = ts;
      } else {
        this.recordHumanActivity(ts);
      }
    }
  }

  restoreInterveningNonHumanState(state: {
    count?: number;
    lastNonHumanAt?: number | null;
    lastNonHumanEndMs?: number | null;
  }): void {
    if (typeof state.count === "number" && Number.isFinite(state.count) && state.count >= 0) {
      this.nonHumanTurnsSinceLastHuman = Math.floor(state.count);
    }
    if (state.lastNonHumanAt !== undefined) {
      this.lastNonHumanAtMs =
        typeof state.lastNonHumanAt === "number" && Number.isFinite(state.lastNonHumanAt)
          ? state.lastNonHumanAt
          : null;
    }
    if (state.lastNonHumanEndMs !== undefined) {
      this.lastNonHumanEndMs =
        typeof state.lastNonHumanEndMs === "number" && Number.isFinite(state.lastNonHumanEndMs)
          ? state.lastNonHumanEndMs
          : null;
    }
  }

  getNonHumanTurnsSinceLastHuman(): number {
    return this.nonHumanTurnsSinceLastHuman;
  }

  getLastNonHumanAtMs(): number | null {
    return this.lastNonHumanAtMs;
  }

  getLastNonHumanEndMs(): number | null {
    return this.lastNonHumanEndMs;
  }

  getInterveningNonHumanAgeMs(nowMs: number = this.now()): number | null {
    if (this.nonHumanTurnsSinceLastHuman <= 0) return null;
    const ref = this.lastNonHumanEndMs ?? this.lastNonHumanAtMs;
    if (ref === null) return null;
    return Math.max(0, nowMs - ref);
  }

  recordNonHumanCompleted(endedAtMs: number = this.now()): void {
    this.lastNonHumanEndMs = endedAtMs;
  }

  /**
   * Sync draft inception timestamp against live editor draft length.
   * Records when draft transitions 0 -> >0 and clears when abandoned/emptied (>0 -> 0).
   */
  syncDraftState(editorDraftLength: number, atMs: number = this.now()): void {
    if (editorDraftLength > 0) {
      if (this.draftStartedAtMs === null) {
        if (this.preDraftStartedRevertAt === undefined) {
          this.preDraftStartedRevertAt = null;
        }
        this.draftStartedAtMs = atMs;
      }
    } else {
      this.draftStartedAtMs = null;
      this.preDraftStartedRevertAt = undefined;
    }
  }

  getDraftStartedAtMs(): number | null {
    return this.draftStartedAtMs;
  }

  consumeDraftStartedAtMs(): number | null {
    const val = this.draftStartedAtMs;
    this.draftStartedAtMs = null;
    this.preDraftStartedRevertAt = undefined;
    return val;
  }

  recordHumanActivity(ts: number = this.now()): void {
    if (typeof ts === "number" && Number.isFinite(ts)) {
      if (this.lastHumanInteractiveAt === null || ts > this.lastHumanInteractiveAt) {
        this.lastHumanInteractiveAt = ts;
      }
    }
  }

  getLastHumanInteractiveAt(): number | null {
    return this.lastHumanInteractiveAt;
  }

  getTerminalFocused(): boolean | null {
    return this.terminalFocused;
  }

  getLastKeystrokeAgeMs(nowMs: number = this.now()): number | null {
    if (this.lastKeystrokeAt === null) return null;
    return Math.max(0, nowMs - this.lastKeystrokeAt);
  }

  /**
   * Passively observe raw terminal input from `ctx.ui.onTerminalInput`.
   * Recognizes DECSET 1004 focus sequences (`\x1b[I` / `\x1b[O`) and live keystrokes.
   */
  observeTerminalInput(data: string): void {
    if (!data) return;
    const nowMs = this.now();

    const idxIn = data.lastIndexOf("\x1b[I");
    const idxOut = data.lastIndexOf("\x1b[O");
    if (idxIn !== -1 || idxOut !== -1) {
      this.terminalFocused = idxIn > idxOut;
    }

    const stripped = data.replace(/\x1b\[[IO]/g, "");
    if (stripped.length > 0) {
      if (this.preKeystrokeRevertAt === undefined) {
        this.preKeystrokeRevertAt = this.lastKeystrokeAt;
      }
      if (this.preDraftStartedRevertAt === undefined) {
        this.preDraftStartedRevertAt = this.draftStartedAtMs;
      }
      this.lastKeystrokeAt = nowMs;
    }
  }

  /**
   * Register an incoming structured `pi:bearings:trigger` (`protocol: 1`) claim.
   */
  recordTriggerClaim(raw: unknown, currentSessionId?: string): boolean {
    if (!raw || typeof raw !== "object") return false;
    const candidate = raw as Partial<BearingsTriggerClaim>;
    if (candidate.protocol !== BEARINGS_PROTOCOL_VERSION) return false;
    if (typeof candidate.kind !== "string" || typeof candidate.source !== "string") return false;
    if (
      candidate.kind !== "peer_wake" &&
      candidate.kind !== "async_callback" &&
      candidate.kind !== "rpc_or_cron" &&
      candidate.kind !== "headless_print"
    ) {
      return false;
    }
    if (candidate.sessionId && currentSessionId && candidate.sessionId !== currentSessionId) {
      return false;
    }

    const nowMs = this.now();
    const ttlMs = typeof candidate.ttlMs === "number" && candidate.ttlMs > 0 ? candidate.ttlMs : DEFAULT_CLAIM_TTL_MS;
    const claim: BearingsTriggerClaim = {
      protocol: 1,
      source: candidate.source,
      kind: candidate.kind,
      ...(candidate.sender ? { sender: candidate.sender } : {}),
      ...(candidate.sessionId ? { sessionId: candidate.sessionId } : {}),
      ttlMs,
      ...(typeof candidate.timestamp === "number" ? { timestamp: candidate.timestamp } : {}),
    };
    this.pendingClaim = {
      claim,
      receivedAt: nowMs,
      expiresAt: nowMs + ttlMs,
    };
    return true;
  }

  /**
   * Record `InputEvent` hint prior to `before_agent_start` (or mid-stream queueing).
   */
  recordInputEvent(hint: {
    source: InputSource;
    text: string;
    streamingBehavior?: "steer" | "followUp";
  }): void {
    const entry: PendingInputHint = {
      source: hint.source,
      text: hint.text,
      timestamp: this.now(),
      ...(hint.streamingBehavior !== undefined ? { streamingBehavior: hint.streamingBehavior } : {}),
    };
    this.pendingInput = entry;

    const hasUnexpiredClaim =
      this.pendingClaim !== null && entry.timestamp <= this.pendingClaim.expiresAt;
    const isFallbackNonHuman = matchTriggerFallback(hint.text, this.fallbackPatterns) !== null;

    if (hint.source === "interactive" && !hasUnexpiredClaim && !isFallbackNonHuman) {
      // Confirmed interactive human input -> commit any pending keystroke burst & draft checkpoint
      this.preKeystrokeRevertAt = undefined;
      this.preDraftStartedRevertAt = undefined;
      if (hint.streamingBehavior !== undefined) {
        this.lastHumanInteractiveAt = entry.timestamp;
      }
    } else if (hint.source !== "interactive") {
      if (this.preKeystrokeRevertAt !== undefined) {
        // Non-interactive input -> do not attribute prior terminal burst as human keystrokes
        this.lastKeystrokeAt = this.preKeystrokeRevertAt;
        this.preKeystrokeRevertAt = undefined;
      }
      if (this.preDraftStartedRevertAt !== undefined) {
        this.draftStartedAtMs = this.preDraftStartedRevertAt;
        this.preDraftStartedRevertAt = undefined;
      }
    }
  }

  /**
   * Resolve turn origin and update `lastHumanInteractiveAt` ONLY if `human_interactive`.
   * Returns `{ resolution, humanIdleMs, resumeGapMs, interveningNonHumanTurns, interveningNonHumanAgeMs, draftStartedAtMs }`.
   */
  resolveTurnOrigin(params: {
    messageType: "user" | "custom";
    promptText?: string;
    mode: ExtensionContext["mode"];
    nowMs?: number;
  }): {
    resolution: TriggerResolution;
    humanIdleMs: number | null;
    resumeGapMs: number | null;
    interveningNonHumanTurns: number;
    interveningNonHumanAgeMs: number | null;
    draftStartedAtMs: number | null;
  } {
    const nowMs = params.nowMs ?? this.now();
    const inputHint = this.pendingInput;
    this.pendingInput = null;

    // Consume active structured claim if unexpired
    let activeClaim: BearingsTriggerClaim | null = null;
    if (this.pendingClaim) {
      if (nowMs <= this.pendingClaim.expiresAt) {
        activeClaim = this.pendingClaim.claim;
      }
      this.pendingClaim = null;
    }

    let resolution: TriggerResolution;
    const textToInspect = params.promptText ?? inputHint?.text ?? "";

    if (activeClaim) {
      resolution = {
        triggerSource: activeClaim.kind,
        triggerSender: activeClaim.sender ?? activeClaim.source,
      };
    } else if (params.mode === "print") {
      resolution = { triggerSource: "headless_print" };
    } else if (params.mode === "rpc" || inputHint?.source === "rpc") {
      const fallback = matchTriggerFallback(textToInspect, this.fallbackPatterns);
      if (fallback) {
        resolution = {
          triggerSource: fallback.kind,
          ...(fallback.sender ? { triggerSender: fallback.sender } : {}),
        };
      } else {
        resolution = { triggerSource: "rpc_or_cron" };
      }
    } else if (params.messageType === "custom" || inputHint?.source === "extension") {
      const fallback = matchTriggerFallback(textToInspect, this.fallbackPatterns);
      if (fallback) {
        resolution = {
          triggerSource: fallback.kind,
          ...(fallback.sender ? { triggerSender: fallback.sender } : {}),
        };
      } else {
        resolution = { triggerSource: "async_callback" };
      }
    } else {
      // Interactive or unknown prompt text — check fallback patterns only when unclaimed
      const fallback = matchTriggerFallback(textToInspect, this.fallbackPatterns);
      if (fallback) {
        resolution = {
          triggerSource: fallback.kind,
          ...(fallback.sender ? { triggerSender: fallback.sender } : {}),
        };
      } else {
        resolution = { triggerSource: "human_interactive" };
      }
    }

    const previousHumanAt = this.lastHumanInteractiveAt;
    let humanIdleMs: number | null;
    let resumeGapMs: number | null = null;
    let interveningNonHumanTurns = 0;
    let interveningNonHumanAgeMs: number | null = null;
    let draftStartedAtMs: number | null = null;

    if (resolution.triggerSource === "human_interactive") {
      this.preKeystrokeRevertAt = undefined;
      this.preDraftStartedRevertAt = undefined;
      draftStartedAtMs = this.draftStartedAtMs;
      this.draftStartedAtMs = null;

      if (previousHumanAt !== null) {
        resumeGapMs = Math.max(0, nowMs - previousHumanAt);
      }
      interveningNonHumanTurns = this.nonHumanTurnsSinceLastHuman;
      interveningNonHumanAgeMs = this.getInterveningNonHumanAgeMs(nowMs);
      this.nonHumanTurnsSinceLastHuman = 0;
      this.lastNonHumanAtMs = null;
      this.lastNonHumanEndMs = null;

      this.lastHumanInteractiveAt = nowMs;
      humanIdleMs = 0;
    } else {
      // Automated / peer wake turns MUST NEVER reset lastHumanInteractiveAt!
      // And if a user-message turn was injected via terminal automation (e.g. tmux send-keys),
      // roll back any unconfirmed keystroke & draft-inception burst so synthetic wakes don't fake live presence.
      if (params.messageType === "user") {
        if (this.preKeystrokeRevertAt !== undefined) {
          this.lastKeystrokeAt = this.preKeystrokeRevertAt;
          this.preKeystrokeRevertAt = undefined;
        }
        if (this.preDraftStartedRevertAt !== undefined) {
          this.draftStartedAtMs = this.preDraftStartedRevertAt;
          this.preDraftStartedRevertAt = undefined;
        }
      }
      this.nonHumanTurnsSinceLastHuman += 1;
      this.lastNonHumanAtMs = nowMs;
      humanIdleMs = previousHumanAt !== null ? Math.max(0, nowMs - previousHumanAt) : null;
    }

    return {
      resolution,
      humanIdleMs,
      resumeGapMs,
      interveningNonHumanTurns,
      interveningNonHumanAgeMs,
      draftStartedAtMs,
    };
  }

  /**
   * Compute live human idle elapsed ms without mutating state.
   */
  getCurrentHumanIdleMs(nowMs: number = this.now()): number | null {
    if (this.lastHumanInteractiveAt === null) return null;
    return Math.max(0, nowMs - this.lastHumanInteractiveAt);
  }

  /**
   * Canonical presence boolean (`humanPresent`) combining tmux attachment, DECSET 1004 focus,
   * live editor draft / keystroke age, and true human idle time.
   */
  computeHumanPresent(params: {
    mode: ExtensionContext["mode"];
    editorDraftLength: number;
    nowMs?: number;
  }): boolean {
    if (params.mode === "print" || params.mode === "json") return false;
    const nowMs = params.nowMs ?? this.now();
    const paneAttached = this.cachedTmux ? this.cachedTmux.paneAttached : null;
    if (paneAttached === false) return false;

    const focused = this.terminalFocused;
    const humanIdleMs = this.getCurrentHumanIdleMs(nowMs);
    const keystrokeAgeMs = this.getLastKeystrokeAgeMs(nowMs);

    if (focused === false && humanIdleMs !== null && humanIdleMs >= this.awayStopUnfocusedMs) {
      return false;
    }

    if (params.editorDraftLength > 0) return true;
    if (keystrokeAgeMs !== null && keystrokeAgeMs < this.awayStopIdleMs) return true;
    if (humanIdleMs !== null && humanIdleMs >= this.awayStopIdleMs) {
      return false;
    }
    return true;
  }

  /**
   * Sample tmux attachment via `pi.exec`, debounced/cached with bounded timeout.
   * Returns `null` when not running inside tmux (`process.env.TMUX` unset).
   */
  async sampleTmuxAttachment(
    exec: ExecCommandFn,
    env: Record<string, string | undefined> = process.env,
    forceRefresh = false,
  ): Promise<TmuxAttachmentState | null> {
    if (!env.TMUX) {
      return null;
    }

    const nowMs = this.now();
    if (!forceRefresh && this.cachedTmux && nowMs - this.cachedTmux.sampledAt < this.tmuxCacheTtlMs) {
      return this.cachedTmux;
    }
    if (this.tmuxInFlight) {
      return this.tmuxInFlight;
    }

    const args = ["display-message"];
    if (env.TMUX_PANE) {
      args.push("-t", env.TMUX_PANE);
    }
    args.push("-p", "#{session_attached}:#{client_attached}:#{window_active}:#{pane_active}");

    const promise = (async () => {
      try {
        const res = await exec("tmux", args, { timeout: 400 });
        if (res.code !== 0) return this.cachedTmux;
        const parsed = parseTmuxDisplayOutput(res.stdout, this.now());
        if (parsed) {
          this.cachedTmux = parsed;
        }
        return parsed ?? this.cachedTmux;
      } catch {
        return this.cachedTmux;
      } finally {
        this.tmuxInFlight = null;
      }
    })();

    this.tmuxInFlight = promise;
    return promise;
  }

  getCachedTmuxAttachment(): TmuxAttachmentState | null {
    return this.cachedTmux;
  }

  /**
   * Condition Pi's `cache_warming_decision` on live presence (DECSET 1004, tmux, human_idle).
   * - Stops wasteful keepalives when detached or long-away.
   * - Encourages warming when focused/attached & recently active if economics pay at p_cont = 0.45.
   */
  evaluateCacheWarming(
    event: Pick<CacheWarmingDecisionEvent, "warmCost" | "missCost" | "continuationProbability" | "action">,
    nowMs: number = this.now(),
  ): CacheWarmingDecisionEventResult | undefined {
    const paneAttached = this.cachedTmux ? this.cachedTmux.paneAttached : null;
    const focused = this.terminalFocused;
    const humanIdleMs = this.getCurrentHumanIdleMs(nowMs);
    const keystrokeAgeMs = this.getLastKeystrokeAgeMs(nowMs);

    // 1. Stop wasteful keepalives when explicitly detached from tmux
    if (paneAttached === false) {
      return event.action === "stop" ? undefined : { action: "stop" };
    }

    // 2. Stop keepalives when terminal is explicitly unfocused and human has been idle >= awayStopUnfocusedMs
    if (focused === false && humanIdleMs !== null && humanIdleMs >= this.awayStopUnfocusedMs) {
      return event.action === "stop" ? undefined : { action: "stop" };
    }

    // 3. Stop keepalives when human has been idle >= awayStopIdleMs (even without DECSET focus-out)
    if (humanIdleMs !== null && humanIdleMs >= this.awayStopIdleMs) {
      return event.action === "stop" ? undefined : { action: "stop" };
    }

    // 4. Encourage warming when human is actively present & recently active
    const recentlyActive =
      (keystrokeAgeMs !== null && keystrokeAgeMs <= DEFAULT_FOCUS_WARMING_IDLE_MAX_MS) ||
      (humanIdleMs !== null && humanIdleMs <= DEFAULT_FOCUS_WARMING_IDLE_MAX_MS);
    const isPresent = focused === true || paneAttached === true;

    if (event.action === "stop" && isPresent && recentlyActive && event.missCost > 0) {
      const focusedExpectedSavings = FOCUSED_CONTINUATION_PROBABILITY * event.missCost - event.warmCost;
      if (focusedExpectedSavings >= CACHE_WARMING_MIN_SAVINGS_USD) {
        return { action: "warm" };
      }
    }

    return undefined;
  }
}
