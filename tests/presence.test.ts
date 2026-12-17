import { describe, expect, it } from "vitest";
import {
  PresenceTracker,
  detectEnvironmentPresence,
  evaluateCacheWarmth,
  parseTmuxDisplayOutput,
} from "../src/presence.ts";

describe("PresenceTracker", () => {
  it("observes DECSET 1004 focus sequences and keystrokes without losing batched sequences", () => {
    let clock = 1_000_000;
    const tracker = new PresenceTracker({ now: () => clock });

    expect(tracker.getTerminalFocused()).toBeNull();
    expect(tracker.getLastKeystrokeAgeMs()).toBeNull();

    tracker.observeTerminalInput("\x1b[I");
    expect(tracker.getTerminalFocused()).toBe(true);
    expect(tracker.getLastKeystrokeAgeMs()).toBeNull();

    clock += 5_000;
    tracker.observeTerminalInput("hello");
    expect(tracker.getLastKeystrokeAgeMs(clock)).toBe(0);

    clock += 3_000;
    expect(tracker.getLastKeystrokeAgeMs(clock)).toBe(3_000);

    // Batched focus-out then focus-in in same read chunk -> last wins
    tracker.observeTerminalInput("\x1b[O\x1b[I");
    expect(tracker.getTerminalFocused()).toBe(true);

    tracker.observeTerminalInput("\x1b[O");
    expect(tracker.getTerminalFocused()).toBe(false);
  });

  it("parses tmux display-message outputs across 4-field and 2-field formats", () => {
    const attached = parseTmuxDisplayOutput("1::1:1\n", 100);
    expect(attached).toEqual({
      sessionAttached: true,
      windowActive: true,
      paneActive: true,
      paneAttached: true,
      sampledAt: 100,
    });

    const detached = parseTmuxDisplayOutput("0::1:1\n", 200);
    expect(detached?.paneAttached).toBe(false);
    expect(detached?.sessionAttached).toBe(false);

    const inactiveWindow = parseTmuxDisplayOutput("1::0:0\n", 300);
    expect(inactiveWindow?.sessionAttached).toBe(true);
    expect(inactiveWindow?.windowActive).toBe(false);
    expect(inactiveWindow?.paneAttached).toBe(false);

    const legacyTwoField = parseTmuxDisplayOutput("1:1", 400);
    expect(legacyTwoField?.paneAttached).toBe(true);
  });

  it("samples tmux only when TMUX env var is set and caches within TTL", async () => {
    let clock = 10_000;
    const tracker = new PresenceTracker({ now: () => clock, tmuxCacheTtlMs: 3_000 });
    let execCalls = 0;

    const exec = async () => {
      execCalls += 1;
      return { stdout: "1::1:1\n", stderr: "", code: 0 };
    };

    // Not in tmux
    expect(await tracker.sampleTmuxAttachment(exec, {})).toBeNull();
    expect(execCalls).toBe(0);

    // Inside tmux
    const first = await tracker.sampleTmuxAttachment(exec, { TMUX: "/tmp/tmux-501/default,1,0", TMUX_PANE: "%4" });
    expect(first?.paneAttached).toBe(true);
    expect(execCalls).toBe(1);

    // Cached within 3s TTL
    clock += 1_000;
    const second = await tracker.sampleTmuxAttachment(exec, { TMUX: "/tmp/tmux-501/default,1,0" });
    expect(second?.paneAttached).toBe(true);
    expect(execCalls).toBe(1);

    // Refreshes after TTL expires
    clock += 3_000;
    await tracker.sampleTmuxAttachment(exec, { TMUX: "/tmp/tmux-501/default,1,0" });
    expect(execCalls).toBe(2);
  });

  it("never resets humanIdleMs on peer_wake, async_callback, or rpc_or_cron turns", () => {
    let clock = 1_000_000;
    const tracker = new PresenceTracker({
      now: () => clock,
      fallbackPatterns: [
        { pattern: /^\[wake(?:\s+from\s+([^\s\]:\n]+)(?:\s+via\s+[^\]:\n]+)?)?\]/i, kind: "peer_wake" },
      ],
    });

    // Turn 1: human interactive
    tracker.recordInputEvent({ source: "interactive", text: "build feature X" });
    const t1 = tracker.resolveTurnOrigin({ messageType: "user", promptText: "build feature X", mode: "tui" });
    expect(t1.resolution.triggerSource).toBe("human_interactive");
    expect(t1.humanIdleMs).toBe(0);
    expect(t1.resumeGapMs).toBeNull();

    // 2 hours later: peer wake via fallback prefix
    clock += 2 * 60 * 60_000;
    tracker.recordInputEvent({ source: "interactive", text: "[wake from peer@hive via just-wake] status?" });
    const t2 = tracker.resolveTurnOrigin({
      messageType: "user",
      promptText: "[wake from peer@hive via just-wake] status?",
      mode: "tui",
    });
    expect(t2.resolution).toEqual({ triggerSource: "peer_wake", triggerSender: "peer@hive" });
    expect(t2.humanIdleMs).toBe(2 * 60 * 60_000);

    // 1 hour later: structured pi:bearings:trigger claim
    clock += 60 * 60_000;
    tracker.recordTriggerClaim({
      protocol: 1,
      source: "pi-pneumatic",
      kind: "peer_wake",
      sender: "coordinator@hive",
    });
    tracker.recordInputEvent({ source: "interactive", text: "plain message claimed by bus" });
    const t3 = tracker.resolveTurnOrigin({
      messageType: "user",
      promptText: "plain message claimed by bus",
      mode: "tui",
    });
    expect(t3.resolution).toEqual({ triggerSource: "peer_wake", triggerSender: "coordinator@hive" });
    expect(t3.humanIdleMs).toBe(3 * 60 * 60_000);

    // 30 minutes later: async callback custom message
    clock += 30 * 60_000;
    const t4 = tracker.resolveTurnOrigin({ messageType: "custom", promptText: "job done", mode: "tui" });
    expect(t4.resolution.triggerSource).toBe("async_callback");
    expect(t4.humanIdleMs).toBe(3.5 * 60 * 60_000);

    // Human returns after 3.5h -> humanIdleMs resets to 0 AND resumeGapMs reports 3.5h!
    tracker.recordInputEvent({ source: "interactive", text: "welcome back" });
    const t5 = tracker.resolveTurnOrigin({ messageType: "user", promptText: "welcome back", mode: "tui" });
    expect(t5.resolution.triggerSource).toBe("human_interactive");
    expect(t5.humanIdleMs).toBe(0);
    expect(t5.resumeGapMs).toBe(3.5 * 60 * 60_000);
  });

  it("conditions cache_warming_decision on focus, tmux attachment, and human idle", async () => {
    let clock = 5_000_000;
    const tracker = new PresenceTracker({ now: () => clock });

    // Human spoke and focused terminal -> encourages warm when pi's 0.15 baseline said stop
    tracker.observeTerminalInput("\x1b[I");
    tracker.recordInputEvent({ source: "interactive", text: "hi" });
    tracker.resolveTurnOrigin({ messageType: "user", promptText: "hi", mode: "tui" });

    clock += 30_000;
    const encourage = tracker.evaluateCacheWarming({
      warmCost: 0.02,
      missCost: 0.30, // 0.45 * 0.30 - 0.02 = 0.115 >= 0.05
      continuationProbability: 0.15,
      action: "stop",
    });
    expect(encourage).toEqual({ action: "warm" });

    // Does NOT force warm when economics don't pay even at 0.45
    const tooExpensive = tracker.evaluateCacheWarming({
      warmCost: 0.05,
      missCost: 0.10, // 0.45 * 0.10 - 0.05 = -0.005 < 0.05
      continuationProbability: 0.15,
      action: "stop",
    });
    expect(tooExpensive).toBeUndefined();

    // Unfocused and idle >= 5m -> stops warming
    tracker.observeTerminalInput("\x1b[O");
    clock += 5 * 60_000;
    expect(
      tracker.evaluateCacheWarming({
        warmCost: 0.02,
        missCost: 0.50,
        continuationProbability: 0.15,
        action: "warm",
      }),
    ).toEqual({ action: "stop" });

    // Refocused but tmux detached -> stops warming
    tracker.observeTerminalInput("\x1b[I");
    await tracker.sampleTmuxAttachment(
      async () => ({ stdout: "0::1:1", stderr: "", code: 0 }),
      { TMUX: "/tmp/tmux" },
    );
    expect(
      tracker.evaluateCacheWarming({
        warmCost: 0.02,
        missCost: 0.50,
        continuationProbability: 0.15,
        action: "warm",
      }),
    ).toEqual({ action: "stop" });
  });

  describe("Regression tests", () => {
    it("ships zero hardcoded wake/estate prefix patterns by default and classifies only configured triggerPatterns", () => {
      // Zero overfit invariant: external users pasting "[wake..." or "FOUNDING INVITATION..."
      // must NOT be misclassified as automated unless triggerPatterns or pi:bearings:trigger claims it.
      const defaultTracker = new PresenceTracker();
      const plain = defaultTracker.resolveTurnOrigin({
        messageType: "user",
        promptText: "[wake from peer@hive via just-wake] hello",
        mode: "tui",
      });
      expect(plain.resolution).toEqual({ triggerSource: "human_interactive" });

      const configuredTracker = new PresenceTracker({
        fallbackPatterns: [
          { pattern: /^\[wake(?:\s+from\s+([^\s\]:\n]+)(?:\s+via\s+[^\]:\n]+)?)?\]/i, kind: "peer_wake" },
          { pattern: /^FOUNDING INVITATION\s+from\s+([^\s:(\n]+)/i, kind: "peer_wake" },
        ],
      });
      const res = configuredTracker.resolveTurnOrigin({
        messageType: "user",
        promptText: "[wake from graphite@consulate via just-wake] hello",
        mode: "tui",
      });
      expect(res.resolution).toEqual({
        triggerSource: "peer_wake",
        triggerSender: "graphite@consulate",
      });

      const foundRes = configuredTracker.resolveTurnOrigin({
        messageType: "user",
        promptText: "FOUNDING INVITATION from graphite@consulate (pneumatic ADR-0020/0030): ...",
        mode: "tui",
      });
      expect(foundRes.resolution).toEqual({
        triggerSource: "peer_wake",
        triggerSender: "graphite@consulate",
      });
    });

    it("rolls back synthetic keystroke bursts on non-human user turns while preserving real keystrokes across async custom turns", () => {
      let clock = 1_000_000;
      const tracker = new PresenceTracker({
        now: () => clock,
        fallbackPatterns: [{ pattern: /^\[wake(?:\s+from\s+([^\s\]:\n]+))?\]/i, kind: "peer_wake" }],
      });

      // Real human keystroke + prompt at t=1_000_000
      tracker.observeTerminalInput("hello");
      tracker.recordInputEvent({ source: "interactive", text: "hello" });
      tracker.resolveTurnOrigin({ messageType: "user", promptText: "hello", mode: "tui" });
      expect(tracker.getLastKeystrokeAgeMs(clock)).toBe(0);

      // 3 hours pass; external automation injects a peer wake via terminal keystrokes
      clock += 3 * 60 * 60_000;
      tracker.observeTerminalInput("[wake from peer] check status");
      tracker.recordInputEvent({ source: "interactive", text: "[wake from peer] check status" });
      tracker.resolveTurnOrigin({
        messageType: "user",
        promptText: "[wake from peer] check status",
        mode: "tui",
      });

      // Synthetic keystrokes MUST be rolled back to the 3h-old human keystroke!
      expect(tracker.getLastKeystrokeAgeMs(clock)).toBe(3 * 60 * 60_000);

      // Human starts typing in the editor, and an async_callback custom turn fires concurrently
      clock += 60_000;
      tracker.observeTerminalInput("drafting...");
      tracker.resolveTurnOrigin({
        messageType: "custom",
        promptText: "background job completed",
        mode: "tui",
      });

      // Real keystroke in the editor MUST NOT be erased by an async custom turn
      expect(tracker.getLastKeystrokeAgeMs(clock)).toBe(0);
    });
  });

  it("evaluates prompt-cache warm/cold horizon from model promptCache.short without guessing", () => {
    expect(
      evaluateCacheWarmth({
        modelPromptCacheShortSec: undefined,
        lastAssistantEndMs: 1_000,
        nowMs: 10_000,
      }),
    ).toEqual({ cacheWarmth: "unknown", cacheTtlSec: null });

    expect(
      evaluateCacheWarmth({
        modelPromptCacheShortSec: 300,
        lastAssistantEndMs: null,
        nowMs: 10_000,
      }),
    ).toEqual({ cacheWarmth: "unknown", cacheTtlSec: 300 });

    expect(
      evaluateCacheWarmth({
        modelPromptCacheShortSec: 300,
        lastAssistantEndMs: 10_000,
        nowMs: 10_000 + 120_000,
      }),
    ).toEqual({ cacheWarmth: "warm", cacheTtlSec: 300 });

    expect(
      evaluateCacheWarmth({
        modelPromptCacheShortSec: 300,
        lastAssistantEndMs: 10_000,
        nowMs: 10_000 + 305_000,
      }),
    ).toEqual({ cacheWarmth: "cold", cacheTtlSec: 300 });
  });

  it("passively detects SSH, GNU Screen, and Zellij environments", () => {
    expect(detectEnvironmentPresence({})).toEqual({ ssh: false, multiplexer: null });
    expect(detectEnvironmentPresence({ SSH_CONNECTION: "1.2.3.4 22", STY: "1234.pts" })).toEqual({
      ssh: true,
      multiplexer: "screen",
    });
    expect(detectEnvironmentPresence({ ZELLIJ: "0" })).toEqual({
      ssh: false,
      multiplexer: "zellij",
    });
    expect(detectEnvironmentPresence({ TMUX: "/tmp/tmux", STY: "ignored" })).toEqual({
      ssh: false,
      multiplexer: "tmux",
    });
  });
});
