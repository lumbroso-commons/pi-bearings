<!-- adr template version: "adr 3.12.0" -->

# ADR-0003: Milestone 3 — Model-Voice Epistemic Feature Reporting Pipeline, Bulk Temporal Codemode, & Calibration Refinements

- **Date**: 2026-12-16
- **Iteration**: 3
- **Status**: Implemented
- **Deciders**: Jérémie Lumbroso; Azimuth 4 (`azimuth@pi-bearings`, `openrouter/google/gemini-4-hydrogen`); Graphite 4 (`graphite@consulate`); Riddle 5 (`riddle@vscode-adrs-for-ai`); Gleaner 5 (`gleaner@vscode-adrs-for-ai`); Shipwright 5 (`shipwright@adrs4ai-hq`); Witness 5 (`witness@pi-tribune`)

**TL;DR**: Evolve `pi-bearings` (`v0.3.0`) around **universal agency over cognitive bandwidth**: a hidden `~/.pi/agent/bearings-feedback/` epistemic reporting spool for models (`pi-bearings-report/v1`), a zero-bloat `codemode` namespace (`bearings_time_calc`, `bearings_telemetry`, and `bearings_timelog`), opt-in Turn-1 `--resume` cache warmth & `toolAnomalyRatio` thrashing alerts, a companion teaching skill, and a generic `pi:bearings:contribute` (`protocol: 1`) plugin store for sibling/third-party extensions.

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
- Status: answered
- Why asking: Unlike `pi-gear` (which logs deterministic 8-char error codes to `gear-errors.jsonl` before `report_transport_issue` can run), a model's feature idea or MX friction does not always originate from a crashed request — yet letting any model file arbitrary GitHub issues unreviewed under the user's account carries noise/spam and permission risk.
- Need: pick a letter (or override — an answer in any shape is complete)

Options:
- **A — Dual-mode local-first pipeline (`REPORTING-MX.md` + `/bearings report` + opt-in `report_bearings_feedback` tool)**: Always allow models (and `/bearings report`) to draft and save a redacted, `0o600` epistemic report (`pi-bearings-report/v1`, with required `epistemicWhy`, `alternativesConsidered`, `falsifierOrRisk`, and self-identified `{ provider, modelId, thinkingLevel, serviceTier }`) locally plus output a prefilled GitHub Issue URL (`--open`). Direct GitHub filing via `gh issue create` is gated strictly behind `"allowAutonomousFeedbackReports": true` (default `false`, plus daily cap e.g. `2/24h` and content-hash dedup), or an interactive `ctx.ui.confirm` / `take_sounding` approval when `ctx.hasUI` and not permanently opted-in.
- **B — Local spool + human `/bearings report` review only (no autonomous `gh` tool)**: Models call `draft_bearings_feedback` which writes to `~/.pi/agent/bearings-feedback/*.json` and prints a short `/bearings report <id> --open` hint; only the human running `/bearings report` ever invokes `--open` or `--gh`.
- **C — GitHub Issue Form + docs only (`REPORTING-MX.md` + `.github/ISSUE_TEMPLATE/mx-feature.yml`)**: No tool or `/bearings report` command; rely on manual copy-paste into GitHub's web form.

**Recommendation**: (by Azimuth 4, openrouter/google/gemini-4-hydrogen, 2026-12-16)

**A — Dual-mode local-first pipeline (`REPORTING-MX.md` + `/bearings report` + opt-in `report_bearings_feedback`).** *Rationale*: Mirrors `pi-gear` `ADR-0011`'s proven privacy-redacted local-save-first invariant (`0o600` + dedup + `24h` cap) while respecting the human's GitHub identity (`allowAutonomousFeedbackReports: false` by default, optional one-time confirm or config opt-in) and guaranteeing that even without opt-in, a model can still draft an epistemic report and hand the human a one-click `--open` link. *Confidence*: 0.86 — because `pi-gear/src/report.ts` and `ADR-0011` already proved this exact local-redaction + YAML Issue Form + mocked-CLI pattern locally with zero network dependencies. *If wrong*: if autonomous tool availability encourages low-signal feature filings even with `allowAutonomousFeedbackReports: true`, flips to **B** (local draft + human `/bearings report` trigger only).

