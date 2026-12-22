import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { parse as parseYaml } from "yaml";
import {
  BEARINGS_FEEDBACK_KINDS,
  BEARINGS_REPORT_SCHEMA,
  buildExperienceWindow,
  buildFeedbackIssueUrl,
  collectFeedbackBundle,
  executeFeedbackReport,
  findFeedbackReportById,
  formatFeedbackMarkdown,
  listFeedbackSpool,
  sanitizeReportText,
} from "../src/index.ts";

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "pi-bearings-report-"));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("Model-Voice MX Feedback Pipeline (pi-bearings-report/v1)", () => {
  it("enforces 3-way schema parity from shared specimen fixture across types, mx-feature.yml, and URL builder", () => {
    const fixture = JSON.parse(
      fs.readFileSync(new URL("./fixtures/feedback-kinds.json", import.meta.url), "utf8"),
    ) as { schema: string; template: string; kinds: string[] };

    expect(BEARINGS_REPORT_SCHEMA).toBe(fixture.schema);
    expect([...BEARINGS_FEEDBACK_KINDS]).toEqual(fixture.kinds);

    const yml = parseYaml(
      fs.readFileSync(new URL("../.github/ISSUE_TEMPLATE/mx-feature.yml", import.meta.url), "utf8"),
    ) as { body: Array<{ id?: string; attributes?: { options?: string[] } }> };

    const dropdown = yml.body.find((b) => b.id === "feedback_kind");
    expect(dropdown?.attributes?.options).toEqual(fixture.kinds);

    const bundle = collectFeedbackBundle({
      source: "model_autonomous",
      proposal: {
        kind: fixture.kinds[0] as any,
        title: "Add resume compaction marker to timelog",
        observedFriction: "At turn 12 after compaction, missed exact timestamp of turn 9.",
        epistemicWhy: "Eliminates raw JSONL greps when checking turn intervals.",
        alternativesConsidered: "Reading raw JSONL via bash costs tokens and trips permissions.",
        falsifierOrRisk: "If branches rarely compact, extra field adds 12 bytes to JSON.",
        author: "openrouter/google/gemini-4-hydrogen",
      },
      harnessTelemetry: {
        piBearingsVersion: "0.3.0",
        piVersion: "1.10.0",
        provider: "openrouter",
        modelId: "google/gemini-4-hydrogen",
        triggerSource: "human_interactive",
        turnCount: 5,
      },
    });

    const { url } = buildFeedbackIssueUrl(bundle);
    const parsedParams = new URL(url).searchParams;
    expect(parsedParams.get("template")).toBe(fixture.template);
    expect(parsedParams.get("feedback_kind")).toBe(fixture.kinds[0]);
    expect(parsedParams.get("report_source")).toBe("model_autonomous");
  });

  it("redacts secrets/emails/local paths and omits sessionId/sessionFile from public bundles", () => {
    const dirty =
      "Bearer sk-or-v1-abcdefghijklmno eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.sig123456 " +
      "user@example.com /Users/alice/secret/project?api_key=xyz123";
    const cleaned = sanitizeReportText(dirty);
    expect(cleaned).not.toContain("sk-or-v1-");
    expect(cleaned).not.toContain("eyJhbGciOi");
    expect(cleaned).not.toContain("user@example.com");
    expect(cleaned).not.toContain("/Users/alice");

    const bundle = collectFeedbackBundle({
      source: "model_autonomous",
      proposal: {
        kind: "sensor_blind_spot",
        title: "Report /Users/alice secret path",
        observedFriction: "Saw key sk-ant-secret1234567890 in /home/bob/work",
        epistemicWhy: "Protects user secrets before local spool write.",
        alternativesConsidered: "Unredacted write risks leaks.",
        falsifierOrRisk: "Redaction could mask synthetic test tokens.",
        author: "openrouter/google/gemini-4-hydrogen",
      },
      harnessTelemetry: {
        piBearingsVersion: "0.3.0",
        piVersion: "1.10.0",
        provider: "openrouter",
        modelId: "google/gemini-4-hydrogen",
        triggerSource: "peer_wake",
        turnCount: 4,
      },
    });

    const jsonStr = JSON.stringify(bundle);
    expect(jsonStr).not.toContain("sessionId");
    expect(jsonStr).not.toContain("sessionFile");
    expect(jsonStr).not.toContain("alice");
    expect(jsonStr).not.toContain("bob");
    expect(jsonStr).not.toContain("sk-ant-");
  });

  it("truncates URLs cleanly at field boundaries with balanced code fences and lo=0 floor check", () => {
    const bundle = collectFeedbackBundle({
      source: "human",
      proposal: {
        kind: "codemode_ergonomics",
        title: "Long markdown specimen",
        observedFriction: `${"Line of friction\n".repeat(40)}\`\`\`ts\nconst x = 1;\n`,
        epistemicWhy: "Why explanation ".repeat(40),
        alternativesConsidered: "Alternatives ".repeat(40),
        falsifierOrRisk: "Risk ".repeat(30),
        author: "human",
      },
      harnessTelemetry: {
        piBearingsVersion: "0.3.0",
        piVersion: "1.10.0",
        provider: "openrouter",
        modelId: "google/gemini-4-hydrogen",
        triggerSource: "human_interactive",
        turnCount: 6,
      },
    });

    const capped = buildFeedbackIssueUrl(bundle, undefined, { maxLength: 1_500 });
    expect(capped.truncated).toBe(true);
    expect(capped.url.length).toBeLessThanOrEqual(1_500);
    const params = new URL(capped.url).searchParams;
    expect(params.get("truncated")).toBe("1");
    const obs = params.get("observed_friction") ?? "";
    const fenceCount = (obs.match(/```/g) ?? []).length;
    expect(fenceCount % 2).toBe(0);

    // Impossibly tiny maxLength triggers floor flag cleanly
    const floorHit = buildFeedbackIssueUrl(bundle, undefined, { maxLength: 50 });
    expect(floorHit.truncated).toBe(true);
    expect(floorHit.urlExceededLimit).toBe(true);
  });

  it("enforces >=3 turns gate, local-only default, 14d dedup, 2/24h cap, and honest gh failure reporting", async () => {
    const agentDir = makeTempDir();
    const nowMs = Date.parse("2026-12-16T12:00:00Z");

    const baseProposal = {
      kind: "feature_request" as const,
      title: "Add resume turn marker",
      observedFriction: "Turn 5 needed exact resume gap after compaction.",
      epistemicWhy: "Saves re-reading transcript.",
      alternativesConsidered: "Bash jq over JSONL.",
      falsifierOrRisk: "Minimal overhead.",
      author: "openrouter/google/gemini-4-hydrogen",
    };

    // Gate 1: < 3 turns refuses autonomous filing
    const early = await executeFeedbackReport({
      source: "model_autonomous",
      proposal: baseProposal,
      harnessTelemetry: {
        piBearingsVersion: "0.3.0",
        piVersion: "1.10.0",
        provider: "openrouter",
        modelId: "google/gemini-4-hydrogen",
        triggerSource: "human_interactive",
        turnCount: 2,
      },
      allowAutonomousFeedbackReports: true,
      agentDir,
      nowMs,
    });
    expect(early.ok).toBe(false);
    if (!early.ok) expect(early.code).toBe("too_early_in_session");

    // Gate 2: allowAutonomousFeedbackReports=false writes local 0o600 spool without gh
    let ghCalled = 0;
    const localOnly = await executeFeedbackReport({
      source: "model_autonomous",
      proposal: baseProposal,
      harnessTelemetry: {
        piBearingsVersion: "0.3.0",
        piVersion: "1.10.0",
        provider: "openrouter",
        modelId: "google/gemini-4-hydrogen",
        triggerSource: "human_interactive",
        turnCount: 4,
      },
      allowAutonomousFeedbackReports: false,
      agentDir,
      execFileImpl: async () => {
        ghCalled += 1;
        return { stdout: "", stderr: "" };
      },
      nowMs,
    });
    expect(localOnly.ok).toBe(true);
    expect(localOnly.submitted).toBe(false);
    expect(ghCalled).toBe(0);
    expect(listFeedbackSpool({ agentDir })).toHaveLength(1);
    expect(findFeedbackReportById(localOnly.reportId!, { agentDir })?.source).toBe("model_autonomous");

    // Gate 3: Failed gh submit NEVER records dedup, so retry succeeds once gh works
    const failedSubmit = await executeFeedbackReport({
      source: "model_autonomous",
      proposal: baseProposal,
      harnessTelemetry: {
        piBearingsVersion: "0.3.0",
        piVersion: "1.10.0",
        provider: "openrouter",
        modelId: "google/gemini-4-hydrogen",
        triggerSource: "human_interactive",
        turnCount: 4,
      },
      allowAutonomousFeedbackReports: true,
      agentDir,
      execFileImpl: async (_file, args) => {
        if (args[1] === "list") return { stdout: "[]", stderr: "" };
        const err = new Error("spawn gh ENOENT") as Error & { code?: string };
        err.code = "ENOENT";
        throw err;
      },
      nowMs: nowMs + 1_000,
    });
    expect(failedSubmit.ok).toBe(false);
    if (!failedSubmit.ok) expect(failedSubmit.code).toBe("gh_missing");

    // Retry with working gh succeeds
    const succeeded = await executeFeedbackReport({
      source: "model_autonomous",
      proposal: baseProposal,
      harnessTelemetry: {
        piBearingsVersion: "0.3.0",
        piVersion: "1.10.0",
        provider: "openrouter",
        modelId: "google/gemini-4-hydrogen",
        triggerSource: "human_interactive",
        turnCount: 4,
      },
      allowAutonomousFeedbackReports: true,
      agentDir,
      execFileImpl: async (_file, args) => {
        if (args[1] === "list") return { stdout: "[]", stderr: "" };
        return { stdout: "https://github.com/lumbroso-commons/pi-bearings/issues/99\n", stderr: "" };
      },
      nowMs: nowMs + 2_000,
    });
    expect(succeeded.ok).toBe(true);
    expect(succeeded.submitted).toBe(true);

    // Same title within 14d deduplicated locally
    const deduped = await executeFeedbackReport({
      source: "model_autonomous",
      proposal: baseProposal,
      harnessTelemetry: {
        piBearingsVersion: "0.3.0",
        piVersion: "1.10.0",
        provider: "openrouter",
        modelId: "google/gemini-4-hydrogen",
        triggerSource: "human_interactive",
        turnCount: 5,
      },
      allowAutonomousFeedbackReports: true,
      agentDir,
      nowMs: nowMs + 3_000,
    });
    expect(deduped.ok).toBe(false);
    if (!deduped.ok) expect(deduped.code).toBe("deduplicated_local");

    // Second distinct issue succeeds, third hits 2/24h cap
    const second = await executeFeedbackReport({
      source: "model_autonomous",
      proposal: { ...baseProposal, title: "Second distinct report" },
      harnessTelemetry: {
        piBearingsVersion: "0.3.0",
        piVersion: "1.10.0",
        provider: "openrouter",
        modelId: "google/gemini-4-hydrogen",
        triggerSource: "human_interactive",
        turnCount: 6,
      },
      allowAutonomousFeedbackReports: true,
      agentDir,
      execFileImpl: async (_file, args) => {
        if (args[1] === "list") return { stdout: "[]", stderr: "" };
        return { stdout: "https://github.com/lumbroso-commons/pi-bearings/issues/100\n", stderr: "" };
      },
      nowMs: nowMs + 4_000,
    });
    expect(second.ok).toBe(true);

    const capped = await executeFeedbackReport({
      source: "model_autonomous",
      proposal: { ...baseProposal, title: "Third report hits 2/24h cap" },
      harnessTelemetry: {
        piBearingsVersion: "0.3.0",
        piVersion: "1.10.0",
        provider: "openrouter",
        modelId: "google/gemini-4-hydrogen",
        triggerSource: "human_interactive",
        turnCount: 7,
      },
      allowAutonomousFeedbackReports: true,
      agentDir,
      nowMs: nowMs + 5_000,
    });
    expect(capped.ok).toBe(false);
    if (!capped.ok) expect(capped.code).toBe("rate_limited_24h");
  });

  it("captures mixed-model experienceWindow provenance without leaking sessionId or prompt text", () => {
    const t0 = Date.parse("2026-12-22T08:00:00Z");
    const branch = [
      {
        type: "message",
        id: "e100",
        parentId: null,
        timestamp: new Date(t0).toISOString(),
        message: { role: "assistant", provider: "google-ai-ultra", model: "gemini-4-hydrogen", content: [], timestamp: t0 },
      },
      {
        type: "message",
        id: "e101",
        parentId: "e100",
        timestamp: new Date(t0 + 5_000).toISOString(),
        message: { role: "assistant", provider: "anthropic", model: "claude-opus-5.5", content: [], timestamp: t0 + 5_000 },
      },
    ] as any;

    const win = buildExperienceWindow(branch);
    expect(win).toEqual({
      fromEntry: "e100",
      toEntry: "e101",
      modelsInWindow: ["google-ai-ultra/gemini-4-hydrogen", "anthropic/claude-opus-5.5"],
      mixedModels: true,
    });

    const bundle = collectFeedbackBundle({
      source: "model_autonomous",
      proposal: {
        kind: "sensor_blind_spot",
        title: "Mixed model window test",
        observedFriction: "Model switched mid-session.",
        epistemicWhy: "Marks mixed-model specimen cleanly.",
        alternativesConsidered: "None.",
        falsifierOrRisk: "Extra 80 bytes.",
        author: "google-ai-ultra/gemini-4-hydrogen",
      },
      harnessTelemetry: {
        piBearingsVersion: "0.3.6",
        piVersion: "1.10.0",
        provider: "google-ai-ultra",
        modelId: "gemini-4-hydrogen",
        triggerSource: "human_interactive",
        turnCount: 5,
        ...(win ? { experienceWindow: win } : {}),
      },
    });
    const md = formatFeedbackMarkdown(bundle);
    expect(md).toContain("Experience Window**: `e100..e101`");
    expect(md).toContain("(mixed-model window)");
  });
});
