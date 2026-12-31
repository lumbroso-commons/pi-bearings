# Changelog

All notable changes to `pi-bearings` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.4.1] - 2026-12-30

### Added
- **Human-only plugin store tier (`visibility?: "all" | "human"`) & capability handshake (`ADR-0004`, `src/store.ts`, `src/types.ts`, `src/capsule.ts`, `src/index.ts`)**:
  - Adds `visibility: "human"` to `pi:bearings:contribute` with structural map separation inside `BearingsInfoStore` (`publicEntries` vs. `humanOnlyEntries`, deleting stale shadow copies on cross-tier key updates), guaranteeing `"human"` entries render exclusively in `/bearings doctor` (`store_plugins_human:`) and never enter `[bearings: ...]` capsules, `codemode` `bearings_telemetry()`, or persisted `CustomMessageEntry.details` (`$PI_SESSION_FILE`).
  - Advertises `capabilities: ["visibility-human"]` on both `pi:bearings:turn` (including `pi:bearings:query` replies) and `pi:bearings:providers:query` for load-order-independent discovery.

## [0.4.0] - 2026-12-22

### Added
- **Bronze gimbaled azimuth compass emblem (`pi.image` & `README.md`, `docs/assets/`)**: Added the transparent 16:9 pedestal azimuth compass & sighting arc (`docs/assets/pi-bearings-bronze-16-9.png`) as `package.json` `"pi.image"` for `pi.dev/packages/pi-bearings` and featured the cropped emblem (`docs/assets/pi-bearings-bronze-cropped.png`) at the top of `README.md`.
- **Typed `gap` blocks (`idle | offline | unknown`) in `bearings_timelog` (`src/timelog.ts`, `src/codemode.ts`, `src/index.ts`)**: Records lightweight `pi-bearings.lifecycle` (`start` / `shutdown`) markers and emits first-class `role: "gap"` blocks (`gapKind`, `gapDurationMs`, `gapFromEntryId`, `gapToEntryId`) so models distinguish live human pauses (`idle`) from closed-process periods (`offline`) and pre-lifecycle gaps (`unknown`).
- **Mixed-model `experienceWindow` provenance in `pi-bearings-report/v1` (`src/report.ts`, `src/tool.ts`)**: Captures redacted `{ fromEntry, toEntry, modelsInWindow, mixedModels }` across the branch without leaking `sessionId` or prompts.
- **First-seen contributor `id` binding in `BearingsInfoStore` (`src/store.ts`)**: Supports optional `writerToken` / `sessionId` binding so one contributor `id` cannot be overwritten by a conflicting emitter in the same session.

## [0.3.6] - 2026-12-22

### Added
- **Throttled `pi:bearings:human-presence` (`protocol: 1`) bus event (`src/types.ts`, `src/config.ts`, `src/index.ts`)**: Emits `focus_in` edges (5s bounce guard), `keystroke` pulses (throttled via `presenceEventCooldownMs`, default `60_000ms`), and `human_active` relays so sibling extensions (e.g. `pi-soundings` cross-session book sync) can consume presence events without registering their own `onTerminalInput` listeners.

### Fixed
- **Removed trailing `·` from `Written at HH:MM:SS (age)` footer status (`src/causality.ts`)**: Prevents dangling trailing `·` when `pi-bearings` runs alone or alongside `gear=normal`, and prevents `· ·` double-dot collisions beside bracketed sibling status pills (`pi-soundings`).

## [0.3.5] - 2026-12-17

### Added
- **Intervening non-human turn & draft-inception cues (`MX-20261217-193852-44C535`, `src/presence.ts`, `src/capsule.ts`, `src/index.ts`)**:
  - Surfaces `intervening_non_human=N (age_ago)` on `human_interactive` turns whenever recognized non-human turns (`pi:bearings:trigger` or configured `triggerPatterns`) occurred since the human's last turn (`0` extra tokens on ordinary 1-on-1 or agent-only turns), and persists intervening counts cleanly across `pi --resume` / `/tree`.
  - Records `draftStartedAtMs` on `0 -> >0` editor draft transition (clearing on abandoned/emptied drafts and rolling back on synthetic terminal wakes), surfacing `draft_started=before_prev_turn` when the user started composing before the preceding turn finished streaming even if they submitted after it settled.
  - Exposes `interveningNonHumanTurns`, `interveningNonHumanAgeMs`, and `draftStartedBeforePrevEndMs` on `BearingsTurnEvent` (`protocol: 1`).

## [0.3.4] - 2026-12-17

### Fixed
- **`pi:service-tier:state` consumer sync to `RFC-0001` Rev 7 (`src/types.ts`, `src/capsule.ts`, `src/index.ts`)**: Reads `attribution ?? setter` (supporting `"human" | "model" | "schedule"`), compares `baselineTier` against `requestedTier` instead of `displayLabel` (suppressing redundant `baseline=flex` on `/slow` baseline turns), and includes `source` + `sessionId` on `pi:service-tier:query`.