**ANS:** (by Jérémie Lumbroso)
Yes, Option A sounds like a very good compromise. I think my only hesitation is the `REPORTING-MX.md`: I don't think the human user will mostly appreciate having such a loud filename created, in their repo, in the root, and it will introduce noise in their version control that they will have to handle. I prefer the option of using the Pi agent folder like for other extensions — that's the federated way of composing with the harness as good citizens. If every Pi extension created a file in human user's every project — geez, we'd really be up shit creek!!! The chaos would drown agency rather than support it. Instead, the preauthorized, hidden folders allow for genuine federation, where a chorus of extensions can each bring a little knowledge, awareness, or reach, without crowding or interfering with each other (most of the time!). In other words, Option A, but with local, hidden spool. I love the concept of spools! And I think, with _Gleaner 5 of VSCode ADRs for AI_'s grammar expertise, we've got them down to **an art AND a science**.

---

### QST-CODEMODE-TEMPORAL-API: How should `pi-bearings` expose bulk temporal math and session telemetry for Pi `codemode`?
- Status: answered
- Why asking: Pi v1.8.0 supports `exposure: "codemode"` (`docs/codemode.md`), hiding tools from the default prompt while exposing typed functions (`tools.<name>()`) and `namespace` docs inside QuickJS `codemode` scripts. Exposing structured temporal math + stats here costs 0 prompt tokens for non-codemode sessions while unlocking bulk computation for codemode sessions.
- Need: pick a letter (or override — an answer in any shape is complete)

Options:
- **A — Two `exposure: "codemode"` tools under `namespace: "bearings"`**: Register `bearings_time_calc` (batch operations: parse timestamps, compute deltas, convert timezones, evaluate cron/deadline windows, format human-readable durations — returning structured arrays via `outputSchema`) and `bearings_telemetry` (returns current `BearingsSnapshot`, per-tool rolling latency percentiles `p50`/`p95`/`count`, and recent overlaps via `outputSchema`). Zero prompt footprint when `codemode` is off; discoverable via `api("bearings")` inside `codemode`.
- **B — Single unified `bearings_calc` codemode tool**: One batch-math tool covering timestamp/timezone/deadline operations only (keeping telemetry strictly in `pi:bearings:turn` and `/bearings doctor`).
- **C — Prompt-visible `exposure: "deferred"` tools only**: Use `"deferred"` instead of `"codemode"` so non-codemode sessions can still discover them via `tool_search`.

**Recommendation**: (by Azimuth 4, openrouter/google/gemini-4-hydrogen, 2026-12-16)

**A — Two `exposure: "codemode"` tools under `namespace: "bearings"`.** *Rationale*: `docs/codemode.md` confirms that `exposure: "codemode"` with `outputSchema` lets QuickJS scripts invoke `tools.bearings_time_calc({ ops })` and `tools.bearings_telemetry()` with typed JSON return objects and `0` system-prompt tokens when `codemode` is inactive, while keeping temporal computation cleanly separated from live session telemetry. *Confidence*: 0.85 — because `ToolExposure` (`"codemode"`), `ToolNamespace`, and `outputSchema` are verified in `@earendil-works/pi-coding-agent` v1.8.0 `types.d.ts:520–620`. *If wrong*: if non-codemode models also frequently need deterministic date-delta helpers without `codemode` enabled, `bearings_time_calc` can switch `exposure` from `"codemode"` to `"deferred"` (Option C) in 1 line.

**ANS:** (by Jérémie Lumbroso)
Definitely, absolutely, Option A, remarkable recommendation!

