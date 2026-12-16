import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BEARINGS_STATUS_KEY, loadBearingsConfig } from "../src/index.ts";
import { createMockPiHarness } from "./helpers/mock-pi.ts";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-bearings-config-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("loadBearingsConfig & general user configuration", () => {
  it("layers project .pi/bearings.json over global agent bearings.json and skips invalid regexes", () => {
    const agentDir = makeTempDir();
    const cwd = makeTempDir();
    fs.mkdirSync(path.join(cwd, ".pi"), { recursive: true });

    fs.writeFileSync(
      path.join(agentDir, "bearings.json"),
      JSON.stringify({
        mode: "verbose",
        footerStatus: true,
        slowToolThresholdMs: 5000,
        triggerPatterns: [
          { pattern: "^\\[github-bot\\]", kind: "async_callback" },
          { pattern: "[invalid(", kind: "rpc_or_cron" },
        ],
      }),
    );

    fs.writeFileSync(
      path.join(cwd, ".pi", "bearings.json"),
      JSON.stringify({
        footerStatus: false,
        cacheWarmingConditioning: false,
        cacheWarmthCues: false,
        typingIndicator: true,
        typingBrakeMs: 99999,
        lockModelOverrides: true,
        triggerPatterns: [{ pattern: "^\\[ci-runner\\]", kind: "rpc_or_cron" }],
      }),
    );

    const cfg = loadBearingsConfig({ agentDir, cwd });
    expect(cfg.mode).toBe("verbose");
    expect(cfg.footerStatus).toBe(false);
    expect(cfg.cacheWarmingConditioning).toBe(false);
    expect(cfg.cacheWarmthCues).toBe(false);
    expect(cfg.typingIndicator).toBe(true);
    expect(cfg.typingBrakeMs).toBe(4_000);
    expect(cfg.lockModelOverrides).toBe(true);
    expect(cfg.slowToolThresholdMs).toBe(5000);
    expect(cfg.loadedPaths).toHaveLength(2);
    // Project patterns + valid global patterns compiled; invalid regex skipped
    expect(cfg.triggerPatterns).toHaveLength(2);
    expect(cfg.triggerPatterns[0]?.kind).toBe("rpc_or_cron");
    expect(cfg.triggerPatterns[1]?.kind).toBe("async_callback");
  });

  it("honors footerStatus=false, cacheWarmingConditioning=false, and custom triggerPatterns in extension runtime", async () => {
    const agentDir = makeTempDir();
    const cwd = makeTempDir();
    fs.mkdirSync(path.join(cwd, ".pi"), { recursive: true });
    fs.writeFileSync(
      path.join(cwd, ".pi", "bearings.json"),
      JSON.stringify({
        footerStatus: false,
        cacheWarmingConditioning: false,
        triggerPatterns: [{ pattern: "^\\[linear-webhook(?:\\s+from\\s+([^\\]]+))?\\]", kind: "async_callback" }],
      }),
    );

    let clock = 10_000_000;
    const h = createMockPiHarness({ now: () => clock, agentDir, cwd, env: {} });
    await h.fire("session_start", { type: "session_start", reason: "startup" });

    // Footer status suppressed when footerStatus=false
    await h.fire("message_end", {
      type: "message_end",
      message: { role: "assistant", content: [], timestamp: clock },
    });
    const nonCleared = h.statuses.filter((s) => s.key === BEARINGS_STATUS_KEY && s.text !== undefined);
    expect(nonCleared).toHaveLength(0);

    // Custom trigger pattern classifies non-human webhook cleanly
    await h.fire("input", {
      type: "input",
      text: "[linear-webhook from bot] issue updated",
      source: "interactive",
    });
    const [res] = await h.fire<any>("before_agent_start", {
      type: "before_agent_start",
      messageType: "user",
      prompt: "[linear-webhook from bot] issue updated",
      systemPrompt: "S",
      systemPromptOptions: {},
    });
    expect(res.message.content).toContain("trigger=async_callback (sender=bot)");

    // cache_warming_decision returns undefined when conditioning is disabled
    const [cw] = await h.fire("cache_warming_decision", {
      type: "cache_warming_decision",
      warmCost: 0.01,
      missCost: 0.5,
      continuationProbability: 0.15,
      action: "stop",
    });
    expect(cw).toBeUndefined();
  });
});
