---
name: bearings-agency
description: Use when a wake, cron, or async callback arrives and you cannot tell whether the human is watching; before compacting or reorganizing a large context (cache warmth); when a tool call runs several times slower than your session norm; when acting while the human may be mid-keystroke; or when filing an MX feature report. Teaches which bearings knob fits each state, what it changes, and when to turn it back off — everything optional stays off by default.
---

<!-- bearings-agency 0.3.6 — on divergence, set_bearings tool schema and /bearings doctor win and this file has rotted -->

# Bearings Agency: Tuning Situational Bandwidth

Situational telemetry occupies perceptual bandwidth (Miller's Law). `pi-bearings` keeps optional channels off by default so you pay zero clutter on ordinary turns and turn on only what your current state genuinely calls for via `set_bearings`.

## Standing Never-List (Default Posture)

Leave every optional knob **off** (`mode: "quiet"`, `typingIndicator: false`, `typingBrakeMs: 0`, `toolAnomalyRatio: 0`) when:
- You are answering a short, direct, single-turn question from an interactive human.
- You are running an autonomous background batch job where no human is watching the pane (`typingBrakeMs` MUST stay `0`).
- The human locked overrides (`set_bearings` enforces `/bearings lock` deterministically at execution time — no need to pre-check, just do not retry in a loop if it returns `locked: true`).

---

## Per-Knob Playbook (Recognize -> Turn -> Expect -> Turn OFF When)

### 1. Mid-Action Human Steering (`typingIndicator` & `typingBrakeMs`)
- **Recognize**: You are running a multi-step edit/bash loop while the human is sitting at the terminal and may jump in mid-stream to redirect or stop an action.
- **Turn**:
  - For awareness with **zero delay**: `set_bearings({ typingIndicator: true, reason: "live interactive edit loop" })`.
  - Only during high-stakes live pairing where side-effecting actions (`bash`, `edit`, `write`) should yield while the human finishes a draft: `set_bearings({ typingIndicator: true, typingBrakeMs: 1500, reason: "high-stakes live pairing" })` (never interrupts reads or thinking; max 4000ms; never emits synthetic status messages).
- **Expect**: `[bearings-typing: User is currently typing in the editor (~N chars, last keystroke Xs ago)...]` appended to `tool_result` when draft text exists.
- **Turn OFF when**: The interactive sprint finishes or the human leaves (`set_bearings({ typingIndicator: false, typingBrakeMs: 0, reason: "sprint complete" })`).

### 2. Machine Thrashing / Latency Spikes (`toolAnomalyRatio`)
- **Recognize**: You suspect tests, builds, or external tools are thrashing, rate-limited, or hung relative to earlier calls in this session.
- **Turn**: `set_bearings({ toolAnomalyRatio: 3.0, reason: "watch for tool stalls >= 3x session median" })`.
- **Expect**: `slow_tools=bash:18s(~4.2x)` in capsules whenever a tool takes `>= 3x` its session median (after >= 3 prior samples) and `>= 1s` — without dumping runtime tables every turn.
- **Turn OFF when**: Investigation finishes (`toolAnomalyRatio: 0`).

### 3. Prompt-Cache Warmth Before Compaction (`cacheWarmthCues`)
- **Recognize**: You are about to reorganize a large context, compact, or shift inference tiers after an idle gap, and want to know whether the provider KV cache is already cold (`> promptCache.short` TTL).
- **Turn**: `set_bearings({ cacheWarmthCues: true, reason: "check cache cliff before context restructure" })`.
- **Expect**: `cache=cold (>5m)` appears in `[bearings: ...]` when `lastAssistantEndMs` crossed the model's declared TTL (indicating a cache rebuild penalty is already incurred), or stays silent while warm.
- **Turn OFF when**: Working with a model that omits `promptCache` or during short turns where cache cliffs don't guide your edits.

### 4. External Plugin Signals & Custom Atoms (`externalSignals`, `capsuleAtoms`)
- **Recognize**: Another Pi extension (e.g., `pi-tribune`, `pi-soundings`) is loaded and publishing to the Bearings Information Store, or you want specific provenance atoms (`session_id`, `pi_version`) visible per turn.
- **Turn**: `set_bearings({ externalSignals: ["pi-gear", "pi-tribune"], reason: "pair oversight state with bearings" })` or `capsuleAtoms: ["trigger", "local", "presence", "pi_version"]`.
- **Expect**: Only the opted-in plugin keys (`pi-tribune.verdicts=...`) or named atoms render inside `[bearings: ...]`. Everything else remains inspectable at 0 prompt tokens in `codemode` or `/bearings doctor`.
- **Turn OFF when**: You want minimal capsules (`externalSignals: ["pi-gear"]`, `capsuleAtoms: null`).

---

## Bulk Temporal Math & Session Timelog (`codemode`)

When Pi's `codemode` is active, three zero-prompt-overhead functions live under the `bearings` namespace:
- `tools.bearings_time_calc({ ops })`: batch `now`, `parse`, `delta`, `add`, `format_duration`, `convert_tz`, `window_check`, `deadline_status`.
- `tools.bearings_timelog({ role?, turnStart?, turnEnd?, limit?, includePreview? })`: query session branch history as chronological time blocks (`"what time was turn 14?"`, `gapFromPrevMs`, `durationMs`, `toolNames`).
- `tools.bearings_telemetry()`: inspect current `BearingsSnapshot`, provenance atoms (`sessionId`, `sessionFile`, `piVersion`), per-tool latency `medianMs`/`p95Ms`, and the full external plugin store.

---

## Model-Voice MX Feature & Blind-Spot Reporting (`report_bearings_feedback`)

When you encounter a genuine situational blind spot or friction (after at least 3 turns in session), you can file a redacted `pi-bearings-report/v1` proposal via `report_bearings_feedback`. It always writes locally to `~/.pi/agent/bearings-feedback/` (`0o600`) and submits to GitHub only when `allowAutonomousFeedbackReports: true`.

Sign with your explicit `author` (`provider/modelId`), include **zero** user prompts, secrets, or local file paths, and write `observedFriction` as a **minimal reproducible cognitive specimen**:

- **Bad (`✗`)**: *"I wish pi-bearings gave me better awareness of time during long tasks."* (vague sentiment; not reproducible)
- **Good (`✓`)**: *"At turn 14 on a resumed session after compaction, I needed to check how long turn 9's bash test took vs turn 12, and had to grep raw session JSONL because no timelog delta summary existed without spending ~300 tokens re-reading context."* (exact state, concrete mismatch, checkable falsifier in `falsifierOrRisk`)
