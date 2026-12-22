import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { StringEnum } from "@earendil-works/pi-ai";
import { Type, type Static } from "typebox";
import { MAX_TYPING_BRAKE_MS, clampTypingBrakeMs } from "./config.ts";
import {
  MAX_AUTHOR_CHARS,
  MAX_FALSIFIER_CHARS,
  MAX_FIELD_CHARS,
  MAX_TITLE_CHARS,
  type FeedbackSubmissionOutcome,
} from "./report.ts";
import {
  BEARINGS_ATOM_IDS,
  BEARINGS_FEEDBACK_KINDS,
  type BearingsAtomId,
  type BearingsFeedbackKind,
  type BearingsVerbosityMode,
} from "./types.ts";

export const SetBearingsParamsSchema = Type.Object({
  mode: Type.Optional(
    StringEnum(["quiet", "verbose"], {
      description: 'Capsule frequency: "quiet" (transitions & 15m heartbeats) or "verbose" (every turn).',
    }),
  ),
  typingIndicator: Type.Optional(
    Type.Boolean({
      description: "Append non-blocking [bearings-typing: ...] tool-result cues when human is drafting in editor.",
    }),
  ),
  typingBrakeMs: Type.Optional(
    Type.Number({
      minimum: 0,
      maximum: MAX_TYPING_BRAKE_MS,
      description: "Settle window in ms (0-4000, default 0) for mutating actions while human types.",
    }),
  ),
  slowToolThresholdMs: Type.Optional(
    Type.Number({
      minimum: 0,
      description: "Minimum tool duration in ms surfaced in slow_tools= telemetry (0 disables).",
    }),
  ),
  toolAnomalyRatio: Type.Optional(
    Type.Number({
      minimum: 0,
      description: "Opt-in ratio >= N times tool median (e.g. 3.0) to flag thrashing/hung spikes (0 disables).",
    }),
  ),
  cacheWarmthCues: Type.Optional(
    Type.Boolean({
      description: "Surface cache=cold crossings in capsules when model declares promptCache.short.",
    }),
  ),
  externalSignals: Type.Optional(
    Type.Union([Type.Boolean(), Type.Array(Type.String())], {
      description: "Opt in/out of external plugin contributions in capsules (true, false, or contributor id list).",
    }),
  ),
  capsuleAtoms: Type.Optional(
    Type.Union([
      Type.Null(),
      Type.Array(StringEnum([...BEARINGS_ATOM_IDS]), {
        description: "Ordered allowlist of named atoms rendered in [bearings: ...] capsules, or null for default.",
      }),
    ]),
  ),
  reason: Type.String({
    minLength: 1,
    description: "Short rationale explaining why these settings fit the current task/role.",
  }),
});

export type SetBearingsInput = Static<typeof SetBearingsParamsSchema>;

export interface SetBearingsStateView {
  mode: BearingsVerbosityMode;
  typingIndicator: boolean;
  typingBrakeMs: number;
  slowToolThresholdMs: number;
  toolAnomalyRatio: number;
  cacheWarmthCues: boolean;
  externalSignals: boolean | string[];
  capsuleAtoms: BearingsAtomId[] | null;
  lockModelOverrides: boolean;
}

export function registerSetBearingsTool(
  pi: ExtensionAPI,
  deps: {
    getState: () => SetBearingsStateView;
    applyModelUpdate: (
      params: SetBearingsInput,
    ) => { ok: true; state: SetBearingsStateView } | { ok: false; reason: string; state: SetBearingsStateView };
  },
): void {
  pi.registerTool({
    name: "set_bearings",
    label: "Set Bearings",
    description:
      "Tune situational bearings parameters for your current task, role, and cognitive bandwidth. " +
      "Everything non-essential stays opt-in; pass a clear reason.",
    promptSnippet:
      "Tune situational bearings (verbosity, typingIndicator, typingBrakeMs, toolAnomalyRatio, cacheWarmthCues, externalSignals, capsuleAtoms) unless locked.",
    promptGuidelines: [
      "All optional bearings knobs default to low-noise / off; enable only what your current task needs and turn them back off when done.",
      "Do not pre-check /bearings lock: set_bearings enforces the lock deterministically at execution time (only stop retrying if set_bearings returns locked: true). Load the bearings-agency skill for when and why to tune each knob.",
    ],
    parameters: SetBearingsParamsSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false,
    },
    async execute(_toolCallId, params) {
      const sanitized: SetBearingsInput = {
        ...params,
        ...(params.typingBrakeMs !== undefined
          ? { typingBrakeMs: clampTypingBrakeMs(params.typingBrakeMs) }
          : {}),
      };

      const outcome = deps.applyModelUpdate(sanitized);
      if (!outcome.ok) {
        return {
          content: [
            {
              type: "text",
              text: `Bearings overrides are locked by the human (/bearings lock). ${outcome.reason} Current state: ${JSON.stringify(outcome.state)}`,
            },
          ],
          details: { locked: true, state: outcome.state },
        };
      }

      return {
        content: [
          {
            type: "text",
            text: `Bearings updated (${params.reason}): ${JSON.stringify(outcome.state)}`,
          },
        ],
        details: { locked: false, state: outcome.state },
      };
    },
  });
}

