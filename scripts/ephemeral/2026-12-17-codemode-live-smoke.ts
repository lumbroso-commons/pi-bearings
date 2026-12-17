/**
 * Context: Ephemeral diagnostic verifying pi-bearings's `exposure: "codemode"` namespace
 * (`bearings_time_calc`, `bearings_timelog`, `bearings_telemetry`) inside Pi v1.8.0's real
 * QuickJS `codemode` sandbox (`createAgentSession` + `createCodemodeExtension`).
 */
import {
  DefaultResourceLoader,
  SessionManager,
  SettingsManager,
  createAgentSession,
  createCodemodeExtension,
  getAgentDir,
} from "../../node_modules/@earendil-works/pi-coding-agent/dist/index.js";
import piBearingsExtension from "../../src/index.ts";

async function main() {
  const cwd = process.cwd();
  const sm = SessionManager.inMemory(cwd);
  sm.appendMessage({
    role: "user",
    content: [{ type: "text", text: "Seed turn for timelog smoke test" }],
    timestamp: Date.now() - 120_000,
  });
  sm.appendMessage({
    role: "assistant",
    provider: "openrouter",
    model: "google/gemini-4-hydrogen",
    api: "openai-completions",
    usage: { input: 10, output: 10, cacheRead: 0, cacheWrite: 0, totalTokens: 20, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    stopReason: "stop",
    content: [{ type: "text", text: "Done." }],
    timestamp: Date.now() - 60_000,
  });

  const agentDir = getAgentDir();
  const settingsManager = SettingsManager.inMemory();
  const resourceLoader = new DefaultResourceLoader({
    cwd,
    agentDir,
    settingsManager,
    extensionFactories: [piBearingsExtension, createCodemodeExtension()],
    noExtensions: true,
    noSkills: true,
    noPromptTemplates: true,
    noThemes: true,
  });
  await resourceLoader.reload();

  const { session } = await createAgentSession({
    cwd,
    agentDir,
    sessionManager: sm,
    settingsManager,
    resourceLoader,
    tools: ["+codemode"],
  });

  await session.bindExtensions({ mode: "print" });

  // Confirm bearings_* tools are hidden from direct declaration (exposure: "codemode")
  // while `codemode` itself IS active.
  const activeToolNames = session.getActiveToolNames();
  console.log("activeToolNames:", activeToolNames);
  if (
    activeToolNames.includes("bearings_time_calc") ||
    activeToolNames.includes("bearings_timelog") ||
    activeToolNames.includes("bearings_telemetry")
  ) {
    throw new Error("Expected bearings codemode tools to stay hidden from direct activeTools!");
  }
  if (!activeToolNames.includes("codemode")) {
    throw new Error("Expected codemode tool to be active when +codemode is enabled!");
  }

  // Execute a real QuickJS codemode script through Pi's codemode tool executor
  const codemodeTool = session.agent.state.tools.find((t) => t.name === "codemode");
  if (!codemodeTool) throw new Error("codemode tool not bound on agent.state.tools");

  const script = `
    const docs = await api("bearings");
    const calc = await tools.bearings_time_calc({
      ops: [
        { op: "now", timeZone: "America/New_York" },
        { op: "delta", from: Date.now() - 90 * 60000, to: Date.now() }
      ]
    });
    const log = await tools.bearings_timelog({ includePreview: true });
    const tel = await tools.bearings_telemetry({});
    return {
      hasBearingsApiDocs: docs.includes("bearings_time_calc") && docs.includes("bearings_timelog"),
      calcCompactDelta: calc.results[1].compact,
      timelogEntries: log.totalEntries,
      firstOrigin: log.entries[0]?.origin,
      sessionId: tel.snapshot.provenance.sessionId,
      piVersion: tel.snapshot.provenance.piVersion
    };
  `;

  const outcome = await codemodeTool.execute("cm-smoke-1", { code: script });
  console.log("codemode result:", JSON.stringify(outcome.content, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

/*
 * Outcome (2026-12-17):
 * Executed via `./node_modules/.bin/jiti scripts/ephemeral/2026-12-17-codemode-live-smoke.ts`.
 * Verified:
 *   1. `bearings_time_calc`, `bearings_timelog`, `bearings_telemetry` stay hidden from `activeToolNames`
 *      (`['read', 'bash', 'edit', 'write', 'codemode', 'set_bearings', 'report_bearings_feedback']`).
 *   2. Inside Pi's real QuickJS `codemode` sandbox (`0.1s` wall time):
 *      - `await api("bearings")` returned namespace docs (`hasBearingsApiDocs: true`),
 *      - `tools.bearings_time_calc` computed `calcCompactDelta: "1h 30m"`,
 *      - `tools.bearings_timelog` returned `timelogEntries: 2`, `firstOrigin: "human"`,
 *      - `tools.bearings_telemetry` returned `sessionId` and `piVersion: "1.10.0"`.
 */