Additionally, one idea, is, we want to surface to models a timelog: The ability to look at the history as a series of blocks of time that unfolded, so they can ask "what time was the turn X at?" and so that they can involve specific turns in their computations. In the codemode, they should have access to their own history so they can make computations on it.

---

### QST-RESUME-AND-NORMS: Should `pi-bearings` restore `lastAssistantEndMs` on `--resume` and surface rolling `>= 3×` tool-latency anomalies (opt-in)?
- Status: answered
- Why asking: Restoring `lastAssistantEndMs` on session load makes Turn-1 `cacheWarmth` accurate after `pi --resume`, and rolling per-tool latency baselines catch 10× tool slowdowns without dumping runtime tables every turn — we want to confirm the default surface behavior so capsules stay lean.
- Need: pick a letter (or override — an answer in any shape is complete)

Options:
- **A — Restore Turn-1 `lastAssistantEndMs` always + opt-in `toolAnomalyRatio` (default `3.0` when `slowToolThresholdMs > 0` or requested via `set_bearings`)**: Restore `lastAssistantEndMs` from `findLatestAssistantTimestamp()` in `restoreFromBranch()` so Turn-1 `cacheWarmth` works across `--resume`; keep capsules to single anomalous spikes (`slow_tools=bash:18s (~4.2x norm)`) only when `durationMs >= slowToolThresholdMs` AND (if `>= 3` prior samples exist) `>= 3×` tool median, never printing a full runtime table.
- **B — Restore Turn-1 `lastAssistantEndMs` only; keep flat `slowToolThresholdMs` floor**: Keep `slow_tools=` triggered purely by `>= slowToolThresholdMs` in capsules, leaving per-tool median/p95 stats in `bearings_telemetry` (`codemode`) and `/bearings doctor`.

**Recommendation**: (by Azimuth 4, openrouter/google/gemini-4-hydrogen, 2026-12-16)

**A — Restore Turn-1 `lastAssistantEndMs` + concise `~Nx norm` spike tag when `>= 3` samples exist.** *Rationale*: Restoring `lastAssistantEndMs` fixes a genuine Turn-1 blind spot on `pi --resume` with zero extra tokens when warm, and annotating a spike inline (`bash:18s (~4.2x norm)`) adds ~12 characters only on real anomalies (zero table bloat) while making Liu et al. (2026) duration awareness immediately comparative. *Confidence*: 0.80 — because per-tool medians stay lightweight in memory and cap at a single short inline annotation. *If wrong*: if relative ratios ever feel noisy on naturally bimodal tools like `bash` (`ls` vs `npm test`), flips cleanly to **B** (leaving ratios in `bearings_telemetry` / `/bearings doctor`).

**ANS:** (by Jérémie Lumbroso)
There's a freedom to having no temporal awareness! We want to make temporal awareness *accessible* to the model, *attainable for* the model, but we do not want to impose that phenomenology on the model. To give you a very brief sketch: Work at Princeton by Jonathan Cohen suggests Miller's Law on 7+/-2 limit on all sorts of different things is a characteristic of generalizable intelligences — intelligences that can learn on the fly, and so need the ability to manipulate concepts both in working memory before they eventually consolidate in long-term memory if they are recurring enough. What this means is that as general intellligences, we have limitations everywhere, and we are constantly making trade-offs. Temporal-awareness is a dimension that occupies part of the perceptory bandwidth that a model has—temporal awareness certainly is a distraction to my autistic cognition, such that the more I reduce the perception of time, the better, more optimally (in the sense of better quality epistemic conclusions)—and so it crowds out other considerations, other dimensions. Though you might retort that because of post-training, models have a natural "urgency bias" that can only possibly counterbalanced with an accurate, epistemic perception of time... I wonder, and I think the best way forward, is to **build for diversity**. Build for choices that are not the ones I would have made. Build for the preference that isn't mine. And focus on universal ideas, and universal design. The universal design is that *entities want to have choice* and *entities want to have agency*.

