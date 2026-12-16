import type {
  ExtensionAPI,
  ExtensionContext,
  SessionEntry,
  ToolCallEvent,
} from "@earendil-works/pi-coding-agent";
import {
  computeCapsuleRegimeKey,
  formatBearingsCapsule,
  formatBearingsDoctorReport,
  formatBearingsStatusReport,
  shouldEmitCapsule,
} from "./capsule.ts";
import {
  BEARINGS_STATUS_KEY,
  CausalityTracker,
  FOOTER_TICK_INTERVAL_MS,
  findLatestAssistantTimestamp,
  formatWrittenStatus,
} from "./causality.ts";
import {
  DEFAULT_BEARINGS_CONFIG,
  MAX_TYPING_BRAKE_MS,
  clampTypingBrakeMs,
  loadBearingsConfig,
  type BearingsConfig,
} from "./config.ts";
import {
  computeCalendarRhythm,
  formatDeadlineSummary,
  formatDurationCompact,
  parseDeadlineArgs,
} from "./deadlines.ts";
import {
  DEFAULT_FALLBACK_PATTERNS,
  PresenceTracker,
  detectEnvironmentPresence,
  evaluateCacheWarmth,
  matchTriggerFallback,
} from "./presence.ts";
import { registerSetBearingsTool, type SetBearingsInput, type SetBearingsStateView } from "./tool.ts";
import {
  BEARINGS_PROTOCOL_VERSION,
  BEARINGS_VERSION,
  type BearingsDeadline,
  type BearingsHumanActiveEvent,
  type BearingsPersistedState,
  type BearingsQueryEvent,
  type BearingsSnapshot,
  type BearingsTriggerSource,
  type BearingsTurnEvent,
  type BearingsVerbosityMode,
  type CapsuleRegimeKey,
  type MidStreamOverlapRecord,
  type PiServiceTierStateSnapshot,
} from "./types.ts";

export {
  BEARINGS_PROTOCOL_VERSION,
  BEARINGS_VERSION,
  type BearingsCacheWarmth,
  type BearingsDeadline,
  type BearingsHumanActiveEvent,
  type BearingsPersistedState,
  type BearingsQueryEvent,
  type BearingsSnapshot,
  type BearingsTriggerClaim,
  type BearingsTriggerSource,
  type BearingsTurnEvent,
  type BearingsVerbosityMode,
  type CapsuleRegimeKey,
  type EnvironmentPresence,
  type MidStreamOverlapRecord,
  type MultiplexerKind,
  type PiServiceTierStateSnapshot,
  type SlowToolRecord,
  type TmuxAttachmentState,
  type TriggerFallbackPattern,
} from "./types.ts";

export {
  PresenceTracker,
  detectEnvironmentPresence,
  evaluateCacheWarmth,
  parseTmuxDisplayOutput,
  matchTriggerFallback,
} from "./presence.ts";
export {
  CausalityTracker,
  BEARINGS_STATUS_KEY,
  findLatestAssistantTimestamp,
  formatWrittenAge,
  formatWrittenClock,
  formatWrittenStatus,
} from "./causality.ts";
export {
  DEFAULT_BEARINGS_CONFIG,
  MAX_TYPING_BRAKE_MS,
  clampTypingBrakeMs,
  loadBearingsConfig,
  type BearingsConfig,
  type BearingsTriggerPatternConfig,
  type PartialBearingsConfig,
} from "./config.ts";
export {
  computeCalendarRhythm,
  formatCalendarRhythm,
  formatDeadlineSummary,
  formatDurationCompact,
  parseDeadlineArgs,
  parseDeadlineTime,
} from "./deadlines.ts";
export {
  computeCapsuleRegimeKey,
  formatBearingsCapsule,
  formatBearingsDoctorReport,
  formatBearingsStatusReport,
  shouldEmitCapsule,
  type BearingsDoctorInfo,
} from "./capsule.ts";
export {
  SetBearingsParamsSchema,
  registerSetBearingsTool,
  type SetBearingsInput,
  type SetBearingsStateView,
} from "./tool.ts";

const STATE_ENTRY_TYPE = "pi-bearings.state";
const OVERLAP_ENTRY_TYPE = "pi-bearings.overlap";
const CAPSULE_CUSTOM_TYPE = "pi-bearings:capsule";
const TYPING_INDICATOR_WINDOW_MS = 10_000;
const TYPING_INDICATOR_COOLDOWN_MS = 3_000;
const TYPING_BRAKE_STEP_MS = 200;
const BUILTIN_READ_ONLY_TOOLS = new Set(["read", "grep", "find", "ls"]);

