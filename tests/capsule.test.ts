import { describe, expect, it } from "vitest";
import {
  computeCapsuleRegimeKey,
  formatBearingsCapsule,
  formatBearingsStatusReport,
  shouldEmitCapsule,
} from "../src/capsule.ts";
import { computeCalendarRhythm } from "../src/deadlines.ts";
import type { BearingsSnapshot } from "../src/types.ts";

function makeSnapshot(overrides: Partial<BearingsSnapshot> = {}): BearingsSnapshot {
  const now = overrides.now ?? new Date(2026, 11, 15, 13, 15, 0).getTime();
  return {
    now,
    triggerSource: "human_interactive",
    humanIdleMs: 0,
    resumeGapMs: null,
    paneAttached: true,
    windowActive: true,
    terminalFocused: true,
    lastKeystrokeAgeMs: 2_000,
    queuedBeforePrevEndMs: null,
    lastAssistantEndMs: null,
    lastAssistantMessageTs: null,
    activeDeadline: null,
    slowTools: [],
    rhythm: computeCalendarRhythm(now),
    serviceTier: null,
    mode: "quiet",
    ...overrides,
  };
}

describe("Capsules & Regime Transitions", () => {
  it("emits on first turn, suppresses duplicate regimes in quiet mode, and fires on transitions", () => {
    const s1 = makeSnapshot();
    expect(shouldEmitCapsule(s1, undefined, null)).toBe(true);

    const regime1 = computeCapsuleRegimeKey(s1);
    const s2 = makeSnapshot({ now: s1.now + 20_000 });
    expect(shouldEmitCapsule(s2, regime1, s1.now)).toBe(false);

    // Verbose emits every turn
    expect(shouldEmitCapsule({ ...s2, mode: "verbose" }, regime1, s1.now)).toBe(true);

    // Peer wake transition emits
    const sWake = makeSnapshot({
      now: s1.now + 30_000,
      triggerSource: "peer_wake",
      triggerSender: "peer@hive",
      humanIdleMs: 30_000,
    });
    expect(shouldEmitCapsule(sWake, regime1, s1.now)).toBe(true);

    // Slow tool triggers emission even in same interactive regime
    const sSlow = makeSnapshot({
      now: s1.now + 30_000,
      slowTools: [{ toolName: "bash", durationMs: 4200, isError: false, timestamp: s1.now + 25_000 }],
    });
    expect(shouldEmitCapsule(sSlow, regime1, s1.now)).toBe(true);

    // 15-minute heartbeat triggers emission
    const sHeartbeat = makeSnapshot({ now: s1.now + 15 * 60_000 });
    expect(shouldEmitCapsule(sHeartbeat, regime1, s1.now)).toBe(true);
  });

  it("formats compact monochrome capsules and status reports without emoji or personal names", () => {
    const snap = makeSnapshot({
      triggerSource: "peer_wake",
      triggerSender: "peer@hive",
      humanIdleMs: 3 * 60 * 60_000 + 40 * 60_000,
      paneAttached: false,
      terminalFocused: false,
      activeDeadline: {
        label: "TACL submission",
        targetTs: new Date(2026, 11, 15, 14, 57, 0).getTime(),
        setAtTs: new Date(2026, 11, 15, 12, 0, 0).getTime(),
      },
      serviceTier: {
        protocol: 1,
        source: "pi-gear",
        requestedTier: "flex",
        displayLabel: "slow",
        baselineTier: "normal",
        setter: "model",
        timestamp: 1000,
      },
      slowTools: [{ toolName: "bash", durationMs: 4200, isError: false, timestamp: 1000 }],
    });

    const capsule = formatBearingsCapsule(snap);
    expect(capsule).toContain("[bearings:");
    expect(capsule).toContain("trigger=peer_wake (sender=peer@hive)");
    expect(capsule).toContain("human_idle=3h 40m");
    expect(capsule).toContain("presence=unfocused,tmux=detached");
    expect(capsule).toContain('deadline="TACL submission" in 1h 42m');
    expect(capsule).toContain("slow_tools=bash:4.2s");
    expect(capsule).toContain("gear=slow (baseline=normal, model)");

    const status = formatBearingsStatusReport("0.1.0", snap);
    expect(status).toContain("[pi-bearings v0.1.0]");
    expect(status).toContain("mode=quiet");

    // Strike №150: zero glossy emoji in UI chrome
    expect(/[\u{1F300}-\u{1FAFF}]/u.test(capsule)).toBe(false);
    expect(/[\u{1F300}-\u{1FAFF}]/u.test(status)).toBe(false);
  });
});
