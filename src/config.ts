import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import {
  BEARINGS_ATOM_IDS,
  type BearingsAtomId,
  type BearingsNonHumanTriggerSource,
  type BearingsVerbosityMode,
  type TriggerFallbackPattern,
} from "./types.ts";

export const MAX_TYPING_BRAKE_MS = 4_000;
export const DEFAULT_FEEDBACK_REPO = "lumbroso-commons/pi-bearings";

export interface BearingsTriggerPatternConfig {
  pattern: string;
  flags?: string;
  kind: BearingsNonHumanTriggerSource;
}

export interface BearingsConfig {
  mode: BearingsVerbosityMode;
  footerStatus: boolean;
  cacheWarmingConditioning: boolean;
  cacheWarmthCues: boolean;
  typingIndicator: boolean;
  typingBrakeMs: number;
  lockModelOverrides: boolean;
  slowToolThresholdMs: number;
  toolAnomalyRatio: number;
  externalSignals: boolean | string[];
  capsuleAtoms: BearingsAtomId[] | null;
  resumeGapThresholdMs: number;
  awayStopUnfocusedMs: number;
  awayStopIdleMs: number;
  presenceEventCooldownMs: number;
  allowAutonomousFeedbackReports: boolean;
  autonomousFeedbackMaxPer24h: number;
  minTurnsForAutonomousReport: number;
  feedbackRepo: string;
  triggerPatterns: TriggerFallbackPattern[];
  loadedPaths: string[];
}

export interface PartialBearingsConfig {
  mode?: BearingsVerbosityMode;
  footerStatus?: boolean;
  cacheWarmingConditioning?: boolean;
  cacheWarmthCues?: boolean;
  typingIndicator?: boolean;
  typingBrakeMs?: number;
  lockModelOverrides?: boolean;
  slowToolThresholdMs?: number;
  toolAnomalyRatio?: number;
  externalSignals?: boolean | string[];
  capsuleAtoms?: BearingsAtomId[] | null;
  resumeGapThresholdMs?: number;
  awayStopUnfocusedMs?: number;
  awayStopIdleMs?: number;
  presenceEventCooldownMs?: number;
  allowAutonomousFeedbackReports?: boolean;
  autonomousFeedbackMaxPer24h?: number;
  minTurnsForAutonomousReport?: number;
  feedbackRepo?: string;
  triggerPatterns?: BearingsTriggerPatternConfig[];
}

export const DEFAULT_BEARINGS_CONFIG: BearingsConfig = {
  mode: "quiet",
  footerStatus: true,
  cacheWarmingConditioning: true,
  cacheWarmthCues: true,
  typingIndicator: false,
  typingBrakeMs: 0,
  lockModelOverrides: false,
  slowToolThresholdMs: 2_000,
  toolAnomalyRatio: 0,
  externalSignals: ["pi-gear"],
  capsuleAtoms: null,
  resumeGapThresholdMs: 15 * 60_000,
  awayStopUnfocusedMs: 5 * 60_000,
  awayStopIdleMs: 15 * 60_000,
  presenceEventCooldownMs: 60_000,
  allowAutonomousFeedbackReports: false,
  autonomousFeedbackMaxPer24h: 2,
  minTurnsForAutonomousReport: 3,
  feedbackRepo: DEFAULT_FEEDBACK_REPO,
  triggerPatterns: [],
  loadedPaths: [],
};

const VALID_NON_HUMAN_KINDS = new Set<BearingsNonHumanTriggerSource>([
  "peer_wake",
  "async_callback",
  "rpc_or_cron",
  "headless_print",
]);