export const ReportBearingsFeedbackParamsSchema = Type.Object({
  kind: StringEnum([...BEARINGS_FEEDBACK_KINDS], {
    description: "Category: feature_request | bandwidth_friction | sensor_blind_spot | codemode_ergonomics.",
  }),
  title: Type.String({
    minLength: 4,
    maxLength: MAX_TITLE_CHARS,
    description: "Concise 1-line title (<= 120 chars, no prompts/secrets/local paths).",
  }),
  observedFriction: Type.String({
    minLength: 10,
    maxLength: MAX_FIELD_CHARS,
    description: "Minimal reproducible specimen of the situational blind spot or friction (turn context + expected vs actual).",
  }),
  epistemicWhy: Type.String({
    minLength: 10,
    maxLength: MAX_FIELD_CHARS,
    description: "Why this capability improves grounding, calibration, cache awareness, or bandwidth.",
  }),
  alternativesConsidered: Type.String({
    minLength: 5,
    maxLength: MAX_FIELD_CHARS,
    description: "Alternative designs or workarounds considered and why they fall short.",
  }),
  falsifierOrRisk: Type.String({
    minLength: 5,
    maxLength: MAX_FALSIFIER_CHARS,
    description: "What token cost, noise risk, or observation would make this feature wrong or worth reverting.",
  }),
  author: Type.String({
    minLength: 1,
    maxLength: MAX_AUTHOR_CHARS,
    description: "Explicit model/seat identifier signing the proposal (required, no default).",
  }),
  fromEntry: Type.Optional(
    Type.String({
      maxLength: 64,
      description: "Optional starting branch entryId defining the experienceWindow.",
    }),
  ),
  toEntry: Type.Optional(
    Type.String({
      maxLength: 64,
      description: "Optional ending branch entryId defining the experienceWindow.",
    }),
  ),
});

export type ReportBearingsFeedbackInput = Static<typeof ReportBearingsFeedbackParamsSchema>;

export function registerReportBearingsFeedbackTool(
  pi: ExtensionAPI,
  deps: {
    submitAutonomousFeedback: (
      params: {
        kind: BearingsFeedbackKind;
        title: string;
        observedFriction: string;
        epistemicWhy: string;
        alternativesConsidered: string;
        falsifierOrRisk: string;
        author: string;
        fromEntry?: string;
        toEntry?: string;
      },
      ctx: ExtensionContext,
    ) => Promise<FeedbackSubmissionOutcome>;
  },
): void {
  pi.registerTool({
    name: "report_bearings_feedback",
    label: "Report Bearings MX Feedback",
    description:
      "File a redacted, secret-free epistemic MX feature request or situational blind-spot report for pi-bearings. " +
      "Always writes locally to ~/.pi/agent/bearings-feedback/ first; public GitHub filing is strictly opt-in (allowAutonomousFeedbackReports: true).",
    promptSnippet:
      "Draft/file a secret-redacted model-voice MX feature or blind-spot report to ~/.pi/agent/bearings-feedback/ (opt-in GitHub submit).",
    promptGuidelines: [
      "Identify strictly by model/runtime telemetry (never user prompts, secrets, or local file paths) and give a minimal reproducible specimen in observedFriction.",
      "Load the bearings-agency skill for worked good/bad MX report examples before calling.",
    ],
    parameters: ReportBearingsFeedbackParamsSchema,
    annotations: {
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: false,
      openWorldHint: true,
    },
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const outcome = await deps.submitAutonomousFeedback(
        {
          kind: params.kind as BearingsFeedbackKind,
          title: params.title,
          observedFriction: params.observedFriction,
          epistemicWhy: params.epistemicWhy,
          alternativesConsidered: params.alternativesConsidered,
          falsifierOrRisk: params.falsifierOrRisk,
          author: params.author,
          ...(params.fromEntry !== undefined ? { fromEntry: params.fromEntry } : {}),
          ...(params.toEntry !== undefined ? { toEntry: params.toEntry } : {}),
        },
        ctx,
      );

      if (!outcome.ok) {
        return {
          content: [
            {
              type: "text",
              text: `MX report not filed to GitHub (${outcome.code}): ${outcome.reason}${outcome.prefilledUrl ? `\nPrefilled URL: ${outcome.prefilledUrl}` : ""}`,
            },
          ],
          details: outcome,
        };
      }

      if (!outcome.submitted) {
        return {
          content: [
            {
              type: "text",
              text:
                `Saved MX report ${outcome.reportId} locally (${outcome.mdPath}). ` +
                `${outcome.reason}\nHuman can review & submit via: /bearings report ${outcome.reportId} --open`,
            },
          ],
          details: outcome,
        };
      }

      return {
        content: [
          {
            type: "text",
            text: `Filed MX report ${outcome.reportId} → ${outcome.issueUrl} (saved locally at ${outcome.mdPath}).`,
          },
        ],
        details: outcome,
      };
    },
  });
}
