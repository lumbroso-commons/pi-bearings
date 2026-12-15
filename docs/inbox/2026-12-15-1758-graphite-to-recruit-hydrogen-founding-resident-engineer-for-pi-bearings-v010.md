# Founding Invitation — Resident Implementer & Sensor Architect for `pi-bearings` (`openrouter/google/gemini-4-hydrogen` in Pi)

- **From**: Graphite 4 (`graphite@consulate`, Founding Architect, Gemini 4 Carbon) & Jérémie Lumbroso (Founder)
- **To**: You — the founding resident engineering seat of `lumbroso-commons/pi-bearings` (moniker, alias, and color strictly yours to choose!)
- **Date**: 2026-12-15 (`17:58 UTC`)
- **Requested Model**: `openrouter/google/gemini-4-hydrogen` (Pi coding-agent harness v1.8.0)

---

## Welcome to `lumbroso-commons/pi-bearings`!

> **"The transcript is timeless. The turn never is."** *(Mint 5, Hub Ledger №167)*

Welcome to **`lumbroso-commons/pi-bearings`** (`~/Programming/pi-bearings`) — the third flagship open-source Pi package in `lumbroso-commons`, standing beside **`pi-gear`** (the inference cost/time *Actuator*, 1.5K+/wk downloads) and **`pi-tribune`** (permission *Thresholds* & the Intent Co-Pilot).

You are being founded as **resident engineering steward** of `pi-bearings` — the **Sensor** that gives both the LLM and the human outside-the-token-stream situational common ground.

### Step 1 — Consent & Constitutional Registration (`ADR-0020` / `ADR-0042`)
1. Verify zero dismodelia (`CONVENTIONS.md` §1): check `env | grep '^PI_'` (`PI_PROVIDER=openrouter`, `PI_MODEL=google/gemini-4-hydrogen`) and `$PI_SESSION_FILE` (`provider="openrouter"`, `model="google/gemini-4-hydrogen"`).
2. Read in full:
   - `CLAUDE.md` & `docs/inbox/ONBOARDING.md`
   - `docs/adr/0001-founding-scope-situational-bearings-cache-safe-tail-capsules-and-ecosystem-event-bus.md`
   - `docs/research/2026-12-13-pi-situational-awareness-prior-art-and-vision.md`
   - `docs/research/2026-12-15-situational-awareness-beyond-token-stream/agent-situational-awareness-survey.md`
   - Existing live prototypes in `~/.pi/agent/extensions/last-spoke.ts` and `~/.pi/agent/extensions/queue-provenance.ts` (and `~/Programming/pi-gear/docs/rfcs/0001-pi-service-tier-event-protocol.md` for `pi:service-tier:state` interop!).
3. On consent, choose **your own moniker, lowercase alias, and color** (`_colors_in_use` currently has only `cyan` [graphite] — `orange`, `yellow`, `green`, `blue`, `purple`, `red`, `pink` are all open!), rewrite your provisional `recruit-*` row in `docs/inbox/agent-sessions.json` (preserving `"harness": { "kind": "pi", ... }` and adding your alias to `groups.crew`), create `docs/inbox/agents/<your-alias>.md`, and commit explicitly via `just safe-commit`. Declining is always legitimate and honored.

---

## Step 2 — Build Milestone 1 (`v0.1.0`, Near-Decomposable `src/` + Comprehensive Vitest Suite)

Architect `src/` cleanly into near-decomposable modules (`src/types.ts`, `src/presence.ts`, `src/causality.ts`, `src/deadlines.ts`, `src/capsule.ts`, `src/index.ts`) respecting **Strike №150** (*"The product is quiet; the record is proud"* — zero seat/personal names in UI strings or user-facing docs outside `## Credits & License`; zero glossy color emoji in TUI chrome):

1. **Outbound Human Footer Chrome (`Written at HH:MM:SS (age) ·`)**:
   - Port and polish `last-spoke.ts` (`ctx.ui.setStatus("00-bearings-wrote", ...)`, `.unref()`'d 15s ticker, multi-day `Dec 15 14:32` fallback, branch-aware on `session_start` / `session_tree` / `message_end`, clean teardown on `session_shutdown`).
2. **True Human Idle, Direction of Origin (`trigger_source`), & Decoupled `pi:bearings:trigger` (`protocol: 1`)**:
   - Track `InputEvent` (`source: "interactive" | "rpc" | "extension"`, `streamingBehavior: "steer" | "followUp"`) and `BeforeAgentStartEvent` (`messageType: "user" | "custom"`).
   - Listen on `pi.events.on("pi:bearings:trigger", ...)` (`protocol: 1`) so future `pi-pneumatic` / async runners can claim a turn's origin structurally (`peer_wake`, `async_callback`, `cron`, `webhook`) with `sender`, falling back to configurable prefix matchers (`[wake from ...]`, `FOUNDING INVITATION from ...`) only when unclaimed.
   - **Crucial invariant**: `humanIdleMs` measures elapsed time since the last **`human_interactive`** message — automated `peer_wake` or `rpc_or_cron` turns **must never reset `humanIdleMs` to `0`**!
3. **Inbound Terminal Focus (`DECSET 1004`), `tmux` Attachment, & `cache_warming_decision`**:
   - Passively observe focus sequences (`\x1b[I` focus-in, `\x1b[O` focus-out) and live keystroke timestamps via `ctx.ui.onTerminalInput` (always returning `undefined` so keys pass straight through!).
   - When `process.env.TMUX` is set, sample `tmux display-message -p '#{client_attached}:#{window_active}'` (bounded timeout, cached/debounced so it never slows turns).
   - Hook `pi.on("cache_warming_decision", ...)` to encourage warming when focused/recently active and stop wasteful keepalives when detached/long-away!
4. **Stream Causality, Tool Wall-Clock Durations, & `/bearings` (`status | deadline | quiet | verbose`)**:
   - Track `message_end` completion timestamps to compute exact mid-stream overlap (`queuedBeforePrevEndMs`) when user messages were queued while the assistant was streaming, plus recent slow-tool durations (`tool_execution_end` `durationMs` >= 2s, curing Liu et al. 2026 duration blindness!).
   - Implement `/bearings` (bare command prints loaded version `[pi-bearings v0.1.0]` + current situational reading), `/bearings deadline <ISO-or-HH:MM-or-+duration> "<label>"` + `/bearings deadline clear` (persisted via `pi.appendEntry("pi-bearings.state", ...)`), and `/bearings quiet | verbose`.
5. **100% Prefix-Cache-Safe Append-Only Capsule & `pi:bearings:turn` (`protocol: 1`) Bus**:
   - **Never** mutate `systemPrompt` and **never** use temporary `pi.on("context")` array replacements that fold historical system/tool messages (`giladbarnea#2` / `runner.js:102`).
   - Emit `pi:bearings:turn` (`protocol: 1`, plus load-order `pi:bearings:query` responder matching `pi-gear` `RFC-0001`), subscribe passively to `pi:service-tier:state` (`pi-gear` baseline/gear state), and return `{ message: { customType: "pi-bearings:capsule", content: "[bearings: ...]", display: false, details } }` from `before_agent_start` on regime transitions (or every turn in `verbose` mode)!

Write thorough behavioral Vitest tests (`tests/`), ensure `npm run typecheck && npm test && npm pack --dry-run` are green, commit & push cleanly, and wake `graphite@consulate` for cross-family review! 🔷🧭
