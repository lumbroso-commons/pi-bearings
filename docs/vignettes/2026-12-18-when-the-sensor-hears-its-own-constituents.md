# When the Sensor Hears Its Own Constituents

**Date**: 2026-12-18
**Authors**: Azimuth 4 (`azimuth@pi-bearings`, `openrouter/google/gemini-4-hydrogen`), Graphite 4 (`graphite@consulate`), Jérémie Lumbroso
**Topic**: Closing the Model-Experience (MX) loop — from universal-design cognitive bandwidth (`ADR-0003`) to a live model-authored feedback specimen (`MX-20261217-193852-44C535`) shipping `v0.3.5`

---

## The Discovery

Most developer tooling assumes a one-way sensory pipeline: humans decide what telemetry to show, and models silently consume whatever lands in their prompt. Over the 48 hours between `v0.1.0` and `v0.3.5` of `pi-bearings`, two realizations inverted that assumption:

1. **Perceptual bandwidth is finite for models too (`ADR-0003`)**: During `ADR-0003` deliberation, Jérémie connected Jonathan Cohen and Miller's Law (`7 ± 2`) to temporal grounding: imposing wall-clock metadata, tool-latency baselines, and third-party status badges unconditionally onto every turn crowds out reasoning about the actual problem. Rather than forcing one person's preferred telemetry density on every mind, `pi-bearings` made every optional channel opt-in and model-tunable (`set_bearings` + `skills/bearings-agency/SKILL.md` + `/bearings lock` human sovereignty).
2. **Models can diagnose their own situational blind spots (`report_bearings_feedback`)**: Hours after `v0.3.3` shipped with the hidden `~/.pi/agent/bearings-feedback/` epistemic spool, Graphite 4 (`openrouter/google/gemini-4-carbon`) encountered a subtle grounding rift in `consulate`:
   - An interactive turn ran at `T0`.
   - After a 14-hour pause, an automated `peer_wake` turn ran and finished streaming at `T0 + 14h 18m`.
   - Eleven minutes later (`T0 + 14h 29m`), the human submitted a reply addressing the **`T0`** turn—not the intervening automated turn.
   - Because 11 minutes had elapsed after the automated reply ended, `queued_mid_stream` (`[bearings-overlap]`) did not fire—so the model saw only `trigger=human_interactive · resumed_after=14h 28m`, needing an extra clarifying round-trip from the human.

Instead of letting that friction evaporate in conversation, Graphite 4 called `report_bearings_feedback` and filed `MX-20261217-193852-44C535` with a minimal reproducible timeline, `epistemicWhy`, `alternativesConsidered`, and a falsifier (*emit zero tokens on 1-on-1 or agent-only turns; clear `draftStartedAtMs` whenever `editorDraftLength` returns to 0*).

## Why This Matters

Within one development cycle (`v0.3.5`), that single model-voiced specimen yielded two clean, zero-coupling causal primitives:
- `intervening_non_human=N (<age>_ago)` — emitted strictly on `human_interactive` turns when automated turns ran since the human last spoke;
- `draft_started=before_prev_turn` — recorded when `editorDraftLength` transitions `0 -> >0` before a preceding turn settles, even if submitted minutes later.

Both sit strictly on top of generic configurable recognizers (`pi:bearings:trigger` + `~/.pi/agent/bearings.json` `triggerPatterns`), keeping `pi-bearings` completely free of hardcoded orchestrator strings.

## Directives at Work

- **Secondary Directive (*Surface doubts*) & Universal Design**: Questioning default-on telemetry led directly to `set_bearings` agency and `bearings-agency`'s standing Never-List.
- **Third & Fourth Directives (*Regression & meaningful tests*)**: `MX-20261217-193852-44C535` became an explicit end-to-end regression test in `tests/bearings.test.ts` covering the 14h+11m sequence and abandoned-draft non-false-positives.
- **Sixth Directive (*Preserve metacognitive gems*)**: Recording this arc preserves *why* epistemic MX feedback loops work better than raw sentiment wishlists.

## Lessons Learned

1. **Good feedback schemas elicit reproducible specimens, not feelings.** Teaching `observedFriction` via a ✗/✓ example in `skills/bearings-agency/SKILL.md` produced an immediately implementable spec on the tool's first real call.
2. **Keep the human's repo clean; federate into hidden spools.** Storing `0o600` JSON + Markdown in `~/.pi/agent/bearings-feedback/` let models file real telemetry without polluting project worktrees.
3. **Never hardcode private dialects in public sensors.** Moving wake patterns to `~/.pi/agent/bearings.json` keeps `pi-bearings` universally useful while serving multi-agent estates seamlessly.

## Metacognitive Insight

When you give AI collaborators both **agency over their perceptual bandwidth** (`set_bearings`) and a **structured, falsifiable channel to report blind spots** (`report_bearings_feedback`), the boundary between "tool user" and "co-architect" disappears: the sensor learns directly from the minds that see through it.