const VALID_ATOM_ID_SET = new Set<string>(BEARINGS_ATOM_IDS);

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function compileTriggerPatterns(raw: unknown): TriggerFallbackPattern[] {
  if (!Array.isArray(raw)) return [];
  const compiled: TriggerFallbackPattern[] = [];
  for (const item of raw) {
    if (!isRecord(item)) continue;
    if (typeof item.pattern !== "string" || !item.pattern) continue;
    if (
      typeof item.kind !== "string" ||
      !VALID_NON_HUMAN_KINDS.has(item.kind as BearingsNonHumanTriggerSource)
    ) {
      continue;
    }
    const flags = typeof item.flags === "string" ? item.flags : "i";
    try {
      compiled.push({
        pattern: new RegExp(item.pattern, flags),
        kind: item.kind as BearingsNonHumanTriggerSource,
      });
    } catch {
      // Ignore invalid user-supplied regex rather than breaking extension startup
    }
  }
  return compiled;
}

function readJsonFile(filePath: string): Record<string, unknown> | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, "utf-8");
    const parsed: unknown = JSON.parse(raw);
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

export function clampTypingBrakeMs(raw: number): number {
  if (!Number.isFinite(raw) || raw <= 0) return 0;
  return Math.min(MAX_TYPING_BRAKE_MS, Math.round(raw));
}

export function sanitizeCapsuleAtoms(raw: unknown): BearingsAtomId[] | null | undefined {
  if (raw === null) return null;
  if (!Array.isArray(raw)) return undefined;
  const out: BearingsAtomId[] = [];
  const seen = new Set<BearingsAtomId>();
  for (const item of raw) {
    if (typeof item !== "string" || !VALID_ATOM_ID_SET.has(item)) continue;
    const atom = item as BearingsAtomId;
    if (!seen.has(atom)) {
      seen.add(atom);
      out.push(atom);
    }
  }
  return out;
}

export function sanitizeExternalSignals(raw: unknown): boolean | string[] | undefined {
  if (typeof raw === "boolean") return raw;
  if (!Array.isArray(raw)) return undefined;
  const out: string[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const trimmed = item.trim();
    if (!trimmed || seen.has(trimmed)) continue;
    seen.add(trimmed);
    out.push(trimmed);
  }
  return out;
}

