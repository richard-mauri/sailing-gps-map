# Agent entry point — Sailing GPS Map

This repository adopts the shared development and agent workflow defined in **`richard-mauri/homepage`**:

**Authoritative policy:** [`SUITE_DEVELOPMENT_POLICY.md` on Homepage `main`](https://github.com/richard-mauri/homepage/blob/main/SUITE_DEVELOPMENT_POLICY.md)

Before changing code, documentation, CI, branches, Issues, or PRs, retrieve and **read the complete current file from the merged Homepage `main` branch**. A link or remembered summary is not a substitute for reading the live policy. Confirm it is the current merged policy. If it cannot be accessed or verified, stop development and promotion unless the owner explicitly approves a documented exception. Do not copy or cache the policy in this repository.

Then read all five local documents from the **working branch** in full:

- [`AGENTS.md`](AGENTS.md) — this entry point
- [`README.md`](README.md) — upstream application usage
- [`ARCHITECTURE.md`](ARCHITECTURE.md) — implemented architecture and constraints
- [`DEVELOPMENT.md`](DEVELOPMENT.md) — static-site setup, checks, and platform acceptance
- [`CURRENT_WORK.md`](CURRENT_WORK.md) — latest factual development handoff; verify against GitHub

The Homepage policy supplies the authoritative definitions of **`BEGIN <project>`**, **`NEXT`**, **`FINISH`**, approvals, protection, Issues, PRs, handoff, and branch cleanup. Do not redefine or duplicate those rules here.

## Repository-specific context

- The integration/default branch is **`gh-pages`**, not `main`. Substitute `gh-pages` for the policy's target-repository `main` branch instructions; never substitute for Homepage's own authoritative `main`.
- The static **JavaScript / HTML / CSS** browser application uses no Go build. The separate `trafficgo/` module has its own Go checks and Mac launcher. Follow [`DEVELOPMENT.md`](DEVELOPMENT.md) and keep service files out of Pages.
- Protect existing offline NOAA raster PMTiles, Safari GPS functionality, browser-stored maps and settings, and the service worker.
- Do not touch the separate SailingGo application, its operational NOAA tile cache, or the validated PMTiles archive.
- Never treat GitHub Actions success as proof of owner iPhone Safari, offline, GPS, or deployed-site acceptance.
- Do not merge, deploy, change publishing configuration, close incomplete Issues, or delete branches outside the policy's explicit approval procedure.

This is a **consumer adoption by reference**. The current merged Homepage policy includes Sailing GPS Map among the six suite applications. The owner-directed local adoption is tracked in [Issue #3](https://github.com/richard-mauri/sailing-gps-map/issues/3); verify the live policy on every BEGIN.