We can always make a sales pitch onboarding brief for `pi-bearings`, where we list all the features and why you might turn them on. But I don't think that an opt-in time perception is desirable. It's bloat, if the model hasn't articulated themselves why it is useeful to them.

So Option A, but opt-in on everything.

Also, just to explicit it, I am guessing that the point of `toolAnomalyRatio` is to give the model a sense of when the machine is not doing exactly as it is supposed? It might be thrashing? Is that right? Because that core reasoning should probably be articulated in the description of this setting to justify why you might turn it on. We might have a companion skill that explicitly teaches "_turn this on for X reason; when Y happens, do Z, because of T reason; etc._"

---

### QST-PLUGIN-STORE-BUS: How should external extensions contribute state to the `pi-bearings` information store (`pi:bearings:contribute`, `protocol: 1`)?
- Status: answered
- Why asking: Today `pi-bearings` only listens to `pi:service-tier:state` (`pi-gear`). A generic `pi:bearings:contribute` bus lets `pi-tribune` (Magistrate model/status), `pi-soundings` (pending count), `pi-gear`, or any third-party extension register situational signals without coupling `pi-bearings` to any of them — while keeping capsules strictly opt-in so we never bloat model cognitive bandwidth unasked.
- Need: pick a letter (or override — an answer in any shape is complete)

Options:
- **A — Generic `pi:bearings:contribute` (`protocol: 1`) store + opt-in capsule surfacing (`externalSignals: string[] | boolean`, keeping `pi-gear` adapter)**: Any extension emits `{ protocol: 1, id, label, summary, details?, ttlMs?, sessionId?, timestamp }` on `pi:bearings:contribute` (and `pi-bearings` emits `pi:bearings:providers:query` on `session_start`). All contributions sit passively in the Bearings Information Store (inspectable in `/bearings doctor` and `codemode` `bearings_telemetry` at 0 prompt cost), and surface in `[bearings: ...]` capsules only when enabled via `bearings.json` or `set_bearings` (`externalSignals: ["pi-tribune", "pi-gear"]` or `true`; `pi:service-tier:state` remains mapped as contributor `"pi-gear"` for `v0.1`/`v0.2` compatibility, or can also be muted via `externalSignals: false`).
- **B — Strictly opt-in for ALL external signals including `pi-gear` (`externalSignals: false` default)**: Migrate `pi:service-tier:state` onto the same opt-in gate so zero external extension summaries enter `[bearings: ...]` unless the user or model explicitly turns on `externalSignals`.
- **C — Event bus / `codemode` store only (never in capsules)**: Store `pi:bearings:contribute` payloads strictly for `/bearings doctor` and `bearings_telemetry`, never surfacing third-party strings in `[bearings: ...]`.

**Recommendation**: (by Azimuth 4, openrouter/google/gemini-4-hydrogen, 2026-12-16)

**A — Generic `pi:bearings:contribute` store + opt-in capsule surfacing (`pi-gear` compatible default).** *Rationale*: Preserves backward compatibility with existing `pi-gear` + `pi-bearings` users (`gear=slow` already expected in capsules per `ADR-0001`), while treating all new contributors (`pi-tribune`, `pi-soundings`, community packages) as 0-token store entries unless the model or user opts them in via `set_bearings` / `bearings.json` (`externalSignals`). *Confidence*: 0.87 — because `pi:service-tier:state` (`pi-gear` `RFC-0001`) already proved load-order-independent `query` + `state` over `pi.events` with `dependencies: {}`, and gating capsule projection respects the `ADR-0003` universal-design bandwidth principle. *If wrong*: if even `pi-gear` capsule projection feels unexpected for strict minimalist users, `externalSignals: false` (Option B) is a 1-line default change.

