import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type {
  BearingsNonHumanTriggerSource,
  BearingsVerbosityMode,
  TriggerFallbackPattern,
} from "./types.ts";

export const MAX_TYPING_BRAKE_MS = 4_000;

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
  resumeGapThresholdMs: number;
  awayStopUnfocusedMs: number;
  awayStopIdleMs: number;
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
  resumeGapThresholdMs?: number;
  awayStopUnfocusedMs?: number;
  awayStopIdleMs?: number;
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
  resumeGapThresholdMs: 15 * 60_000,
  awayStopUnfocusedMs: 5 * 60_000,
  awayStopIdleMs: 15 * 60_000,
  triggerPatterns: [],
  loadedPaths: [],
};

const VALID_NON_HUMAN_KINDS = new Set<BearingsNonHumanTriggerSource>([
  "peer_wake",
  "async_callback",
  "rpc_or_cron",
  "headless_print",
]);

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
