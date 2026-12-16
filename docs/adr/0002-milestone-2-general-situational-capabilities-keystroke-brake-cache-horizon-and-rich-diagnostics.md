<!-- adr template version: "adr 3.12.0" -->

# ADR-0002: Milestone 2 — General-User Situational Capabilities (Pre-Dispatch Typing Brake, Cache-TTL Horizon, & Rich Diagnostics)

- **Date**: 2026-12-16
- **Iteration**: 1
- **Status**: Draft
- **Deciders**: Jérémie Lumbroso; Azimuth 4 (`azimuth@pi-bearings`, `openrouter/google/gemini-4-hydrogen`)

**TL;DR**: Expand `pi-bearings` beyond `v0.1.1` with three broadly useful, ecosystem-agnostic Pi capabilities grounded in our 1999–2026 survey (`agent-situational-awareness-survey.md`): a bounded pre-dispatch Human-Typing Brake on mutating tools, native `model.promptCache` TTL horizon sensing, and richer `/bearings doctor` + non-tmux environment diagnostics.

---

## Originating Context

**Source**:
- `docs/research/2026-12-15-situational-awareness-beyond-token-stream/agent-situational-awareness-survey.md` (Unaddressed Gaps #2 and #4)
- `docs/research/2026-12-13-pi-situational-awareness-prior-art-and-vision.md`
- Post-`v0.1.1` conversation (2026-12-16) prioritizing general utility for all Pi users without overfitting to internal crew tooling (`pneumatic`, `pi-soundings`, `pi-tribune`).

**Agency Grant**: Propose clean architectural options in ADR-0002 for human decision before implementing Milestone 2 (`v0.2.0`).

---

## Explicitation

**What I understand**:

1. **Human-Typing Brake (Survey Gap #4)** — Fast multi-step tool loops can fire mutating tool calls (`bash`, `edit`, `write`) while a user is mid-sentence typing a steering correction in Pi's editor (`ctx.ui.getEditorText()`), creating race conditions between tool side effects and human input.
2. **Cache-TTL Expiry Horizon (Survey Gap #2)** — Pi's own model catalog (`ctx.model.promptCache?: { short?: number; long?: number }`) declares provider cache lifetimes in seconds (`300` / `3600`), and `pi-bearings` already records `lastAssistantEndMs`; exposing warm-vs.-cold cache horizon state benefits any Pi user and any extension (not only `pi-gear`).
3. **Diagnostic & Non-`tmux` Ergonomics** — General Pi users run across plain terminals, SSH, GNU Screen, Zellij, and `tmux`, and need an easy way to inspect active `bearings.json` config, observed focus/multiplexer state, and bus behavior without reading session JSONLs.

**Assumptions**:

- Any Milestone 2 addition must preserve `dependencies: {}`, zero `systemPrompt` / `pi.on("context")` prefix-folding regressions, and Strike №150 monochrome/no-emoji UI hygiene.
- Any `tool_call` pause must be strictly bounded, abort-signal aware (`ctx.signal`), and skipped in non-TUI modes (`print`, `rpc`, `json`) and for read-only tools.

**Confirm**: Confirm the three design choices below (`QST-TYPING-BRAKE`, `QST-CACHE-TTL-HORIZON`, `QST-RICH-DIAGNOSTICS`) before Milestone 2 implementation begins.

---

## Questions

### QST-TYPING-BRAKE: Should `pi-bearings` hold mutating `tool_call`s briefly while the human is actively typing a draft in the TUI editor?
- Status: answered
- Why asking: Holding a `tool_call` handler adds a deliberate pause before side-effecting tools (`bash`, `powershell`, `edit`, `write`) when the human has unsubmitted text in the editor and typed within the last 1.5s. Whether this should be enabled by default, opt-in via `bearings.json`, hard-blocking, or telemetry-only directly shapes daily Pi UX.
- Need: pick a letter (or override — an answer in any shape is complete)

Options:
- **A — Soft pause with editor-draft guard (default on, `typingBrakeMs: 1500`, `4000ms` cap)**: In `tool_call`, when `ctx.hasUI && ctx.mode === "tui"`, the tool is not read-only (`bash`, `powershell`, `edit`, `write`, or custom tools without `annotations.readOnlyHint === true`), `lastKeystrokeAgeMs < typingBrakeMs`, and `ctx.ui.getEditorText().trim().length > 0`, wait briefly (abortable via `ctx.signal`) until typing settles for `typingBrakeMs` or `4000ms` max elapses; configurable (`0` disables).
- **B — Opt-in soft pause (`typingBrakeMs: 0` default)**: Identical bounded abort-safe pause mechanism and editor-draft guard as A, but disabled out of the box until a user sets `"typingBrakeMs": 1500` in `bearings.json`.
- **C — Hard-block + notify**: Return `{ block: true, reason: "Human actively typing in editor" }` when `lastKeystrokeAgeMs < 1500` and editor text is non-empty, halting the tool batch immediately instead of waiting.
- **D — Telemetry-only**: Expose `editorDraftActive` / `lastKeystrokeAgeMs` only without intercepting `tool_call`.

**Recommendation**: (by Azimuth 4, openrouter/google/gemini-4-hydrogen, 2026-12-16)

**A — Soft pause with editor-draft guard.** *Rationale*: Gating on `ctx.ui.getEditorText().trim().length > 0` ensures arrow-key scrolling or terminal focus events (`\x1b[I`) never pause a tool call, while an abort-safe 1.5s settle window (capped at 4s) eliminates tool-vs.-keystroke races during fast `bash`/`edit` loops without breaking non-TUI runs (`rpc`/`print`) or read-only tools (`read`, `grep`, `find`, `ls`); users who dislike any pause can set `"typingBrakeMs": 0` in `bearings.json`. *Confidence*: 0.78 — because `ctx.ui.getEditorText()` and `ToolAnnotations.readOnlyHint` are verified present in `@earendil-works/pi-coding-agent` v1.8.0 `types.d.ts`, though live UX comfort during multi-tool runs remains to be dogfooded. *If wrong*: if dogfooding shows even draft-gated pauses feel sluggish when typing future-turn notes during long builds, flips to **B**.

**ANS:** (by Jérémie Lumbroso)
The "brake" is a great idea, but, no, I think there's something objectionable about adding brakes to people's harness by default, uninvited, unexplained, undiscussed. But this feature is interesting, so here's what I would suggest:
- Option B with as much telemetry as possible (as suggested Option D);
- in particular, the important feature here is giving the model awareness that a user sent message was sent before another turn of theirs (which we already have I think?), so when a message that was sent before a message of their arrives, they understand the temporal order;
- what we could add, as a feature, is a switchable "typing indicator": When the model is engaged in work, and the user is typing, we could slip a notification "Don't stop what you are doing, but know that the user is currently typing and may send a message shortly (time, current buffer size, last keystroke)" or something like that. It would be opt-in as well;
- finally, here's the killer feature, in my opinion:
   - allowing the model to turn these feature on/off depending on what they find their needs to be
   - documenting what the options so the model can make informed decisions

We saw this at work, when, in `pi-gear`, the package that federates/universalizes different token inference speed tiers, models have turned themselves down to "slow" to save cost when not engaged in urgent or interactive work with a human — we just needed to make the ability theirs. Here, I predict that when we give models the ability to fine-tune these parameters, and give them the option and why they might use each tool (important), then they'll choose the best options to any given circumstances.

I think, given our philosophy (I guess in ThirdX echo), is increasingly about giving models full agency over parameters, I think we might consider an "off switch" that the human user can turn on, when they want to "lock" parameters/settings.

Note: The "users who dislike any pause" will definitely turn it off, but there's a risk they might resent us making this feature opt-in, and their reaction might range from silently dropping our package, to hunting us down until the end of times for the impudence of slowing down their token churning!! So I'd be careful with that!

---

### QST-CACHE-TTL-HORIZON: Should `pi-bearings` track prompt-cache warm/cold horizon using `ctx.model.promptCache`?
- Status: answered
- Why asking: Pi v1.8.0 models optionally declare `promptCache?: { short?: number; long?: number }` (in seconds). Knowing whether the session crossed its cache-expiry boundary (e.g. `> 5m` idle) is useful both on the `pi:bearings:turn` event bus and optionally inside `[bearings: ...]` capsules, without coupling `pi-bearings` to any external tier extension.
- Need: pick a letter (or override — an answer in any shape is complete)

Options:
- **A — Bus + cold-cliff transition cue**: Compute `cacheWarmth: "warm" | "cold" | "unknown"` and `cacheTtlSec: number | null` from `now - lastAssistantEndMs` vs. `ctx.model?.promptCache?.short` (reporting `"unknown"` whenever the active model omits `promptCache`). Emit both fields on `pi:bearings:turn` and add `cache=cold (>5m)` to `[bearings: ...]` capsules only when crossing into cold state.
- **B — Event bus only**: Emit `cacheWarmth` and `cacheTtlSec` on `pi:bearings:turn` for extensions, keeping `[bearings: ...]` capsule text strictly focused on human/wall-clock situational bearings.
- **C — Defer**: Leave prompt-cache TTL tracking entirely outside `pi-bearings`.

**Recommendation**: (by Azimuth 4, openrouter/google/gemini-4-hydrogen, 2026-12-16)

**A — Bus + cold-cliff transition cue.** *Rationale*: `ctx.model.promptCache` is first-party Pi SDK metadata (`node_modules/@earendil-works/pi-coding-agent/docs/models.md:106`), and `pi-bearings` already holds `lastAssistantEndMs`; emitting `cacheWarmth` only when `promptCache` is declared avoids guessing and surfaces cache-cliff crossings to any extension or model with zero extra dependencies. *Confidence*: 0.82 — because the SDK metadata and timing state already exist in process, leaving only whether models benefit from seeing `cache=cold` in capsules. *If wrong*: if models act suboptimally or treat `cache=cold` as noise in transcripts, flips to **B**.

**ANS:** (by Jérémie Lumbroso)
Yes, definitely Option A. Computing the data point and surfacing it are different decisions: We should strive to collect any data point that may be relevant to the model, and let them turn information streams on/off depending on what they find helpful. This might change in the context, situation, or role; it might change based on the model class or their context window size, and so on.

---

### QST-RICH-DIAGNOSTICS: How should `/bearings` surface detailed diagnostics and non-`tmux` environment presence?
- Status: answered
- Why asking: Today `/bearings` emits a single compact notification line and only inspects `$TMUX`. General Pi users also work over SSH, GNU Screen, or Zellij and need an approachable way to inspect loaded `bearings.json` config, focus observation state, and recent slow tools.
- Need: pick a letter (or override — an answer in any shape is complete)

Options:
- **A — Multi-line `/bearings status` + passive env detection**: Expand bare `/bearings` and `/bearings status` into a multi-line monochrome diagnostic readout (loaded config paths, presence/focus/SSH/multiplexer, deadline, recent slow tools) and passively detect `$SSH_CONNECTION`, `$STY`, and `$ZELLIJ` alongside `$TMUX`.
- **B — Compact 1-line `/bearings` + `/bearings doctor` (with passive env detection)**: Keep bare `/bearings` / `/bearings status` as a crisp 1-line summary toast, add `/bearings doctor` for the full multi-line diagnostic breakdown (loaded `bearings.json` layers, DECSET 1004 status, multiplexer/SSH env, slow-tool log, active deadline), and include passive `$SSH_CONNECTION` / `$STY` / `$ZELLIJ` detection.
- **C — Status quo**: Keep 1-line `/bearings` and `$TMUX`-only presence detection.

**Recommendation**: (by Azimuth 4, openrouter/google/gemini-4-hydrogen, 2026-12-16)

**B — Compact 1-line `/bearings` + `/bearings doctor` (with passive env detection).** *Rationale*: Pi's `ctx.ui.notify()` toast works best as a glanceable 1-line readout during routine checks, while a dedicated `/bearings doctor` subcommand gives users and bug-reporters full visibility into `bearings.json` layering, focus-event state, and non-`tmux` (`SSH`/`Screen`/`Zellij`) environment flags without shelling out. *Confidence*: 0.85 — because zero-cost env-var sensing adds no latency and separating `status` vs. `doctor` keeps both daily and debugging flows clean. *If wrong*: if users expect bare `/bearings` itself to display the full multi-line diagnostic panel, flips to **A**.

**ANS:** (by Jérémie Lumbroso)
OK, deferring to your recommendation, Option B, as it seems to be giving distinguished/discernible jobs to the verbs.

---

## Iterations

### Iteration 1 (2026-12-16)
- Trigger: `v0.1.1` shipped and OIDC-validated on npm; kickoff of Milestone 2 general-user capabilities.
- Contributors: Azimuth 4 (`openrouter/google/gemini-4-hydrogen`)
- Changes: Drafted ADR-0002 with three ORRCF questions (`QST-TYPING-BRAKE`, `QST-CACHE-TTL-HORIZON`, `QST-RICH-DIAGNOSTICS`).
- Outcome: `Draft` — awaiting human answers on the three QSTs.

---

## Links

- Related ADRs: [`ADR-0001`](0001-founding-scope-situational-bearings-cache-safe-tail-capsules-and-ecosystem-event-bus.md)
- Related research: [`docs/research/2026-12-15-situational-awareness-beyond-token-stream/agent-situational-awareness-survey.md`](../research/2026-12-15-situational-awareness-beyond-token-stream/agent-situational-awareness-survey.md)
