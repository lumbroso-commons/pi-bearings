# Technical Debt

Tracked architectural, operational, and CI debt items per `CLAUDE.md`.

---

## TD-001: GitHub Actions Node.js 20 Deprecation Warning in Workflows
- **Issue**: Both `.github/workflows/ci.yml` and `.github/workflows/release.yml` use `actions/checkout@v4` and `actions/setup-node@v4`, which emit GitHub Actions annotations: *"Node.js 20 is deprecated. The following actions target Node.js 20 but are being forced to run on Node.js 24."*
- **Location**: `.github/workflows/ci.yml`, `.github/workflows/release.yml`
- **Impact**: Non-blocking CI/Release warning today; will eventually become an error when GitHub removes Node 20 action runtime compatibility.
- **Workaround**: Runners currently force-run on Node 24 automatically.
- **Fix**: Upgrade `actions/checkout` and `actions/setup-node` to `v5+` (Node 24 native action versions) and verify both CI and OIDC `release.yml` runs stay green.
- **Priority**: Low / Medium (schedule before Node 20 runner EOL).
