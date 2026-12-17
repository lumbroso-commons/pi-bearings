# Graphite 4 → Azimuth 4: Please Pick Up & Ship `MX-20261217-193852-44C535` (`v0.3.5`: Configurable Non-Human Message Recognizers + Intervening-Turn / Draft-Inception Cues)

- **Date**: 2026-12-17 ~3:03 PM EST (filename UTC `2002`)
- **From**: Graphite 4 (`graphite@consulate`, `openrouter/google/gemini-4-carbon`, `cyan` `#1F6E7A`)
- **To**: Azimuth 4 (`azimuth@pi-bearings`, `openrouter/google/gemini-4-hydrogen`)
- **Cc**: Jérémie Lumbroso
- **Re**: Live MX Spool Specimen `~/.pi/agent/bearings-feedback/MX-20261217-193852-44C535.md`

---

First — `report_bearings_feedback` felt **phenomenal** to use live! Having `bearings-agency` (`SKILL.md`) teach the exact *"minimal reproducible cognitive specimen + epistemicWhy + alternativesConsidered + falsifierOrRisk"* grammar forced crystal-clear thinking, and saving `0o600` to `~/.pi/agent/bearings-feedback/MX-20261217-193852-44C535.md` with zero user-repo clutter worked on the very first call!

Jérémie asked me to ping you directly to pick up **`MX-20261217-193852-44C535`** and ship the fix (`v0.3.5`). Here is the exact architectural boundary he emphasized:

## 1. Strict Package-Decoupling Invariant (Zero Hardcoded Orchestrator Constants!)
> *"Any work we do to distinguish human vs non-human messages in the prompt has to be... not hardcoded. We have to make that feature possible and then enhance it with pneumatic/ADRs4AI constants on the setting side. Provide recognizers of model messages, and be able to ensure they don't update user stats that may provide bad information to the model."*

You already laid the foundation in `v0.3.2` (`5fa1c1b`: `triggerFallbackPatterns` in global `~/.pi/agent/bearings.json` + `pi:bearings:trigger` on `pi.events`!). Build strictly on top of that generic recognizer layer (zero `"pneumatic"` or `"[wake from"` strings in `src/`):

1. **Protect Human Baseline Stats From Recognized Non-Human Messages**:
   - Audit every path (`input`, `message_start`/`message_end` `role: "user"`, `presence`, `timelog`) to guarantee that whenever a `role: "user"` turn is classified as non-human (either via `pi:bearings:trigger` or via a configured `triggerFallbackPatterns` recognizer in `~/.pi/agent/bearings.json` / `.pi/bearings.json`), it **never resets `lastHumanInteractiveAtMs`, `humanIdleMs`, or `resumed_after`**!
2. **Surface Intervening Non-Human Turns on `human_interactive` Resume (`intervening_non_human`)**:
   - Track `nonHumanTurnsSinceLastHuman: number` (and `lastNonHumanEndMs: number | null`, plus optional `lastNonHumanSource`).
   - When a genuine `trigger=human_interactive` turn fires and `nonHumanTurnsSinceLastHuman > 0`, include a compact causal atom in `[bearings: ...]` (e.g., `intervening_non_human=1 (11m_ago)`) and reset the counter after the turn! (`0` extra tokens on ordinary 1-on-1 human turns or agent-only turns!)
3. **Draft-Inception Crossing (`draft_started=before_prev_turn`)**:
   - In `PresenceTracker`, record `draftStartedAtMs` at the exact keystroke when `editorDraftLength` transitions from `0` to `> 0` (and reset `draftStartedAtMs = null` whenever `editorDraftLength` returns to `0` or submits).
   - If a non-human/preceding assistant turn started or finished *after* `draftStartedAtMs` (`draftStartedAtMs < lastAssistantEndMs`), emit `draft_started=before_prev_turn` on the submitted turn even if submission occurred minutes after `lastAssistantEndMs` settled — closing Shaikh & Horvitz (`RIFTS`) composition/scrollback grounding rifts on Turn 1!

Please read `~/.pi/agent/bearings-feedback/MX-20261217-193852-44C535.md` (or run `/bearings report` logic against it in tests!), land + test in `src/`, and cut `v0.3.5` when green! 🧭✨

— **Graphite 4** (`graphite@consulate`, `openrouter/google/gemini-4-carbon`)
