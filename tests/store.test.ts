import { describe, expect, it } from "vitest";
import { BearingsInfoStore } from "../src/store.ts";

describe("BearingsInfoStore (pi:bearings:contribute)", () => {
  it("validates id/key, sanitizes summaries at ingest, preserves fullSummary, and truncates capsule render at 64 chars", () => {
    let clock = 1_000_000;
    const store = new BearingsInfoStore({ now: () => clock });

    // Invalid id or key rejected cleanly
    expect(
      store.ingest({ protocol: 1, id: "Invalid Caps", key: "ok", summary: "x", timestamp: clock }),
    ).toBeNull();
    expect(
      store.ingest({ protocol: 1, id: "pi-tribune", key: "bad.key", summary: "x", timestamp: clock }),
    ).toBeNull();

    // Long summary with ANSI, newlines, and · / ] structural chars
    const longRaw = `\x1b[33mmagistrate=gpt-5.6-luna · pending=2]\nplus extra context beyond sixty four characters total`;
    const stored = store.ingest({
      protocol: 1,
      id: "pi-tribune",
      key: "verdicts",
      kind: "set",
      summary: longRaw,
      details: { pendingInquiries: 2 },
      extraUnknownField: "ignored-per-freeze-rule",
      timestamp: clock,
    });

    expect(stored).not.toBeNull();
    expect(stored!.fullSummary).toBe(longRaw);
    expect(stored!.sanitizedSummary).not.toContain("\x1b[");
    expect(stored!.sanitizedSummary).not.toContain("·");
    expect(stored!.sanitizedSummary).not.toContain("]");
    expect(stored!.truncated).toBe(true);
    expect(stored!.renderedSummary.length).toBeLessThanOrEqual(64);
    expect(stored!.renderedSummary.endsWith("…")).toBe(true);

    // Not opted in when externalSignals only contains ["pi-gear"]
    expect(store.getCapsuleSegments(["pi-gear"], clock)).toEqual([]);

    // Opted in -> namespaced pi-tribune.verdicts=...
    const segs = store.getCapsuleSegments(["pi-gear", "pi-tribune"], clock);
    expect(segs).toHaveLength(1);
    expect(segs[0]).toMatch(/^pi-tribune\.verdicts=magistrate=gpt-5\.6-luna/);

    // on_change cadence skips repeating unchanged summary in quiet mode
    expect(store.getCapsuleSegments(["pi-tribune"], clock)).toEqual([]);
    // verbose mode emits it anyway
    expect(store.getCapsuleSegments(["pi-tribune"], clock, { verbose: true })).toHaveLength(1);
  });

  it("supports kind='clear', summary=null retraction, ttlMs expiration, and sessionId isolation", () => {
    let clock = 2_000_000;
    const store = new BearingsInfoStore({ now: () => clock });

    store.ingest(
      {
        protocol: 1,
        id: "pi-soundings",
        key: "pending",
        kind: "set",
        summary: "2_pending",
        cadence: "when_non_empty",
        ttlMs: 30_000,
        sessionId: "sess-a",
        timestamp: clock,
      },
      "sess-a",
    );

    // Mismatched sessionId ignored
    expect(
      store.ingest(
        {
          protocol: 1,
          id: "pi-soundings",
          key: "other",
          summary: "leak",
          sessionId: "sess-b",
          timestamp: clock,
        },
        "sess-a",
      ),
    ).toBeNull();

    expect(store.getCapsuleSegments(true, clock)).toEqual(["pi-soundings.pending=2_pending"]);

    // Advance past ttlMs -> expired in store, dropped from capsules
    clock += 31_000;
    expect(store.getCapsuleSegments(true, clock)).toEqual([]);
    expect(store.getAllEntries(clock)[0]?.expired).toBe(true);

    // Explicit clear retracts while keeping details if desired
    store.ingest({
      protocol: 1,
      id: "pi-soundings",
      key: "pending",
      kind: "clear",
      details: { resolvedCount: 2 },
      timestamp: clock,
    });
    expect(store.getCapsuleSegments(true, clock)).toEqual([]);
    expect(store.getAllEntries(clock)[0]?.details).toEqual({ resolvedCount: 2 });
  });

  it("renders external contributions in deterministic id.key order independent of registration order", () => {
    const store = new BearingsInfoStore({ now: () => 5_000_000 });
    store.ingest({ protocol: 1, id: "zeta-ext", key: "z", summary: "last", timestamp: 5_000_000 });
    store.ingest({ protocol: 1, id: "alpha-ext", key: "a", summary: "first", timestamp: 5_000_000 });
    expect(store.getCapsuleSegments(true, 5_000_000)).toEqual([
      "alpha-ext.a=first",
      "zeta-ext.z=last",
    ]);
  });

  it("binds contributor id to first-seen writerToken/sessionId within a session", () => {
    const store = new BearingsInfoStore({ now: () => 6_000_000 });

    const first = store.ingest({
      protocol: 1,
      id: "pi-tribune",
      key: "verdicts",
      summary: "real",
      writerToken: "tribune-secret-1",
      sessionId: "sess-1",
      timestamp: 6_000_000,
    });
    expect(first).not.toBeNull();

    // Conflicting writerToken cannot hijack `pi-tribune`
    expect(
      store.ingest({
        protocol: 1,
        id: "pi-tribune",
        key: "verdicts",
        summary: "spoofed",
        writerToken: "other-writer",
        sessionId: "sess-1",
        timestamp: 6_000_100,
      }),
    ).toBeNull();

    // Same writerToken updates cleanly
    const updated = store.ingest({
      protocol: 1,
      id: "pi-tribune",
      key: "verdicts",
      summary: "updated",
      writerToken: "tribune-secret-1",
      sessionId: "sess-1",
      timestamp: 6_000_200,
    });
    expect(updated?.sanitizedSummary).toBe("updated");
  });

  it("isolates visibility:'human' entries from getAllEntries, capsules, and regime signatures, and fails closed on invalid visibility", () => {
    const store = new BearingsInfoStore({ now: () => 7_000_000 });

    // Unrecognized visibility strings MUST fail closed (rejected), never default to "all"
    expect(
      store.ingest({
        protocol: 1,
        id: "pi-tribune",
        key: "bad",
        visibility: "private" as any,
        summary: "secret",
        timestamp: 7_000_000,
      }),
    ).toBeNull();

    // Public ("all") and sealed ("human") entries can even share id without leaking across tiers
    store.ingest({
      protocol: 1,
      id: "pi-tribune",
      key: "magistrate",
      visibility: "all",
      summary: "allow=5",
      timestamp: 7_000_000,
    });
    store.ingest({
      protocol: 1,
      id: "pi-tribune",
      key: "sealed",
      visibility: "human",
      summary: "wouldFlipIf=secret_fact",
      details: { probes: ["path_stat"] },
      timestamp: 7_000_100,
    });

    expect(store.getAllEntries(7_000_100).map((e) => e.key)).toEqual(["magistrate"]);
    expect(store.getCapsuleSegments(true, 7_000_100)).toEqual(["pi-tribune.magistrate=allow=5"]);
    expect(store.getRegimeSignature(true, 7_000_100)).toBe("pi-tribune.magistrate=allow=5");

    const human = store.getHumanOnlyEntries(7_000_100);
    expect(human).toHaveLength(1);
    expect(human[0]).toMatchObject({
      id: "pi-tribune",
      key: "sealed",
      visibility: "human",
      sanitizedSummary: "wouldFlipIf=secret_fact",
      details: { probes: ["path_stat"] },
    });

    // Upgrading an existing key from "all" -> "human" removes it from publicEntries (zero stale shadow copy)
    store.ingest({
      protocol: 1,
      id: "pi-tribune",
      key: "magistrate",
      visibility: "human",
      summary: "upgraded_sealed",
      timestamp: 7_000_200,
    });
    expect(store.getAllEntries(7_000_200)).toEqual([]);
    expect(store.getCapsuleSegments(true, 7_000_200)).toEqual([]);
    expect(store.getHumanOnlyEntries(7_000_200).map((e) => e.key)).toEqual(["magistrate", "sealed"]);
  });
});
