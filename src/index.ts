import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

export const BEARINGS_PROTOCOL_VERSION = 1 as const;

export type BearingsTriggerSource =
  | "human_interactive"
  | "peer_wake"
  | "async_callback"
  | "rpc_or_cron"
  | "headless_print";

export interface BearingsTurnEvent {
  protocol: 1;
  source: "pi-bearings";
  sessionId?: string;
  triggerSource: BearingsTriggerSource;
  triggerSender?: string;
  humanIdleMs: number | null;
  paneAttached: boolean | null;
  terminalFocused: boolean | null;
  queuedBeforePrevEndMs: number | null;
  timestamp: number;
}

export default function piBearingsExtension(pi: ExtensionAPI): void {
  pi.registerCommand("bearings", {
    description: "Situational bearings: /bearings [status | deadline <time> \"<label>\" | quiet | verbose]",
    handler: async (_args, ctx) => {
      const msg = "[pi-bearings v0.1.0] The transcript is timeless. The turn never is.";
      if (ctx.hasUI) ctx.ui.notify(msg, "info");
      else console.log(msg);
    },
  });
}
