import { describe, expect, it } from "vitest";
import {
  computeCapsuleRegimeKey,
  formatBearingsCapsule,
  formatBearingsDoctorReport,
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
    humanPresent: true,
    humanIdleMs: 0,
    resumeGapMs: null,
    paneAttached: true,
    windowActive: true,
    terminalFocused: true,
    lastKeystrokeAgeMs: 2_000,
    editorDraftLength: 0,
    draftStartedBeforePrevEndMs: null,
    interveningNonHumanTurns: 0,
    interveningNonHumanAgeMs: null,
    environment: { ssh: false, multiplexer: "tmux" },
    cacheWarmth: "unknown",
    cacheTtlSec: null,
    cacheWarmthCues: true,
    queuedBeforePrevEndMs: null,
    lastAssistantEndMs: null,
    lastAssistantMessageTs: null,
    activeDeadline: null,
    slowTools: [],
    rhythm: computeCalendarRhythm(now),
    serviceTier: null,
    externalContributions: [],
    externalSignals: ["pi-gear"],
    capsuleAtoms: null,
    toolAnomalyRatio: 0,
    provenance: {
      sessionId: "sess-cap-1",
      sessionFile: "/tmp/sess.jsonl",
      cwd: "/tmp/project",
      piVersion: "1.10.0",
      piBearingsVersion: "0.3.0",
      nodeVersion: "v22.0.0",
      platform: "darwin",
      arch: "arm64",
    },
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

  it("formats cold cache horizon cues and monochrome /bearings doctor reports", () => {
    const coldSnap = makeSnapshot({
      cacheWarmth: "cold",
      cacheTtlSec: 300,
      cacheWarmthCues: true,
      environment: { ssh: true, multiplexer: "screen" },
      paneAttached: null,
      editorDraftLength: 27,
    });
    const capsule = formatBearingsCapsule(coldSnap);
    expect(capsule).toContain("cache=cold (>5m)");
    expect(capsule).toContain("screen,ssh");

    const doctor = formatBearingsDoctorReport({
      version: "0.4.0",
      snapshot: coldSnap,
      humanContributions: [
        {
          id: "pi-tribune",
          key: "sealed",
          kind: "set",
          visibility: "human",
          fullSummary: "wouldFlipIf=secret",
          sanitizedSummary: "wouldFlipIf=secret",
          renderedSummary: "wouldFlipIf=secret",
          truncated: false,
          cadence: "store_only",
          timestamp: 1000,
          updatedAt: 1000,
          expired: false,
        },
      ],
      loadedConfigPaths: ["/home/u/.pi/agent/bearings.json"],
      lockModelOverrides: false,
      typingIndicator: true,
      typingBrakeMs: 1500,
      slowToolThresholdMs: 2000,
      toolAnomalyRatio: 3.0,
      footerStatus: true,
      cacheWarmingConditioning: true,
      allowAutonomousFeedbackReports: false,
      lastModelReason: "pairing sprint",
    });
    expect(doctor).toContain("[pi-bearings v0.4.0] doctor");
    expect(doctor).toContain("model_overrides=unlocked");
    expect(doctor).toContain("mux=screen · ssh=true");
    expect(doctor).toContain("editor_draft=27ch");
    expect(doctor).toContain("cache: warmth=cold (ttl=300s)");
    expect(doctor).toContain("store_plugins_human: pi-tribune.sealed=wouldFlipIf=secret");
    expect(/[\u{1F300}-\u{1FAFF}]/u.test(doctor)).toBe(false);

    // Custom capsuleAtoms allowlist projects selected provenance & external atoms cleanly
    const customSnap = makeSnapshot({
      capsuleAtoms: ["trigger", "pi_version", "session_id", "external"],
    });
    const customCap = formatBearingsCapsule(customSnap, {
      externalSegments: ["pi-tribune.verdicts=2"],
    });
    expect(customCap).toBe(
      "[bearings: trigger=human_interactive · pi=1.10.0 · session_id=sess-cap-1 · pi-tribune.verdicts=2]",
    );

    // RFC-0001 Rev 7: compare baselineTier against requestedTier (never displayLabel),
    // and prefer attribution over legacy setter.
    const sameBaselineSnap = makeSnapshot({
      serviceTier: {
        protocol: 1,
        source: "pi-gear",
        requestedTier: "flex",
        displayLabel: "slow",
        baselineTier: "flex",
        attribution: "schedule",
        timestamp: 1000,
      },
    });
    const rev7Cap = formatBearingsCapsule(sameBaselineSnap);
    expect(rev7Cap).toContain("gear=slow (schedule)");
    expect(rev7Cap).not.toContain("baseline=flex");
  });
});
