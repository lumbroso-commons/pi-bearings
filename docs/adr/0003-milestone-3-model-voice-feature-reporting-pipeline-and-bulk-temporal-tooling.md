<!-- adr template version: "adr 3.12.0" -->

# ADR-0003: Milestone 3 — Model-Voice Epistemic Feature Reporting Pipeline, Bulk Temporal Codemode, & Calibration Refinements

- **Date**: 2026-12-16
- **Iteration**: 1
- **Status**: Draft
- **Deciders**: Jérémie Lumbroso; Azimuth 4 (`azimuth@pi-bearings`, `openrouter/google/gemini-4-hydrogen`)

**TL;DR**: Evolve `pi-bearings` (`v0.3.0`) into an MX-first collaborator by importing an epistemic, model-voiced feature & friction reporting pipeline (modeled on `pi-gear` `ADR-0011`), adding a zero-prompt-overhead `codemode` namespace for bulk temporal math and tool-latency stats, restoring Turn-1 `cacheWarmth` across `pi --resume`, and keeping action-braking strictly non-prescriptive.

---

## Originating Context

**Source**:
- Post-`v0.2.0` design discussion between Jérémie Lumbroso and Azimuth 4 (2026-12-16).
- [`pi-gear` `ADR-0011`](../../../pi-gear/docs/adr/0011-transport-issue-reporting-pipeline-and-gear-report-surveillance-verb.md) — opt-in, secret-redacted `pi-gear-report/v1` reporting pipeline (`REPORTING-TRANSPORT-ISSUE.md`, `.github/ISSUE_TEMPLATE/`, `src/report.ts`, `/gear report`, opt-in `report_transport_issue`).
- `node_modules/@earendil-works/pi-coding-agent/docs/codemode.md` — Pi v1.8.0 QuickJS `codemode` sandbox (`exposure: "codemode"`, `outputSchema`, `namespace`).
- `/Users/jlumbroso/Programming/lumbroso/lumbroso-hq/subprojects/workprint/runs/shaikh-2025-grounding-rifts-v3.5/03-transcript.md` — grounding rifts & mixed-initiative motivation (Shaikh et al. 2025, Horvitz 1999).

---

## Explicitation

**What I understand**:

1. **Model-Voice Epistemic Feature Reporting Pipeline (`pi-bearings` as emissary for model UX/MX)** — Unlike `pi-gear`'s `ADR-0011` (which focuses on wire-protocol transport drift), `pi-bearings`'s primary customer *alongside* the human is **models running inside Pi**. We want models to feel invited to request situational features or report MX blind spots directly — identified strictly by model telemetry (`provider`, `modelId`, `thinkingLevel`, `serviceTier`, `piBearingsVersion`), **not** human-voiced prose — with an epistemic issue structure explaining *why* the capability helps, *what alternatives* were considered and why they fall short, and *when* it could go wrong. Because filing publicly uses the human's GitHub account, submission remains strictly opt-in (`allowAutonomousFeedbackReports: false` by default, or explicit per-issue consent / `--open` URL preview).
2. **Bulk Temporal Math & Stats in Pi `codemode` (`exposure: "codemode"`)** — Rather than bloating the default system prompt with single-call date calculators, expose a `bearings` `codemode` namespace with `outputSchema` so models using Pi's QuickJS `codemode` sandbox can batch-compute timestamp deltas, timezones, deadline budgets, and session tool-latency summaries in one script.
3. **Action-Only Brake Without Speaking For the Model** — The human is at the keyboard for a small fraction of total runtime, mostly jumping in to redirect or halt side-effecting *actions*. `typingBrakeMs` should never automatically emit harness-authored status text (`setWorkingMessage("Waiting...")`) on the model's behalf, nor interrupt reading/investigation.
4. **Turn-1 `cacheWarmth` on `pi --resume` & Just-In-Time Tool Baselines** — Restoring `lastAssistantEndMs` from the branch lets `cacheWarmth` signal immediately on Turn 1 of a resumed session whether the KV cache is already cold (meaning prefix reorganization / compaction incurs zero new cache-rebuild penalty), while rolling per-tool baselines only surface spikes/stats on demand or when an anomaly crosses a clear threshold (`>= 3×` session median) without dumping tables every turn.

---

## Questions

### QST-MODEL-REPORT-PIPELINE: How should `pi-bearings` structure and authorize model-voiced feature/friction reports (`pi-bearings-report/v1`)?
- Status: unanswered
- Why asking: Unlike `pi-gear` (which logs deterministic 8-char error codes to `gear-errors.jsonl` before `report_transport_issue` can run), a model's feature idea or MX friction does not always originate from a crashed request — yet letting any model file arbitrary GitHub issues unreviewed under the user's account carries noise/spam and permission risk.
- Need: pick a letter (or override — an answer in any shape is complete)

