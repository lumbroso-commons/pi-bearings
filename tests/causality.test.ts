import { describe, expect, it } from "vitest";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import {
  CausalityTracker,
  formatWrittenAge,
  formatWrittenClock,
  formatWrittenStatus,
} from "../src/causality.ts";

describe("CausalityTracker & Written-at footer formatting", () => {
  it("formats monochrome Written at HH:MM:SS (age) cleanly without trailing separator dots", () => {
    const base = new Date(2026, 11, 15, 14, 32, 8).getTime();
    expect(formatWrittenAge(5_000)).toBe("just now");
    expect(formatWrittenAge(32_000)).toBe("32s ago");
    expect(formatWrittenAge(4 * 60_000)).toBe("4m ago");
    expect(formatWrittenAge(2 * 60 * 60_000 + 15 * 60_000)).toBe("2h 15m ago");
    expect(formatWrittenAge(26 * 60 * 60_000)).toBe("1d ago");

    expect(formatWrittenClock(base, base + 4 * 60_000)).toBe("14:32:08");
    // Regression note: trailing `·` caused `· ·` collisions or dangling dots when alone / beside other pills
    expect(formatWrittenStatus(base, base + 4 * 60_000)).toBe("Written at 14:32:08 (4m ago)");

    const nextDay = new Date(2026, 11, 16, 9, 0, 0).getTime();
    expect(formatWrittenClock(base, nextDay)).toBe("Dec 15 14:32");
  });

  it("annotates mid-stream queued user steers monotonically so future turns stay prefix-cache identical", () => {
    let clock = 1_000_000;
    const tracker = new CausalityTracker({ now: () => clock });

    // Assistant A1 starts at 1_000_000, user queues steer at 1_004_000, A1 finishes at 1_010_000
    const userQueuedTs = 1_004_000;
    tracker.recordQueuedInput("steer", userQueuedTs);
    clock = 1_010_000;
    tracker.recordAssistantMessageEnd(1_000_000, 1_010_000);

    // User message arrives in loop after tool batch -> timestamp < prevAssistantEndMs (6s overlap)
    const overlap = tracker.observeUserMessage(userQueuedTs);
    expect(overlap).toEqual({
      userMsgTs: userQueuedTs,
      prevAssistantEndMs: 1_010_000,
      overlapMs: 6_000,
    });

    const systemMsg = { role: "system", content: "sys", timestamp: 900_000 } as unknown as AgentMessage;
    const a1Msg = { role: "assistant", content: [{ type: "text", text: "A1" }], timestamp: 1_000_000 } as unknown as AgentMessage;
    const u2Msg = { role: "user", content: [{ type: "text", text: "wait stop" }], timestamp: userQueuedTs } as unknown as AgentMessage;

    // Turn k: [system, A1, U2]
    const turnK = tracker.annotateOverlappingMessages([systemMsg, a1Msg, u2Msg]);
    expect(turnK).toBeDefined();
    expect(turnK![0]).toBe(systemMsg); // system message untouched
    const u2AnnotatedTurnK = JSON.stringify(turnK![2]);
    expect(u2AnnotatedTurnK).toContain("6s BEFORE preceding reply finished streaming");

    // Turn k+1: [system, A1, U2, A2, U3] — U2 MUST remain byte-identical!
    const a2Msg = { role: "assistant", content: [{ type: "text", text: "A2" }], timestamp: 1_020_000 } as unknown as AgentMessage;
    const u3Msg = { role: "user", content: [{ type: "text", text: "next question" }], timestamp: 1_030_000 } as unknown as AgentMessage;
    const turnKPlus1 = tracker.annotateOverlappingMessages([systemMsg, a1Msg, u2Msg, a2Msg, u3Msg]);
    expect(turnKPlus1).toBeDefined();
    expect(JSON.stringify(turnKPlus1![2])).toBe(u2AnnotatedTurnK);
    expect(turnKPlus1![4]).toBe(u3Msg);
  });

  it("captures slow tool wall-clock durations >= 2s and ignores fast tools", () => {
    let clock = 10_000;
    const tracker = new CausalityTracker({ now: () => clock });

    tracker.recordToolStart("call-fast", clock);
    expect(tracker.recordToolEnd("call-fast", "read", 42, false, clock + 42)).toBeNull();

    tracker.recordToolStart("call-slow", clock);
    const slow = tracker.recordToolEnd("call-slow", "bash", 4_350, false, clock + 4_350);
    expect(slow).toEqual({
      toolName: "bash",
      durationMs: 4_350,
      isError: false,
      timestamp: clock + 4_350,
    });

    // Fallback to monotonic start/end diff when durationMs is absent
    tracker.recordToolStart("call-fallback", 20_000);
    const fallbackSlow = tracker.recordToolEnd("call-fallback", "grep", undefined, true, 22_500);
    expect(fallbackSlow?.durationMs).toBe(2_500);
    expect(fallbackSlow?.isError).toBe(true);

    expect(tracker.consumePendingSlowTools()).toHaveLength(2);
    expect(tracker.consumePendingSlowTools()).toHaveLength(0);
    expect(tracker.peekRecentSlowTools()).toHaveLength(2);
  });

  it("tracks rolling tool latency baselines and surfaces opt-in toolAnomalyRatio spikes", () => {
    let clock = 10_000;
    const tracker = new CausalityTracker({ now: () => clock, slowToolThresholdMs: 5_000, toolAnomalyRatio: 3.0 });

    // 3 fast baseline samples (~400ms median)
    for (const d of [350, 400, 450]) {
      tracker.recordToolStart("b-base", clock);
      expect(tracker.recordToolEnd("b-base", "bash", d, false, clock + d)).toBeNull();
      clock += 1_000;
    }

    // 4th call takes 1,600ms (< 5s flat floor, but 4.0x median >= 3.0 and >= 1s!) -> flagged as anomaly
    tracker.recordToolStart("b-spike", clock);
    const spike = tracker.recordToolEnd("b-spike", "bash", 1_600, false, clock + 1_600);
    expect(spike).not.toBeNull();
    expect(spike?.anomalyRatio).toBe(4);

    const stats = tracker.getToolStats("bash");
    expect(stats?.count).toBe(4);
    expect(stats?.medianMs).toBe(425);
    expect(stats?.maxMs).toBe(1_600);
  });
});
