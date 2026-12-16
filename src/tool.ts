import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { StringEnum } from "@earendil-works/pi-ai";
import { Type, type Static } from "typebox";
import { MAX_TYPING_BRAKE_MS, clampTypingBrakeMs } from "./config.ts";
import type { BearingsVerbosityMode } from "./types.ts";

export const SetBearingsParamsSchema = Type.Object({
  mode: Type.Optional(
    StringEnum(["quiet", "verbose"], {
      description:
        'Capsule frequency: "quiet" (emit only on regime transitions, slow tools, or 15m heartbeats) or "verbose" (emit on every turn).',
    }),
  ),
  typingIndicator: Type.Optional(
    Type.Boolean({
      description:
        "When true, append a non-blocking [bearings-typing: ...] notice to tool results whenever the user is actively typing a draft in the editor.",
    }),
  ),
  typingBrakeMs: Type.Optional(
    Type.Number({
      minimum: 0,
      maximum: MAX_TYPING_BRAKE_MS,
      description:
        "Settle window in ms (0-4000) to hold mutating tool calls while the user is actively typing in the editor. 0 disables.",
    }),
  ),
  slowToolThresholdMs: Type.Optional(
    Type.Number({
      minimum: 0,
      description:
        "Minimum tool wall-clock duration in ms surfaced in slow_tools= telemetry. 0 disables.",
    }),
  ),
  cacheWarmthCues: Type.Optional(
    Type.Boolean({
      description:
        "When true, surface cache=cold crossings inside [bearings: ...] capsules when the model declares promptCache.short.",
    }),
  ),
  reason: Type.String({
    minLength: 1,
    description: "Short rationale explaining why these situational settings fit the current task/role.",
  }),
});

export type SetBearingsInput = Static<typeof SetBearingsParamsSchema>;

export interface SetBearingsStateView {
  mode: BearingsVerbosityMode;
  typingIndicator: boolean;
  typingBrakeMs: number;
  slowToolThresholdMs: number;
  cacheWarmthCues: boolean;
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
      "Tune situational-awareness bearings parameters for your current task, role, and context. " +
      'Use mode="verbose" for tight interactive sprints or mode="quiet" for low-noise background work; ' +
      "enable typingIndicator=true when you want non-blocking awareness that the user is mid-draft in the editor; " +
      "set typingBrakeMs (>0, max 4000ms) only during high-stakes live pairing where mutating tools should yield while the human types; " +
      "adjust slowToolThresholdMs or cacheWarmthCues to match your sensitivity to tool latency and cache expiry.",
    promptSnippet:
      "Tune situational bearings (capsule verbosity, non-blocking typingIndicator, optional typingBrakeMs, slowToolThresholdMs, cacheWarmthCues) unless locked by the human.",
    promptGuidelines: [
      "Keep typingBrakeMs at 0 during autonomous or batch runs; enable typingIndicator=true or a small typingBrakeMs only when collaborating live with a human at the keyboard.",
      "Do not retry set_bearings if the human locked overrides (/bearings lock).",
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