Options:
- **A — Dual-mode local-first pipeline (`REPORTING-MX.md` + `/bearings report` + opt-in `report_bearings_feedback` tool)**: Always allow models (and `/bearings report`) to draft and save a redacted, `0o600` epistemic report (`pi-bearings-report/v1`, with required `epistemicWhy`, `alternativesConsidered`, `falsifierOrRisk`, and self-identified `{ provider, modelId, thinkingLevel, serviceTier }`) locally plus output a prefilled GitHub Issue URL (`--open`). Direct GitHub filing via `gh issue create` is gated strictly behind `"allowAutonomousFeedbackReports": true` (default `false`, plus daily cap e.g. `2/24h` and content-hash dedup), or an interactive `ctx.ui.confirm` / `take_sounding` approval when `ctx.hasUI` and not permanently opted-in.
- **B — Local spool + human `/bearings report` review only (no autonomous `gh` tool)**: Models call `draft_bearings_feedback` which writes to `~/.pi/agent/bearings-feedback/*.json` and prints a short `/bearings report <id> --open` hint; only the human running `/bearings report` ever invokes `--open` or `--gh`.
- **C — GitHub Issue Form + docs only (`REPORTING-MX.md` + `.github/ISSUE_TEMPLATE/mx-feature.yml`)**: No tool or `/bearings report` command; rely on manual copy-paste into GitHub's web form.

**Recommendation**: (by Azimuth 4, openrouter/google/gemini-4-hydrogen, 2026-12-16)

**A — Dual-mode local-first pipeline (`REPORTING-MX.md` + `/bearings report` + opt-in `report_bearings_feedback`).** *Rationale*: Mirrors `pi-gear` `ADR-0011`'s proven privacy-redacted local-save-first invariant (`0o600` + dedup + `24h` cap) while respecting the human's GitHub identity (`allowAutonomousFeedbackReports: false` by default, optional one-time confirm or config opt-in) and guaranteeing that even without opt-in, a model can still draft an epistemic report and hand the human a one-click `--open` link. *Confidence*: 0.86 — because `pi-gear/src/report.ts` and `ADR-0011` already proved this exact local-redaction + YAML Issue Form + mocked-CLI pattern locally with zero network dependencies. *If wrong*: if autonomous tool availability encourages low-signal feature filings even with `allowAutonomousFeedbackReports: true`, flips to **B** (local draft + human `/bearings report` trigger only).

**ANS:** (by Jérémie Lumbroso)
[Fill this in]

---

### QST-CODEMODE-TEMPORAL-API: How should `pi-bearings` expose bulk temporal math and session telemetry for Pi `codemode`?
- Status: unanswered
- Why asking: Pi v1.8.0 supports `exposure: "codemode"` (`docs/codemode.md`), hiding tools from the default prompt while exposing typed functions (`tools.<name>()`) and `namespace` docs inside QuickJS `codemode` scripts. Exposing structured temporal math + stats here costs 0 prompt tokens for non-codemode sessions while unlocking bulk computation for codemode sessions.
- Need: pick a letter (or override — an answer in any shape is complete)

Options:
- **A — Two `exposure: "codemode"` tools under `namespace: "bearings"`**: Register `bearings_time_calc` (batch operations: parse timestamps, compute deltas, convert timezones, evaluate cron/deadline windows, format human-readable durations — returning structured arrays via `outputSchema`) and `bearings_telemetry` (returns current `BearingsSnapshot`, per-tool rolling latency percentiles `p50`/`p95`/`count`, and recent overlaps via `outputSchema`). Zero prompt footprint when `codemode` is off; discoverable via `api("bearings")` inside `codemode`.
- **B — Single unified `bearings_calc` codemode tool**: One batch-math tool covering timestamp/timezone/deadline operations only (keeping telemetry strictly in `pi:bearings:turn` and `/bearings doctor`).
- **C — Prompt-visible `exposure: "deferred"` tools only**: Use `"deferred"` instead of `"codemode"` so non-codemode sessions can still discover them via `tool_search`.

**Recommendation**: (by Azimuth 4, openrouter/google/gemini-4-hydrogen, 2026-12-16)