## [0.3.3] - 2026-12-17

### Fixed
- **Internal `pi-bearings:*` capsule classification in `bearings_timelog` (`src/timelog.ts`)**: Labels `pi-bearings:*` custom messages (e.g. `pi-bearings:capsule`) as `origin: "system"` (preserving `customType`) instead of misclassifying them as external `origin: "injected"` / `triggerSource: "async_callback"` turns.
- **Clarified `set_bearings` execution-time lock contract (`src/tool.ts`, `skills/bearings-agency/SKILL.md`)**: Explicitly documents that `set_bearings` enforces `/bearings lock` deterministically at execution time so callers/overseers never try to pre-verify lock state via `/bearings doctor`.

## [0.3.2] - 2026-12-16

### Changed
- **Zero hardcoded wake/estate prefix patterns (`src/presence.ts`)**: Emptied `DEFAULT_FALLBACK_PATTERNS` so `pi-bearings` ships zero hardcoded private/wake string scrapers by default; non-human turns are identified via Pi's `InputEvent.source` / `messageType: "custom"`, the structured `pi:bearings:trigger` (`protocol: 1`) bus, or user-configured `triggerPatterns` in `~/.pi/agent/bearings.json` / `.pi/bearings.json`.
- **Deterministic store ordering & `timelog` provenance (`src/store.ts`, `src/timelog.ts`, `src/codemode.ts`)**: Sorted plugin store segments deterministically by `id:key`, added explicit `compaction` horizon markers plus `origin` (`human | assistant | tool | injected | system`) and `provenance` (`restored | summarized`) to `bearings_timelog`, and added standalone solo-user framing in `README.md`.

## [0.3.1] - 2026-12-16

### Fixed
- **npm v11 `npm pack --dry-run --json` compatibility in tarball parity test (`tests/bearings.test.ts`)**: Handles both npm v10 array output (`[{ files }]`) and npm v11 object output (`{ files }`) so CI OIDC release runs (`npm@latest`) verify `skills/bearings-agency/SKILL.md` packaging cleanly.

## [0.3.0] - 2026-12-16

### Added
- **Bearings Information Store plugin bus (`pi:bearings:contribute` / `pi:bearings:providers:query`, `protocol: 1`, `src/store.ts`)**: Allows sibling and third-party Pi extensions to publish compact state (`id`, `key`, `kind: "set" | "clear"`, `summary`, `cadence`, `details`, `ttlMs`) stored at zero token cost in `/bearings doctor` and `bearings_telemetry`, and surfaced in capsules strictly on opt-in (`externalSignals`, keeping `"pi-gear"` compatibility default).
- **Bulk temporal math, session timelog, & telemetry in Pi `codemode` (`src/codemode.ts`, `src/timelog.ts`)**: Registers `bearings_time_calc`, `bearings_timelog` (branch-aware chronological turn time blocks), and `bearings_telemetry` (live snapshot, provenance atoms `sessionId`/`sessionFile`/`piVersion`, rolling tool stats, external store) under `exposure: "codemode"` (`namespace: "bearings"`) with `0` prompt tokens when `codemode` is off.
- **Model-voice epistemic MX feedback pipeline (`pi-bearings-report/v1`, `src/report.ts`, `.github/ISSUE_TEMPLATE/mx-feature.yml`)**: Adds hidden `~/.pi/agent/bearings-feedback/` (`0o600`) spool, `/bearings report [list | <ID> | --open | --gh]`, and opt-in `report_bearings_feedback` tool (`allowAutonomousFeedbackReports: false` default, `>= 3` turns-elapsed gate, double secret/PII redaction, 14-day dedup, `2/24h` rolling cap, omitting `sessionId`/`sessionFile` from public GitHub bundles).
- **Packaged `bearings-agency` companion skill (`skills/bearings-agency/SKILL.md`)**: Shipped via `"pi.skills": ["./skills"]` teaching models *when* and *why* to tune opt-in `set_bearings` knobs and turn them back off.
- **Universal-agency & consumer contract additions**: Added `capsuleAtoms` named-atom allowlist, opt-in `toolAnomalyRatio` (`~Nx` thrashing spike detection), canonical `humanPresent: boolean` + immediate `pi:bearings:turn` re-emit on mid-run `message_end` (`role === "user"`), and Turn-1 `lastAssistantEndMs` restoration across `pi --resume`.

## [0.2.0] - 2026-12-16

