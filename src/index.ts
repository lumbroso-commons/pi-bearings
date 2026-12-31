import {
  VERSION as PI_CODING_AGENT_VERSION,
  type ExtensionAPI,
  type ExtensionContext,
  type SessionEntry,
  type ToolCallEvent,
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
import { registerBearingsCodemodeTools } from "./codemode.ts";
import {
  DEFAULT_BEARINGS_CONFIG,
  MAX_TYPING_BRAKE_MS,
  clampTypingBrakeMs,
  loadBearingsConfig,
  sanitizeCapsuleAtoms,
  sanitizeExternalSignals,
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
import {
  buildExperienceWindow,
  buildFeedbackIssueUrl,
  executeFeedbackReport,
  findFeedbackReportById,
  formatFeedbackMarkdown,
  formatSpoolList,
  listFeedbackSpool,
  openIssueUrlInBrowser,
  submitFeedbackViaGhCli,
  writeFeedbackFiles,
  type ReportExecFile,
} from "./report.ts";
import { BearingsInfoStore } from "./store.ts";
import {
  LIFECYCLE_ENTRY_TYPE,
  buildBranchTimelog,
  executeTimeCalcBatch,
  type BearingsLifecycleEntryData,
} from "./timelog.ts";
import {
  registerReportBearingsFeedbackTool,
  registerSetBearingsTool,
  type SetBearingsInput,
  type SetBearingsStateView,
} from "./tool.ts";
import {
  BEARINGS_CAPABILITIES,
  BEARINGS_PROTOCOL_VERSION,
  BEARINGS_VERSION,
  type BearingsAtomId,
  type BearingsDeadline,
  type BearingsHumanActiveEvent,
  type BearingsHumanPresenceEvent,
  type BearingsPersistedState,
  type BearingsProvenanceAtoms,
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
  BEARINGS_ATOM_IDS,
  BEARINGS_CAPABILITIES,
  BEARINGS_FEEDBACK_KINDS,
  BEARINGS_PROTOCOL_VERSION,
  BEARINGS_REPORT_SCHEMA,
  BEARINGS_REPORT_TEMPLATE_VERSION,
  BEARINGS_VERSION,
  DEFAULT_CAPSULE_ATOMS,
  type BearingsAtomId,
  type BearingsCacheWarmth,
  type BearingsContribution,
  type BearingsContributionCadence,
  type BearingsContributionVisibility,
  type BearingsDeadline,
  type BearingsFeedbackKind,
  type BearingsFeedbackProposal,
  type BearingsFeedbackReport,
  type BearingsFeedbackSource,
  type BearingsHumanActiveEvent,
  type BearingsHumanPresenceEvent,
  type BearingsPersistedState,
  type BearingsProvenanceAtoms,
  type BearingsQueryEvent,
  type BearingsSnapshot,
  type BearingsStoredContribution,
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
  type ToolLatencyStats,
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
  DEFAULT_FEEDBACK_REPO,
  MAX_TYPING_BRAKE_MS,
  clampTypingBrakeMs,
  loadBearingsConfig,
  sanitizeCapsuleAtoms,
  sanitizeExternalSignals,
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
  type FormatCapsuleOptions,
} from "./capsule.ts";
export {
  BearingsInfoStore,
  CONTRIBUTION_ID_RE,
  CONTRIBUTION_KEY_RE,
  MAX_CONTRIBUTION_RENDER_CHARS,
  isExternalSignalEnabled,
  sanitizeContributionSummary,
} from "./store.ts";
export {
  DEFAULT_TIMELOG_GAP_THRESHOLD_MS,
  LIFECYCLE_ENTRY_TYPE,
  buildBranchTimelog,
  executeTimeCalcBatch,
  type BearingsLifecycleEntryData,
  type BranchTimelogResult,
  type BuildTimelogOptions,
  type TimeCalcOp,
  type TimelogEntry,
  type TimelogGapKind,
  type TimelogOrigin,
} from "./timelog.ts";
export {
  BEARINGS_CODEMODE_NAMESPACE,
  TimeCalcOutputSchema,
  TimeCalcParamsSchema,
  TelemetryOutputSchema,
  TelemetryParamsSchema,
  TimelogOutputSchema,
  TimelogParamsSchema,
  registerBearingsCodemodeTools,
} from "./codemode.ts";
export {
  AUTONOMOUS_FEEDBACK_DEDUP_WINDOW_MS,
  DEFAULT_AUTONOMOUS_FEEDBACK_MAX_PER_24H,
  DEFAULT_MIN_TURNS_FOR_AUTONOMOUS,
  MAX_GITHUB_URL_LENGTH,
  MX_FEATURE_TEMPLATE,
  balanceMarkdownCodeFences,
  buildExperienceWindow,
  buildFeedbackIssueUrl,
  checkOpenGitHubDuplicateBestEffort,
  collectFeedbackBundle,
  computeFeedbackSignature,
  executeFeedbackReport,
  findFeedbackReportById,
  formatFeedbackMarkdown,
  formatFeedbackTitle,
  formatSpoolList,
  generateFeedbackId,
  isValidFeedbackKind,
  listFeedbackSpool,
  openIssueUrlInBrowser,
  resolveFeedbackDirs,
  sanitizeReportText,
  submitFeedbackViaGhCli,
  truncateAtFieldBoundary,
  writeFeedbackFiles,
  type CollectFeedbackInput,
  type FeedbackReportedLedgerRecord,
  type FeedbackSubmissionOutcome,
  type ReportExecFile,
} from "./report.ts";
export {
  ReportBearingsFeedbackParamsSchema,
  SetBearingsParamsSchema,
  registerReportBearingsFeedbackTool,
  registerSetBearingsTool,
  type ReportBearingsFeedbackInput,
  type SetBearingsInput,
  type SetBearingsStateView,
} from "./tool.ts";

const STATE_ENTRY_TYPE = "pi-bearings.state";
const OVERLAP_ENTRY_TYPE = "pi-bearings.overlap";
const CAPSULE_CUSTOM_TYPE = "pi-bearings:capsule";
const TYPING_INDICATOR_WINDOW_MS = 10_000;
const TYPING_INDICATOR_COOLDOWN_MS = 3_000;
const FOCUS_PRESENCE_COOLDOWN_MS = 5_000;
const TYPING_BRAKE_STEP_MS = 200;
const BUILTIN_READ_ONLY_TOOLS = new Set(["read", "grep", "find", "ls"]);

export interface PiBearingsOptions {
  now?: () => number;
  env?: Record<string, string | undefined>;
  agentDir?: string;
  feedbackDir?: string;
  reportedLogPath?: string;
  execFileImpl?: ReportExecFile;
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
    externalSignals:
      options.config?.externalSignals !== undefined
        ? options.config.externalSignals
        : [...(DEFAULT_BEARINGS_CONFIG.externalSignals as string[])],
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
    toolAnomalyRatio: config.toolAnomalyRatio,
  });
  const store = new BearingsInfoStore({ now });

  let mode: BearingsVerbosityMode = config.mode;
  let typingIndicator: boolean = config.typingIndicator;
  let typingBrakeMs: number = config.typingBrakeMs;
  let slowToolThresholdMs: number = config.slowToolThresholdMs;
  let toolAnomalyRatio: number = config.toolAnomalyRatio;
  let cacheWarmthCues: boolean = config.cacheWarmthCues;
  let externalSignals: boolean | string[] = Array.isArray(config.externalSignals)
    ? [...config.externalSignals]
    : config.externalSignals;
  let capsuleAtoms: BearingsAtomId[] | null = config.capsuleAtoms ? [...config.capsuleAtoms] : null;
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
  let lastFocusPresencePulseAt: number | null = null;
  let lastKeystrokePresencePulseAt: number | null = null;
  let agentTurnCount = 0;
  let awaitingInitialUserMessageEnd = false;

  let activeCtx: ExtensionContext | undefined;
  let footerTimer: ReturnType<typeof setInterval> | undefined;
  let unsubTerminalInput: (() => void) | undefined;

  function getToolStateView(): SetBearingsStateView {
    return {
      mode,
      typingIndicator,
      typingBrakeMs,
      slowToolThresholdMs,
      toolAnomalyRatio,
      cacheWarmthCues,
      externalSignals: Array.isArray(externalSignals) ? [...externalSignals] : externalSignals,
      capsuleAtoms: capsuleAtoms ? [...capsuleAtoms] : null,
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
      toolAnomalyRatio,
      cacheWarmthCues,
      externalSignals: Array.isArray(externalSignals) ? [...externalSignals] : externalSignals,
      capsuleAtoms: capsuleAtoms ? [...capsuleAtoms] : null,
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

  function emitHumanPresence(
    kind: BearingsHumanPresenceEvent["kind"],
    ctx: ExtensionContext | undefined,
    ts: number,
  ): void {
    const sessionId = ctx?.sessionManager?.getSessionId?.();
    const payload: BearingsHumanPresenceEvent = {
      protocol: BEARINGS_PROTOCOL_VERSION,
      source: "pi-bearings",
      ...(sessionId ? { sessionId } : {}),
      kind,
      terminalFocused: presence.getTerminalFocused(),
      lastKeystrokeAgeMs: presence.getLastKeystrokeAgeMs(ts),
      humanIdleMs: presence.getCurrentHumanIdleMs(ts),
      timestamp: ts,
    };
    pi.events?.emit?.("pi:bearings:human-presence", payload);
  }

  function bindTerminalListener(ctx: ExtensionContext): void {
    if (unsubTerminalInput) {
      unsubTerminalInput();
      unsubTerminalInput = undefined;
    }
    if (ctx.hasUI && typeof ctx.ui.onTerminalInput === "function") {
      unsubTerminalInput = ctx.ui.onTerminalInput((data) => {
        const nowMs = now();
        const prevFocused = presence.getTerminalFocused();
        presence.observeTerminalInput(data);
        const nextFocused = presence.getTerminalFocused();

        if (prevFocused !== true && nextFocused === true) {
          if (
            lastFocusPresencePulseAt === null ||
            nowMs - lastFocusPresencePulseAt >= FOCUS_PRESENCE_COOLDOWN_MS
          ) {
            lastFocusPresencePulseAt = nowMs;
            emitHumanPresence("focus_in", ctx, nowMs);
          }
        }

        const stripped = data.replace(/\x1b\[[IO]/g, "");
        if (stripped.length > 0) {
          const immediateLen = readEditorDraftLength(ctx);
          presence.syncDraftState(immediateLen, nowMs);
          queueMicrotask(() => {
            if (activeCtx === ctx) {
              presence.syncDraftState(readEditorDraftLength(ctx), now());
            }
          });
          if (
            lastKeystrokePresencePulseAt === null ||
            nowMs - lastKeystrokePresencePulseAt >= config.presenceEventCooldownMs
          ) {
            lastKeystrokePresencePulseAt = nowMs;
            emitHumanPresence("keystroke", ctx, nowMs);
          }
        }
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
      externalSignals:
        options.config?.externalSignals !== undefined
          ? options.config.externalSignals
          : loaded.externalSignals,
      capsuleAtoms:
        options.config?.capsuleAtoms !== undefined
          ? options.config.capsuleAtoms
          : loaded.capsuleAtoms,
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
    toolAnomalyRatio = config.toolAnomalyRatio;
    causality.setSlowToolThresholdMs(slowToolThresholdMs);
    causality.setToolAnomalyRatio(toolAnomalyRatio);
  }

  function restoreFromBranch(ctx: ExtensionContext): void {
    presence.resetSession();
    causality.resetSession();
    store.clear();

    mode = config.mode;
    typingIndicator = config.typingIndicator;
    typingBrakeMs = config.typingBrakeMs;
    slowToolThresholdMs = config.slowToolThresholdMs;
    toolAnomalyRatio = config.toolAnomalyRatio;
    cacheWarmthCues = config.cacheWarmthCues;
    externalSignals = Array.isArray(config.externalSignals)
      ? [...config.externalSignals]
      : config.externalSignals;
    capsuleAtoms = config.capsuleAtoms ? [...config.capsuleAtoms] : null;
    lockModelOverrides = config.lockModelOverrides;
    lastModelReason = undefined;
    causality.setSlowToolThresholdMs(slowToolThresholdMs);
    causality.setToolAnomalyRatio(toolAnomalyRatio);

    activeDeadline = null;
    lastTriggerSource = "human_interactive";
    lastTriggerSender = undefined;
    lastEmittedRegime = undefined;
    lastCapsuleAtMs = null;
    lastTurnEvent = null;
    lastTypingCueAt = 0;
    awaitingInitialUserMessageEnd = false;

    const entries = ctx.sessionManager.getBranch();
    let assistantTurns = 0;
    let skipNextBranchUserTurn = false;

    for (const entry of entries) {
      if (entry.type === "custom") {
        if (entry.customType === STATE_ENTRY_TYPE && isRecord(entry.data)) {
          const data = entry.data as BearingsPersistedState;
          if (typeof data.nonHumanTurnsSinceLastHuman === "number" && data.nonHumanTurnsSinceLastHuman > 0) {
            skipNextBranchUserTurn = true;
          } else if (data.nonHumanTurnsSinceLastHuman === 0) {
            skipNextBranchUserTurn = false;
          }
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
          if (
            typeof data.toolAnomalyRatio === "number" &&
            Number.isFinite(data.toolAnomalyRatio) &&
            data.toolAnomalyRatio >= 0
          ) {
            toolAnomalyRatio = data.toolAnomalyRatio;
            causality.setToolAnomalyRatio(toolAnomalyRatio);
          }
          if (typeof data.cacheWarmthCues === "boolean") {
            cacheWarmthCues = data.cacheWarmthCues;
          }
          const ext = sanitizeExternalSignals(data.externalSignals);
          if (ext !== undefined) {
            externalSignals = ext;
          }
          const atoms = sanitizeCapsuleAtoms(data.capsuleAtoms);
          if (atoms !== undefined) {
            capsuleAtoms = atoms;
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
            presence.restoreLastHumanInteractiveAt(data.lastHumanInteractiveAt, true);
          }
          if (
            data.nonHumanTurnsSinceLastHuman !== undefined ||
            data.lastNonHumanAt !== undefined ||
            data.lastNonHumanEndMs !== undefined
          ) {
            presence.restoreInterveningNonHumanState({
              ...(data.nonHumanTurnsSinceLastHuman !== undefined
                ? { count: data.nonHumanTurnsSinceLastHuman }
                : {}),
              ...(data.lastNonHumanAt !== undefined ? { lastNonHumanAt: data.lastNonHumanAt } : {}),
              ...(data.lastNonHumanEndMs !== undefined ? { lastNonHumanEndMs: data.lastNonHumanEndMs } : {}),
            });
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
      } else if (entry.type === "message") {
        if (entry.message.role === "user") {
          const ts = getMessageTimestampMs(entry);
          const text = extractUserText((entry.message as { content?: unknown }).content);
          if (skipNextBranchUserTurn) {
            skipNextBranchUserTurn = false;
          } else if (ts !== null && !matchTriggerFallback(text, activePatterns)) {
            presence.restoreLastHumanInteractiveAt(ts);
          }
        } else if (entry.message.role === "assistant") {
          assistantTurns += 1;
        }
      }
    }

    agentTurnCount = assistantTurns;
    const latestAssistant = findLatestAssistantTimestamp(entries);
    causality.setLastAssistantMessageTs(latestAssistant);
    // Restore lastAssistantEndMs so Turn-1 cacheWarmth is accurate across `pi --resume`!
    causality.setLastAssistantEndMs(latestAssistant);
  }

  function isReadOnlyToolCall(event: ToolCallEvent): boolean {
    if (event.toolName === "set_bearings" || event.toolName === "report_bearings_feedback") {
      return true;
    }
    if (BUILTIN_READ_ONLY_TOOLS.has(event.toolName)) return true;
    if (typeof pi.getAllTools === "function") {
      try {
        const info = pi.getAllTools().find((t) => t.name === event.toolName);
        if (info?.annotations?.readOnlyHint === true) return true;
      } catch {
        // Ignore if runtime unbound
      }
    }
    return false;
  }

  function getProvenanceAtoms(ctx: ExtensionContext | undefined): BearingsProvenanceAtoms {
    let sessionId: string | undefined;
    let sessionFile: string | undefined;
    try {
      sessionId = ctx?.sessionManager?.getSessionId?.();
      sessionFile = ctx?.sessionManager?.getSessionFile?.();
    } catch {
      sessionId = undefined;
      sessionFile = undefined;
    }
    return {
      ...(sessionId ? { sessionId } : {}),
      ...(sessionFile ? { sessionFile } : {}),
      cwd: ctx?.cwd ?? process.cwd(),
      piVersion: PI_CODING_AGENT_VERSION || "unknown",
      piBearingsVersion: BEARINGS_VERSION,
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      ...(process.argv[1] ? { harnessEntry: process.argv[1] } : {}),
    };
  }

  function buildSnapshot(params: {
    nowMs: number;
    ctx?: ExtensionContext;
    triggerSource: BearingsTriggerSource;
    triggerSender?: string;
    humanIdleMs: number | null;
    resumeGapMs: number | null;
    queuedBeforePrevEndMs: number | null;
    draftStartedBeforePrevEndMs?: number | null;
    interveningNonHumanTurns?: number;
    interveningNonHumanAgeMs?: number | null;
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
    const editorDraftLength = readEditorDraftLength(context);
    const humanPresent = presence.computeHumanPresent({
      mode: context?.mode ?? "tui",
      editorDraftLength,
      nowMs: params.nowMs,
    });

    return {
      now: params.nowMs,
      triggerSource: params.triggerSource,
      ...(params.triggerSender ? { triggerSender: params.triggerSender } : {}),
      humanPresent,
      humanIdleMs: params.humanIdleMs,
      resumeGapMs: params.resumeGapMs,
      paneAttached: tmux ? tmux.paneAttached : null,
      windowActive: tmux ? tmux.windowActive : null,
      terminalFocused: presence.getTerminalFocused(),
      lastKeystrokeAgeMs: presence.getLastKeystrokeAgeMs(params.nowMs),
      editorDraftLength,
      draftStartedBeforePrevEndMs: params.draftStartedBeforePrevEndMs ?? null,
      interveningNonHumanTurns:
        params.interveningNonHumanTurns ?? presence.getNonHumanTurnsSinceLastHuman(),
      interveningNonHumanAgeMs:
        params.interveningNonHumanAgeMs !== undefined
          ? params.interveningNonHumanAgeMs
          : presence.getInterveningNonHumanAgeMs(params.nowMs),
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
      externalContributions: store.getAllEntries(params.nowMs),
      externalSignals: Array.isArray(externalSignals) ? [...externalSignals] : externalSignals,
      capsuleAtoms: capsuleAtoms ? [...capsuleAtoms] : null,
      toolAnomalyRatio,
      provenance: getProvenanceAtoms(context),
      mode,
    };
  }

  function buildTurnEvent(snapshot: BearingsSnapshot, sessionId?: string): BearingsTurnEvent {
    return {
      protocol: BEARINGS_PROTOCOL_VERSION,
      source: "pi-bearings",
      capabilities: [...BEARINGS_CAPABILITIES],
      ...(sessionId ? { sessionId } : {}),
      triggerSource: snapshot.triggerSource,
      ...(snapshot.triggerSender ? { triggerSender: snapshot.triggerSender } : {}),
      humanPresent: snapshot.humanPresent,
      humanIdleMs: snapshot.humanIdleMs,
      paneAttached: snapshot.paneAttached,
      terminalFocused: snapshot.terminalFocused,
      lastKeystrokeAgeMs: snapshot.lastKeystrokeAgeMs,
      editorDraftLength: snapshot.editorDraftLength,
      draftStartedBeforePrevEndMs: snapshot.draftStartedBeforePrevEndMs,
      interveningNonHumanTurns: snapshot.interveningNonHumanTurns,
      interveningNonHumanAgeMs: snapshot.interveningNonHumanAgeMs,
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

  // --- Register model-agency tools (`set_bearings`, `report_bearings_feedback`) & codemode ---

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
        if (params.toolAnomalyRatio !== undefined && Number.isFinite(params.toolAnomalyRatio)) {
          toolAnomalyRatio = Math.max(0, params.toolAnomalyRatio);
          causality.setToolAnomalyRatio(toolAnomalyRatio);
        }
        if (params.cacheWarmthCues !== undefined) cacheWarmthCues = params.cacheWarmthCues;
        const ext = sanitizeExternalSignals(params.externalSignals);
        if (ext !== undefined) externalSignals = ext;
        const atoms = sanitizeCapsuleAtoms(params.capsuleAtoms);
        if (atoms !== undefined) capsuleAtoms = atoms;
        lastModelReason = params.reason;

        persistState({ lastModelReason });
        return { ok: true, state: getToolStateView() };
      },
    });

    registerReportBearingsFeedbackTool(pi, {
      submitAutonomousFeedback: async (proposalWithWindow, ctx) => {
        const { fromEntry, toEntry, ...proposal } = proposalWithWindow;
        const tierLabel = serviceTier
          ? `${serviceTier.displayLabel ?? serviceTier.requestedTier}${serviceTier.baselineTier ? ` (baseline=${serviceTier.baselineTier})` : ""}`
          : undefined;
        const branch = ctx.sessionManager.getBranch();
        const experienceWindow = buildExperienceWindow(branch, {
          ...(fromEntry !== undefined ? { fromEntry } : {}),
          ...(toEntry !== undefined ? { toEntry } : {}),
        });

        return executeFeedbackReport({
          source: "model_autonomous",
          proposal,
          harnessTelemetry: {
            piBearingsVersion: BEARINGS_VERSION,
            piVersion: PI_CODING_AGENT_VERSION || "unknown",
            provider: ctx.model?.provider ?? "unknown",
            modelId: ctx.model?.id ?? "unknown",
            ...(ctx.thinkingLevel ? { thinkingLevel: ctx.thinkingLevel } : {}),
            ...(tierLabel ? { serviceTier: tierLabel } : {}),
            triggerSource: lastTriggerSource,
            turnCount: agentTurnCount,
            ...(experienceWindow ? { experienceWindow } : {}),
          },
          allowAutonomousFeedbackReports: config.allowAutonomousFeedbackReports,
          maxPer24h: config.autonomousFeedbackMaxPer24h,
          minTurnsForAutonomousReport: config.minTurnsForAutonomousReport,
          repoSlug: config.feedbackRepo,
          ...(options.feedbackDir ? { feedbackDir: options.feedbackDir } : {}),
          ...(options.reportedLogPath ? { reportedLogPath: options.reportedLogPath } : {}),
          ...(options.agentDir ? { agentDir: options.agentDir } : {}),
          env,
          ...(options.execFileImpl ? { execFileImpl: options.execFileImpl } : {}),
          nowMs: now(),
        });
      },
    });

    registerBearingsCodemodeTools(pi, {
      now,
      getSnapshot: (ctx) => {
        const nowMs = now();
        return buildSnapshot({
          nowMs,
          ctx,
          triggerSource: lastTriggerSource,
          ...(lastTriggerSender ? { triggerSender: lastTriggerSender } : {}),
          humanIdleMs: presence.getCurrentHumanIdleMs(nowMs),
          resumeGapMs: null,
          queuedBeforePrevEndMs: lastTurnEvent?.queuedBeforePrevEndMs ?? causality.getLastQueuedOverlapMs(),
          slowTools: causality.peekRecentSlowTools(),
        });
      },
      getToolStats: () => causality.getAllToolStats(),
      getFallbackPatterns: () => activePatterns,
    });
  }

  // --- Event bus subscriptions (`protocol: 1`) ---

  pi.events?.on?.("pi:bearings:trigger", (raw: unknown) => {
    const sessionId = activeCtx?.sessionManager?.getSessionId?.();
    presence.recordTriggerClaim(raw, sessionId);
  });

  pi.events?.on?.("pi:bearings:contribute", (raw: unknown) => {
    const sessionId = activeCtx?.sessionManager?.getSessionId?.();
    store.ingest(raw, sessionId);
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
      emitHumanPresence("human_active", activeCtx, ts);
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
      queuedBeforePrevEndMs: lastTurnEvent?.queuedBeforePrevEndMs ?? causality.getLastQueuedOverlapMs(),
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

  pi.on("session_start", async (event, ctx) => {
    pi.appendEntry<BearingsLifecycleEntryData>(LIFECYCLE_ENTRY_TYPE, {
      kind: "start",
      reason: event.reason,
      ts: now(),
    });
    refreshFromSession(ctx);
    await presence.sampleTmuxAttachment(pi.exec.bind(pi), env, true);
    const sessionId = ctx.sessionManager.getSessionId();
    pi.events?.emit?.("pi:service-tier:query", {
      protocol: 1,
      source: "pi-bearings",
      requester: "pi-bearings",
      ...(sessionId ? { sessionId } : {}),
    });
    pi.events?.emit?.("pi:bearings:providers:query", {
      protocol: 1,
      requester: "pi-bearings",
      capabilities: [...BEARINGS_CAPABILITIES],
      ...(sessionId ? { sessionId } : {}),
    });
  });

  pi.on("session_tree", async (_event, ctx) => {
    refreshFromSession(ctx);
    const sessionId = ctx.sessionManager.getSessionId();
    pi.events?.emit?.("pi:bearings:providers:query", {
      protocol: 1,
      requester: "pi-bearings",
      capabilities: [...BEARINGS_CAPABILITIES],
      ...(sessionId ? { sessionId } : {}),
    });
  });

  pi.on("session_shutdown", async (event, ctx) => {
    if (ctx?.sessionManager?.getEntries?.().some((e) => e.type === "message")) {
      pi.appendEntry<BearingsLifecycleEntryData>(LIFECYCLE_ENTRY_TYPE, {
        kind: "shutdown",
        reason: event.reason,
        ts: now(),
      });
    }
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
    const msg = event.message as { role?: string; timestamp?: unknown; content?: unknown };
    const nowMs = now();

    if (msg?.role === "assistant") {
      const msgTs = typeof msg.timestamp === "number" && Number.isFinite(msg.timestamp) ? msg.timestamp : nowMs;
      causality.recordAssistantMessageEnd(msgTs, nowMs);
      if (lastTriggerSource !== "human_interactive") {
        presence.recordNonHumanCompleted(nowMs);
        persistState({
          nonHumanTurnsSinceLastHuman: presence.getNonHumanTurnsSinceLastHuman(),
          lastNonHumanAt: presence.getLastNonHumanAtMs(),
          lastNonHumanEndMs: nowMs,
        });
      }
      renderFooterStatus(ctx);
      if (ctx.hasUI && config.footerStatus) ensureFooterTimer();
    } else if (msg?.role === "user") {
      const userTs = typeof msg.timestamp === "number" && Number.isFinite(msg.timestamp) ? msg.timestamp : nowMs;
      const overlap = causality.observeUserMessage(userTs);
      if (overlap) {
        pi.appendEntry(OVERLAP_ENTRY_TYPE, overlap);
      }

      if (awaitingInitialUserMessageEnd) {
        awaitingInitialUserMessageEnd = false;
        if (overlap) {
          const snapshot = buildSnapshot({
            nowMs,
            ctx,
            triggerSource: lastTriggerSource,
            ...(lastTriggerSender ? { triggerSender: lastTriggerSender } : {}),
            humanIdleMs: presence.getCurrentHumanIdleMs(nowMs),
            resumeGapMs: null,
            queuedBeforePrevEndMs: overlap.overlapMs,
            slowTools: [],
          });
          const turnEvent = buildTurnEvent(snapshot, ctx.sessionManager.getSessionId());
          lastTurnEvent = turnEvent;
          pi.events?.emit?.("pi:bearings:turn", turnEvent);
        }
        return;
      }

      // Mid-run queued user message (steer / followUp / mid-run peer wake): resolve origin & re-emit
      // pi:bearings:turn immediately so observers (like pi-tribune) see it BEFORE the next tool_call!
      const promptText = extractUserText(msg.content);
      const {
        resolution,
        humanIdleMs,
        resumeGapMs,
        interveningNonHumanTurns,
        interveningNonHumanAgeMs,
        draftStartedAtMs,
      } = presence.resolveTurnOrigin({
        messageType: "user",
        promptText,
        mode: ctx.mode,
        nowMs,
      });
      lastTriggerSource = resolution.triggerSource;
      lastTriggerSender = resolution.triggerSender;
      if (resolution.triggerSource === "human_interactive") {
        persistState({
          lastHumanInteractiveAt: nowMs,
          nonHumanTurnsSinceLastHuman: 0,
          lastNonHumanAt: null,
          lastNonHumanEndMs: null,
        });
      } else {
        persistState({
          nonHumanTurnsSinceLastHuman: presence.getNonHumanTurnsSinceLastHuman(),
          lastNonHumanAt: presence.getLastNonHumanAtMs(),
          lastNonHumanEndMs: presence.getLastNonHumanEndMs(),
        });
      }
      const prevEnd = causality.getLastAssistantEndMs();
      const draftStartedBeforePrevEndMs =
        draftStartedAtMs !== null && prevEnd !== null && draftStartedAtMs < prevEnd
          ? prevEnd - draftStartedAtMs
          : null;
      const snapshot = buildSnapshot({
        nowMs,
        ctx,
        triggerSource: resolution.triggerSource,
        ...(resolution.triggerSender ? { triggerSender: resolution.triggerSender } : {}),
        humanIdleMs,
        resumeGapMs,
        queuedBeforePrevEndMs: overlap?.overlapMs ?? null,
        draftStartedBeforePrevEndMs,
        interveningNonHumanTurns,
        interveningNonHumanAgeMs,
        slowTools: [],
      });
      const turnEvent = buildTurnEvent(snapshot, ctx.sessionManager.getSessionId());
      lastTurnEvent = turnEvent;
      pi.events?.emit?.("pi:bearings:turn", turnEvent);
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
    agentTurnCount += 1;
    awaitingInitialUserMessageEnd = event.messageType === "user";

    await presence.sampleTmuxAttachment(pi.exec.bind(pi), env);

    const promptText =
      event.messageType === "user"
        ? event.prompt
        : extractUserText(event.message.content);

    const {
      resolution,
      humanIdleMs,
      resumeGapMs,
      interveningNonHumanTurns,
      interveningNonHumanAgeMs,
      draftStartedAtMs,
    } = presence.resolveTurnOrigin({
      messageType: event.messageType,
      promptText,
      mode: ctx.mode,
      nowMs,
    });

    lastTriggerSource = resolution.triggerSource;
    lastTriggerSender = resolution.triggerSender;

    if (resolution.triggerSource === "human_interactive") {
      persistState({
        lastHumanInteractiveAt: nowMs,
        nonHumanTurnsSinceLastHuman: 0,
        lastNonHumanAt: null,
        lastNonHumanEndMs: null,
      });
    } else {
      persistState({
        nonHumanTurnsSinceLastHuman: presence.getNonHumanTurnsSinceLastHuman(),
        lastNonHumanAt: presence.getLastNonHumanAtMs(),
        lastNonHumanEndMs: presence.getLastNonHumanEndMs(),
      });
    }

    const prevEndBeforeTurn = causality.getLastAssistantEndMs();
    const queuedBeforePrevEndMs = causality.resolveBeforeAgentStartOverlap(nowMs);
    const draftStartedBeforePrevEndMs =
      draftStartedAtMs !== null && prevEndBeforeTurn !== null && draftStartedAtMs < prevEndBeforeTurn
        ? prevEndBeforeTurn - draftStartedAtMs
        : null;
    const pendingSlowTools = causality.peekPendingSlowTools();

    const snapshot = buildSnapshot({
      nowMs,
      ctx,
      triggerSource: resolution.triggerSource,
      ...(resolution.triggerSender ? { triggerSender: resolution.triggerSender } : {}),
      humanIdleMs,
      resumeGapMs,
      queuedBeforePrevEndMs,
      draftStartedBeforePrevEndMs,
      interveningNonHumanTurns,
      interveningNonHumanAgeMs,
      slowTools: pendingSlowTools,
    });

    const sessionId = ctx.sessionManager.getSessionId();
    const turnEvent = buildTurnEvent(snapshot, sessionId);
    lastTurnEvent = turnEvent;
    pi.events?.emit?.("pi:bearings:turn", turnEvent);

    const isHeartbeat =
      lastCapsuleAtMs !== null && nowMs - lastCapsuleAtMs >= 15 * 60_000;

    if (!shouldEmitCapsule(snapshot, lastEmittedRegime, lastCapsuleAtMs, config.resumeGapThresholdMs)) {
      return undefined;
    }

    const externalSegments = store.getCapsuleSegments(externalSignals, nowMs, {
      verbose: mode === "verbose",
      heartbeat: isHeartbeat,
    });
    const capsuleText = formatBearingsCapsule(snapshot, {
      resumeGapThresholdMs: config.resumeGapThresholdMs,
      externalSegments,
    });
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
      'Situational bearings: /bearings [status | doctor | report ... | deadline <time> "<label>" | quiet | verbose | lock | unlock]',
    getArgumentCompletions: (prefix: string) => {
      const options = [
        { value: "status", label: "status — Show 1-line situational bearings" },
        { value: "doctor", label: "doctor — Show multi-line diagnostic readout" },
        { value: "report list", label: "report list — List spooled MX feature/friction reports" },
        { value: "report ", label: "report <ID> [--open | --gh] — Inspect or submit a spooled MX report" },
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
        // Non-UI / headless fallback: stdout belongs to the invoking operator (command handlers are human-only, never LLM-returned).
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
              humanContributions: store.getHumanOnlyEntries(nowMs),
              loadedConfigPaths: config.loadedPaths,
              lockModelOverrides,
              typingIndicator,
              typingBrakeMs,
              slowToolThresholdMs,
              toolAnomalyRatio,
              footerStatus: config.footerStatus,
              cacheWarmingConditioning: config.cacheWarmingConditioning,
              allowAutonomousFeedbackReports: config.allowAutonomousFeedbackReports,
              ...(lastModelReason ? { lastModelReason } : {}),
            }),
            "info",
          );
          return;
        }

        sendReply(formatBearingsStatusReport(BEARINGS_VERSION, snapshot), "info");
        return;
      }

      if (lower === "report" || lower.startsWith("report ")) {
        const rest = trimmed.slice("report".length).trim();
        const tokens = rest ? rest.split(/\s+/) : [];
        const openBrowser = tokens.includes("--open");
        const useGh = tokens.includes("--gh");
        const fileFlagIdx = tokens.indexOf("--file");
        const outFile =
          fileFlagIdx !== -1 && tokens[fileFlagIdx + 1] ? tokens[fileFlagIdx + 1] : undefined;

        const positional = tokens.filter(
          (t, i) =>
            !t.startsWith("--") && (fileFlagIdx === -1 || i !== fileFlagIdx + 1),
        );
        const sub = positional[0];

        const spoolOpts = {
          ...(options.feedbackDir ? { feedbackDir: options.feedbackDir } : {}),
          ...(options.agentDir ? { agentDir: options.agentDir } : {}),
          env,
        };

        if (!sub || sub.toLowerCase() === "list") {
          const list = listFeedbackSpool({ ...spoolOpts, limit: 15 });
          sendReply(formatSpoolList(list), "info");
          return;
        }

        const matched = findFeedbackReportById(sub, spoolOpts);
        if (!matched) {
          sendReply(
            `[pi-bearings v${BEARINGS_VERSION}] No spooled report matching "${sub}". Run /bearings report list.`,
            "warning",
          );
          return;
        }

        const written = writeFeedbackFiles(matched, {
          ...spoolOpts,
          ...(outFile ? { outputPath: outFile } : {}),
        });
        const { url, truncated } = buildFeedbackIssueUrl(matched, config.feedbackRepo);

        if (openBrowser) {
          const opened = await openIssueUrlInBrowser(url, {
            ...(options.execFileImpl ? { execFileImpl: options.execFileImpl } : {}),
          });
          if (!opened.ok) {
            sendReply(
              `[pi-bearings v${BEARINGS_VERSION}] Saved ${written.mdPath}, but browser open failed: ${opened.reason}\nURL: ${url}`,
              "warning",
            );
            return;
          }
          sendReply(
            `[pi-bearings v${BEARINGS_VERSION}] Opened GitHub form for ${matched.id}${truncated ? " (truncated URL)" : ""} · saved ${written.mdPath}`,
            "info",
          );
          return;
        }

        if (useGh) {
          const res = await submitFeedbackViaGhCli(matched, {
            repoSlug: config.feedbackRepo,
            bodyFilePath: written.mdPath,
            ...(options.execFileImpl ? { execFileImpl: options.execFileImpl } : {}),
          });
          if (!res.ok) {
            sendReply(
              `[pi-bearings v${BEARINGS_VERSION}] gh submit failed (${res.code}): ${res.reason}\nSaved at ${written.mdPath}\nPrefilled URL: ${url}`,
              "warning",
            );
            return;
          }
          sendReply(`[pi-bearings v${BEARINGS_VERSION}] Filed ${matched.id} → ${res.issueUrl}`, "info");
          return;
        }

        sendReply(
          `${formatFeedbackMarkdown(matched)}\n\nSaved: ${written.mdPath}\nPrefilled URL: ${url}`,
          "info",
        );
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
        `[pi-bearings v${BEARINGS_VERSION}] Unknown subcommand "${trimmed}". Use: status | doctor | report [list|<id>] | deadline <time> "<label>" | deadline clear | quiet | verbose | lock | unlock`,
        "warning",
      );
    },
  });
}

function MAX_TYPING_BRAKE_WAIT_REMAINING(waitedMs: number): number {
  return Math.max(0, MAX_TYPING_BRAKE_MS - waitedMs);
}
