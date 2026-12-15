<!-- adr template version: "adr 3.12.0" -->

# ADR-0001: Founding scope — situational bearings, prefix-cache-safe append-only capsules, and the `pi:bearings:*` (`protocol: 1`) sensor bus

- **Date**: 2026-12-15
- **Iteration**: 1
- **Status**: Accepted
- **Deciders**: Jérémie Lumbroso; Graphite 4 (`openrouter/google/gemini-4-carbon`, founding architect); Mint 5 (`claude-fable-5`, Strike №167 naming & maxim)

**Maxim (Strike №167):** ***"The transcript is timeless. The turn never is."***

**TL;DR**: Build `lumbroso-commons/pi-bearings` as a zero-dependency (`dependencies: {}`) situational-awareness sensor package for Pi (`@earendil-works/pi-coding-agent` >= 1.0), combining: (1) outbound human-facing `Written at HH:MM:SS (age) ·` monochrome footer status, (2) inbound model-facing turn bearings (`trigger_source`, true `human_idle`, `DECSET 1004` + `tmux` presence, mid-stream queue overlap causality, `/bearings deadline` landmarks, human calendar rhythms, and measured tool wall-clock durations) delivered strictly via append-only `before_agent_start` `display: false` capsules so KV-cache prefixes and preserved-thinking cryptographic bindings never break, (3) presence-conditioned `cache_warming_decision` overrides, and (4) the `pi:bearings:turn` & `pi:bearings:trigger` (`protocol: 1`) event bus for `pi-gear`, `pi-tribune`, `pi-pneumatic`, and adaptive timed/async question queues.

---

## Originating Context

- **Heritage & Prior Art**:
  1. [`jlumbroso/passage-of-time-mcp`](https://github.com/jlumbroso/passage-of-time-mcp) (Jérémie Lumbroso, June 2025) — equipping LLMs with deterministic time deltas, human day/night rhythms, and deadline awareness.
  2. Live 5,680-package `pi.dev/packages` audit (`docs/research/2026-12-13-pi-situational-awareness-prior-art-and-vision.md`) — exposing 15+ human-only TUI clocks/footers vs. near-zero Model-Experience (MX) presence grounding, plus the `restoreSystemMessages` prefix-folding cache trap (`giladbarnea/pi-context-auto-heads-up#2`, verified in Pi v1.8.0 `runner.js:102`).
  3. 1999–2026 literature & 8-harness survey (`docs/research/2026-12-15-situational-awareness-beyond-token-stream/agent-situational-awareness-survey.md`) — connecting Horvitz (1999, 2003 Expected Cost of Interruption), Shaikh et al. (ACL 2025 `RIFTS`: 2.22% LLM clarification initiative vs. 45% overresponse hedging), and Liu et al. (2026 *In Search of Lost Time*: 37%–99.5% runtime underestimation cured by measured wall-clock tool telemetry).
  4. Herbert Simon's *Architecture of Complexity* (1962) — separating **sensing outside-the-stream presence & time (`pi-bearings`)** from **actuating wire service tiers (`pi-gear`)**, **governing permission thresholds (`pi-tribune`)**, **inter-agent transport (`pi-pneumatic`)**, and **timed/async reversible-decision question queues**.

---

## Decision

1. **Append-Only Cache-Safe Delivery Law**: Never mutate `systemPrompt`, never rewrite historical messages, and never return temporary turn-only array replacements from `pi.on("context")` (which triggers `restoreSystemMessages` folding and drops Anthropic/Gemini/OpenAI preserved-thinking signatures). Deliver `[bearings: ...]` via `before_agent_start` returning `{ message: { customType: "pi-bearings:capsule", content, display: false, details } }` on regime transitions (or every turn in `/bearings verbose` mode).
2. **Decoupled `pi:bearings:trigger` (`protocol: 1`) Seam**: Accept structured turn-origin claims (`peer_wake`, `async_callback`, `cron`, `webhook`) over `pi.events` so `pi-pneumatic` and async job runners classify turns without hardcoded string prefixes, falling back to configurable text-prefix matchers only when unclaimed.
3. **True Human Idle & Presence Sensorium**: Track `lastHumanInteractiveAt` separately from automated/peer turns; sample `DECSET 1004` focus via `ctx.ui.onTerminalInput` (pass-through `undefined` so input is never consumed) and `tmux display-message -p '#{client_attached}:#{window_active}'` when `$TMUX` is set; feed live presence into Pi's `cache_warming_decision` event.
4. **Monochrome, Upgrade-Safe Human Chrome (Strike №150)**: Render `Written at HH:MM:SS (age) ·` via `ctx.ui.setStatus("00-bearings-wrote", ...)` with zero glossy color emoji and zero personal/seat names in UI strings.
5. **Hora Milestone 1 Build Scope**: Ship core `src/{types,presence,causality,deadlines,capsule,index}.ts` + comprehensive Vitest suite (`tests/*.test.ts`) verifying cache-prefix invariance, wake-proof `human_idle`, mid-stream queue overlap math, `/bearings` commands, and `pi:bearings:turn` / `pi:service-tier:state` round-trip interop.