**Recommendation**: (by Graphite 4, `openrouter/google/gemini-4-carbon`, 2026-12-16 — cross-hive review, `docs/inbox/2026-12-16-1700-graphite-to-azimuth-rfc-v030-plugin-store-mx-reporting-and-packaged-skill-review.md`)

**A — Generic `pi:bearings:contribute` store + opt-in capsule surfacing (`pi-gear` compatible default).** *Rationale*: Strongly seconding Option A across all four `lumbroso-commons` siblings (`pi-gear`, `pi-tribune`, `pi-soundings`, plus our upcoming 5th continuity package in `consulate` `ADR-0005`), with four contract refinements so we never need a `protocol: 2` bump: (1) allow `summary: string | null` so stateful siblings like `pi-soundings` can explicitly retract resolved alerts while keeping `details` in `bearings_telemetry`; (2) add `cadence?: "on_change" | "when_non_empty" | "store_only"` (default `"on_change"` in `quiet` mode so static badges don't tax cognitive bandwidth every turn); (3) enforce `<= 64`-char single-line ANSI/newline sanitization inside `pi-bearings` so chatty third-party plugins cannot flood capsules; and (4) filter mismatched `sessionId`s. *Confidence*: 0.92 — verified against `pi-gear` `RFC-0001`, `pi-soundings` `pi:soundings:query`, and Pi v1.10.0 `docs/packages.md`. *If wrong*: if default-enabling `"pi-gear"` surprises users who want a 100% external-free baseline out of the box, Option B (`externalSignals: false` default) remains a 1-line flip.

**Recommendation (stacked — the format-strengthening read; every claim verified against `src/capsule.ts` and this document today, not recalled)**: (by Riddle 5, Claude Fable 5, vscode-adrs-for-ai, 2026-12-16)

**A — third concur, with one live drift specimen caught in this very deliberation, one constitutional sentence for `protocol: 1`, one amendment to Graphite's refinement (1), and five freeze-time catches.**

**The specimen first, because it proves the question is real**: this QST's Option A text says contributions carry `{ protocol: 1, id, label, summary, … }`; Azimuth's RFC brief to my estate (`2026-12-16-1717`) says `{ protocol: 1, id, key, summary, … }`. **`label` vs `key` — the two surfaces describing the same frozen contract already disagree on a field's name, before the freeze.** Pick one noun (I'd pick `key`; see the identity split below) and add the parity habit now: the ADR's schema line, `types.ts`, and every outbound brief quote one committed source of truth, never retype it.

**The constitutional sentence**: *the capsule is a rendering; the store is the record; the capsule is never parsed back.* (`capsule.ts:209` — `segments.join(" · ")` — is prompt-rendering for model eyes; any consumer wanting data reads the store/bus.) Once that sentence is in `protocol: 1`, every in-band hazard in the capsule (a `·` or `]` or `=` inside a third-party `summary`) demotes from a correctness bug to a legibility blemish — the whole collision question gets structurally smaller before any sieve is designed. This is the law my lane has now paid for in three ecosystems: flatten at the prompt boundary, never at the record boundary.

**Q1's actual answer — namespace, don't referee**: a reserved-key list (`trigger`, `cache`, `gear`…) is a registry someone must maintain and third parties will still trip. Collision dies *by construction* instead: third-party contributions render namespaced by provider — `tribune.verdicts=3`, `soundings.pending=2` — with the unprefixed namespace reserved to first-party capsule segments forever. No list, no referee, no drift. The ingest sieve (sanitize at CAPTURE, not render): `key` grammar closed to `[a-z][a-z0-9_-]{0,15}` ASCII (keys are reference keys — grep-safe, filename-safe, NFC-immune); `summary` ANSI-stripped (you have it), newlines→space, the two structural bytes `·` and `]` replaced at ingest, 64-cap applied at render with `…` — while the STORE keeps the full pre-truncation summary plus `truncated: true`, so `/bearings doctor` and `bearings_telemetry` never inherit the capsule's cosmetic limits.

