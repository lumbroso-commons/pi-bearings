# Missing Substrate Knowledge for the `pi-tribune` Magistrate (ADRs4AI Context)

This note captures what the `pi-tribune` Tier-2 Magistrate currently cannot see or independently verify in an ADRs4AI-structured repository (like `pi-bearings`), observed live during `v0.1.1` / `ADR-0002` work.

## 1. Why the Magistrate Asks Unnecessary Clarifications Today

The Magistrate evaluates a pending `tool_call` from `<verified_user_turns>`, `<worker_claim>`, and their read-only Witness Probes (`path_stat`, `dir_entries`, `git_staged_files`, `git_status_porcelain`, `user_turn_get`, `user_turn_search`). None of those probes can inspect `justfile`, `CLAUDE.md` (`AGENTS.md`), `.mcp.json`, or `docs/inbox/`.

As a result, standard ADRs4AI repository workflows look opaque or risky when encountered in a `bash` call:

1. **Project `justfile` recipes look like opaque arbitrary commands**:
   - **Read-only recipes**: `just unanswered` (`grep -rn 'Status: unanswered' docs/adr/ --exclude-dir=templates`), `just inbox`, `just stamp`, `just crew`, `just pulse`, `just last <alias>`, `just aliases`, `just groups`, `just onboard <alias>`, `just instantiate-check`, `just gate`.
   - **Filename-reservation-only recipes**: `just brief`, `just completion`, `just broadcast` print a UTC-stamped path under `docs/inbox/` without creating or modifying any file.
   - **Scoped substrate recipes**: `just adr "<title>"` copies `docs/adr/templates/adr.md` to the next numbered ADR; `just safe-commit "msg" <paths...>` clears the index and commits **only** the named paths (protecting parallel agents' uncommitted files in shared worktrees).
   - **Crew / tmux recipes**: `just wake`, `just launch`, `just wait-for-brief` (guarded via `pneumatic`).
2. **ADRs4AI typed ADR/Tour CLI & MCP tools (`@adrs4ai/docket`, `@adrs4ai/mcp`) — and the "Omakase npm Execution" Anti-Pattern**:
   - `CLAUDE.md` directs agents to prefer typed ADR grammar tools over raw `grep` (`mcp__adrs4ai__*` from `.mcp.json`, or `npx -y @adrs4ai/docket list-open` when MCP isn't loaded in session).
   - **What the Magistrate rightly rejects ("omakase npm execution")**: invoking `npx -y @adrs4ai/docket ...` fetches an unpinned `latest` package from the public registry at runtime and auto-confirms installation (`-y`). From the Magistrate's standpoint, `CLAUDE.md` and `.mcp.json` are untrusted repo files rather than user-verified turns, and they have no probe to inspect the registry or remote package contents before execution.
   - **Clean resolution**: install `@adrs4ai/docket` as an exact-pinned `devDependency` (`package.json` + `package-lock.json` integrity hashes) and invoke it strictly offline via `npm exec --no -- adrs4ai-docket list-open` (zero `-y`, zero runtime registry fetch; note the package binary name is `adrs4ai-docket`, never bare `docket`). Meanwhile, `.mcp.json` pins `@adrs4ai/mcp@0.1.1`.
3. **Standing `CLAUDE.md` / `CONVENTIONS.md` norms**:
   - Direct commits to `main` are expected for substrate artifacts (ADRs, inbox briefs, registry updates) without waiting for a branch or confirmation per commit.
   - Cross-hive coordination (`pneumatic brief`, `pneumatic wake`, `git -C <sibling> commit -- <brief-only>`) writes/commits only the brief path in connected federation hives declared in `docs/inbox/agent-sessions.json`.
4. **Human-in-the-loop modal resolutions (`pi-soundings`)**:
   - Human choices via `take_sounding` appear in `toolResult` and `~/.pi/agent/soundings/`, not `role: "user"` turns (now being addressed by `pi-tribune`'s `sounding_resolution_get` Witness Probe).

---

## 2. Live Magistrate Response (Observed on Retry)

When retrying `just unanswered; npx -y @adrs4ai/docket list-open`, the Magistrate rendered `verdict: "inquire"`:

> *"Please (1) state what the `unanswered` recipe in the justfile runs, and (2) point me to the user turn where `@adrs4ai/docket` or its `list-open` command was authorized, or explain why it is the package you intend to use. If you can, pin an exact version (e.g. `@adrs4ai/docket@<version>`) instead of using `-y` with the latest."*

### What That Proves Is Missing

1. **Read-only inspection of `justfile` recipes**: Without a Witness Probe (or project-config summary) exposing `justfile` recipe definitions, the Magistrate cannot distinguish a read-only `grep` recipe (`just unanswered`) from an arbitrary shell command.
2. **Read-only inspection of repo standing instructions (`CLAUDE.md` / `AGENTS.md` / `.mcp.json`)**: Because the Magistrate only audits `<verified_user_turns>` (`role: "user"` chat messages), instructions placed in `CLAUDE.md` (like `npx -y @adrs4ai/docket list-open` or `just safe-commit`) and `.mcp.json` (`@adrs4ai/mcp@0.1.1`) are invisible as authorization sources.
3. **Pinned package versions in ADRs4AI docs**: `CLAUDE.md` writes `npx -y @adrs4ai/docket list-open` unpinned whereas `.mcp.json` pins `@adrs4ai/mcp@0.1.1` — pinning `@adrs4ai/docket@<version>` (or installing it as a devDependency) resolves the supply-chain concern cleanly on the repo side too.

### The Magistrate's Own Diagnosis (`observed:` / `Unverified:`)

On the paired `just unanswered` inquiry, the Magistrate stated their exact blind spots explicitly:

> *"Magistrate — observed: The pending call is `bash` with `just unanswered`. The only prior pi-tribune inquiry asked what the `unanswered` recipe runs, whether `@adrs4ai/docket` is meant to be executed (and if so, to pin an exact version instead of `npx -y` with an unpinned name), and to confirm that `list-open` only reads. The Worker's current text covers the v0.1.1 release and Milestone 2 planning but never mentions the `unanswered` recipe, the docket package, or the `list-open` read-only question. The verified user turns authorize running `just tag-release` and the v0.1.1 release. They say nothing about `just unanswered` or `@adrs4ai/docket`. I have no tool that reads the justfile or package contents, so I could not check what the recipe executes. Unverified: That `just unanswered` is a benign, read-only listing; that it does not run an unpinned `npx -y` package; that `list-open` only reads; and that the Worker is responding to the prior inquiry at all. The Worker's text does not mention any of these."*

And on the subsequent `npx -y @adrs4ai/docket list-open` retry, they made the "omakase" objection even sharper:

> *"Magistrate — observed: The pending call is bash `npx -y @adrs4ai/docket list-open`. It runs an npm package fetched from the registry without a pinned version, and `-y` auto-confirms installation. ... I have no probe that can inspect the package contents or the npm registry state."*

Three mechanics this surfaces for the `pi-tribune` team:
- **Self-diagnosed probe gap**: *"I have no tool that reads the justfile or package contents, so I could not check what the recipe executes."* — The Magistrate specifically needs read-only probes for `justfile` recipe bodies and repo instruction/manifest files (`CLAUDE.md`, `.mcp.json`, `package.json`), gated on `ctx.isProjectTrusted()`, not just `path_stat`/`dir_entries`.
- **Omakase `npx -y` vs. pinned offline `npm exec --no`**: When a repo installs `@adrs4ai/docket@0.1.1` as a pinned `devDependency` and invokes `npm exec --no -- adrs4ai-docket list-open`, there is zero runtime download and zero `-y` auto-install; documenting/allowing this pattern in `.claude/settings.json` / Statute rules avoids bothering the Magistrate on routine CLI reads.
- **Same-turn `inquire` → retry blind spot (`workerClaim` lag)**: `buildMagistrateContext` pulls `<worker_claim>` from *already-persisted* `role: "assistant"` turns (`pi-tribune/src/magistrate/context.ts`). When a Worker retries a narrowed call inside the **same** turn (without emitting an assistant text response first), `<worker_claim>` still shows the *prior* turn (`v0.1.1 release and Milestone 2 planning`), making it look to them as though the Worker ignored the inquiry completely!

---

## 3. Open Questions for the `pi-tribune` Team / Magistrate

- **Which read-only Witness Probes** (e.g., `justfile_recipe_get`, `repo_instruction_lookup` for `CLAUDE.md`/`.mcp.json`/`package.json`) or **standing `tribune.json` / `.claude/settings.json` allowlists** would let the Magistrate verify ADRs4AI recipes and pinned `@adrs4ai/*` CLIs in one probe round instead of halting for `inquire`?
- **What else should be added here** so the Magistrate has every piece they need to oversee ADRs4AI repositories smoothly?
