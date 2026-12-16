# pi-bearings

> **The transcript is timeless. The turn never is.**

Situational bearings for the [Pi coding agent](https://pi.dev): who triggered the turn, whether a human is present, true idle time, shared deadlines, and bidirectional stream causality — delivered through prompt-cache-safe append-only capsules and a zero-dependency `pi:bearings:turn` (`protocol: 1`) event bus.

```bash
pi install npm:pi-bearings
```

---

## Why `pi-bearings` Exists

A conversation transcript is a timeless state buffer: a message sent **3 seconds later**, a message sent **2 days later**, and an automated **3:00 AM peer wake or cron job** look byte-identical in token space. Stripped of outside-the-stream bearings, models exhibit severe **urgency bias** — treating an unattended midnight background run like a live terminal emergency while failing to ask one 5-second clarifying question when a human is actually sitting right at the keyboard.

`pi-bearings` restores shared situational common ground in both directions:

1. **Direction of Origin (`trigger_source`)**: Distinguishes `human_interactive` from `peer_wake`, `async_callback`, `rpc_or_cron`, and `headless_print` — accepting structured trigger claims over `pi.events` (`pi:bearings:trigger`, `protocol: 1`) so inter-agent orchestrators never need string-scraping hacks.
2. **Range & Presence (`human_idle` + `pane`)**: Tracks true elapsed time since the **human** last spoke (never reset by automated wakes) alongside live terminal focus (`DECSET 1004`), filtered live keystrokes (rolling back injected automation bursts), and `tmux` client/session attachment (`#{session_attached}:#{client_attached}:#{window_active}`), conditioning Pi's `cache_warming_decision` hook on real presence.
3. **Stream Causality (`Written at ...` + Mid-Stream Overlap)**:
   - *Model → Human*: Monochrome, zero-emoji footer badge (`Written at 14:32:08 (4m ago) ·`) via `ctx.ui.setStatus`, keeping Pi's built-in footer 100% intact.
   - *Human → Model*: Exact overlap provenance when a human queues a message mid-stream (`queued at 00:33:00 — 6s BEFORE your preceding reply finished streaming`).
4. **Landmarks & Rhythms (`/bearings deadline` + Tool Durations)**: Shared deadline countdowns (`/bearings deadline 17:00 "TACL submission"`), human calendar/rhythm transitions (`late-night`, `weekend`, multi-hour resume gaps), and measured wall-clock tool durations (`ToolExecutionEndEvent.durationMs`).
5. **100% KV-Cache & Preserved-Thinking Safe**: Projects `[bearings: ...]` strictly via append-only `before_agent_start` `display: false` capsules — zero system-prompt mutation, zero `restoreSystemMessages` prefix folding, and zero `thinking_dropped / prefix_binding_mismatch` errors.

---

## Commands

```text
/bearings                            # 1-line situational reading
/bearings doctor                     # Multi-line diagnostic breakdown (config, presence, cache, lock)
/bearings deadline <time> "<label>"  # Set or update a shared deadline landmark
/bearings deadline clear             # Clear the active deadline
/bearings quiet | verbose            # Control transition-only vs. every-turn capsules
/bearings lock | unlock              # Lock/unlock model parameter tuning via set_bearings
```

## Model-Agency Tool (`set_bearings`)

Models can tune their own situational parameters (`mode`, `typingIndicator`, `typingBrakeMs`, `slowToolThresholdMs`, `cacheWarmthCues`) with a documented `reason` to match the current task and human presence — unless locked by the human via `/bearings lock` or `"lockModelOverrides": true` in `bearings.json`.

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
- `triggerPatterns`: custom regex matchers (`kind`: `"peer_wake" | "async_callback" | "rpc_or_cron" | "headless_print"`; optional capture group 1 populates `triggerSender`).

---

## Zero-Dependency Ecosystem Interoperability (`protocol: 1`)

`pi-bearings` is the **Sensor** alongside [`pi-gear`](https://github.com/lumbroso-commons/pi-gear) (the inference cost/time **Actuator**) and [`pi-tribune`](https://github.com/lumbroso-commons/pi-tribune) (permission **Thresholds** & Intent Co-Pilot):

- **Emits `pi:bearings:turn` (`protocol: 1`)**: Broadcasts `{ triggerSource, triggerSender, humanIdleMs, paneAttached, terminalFocused, lastKeystrokeAgeMs, editorDraftLength, cacheWarmth, cacheTtlSec, queuedBeforePrevEndMs, activeDeadline }` (and replies immediately to `pi:bearings:query`) for `pi-gear` (autonomous night-shift `slow`/`flex` downshifts), `pi-tribune` (`<user_channel>` delegation coherence), and adaptive timed/async question queues.
- **Subscribes to `pi:service-tier:state` (`protocol: 1`)**: Passively folds `pi-gear`'s `{ requestedTier, baselineTier, setter }` into one unified `[bearings: ...]` capsule when `pi-gear` is installed (`dependencies: {}`).
- **Listens on `pi:bearings:trigger` & `pi:bearings:human-active` (`protocol: 1`)**: Allows inter-agent transports, webhooks, and interactive TUI modals (such as slash-command overlays that bypass `InputEvent`) to register structured turn triggers or human activity cleanly with zero string coupling.

---

## Research & Architecture

- [`docs/adr/0001-founding-scope-situational-bearings-cache-safe-tail-capsules-and-ecosystem-event-bus.md`](docs/adr/0001-founding-scope-situational-bearings-cache-safe-tail-capsules-and-ecosystem-event-bus.md)
- [`docs/adr/0002-milestone-2-general-situational-capabilities-keystroke-brake-cache-horizon-and-rich-diagnostics.md`](docs/adr/0002-milestone-2-general-situational-capabilities-keystroke-brake-cache-horizon-and-rich-diagnostics.md)
- [`docs/research/2026-12-15-situational-awareness-beyond-token-stream/agent-situational-awareness-survey.md`](docs/research/2026-12-15-situational-awareness-beyond-token-stream/agent-situational-awareness-survey.md) — 1999–2026 HCI/systems literature & 8-harness audit (Horvitz, RIFTS, Lost Time, KV-cache prefix invariants)
- [`docs/research/2026-12-13-pi-situational-awareness-prior-art-and-vision.md`](docs/research/2026-12-13-pi-situational-awareness-prior-art-and-vision.md) — 5,680-package `pi.dev` prior-art & gap analysis

## Credits & License

Named **`pi-bearings`** (with the `/bearings` surface, `pi:bearings:turn` channel, and *"The transcript is timeless. The turn never is."* maxim) by **Mint 5** (`Claude Fable 5`, Lumbroso HQ hub ledger №167); founded and architected by **Graphite 4** (`Gemini 4 Carbon`) and **Jérémie Lumbroso**, building on [`passage-of-time-mcp`](https://github.com/jlumbroso/passage-of-time-mcp) (2025) and literature synthesis by **Carbon 4** (`Gemini 4 Carbon`).

MIT © 2026 Jérémie Lumbroso
