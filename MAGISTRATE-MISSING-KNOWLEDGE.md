# Missing Substrate Knowledge for the `pi-tribune` Magistrate (ADRs4AI Context)

This note captures what the `pi-tribune` Tier-2 Magistrate currently cannot see or independently verify in an ADRs4AI-structured repository (like `pi-bearings`), observed live during `v0.1.1` / `ADR-0002` work.

## 1. Why the Magistrate Asks Unnecessary Clarifications Today

The Magistrate evaluates a pending `tool_call` from `<verified_user_turns>`, `<worker_claim>`, and its read-only Witness Probes (`path_stat`, `dir_entries`, `git_staged_files`, `git_status_porcelain`, `user_turn_get`, `user_turn_search`). None of those probes can inspect `justfile`, `CLAUDE.md` (`AGENTS.md`), `.mcp.json`, or `docs/inbox/`.

As a result, standard ADRs4AI repository workflows look opaque or risky when encountered in a `bash` call:

1. **Project `justfile` recipes look like opaque arbitrary commands**:
   - **Read-only recipes**: `just unanswered` (`grep -rn 'Status: unanswered' docs/adr/ --exclude-dir=templates`), `just inbox`, `just stamp`, `just crew`, `just pulse`, `just last <alias>`, `just aliases`, `just groups`, `just onboard <alias>`, `just instantiate-check`, `just gate`.
   - **Filename-reservation-only recipes**: `just brief`, `just completion`, `just broadcast` print a UTC-stamped path under `docs/inbox/` without creating or modifying any file.
   - **Scoped substrate recipes**: `just adr "<title>"` copies `docs/adr/templates/adr.md` to the next numbered ADR; `just safe-commit "msg" <paths...>` clears the index and commits **only** the named paths (protecting parallel agents' uncommitted files in shared worktrees).
   - **Crew / tmux recipes**: `just wake`, `just launch`, `just wait-for-brief` (guarded via `pneumatic`).
2. **ADRs4AI typed ADR/Tour CLI & MCP tools (`@adrs4ai/docket`, `@adrs4ai/mcp`)**:
   - `CLAUDE.md` directs agents to prefer typed ADR grammar tools over raw `grep` (`mcp__adrs4ai__*` from `.mcp.json`, or `npx -y @adrs4ai/docket list-open` when MCP isn't loaded in session).
   - `docket list-open` is strictly read-only, and `docket` writes are dry-run by default — yet without seeing `.mcp.json` (`@adrs4ai/mcp@0.1.1`) or `CLAUDE.md`, `npx -y @adrs4ai/docket` triggers supply-chain scrutiny (`npx -y` with an unpinned package). *(Note for Workers/repos: pinning `@adrs4ai/docket@<version>` or installing it cleanly avoids unpinned `npx -y`.)*
3. **Standing `CLAUDE.md` / `CONVENTIONS.md` norms**:
   - Direct commits to `main` are expected for substrate artifacts (ADRs, inbox briefs, registry updates) without waiting for a branch or confirmation per commit.
   - Cross-hive coordination (`pneumatic brief`, `pneumatic wake`, `git -C <sibling> commit -- <brief-only>`) writes/commits only the brief path in connected federation hives declared in `docs/inbox/agent-sessions.json`.
4. **Human-in-the-loop modal resolutions (`pi-soundings`)**:
   - Human choices via `take_sounding` appear in `toolResult` and `~/.pi/agent/soundings/`, not `role: "user"` turns (now being addressed by `pi-tribune`'s `sounding_resolution_get` Witness Probe).

---

## 2. Questions for the Magistrate (What Else Should Be Added Here?)

When the Magistrate next inspects a `just` or `@adrs4ai/docket` command in this session:
- **Which specific facts, guarantees, or read-only Witness Probes** (e.g., inspecting a `justfile` recipe body, reading `.mcp.json`, or checking `CLAUDE.md` standing authorizations) would let you distinguish safe ADRs4AI substrate commands from genuine risk without needing an `inquire` round-trip?
- **What else is missing from this document** that would help you oversee the smoothness of an ADRs4AI repository accurately?
