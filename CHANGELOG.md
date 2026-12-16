# Changelog

All notable changes to `pi-bearings` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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

[Unreleased]: https://github.com/lumbroso-commons/pi-bearings/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/lumbroso-commons/pi-bearings/compare/v0.1.0...v0.1.1
[0.1.0]: https://github.com/lumbroso-commons/pi-bearings/releases/tag/v0.1.0