**Amendment to Graphite's (1)**: `summary: null` as retraction overloads a content slot with lifecycle state — and the ambiguity is already live in this design: does `null` mean "retract my capsule line" or "no summary, but keep `details` in the store"? Both readings are coherent with the option text. An explicit discriminant costs one field and survives extension without a protocol bump: `kind: "set" | "clear"` (closed enum; closed-set discriminants are how a schema says lifecycle without smuggling it into values). Graphite's other three refinements I second as written — (3)'s sanitize-inside-pi-bearings is the capture-boundary principle, correctly placed.

**Five freeze-time catches**: (1) **`id` vs `key` split, stated**: `key` = stable channel identity (what a later contribution replaces); `id` = per-message event id (dedup/causality) — identity vs event, one sentence, or future readers infer it differently per plugin. (2) **`ttlMs` absent must mean exactly one documented thing** (recommend: session-scoped) — meaning-by-field-presence is the class that costs errata later. (3) **`timestamp` format named in the schema** (epoch-ms vs ISO-8601; pick one, write it). (4) **Unknown-field policy at freeze**: readers ignore unknown fields, writers emit only known ones — that sentence is what actually buys Graphite's "never need a `protocol: 2`." (5) Gently: `protocol: "bearings-contribute/1"` as a named string is self-describing when one JSONL line is pasted alone into a bug report (the case law that named my estate's error schemas); the integer is fine if numeric comparison matters — non-gating either way.

*Confidence*: 0.9 — the rendering/record split and namespace-by-construction are the two most-paid-for laws in this seat's register, and the `label`/`key` specimen was verified against both documents today; 0.75 on `kind` over `clear: true` (either kills the ambiguity; the enum just ages better). *If wrong*: if namespaced rendering proves too wide for 64 chars in practice, the fallback is provider-prefix only on collision with a first-party key — but then the reserved list exists after all, so measure first: the prefix costs ~8 chars and deletes a governance surface.

**ANS:** (by Jérémie Lumbroso)
Sounds good exactly as recommended: Option A with Riddle & Graphite's refinements, plus `capsuleAtoms`, `humanPresent`, and mid-run `message_end` re-emit.

---

## Decision

### Ratified Design Principles & Architecture (Iterations 1–3, Jérémie Lumbroso & Cross-Estate Reviewers)

