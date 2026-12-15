import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import type {
  BearingsNonHumanTriggerSource,
  BearingsVerbosityMode,
  TriggerFallbackPattern,
} from "./types.ts";

export interface BearingsTriggerPatternConfig {
  pattern: string;
  flags?: string;
  kind: BearingsNonHumanTriggerSource;
}

export interface BearingsConfig {
  mode: BearingsVerbosityMode;
  footerStatus: boolean;
  cacheWarmingConditioning: boolean;
  slowToolThresholdMs: number;
  resumeGapThresholdMs: number;
  awayStopUnfocusedMs: number;
  awayStopIdleMs: number;
  triggerPatterns: TriggerFallbackPattern[];
}

export interface PartialBearingsConfig {
  mode?: BearingsVerbosityMode;
  footerStatus?: boolean;
  cacheWarmingConditioning?: boolean;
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
  slowToolThresholdMs: 2_000,
  resumeGapThresholdMs: 15 * 60_000,
  awayStopUnfocusedMs: 5 * 60_000,
  awayStopIdleMs: 15 * 60_000,
  triggerPatterns: [],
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
    if (typeof item.kind !== "string" || !VALID_NON_HUMAN_KINDS.has(item.kind as BearingsNonHumanTriggerSource)) {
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
  if (typeof layer.slowToolThresholdMs === "number" && Number.isFinite(layer.slowToolThresholdMs) && layer.slowToolThresholdMs >= 0) {
    target.slowToolThresholdMs = layer.slowToolThresholdMs;
  }
  if (typeof layer.resumeGapThresholdMs === "number" && Number.isFinite(layer.resumeGapThresholdMs) && layer.resumeGapThresholdMs >= 0) {
    target.resumeGapThresholdMs = layer.resumeGapThresholdMs;
  }
  if (typeof layer.awayStopUnfocusedMs === "number" && Number.isFinite(layer.awayStopUnfocusedMs) && layer.awayStopUnfocusedMs >= 0) {
    target.awayStopUnfocusedMs = layer.awayStopUnfocusedMs;
  }
  if (typeof layer.awayStopIdleMs === "number" && Number.isFinite(layer.awayStopIdleMs) && layer.awayStopIdleMs >= 0) {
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
  };

  const agentDir =
    options.agentDir ??
    env.PI_CODING_AGENT_DIR ??
    path.join(os.homedir(), ".pi", "agent");

  const globalLayer = readJsonFile(path.join(agentDir, "bearings.json"));
  if (globalLayer) {
    applyLayer(config, globalLayer);
  }

  if (options.cwd) {
    const projectLayer = readJsonFile(path.join(options.cwd, ".pi", "bearings.json"));
    if (projectLayer) {
      applyLayer(config, projectLayer);
    }
  }

  return config;
}
