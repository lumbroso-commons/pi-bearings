import type { ExtensionAPI, ExtensionContext, ToolNamespace } from "@earendil-works/pi-coding-agent";
import { Type, type Static } from "typebox";
import { buildBranchTimelog, executeTimeCalcBatch, type TimeCalcOp } from "./timelog.ts";
import type {
  BearingsSnapshot,
  ToolLatencyStats,
  TriggerFallbackPattern,
} from "./types.ts";

export const BEARINGS_CODEMODE_NAMESPACE: ToolNamespace = {
  name: "bearings",
  aliases: ["bearing", "time"],
  description:
    "Bulk temporal math (timestamps, deltas, timezones, deadlines), session turn timelog, and full situational bearings telemetry.",
  instructions:
    "Use tools.bearings_time_calc({ ops }) for batch date/timezone/delta math; " +
    "tools.bearings_timelog({ role?, turnStart?, turnEnd?, limit?, includePreview? }) to inspect turn timestamps & durations; " +
    "tools.bearings_telemetry() to read provenance atoms, tool latency percentiles, and contributed plugin state.",
};

const TimeCalcOpSchema = Type.Object(
  {
    op: Type.String({
      description:
        'Operation: "now" | "parse" | "delta" | "add" | "format_duration" | "convert_tz" | "window_check" | "deadline_status".',
    }),
    input: Type.Optional(Type.Union([Type.String(), Type.Number()])),
    from: Type.Optional(Type.Union([Type.String(), Type.Number()])),
    to: Type.Optional(Type.Union([Type.String(), Type.Number()])),
    base: Type.Optional(Type.Union([Type.String(), Type.Number()])),
    offsetMs: Type.Optional(Type.Number()),
    duration: Type.Optional(Type.String()),
    ms: Type.Optional(Type.Number()),
    timestamp: Type.Optional(Type.Union([Type.String(), Type.Number()])),
    timeZone: Type.Optional(Type.String()),
    startHHMM: Type.Optional(Type.String()),
    endHHMM: Type.Optional(Type.String()),
    target: Type.Optional(Type.Union([Type.String(), Type.Number()])),
    now: Type.Optional(Type.Union([Type.String(), Type.Number()])),
  },
  { additionalProperties: true },
);

export const TimeCalcParamsSchema = Type.Object({
  ops: Type.Array(TimeCalcOpSchema, {
    minItems: 1,
    maxItems: 100,
    description: "Batch of temporal math operations to execute deterministically.",
  }),
});

export const TimeCalcOutputSchema = Type.Object({
  nowMs: Type.Number(),
  results: Type.Array(Type.Record(Type.String(), Type.Unknown())),
});

export const TimelogParamsSchema = Type.Object({
  role: Type.Optional(
    Type.Union([
      Type.Literal("user"),
      Type.Literal("assistant"),
      Type.Literal("toolResult"),
      Type.Literal("custom"),
      Type.Literal("compaction"),
      Type.Literal("gap"),
    ]),
  ),
  turnStart: Type.Optional(Type.Number({ minimum: 1 })),
  turnEnd: Type.Optional(Type.Number({ minimum: 1 })),
  limit: Type.Optional(Type.Number({ minimum: 1, maximum: 500 })),
  gapThresholdMs: Type.Optional(
    Type.Number({
      minimum: 0,
      description: "Minimum ms between entries to emit a typed gap block (default 300000 = 5m; 0 disables).",
    }),
  ),
  includePreview: Type.Optional(
    Type.Boolean({ description: "Include compact 120-char text preview per entry (default false)." }),
  ),
});

export const TimelogOutputSchema = Type.Object({
  totalEntries: Type.Number(),
  sessionStartMs: Type.Union([Type.Number(), Type.Null()]),
  latestMs: Type.Union([Type.Number(), Type.Null()]),
  totalDurationMs: Type.Number(),
  entries: Type.Array(Type.Record(Type.String(), Type.Unknown())),
});

