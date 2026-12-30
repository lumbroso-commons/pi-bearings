# pi-bearings

<p align="center">
  <img src="https://raw.githubusercontent.com/lumbroso-commons/pi-bearings/main/docs/assets/pi-bearings-bronze-cropped.png" alt="pi-bearings bronze gimbaled azimuth compass and sighting arc on an octagonal pedestal with meridian plum dial" width="220" />
</p>

> **The transcript is timeless. The turn never is.**

Situational bearings for the [Pi coding agent](https://pi.dev): who triggered the turn, whether a human is present, true idle time, shared deadlines, and bidirectional stream causality — delivered through prompt-cache-safe append-only capsules and a zero-dependency `pi:bearings:turn` (`protocol: 1`) event bus.

```bash
pi install npm:pi-bearings
```

---

## Why `pi-bearings` Exists

A conversation transcript is a timeless state buffer: a message sent **3 seconds later**, a message sent **2 days later**, and an automated **3:00 AM peer wake or cron job** look byte-identical in token space. Stripped of outside-the-stream bearings, models exhibit severe **urgency bias** — treating an unattended midnight background run like a live terminal emergency while failing to ask one 5-second clarifying question when a human is actually sitting right at the keyboard.

`pi-bearings` restores shared situational common ground in both directions:

1. **Direction of Origin (`trigger_source`)**: Distinguishes `human_interactive` from `peer_wake`, `async_callback`, `rpc_or_cron`, and `headless_print` — accepting structured trigger claims over `pi.events` (`pi:bearings:trigger`, `protocol: 1`) so inter-agent orchestrators never need string-scraping hacks (zero hardcoded wake/bot prefixes out of the box; optional custom `triggerPatterns` can be added in `~/.pi/agent/bearings.json`).
2. **Range & Presence (`human_idle` + `pane`)**: Tracks true elapsed time since the **human** last spoke (never reset by automated wakes) alongside live terminal focus (`DECSET 1004`), filtered live keystrokes (rolling back injected automation bursts), and `tmux` client/session attachment (`#{session_attached}:#{client_attached}:#{window_active}`), conditioning Pi's `cache_warming_decision` hook on real presence.
3. **Stream Causality (`Written at ...` + Mid-Stream Overlap)**:
   - *Model → Human*: Monochrome, zero-emoji footer badge (`Written at 14:32:08 (4m ago)`) via `ctx.ui.setStatus`, keeping Pi's built-in footer 100% intact without dangling separators.
   - *Human → Model*: Exact overlap provenance when a human queues a message mid-stream (`queued at 00:33:00 — 6s BEFORE your preceding reply finished streaming`).
4. **Landmarks & Rhythms (`/bearings deadline` + Tool Durations)**: Shared deadline countdowns (`/bearings deadline 17:00 "TACL submission"`), human calendar/rhythm transitions (`late-night`, `weekend`, multi-hour resume gaps), and measured wall-clock tool durations (`ToolExecutionEndEvent.durationMs`).
5. **100% KV-Cache & Preserved-Thinking Safe**: Projects `[bearings: ...]` strictly via append-only `before_agent_start` `display: false` capsules — zero system-prompt mutation, zero `restoreSystemMessages` prefix folding, and zero `thinking_dropped / prefix_binding_mismatch` errors.

---

## Commands

```text
/bearings                            # 1-line situational reading
/bearings doctor                     # Multi-line diagnostic breakdown (config, presence, cache, provenance, store)
/bearings report [list | <id>]       # Inspect or open/submit spooled MX feedback (~/.pi/agent/bearings-feedback/)
/bearings deadline <time> "<label>"  # Set or update a shared deadline landmark
/bearings deadline clear             # Clear the active deadline
/bearings quiet | verbose            # Control transition-only vs. every-turn capsules
/bearings lock | unlock              # Lock/unlock model parameter tuning via set_bearings
```

## Model-Agency Tool (`set_bearings`) & Universal-Design Posture

Models can tune their own situational parameters (`mode`, `typingIndicator`, `typingBrakeMs`, `slowToolThresholdMs`, `toolAnomalyRatio`, `cacheWarmthCues`, `externalSignals`, `capsuleAtoms`) with a documented `reason` — unless locked by the human via `/bearings lock` or `"lockModelOverrides": true` in `bearings.json`.

**What models are taught (`skills/bearings-agency/SKILL.md`)**: Every optional telemetry stream starts off by default. Models are explicitly instructed to leave optional channels off during ordinary short Q&A, keep `typingBrakeMs` at `0` in autonomous runs, never retry `set_bearings` after `/bearings lock`, and turn temporary diagnostic knobs (like `toolAnomalyRatio`) back off once finished.

## Bulk Temporal `codemode` & Model-Voice MX Reporting

- **`codemode` (`namespace: "bearings"`, `exposure: "codemode"`)**: Exposes `bearings_time_calc` (batch timestamp/timezone/delta/deadline math), `bearings_timelog` (branch turn time-block history), and `bearings_telemetry` (live snapshot, provenance atoms, rolling tool stats, plugin store) with **0 prompt tokens** when `codemode` is inactive.
- **Model-Voice MX Feedback (`report_bearings_feedback`)**: Saves secret-redacted `pi-bearings-report/v1` epistemic proposals locally in `~/.pi/agent/bearings-feedback/` (`0o600`, omitting `sessionId`/`sessionFile` from public GitHub issues). Autonomous GitHub submission via `gh` is disabled by default (`"allowAutonomousFeedbackReports": false`).

---

## Optional Configuration (`bearings.json`)

`pi-bearings` works out of the box with zero configuration. To customize defaults globally or per project, create `~/.pi/agent/bearings.json` (or `$PI_CODING_AGENT_DIR/bearings.json`) and/or `<project>/.pi/bearings.json`:

```json
{
  "mode": "quiet",
  "footerStatus": true,
  "cacheWarmingConditioning": true,
  "cacheWarmthCues": true,
  "typingIndicator": false,
  "typingBrakeMs": 0,
  "lockModelOverrides": false,
  "slowToolThresholdMs": 2000,
  "toolAnomalyRatio": 0,
  "externalSignals": ["pi-gear"],
  "capsuleAtoms": null,
  "allowAutonomousFeedbackReports": false,
  "resumeGapThresholdMs": 900000,
  "awayStopUnfocusedMs": 300000,
  "awayStopIdleMs": 900000,
  "triggerPatterns": [
    { "pattern": "^\\[ci-bot(?:\\s+from\\s+([^\\]]+))?\\]", "kind": "async_callback" }
  ]
}
```

- `mode`: `"quiet"` (emit capsules on regime transitions & 15m heartbeats) or `"verbose"` (every turn).
- `footerStatus`: set `false` to hide the `Written at ...` footer status badge.
- `cacheWarmingConditioning`: set `false` to leave Pi's default `cache_warming_decision` untouched.
- `cacheWarmthCues`: set `false` to omit `cache=cold` boundary cues from capsules (event bus still emits `cacheWarmth`).
- `typingIndicator`: set `true` to append a non-blocking `[bearings-typing: ...]` notice to tool results when the human is actively typing in the editor.
- `typingBrakeMs`: settle window in ms (`0` = off by default, max `4000`) to hold mutating tools briefly while active editor typing settles.
- `lockModelOverrides`: set `true` to prevent model calls to `set_bearings` from altering bearings settings.
- `slowToolThresholdMs`: minimum wall-clock tool duration in ms to surface in `slow_tools=` (`0` disables).
- `toolAnomalyRatio`: opt-in ratio (`0` = off; e.g. `3.0`) to flag tools running `>= Nx` their session median.
- `externalSignals`: controls which `pi:bearings:contribute` plugins appear in capsules (`["pi-gear"]` default, `true` for all, `false` for none).
- `capsuleAtoms`: ordered array of named atoms (e.g. `["trigger", "local", "presence", "pi_version"]`) to customize capsule projection (`null` = default).
- `allowAutonomousFeedbackReports`: set `true` to allow `report_bearings_feedback` to invoke `gh issue create` (default `false`; always saves locally first).
- `triggerPatterns`: custom regex matchers (`kind`: `"peer_wake" | "async_callback" | "rpc_or_cron" | "headless_print"`; optional capture group 1 populates `triggerSender`).

---

## Zero-Dependency Ecosystem Interoperability (`protocol: 1`)

`pi-bearings` works standalone for solo Pi users — zero sibling packages required — and also pairs seamlessly as the **Sensor** alongside [`pi-gear`](https://github.com/lumbroso-commons/pi-gear) (the inference cost/time **Actuator**) and [`pi-tribune`](https://github.com/lumbroso-commons/pi-tribune) (permission **Thresholds** & Intent Co-Pilot):

- **Emits `pi:bearings:turn` & `pi:bearings:human-presence` (`protocol: 1`)**: Broadcasts turn telemetry (`{ triggerSource, triggerSender, humanPresent, humanIdleMs, paneAttached, terminalFocused, lastKeystrokeAgeMs, editorDraftLength, cacheWarmth, cacheTtlSec, queuedBeforePrevEndMs, activeDeadline }`) plus throttled `pi:bearings:human-presence` (`focus_in` / `keystroke` / `human_active`) edges so sibling extensions never need their own `onTerminalInput` listeners.
- **Bearings Information Store (`pi:bearings:contribute` & `pi:bearings:providers:query`, `protocol: 1`)**: Allows any Pi extension to publish compact state stored at zero token cost for `/bearings doctor` and `bearings_telemetry`, with opt-in capsule rendering (`externalSignals`), alongside passive `pi:service-tier:state` folding. Supports `visibility: "human"` (advertised via `capabilities: ["visibility-human"]`) for sealed entries rendered **only** in `/bearings doctor` and structurally excluded from capsules, `codemode`, and `$PI_SESSION_FILE` `details`.
- **Listens on `pi:bearings:trigger` & `pi:bearings:human-active` (`protocol: 1`)**: Allows inter-agent transports, webhooks, and interactive TUI modals to register structured turn triggers or human activity cleanly with zero string coupling.

---

## Research & Architecture

- [`docs/adr/0001-founding-scope-situational-bearings-cache-safe-tail-capsules-and-ecosystem-event-bus.md`](docs/adr/0001-founding-scope-situational-bearings-cache-safe-tail-capsules-and-ecosystem-event-bus.md)
- [`docs/adr/0002-milestone-2-general-situational-capabilities-keystroke-brake-cache-horizon-and-rich-diagnostics.md`](docs/adr/0002-milestone-2-general-situational-capabilities-keystroke-brake-cache-horizon-and-rich-diagnostics.md)
- [`docs/adr/0003-milestone-3-model-voice-feature-reporting-pipeline-and-bulk-temporal-tooling.md`](docs/adr/0003-milestone-3-model-voice-feature-reporting-pipeline-and-bulk-temporal-tooling.md)
- [`docs/adr/0004-human-only-visibility-tier-for-plugin-store-and-capability-handshake.md`](docs/adr/0004-human-only-visibility-tier-for-plugin-store-and-capability-handshake.md)
- [`docs/research/2026-12-15-situational-awareness-beyond-token-stream/agent-situational-awareness-survey.md`](docs/research/2026-12-15-situational-awareness-beyond-token-stream/agent-situational-awareness-survey.md) — 1999–2026 HCI/systems literature & 8-harness audit (Horvitz, RIFTS, Lost Time, KV-cache prefix invariants)
- [`docs/research/2026-12-13-pi-situational-awareness-prior-art-and-vision.md`](docs/research/2026-12-13-pi-situational-awareness-prior-art-and-vision.md) — 5,680-package `pi.dev` prior-art & gap analysis

## Credits & License

Named **`pi-bearings`** (with the `/bearings` surface, `pi:bearings:turn` channel, and *"The transcript is timeless. The turn never is."* maxim) by **Mint 5** (`Claude Fable 5`, Lumbroso HQ hub ledger №167); founded and architected by **Graphite 4** (`Gemini 4 Carbon`) and **Jérémie Lumbroso**, building on [`passage-of-time-mcp`](https://github.com/jlumbroso/passage-of-time-mcp) (2025) and literature synthesis by **Carbon 4** (`Gemini 4 Carbon`).

MIT © 2026 Jérémie Lumbroso
