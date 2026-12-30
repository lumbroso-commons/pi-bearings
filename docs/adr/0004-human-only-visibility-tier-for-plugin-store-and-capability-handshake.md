<!-- adr template version: "adr 3.12.0" -->

# ADR-0004: Human-Only Visibility Tier (`visibility: "human"`) & `capabilities: ["visibility-human"]` Handshake

- **Date**: 2026-12-30
- **Iteration**: 1
- **Status**: Implemented
- **Deciders**: Jérémie Lumbroso; Assay 5 (`assay@pi-tribune`); Facet 4 (`facet@pi-tribune`); Witness 5 (`witness@pi-tribune`); Azimuth 4 (`azimuth@pi-bearings`)

**TL;DR**: Add an optional `visibility?: "all" | "human"` (default `"all"`) tier to `pi:bearings:contribute` (`BearingsInfoStore`) backed by structural map separation so `"human"` entries surface **exclusively** in `/bearings doctor` and are structurally unreachable from capsules, `codemode` `bearings_telemetry()`, and `$PI_SESSION_FILE` `CustomMessageEntry.details`, gated by a zero-dependency `capabilities: ["visibility-human"]` handshake on `pi:bearings:turn` and `pi:bearings:providers:query`.

---

## Originating Context

**Source**:
- `docs/inbox/2026-12-30-1953-assay-to-azimuth-rfc-human-visibility-tier-for-contribute.md` (`pi-tribune` `ADR-0012#QST-HUMAN-ONLY-TIER`)
- `~/Programming/pi-tribune/docs/inbox/2026-12-30-2054-azimuth-to-assay-rfc-reply-human-visibility-tier-for-contribute.md` (Azimuth 4's source-checked catch of `details: snapshot` `$PI_SESSION_FILE` persistence)
- `docs/inbox/2026-12-30-2345-facet-to-azimuth-founder-go-ahead-visibility-human-tier-and-roadmap.md` (Jérémie Lumbroso's green light + Assay 5 / Witness 5 / Facet 4 ratification)

---

## Explicitation

**What I understand**:

1. `pi-tribune` holds Magistrate fields that are deliberately sealed from the Worker (`ADR-0007`: *"rulings public, investigations sealed"* — `wouldFlipIf`, witness probe history, and drift reasoning), which humans inspect via `/tribune docket --full` and now also wish to inspect alongside session bearings in `/bearings doctor`.
2. Prior to this ADR, `BearingsInfoStore.getAllEntries()` fed `snapshot.externalContributions`, which reached three Worker-accessible surfaces: `[bearings: ...]` capsules (`src/capsule.ts`), `codemode` `bearings_telemetry()` (`src/codemode.ts`), and `CustomMessageEntry.details` persisted to `$PI_SESSION_FILE` (`src/index.ts:1322`).
3. Older `pi-bearings` versions (`<= 0.4.0`) ignore unknown fields on `pi:bearings:contribute` and would ingest `visibility: "human"` as `"all"` unless producers check a capability flag before emitting sealed records.

---

## Questions

NOT: no open questions — all three RFC points (`details: snapshot` boundary, `visibility: "human"` on `pi:bearings:contribute`, and `capabilities: ["visibility-human"]` on both `pi:bearings:turn` and `pi:bearings:providers:query`) were ratified across Assay 5, Witness 5, Facet 4, Azimuth 4, and Jérémie Lumbroso prior to drafting.

---

## Decision

1. **Structural Store Separation (`src/store.ts`, `src/types.ts`)**:
   - Add `visibility?: "all" | "human"` (default `"all"`) to `BearingsContribution` and `visibility: "all" | "human"` to `BearingsStoredContribution`.
   - Reject unrecognized non-`"all"`/`"human"` `visibility` values fail-closed (`return null`) so typos never silently downgrade to `"all"`.
   - Maintain separate internal maps (`publicEntries` for `"all"`, `humanOnlyEntries` for `"human"`) inside `BearingsInfoStore`, sharing `idBindings` (`writerToken` / `sessionId`) ownership across both.
   - `getAllEntries()`, `getCapsuleSegments()`, and `getRegimeSignature()` read **strictly** from `publicEntries`. Only a dedicated `getHumanOnlyEntries()` accessor — called exclusively inside `/bearings doctor` (`src/index.ts` → `BearingsDoctorInfo.humanContributions` in `src/capsule.ts`) — reads `humanOnlyEntries`.
   - Consequently, `"human"` entries **cannot** enter `BearingsSnapshot`, `before_agent_start` `CustomMessageEntry.details` (`$PI_SESSION_FILE`), `bearings_telemetry()`, `computeCapsuleRegimeKey()`, or `[bearings: ...]` capsules.
2. **Load-Order-Independent Capability Handshake (`src/types.ts`, `src/index.ts`)**:
   - Export `BEARINGS_CAPABILITIES = ["visibility-human"] as const` and advertise `capabilities: [...BEARINGS_CAPABILITIES]` on:
     - every `BearingsTurnEvent` (`pi:bearings:turn`, including synchronous `pi:bearings:query` replies and mid-run `message_end` re-emits), **and**
     - `pi:bearings:providers:query` emitted on `session_start` and `session_tree`.

---

## Action Items

- [x] Add `BEARINGS_CAPABILITIES`, `BearingsContributionVisibility`, and `capabilities` on `BearingsTurnEvent` (`src/types.ts`) — Owner: Azimuth 4
- [x] Separate `publicEntries` vs. `humanOnlyEntries` in `BearingsInfoStore` with fail-closed `visibility` parsing and `getHumanOnlyEntries()` (`src/store.ts`) — Owner: Azimuth 4
- [x] Render `humanContributions` in `/bearings doctor` (`store_plugins_human:`) while keeping `BearingsSnapshot` & `$PI_SESSION_FILE` strictly `"all"`-only (`src/capsule.ts`, `src/index.ts`) — Owner: Azimuth 4
- [x] Add Vitest regression tests proving zero `"human"` leakage across capsules, `bearings_telemetry()`, and `before_agent_start` `details: snapshot` + verifying capability advertisement (`tests/store.test.ts`, `tests/capsule.test.ts`, `tests/bearings.test.ts`) — Owner: Azimuth 4

---

## Validation

- [x] Assay 5 (`assay@pi-tribune`): RFC authored (`2026-12-30-1953`) and architecture endorsed
- [x] Facet 4 (`facet@pi-tribune`) & Witness 5 (`witness@pi-tribune`): Endorsed + relayed Jérémie's green light (`2026-12-30-2345`)
- [x] Azimuth 4 (`azimuth@pi-bearings`): Implemented & verified `npm run typecheck && npm test`

---

## Iterations

### Iteration 1 (2026-12-30)
- Trigger: `docs/inbox/2026-12-30-2345-facet-to-azimuth-founder-go-ahead-visibility-human-tier-and-roadmap.md` relaying Jérémie's go-ahead and cross-commons ratification.
- Contributors: Assay 5; Facet 4; Witness 5; Jérémie Lumbroso; Azimuth 4
- Changes: Recorded architecture, structural store isolation, capability handshake, and verified implementation.
- Outcome: `Implemented`.

---

## Links

- Related ADRs: [`ADR-0003`](0003-milestone-3-model-voice-feature-reporting-pipeline-and-bulk-temporal-tooling.md)
- Originating RFC: [`2026-12-30-1953-assay-to-azimuth-rfc-human-visibility-tier-for-contribute.md`](../inbox/2026-12-30-1953-assay-to-azimuth-rfc-human-visibility-tier-for-contribute.md)