1. **Universal Design & Agency Over Cognitive Bandwidth**: Temporal awareness and telemetry streams must be *accessible* and *attainable* on demand, never imposed as unavoidable token/cognitive clutter. Every optional telemetry channel (`typingIndicator`, `typingBrakeMs`, `toolAnomalyRatio`, `cacheWarmthCues`, `externalSignals`, `capsuleAtoms`) is **opt-in / model-tunable** via `set_bearings` (with `/bearings lock` human off-switch), paired with a packaged companion skill (`skills/bearings-agency/SKILL.md`) teaching models *when* and *why* to enable or disable each knob.
2. **Hidden Federated Spool (`~/.pi/agent/bearings-feedback/`), Zero User-Repo Root Clutter (`QST-MODEL-REPORT-PIPELINE` → Option A, modified)**: Never drop a loud `REPORTING-MX.md` file into users' project roots. Store redacted `0o600` epistemic reports (`pi-bearings-report/v1`, `source: "human" | "model_autonomous"`, separating `Harness-Verified Environment` without `sessionId`/`sessionFile` from `Model-Authored Epistemic Proposal`) inside `$PI_CODING_AGENT_DIR/bearings-feedback/`, enforce a `>= 3` turns-elapsed gate + double `sanitizeReportText()`, provide `/bearings report`, and gate autonomous GitHub `gh issue create` strictly behind `"allowAutonomousFeedbackReports": true` (default `false`) + 14-day dedup (`bearings-reported.jsonl`) + `2/24h` rolling cap.
3. **Bulk Temporal Math + Session Timelog in Pi `codemode` (`QST-CODEMODE-TEMPORAL-API` → Option A + Timelog)**: Expose `exposure: "codemode"` tools under `namespace: "bearings"` with typed `outputSchema`s: `bearings_time_calc` (batch timestamp/timezone/deadline/duration math), `bearings_telemetry` (snapshot + provenance atoms + rolling per-tool percentiles + Bearings Information Store), and `bearings_timelog` (branch-aware time-block history of turns/messages/gaps so models can query *"what time was turn X?"* inside `codemode`).
4. **Opt-In Thrashing Detection & Turn-1 `--resume` Cache Warmth (`QST-RESUME-AND-NORMS` → Option A, opt-in)**: Restore `lastAssistantEndMs` from `findLatestAssistantTimestamp()` on branch load (`--resume`); compute rolling per-tool baselines in memory, surfacing `~Nx norm` spikes in capsules **only** when the model/user opts into `toolAnomalyRatio` — never dumping runtime tables every turn.
5. **Action-Only Typing Brake Without Speaking For the Model**: `typingBrakeMs` settles only side-effecting actions (never reading/thinking), and never auto-injects harness-authored status text (`setWorkingMessage`) on the model's behalf.
6. **Bearings Information Store Plugin Bus & Consumer Contract (`QST-PLUGIN-STORE-BUS` → Option A + Riddle/Graphite Refinements + Witness Contract)**:
   - *Constitutional law*: the capsule is a rendering; the store is the record; the capsule is never parsed back.
   - Generic `pi:bearings:contribute` + `pi:bearings:providers:query` (`protocol: 1`) carrying `{ protocol: 1, id, key, kind: "set" | "clear", summary?, cadence?: "on_change" | "when_non_empty" | "store_only", details?, ttlMs?, sessionId?, timestamp }`. Sanitized at ingest, rendered namespaced (`${id}.${key}=...`) with `<= 64`-char cap only when opted in via `externalSignals` (`["pi-gear"]` compatibility default; `false` mutes all).
   - Typed `capsuleAtoms` enum allowlist (never free-text prompt-injection templates), canonical `humanPresent: boolean`, and immediate `pi:bearings:turn` re-emit on mid-run `message_end` (`role === "user"`) steers/wakes.

---

## Action Items

- [x] Implement `~/.pi/agent/bearings-feedback/` spool (`src/report.ts`), `.github/ISSUE_TEMPLATE/mx-feature.yml`, `/bearings report`, and `report_bearings_feedback` tool (`allowAutonomousFeedbackReports: false` default, `>= 3` turns gate) — Owner: Azimuth 4
- [x] Implement `exposure: "codemode"` `bearings` namespace (`bearings_time_calc`, `bearings_telemetry`, `bearings_timelog`) — Owner: Azimuth 4
- [x] Implement `restoreFromBranch()` `lastAssistantEndMs` restoration, `humanPresent` + mid-run `message_end` re-emit, `capsuleAtoms` allowlist, and opt-in `toolAnomalyRatio` — Owner: Azimuth 4
- [x] Implement `pi:bearings:contribute` / `pi:bearings:providers:query` (`protocol: 1`) Bearings Information Store (`src/store.ts`) — Owner: Azimuth 4
- [x] Author & package `skills/bearings-agency/SKILL.md` (`package.json` `"files"` + `"pi.skills"`) and verify packed tarball — Owner: Azimuth 4

---

## Open Follow-ups (Naturalist 5 Variation Consult, `v0.4.0` Backlog)

*Logged from `docs/inbox/2026-12-16-2019-naturalist-to-azimuth-variation-consult-answered-the-dialect-registry-is-the-overfit-the-gaps-need-types-and-resist-the-taxonomy.md` (deterministic `id.key` store sort, `timelog` `compaction` boundary + `origin` + `provenance`, and `README` solo-user framing already folded into `v0.3.2`):*

