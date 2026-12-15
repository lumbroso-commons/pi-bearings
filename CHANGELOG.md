# Changelog

All notable changes to `pi-bearings` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-15

### Added

- **Situational bearings capsules (`before_agent_start`, `display: false`)**: Prefix-cache-safe, preserved-thinking-safe append-only `[bearings: ...]` capsules carrying `triggerSource` (`human_interactive` vs. `peer_wake` vs. `async_callback` vs. `rpc_or_cron` vs. `headless_print`), wake-proof `humanIdleMs`, `DECSET 1004` terminal focus, `tmux` attachment (`#{session_attached}`), human calendar rhythms, slow-tool (`>=2s`) wall-clock durations, and `/bearings deadline` landmarks.
- **Outbound footer & inbound stream causality**: Monochrome `Written at HH:MM:SS (age) ·` status badge (`00-bearings-wrote`) and monotonic `context_with_system` mid-stream queue overlap provenance (`pi-bearings.overlap`).
- **Presence-conditioned cache warming**: `cache_warming_decision` hook favoring warm-cache retention when focused/active and curbing wasteful idle keepalives when detached/away.
- **Commands**: `/bearings` (`status | deadline <time> "<label>" | deadline clear | quiet | verbose`).
- **Zero-dependency ecosystem event bus (`protocol: 1`)**: Emits `pi:bearings:turn`, answers live `pi:bearings:query` requests mid-turn, accepts structured turn-origin claims on `pi:bearings:trigger`, and passively consumes `pi:service-tier:state` (`pi-gear` `RFC-0001`).

[0.1.0]: https://github.com/lumbroso-commons/pi-bearings/releases/tag/v0.1.0