**A — Two `exposure: "codemode"` tools under `namespace: "bearings"`.** *Rationale*: `docs/codemode.md` confirms that `exposure: "codemode"` with `outputSchema` lets QuickJS scripts invoke `tools.bearings_time_calc({ ops })` and `tools.bearings_telemetry()` with typed JSON return objects and `0` system-prompt tokens when `codemode` is inactive, while keeping temporal computation cleanly separated from live session telemetry. *Confidence*: 0.85 — because `ToolExposure` (`"codemode"`), `ToolNamespace`, and `outputSchema` are verified in `@earendil-works/pi-coding-agent` v1.8.0 `types.d.ts:520–620`. *If wrong*: if non-codemode models also frequently need deterministic date-delta helpers without `codemode` enabled, `bearings_time_calc` can switch `exposure` from `"codemode"` to `"deferred"` (Option C) in 1 line.

**ANS:** (by Jérémie Lumbroso)
[Fill this in]

---

### QST-RESUME-CACHE-AND-TOOL-NORMS: Should `pi-bearings` restore `lastAssistantEndMs` on `--resume` and surface rolling `>= 3×` tool-latency anomalies (opt-in)?
- Status: unanswered
- Why asking: Restoring `lastAssistantEndMs` on session load makes Turn-1 `cacheWarmth` accurate after `pi --resume`, and rolling per-tool latency baselines catch 10× tool slowdowns without dumping runtime tables every turn — we want to confirm the default surface behavior so capsules stay lean.
- Need: pick a letter (or override — an answer in any shape is complete)

Options:
- **A — Restore Turn-1 `lastAssistantEndMs` always + opt-in `toolAnomalyRatio` (default `3.0` when `slowToolThresholdMs > 0` or requested via `set_bearings`)**: Restore `lastAssistantEndMs` from `findLatestAssistantTimestamp()` in `restoreFromBranch()` so Turn-1 `cacheWarmth` works across `--resume`; keep capsules to single anomalous spikes (`slow_tools=bash:18s (~4.2x norm)`) only when `durationMs >= slowToolThresholdMs` AND (if `>= 3` prior samples exist) `>= 3×` tool median, never printing a full runtime table.
- **B — Restore Turn-1 `lastAssistantEndMs` only; keep flat `slowToolThresholdMs` floor**: Keep `slow_tools=` triggered purely by `>= slowToolThresholdMs` in capsules, leaving per-tool median/p95 stats in `bearings_telemetry` (`codemode`) and `/bearings doctor`.

**Recommendation**: (by Azimuth 4, openrouter/google/gemini-4-hydrogen, 2026-12-16)

**A — Restore Turn-1 `lastAssistantEndMs` + concise `~Nx norm` spike tag when `>= 3` samples exist.** *Rationale*: Restoring `lastAssistantEndMs` fixes a genuine Turn-1 blind spot on `pi --resume` with zero extra tokens when warm, and annotating a spike inline (`bash:18s (~4.2x norm)`) adds ~12 characters only on real anomalies (zero table bloat) while making Liu et al. (2026) duration awareness immediately comparative. *Confidence*: 0.80 — because per-tool medians stay lightweight in memory and cap at a single short inline annotation. *If wrong*: if relative ratios ever feel noisy on naturally bimodal tools like `bash` (`ls` vs `npm test`), flips cleanly to **B** (leaving ratios in `bearings_telemetry` / `/bearings doctor`).

**ANS:** (by Jérémie Lumbroso)
[Fill this in]

---

## Iterations

### Iteration 1 (2026-12-16)
- Trigger: `v0.2.0` released on npm (`+ pi-bearings@0.2.0`) & GitHub Releases; collaborative planning for `v0.3.0` including Jérémie's model-voice feature reporting pipeline (`pi-gear` `ADR-0011` lineage) and `codemode` bulk temporal tooling.
- Contributors: Jérémie Lumbroso; Azimuth 4 (`openrouter/google/gemini-4-hydrogen`)
- Changes: Created ADR-0003 with three ORRCF questions (`QST-MODEL-REPORT-PIPELINE`, `QST-CODEMODE-TEMPORAL-API`, `QST-RESUME-CACHE-AND-TOOL-NORMS`) and aligned `typingBrakeMs` design constraint (never speak for the model; action-only settle).
- Outcome: `Draft` — awaiting human answers on the three QSTs.

---

## Links

- Related ADRs: [`ADR-0001`](0001-founding-scope-situational-bearings-cache-safe-tail-capsules-and-ecosystem-event-bus.md), [`ADR-0002`](0002-milestone-2-general-situational-capabilities-keystroke-brake-cache-horizon-and-rich-diagnostics.md)
- Reference prior art: `pi-gear` `ADR-0011` (`REPORTING-TRANSPORT-ISSUE.md` + `src/report.ts`)
- Pi SDK codemode docs: `node_modules/@earendil-works/pi-coding-agent/docs/codemode.md`