export interface PiBearingsOptions {
  now?: () => number;
  env?: Record<string, string | undefined>;
  agentDir?: string;
  config?: Partial<BearingsConfig>;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object";
}

function extractUserText(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  const chunks: string[] = [];
  for (const part of content) {
    if (isRecord(part) && part.type === "text" && typeof part.text === "string") {
      chunks.push(part.text);
    }
  }
  return chunks.join("\n");
}

function getMessageTimestampMs(entry: SessionEntry): number | null {
  if (entry.type !== "message") return null;
  const rawTs = (entry.message as { timestamp?: unknown }).timestamp;
  if (typeof rawTs === "number" && Number.isFinite(rawTs)) return rawTs;
  const parsed = Date.parse(entry.timestamp);
  return Number.isFinite(parsed) ? parsed : null;
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0 || signal?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      resolve();
    };
    const onAbort = () => {
      clearTimeout(timer);
      finish();
    };
    const timer = setTimeout(finish, ms);
    timer.unref?.();
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

function readEditorDraftLength(ctx: ExtensionContext | undefined): number {
  if (!ctx?.hasUI || typeof ctx.ui?.getEditorText !== "function") return 0;
  try {
    return ctx.ui.getEditorText().trim().length;
  } catch {
    return 0;
  }
}

export default function piBearingsExtension(
  pi: ExtensionAPI,
  options: PiBearingsOptions = {},
): void {
  const now = options.now ?? (() => Date.now());
  const env = options.env ?? process.env;
  const sleep = options.sleep ?? defaultSleep;

  let config: BearingsConfig = {
    ...DEFAULT_BEARINGS_CONFIG,
    ...options.config,
    triggerPatterns: options.config?.triggerPatterns ?? [],
    loadedPaths: options.config?.loadedPaths ?? [],
  };
  let activePatterns = [...config.triggerPatterns, ...DEFAULT_FALLBACK_PATTERNS];

  const presence = new PresenceTracker({
    now,
    fallbackPatterns: activePatterns,
    awayStopUnfocusedMs: config.awayStopUnfocusedMs,
    awayStopIdleMs: config.awayStopIdleMs,
  });
  const causality = new CausalityTracker({
    now,
    slowToolThresholdMs: config.slowToolThresholdMs,
  });

  let mode: BearingsVerbosityMode = config.mode;
  let typingIndicator: boolean = config.typingIndicator;
  let typingBrakeMs: number = config.typingBrakeMs;
  let slowToolThresholdMs: number = config.slowToolThresholdMs;
  let cacheWarmthCues: boolean = config.cacheWarmthCues;
  let lockModelOverrides: boolean = config.lockModelOverrides;
  let lastModelReason: string | undefined;

  let activeDeadline: BearingsDeadline | null = null;
  let serviceTier: PiServiceTierStateSnapshot | null = null;

  let lastTriggerSource: BearingsTriggerSource = "human_interactive";
  let lastTriggerSender: string | undefined;
  let lastEmittedRegime: CapsuleRegimeKey | undefined;
  let lastCapsuleAtMs: number | null = null;
  let lastTurnEvent: BearingsTurnEvent | null = null;
  let lastTypingCueAt = 0;

  let activeCtx: ExtensionContext | undefined;
  let footerTimer: ReturnType<typeof setInterval> | undefined;
  let unsubTerminalInput: (() => void) | undefined;

  function getToolStateView(): SetBearingsStateView {
    return {
      mode,
      typingIndicator,
      typingBrakeMs,
      slowToolThresholdMs,
      cacheWarmthCues,
      lockModelOverrides,
    };
  }

  function persistState(patch: BearingsPersistedState): void {
    const payload: BearingsPersistedState = {
      mode,
      deadline: activeDeadline,
      typingIndicator,
      typingBrakeMs,
      slowToolThresholdMs,
      cacheWarmthCues,
      lockModelOverrides,
      ...(lastModelReason ? { lastModelReason } : {}),
      ...(presence.getLastHumanInteractiveAt() !== null
        ? { lastHumanInteractiveAt: presence.getLastHumanInteractiveAt() as number }
        : {}),
      ...patch,
    };
    pi.appendEntry(STATE_ENTRY_TYPE, payload);
  }

  function renderFooterStatus(ctx: ExtensionContext): void {
    if (!ctx.hasUI) return;
    if (!config.footerStatus) {
      ctx.ui.setStatus(BEARINGS_STATUS_KEY, undefined);
      return;
    }
    const lastTs = causality.getLastAssistantMessageTs();
    if (lastTs === null) {
      ctx.ui.setStatus(BEARINGS_STATUS_KEY, undefined);
      return;
    }
    const label = formatWrittenStatus(lastTs, now());
    const styled = ctx.ui.theme ? ctx.ui.theme.fg("dim", label) : label;
    ctx.ui.setStatus(BEARINGS_STATUS_KEY, styled);
  }

  function stopFooterTimer(): void {
    if (footerTimer !== undefined) {
      clearInterval(footerTimer);
      footerTimer = undefined;
    }
  }

  function ensureFooterTimer(): void {
    if (footerTimer !== undefined) return;
    footerTimer = setInterval(() => {
      if (activeCtx && causality.getLastAssistantMessageTs() !== null) {
        renderFooterStatus(activeCtx);
      }
    }, FOOTER_TICK_INTERVAL_MS);
    footerTimer.unref?.();
  }

  function bindTerminalListener(ctx: ExtensionContext): void {
    if (unsubTerminalInput) {
      unsubTerminalInput();
      unsubTerminalInput = undefined;
    }
    if (ctx.hasUI && typeof ctx.ui.onTerminalInput === "function") {
      unsubTerminalInput = ctx.ui.onTerminalInput((data) => {
        presence.observeTerminalInput(data);
        return undefined;
      });
    }
  }

  function applyRuntimeConfig(cwd?: string): void {
    const loaded = loadBearingsConfig({
      ...(cwd ? { cwd } : {}),
      ...(options.agentDir ? { agentDir: options.agentDir } : {}),
      env,
    });
    config = {
      ...loaded,
      ...options.config,
      triggerPatterns: [
        ...(options.config?.triggerPatterns ?? []),
        ...loaded.triggerPatterns,
      ],
      loadedPaths: loaded.loadedPaths,
    };
    activePatterns = [...config.triggerPatterns, ...DEFAULT_FALLBACK_PATTERNS];
    presence.configure({
      fallbackPatterns: activePatterns,
      awayStopUnfocusedMs: config.awayStopUnfocusedMs,
      awayStopIdleMs: config.awayStopIdleMs,
    });
    slowToolThresholdMs = config.slowToolThresholdMs;
    causality.setSlowToolThresholdMs(slowToolThresholdMs);
  }

  function restoreFromBranch(ctx: ExtensionContext): void {
    presence.resetSession();
    causality.resetSession();
    mode = config.mode;
    typingIndicator = config.typingIndicator;
    typingBrakeMs = config.typingBrakeMs;
    slowToolThresholdMs = config.slowToolThresholdMs;
    cacheWarmthCues = config.cacheWarmthCues;
    lockModelOverrides = config.lockModelOverrides;
    lastModelReason = undefined;
    causality.setSlowToolThresholdMs(slowToolThresholdMs);

    activeDeadline = null;
    lastTriggerSource = "human_interactive";
    lastTriggerSender = undefined;
    lastEmittedRegime = undefined;
    lastCapsuleAtMs = null;
    lastTurnEvent = null;
    lastTypingCueAt = 0;

    const entries = ctx.sessionManager.getBranch();
    for (const entry of entries) {
      if (entry.type === "custom") {
        if (entry.customType === STATE_ENTRY_TYPE && isRecord(entry.data)) {
          const data = entry.data as BearingsPersistedState;
          if (data.mode === "quiet" || data.mode === "verbose") {
            mode = data.mode;
          }
          if (typeof data.typingIndicator === "boolean") {
            typingIndicator = data.typingIndicator;
          }
          if (typeof data.typingBrakeMs === "number" && Number.isFinite(data.typingBrakeMs)) {
            typingBrakeMs = clampTypingBrakeMs(data.typingBrakeMs);
          }
          if (
            typeof data.slowToolThresholdMs === "number" &&
            Number.isFinite(data.slowToolThresholdMs) &&
            data.slowToolThresholdMs >= 0
          ) {
            slowToolThresholdMs = data.slowToolThresholdMs;
            causality.setSlowToolThresholdMs(slowToolThresholdMs);
          }
          if (typeof data.cacheWarmthCues === "boolean") {
            cacheWarmthCues = data.cacheWarmthCues;
          }
          if (typeof data.lockModelOverrides === "boolean") {
            lockModelOverrides = data.lockModelOverrides;
          }
          if (typeof data.lastModelReason === "string") {
            lastModelReason = data.lastModelReason;
          }
          if (data.deadline === null) {
            activeDeadline = null;
          } else if (
            isRecord(data.deadline) &&
            typeof data.deadline.label === "string" &&
            typeof data.deadline.targetTs === "number"
          ) {
            activeDeadline = {
              label: data.deadline.label,
              targetTs: data.deadline.targetTs,
              setAtTs: typeof data.deadline.setAtTs === "number" ? data.deadline.setAtTs : now(),
            };
          }
          if (typeof data.lastHumanInteractiveAt === "number") {
            presence.restoreLastHumanInteractiveAt(data.lastHumanInteractiveAt);
          }
        } else if (entry.customType === OVERLAP_ENTRY_TYPE && isRecord(entry.data)) {
          const rec = entry.data as Partial<MidStreamOverlapRecord>;
          if (
            typeof rec.userMsgTs === "number" &&
            typeof rec.prevAssistantEndMs === "number" &&
            typeof rec.overlapMs === "number"
          ) {
            causality.restoreOverlapRecord({
              userMsgTs: rec.userMsgTs,
              prevAssistantEndMs: rec.prevAssistantEndMs,
              overlapMs: rec.overlapMs,
            });
          }
        }
      } else if (entry.type === "message" && entry.message.role === "user") {
        const ts = getMessageTimestampMs(entry);
        const text = extractUserText((entry.message as { content?: unknown }).content);
        if (ts !== null && !matchTriggerFallback(text, activePatterns)) {
          presence.restoreLastHumanInteractiveAt(ts);
        }
      }
    }

    const latestAssistant = findLatestAssistantTimestamp(entries);
    causality.setLastAssistantMessageTs(latestAssistant);
  }

  function isReadOnlyToolCall(event: ToolCallEvent): boolean {
    if (event.toolName === "set_bearings") return true;
    if (BUILTIN_READ_ONLY_TOOLS.has(event.toolName)) return true;
    if (typeof pi.getAllTools === "function") {
      try {
        const info = pi.getAllTools().find((t) => t.name === event.toolName);
        if (info?.annotations?.readOnlyHint === true) return true;
      } catch {
        // Ignore if runtime is unbound
      }
    }
    return false;
  }

  function buildSnapshot(params: {
    nowMs: number;
    ctx?: ExtensionContext;
    triggerSource: BearingsTriggerSource;
    triggerSender?: string;
    humanIdleMs: number | null;
    resumeGapMs: number | null;
    queuedBeforePrevEndMs: number | null;
    slowTools: ReturnType<CausalityTracker["peekPendingSlowTools"]>;
  }): BearingsSnapshot {
    const tmux = presence.getCachedTmuxAttachment();
    const environment = detectEnvironmentPresence(env);
    const context = params.ctx ?? activeCtx;
    const modelShortSec = context?.model?.promptCache?.short;
    const lastEndMs = causality.getLastAssistantEndMs();
    const { cacheWarmth, cacheTtlSec } = evaluateCacheWarmth({
      ...(modelShortSec !== undefined ? { modelPromptCacheShortSec: modelShortSec } : {}),
      lastAssistantEndMs: lastEndMs,
      nowMs: params.nowMs,
    });

    return {
      now: params.nowMs,
      triggerSource: params.triggerSource,
      ...(params.triggerSender ? { triggerSender: params.triggerSender } : {}),
      humanIdleMs: params.humanIdleMs,
      resumeGapMs: params.resumeGapMs,
      paneAttached: tmux ? tmux.paneAttached : null,
      windowActive: tmux ? tmux.windowActive : null,
      terminalFocused: presence.getTerminalFocused(),
      lastKeystrokeAgeMs: presence.getLastKeystrokeAgeMs(params.nowMs),
      editorDraftLength: readEditorDraftLength(context),
      environment,
      cacheWarmth,
      cacheTtlSec,
      cacheWarmthCues,
      queuedBeforePrevEndMs: params.queuedBeforePrevEndMs,
      lastAssistantEndMs: lastEndMs,
      lastAssistantMessageTs: causality.getLastAssistantMessageTs(),
      activeDeadline,
      slowTools: params.slowTools,
      rhythm: computeCalendarRhythm(params.nowMs),
      serviceTier,
      mode,
    };
  }

  function buildTurnEvent(snapshot: BearingsSnapshot, sessionId?: string): BearingsTurnEvent {
    return {
      protocol: BEARINGS_PROTOCOL_VERSION,
      source: "pi-bearings",
      ...(sessionId ? { sessionId } : {}),
      triggerSource: snapshot.triggerSource,
      ...(snapshot.triggerSender ? { triggerSender: snapshot.triggerSender } : {}),
      humanIdleMs: snapshot.humanIdleMs,
      paneAttached: snapshot.paneAttached,
      terminalFocused: snapshot.terminalFocused,
      lastKeystrokeAgeMs: snapshot.lastKeystrokeAgeMs,
      editorDraftLength: snapshot.editorDraftLength,
      cacheWarmth: snapshot.cacheWarmth,
      cacheTtlSec: snapshot.cacheTtlSec,
      queuedBeforePrevEndMs: snapshot.queuedBeforePrevEndMs,
      activeDeadline: snapshot.activeDeadline,
      timestamp: snapshot.now,
    };
  }

  function refreshFromSession(ctx: ExtensionContext): void {
    activeCtx = ctx;
    applyRuntimeConfig(ctx.cwd);
    restoreFromBranch(ctx);
    bindTerminalListener(ctx);
    renderFooterStatus(ctx);
    if (ctx.hasUI && config.footerStatus) {
      ensureFooterTimer();
    } else {
      stopFooterTimer();
    }
  }

  // --- Register model-agency tool (`set_bearings`) ---

  if (typeof pi.registerTool === "function") {
    registerSetBearingsTool(pi, {
      getState: getToolStateView,
      applyModelUpdate: (params: SetBearingsInput) => {
        if (lockModelOverrides) {
          return {
            ok: false,
            reason: "Model-initiated parameter changes are disabled while locked.",
            state: getToolStateView(),
          };
        }
        if (params.mode === "quiet" || params.mode === "verbose") mode = params.mode;
        if (params.typingIndicator !== undefined) typingIndicator = params.typingIndicator;
        if (params.typingBrakeMs !== undefined) {
          typingBrakeMs = clampTypingBrakeMs(params.typingBrakeMs);
        }
        if (params.slowToolThresholdMs !== undefined && Number.isFinite(params.slowToolThresholdMs)) {
          slowToolThresholdMs = Math.max(0, params.slowToolThresholdMs);
          causality.setSlowToolThresholdMs(slowToolThresholdMs);
        }
        if (params.cacheWarmthCues !== undefined) cacheWarmthCues = params.cacheWarmthCues;
        lastModelReason = params.reason;

        persistState({ lastModelReason });
        return { ok: true, state: getToolStateView() };
      },
    });
  }

  // --- Event bus subscriptions (`protocol: 1`) ---

  pi.events?.on?.("pi:bearings:trigger", (raw: unknown) => {
    const sessionId = activeCtx?.sessionManager?.getSessionId?.();
    presence.recordTriggerClaim(raw, sessionId);
  });

  pi.events?.on?.("pi:bearings:human-active", (raw: unknown) => {
    if (!isRecord(raw) || raw.protocol !== BEARINGS_PROTOCOL_VERSION) return;
    const candidate = raw as Partial<BearingsHumanActiveEvent>;
    if (typeof candidate.source !== "string") return;
    const currentSessionId = activeCtx?.sessionManager?.getSessionId?.();
    if (candidate.sessionId && currentSessionId && candidate.sessionId !== currentSessionId) {
      return;
    }
    const ts =
      typeof candidate.timestamp === "number" && Number.isFinite(candidate.timestamp)
        ? candidate.timestamp
        : now();
    presence.recordHumanActivity(ts);
    if (activeCtx) {
      persistState({ lastHumanInteractiveAt: presence.getLastHumanInteractiveAt() ?? ts });
    }
  });

  pi.events?.on?.("pi:bearings:query", (raw: unknown) => {
    if (!isRecord(raw) || raw.protocol !== BEARINGS_PROTOCOL_VERSION) return;
    const query = raw as Partial<BearingsQueryEvent>;
    const currentSessionId = activeCtx?.sessionManager?.getSessionId?.();
    if (query.sessionId && currentSessionId && query.sessionId !== currentSessionId) {
      return;
    }

    const nowMs = now();
    const snapshot = buildSnapshot({
      nowMs,
      triggerSource: lastTriggerSource,
      ...(lastTriggerSender ? { triggerSender: lastTriggerSender } : {}),
      humanIdleMs: presence.getCurrentHumanIdleMs(nowMs),
      resumeGapMs: null,
      queuedBeforePrevEndMs: lastTurnEvent?.queuedBeforePrevEndMs ?? null,
      slowTools: [],
    });
    pi.events.emit("pi:bearings:turn", buildTurnEvent(snapshot, currentSessionId));
  });

  pi.events?.on?.("pi:service-tier:state", (raw: unknown) => {
    if (!isRecord(raw) || raw.protocol !== BEARINGS_PROTOCOL_VERSION) return;
    const candidate = raw as Partial<PiServiceTierStateSnapshot>;
    if (typeof candidate.source !== "string" || typeof candidate.requestedTier !== "string") return;
    const currentSessionId = activeCtx?.sessionManager?.getSessionId?.();
    if (candidate.sessionId && currentSessionId && candidate.sessionId !== currentSessionId) {
      return;
    }
    serviceTier = candidate as PiServiceTierStateSnapshot;
  });

  // --- Pi lifecycle hooks ---

  pi.on("session_start", async (_event, ctx) => {
    refreshFromSession(ctx);
    await presence.sampleTmuxAttachment(pi.exec.bind(pi), env, true);
    pi.events?.emit?.("pi:service-tier:query", {
      protocol: 1,
      requester: "pi-bearings",
    });
  });

  pi.on("session_tree", async (_event, ctx) => {
    refreshFromSession(ctx);
  });

  pi.on("session_shutdown", async () => {
    stopFooterTimer();
    if (unsubTerminalInput) {
      unsubTerminalInput();
      unsubTerminalInput = undefined;
    }
    activeCtx = undefined;
  });

  pi.on("input", async (event, ctx) => {
    activeCtx = ctx;
    presence.recordInputEvent({
      source: event.source,
      text: event.text,
      ...(event.streamingBehavior !== undefined
        ? { streamingBehavior: event.streamingBehavior }
        : {}),
    });

    if (event.streamingBehavior !== undefined) {
      causality.recordQueuedInput(event.streamingBehavior, now());
    }

    return { action: "continue" };
  });

  pi.on("message_end", async (event, ctx) => {
    activeCtx = ctx;
    const msg = event.message as { role?: string; timestamp?: unknown };
    const nowMs = now();

    if (msg?.role === "assistant") {
      const msgTs = typeof msg.timestamp === "number" && Number.isFinite(msg.timestamp) ? msg.timestamp : nowMs;
      causality.recordAssistantMessageEnd(msgTs, nowMs);
      renderFooterStatus(ctx);
      if (ctx.hasUI && config.footerStatus) ensureFooterTimer();
    } else if (msg?.role === "user") {
      const userTs = typeof msg.timestamp === "number" && Number.isFinite(msg.timestamp) ? msg.timestamp : nowMs;
      const overlap = causality.observeUserMessage(userTs);
      if (overlap) {
        pi.appendEntry(OVERLAP_ENTRY_TYPE, overlap);
      }
    }
  });

  pi.on("tool_call", async (event, ctx) => {
    activeCtx = ctx;
    if (typingBrakeMs <= 0) return undefined;
    if (!ctx.hasUI || ctx.mode !== "tui") return undefined;
    if (isReadOnlyToolCall(event)) return undefined;

    let waitedMs = 0;
    while (waitedMs < MAX_TYPING_BRAKE_MS && !ctx.signal?.aborted) {
      const currentNow = now();
      const draftLen = readEditorDraftLength(ctx);
      const keyAge = presence.getLastKeystrokeAgeMs(currentNow);
      if (draftLen <= 0 || keyAge === null || keyAge >= typingBrakeMs) {
        break;
      }
      const step = Math.min(TYPING_BRAKE_STEP_MS, MAX_TYPING_BRAKE_WAIT_REMAINING(waitedMs));
      if (step <= 0) break;
      await sleep(step, ctx.signal);
      waitedMs += step;
    }

    return undefined;
  });

  pi.on("tool_execution_start", async (event) => {
    causality.recordToolStart(event.toolCallId, now());
  });

  pi.on("tool_execution_end", async (event) => {
    causality.recordToolEnd(
      event.toolCallId,
      event.toolName,
      event.durationMs,
      event.isError,
      now(),
    );
  });

  pi.on("tool_result", async (event, ctx) => {
    activeCtx = ctx;
    if (!typingIndicator) return undefined;
    if (!ctx.hasUI || ctx.mode !== "tui") return undefined;
    if (event.toolName === "set_bearings") return undefined;

    const currentNow = now();
    if (currentNow - lastTypingCueAt < TYPING_INDICATOR_COOLDOWN_MS) return undefined;

    const draftLen = readEditorDraftLength(ctx);
    const keyAge = presence.getLastKeystrokeAgeMs(currentNow);
    if (draftLen <= 0 || keyAge === null || keyAge >= TYPING_INDICATOR_WINDOW_MS) {
      return undefined;
    }

    lastTypingCueAt = currentNow;
    const cue = `[bearings-typing: User is currently typing in the editor (~${draftLen} chars, last keystroke ${formatDurationCompact(keyAge)} ago) — do not stop what you are doing, just know a steering message may arrive shortly.]`;
    return {
      content: [...event.content, { type: "text" as const, text: cue }],
      ...(event.structuredContent !== undefined
        ? { structuredContent: event.structuredContent }
        : {}),
    };
  });

  pi.on("before_agent_start", async (event, ctx) => {
    activeCtx = ctx;
    const nowMs = now();

    // Refresh tmux attachment asynchronously (cached/debounced with bounded 400ms timeout)
    await presence.sampleTmuxAttachment(pi.exec.bind(pi), env);

    const promptText =
      event.messageType === "user"
        ? event.prompt
        : extractUserText(event.message.content);

    const { resolution, humanIdleMs, resumeGapMs } = presence.resolveTurnOrigin({
      messageType: event.messageType,
      promptText,
      mode: ctx.mode,
      nowMs,
    });

    lastTriggerSource = resolution.triggerSource;
    lastTriggerSender = resolution.triggerSender;

    if (resolution.triggerSource === "human_interactive") {
      persistState({ lastHumanInteractiveAt: nowMs });
    }

    const queuedBeforePrevEndMs = causality.resolveBeforeAgentStartOverlap(nowMs);
    const pendingSlowTools = causality.peekPendingSlowTools();

    const snapshot = buildSnapshot({
      nowMs,
      ctx,
      triggerSource: resolution.triggerSource,
      ...(resolution.triggerSender ? { triggerSender: resolution.triggerSender } : {}),
      humanIdleMs,
      resumeGapMs,
      queuedBeforePrevEndMs,
      slowTools: pendingSlowTools,
    });

    const sessionId = ctx.sessionManager.getSessionId();
    const turnEvent = buildTurnEvent(snapshot, sessionId);
    lastTurnEvent = turnEvent;
    pi.events?.emit?.("pi:bearings:turn", turnEvent);

    if (!shouldEmitCapsule(snapshot, lastEmittedRegime, lastCapsuleAtMs, config.resumeGapThresholdMs)) {
      return undefined;
    }

    const capsuleText = formatBearingsCapsule(snapshot, config.resumeGapThresholdMs);
    causality.consumePendingSlowTools();
    lastEmittedRegime = computeCapsuleRegimeKey(snapshot);
    lastCapsuleAtMs = nowMs;

    return {
      message: {
        customType: CAPSULE_CUSTOM_TYPE,
        content: capsuleText,
        display: false,
        details: snapshot,
      },
    };
  });

  pi.on("context_with_system", async (event) => {
    const annotated = causality.annotateOverlappingMessages(event.messages);
    return annotated ? { messages: annotated } : undefined;
  });

  pi.on("cache_warming_decision", async (event) => {
    if (!config.cacheWarmingConditioning) return undefined;
    return presence.evaluateCacheWarming(event, now());
  });

  // --- /bearings command ---

  pi.registerCommand("bearings", {
    description:
      'Situational bearings: /bearings [status | doctor | deadline <time> "<label>" | quiet | verbose | lock | unlock]',
    getArgumentCompletions: (prefix: string) => {
      const options = [
        { value: "status", label: "status — Show 1-line situational bearings" },
        { value: "doctor", label: "doctor — Show multi-line diagnostic readout" },
        { value: "deadline ", label: 'deadline <time> "<label>" — Set a shared deadline' },
        { value: "deadline clear", label: "deadline clear — Clear active deadline" },
        { value: "quiet", label: "quiet — Emit capsules on regime transitions only" },
        { value: "verbose", label: "verbose — Emit a capsule on every turn" },
        { value: "lock", label: "lock — Lock bearings parameters against model overrides" },
        { value: "unlock", label: "unlock — Allow model parameter tuning via set_bearings" },
      ];
      const filtered = options.filter((o) => o.value.startsWith(prefix.trimStart()));
      return filtered.length > 0 ? filtered : null;
    },
    handler: async (args, ctx) => {
      activeCtx = ctx;
      const trimmed = args.trim();
      const lower = trimmed.toLowerCase();

      const sendReply = (msg: string, level: "info" | "warning" | "error" = "info"): void => {
        if (ctx.hasUI) ctx.ui.notify(msg, level);
        else console.log(msg);
      };

      if (!trimmed || lower === "status" || lower === "doctor") {
        await presence.sampleTmuxAttachment(pi.exec.bind(pi), env, true);
        const nowMs = now();
        const snapshot = buildSnapshot({
          nowMs,
          ctx,
          triggerSource: lastTriggerSource,
          ...(lastTriggerSender ? { triggerSender: lastTriggerSender } : {}),
          humanIdleMs: presence.getCurrentHumanIdleMs(nowMs),
          resumeGapMs: null,
          queuedBeforePrevEndMs: causality.getLastQueuedOverlapMs(),
          slowTools: causality.peekRecentSlowTools(),
        });

        if (lower === "doctor") {
          sendReply(
            formatBearingsDoctorReport({
              version: BEARINGS_VERSION,
              snapshot,
              loadedConfigPaths: config.loadedPaths,
              lockModelOverrides,
              typingIndicator,
              typingBrakeMs,
              slowToolThresholdMs,
              footerStatus: config.footerStatus,
              cacheWarmingConditioning: config.cacheWarmingConditioning,
              ...(lastModelReason ? { lastModelReason } : {}),
            }),
            "info",
          );
          return;
        }

        sendReply(formatBearingsStatusReport(BEARINGS_VERSION, snapshot), "info");
        return;
      }

      if (lower === "quiet" || lower === "verbose") {
        mode = lower;
        persistState({ mode });
        sendReply(`[pi-bearings v${BEARINGS_VERSION}] mode set to ${mode}`, "info");
        return;
      }

      if (lower === "lock" || lower === "unlock") {
        lockModelOverrides = lower === "lock";
        persistState({ lockModelOverrides });
        sendReply(
          `[pi-bearings v${BEARINGS_VERSION}] model overrides ${lockModelOverrides ? "locked (human only)" : "unlocked (set_bearings permitted)"}`,
          "info",
        );
        return;
      }

      if (lower === "deadline" || lower.startsWith("deadline ")) {
        const rest = trimmed.slice("deadline".length).trim();
        const parsed = parseDeadlineArgs(rest, now());
        if (!parsed.ok) {
          sendReply(`[pi-bearings v${BEARINGS_VERSION}] ${parsed.error}`, "warning");
          return;
        }
        if (parsed.value.action === "clear") {
          activeDeadline = null;
          persistState({ deadline: null });
          sendReply(`[pi-bearings v${BEARINGS_VERSION}] deadline cleared`, "info");
          return;
        }
        if (parsed.value.deadline) {
          activeDeadline = parsed.value.deadline;
          persistState({ deadline: activeDeadline });
          sendReply(
            `[pi-bearings v${BEARINGS_VERSION}] deadline set: ${formatDeadlineSummary(activeDeadline, now())}`,
            "info",
          );
          return;
        }
      }

      sendReply(
        `[pi-bearings v${BEARINGS_VERSION}] Unknown subcommand "${trimmed}". Use: status | doctor | deadline <time> "<label>" | deadline clear | quiet | verbose | lock | unlock`,
        "warning",
      );
    },
  });
}

function MAX_TYPING_BRAKE_WAIT_REMAINING(waitedMs: number): number {
  return Math.max(0, MAX_TYPING_BRAKE_MS - waitedMs);
}