export const TelemetryParamsSchema = Type.Object({});

export const TelemetryOutputSchema = Type.Object({
  snapshot: Type.Record(Type.String(), Type.Unknown()),
  toolStats: Type.Array(Type.Record(Type.String(), Type.Unknown())),
  externalStore: Type.Array(Type.Record(Type.String(), Type.Unknown())),
});

export function registerBearingsCodemodeTools(
  pi: ExtensionAPI,
  deps: {
    now: () => number;
    getSnapshot: (ctx: ExtensionContext) => BearingsSnapshot;
    getToolStats: () => ToolLatencyStats[];
    getFallbackPatterns: () => readonly TriggerFallbackPattern[];
  },
): void {
  pi.registerTool({
    name: "bearings_time_calc",
    label: "Bearings Time Calculator",
    description: "Execute deterministic batch temporal math (now, parse, delta, add, format_duration, convert_tz, window_check, deadline_status).",
    exposure: "codemode",
    namespace: BEARINGS_CODEMODE_NAMESPACE,
    parameters: TimeCalcParamsSchema,
    outputSchema: TimeCalcOutputSchema,
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    async execute(_toolCallId, params: Static<typeof TimeCalcParamsSchema>) {
      const nowMs = deps.now();
      const results = executeTimeCalcBatch(params.ops as TimeCalcOp[], nowMs);
      const structured = { nowMs, results };
      return {
        content: [{ type: "text", text: JSON.stringify(structured) }],
        structuredContent: structured as never,
        details: structured,
      };
    },
  });

  pi.registerTool({
    name: "bearings_timelog",
    label: "Bearings Session Timelog",
    description: "Inspect session branch entries as chronological time blocks (turnIndex, role, triggerSource, timestampMs, gapFromPrevMs, durationMs, toolNames).",
    exposure: "codemode",
    namespace: BEARINGS_CODEMODE_NAMESPACE,
    parameters: TimelogParamsSchema,
    outputSchema: TimelogOutputSchema,
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    async execute(_toolCallId, params: Static<typeof TimelogParamsSchema>, _signal, _onUpdate, ctx) {
      const branch = ctx.sessionManager.getBranch();
      const log = buildBranchTimelog(branch, {
        ...(params.role !== undefined ? { role: params.role } : {}),
        ...(params.turnStart !== undefined ? { turnStart: params.turnStart } : {}),
        ...(params.turnEnd !== undefined ? { turnEnd: params.turnEnd } : {}),
        ...(params.limit !== undefined ? { limit: params.limit } : {}),
        ...(params.gapThresholdMs !== undefined ? { gapThresholdMs: params.gapThresholdMs } : {}),
        ...(params.includePreview !== undefined ? { includePreview: params.includePreview } : {}),
        fallbackPatterns: deps.getFallbackPatterns(),
      });
      return {
        content: [{ type: "text", text: JSON.stringify(log) }],
        structuredContent: log as never,
        details: log,
      };
    },
  });

  pi.registerTool({
    name: "bearings_telemetry",
    label: "Bearings Telemetry Store",
    description: "Read current BearingsSnapshot, provenance atoms (sessionId, sessionFile, piVersion), rolling per-tool latency stats, and Bearings Information Store contributions.",
    exposure: "codemode",
    namespace: BEARINGS_CODEMODE_NAMESPACE,
    parameters: TelemetryParamsSchema,
    outputSchema: TelemetryOutputSchema,
    annotations: {
      readOnlyHint: true,
      idempotentHint: true,
      openWorldHint: false,
    },
    async execute(_toolCallId, _params, _signal, _onUpdate, ctx) {
      const snapshot = deps.getSnapshot(ctx);
      const toolStats = deps.getToolStats();
      const structured = {
        snapshot,
        toolStats,
        externalStore: snapshot.externalContributions,
      };
      return {
        content: [{ type: "text", text: JSON.stringify(structured) }],
        structuredContent: structured as never,
        details: structured,
      };
    },
  });
}
