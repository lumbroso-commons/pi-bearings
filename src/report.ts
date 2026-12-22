import type { SessionEntry } from "@earendil-works/pi-coding-agent";
import { execFile as nodeExecFile } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { DEFAULT_FEEDBACK_REPO } from "./config.ts";
import {
  BEARINGS_FEEDBACK_KINDS,
  BEARINGS_REPORT_SCHEMA,
  BEARINGS_REPORT_TEMPLATE_VERSION,
  type BearingsFeedbackKind,
  type BearingsFeedbackProposal,
  type BearingsFeedbackReport,
  type BearingsFeedbackSource,
  type BearingsTriggerSource,
} from "./types.ts";

const execFileAsync = promisify(nodeExecFile);

export const MX_FEATURE_TEMPLATE = "mx-feature.yml" as const;
export const MAX_GITHUB_URL_LENGTH = 7_200;
export const AUTONOMOUS_FEEDBACK_DEDUP_WINDOW_MS = 14 * 24 * 60 * 60 * 1000;
export const DEFAULT_AUTONOMOUS_FEEDBACK_MAX_PER_24H = 2;
export const DEFAULT_MIN_TURNS_FOR_AUTONOMOUS = 3;

export const MAX_TITLE_CHARS = 120;
export const MAX_FIELD_CHARS = 800;
export const MAX_FALSIFIER_CHARS = 600;
export const MAX_AUTHOR_CHARS = 120;

export type ReportExecFile = (file: string, args: string[]) => Promise<{ stdout: string; stderr: string }>;

const defaultExecFile: ReportExecFile = async (file, args) => {
  const res = await execFileAsync(file, args, { timeout: 15_000, maxBuffer: 1024 * 1024 });
  return { stdout: String(res.stdout ?? ""), stderr: String(res.stderr ?? "") };
};

export interface FeedbackReportedLedgerRecord {
  ts: string;
  signature: string;
  reportId: string;
  kind: BearingsFeedbackKind;
  modelId: string;
  author: string;
  source: BearingsFeedbackSource;
  issueUrl: string;
  localReportPath: string;
}

export function resolveFeedbackDirs(options?: {
  feedbackDir?: string;
  reportedLogPath?: string;
  agentDir?: string;
  env?: Record<string, string | undefined>;
}): { feedbackDir: string; reportedLogPath: string } {
  const env = options?.env ?? process.env;
  const agentDir = options?.agentDir ?? env.PI_CODING_AGENT_DIR ?? join(homedir(), ".pi", "agent");
  return {
    feedbackDir: options?.feedbackDir ?? join(agentDir, "bearings-feedback"),
    reportedLogPath: options?.reportedLogPath ?? join(agentDir, "bearings-reported.jsonl"),
  };
}

/**
 * Defense-in-depth redaction for public MX feature/friction reports.
 * Strips API keys, auth headers, JWTs, query secrets, email addresses, and local home paths.
 */