### Added
- **Model-agency `set_bearings` tool + human lock (`ADR-0002`, `src/tool.ts`)**: Allows the model to tune `mode`, `typingIndicator`, `typingBrakeMs`, `slowToolThresholdMs`, and `cacheWarmthCues` with a documented rationale to fit its task and context, while honoring `/bearings lock` / `/bearings unlock` and `"lockModelOverrides": true` in `bearings.json`.
- **Non-blocking `typingIndicator` & opt-in `typingBrakeMs` (`ADR-0002`)**: Leaves mutating tool timing untouched by default (`typingBrakeMs: 0`, `typingIndicator: false`), supports opt-in non-blocking `[bearings-typing: ...]` tool-result notices (preserving `structuredContent` and historical KV-cache prefixes), and supports opt-in bounded (`<= 4000ms`), abort-safe pre-dispatch settling on mutating tools when active editor text is present.
- **Prompt-cache warm/cold horizon (`cacheWarmth`, `cacheTtlSec`)**: Evaluates `lastAssistantEndMs` against Pi model metadata `ctx.model?.promptCache?.short` (never guessing when unset), emitting `cacheWarmth` on `pi:bearings:turn` and `cache=cold (>...)` transition cues in `[bearings: ...]` capsules.
- **`/bearings doctor` & passive SSH/Screen/Zellij presence (`src/capsule.ts`, `src/presence.ts`)**: Adds a multi-line monochrome diagnostic readout (`/bearings doctor`) alongside passive `$SSH_CONNECTION` / `$STY` / `$ZELLIJ` environment sensing.

## [0.1.1] - 2026-12-16

### Added
- **`lastKeystrokeAgeMs` on `pi:bearings:turn` (`protocol: 1`)**: Exposes live filtered human keystroke recency on both turn broadcasts and `pi:bearings:query` responses so downstream extensions can distinguish an actively typing user in an automated/peer-woken pane from an idle away state.
- **Optional user & project configuration (`~/.pi/agent/bearings.json`, `.pi/bearings.json`, `src/config.ts`)**: Lets any Pi user configure default `mode` (`quiet` / `verbose`), toggle `footerStatus` or `cacheWarmingConditioning`, adjust `slowToolThresholdMs` / `resumeGapThresholdMs` / idle thresholds, and register custom `triggerPatterns` without editing source code.
- **`pi:bearings:human-active` (`protocol: 1`) listener**: Resets `lastHumanInteractiveAt` (persisted to `pi-bearings.state`) when interactive TUI modals/overlays (which skip Pi's `InputEvent`) report human submission.

### Fixed
- **Synthetic terminal-injection keystroke rollback**: Non-human `user` turns injected via terminal automation (whether claimed via `pi:bearings:trigger`, non-interactive input source, or fallback/custom `triggerPatterns`) roll back their synthetic keystroke burst so injected prompts never fabricate `keystroke=0s`, while preserving real in-editor keystrokes across concurrent `async_callback` custom turns.

## [0.1.0] - 2026-12-15

### Added

- **Situational bearings capsules (`before_agent_start`, `display: false`)**: Prefix-cache-safe, preserved-thinking-safe append-only `[bearings: ...]` capsules carrying `triggerSource` (`human_interactive` vs. `peer_wake` vs. `async_callback` vs. `rpc_or_cron` vs. `headless_print`), wake-proof `humanIdleMs`, `DECSET 1004` terminal focus, `tmux` attachment (`#{session_attached}`), human calendar rhythms, slow-tool (`>=2s`) wall-clock durations, and `/bearings deadline` landmarks.
- **Outbound footer & inbound stream causality**: Monochrome `Written at HH:MM:SS (age) ·` status badge (`00-bearings-wrote`) and monotonic `context_with_system` mid-stream queue overlap provenance (`pi-bearings.overlap`).
- **Presence-conditioned cache warming**: `cache_warming_decision` hook favoring warm-cache retention when focused/active and curbing wasteful idle keepalives when detached/away.
- **Commands**: `/bearings` (`status | deadline <time> "<label>" | deadline clear | quiet | verbose`).
- **Zero-dependency ecosystem event bus (`protocol: 1`)**: Emits `pi:bearings:turn`, answers live `pi:bearings:query` requests mid-turn, accepts structured turn-origin claims on `pi:bearings:trigger`, and passively consumes `pi:service-tier:state` (`pi-gear` `RFC-0001`).

[Unreleased]: https://github.com/lumbroso-commons/pi-bearings/compare/v0.4.1...HEAD
[0.4.1]: https://github.com/lumbroso-commons/pi-bearings/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/lumbroso-commons/pi-bearings/compare/v0.3.6...v0.4.0
[0.3.6]: https://github.com/lumbroso-commons/pi-bearings/compare/v0.3.5...v0.3.6
[0.3.5]: https://github.com/lumbroso-commons/pi-bearings/compare/v0.3.4...v0.3.5
[0.3.4]: https://github.com/lumbroso-commons/pi-bearings/compare/v0.3.3...v0.3.4
[0.3.3]: https://github.com/lumbroso-commons/pi-bearings/compare/v0.3.2...v0.3.3
[0.3.2]: https://github.com/lumbroso-commons/pi-bearings/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/lumbroso-commons/pi-bearings/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/lumbroso-commons/pi-bearings/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/lumbroso-commons/pi-bearings/compare/v0.1.1...v0.2.0
[0.1.1]: https://github.com/lumbroso-commons/pi-bearings/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/lumbroso-commons/pi-bearings/releases/tag/v0.1.0