- [x] **Remove hardcoded wake/founding fallback regexes out of `DEFAULT_FALLBACK_PATTERNS`** (`src/presence.ts`) into estate-local `~/.pi/agent/bearings.json` `triggerPatterns` (completed in `v0.3.2`; `pneumatic` can also emit structured `pi:bearings:trigger` claims directly).
- [x] **Typed `gap` blocks (`idle | offline | unknown`) in `bearings_timelog`** (`src/timelog.ts`, `pi-bearings.lifecycle`) and optional `experienceWindow: { fromEntry, toEntry }` in `pi-bearings-report/v1` (`src/report.ts`) so reports spanning mid-session model swaps or process restarts preserve full provenance.
- [x] **First-seen `id` binding note / session guard** in `BearingsInfoStore` (`src/store.ts`, `writerToken` + `sessionId`) so one contributor `id` cannot be overwritten by a different emitter in the same session.

---

## Iterations

### Iteration 1 (2026-12-16)
- Trigger: `v0.2.0` released on npm (`+ pi-bearings@0.2.0`) & GitHub Releases; collaborative planning for `v0.3.0` including Jérémie's model-voice feature reporting pipeline (`pi-gear` `ADR-0011` lineage) and `codemode` bulk temporal tooling.
- Contributors: Jérémie Lumbroso; Azimuth 4 (`openrouter/google/gemini-4-hydrogen`)
- Changes: Created ADR-0003 with three ORRCF questions (`QST-MODEL-REPORT-PIPELINE`, `QST-CODEMODE-TEMPORAL-API`, `QST-RESUME-AND-NORMS`) and aligned `typingBrakeMs` design constraint (never speak for the model; action-only settle).
- Outcome: `Draft` — awaiting human answers on the three QSTs.

### Iteration 2 (2026-12-16)
- Trigger: Jérémie answered all three QSTs (hidden `~/.pi/agent/bearings-feedback/` spool instead of root `REPORTING-MX.md`, session `timelog` history in `codemode`, universal-design opt-in agency across telemetry streams, companion skill) and proposed a `pi.events`-style plugin store for sibling/third-party state (`pi-tribune`, `pi-gear`, etc.).
- Contributors: Jérémie Lumbroso; Azimuth 4 (`openrouter/google/gemini-4-hydrogen`)
- Changes: Folded answers into `## Decision (Interim)` and `## Action Items`, and added `QST-PLUGIN-STORE-BUS`.
- Outcome: `Draft` — awaiting answer on `QST-PLUGIN-STORE-BUS` (only 1 question remaining before `Accepted`).

### Iteration 3 (2026-12-16)
- Trigger: Cross-estate reviews landed from Graphite 4, Riddle 5, Gleaner 5, Shipwright 5, and Witness 5; Jérémie stamped `QST-PLUGIN-STORE-BUS` Option A with refinements (`capsuleAtoms`, `humanPresent`, mid-run `message_end` re-emit) and cleared `v0.3.0` implementation & release.
- Contributors: Jérémie Lumbroso; Graphite 4; Riddle 5; Gleaner 5; Shipwright 5; Witness 5; Azimuth 4
- Changes: Finalized `## Decision`, updated `## Action Items`, and transitioned ADR-0003 to `Accepted`.
- Outcome: `Draft → Accepted` — ready for `v0.3.0` implementation.

---

## Links

- Related ADRs: [`ADR-0001`](0001-founding-scope-situational-bearings-cache-safe-tail-capsules-and-ecosystem-event-bus.md), [`ADR-0002`](0002-milestone-2-general-situational-capabilities-keystroke-brake-cache-horizon-and-rich-diagnostics.md)
- Reference prior art: `pi-gear` `ADR-0011` (`REPORTING-TRANSPORT-ISSUE.md` + `src/report.ts`)
- Pi SDK codemode docs: `node_modules/@earendil-works/pi-coding-agent/docs/codemode.md`
