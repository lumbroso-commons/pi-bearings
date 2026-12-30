import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import {
  BEARINGS_PROTOCOL_VERSION,
  BEARINGS_STATUS_KEY,
  BEARINGS_VERSION,
} from "../src/index.ts";
import { createMockPiHarness } from "./helpers/mock-pi.ts";

describe("pi-bearings extension end-to-end", () => {
  it("never registers a prefix-folding context handler and delivers capsules strictly via before_agent_start display:false", async () => {
    let clock = new Date(2026, 11, 15, 13, 0, 0).getTime();
    const h = createMockPiHarness({ now: () => clock, env: {} });

    expect(BEARINGS_PROTOCOL_VERSION).toBe(1);
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8"));
    expect(BEARINGS_VERSION).toBe(pkg.version);
    // Crucial KV-cache invariant: NO pi.on("context") handler that triggers restoreSystemMessages
    expect(h.handlers.has("context")).toBe(false);
    expect(h.handlers.has("before_agent_start")).toBe(true);

    await h.fire("session_start", { type: "session_start", reason: "startup" });

    // Turn 1: human interactive
    await h.fire("input", { type: "input", text: "hello", source: "interactive" });
    const [r1] = await h.fire<any>("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "hello",
      systemPrompt: "BASE_SYSTEM_PROMPT",
      systemPromptOptions: {},
    });
    expect(r1).toBeDefined();
    expect(r1.systemPrompt).toBeUndefined();
    expect(r1.message.customType).toBe("pi-bearings:capsule");
    expect(r1.message.display).toBe(false);
    expect(r1.message.content).toContain("trigger=human_interactive");

    // Turn 2: identical regime in quiet mode -> undefined (zero token overhead)
    clock += 10_000;
    await h.fire("input", { type: "input", text: "follow up", source: "interactive" });
    const [r2] = await h.fire<any>("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "follow up",
      systemPrompt: "BASE_SYSTEM_PROMPT",
      systemPromptOptions: {},
    });
    expect(r2).toBeUndefined();

    // Switch to verbose -> every turn emits
    await h.runCommand("bearings", "verbose");
    clock += 10_000;
    await h.fire("input", { type: "input", text: "another", source: "interactive" });
    const [r3] = await h.fire<any>("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "another",
      systemPrompt: "BASE_SYSTEM_PROMPT",
      systemPromptOptions: {},
    });
    expect(r3?.message.customType).toBe("pi-bearings:capsule");
    expect(r3?.message.display).toBe(false);
  });

  it("emits pi:bearings:turn, answers pi:bearings:query, folds pi:service-tier:state, and accepts pi:bearings:trigger", async () => {
    let clock = new Date(2026, 11, 15, 14, 0, 0).getTime();
    const h = createMockPiHarness({
      now: () => clock,
      env: { TMUX: "/tmp/tmux-501/default,1,0", TMUX_PANE: "%9" },
      sessionId: "sess-xyz",
    });
    h.setExecImpl(async () => ({ stdout: "1::1:1\n", stderr: "", code: 0 }));

    await h.fire("session_start", { type: "session_start", reason: "startup" });
    // Queries pi-gear on startup for load-order independence (RFC-0001 Rev 7 includes source + sessionId)
    const serviceTierQuery = h.emittedEvents.find((e) => e.channel === "pi:service-tier:query")?.data as any;
    expect(serviceTierQuery).toMatchObject({
      protocol: 1,
      source: "pi-bearings",
      requester: "pi-bearings",
      sessionId: "sess-xyz",
    });

    // Simulate pi-gear emitting state
    h.emitBus("pi:service-tier:state", {
      protocol: 1,
      source: "pi-gear",
      requestedTier: "flex",
      displayLabel: "slow",
      baselineTier: "normal",
      setter: "model",
      timestamp: clock,
    });

    // Human speaks at t=0
    await h.fire("input", { type: "input", text: "start task", source: "interactive" });
    await h.fire("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "start task",
      systemPrompt: "S",
      systemPromptOptions: {},
    });

    // Simulate 45m later, tmux detached, and pi-pneumatic claiming a peer wake
    clock += 45 * 60_000;
    h.setExecImpl(async () => ({ stdout: "0::1:1\n", stderr: "", code: 0 }));
    h.emitBus("pi:bearings:trigger", {
      protocol: 1,
      source: "pi-pneumatic",
      kind: "peer_wake",
      sender: "reviewer@tribune",
      sessionId: "sess-xyz",
    });

    await h.fire("input", { type: "input", text: "review ready", source: "interactive" });
    const [wakeResult] = await h.fire<any>("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "review ready",
      systemPrompt: "S",
      systemPromptOptions: {},
    });

    expect(wakeResult.message.content).toContain("trigger=peer_wake (sender=reviewer@tribune)");
    expect(wakeResult.message.content).toContain("human_idle=45m");
    expect(wakeResult.message.content).toContain("tmux=detached");
    expect(wakeResult.message.content).toContain("gear=slow (baseline=normal, model)");

    const turnEvents = h.emittedEvents.filter((e) => e.channel === "pi:bearings:turn");
    const lastTurn = turnEvents[turnEvents.length - 1]?.data as any;
    expect(lastTurn).toMatchObject({
      protocol: 1,
      source: "pi-bearings",
      sessionId: "sess-xyz",
      triggerSource: "peer_wake",
      triggerSender: "reviewer@tribune",
      humanIdleMs: 45 * 60_000,
      paneAttached: false,
      lastKeystrokeAgeMs: null,
    });

    // Load-order query triggers immediate re-emit
    const beforeCount = h.emittedEvents.filter((e) => e.channel === "pi:bearings:turn").length;
    h.emitBus("pi:bearings:query", { protocol: 1, requester: "pi-soundings" });
    const afterCount = h.emittedEvents.filter((e) => e.channel === "pi:bearings:turn").length;
    expect(afterCount).toBe(beforeCount + 1);
  });

  it("manages /bearings deadline & persists across session_tree branch changes and footer chrome", async () => {
    let clock = new Date(2026, 11, 15, 14, 0, 0).getTime();
    const h = createMockPiHarness({ now: () => clock, env: {} });

    await h.fire("session_start", { type: "session_start", reason: "startup" });

    // Assistant speaks -> updates Written at footer status
    const assistantEndTs = clock;
    await h.fire("message_end", {
      type: "message_end",
      message: { role: "assistant", content: [], timestamp: assistantEndTs },
    });
    const lastStatus = h.statuses[h.statuses.length - 1];
    expect(lastStatus?.key).toBe(BEARINGS_STATUS_KEY);
    expect(lastStatus?.text).toBe("Written at 14:00:00 (just now)");

    // Set deadline via /bearings deadline
    await h.runCommand("bearings", 'deadline +1h30m "TACL submission"');
    expect(h.notifications[h.notifications.length - 1]?.message).toContain(
      'deadline set: "TACL submission" in 1h 30m',
    );

    // Status command reports version + deadline
    await h.runCommand("bearings", "");
    expect(h.notifications[h.notifications.length - 1]?.message).toContain(`[pi-bearings v${BEARINGS_VERSION}]`);
    expect(h.notifications[h.notifications.length - 1]?.message).toContain('"TACL submission" in 1h 30m');

    // Simulate branching away via /tree to a branch without the deadline
    const olderBranch: SessionEntry[] = [
      {
        type: "message",
        id: "m1",
        parentId: null,
        timestamp: new Date(clock - 120_000).toISOString(),
        message: { role: "assistant", content: [], timestamp: clock - 120_000 } as never,
      },
    ];
    h.setBranchEntries(olderBranch);
    await h.fire("session_tree", { type: "session_tree", newLeafId: "m1", oldLeafId: "e2" });
    await h.runCommand("bearings", "status");
    expect(notificationsLast(h)).not.toContain("TACL submission");
    expect(h.statuses[h.statuses.length - 1]?.text).toBe("Written at 13:58:00 (2m ago)");

    // Clean shutdown stops interval without errors
    await h.fire("session_shutdown", { type: "session_shutdown", reason: "quit" });
  });

  it("passes raw terminal input straight through without consuming keys", async () => {
    const h = createMockPiHarness({ env: {} });
    await h.fire("session_start", { type: "session_start", reason: "startup" });

    const returns = h.sendTerminalInput("\x1b[Iabc");
    expect(returns).toEqual([undefined]);

    await h.fire("session_shutdown", { type: "session_shutdown", reason: "quit" });
    expect(h.terminalInputHandlers).toHaveLength(0);
  });

  it("annotates mid-stream queued steers via context_with_system and keeps historical prefixes byte-identical across turns", async () => {
    let clock = new Date(2026, 11, 15, 15, 0, 0).getTime();
    const h = createMockPiHarness({ now: () => clock, env: {} });
    await h.fire("session_start", { type: "session_start", reason: "startup" });

    // Human queues a steer at t=15:00:02 while assistant is streaming until t=15:00:08
    const steerTs = clock + 2_000;
    clock = steerTs;
    await h.fire("input", {
      type: "input",
      text: "wait check X",
      source: "interactive",
      streamingBehavior: "steer",
    });

    clock += 6_000; // 15:00:08 — assistant finishes streaming
    await h.fire("message_end", {
      type: "message_end",
      message: { role: "assistant", content: [], timestamp: clock - 8_000 },
    });

    // Queued steer message enters loop
    await h.fire("message_end", {
      type: "message_end",
      message: { role: "user", content: [{ type: "text", text: "wait check X" }], timestamp: steerTs },
    });

    const sysMsg = { role: "system", content: "sys", timestamp: clock - 10_000 };
    const a1Msg = { role: "assistant", content: [{ type: "text", text: "A1" }], timestamp: clock - 8_000 };
    const steerMsg = { role: "user", content: [{ type: "text", text: "wait check X" }], timestamp: steerTs };

    const [ctxTurnK] = await h.fire<any>("context_with_system", {
      type: "context_with_system",
      messages: [sysMsg, a1Msg, steerMsg],
    });
    expect(ctxTurnK.messages[0]).toBe(sysMsg);
    const turnKSteerJson = JSON.stringify(ctxTurnK.messages[2]);
    expect(turnKSteerJson).toContain("6s BEFORE preceding reply finished streaming");

    // Next turn: steerMsg is now historical before A2 -> MUST stay byte-identical
    const a2Msg = { role: "assistant", content: [{ type: "text", text: "A2" }], timestamp: clock + 5_000 };
    const u3Msg = { role: "user", content: [{ type: "text", text: "ok thanks" }], timestamp: clock + 10_000 };
    const [ctxTurnKPlus1] = await h.fire<any>("context_with_system", {
      type: "context_with_system",
      messages: [sysMsg, a1Msg, steerMsg, a2Msg, u3Msg],
    });
    expect(JSON.stringify(ctxTurnKPlus1.messages[2])).toBe(turnKSteerJson);
  });

  describe("Regression tests", () => {
    it("reflects mid-turn focus-out (\\x1b[O) and deadline updates immediately on pi:bearings:query", async () => {
      // Bug: pi:bearings:query previously spread ...lastTurnEvent from turn start,
      // returning stale terminalFocused / activeDeadline when queried mid-turn by pi-soundings.
      let clock = new Date(2026, 11, 15, 16, 0, 0).getTime();
      const h = createMockPiHarness({ now: () => clock, env: {}, sessionId: "sess-query-fresh" });

      await h.fire("session_start", { type: "session_start", reason: "startup" });
      h.sendTerminalInput("\x1b[I"); // focused at turn start

      await h.fire("input", { type: "input", text: "run long task", source: "interactive" });
      await h.fire("before_agent_start", {
        type: "before_agent_start",
        messageType: "user",
        prompt: "run long task",
        systemPrompt: "S",
        systemPromptOptions: {},
      });

      // Mid-turn: human unfocuses terminal and sets a deadline
      clock += 90_000;
      h.sendTerminalInput("\x1b[O");
      await h.runCommand("bearings", 'deadline +30m "evening sync"');

      h.emitBus("pi:bearings:query", { protocol: 1, requester: "pi-soundings" });
      const turnEvents = h.emittedEvents.filter((e) => e.channel === "pi:bearings:turn");
      const fresh = turnEvents[turnEvents.length - 1]?.data as any;

      expect(fresh.terminalFocused).toBe(false);
      expect(fresh.humanIdleMs).toBe(90_000);
      expect(fresh.activeDeadline?.label).toBe("evening sync");
      expect(fresh.timestamp).toBe(clock);
    });

    it("resets humanIdleMs on pi:bearings:human-active while preserving async_callback trigger attribution", async () => {
      // Dogfood catch: slash commands (/soundings tray submit) skip InputEvent and trigger a
      // custom message turn. Without pi:bearings:human-active, humanIdleMs stayed stale at 45m.
      let clock = new Date(2026, 11, 15, 16, 0, 0).getTime();
      const h = createMockPiHarness({ now: () => clock, env: {}, sessionId: "sess-soundings" });

      await h.fire("session_start", { type: "session_start", reason: "startup" });

      // Human speaks at t=0
      await h.fire("input", { type: "input", text: "work autonomously", source: "interactive" });
      await h.fire("before_agent_start", {
        type: "before_agent_start",
        messageType: "user",
        prompt: "work autonomously",
        systemPrompt: "S",
        systemPromptOptions: {},
      });

      // 45 minutes pass, human opens /soundings modal and clicks Submit
      clock += 45 * 60_000;
      h.emitBus("pi:bearings:human-active", {
        protocol: 1,
        source: "pi-soundings",
        reason: "tray_submit",
        sessionId: "sess-soundings",
        timestamp: clock,
      });
      h.emitBus("pi:bearings:trigger", {
        protocol: 1,
        source: "pi-soundings",
        kind: "async_callback",
        sender: "pi-soundings",
        sessionId: "sess-soundings",
      });

      const [res] = await h.fire<any>("before_agent_start", {
        type: "before_agent_start",
        messageType: "custom",
        message: {
          role: "custom",
          customType: "pi-soundings:resolution",
          content: "Human overrode nisi default",
          display: true,
        },
        systemPrompt: "S",
        systemPromptOptions: {},
      });

      const turnEvents = h.emittedEvents.filter((e) => e.channel === "pi:bearings:turn");
      const lastTurn = turnEvents[turnEvents.length - 1]?.data as any;
      expect(lastTurn.triggerSource).toBe("async_callback");
      expect(lastTurn.triggerSender).toBe("pi-soundings");
      expect(lastTurn.humanIdleMs).toBe(0);
      expect(res?.message?.content).toContain("trigger=async_callback (sender=pi-soundings)");
      expect(res?.message?.content).toContain("human_idle=0s");

      // Persisted state entry records updated lastHumanInteractiveAt
      const persisted = h.appendedEntries.filter((e) => e.customType === "pi-bearings.state");
      expect((persisted[persisted.length - 1]?.data as any)?.lastHumanInteractiveAt).toBe(clock);

      // Events targeting a different sessionId are ignored
      clock += 10_000;
      h.emitBus("pi:bearings:human-active", {
        protocol: 1,
        source: "pi-soundings",
        sessionId: "other-session",
        timestamp: clock,
      });
      h.emitBus("pi:bearings:query", { protocol: 1, requester: "pi-soundings" });
      const afterOther = h.emittedEvents.filter((e) => e.channel === "pi:bearings:turn");
      expect((afterOther[afterOther.length - 1]?.data as any).humanIdleMs).toBe(10_000);
    });

    it("emits live lastKeystrokeAgeMs on pi:bearings:turn and strips synthetic wake keystrokes", async () => {
      let clock = new Date(2026, 11, 15, 17, 0, 0).getTime();
      const h = createMockPiHarness({ now: () => clock, env: {}, sessionId: "sess-keys" });
      await h.fire("session_start", { type: "session_start", reason: "startup" });

      // Human types and submits prompt at t=0
      h.sendTerminalInput("build");
      await h.fire("input", { type: "input", text: "build", source: "interactive" });
      await h.fire("before_agent_start", {
        type: "before_agent_start",
        messageType: "user",
        prompt: "build",
        systemPrompt: "S",
        systemPromptOptions: {},
      });

      // 2 hours later, an automated wake types via terminal + structured trigger claim
      clock += 2 * 60 * 60_000;
      h.emitBus("pi:bearings:trigger", {
        protocol: 1,
        source: "cron-runner",
        kind: "rpc_or_cron",
        sender: "nightly",
        sessionId: "sess-keys",
      });
      h.sendTerminalInput("check status");
      await h.fire("input", { type: "input", text: "check status", source: "interactive" });
      const [wakeCap] = await h.fire<any>("before_agent_start", {
        type: "before_agent_start",
        messageType: "user",
        prompt: "check status",
        systemPrompt: "S",
        systemPromptOptions: {},
      });

      const turns = h.emittedEvents.filter((e) => e.channel === "pi:bearings:turn");
      const lastTurn = turns[turns.length - 1]?.data as any;
      expect(lastTurn.lastKeystrokeAgeMs).toBe(2 * 60 * 60_000);
      expect(wakeCap.message.content).not.toContain("keystroke=0s");

      // Now human presses a real key while reading -> pi:bearings:query reflects lastKeystrokeAgeMs=0!
      clock += 5_000;
      h.sendTerminalInput("x");
      h.emitBus("pi:bearings:query", { protocol: 1, requester: "any-consumer" });
      const afterKey = h.emittedEvents.filter((e) => e.channel === "pi:bearings:turn");
      expect((afterKey[afterKey.length - 1]?.data as any).lastKeystrokeAgeMs).toBe(0);
    });
  });

  it("supports set_bearings model agency, /bearings lock human override, typingIndicator, and opt-in typingBrakeMs", async () => {
    let clock = new Date(2026, 11, 16, 10, 0, 0).getTime();
    let sleepCalls: number[] = [];
    const h = createMockPiHarness({
      now: () => clock,
      env: { SSH_CONNECTION: "10.0.0.1 22", ZELLIJ: "0" },
      model: { promptCache: { short: 300, long: 3600 } } as never,
      sleep: async (ms) => {
        sleepCalls.push(ms);
        clock += ms;
      },
    });
    await h.fire("session_start", { type: "session_start", reason: "startup" });

    // Default: typingBrakeMs=0, typingIndicator=false -> tool_call never pauses and tool_result is untouched
    h.setEditorText("wait let me steer");
    h.sendTerminalInput("wait");
    await h.fire("tool_call", { type: "tool_call", toolCallId: "t1", toolName: "bash", input: { command: "ls" } });
    expect(sleepCalls).toHaveLength(0);
    const [untouchedRes] = await h.fire<any>("tool_result", {
      type: "tool_result",
      toolCallId: "t1",
      toolName: "bash",
      input: {},
      content: [{ type: "text", text: "ok" }],
      isError: false,
    });
    expect(untouchedRes).toBeUndefined();

    // Model enables typingIndicator + typingBrakeMs via set_bearings
    const updateRes = await h.executeTool("set_bearings", {
      mode: "verbose",
      typingIndicator: true,
      typingBrakeMs: 600,
      reason: "live pairing with active human",
    });
    expect(updateRes.details.locked).toBe(false);
    expect(updateRes.details.state.typingIndicator).toBe(true);
    expect(updateRes.details.state.typingBrakeMs).toBe(600);

    // Non-blocking typing indicator appends to tool_result and preserves structuredContent
    clock += 100;
    const [cueRes] = await h.fire<any>("tool_result", {
      type: "tool_result",
      toolCallId: "t2",
      toolName: "bash",
      input: {},
      content: [{ type: "text", text: "done" }],
      structuredContent: { ok: true },
      isError: false,
    });
    expect(cueRes?.structuredContent).toEqual({ ok: true });
    expect(cueRes?.content[1]?.text).toContain("[bearings-typing: User is currently typing in the editor");

    // Mutating tool_call pauses until typing settles (keyAge >= 600ms), while read-only tools never pause
    h.sendTerminalInput("more");
    sleepCalls = [];
    await h.fire("tool_call", { type: "tool_call", toolCallId: "t3", toolName: "read", input: { path: "a" } });
    expect(sleepCalls).toHaveLength(0);

    await h.fire("tool_call", { type: "tool_call", toolCallId: "t4", toolName: "edit", input: { path: "a" } });
    expect(sleepCalls.length).toBeGreaterThan(0);
    expect(sleepCalls.reduce((a, b) => a + b, 0)).toBe(600);

    // Human locks overrides via /bearings lock -> set_bearings refuses cleanly
    await h.runCommand("bearings", "lock");
    const lockedRes = await h.executeTool("set_bearings", {
      typingBrakeMs: 0,
      reason: "attempt override while locked",
    });
    expect(lockedRes.details.locked).toBe(true);
    expect(lockedRes.content[0].text).toContain("locked by the human");

    // /bearings doctor reports multi-line diagnostics including lock & env
    await h.runCommand("bearings", "doctor");
    const doctorMsg = h.notifications[h.notifications.length - 1]?.message ?? "";
    expect(doctorMsg).toContain("model_overrides=locked (human)");
    expect(doctorMsg).toContain("mux=zellij · ssh=true");
  });

  it("emits cacheWarmth warm -> cold transitions using ctx.model.promptCache.short", async () => {
    let clock = new Date(2026, 11, 16, 10, 0, 0).getTime();
    const h = createMockPiHarness({
      now: () => clock,
      env: {},
      model: { promptCache: { short: 300, long: 3600 } } as never,
    });
    await h.fire("session_start", { type: "session_start", reason: "startup" });

    // Assistant finishes Turn 1 at t=0
    await h.fire("message_end", {
      type: "message_end",
      message: { role: "assistant", content: [], timestamp: clock },
    });

    // Turn 2 at +2m -> warm (quiet mode suppresses identical/warm noise)
    clock += 120_000;
    await h.fire("input", { type: "input", text: "quick question", source: "interactive" });
    await h.fire("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "quick question",
      systemPrompt: "S",
      systemPromptOptions: {},
    });
    const warmTurns = h.emittedEvents.filter((e) => e.channel === "pi:bearings:turn");
    expect((warmTurns[warmTurns.length - 1]?.data as any).cacheWarmth).toBe("warm");
    expect((warmTurns[warmTurns.length - 1]?.data as any).cacheTtlSec).toBe(300);

    // Turn 3 at +6m -> crosses 5m TTL cliff -> cold capsule emitted even in quiet mode!
    clock += 6 * 60_000;
    await h.fire("input", { type: "input", text: "after coffee", source: "interactive" });
    const [coldCap] = await h.fire<any>("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "after coffee",
      systemPrompt: "S",
      systemPromptOptions: {},
    });
    expect(coldCap?.message?.content).toContain("cache=cold (>5m)");
    const coldTurns = h.emittedEvents.filter((e) => e.channel === "pi:bearings:turn");
    expect((coldTurns[coldTurns.length - 1]?.data as any).cacheWarmth).toBe("cold");
  });

  it("restores Turn-1 cacheWarmth across --resume, re-emits pi:bearings:turn on mid-run steer/wake, and wires codemode + plugin store", async () => {
    let clock = new Date(2026, 11, 16, 14, 0, 0).getTime();
    const pastAssistantTs = clock - 10 * 60_000;
    const resumedEntries: SessionEntry[] = [
      {
        type: "message",
        id: "u0",
        parentId: null,
        timestamp: new Date(pastAssistantTs - 30_000).toISOString(),
        message: { role: "user", content: [{ type: "text", text: "earlier task" }], timestamp: pastAssistantTs - 30_000 } as never,
      },
      {
        type: "message",
        id: "a0",
        parentId: "u0",
        timestamp: new Date(pastAssistantTs).toISOString(),
        message: { role: "assistant", content: [{ type: "text", text: "earlier reply" }], timestamp: pastAssistantTs } as never,
      },
    ];

    const h = createMockPiHarness({
      now: () => clock,
      env: {},
      sessionId: "sess-v030",
      initialEntries: resumedEntries,
      model: { provider: "anthropic", id: "claude-opus-5.5", promptCache: { short: 300, long: 3600 } } as never,
      config: {
        triggerPatterns: [
          { pattern: /^\[wake(?:\s+from\s+([^\s\]:\n]+))?\]/i, kind: "peer_wake" },
        ],
      },
    });

    await h.fire("session_start", { type: "session_start", reason: "resume" });
    expect(h.emittedEvents.some((e) => e.channel === "pi:bearings:providers:query")).toBe(true);

    // Turn 1 after --resume immediately detects cache=cold (>5m) without needing a new assistant message first!
    await h.fire("input", { type: "input", text: "resume work", source: "interactive" });
    const [resumeCap] = await h.fire<any>("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "resume work",
      systemPrompt: "S",
      systemPromptOptions: {},
    });
    expect(resumeCap.message.content).toContain("cache=cold (>5m)");

    // Initial user message_end finishes
    await h.fire("message_end", {
      type: "message_end",
      message: { role: "user", content: [{ type: "text", text: "resume work" }], timestamp: clock },
    });

    // Assistant reply ends at t+10s; mid-run peer wake steer was queued at t+4s (6s overlap)
    const steerTs = clock + 4_000;
    clock += 10_000;
    await h.fire("message_end", {
      type: "message_end",
      message: { role: "assistant", content: [], timestamp: clock - 10_000 },
    });

    const beforeMidRunCount = h.emittedEvents.filter((e) => e.channel === "pi:bearings:turn").length;
    await h.fire("message_end", {
      type: "message_end",
      message: { role: "user", content: [{ type: "text", text: "[wake from peer] stop & pivot" }], timestamp: steerTs },
    });
    const afterMidRunTurns = h.emittedEvents.filter((e) => e.channel === "pi:bearings:turn");
    expect(afterMidRunTurns.length).toBe(beforeMidRunCount + 1);
    const midRunEvent = afterMidRunTurns[afterMidRunTurns.length - 1]?.data as any;
    expect(midRunEvent.triggerSource).toBe("peer_wake");
    expect(midRunEvent.triggerSender).toBe("peer");
    expect(midRunEvent.queuedBeforePrevEndMs).toBe(6_000);
    expect(midRunEvent.humanPresent).toBe(true);

    // External plugin contributes state -> stored silently until opted in via set_bearings
    h.emitBus("pi:bearings:contribute", {
      protocol: 1,
      id: "pi-tribune",
      key: "verdicts",
      kind: "set",
      summary: "magistrate=ok",
      details: { allowCount: 4 },
      timestamp: clock,
    });

    const tel = await h.executeTool("bearings_telemetry", {});
    expect(tel.structuredContent.externalStore).toHaveLength(1);
    expect(tel.structuredContent.snapshot.provenance.sessionId).toBe("sess-v030");

    const calc = await h.executeTool("bearings_time_calc", {
      ops: [{ op: "delta", from: pastAssistantTs, to: clock }],
    });
    expect(calc.structuredContent.results[0].compact).toBe("10m");

    const timelog = await h.executeTool("bearings_timelog", { includePreview: true });
    expect(timelog.structuredContent.totalEntries).toBe(2);

    // Opt into pi-tribune + pi_version via set_bearings -> next turn capsule renders both
    await h.executeTool("set_bearings", {
      externalSignals: ["pi-gear", "pi-tribune"],
      capsuleAtoms: ["trigger", "pi_version", "external"],
      reason: "surface tribune state & pi version",
    });
    clock += 20_000;
    await h.fire("input", { type: "input", text: "check state", source: "interactive" });
    const [customCap] = await h.fire<any>("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "check state",
      systemPrompt: "S",
      systemPromptOptions: {},
    });
    expect(customCap.message.content).toContain("pi-tribune.verdicts=magistrate=ok");
    expect(customCap.message.content).toContain("pi=");
  });

  it("packages skills/bearings-agency/SKILL.md in npm tarball with valid agentskills frontmatter", () => {
    const skillRaw = readFileSync(new URL("../skills/bearings-agency/SKILL.md", import.meta.url), "utf8");
    const fm = /^---\n([\s\S]*?)\n---/.exec(skillRaw);
    expect(fm).not.toBeNull();
    const lines = fm![1]!.split("\n");
    expect(lines.some((l) => l === "name: bearings-agency")).toBe(true);
    const descLine = lines.find((l) => l.startsWith("description: "));
    expect(descLine).toBeDefined();
    expect(descLine!.length).toBeLessThanOrEqual(1024);

    // Verify the packed tarball itself carries skills/bearings-agency/SKILL.md (Shipwright rule 1).
    // Regression note: npm <=11 returns `[{ files }]`, while npm 12+ (`npm@latest` in release.yml)
    // returns an object keyed by package name `{ "pi-bearings": { files } }`.
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
      name: string;
    };
    const packOut = execFileSync("npm", ["pack", "--dry-run", "--json"], { encoding: "utf8" });
    type PackEntry = { files?: Array<{ path: string }> };
    const parsed = JSON.parse(packOut) as PackEntry[] | PackEntry | Record<string, PackEntry>;
    const entry: PackEntry | undefined = Array.isArray(parsed)
      ? parsed[0]
      : "files" in parsed && Array.isArray(parsed.files)
        ? (parsed as PackEntry)
        : (parsed as Record<string, PackEntry>)[pkg.name];
    const filePaths = entry?.files?.map((f) => f.path) ?? [];
    expect(filePaths).toContain("skills/bearings-agency/SKILL.md");
    expect(filePaths).toContain("docs/assets/pi-bearings-bronze-16-9.png");
    expect(filePaths).toContain("docs/assets/pi-bearings-bronze-cropped.png");
  });

  it("MX-20261217-193852-44C535: surfaces intervening_non_human and draft_started=before_prev_turn without false positives on abandoned drafts", async () => {
    let clock = new Date(2026, 11, 17, 0, 0, 0).getTime();
    const h = createMockPiHarness({
      now: () => clock,
      env: {},
      sessionId: "sess-mx-44c535",
      config: {
        triggerPatterns: [
          { pattern: /^\[wake(?:\s+from\s+([^\s\]:\n]+))?\]/i, kind: "peer_wake" },
        ],
      },
    });

    await h.fire("session_start", { type: "session_start", reason: "startup" });

    // T0: Human interactive turn
    await h.fire("input", { type: "input", text: "analyze A", source: "interactive" });
    await h.fire("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "analyze A",
      systemPrompt: "S",
      systemPromptOptions: {},
    });
    await h.fire("message_end", {
      type: "message_end",
      message: { role: "assistant", content: [], timestamp: clock },
    });

    // T0 + 14h 08m: Recognized non-human peer wake runs and finishes at T0 + 14h 18m
    clock += 14 * 60 * 60_000 + 8 * 60_000;
    await h.fire("input", { type: "input", text: "[wake from peer] status check", source: "interactive" });
    const [wakeCap] = await h.fire<any>("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "[wake from peer] status check",
      systemPrompt: "S",
      systemPromptOptions: {},
    });
    // Agent-only turns emit 0 intervening_non_human tokens
    expect(wakeCap.message.content).not.toContain("intervening_non_human");

    clock += 10 * 60_000;
    await h.fire("message_end", {
      type: "message_end",
      message: { role: "assistant", content: [], timestamp: clock - 10 * 60_000 },
    });

    // T0 + 14h 29m (11m after automated turn settled): human submits reply to T0!
    clock += 11 * 60_000;
    await h.fire("input", { type: "input", text: "looks good on A", source: "interactive" });
    const [resumedCap] = await h.fire<any>("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "looks good on A",
      systemPrompt: "S",
      systemPromptOptions: {},
    });
    expect(resumedCap.message.content).toContain("trigger=human_interactive");
    expect(resumedCap.message.content).toContain("intervening_non_human=1 (11m_ago)");

    const turnEvents = h.emittedEvents.filter((e) => e.channel === "pi:bearings:turn");
    const lastTurn = turnEvents[turnEvents.length - 1]?.data as any;
    expect(lastTurn.interveningNonHumanTurns).toBe(1);
    expect(lastTurn.interveningNonHumanAgeMs).toBe(11 * 60_000);

    // Next normal 1-on-1 human turn has 0 intervening_non_human clutter
    clock += 5_000;
    await h.fire("message_end", {
      type: "message_end",
      message: { role: "assistant", content: [], timestamp: clock - 5_000 },
    });
    clock += 5_000;
    await h.fire("input", { type: "input", text: "follow up", source: "interactive" });
    const [normalCap] = await h.fire<any>("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "follow up",
      systemPrompt: "S",
      systemPromptOptions: {},
    });
    if (normalCap) {
      expect(normalCap.message.content).not.toContain("intervening_non_human");
      expect(normalCap.message.content).not.toContain("draft_started");
    }

    // Draft-inception crossing test:
    // 1. Abandoned draft (>0 then back to 0) must NOT false-positive
    h.setEditorText("abandoned");
    h.sendTerminalInput("abandoned");
    await Promise.resolve();
    h.setEditorText("");
    h.sendTerminalInput("\x7f");
    await Promise.resolve();

    await h.fire("message_end", {
      type: "message_end",
      message: { role: "assistant", content: [], timestamp: clock },
    });

    clock += 10_000;
    await h.fire("input", { type: "input", text: "fresh thought", source: "interactive" });
    const [freshCap] = await h.fire<any>("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "fresh thought",
      systemPrompt: "S",
      systemPromptOptions: {},
    });
    if (freshCap) {
      expect(freshCap.message.content).not.toContain("draft_started");
    }

    // 2. Real draft started BEFORE preceding assistant turn ends, submitted AFTER it settled
    clock += 5_000;
    h.setEditorText("started early");
    h.sendTerminalInput("started early");
    await Promise.resolve();

    clock += 10_000;
    await h.fire("message_end", {
      type: "message_end",
      message: { role: "assistant", content: [], timestamp: clock - 10_000 },
    });

    clock += 30_000; // submitted 30s AFTER assistant finished streaming (queued_mid_stream is null!)
    h.setEditorText("");
    await h.fire("input", { type: "input", text: "started early", source: "interactive" });
    const [draftCrossCap] = await h.fire<any>("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "started early",
      systemPrompt: "S",
      systemPromptOptions: {},
    });
    expect(draftCrossCap.message.content).toContain("draft_started=before_prev_turn");
    expect(draftCrossCap.message.content).not.toContain("queued_mid_stream");
  });

  it("emits throttled pi:bearings:human-presence edges on focus_in and keystroke bursts so sibling extensions avoid onTerminalInput", async () => {
    let clock = 10_000_000;
    const h = createMockPiHarness({ now: () => clock, env: {}, sessionId: "sess-presence-edge" });
    await h.fire("session_start", { type: "session_start", reason: "startup" });

    // 1. Focus-in edge fires immediately on null/false -> true transition
    h.sendTerminalInput("\x1b[I");
    let pulses = h.emittedEvents
      .filter((e) => e.channel === "pi:bearings:human-presence")
      .map((e) => e.data as any);
    expect(pulses).toHaveLength(1);
    expect(pulses[0]).toMatchObject({
      protocol: 1,
      source: "pi-bearings",
      sessionId: "sess-presence-edge",
      kind: "focus_in",
      terminalFocused: true,
    });

    // Repeated \x1b[I while already focused does NOT emit duplicate focus_in
    clock += 10_000;
    h.sendTerminalInput("\x1b[I");
    pulses = h.emittedEvents.filter((e) => e.channel === "pi:bearings:human-presence").map((e) => e.data as any);
    expect(pulses).toHaveLength(1);

    // 2. First keystroke emits `keystroke` pulse; rapid follow-ups within 60s cooldown are throttled
    clock += 1_000;
    h.sendTerminalInput("a");
    clock += 500;
    h.sendTerminalInput("b");
    clock += 500;
    h.sendTerminalInput("c");
    pulses = h.emittedEvents.filter((e) => e.channel === "pi:bearings:human-presence").map((e) => e.data as any);
    expect(pulses).toHaveLength(2);
    expect(pulses[1]).toMatchObject({ kind: "keystroke", lastKeystrokeAgeMs: 0 });

    // 3. Past 60s cooldown, next keystroke emits another pulse
    clock += 61_000;
    h.sendTerminalInput("d");
    pulses = h.emittedEvents.filter((e) => e.channel === "pi:bearings:human-presence").map((e) => e.data as any);
    expect(pulses).toHaveLength(3);
    expect(pulses[2]?.kind).toBe("keystroke");

    // 4. Focus-out then focus-in again after cooldown fires focus_in
    h.sendTerminalInput("\x1b[O");
    clock += 6_000;
    h.sendTerminalInput("\x1b[I");
    pulses = h.emittedEvents.filter((e) => e.channel === "pi:bearings:human-presence").map((e) => e.data as any);
    expect(pulses).toHaveLength(4);
    expect(pulses[3]?.kind).toBe("focus_in");
  });

  it("advertises capabilities:['visibility-human'] and isolates visibility:'human' from capsules, codemode, and details:snapshot", async () => {
    let clock = 20_000_000;
    const h = createMockPiHarness({ now: () => clock, env: {}, sessionId: "sess-vis-human" });

    // Query before session_start (simulates extension loaded earlier firing pi:bearings:query in session_start)
    h.emitBus("pi:bearings:query", { protocol: 1, requester: "pi-tribune", sessionId: "sess-vis-human" });
    const queryReply = h.emittedEvents.filter((e) => e.channel === "pi:bearings:turn").pop()?.data as any;
    expect(queryReply?.capabilities).toContain("visibility-human");

    await h.fire("session_start", { type: "session_start", reason: "startup" });
    const providersQuery = h.emittedEvents
      .filter((e) => e.channel === "pi:bearings:providers:query")
      .pop()?.data as any;
    expect(providersQuery?.capabilities).toContain("visibility-human");

    // Contribute both a public ("all") and a sealed ("human") entry
    h.emitBus("pi:bearings:contribute", {
      protocol: 1,
      id: "pi-tribune",
      key: "magistrate",
      visibility: "all",
      summary: "allow=4",
      sessionId: "sess-vis-human",
      timestamp: clock,
    });
    h.emitBus("pi:bearings:contribute", {
      protocol: 1,
      id: "pi-tribune",
      key: "sealed",
      visibility: "human",
      summary: "wouldFlipIf=SEALED_TEST_SECRET",
      details: { secretProbe: "path_stat_evidence" },
      sessionId: "sess-vis-human",
      timestamp: clock,
    });

    await h.executeTool("set_bearings", {
      externalSignals: true,
      mode: "verbose",
      reason: "test visibility isolation",
    });

    await h.fire("input", { type: "input", text: "hello", source: "interactive" });
    const [capRes] = await h.fire<any>("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "hello",
      systemPrompt: "S",
      systemPromptOptions: {},
    });

    // 1. Capsule text & persisted details:snapshot MUST NOT contain the human-only secret
    expect(capRes.message.content).toContain("pi-tribune.magistrate=allow=4");
    expect(capRes.message.content).not.toContain("SEALED_TEST_SECRET");
    expect(JSON.stringify(capRes.message.details)).not.toContain("SEALED_TEST_SECRET");
    expect(JSON.stringify(capRes.message.details)).not.toContain("path_stat_evidence");

    // 2. codemode bearings_telemetry MUST NOT expose the human-only secret in snapshot or externalStore
    const tel = await h.executeTool("bearings_telemetry", {});
    expect(tel.structuredContent.externalStore).toHaveLength(1);
    expect(JSON.stringify(tel.structuredContent)).not.toContain("SEALED_TEST_SECRET");
    expect(JSON.stringify(tel.structuredContent)).not.toContain("path_stat_evidence");

    // 3. pi:bearings:turn carries capabilities
    const latestTurn = h.emittedEvents.filter((e) => e.channel === "pi:bearings:turn").pop()?.data as any;
    expect(latestTurn?.capabilities).toContain("visibility-human");

    // 4. /bearings doctor DOES surface the human-only entry cleanly
    await h.runCommand("bearings", "doctor");
    const doc = notificationsLast(h) ?? "";
    expect(doc).toContain("store_plugins: pi-tribune.magistrate=allow=4");
    expect(doc).toContain("store_plugins_human: pi-tribune.sealed=wouldFlipIf=SEALED_TEST_SECRET");
  });
});

function notificationsLast(h: ReturnType<typeof createMockPiHarness>): string | undefined {
  return h.notifications[h.notifications.length - 1]?.message;
}
