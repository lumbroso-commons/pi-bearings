import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import { describe, expect, it } from "vitest";
import { buildBranchTimelog, executeTimeCalcBatch } from "../src/timelog.ts";

describe("Branch Timelog & Bulk Temporal Calculator", () => {
  it("projects branch entries into chronological time blocks with triggerSource, toolNames, and compaction markers", () => {
    const t0 = new Date(2026, 11, 16, 9, 0, 0).getTime();
    const entries: SessionEntry[] = [
      {
        type: "message",
        id: "e1",
        parentId: null,
        timestamp: new Date(t0).toISOString(),
        message: { role: "user", content: [{ type: "text", text: "hello" }], timestamp: t0 } as never,
      },
      {
        type: "message",
        id: "e2",
        parentId: "e1",
        timestamp: new Date(t0 + 5_000).toISOString(),
        message: {
          role: "assistant",
          provider: "openrouter",
          model: "google/gemini-4-hydrogen",
          content: [{ type: "toolCall", id: "tc1", name: "bash", arguments: {} }],
          timestamp: t0 + 5_000,
        } as never,
      },
      {
        type: "message",
        id: "e3",
        parentId: "e2",
        timestamp: new Date(t0 + 9_000).toISOString(),
        message: {
          role: "toolResult",
          toolCallId: "tc1",
          toolName: "bash",
          durationMs: 3900,
          content: [{ type: "text", text: "ok" }],
          timestamp: t0 + 9_000,
        } as never,
      },
      {
        type: "compaction",
        id: "c1",
        parentId: "e3",
        timestamp: new Date(t0 + 60_000).toISOString(),
        summary: "summary",
        firstKeptEntryId: "e3",
        tokensBefore: 1000,
      } as never,
      {
        type: "message",
        id: "e4",
        parentId: "c1",
        timestamp: new Date(t0 + 120_000).toISOString(),
        message: {
          role: "user",
          content: [{ type: "text", text: "[wake from peer] status?" }],
          timestamp: t0 + 120_000,
        } as never,
      },
    ];

    const log = buildBranchTimelog(entries, {
      includePreview: true,
      fallbackPatterns: [{ pattern: /^\[wake(?:\s+from\s+([^\s\]:\n]+))?\]/i, kind: "peer_wake" }],
    });
    expect(log.totalEntries).toBe(5);
    expect(log.totalDurationMs).toBe(120_000);
    expect(log.entries[0]?.triggerSource).toBe("human_interactive");
    expect(log.entries[0]?.origin).toBe("human");
    expect(log.entries[0]?.preview).toBe("hello");
    expect(log.entries[1]?.toolNames).toEqual(["bash"]);
    expect(log.entries[2]?.durationMs).toBe(3900);
    expect(log.entries[3]?.role).toBe("compaction");
    expect(log.entries[3]?.provenance).toBe("summarized");
    expect(log.entries[4]?.triggerSource).toBe("peer_wake");
    expect(log.entries[4]?.origin).toBe("injected");
    expect(log.entries[4]?.compactedBefore).toBe(true);

    // Filter by turn range & role
    const usersOnly = buildBranchTimelog(entries, { role: "user", turnStart: 2 });
    expect(usersOnly.entries).toHaveLength(1);
    expect(usersOnly.entries[0]?.turnIndex).toBe(5);
  });

  it("classifies internal pi-bearings:* custom messages as origin='system' rather than async_callback", () => {
    const t0 = new Date(2026, 11, 17, 2, 0, 0).getTime();
    const entries: SessionEntry[] = [
      {
        type: "custom_message",
        id: "cm1",
        parentId: null,
        timestamp: new Date(t0).toISOString(),
        customType: "pi-bearings:capsule",
        content: "[bearings: trigger=human_interactive]",
        display: false,
      } as never,
      {
        type: "custom_message",
        id: "cm2",
        parentId: "cm1",
        timestamp: new Date(t0 + 5_000).toISOString(),
        customType: "pi-soundings:resolution",
        content: "Human resolved sounding",
        display: true,
      } as never,
    ];

    const log = buildBranchTimelog(entries);
    expect(log.entries[0]).toMatchObject({
      role: "custom",
      origin: "system",
      customType: "pi-bearings:capsule",
    });
    expect(log.entries[0]?.triggerSource).toBeUndefined();
    expect(log.entries[1]).toMatchObject({
      role: "custom",
      origin: "injected",
      customType: "pi-soundings:resolution",
      triggerSource: "async_callback",
    });
  });

  it("emits typed gap blocks distinguishing live idle vs. offline shutdown/resume vs. unknown unmonitored gaps", () => {
    const t0 = new Date(2026, 11, 20, 10, 0, 0).getTime();
    const entries: SessionEntry[] = [
      // Legacy / unmonitored gap before any lifecycle marker -> unknown
      {
        type: "message",
        id: "m1",
        parentId: null,
        timestamp: new Date(t0).toISOString(),
        message: { role: "user", content: [{ type: "text", text: "first" }], timestamp: t0 } as never,
      },
      {
        type: "message",
        id: "m2",
        parentId: "m1",
        timestamp: new Date(t0 + 10 * 60_000).toISOString(),
        message: { role: "assistant", content: [], timestamp: t0 + 10 * 60_000 } as never,
      },
      // Lifecycle start -> 10m live idle gap -> idle
      {
        type: "custom",
        id: "lc1",
        parentId: "m2",
        timestamp: new Date(t0 + 10 * 60_000).toISOString(),
        customType: "pi-bearings.lifecycle",
        data: { kind: "start", reason: "reload", ts: t0 + 10 * 60_000 },
      } as never,
      {
        type: "message",
        id: "m3",
        parentId: "lc1",
        timestamp: new Date(t0 + 20 * 60_000).toISOString(),
        message: { role: "user", content: [{ type: "text", text: "after live pause" }], timestamp: t0 + 20 * 60_000 } as never,
      },
      // Shutdown + 4h later resume -> offline
      {
        type: "custom",
        id: "lc2",
        parentId: "m3",
        timestamp: new Date(t0 + 21 * 60_000).toISOString(),
        customType: "pi-bearings.lifecycle",
        data: { kind: "shutdown", reason: "quit", ts: t0 + 21 * 60_000 },
      } as never,
      {
        type: "custom",
        id: "lc3",
        parentId: "lc2",
        timestamp: new Date(t0 + 261 * 60_000).toISOString(),
        customType: "pi-bearings.lifecycle",
        data: { kind: "start", reason: "resume", ts: t0 + 261 * 60_000 },
      } as never,
      {
        type: "message",
        id: "m4",
        parentId: "lc3",
        timestamp: new Date(t0 + 261 * 60_000).toISOString(),
        message: { role: "user", content: [{ type: "text", text: "resumed" }], timestamp: t0 + 261 * 60_000 } as never,
      },
    ];

    const gaps = buildBranchTimelog(entries, { role: "gap", gapThresholdMs: 5 * 60_000 });
    expect(gaps.entries).toHaveLength(3);
    expect(gaps.entries[0]).toMatchObject({
      role: "gap",
      gapKind: "unknown",
      gapFromEntryId: "m1",
      gapToEntryId: "m2",
      gapDurationMs: 10 * 60_000,
    });
    expect(gaps.entries[1]).toMatchObject({
      role: "gap",
      gapKind: "idle",
      provenance: "observed",
      gapFromEntryId: "m2",
      gapToEntryId: "m3",
      gapDurationMs: 10 * 60_000,
    });
    expect(gaps.entries[2]).toMatchObject({
      role: "gap",
      gapKind: "offline",
      provenance: "restored",
      gapFromEntryId: "m3",
      gapToEntryId: "m4",
      gapDurationMs: 241 * 60_000,
    });
  });

  it("executes batch temporal math deterministically across ops", () => {
    const now = Date.parse("2026-12-16T15:00:00.000Z");
    const results = executeTimeCalcBatch(
      [
        { op: "now", timeZone: "America/New_York" },
        { op: "delta", from: "2026-12-16T14:00:00Z", to: "2026-12-16T15:30:00Z" },
        { op: "add", base: "2026-12-16T15:00:00Z", duration: "+1h45m" },
        { op: "format_duration", ms: 3_720_000 },
        { op: "convert_tz", timestamp: now, timeZone: "UTC" },
        { op: "window_check", timestamp: now, startHHMM: "14:00", endHHMM: "18:00", timeZone: "UTC" },
        { op: "deadline_status", target: "2026-12-16T16:15:00Z", now },
      ],
      now,
    );

    expect(results[0]).toMatchObject({ ok: true, timeZone: "America/New_York" });
    expect(results[1]).toMatchObject({ ok: true, minutes: 90, compact: "1h 30m" });
    expect(results[2]).toMatchObject({ ok: true, isoUtc: "2026-12-16T16:45:00.000Z" });
    expect(results[3]).toMatchObject({ ok: true, compact: "1h 2m" });
    expect(results[4]).toMatchObject({ ok: true, hhmm: "15:00", timeZone: "UTC" });
    expect(results[5]).toMatchObject({ ok: true, inWindow: true });
    expect(results[6]).toMatchObject({ ok: true, overdue: false, compact: "1h 15m" });
  });
});
