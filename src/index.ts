import type {
  ExtensionAPI,
  ExtensionContext,
  SessionEntry,
} from "@earendil-works/pi-coding-agent";
import {
  computeCapsuleRegimeKey,
  formatBearingsCapsule,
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
  computeCalendarRhythm,
  formatDeadlineSummary,
  parseDeadlineArgs,
} from "./deadlines.ts";
import {
  DEFAULT_BEARINGS_CONFIG,
  loadBearingsConfig,
  type BearingsConfig,
} from "./config.ts";
import {
  DEFAULT_FALLBACK_PATTERNS,
  PresenceTracker,
  matchTriggerFallback,
} from "./presence.ts";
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
  type MidStreamOverlapRecord,
  type PiServiceTierStateSnapshot,
  type SlowToolRecord,
  type TmuxAttachmentState,
  type TriggerFallbackPattern,
} from "./types.ts";

export { PresenceTracker, parseTmuxDisplayOutput, matchTriggerFallback } from "./presence.ts";
export {
  DEFAULT_BEARINGS_CONFIG,
  loadBearingsConfig,
  type BearingsConfig,
  type BearingsTriggerPatternConfig,
  type PartialBearingsConfig,
} from "./config.ts";
export {
  CausalityTracker,
  BEARINGS_STATUS_KEY,
  findLatestAssistantTimestamp,
  formatWrittenAge,
  formatWrittenClock,
  formatWrittenStatus,
} from "./causality.ts";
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
  formatBearingsStatusReport,
  shouldEmitCapsule,
} from "./capsule.ts";

const STATE_ENTRY_TYPE = "pi-bearings.state";
const OVERLAP_ENTRY_TYPE = "pi-bearings.overlap";
const CAPSULE_CUSTOM_TYPE = "pi-bearings:capsule";

export interface PiBearingsOptions {
  now?: () => number;
  env?: Record<string, string | undefined>;
  agentDir?: string;
  config?: Partial<BearingsConfig>;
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

export default function piBearingsExtension(
  pi: ExtensionAPI,
  options: PiBearingsOptions = {},
): void {
  const now = options.now ?? (() => Date.now());
  const env = options.env ?? process.env;

  let config: BearingsConfig = {
    ...DEFAULT_BEARINGS_CONFIG,
    ...options.config,
    triggerPatterns: options.config?.triggerPatterns ?? [],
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
  let activeDeadline: BearingsDeadline | null = null;
  let serviceTier: PiServiceTierStateSnapshot | null = null;

  let lastTriggerSource: BearingsTriggerSource = "human_interactive";
  let lastTriggerSender: string | undefined;
  let lastEmittedRegime: CapsuleRegimeKey | undefined;
  let lastCapsuleAtMs: number | null = null;
  let lastTurnEvent: BearingsTurnEvent | null = null;

  let activeCtx: ExtensionContext | undefined;
  let footerTimer: ReturnType<typeof setInterval> | undefined;
  let unsubTerminalInput: (() => void) | undefined;

  function persistState(patch: BearingsPersistedState): void {
    const payload: BearingsPersistedState = {
      mode,
      deadline: activeDeadline,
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
    };
    activePatterns = [...config.triggerPatterns, ...DEFAULT_FALLBACK_PATTERNS];
    presence.configure({
      fallbackPatterns: activePatterns,
      awayStopUnfocusedMs: config.awayStopUnfocusedMs,
      awayStopIdleMs: config.awayStopIdleMs,
    });
    causality.setSlowToolThresholdMs(config.slowToolThresholdMs);
  }

  function restoreFromBranch(ctx: ExtensionContext): void {
    presence.resetSession();
    causality.resetSession();
    mode = config.mode;
    activeDeadline = null;
    lastTriggerSource = "human_interactive";
    lastTriggerSender = undefined;
    lastEmittedRegime = undefined;
    lastCapsuleAtMs = null;
    lastTurnEvent = null;

    const entries = ctx.sessionManager.getBranch();
    for (const entry of entries) {
      if (entry.type === "custom") {
        if (entry.customType === STATE_ENTRY_TYPE && isRecord(entry.data)) {
          const data = entry.data as BearingsPersistedState;
          if (data.mode === "quiet" || data.mode === "verbose") {
            mode = data.mode;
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

  function buildSnapshot(params: {
    nowMs: number;
    triggerSource: BearingsTriggerSource;
    triggerSender?: string;
    humanIdleMs: number | null;
    resumeGapMs: number | null;
    queuedBeforePrevEndMs: number | null;
    slowTools: ReturnType<CausalityTracker["peekPendingSlowTools"]>;
  }): BearingsSnapshot {
    const tmux = presence.getCachedTmuxAttachment();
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
      queuedBeforePrevEndMs: params.queuedBeforePrevEndMs,
      lastAssistantEndMs: causality.getLastAssistantEndMs(),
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
    description: 'Situational bearings: /bearings [status | deadline <time> "<label>" | quiet | verbose]',
    getArgumentCompletions: (prefix: string) => {
      const options = [
        { value: "status", label: "status — Show current situational bearings" },
        { value: "deadline ", label: 'deadline <time> "<label>" — Set a shared deadline' },
        { value: "deadline clear", label: "deadline clear — Clear active deadline" },
        { value: "quiet", label: "quiet — Emit capsules on regime transitions only" },
        { value: "verbose", label: "verbose — Emit a capsule on every turn" },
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

      if (!trimmed || lower === "status") {
        await presence.sampleTmuxAttachment(pi.exec.bind(pi), env, true);
        const nowMs = now();
        const snapshot = buildSnapshot({
          nowMs,
          triggerSource: lastTriggerSource,
          ...(lastTriggerSender ? { triggerSender: lastTriggerSender } : {}),
          humanIdleMs: presence.getCurrentHumanIdleMs(nowMs),
          resumeGapMs: null,
          queuedBeforePrevEndMs: causality.getLastQueuedOverlapMs(),
          slowTools: causality.peekRecentSlowTools(),
        });
        sendReply(formatBearingsStatusReport(BEARINGS_VERSION, snapshot), "info");
        return;
      }

      if (lower === "quiet" || lower === "verbose") {
        mode = lower;
        persistState({ mode });
        sendReply(`[pi-bearings v${BEARINGS_VERSION}] mode set to ${mode}`, "info");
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
        `[pi-bearings v${BEARINGS_VERSION}] Unknown subcommand "${trimmed}". Use: status | deadline <time> "<label>" | deadline clear | quiet | verbose`,
        "warning",
      );
    },
  });
}