function applyLayer(target: BearingsConfig, layer: Record<string, unknown>): void {
  if (layer.mode === "quiet" || layer.mode === "verbose") {
    target.mode = layer.mode;
  }
  if (typeof layer.footerStatus === "boolean") {
    target.footerStatus = layer.footerStatus;
  }
  if (typeof layer.cacheWarmingConditioning === "boolean") {
    target.cacheWarmingConditioning = layer.cacheWarmingConditioning;
  }
  if (typeof layer.cacheWarmthCues === "boolean") {
    target.cacheWarmthCues = layer.cacheWarmthCues;
  }
  if (typeof layer.typingIndicator === "boolean") {
    target.typingIndicator = layer.typingIndicator;
  }
  if (typeof layer.typingBrakeMs === "number" && Number.isFinite(layer.typingBrakeMs)) {
    target.typingBrakeMs = clampTypingBrakeMs(layer.typingBrakeMs);
  }
  if (typeof layer.lockModelOverrides === "boolean") {
    target.lockModelOverrides = layer.lockModelOverrides;
  }
  if (
    typeof layer.slowToolThresholdMs === "number" &&
    Number.isFinite(layer.slowToolThresholdMs) &&
    layer.slowToolThresholdMs >= 0
  ) {
    target.slowToolThresholdMs = layer.slowToolThresholdMs;
  }
  if (
    typeof layer.toolAnomalyRatio === "number" &&
    Number.isFinite(layer.toolAnomalyRatio) &&
    layer.toolAnomalyRatio >= 0
  ) {
    target.toolAnomalyRatio = layer.toolAnomalyRatio;
  }
  const ext = sanitizeExternalSignals(layer.externalSignals);
  if (ext !== undefined) {
    target.externalSignals = ext;
  }
  const atoms = sanitizeCapsuleAtoms(layer.capsuleAtoms);
  if (atoms !== undefined) {
    target.capsuleAtoms = atoms;
  }
  if (
    typeof layer.resumeGapThresholdMs === "number" &&
    Number.isFinite(layer.resumeGapThresholdMs) &&
    layer.resumeGapThresholdMs >= 0
  ) {
    target.resumeGapThresholdMs = layer.resumeGapThresholdMs;
  }
  if (
    typeof layer.awayStopUnfocusedMs === "number" &&
    Number.isFinite(layer.awayStopUnfocusedMs) &&
    layer.awayStopUnfocusedMs >= 0
  ) {
    target.awayStopUnfocusedMs = layer.awayStopUnfocusedMs;
  }
  if (
    typeof layer.awayStopIdleMs === "number" &&
    Number.isFinite(layer.awayStopIdleMs) &&
    layer.awayStopIdleMs >= 0
  ) {
    target.awayStopIdleMs = layer.awayStopIdleMs;
  }
  if (
    typeof layer.presenceEventCooldownMs === "number" &&
    Number.isFinite(layer.presenceEventCooldownMs) &&
    layer.presenceEventCooldownMs >= 0
  ) {
    target.presenceEventCooldownMs = layer.presenceEventCooldownMs;
  }
  if (typeof layer.allowAutonomousFeedbackReports === "boolean") {
    target.allowAutonomousFeedbackReports = layer.allowAutonomousFeedbackReports;
  }
  if (
    typeof layer.autonomousFeedbackMaxPer24h === "number" &&
    Number.isFinite(layer.autonomousFeedbackMaxPer24h) &&
    layer.autonomousFeedbackMaxPer24h >= 0
  ) {
    target.autonomousFeedbackMaxPer24h = Math.floor(layer.autonomousFeedbackMaxPer24h);
  }
  if (
    typeof layer.minTurnsForAutonomousReport === "number" &&
    Number.isFinite(layer.minTurnsForAutonomousReport) &&
    layer.minTurnsForAutonomousReport >= 0
  ) {
    target.minTurnsForAutonomousReport = Math.floor(layer.minTurnsForAutonomousReport);
  }
  if (typeof layer.feedbackRepo === "string" && /^[^/\s]+\/[^/\s]+$/.test(layer.feedbackRepo.trim())) {
    target.feedbackRepo = layer.feedbackRepo.trim();
  }
  const extraPatterns = compileTriggerPatterns(layer.triggerPatterns);
  if (extraPatterns.length > 0) {
    target.triggerPatterns = [...extraPatterns, ...target.triggerPatterns];
  }
}

/**
 * Load optional bearings configuration from:
 *   1. `$PI_CODING_AGENT_DIR/bearings.json` (or `~/.pi/agent/bearings.json`)
 *   2. `<cwd>/.pi/bearings.json` (project-local overrides)
 * Never throws on missing or malformed files.
 */
export function loadBearingsConfig(options: {
  cwd?: string;
  agentDir?: string;
  env?: Record<string, string | undefined>;
} = {}): BearingsConfig {
  const env = options.env ?? process.env;
  const config: BearingsConfig = {
    ...DEFAULT_BEARINGS_CONFIG,
    externalSignals: Array.isArray(DEFAULT_BEARINGS_CONFIG.externalSignals)
      ? [...DEFAULT_BEARINGS_CONFIG.externalSignals]
      : DEFAULT_BEARINGS_CONFIG.externalSignals,
    triggerPatterns: [],
    loadedPaths: [],
  };

  const agentDir =
    options.agentDir ??
    env.PI_CODING_AGENT_DIR ??
    path.join(os.homedir(), ".pi", "agent");

  const globalPath = path.join(agentDir, "bearings.json");
  const globalLayer = readJsonFile(globalPath);
  if (globalLayer) {
    applyLayer(config, globalLayer);
    config.loadedPaths.push(globalPath);
  }

  if (options.cwd) {
    const projectPath = path.join(options.cwd, ".pi", "bearings.json");
    const projectLayer = readJsonFile(projectPath);
    if (projectLayer) {
      applyLayer(config, projectLayer);
      config.loadedPaths.push(projectPath);
    }
  }

  return config;
}