export function sanitizeReportText(raw: string): string {
  if (!raw) return "";
  let out = raw;
  out = out.replace(/(authorization\s*[:=]\s*bearer\s+)[^\s"',;}\]]+/gi, "$1[REDACTED]");
  out = out.replace(/\b(bearer\s+)[A-Za-z0-9._~+/=-]{12,}/gi, "$1[REDACTED]");
  out = out.replace(
    /((?:x-api-key|x-goog-api-key|api-key|apikey)\s*[:=]\s*["']?)[^\s"',;}\]]+/gi,
    "$1[REDACTED]",
  );
  out = out.replace(
    /\b(?:sk-or-v1-[A-Za-z0-9_-]{12,}|sk-ant-[A-Za-z0-9_-]{12,}|sk-proj-[A-Za-z0-9_-]{12,}|sk-[A-Za-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{20,}|gsk_[A-Za-z0-9_-]{16,}|csk-[A-Za-z0-9_-]{16,}|fw_[A-Za-z0-9_-]{16,}|xai-[A-Za-z0-9_-]{16,}|ghp_[A-Za-z0-9]{20,}|gho_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})\b/g,
    "[REDACTED_KEY]",
  );
  out = out.replace(/\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_JWT]");
  out = out.replace(/([?&](?:api_key|apikey|key|token|access_token|auth)=)[^&\s"'<>]+/gi, "$1[REDACTED]");
  out = out.replace(/\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g, "[REDACTED_EMAIL]");
  out = out.replace(/\/Users\/[^/\s"'`<>]+/g, "~");
  out = out.replace(/\/home\/[^/\s"'`<>]+/g, "~");
  out = out.replace(/[A-Za-z]:\\Users\\[^\\\s"'`<>]+/g, "~");
  return out;
}

export function generateFeedbackId(nowMs: number = Date.now()): string {
  const ts = new Date(nowMs).toISOString().replace(/[-:]/g, "").replace(/\..*$/, "").replace("T", "-");
  const rand = randomBytes(3).toString("hex").toUpperCase();
  return `MX-${ts}-${rand}`;
}

export interface CollectFeedbackInput {
  source: BearingsFeedbackSource;
  proposal: BearingsFeedbackProposal;
  harnessTelemetry: {
    piBearingsVersion: string;
    piVersion: string;
    provider: string;
    modelId: string;
    thinkingLevel?: string;
    serviceTier?: string;
    triggerSource: BearingsTriggerSource;
    turnCount: number;
    experienceWindow?: {
      fromEntry?: string;
      toEntry?: string;
      modelsInWindow?: string[];
      mixedModels?: boolean;
    };
  };
  nowMs?: number;
}

/**
 * Compute redacted `experienceWindow` provenance across a session branch
 * (entry ids + distinct assistant models observed in window; zero prompt/sessionId data).
 */
export function buildExperienceWindow(
  branchEntries: readonly SessionEntry[],
  options?: { fromEntry?: string; toEntry?: string },
): {
  fromEntry?: string;
  toEntry?: string;
  modelsInWindow?: string[];
  mixedModels?: boolean;
} | undefined {
  if (!Array.isArray(branchEntries) || branchEntries.length === 0) return undefined;

  let startIdx = 0;
  if (options?.fromEntry) {
    const foundStart = branchEntries.findIndex((e) => e.id === options.fromEntry);
    if (foundStart >= 0) startIdx = foundStart;
  }

  let endIdx = branchEntries.length - 1;
  if (options?.toEntry) {
    const foundEnd = branchEntries.findIndex((e) => e.id === options.toEntry);
    if (foundEnd >= startIdx) endIdx = foundEnd;
  }

  const slice = branchEntries.slice(startIdx, endIdx + 1);
  if (slice.length === 0) return undefined;

  const fromId = slice[0]!.id;
  const toId = slice[slice.length - 1]!.id;
  const models: string[] = [];
  const seen = new Set<string>();

  for (const entry of slice) {
    if (entry.type !== "message" || entry.message.role !== "assistant") continue;
    const msg = entry.message as unknown as { provider?: unknown; model?: unknown };
    if (typeof msg.model === "string" && msg.model.trim()) {
      const ref =
        typeof msg.provider === "string" && msg.provider.trim()
          ? `${msg.provider.trim()}/${msg.model.trim()}`
          : msg.model.trim();
      if (!seen.has(ref)) {
        seen.add(ref);
        models.push(sanitizeReportText(ref));
      }
    }
  }

  return {
    ...(fromId ? { fromEntry: fromId } : {}),
    ...(toId ? { toEntry: toId } : {}),
    ...(models.length > 0 ? { modelsInWindow: models, mixedModels: models.length > 1 } : {}),
  };
}

function clampField(text: string, maxChars: number): string {
  const clean = sanitizeReportText(text.trim());
  if (clean.length <= maxChars) return clean;
  return `${clean.slice(0, maxChars - 1)}…`;
}

export function isValidFeedbackKind(kind: unknown): kind is BearingsFeedbackKind {
  return typeof kind === "string" && (BEARINGS_FEEDBACK_KINDS as readonly string[]).includes(kind);
}

/**
 * Construct a redacted `pi-bearings-report/v1` record.
 * Deliberately omits `sessionId` and `sessionFile` to prevent correlatable trace leaks.
 */
export function collectFeedbackBundle(input: CollectFeedbackInput): BearingsFeedbackReport {
  const nowMs = input.nowMs ?? Date.now();
  return {
    schema: BEARINGS_REPORT_SCHEMA,
    templateVersion: BEARINGS_REPORT_TEMPLATE_VERSION,
    id: generateFeedbackId(nowMs),
    generatedAt: new Date(nowMs).toISOString(),
    source: input.source,
    harnessTelemetry: {
      piBearingsVersion: input.harnessTelemetry.piBearingsVersion,
      piVersion: input.harnessTelemetry.piVersion,
      nodeVersion: process.version,
      platform: process.platform,
      arch: process.arch,
      provider: sanitizeReportText(input.harnessTelemetry.provider || "unknown"),
      modelId: sanitizeReportText(input.harnessTelemetry.modelId || "unknown"),
      ...(input.harnessTelemetry.thinkingLevel
        ? { thinkingLevel: sanitizeReportText(input.harnessTelemetry.thinkingLevel) }
        : {}),
      ...(input.harnessTelemetry.serviceTier
        ? { serviceTier: sanitizeReportText(input.harnessTelemetry.serviceTier) }
        : {}),
      triggerSource: input.harnessTelemetry.triggerSource,
      turnCount: input.harnessTelemetry.turnCount,
      ...(input.harnessTelemetry.experienceWindow
        ? { experienceWindow: input.harnessTelemetry.experienceWindow }
        : {}),
    },
    proposal: {
      kind: input.proposal.kind,
      title: clampField(input.proposal.title, MAX_TITLE_CHARS),
      observedFriction: clampField(input.proposal.observedFriction, MAX_FIELD_CHARS),
      epistemicWhy: clampField(input.proposal.epistemicWhy, MAX_FIELD_CHARS),
      alternativesConsidered: clampField(input.proposal.alternativesConsidered, MAX_FIELD_CHARS),
      falsifierOrRisk: clampField(input.proposal.falsifierOrRisk, MAX_FALSIFIER_CHARS),
      author: clampField(input.proposal.author, MAX_AUTHOR_CHARS),
    },
  };
}

export function formatFeedbackTitle(report: BearingsFeedbackReport): string {
  const raw = `[mx] ${report.proposal.kind}: ${report.proposal.title}`;
  return sanitizeReportText(raw.length > MAX_TITLE_CHARS ? `${raw.slice(0, MAX_TITLE_CHARS - 3)}...` : raw);
}

export function formatFeedbackMarkdown(
  report: BearingsFeedbackReport,
  options?: { compactJson?: boolean },
): string {
  const ht = report.harnessTelemetry;
  const p = report.proposal;
  const lines: string[] = [
    `### Harness-Verified Environment (\`${report.id}\`)`,
    "",
    `- **Schema**: \`${report.schema}\` (template v${report.templateVersion}) · **Source**: \`${report.source}\``,
    `- **Model**: \`${ht.provider}/${ht.modelId}\`${ht.thinkingLevel ? ` · thinking: \`${ht.thinkingLevel}\`` : ""}${ht.serviceTier ? ` · tier: \`${ht.serviceTier}\`` : ""}`,
    `- **Turn Context**: \`trigger=${ht.triggerSource}\` · \`turnCount=${ht.turnCount}\` · \`${report.generatedAt}\``,
    ...(ht.experienceWindow
      ? [
          `- **Experience Window**: \`${ht.experienceWindow.fromEntry ?? "?"}..${ht.experienceWindow.toEntry ?? "?"}\`${
            ht.experienceWindow.modelsInWindow && ht.experienceWindow.modelsInWindow.length > 0
              ? ` · models: \`${ht.experienceWindow.modelsInWindow.join(", ")}\`${ht.experienceWindow.mixedModels ? " (mixed-model window)" : ""}`
              : ""
          }`,
        ]
      : []),
    `- **Runtime**: \`pi-bearings ${ht.piBearingsVersion}\` · \`pi ${ht.piVersion}\` · \`node ${ht.nodeVersion}\` · \`${ht.platform}/${ht.arch}\``,
    "",
    `### Model-Authored Epistemic Proposal (Unverified Text · Author: \`${p.author}\`)`,
    "",
    `#### Observed Friction`,
    "",
    p.observedFriction,
    "",
    `#### Epistemic Why`,
    "",
    p.epistemicWhy,
    "",
    `#### Alternatives Considered & Why Rejected`,
    "",
    p.alternativesConsidered,
    "",
    `#### Falsifier / Trade-off Risk`,
    "",
    p.falsifierOrRisk,
    "",
    `### Machine-Readable Bundle (\`${report.schema}\`)`,
    "",
    "```json",
    options?.compactJson ? JSON.stringify(report) : JSON.stringify(report, null, 2),
    "```",
  ];
  return sanitizeReportText(lines.join("\n"));
}

export function balanceMarkdownCodeFences(text: string): string {
  const fenceMatches = text.match(/```/g);
  if (fenceMatches && fenceMatches.length % 2 === 1) {
    return `${text}\n\`\`\``;
  }
  return text;
}

/**
 * Truncate text cleanly along field/line boundaries and ensure balanced markdown code fences.
 */
export function truncateAtFieldBoundary(text: string, maxChars: number): { text: string; truncated: boolean } {
  if (text.length <= maxChars) {
    return { text, truncated: false };
  }
  if (maxChars <= 0) {
    return { text: "", truncated: true };
  }
  const slice = text.slice(0, maxChars);
  const lastBreak = Math.max(slice.lastIndexOf("\n\n"), slice.lastIndexOf("\n"));
  const cut = lastBreak > Math.floor(maxChars * 0.4) ? slice.slice(0, lastBreak) : slice;
  return { text: balanceMarkdownCodeFences(cut.trimEnd()), truncated: true };
}

export function buildFeedbackIssueUrl(
  report: BearingsFeedbackReport,
  repoSlug: string = DEFAULT_FEEDBACK_REPO,
  options?: { maxLength?: number },
): { url: string; truncated: boolean; urlExceededLimit?: boolean } {
  const limit = options?.maxLength ?? MAX_GITHUB_URL_LENGTH;
  const base = `https://github.com/${repoSlug}/issues/new`;
  const ht = report.harnessTelemetry;
  const modelIdentity = `${ht.provider}/${ht.modelId}${ht.thinkingLevel ? ` · thinking=${ht.thinkingLevel}` : ""}${ht.serviceTier ? ` · tier=${ht.serviceTier}` : ""} · pi-bearings ${ht.piBearingsVersion} · pi ${ht.piVersion}`;

  const fullBundleJson = JSON.stringify(report);
  const makeUrl = (fields: {
    observed: string;
    why: string;
    alts: string;
    risk: string;
    bundle: string;
    isTruncated: boolean;
  }) => {
    const params = new URLSearchParams();
    params.set("template", MX_FEATURE_TEMPLATE);
    params.set("title", formatFeedbackTitle(report));
    params.set("labels", "mx-feedback,triage");
    params.set("feedback_kind", report.proposal.kind);
    params.set("model_identity", modelIdentity);
    params.set("report_source", report.source);
    if (fields.observed) params.set("observed_friction", fields.observed);
    if (fields.why) params.set("epistemic_why", fields.why);
    if (fields.alts) params.set("alternatives_considered", fields.alts);
    if (fields.risk) params.set("falsifier_or_risk", fields.risk);
    if (fields.bundle) params.set("bundle_json", fields.bundle);
    if (fields.isTruncated) params.set("truncated", "1");
    return `${base}?${params.toString()}`;
  };

  const fullUrl = makeUrl({
    observed: report.proposal.observedFriction,
    why: report.proposal.epistemicWhy,
    alts: report.proposal.alternativesConsidered,
    risk: report.proposal.falsifierOrRisk,
    bundle: fullBundleJson,
    isTruncated: false,
  });
  if (fullUrl.length <= limit) {
    return { url: fullUrl, truncated: false };
  }

  // Drop JSON bundle first cleanly at field boundary (local .json spool always has full bundle)
  const withoutBundleUrl = makeUrl({
    observed: report.proposal.observedFriction,
    why: report.proposal.epistemicWhy,
    alts: report.proposal.alternativesConsidered,
    risk: report.proposal.falsifierOrRisk,
    bundle: "",
    isTruncated: true,
  });
  if (withoutBundleUrl.length <= limit) {
    return { url: withoutBundleUrl, truncated: true };
  }

  // Drop or shrink optional prose fields cleanly at field boundaries (floor check lo = 0)
  const minimalUrl = makeUrl({
    observed: "",
    why: "",
    alts: "",
    risk: "",
    bundle: "",
    isTruncated: true,
  });
  if (minimalUrl.length > limit) {
    return { url: minimalUrl, truncated: true, urlExceededLimit: true };
  }

  // Binary search proportional cap over prose fields cleanly at line/word boundaries
  let lo = 0;
  let hi = MAX_FIELD_CHARS;
  let best = minimalUrl;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    const candidate = makeUrl({
      observed: truncateAtFieldBoundary(report.proposal.observedFriction, mid).text,
      why: truncateAtFieldBoundary(report.proposal.epistemicWhy, mid).text,
      alts: truncateAtFieldBoundary(report.proposal.alternativesConsidered, mid).text,
      risk: truncateAtFieldBoundary(report.proposal.falsifierOrRisk, mid).text,
      bundle: "",
      isTruncated: true,
    });
    if (candidate.length <= limit) {
      best = candidate;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return { url: best, truncated: true };
}

export function writeFeedbackFiles(
  report: BearingsFeedbackReport,
  options?: { feedbackDir?: string; agentDir?: string; env?: Record<string, string | undefined>; outputPath?: string },
): { jsonPath: string; mdPath: string } {
  const { feedbackDir } = resolveFeedbackDirs(options);
  mkdirSync(feedbackDir, { recursive: true, mode: 0o700 });
  try {
    chmodSync(feedbackDir, 0o700);
  } catch {
    // Best-effort permission hardening
  }

  const safeId = report.id.replace(/[^A-Za-z0-9_-]/g, "");
  const jsonPath = join(feedbackDir, `${safeId}.json`);
  const mdPath = options?.outputPath ?? join(feedbackDir, `${safeId}.md`);
  mkdirSync(dirname(mdPath), { recursive: true });

  const jsonBody = `${sanitizeReportText(JSON.stringify(report, null, 2))}\n`;
  const mdBody = `# ${formatFeedbackTitle(report)}\n\n${formatFeedbackMarkdown(report)}\n`;

  writeFileSync(jsonPath, jsonBody, { encoding: "utf8", mode: 0o600 });
  writeFileSync(mdPath, mdBody, { encoding: "utf8", mode: 0o600 });
  try {
    chmodSync(jsonPath, 0o600);
    chmodSync(mdPath, 0o600);
  } catch {
    // Best-effort
  }

  return { jsonPath, mdPath };
}

export function listFeedbackSpool(options?: {
  feedbackDir?: string;
  agentDir?: string;
  env?: Record<string, string | undefined>;
  limit?: number;
}): BearingsFeedbackReport[] {
  const { feedbackDir } = resolveFeedbackDirs(options);
  if (!existsSync(feedbackDir)) return [];
  let files: string[];
  try {
    files = readdirSync(feedbackDir)
      .filter((f) => f.endsWith(".json"))
      .sort()
      .reverse();
  } catch {
    return [];
  }

  const out: BearingsFeedbackReport[] = [];
  const cap = options?.limit && options.limit > 0 ? options.limit : files.length;
  for (const f of files) {
    if (out.length >= cap) break;
    try {
      const parsed = JSON.parse(readFileSync(join(feedbackDir, f), "utf8")) as Partial<BearingsFeedbackReport>;
      if (parsed && parsed.schema === BEARINGS_REPORT_SCHEMA && parsed.id && parsed.proposal) {
        out.push(parsed as BearingsFeedbackReport);
      }
    } catch {
      // Skip malformed spool entries
    }
  }
  return out;
}

export function findFeedbackReportById(
  id: string,
  options?: { feedbackDir?: string; agentDir?: string; env?: Record<string, string | undefined> },
): BearingsFeedbackReport | undefined {
  const needle = id.trim().toUpperCase();
  if (!needle) return undefined;
  return listFeedbackSpool(options).find((r) => r.id.toUpperCase() === needle);
}

export function computeFeedbackSignature(report: BearingsFeedbackReport): string {
  const normTitle = report.proposal.title.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
  const hash = createHash("sha256")
    .update(`${report.harnessTelemetry.modelId}|${report.proposal.kind}|${normTitle}`)
    .digest("hex")
    .slice(0, 16);
  return `${report.proposal.kind}:${hash}`;
}

export function readReportedLedger(reportedLogPath: string): FeedbackReportedLedgerRecord[] {
  if (!existsSync(reportedLogPath)) return [];
  try {
    const raw = readFileSync(reportedLogPath, "utf8");
    const out: FeedbackReportedLedgerRecord[] = [];
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      try {
        const parsed = JSON.parse(trimmed) as Partial<FeedbackReportedLedgerRecord>;
        if (parsed && typeof parsed.signature === "string" && typeof parsed.ts === "string") {
          out.push(parsed as FeedbackReportedLedgerRecord);
        }
      } catch {
        // Skip malformed lines
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function appendReportedLedger(record: FeedbackReportedLedgerRecord, reportedLogPath: string): void {
  try {
    mkdirSync(dirname(reportedLogPath), { recursive: true });
    writeFileSync(reportedLogPath, `${JSON.stringify(record)}\n`, {
      encoding: "utf8",
      flag: "a",
      mode: 0o600,
    });
  } catch {
    // Best-effort
  }
}

export async function openIssueUrlInBrowser(
  url: string,
  options?: { platform?: NodeJS.Platform; execFileImpl?: ReportExecFile },
): Promise<{ ok: true } | { ok: false; reason: string }> {
  const execFn = options?.execFileImpl ?? defaultExecFile;
  const plat = options?.platform ?? process.platform;
  try {
    if (plat === "darwin") {
      await execFn("open", [url]);
    } else if (plat === "win32") {
      await execFn("cmd", ["/c", "start", "", url]);
    } else {
      await execFn("xdg-open", [url]);
    }
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: err instanceof Error ? err.message : String(err) };
  }
}

export async function checkOpenGitHubDuplicateBestEffort(
  report: BearingsFeedbackReport,
  options?: { repoSlug?: string; execFileImpl?: ReportExecFile },
): Promise<{ duplicateUrl?: string }> {
  const execFn = options?.execFileImpl ?? defaultExecFile;
  const repoSlug = options?.repoSlug ?? DEFAULT_FEEDBACK_REPO;
  const query = `${report.proposal.kind} ${report.proposal.title.slice(0, 60)} in:title`;
  try {
    const res = await execFn("gh", [
      "issue",
      "list",
      "--repo",
      repoSlug,
      "--state",
      "open",
      "--label",
      "mx-feedback",
      "--search",
      query,
      "--json",
      "url,title",
      "--limit",
      "3",
    ]);
    const items = JSON.parse(res.stdout || "[]") as Array<{ url?: string; title?: string }>;
    if (Array.isArray(items) && items.length > 0 && typeof items[0]?.url === "string") {
      return { duplicateUrl: items[0].url };
    }
  } catch {
    // Secondary check only
  }
  return {};
}

export async function submitFeedbackViaGhCli(
  report: BearingsFeedbackReport,
  options: { repoSlug?: string; bodyFilePath: string; execFileImpl?: ReportExecFile },
): Promise<{ ok: true; issueUrl: string } | { ok: false; code: "gh_missing" | "gh_error"; reason: string }> {
  const execFn = options.execFileImpl ?? defaultExecFile;
  const repoSlug = options.repoSlug ?? DEFAULT_FEEDBACK_REPO;
  try {
    const res = await execFn("gh", [
      "issue",
      "create",
      "--repo",
      repoSlug,
      "--title",
      formatFeedbackTitle(report),
      "--label",
      "mx-feedback",
      "--label",
      "triage",
      "--body-file",
      options.bodyFilePath,
    ]);
    const urlMatch = res.stdout.match(/https:\/\/github\.com\/[^\s]+/);
    const issueUrl = urlMatch ? urlMatch[0] : res.stdout.trim();
    return { ok: true, issueUrl };
  } catch (err) {
    const rec = err as { code?: string; stderr?: string; message?: string };
    if (rec?.code === "ENOENT") {
      return {
        ok: false,
        code: "gh_missing",
        reason: "GitHub CLI (`gh`) is not installed on PATH",
      };
    }
    const detail = sanitizeReportText(String(rec?.stderr || rec?.message || err));
    return {
      ok: false,
      code: "gh_error",
      reason: detail.trim() || "gh issue create failed",
    };
  }
}

export type FeedbackSubmissionOutcome =
  | {
      ok: true;
      submitted: true;
      reportId: string;
      issueUrl: string;
      jsonPath: string;
      mdPath: string;
      signature: string;
    }
  | {
      ok: true;
      submitted: false;
      localOnly: true;
      reportId: string;
      jsonPath: string;
      mdPath: string;
      prefilledUrl: string;
      reason: string;
    }
  | {
      ok: false;
      submitted: false;
      code:
        | "missing_author"
        | "invalid_kind"
        | "too_early_in_session"
        | "deduplicated_local"
        | "deduplicated_remote"
        | "rate_limited_24h"
        | "gh_missing"
        | "gh_error";
      reason: string;
      reportId?: string;
      jsonPath?: string;
      mdPath?: string;
      existingIssueUrl?: string;
      prefilledUrl?: string;
    };

export async function executeFeedbackReport(input: {
  source: BearingsFeedbackSource;
  proposal: BearingsFeedbackProposal;
  harnessTelemetry: CollectFeedbackInput["harnessTelemetry"];
  allowAutonomousFeedbackReports: boolean;
  maxPer24h?: number;
  minTurnsForAutonomousReport?: number;
  repoSlug?: string;
  feedbackDir?: string;
  reportedLogPath?: string;
  agentDir?: string;
  env?: Record<string, string | undefined>;
  execFileImpl?: ReportExecFile;
  nowMs?: number;
}): Promise<FeedbackSubmissionOutcome> {
  const nowMs = input.nowMs ?? Date.now();
  if (!input.proposal.author || !input.proposal.author.trim()) {
    return {
      ok: false,
      submitted: false,
      code: "missing_author",
      reason: "author is required (pass explicit model/seat identifier, e.g. provider/modelId).",
    };
  }
  if (!isValidFeedbackKind(input.proposal.kind)) {
    return {
      ok: false,
      submitted: false,
      code: "invalid_kind",
      reason: `Unsupported kind "${String(input.proposal.kind)}". Expected one of: ${BEARINGS_FEEDBACK_KINDS.join(", ")}.`,
    };
  }

  const minTurns = input.minTurnsForAutonomousReport ?? DEFAULT_MIN_TURNS_FOR_AUTONOMOUS;
  if (input.source === "model_autonomous" && input.harnessTelemetry.turnCount < minTurns) {
    return {
      ok: false,
      submitted: false,
      code: "too_early_in_session",
      reason: `Autonomous MX reports require at least ${minTurns} turns in session (currently ${input.harnessTelemetry.turnCount}).`,
    };
  }

  const report = collectFeedbackBundle({
    source: input.source,
    proposal: input.proposal,
    harnessTelemetry: input.harnessTelemetry,
    nowMs,
  });

  // Unconditional local 0o600 spool write BEFORE any network/gh check
  const { jsonPath, mdPath } = writeFeedbackFiles(report, input);
  const repoSlug = input.repoSlug ?? DEFAULT_FEEDBACK_REPO;
  const { url: prefilledUrl } = buildFeedbackIssueUrl(report, repoSlug);

  if (input.source === "model_autonomous" && !input.allowAutonomousFeedbackReports) {
    return {
      ok: true,
      submitted: false,
      localOnly: true,
      reportId: report.id,
      jsonPath,
      mdPath,
      prefilledUrl,
      reason:
        "Saved locally to ~/.pi/agent/bearings-feedback/ (allowAutonomousFeedbackReports is false by default). Human can inspect/submit via /bearings report.",
    };
  }

  const { reportedLogPath } = resolveFeedbackDirs(input);
  const signature = computeFeedbackSignature(report);
  const ledger = readReportedLedger(reportedLogPath);

  // Offline-first 14-day dedup check
  const dup = ledger.find((r) => {
    const t = Date.parse(r.ts);
    return r.signature === signature && Number.isFinite(t) && nowMs - t < AUTONOMOUS_FEEDUP_WINDOW(AUTONOMOUS_FEEDBACK_DEDUP_WINDOW_MS);
  });
  if (dup) {
    return {
      ok: false,
      submitted: false,
      code: "deduplicated_local",
      reason: `Similar MX report (${signature}) was already filed within 14 days.`,
      reportId: report.id,
      jsonPath,
      mdPath,
      existingIssueUrl: dup.issueUrl,
      prefilledUrl,
    };
  }

  // Rolling 24h cap
  const maxPer24h = input.maxPer24h ?? DEFAULT_AUTONOMOUS_FEEDBACK_MAX_PER_24H;
  const dayAgo = nowMs - 24 * 60 * 60 * 1000;
  const recent24h = ledger.filter((r) => {
    const t = Date.parse(r.ts);
    return Number.isFinite(t) && t >= dayAgo;
  });
  if (recent24h.length >= maxPer24h) {
    return {
      ok: false,
      submitted: false,
      code: "rate_limited_24h",
      reason: `Rolling 24h cap reached (${recent24h.length}/${maxPer24h} reports). Local draft saved at ${mdPath}.`,
      reportId: report.id,
      jsonPath,
      mdPath,
      prefilledUrl,
    };
  }

  // Secondary best-effort remote check
  const remoteDup = await checkOpenGitHubDuplicateBestEffort(report, {
    repoSlug,
    ...(input.execFileImpl ? { execFileImpl: input.execFileImpl } : {}),
  });
  if (remoteDup.duplicateUrl) {
    return {
      ok: false,
      submitted: false,
      code: "deduplicated_remote",
      reason: `Matching open GitHub issue already exists: ${remoteDup.duplicateUrl}`,
      reportId: report.id,
      jsonPath,
      mdPath,
      existingIssueUrl: remoteDup.duplicateUrl,
      prefilledUrl,
    };
  }

  const submitted = await submitFeedbackViaGhCli(report, {
    repoSlug,
    bodyFilePath: mdPath,
    ...(input.execFileImpl ? { execFileImpl: input.execFileImpl } : {}),
  });
  if (!submitted.ok) {
    return {
      ok: false,
      submitted: false,
      code: submitted.code,
      reason: `${submitted.reason} Local draft saved at ${mdPath}.`,
      reportId: report.id,
      jsonPath,
      mdPath,
      prefilledUrl,
    };
  }

  appendReportedLedger(
    {
      ts: new Date(nowMs).toISOString(),
      signature,
      reportId: report.id,
      kind: report.proposal.kind,
      modelId: report.harnessTelemetry.modelId,
      author: report.proposal.author,
      source: report.source,
      issueUrl: submitted.issueUrl,
      localReportPath: mdPath,
    },
    reportedLogPath,
  );

  return {
    ok: true,
    submitted: true,
    reportId: report.id,
    issueUrl: submitted.issueUrl,
    jsonPath,
    mdPath,
    signature,
  };
}

function AUTONOMOUS_FEEDUP_WINDOW(ms: number): number {
  return ms;
}

export function formatSpoolList(reports: readonly BearingsFeedbackReport[]): string {
  if (reports.length === 0) {
    return "No spooled MX reports in ~/.pi/agent/bearings-feedback/.";
  }
  const lines = [`Spooled pi-bearings MX reports (${reports.length}, newest first):`];
  for (const r of reports) {
    lines.push(
      `  • ${r.id}  [${r.generatedAt.slice(0, 19)}Z]  ${r.proposal.kind}  (${r.source}, ${r.harnessTelemetry.modelId})  ${r.proposal.title}`,
    );
  }
  lines.push("Inspect/submit: /bearings report <ID> [--open | --gh]");
  return lines.join("\n");
}
