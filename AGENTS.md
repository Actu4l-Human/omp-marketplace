# AGENTS.md

## Project Overview

`omp-marketplace` hosts the `actu4l-human` native plugin marketplace catalog and static GitHub Pages storefront for independently released [Oh My Pi (OMP)](https://github.com/can1357/oh-my-pi) extensions (`omniroute` and `observability`). Catalog entries reference verified public GitHub release tags (`vX.Y.Z`) and full 40-character commit SHAs rather than npm registry packages.

## Directory & Module Map

- `.omp-plugin/marketplace.json`: Canonical OMP native marketplace catalog consumed by `omp plugin marketplace` and the GitHub Pages storefront.
- `scripts/catalog.mjs`: Zero-dependency UTF-8 catalog parser, strict schema validator, and bounded GitHub REST client (`redirect: 'error'`, response size limits, annotated tag peeling, tree/blob verification of `package.json`, SPDX license, regular `.ts` `omp.extensions` files, a required `>=X.Y.Z` `omp.compatibility.host`, and the `Requires OMP X.Y.Z or newer` sentence in each description against that minimum).
- `release-holds.json`: Reviewed list of rejected releases as `name@X.Y.Z`. The updater skips them, and neither `validate` nor the verifier accepts a catalog that pins one.
- `scripts/validate.mjs`: CLI entry point for offline (`--offline`) and live GitHub catalog validation, including the holds file.
- `scripts/check-updates.mjs`: Discovers newer published stable SemVer releases that are not held for cataloged plugins (including `omp-plugin-released` dispatch handling) and optionally writes updated pins (`--write`).
- `scripts/check-release.mjs`: Read-only preflight for one published plugin tag against the catalog, release holds and auto-merge rules.
- `scripts/verify-update.mjs`: `workflow_run` verifier that validates automated catalog-only release PRs from `actu4l-automation[bot]` after all required CI checks succeed. It rechecks the pins on `main` and refuses a held release or one that changes what its package installs.
- `scripts/build.mjs`: Copies the explicit public storefront allowlist (`site/index.html`, `site/styles.css`, `site/app.js`, `site/assets/mark.svg`, and `.omp-plugin/marketplace.json`) into `dist/` for GitHub Pages.
- `scripts/download-omp.mjs`: Downloads and verifies standalone OMP release binaries for CI smoke testing.
- `scripts/smoke-install.mjs`: End-to-end smoke test exercising marketplace registration, plugin installation, loopback execution, upgrades, and removal in disposable OMP profiles.
- `site/`: Static GitHub Pages storefront (`index.html`, `app.js`, `styles.css`, `assets/mark.svg`).
- `test/catalog.test.mjs`: `node:test` unit suite covering catalog schema validation, GitHub API bounds, update discovery, and auto-merge verification.
- `docs/`: Operational guides (`installation.md`, `compatibility.md`, `publishing.md`, `troubleshooting.md`).
- `.github/workflows/`: `ci.yml` (validation, Gitleaks credential scan, Ubuntu/Windows OMP latest smoke tests, Ubuntu per-plugin minimum smoke and Pages deploy), `check-updates.yml`, and `merge-updates.yml`.

## Tech Stack & Prerequisites

- **Runtime**: Node.js `>=24` (`"type": "module"`, standard library `node:test`, `node:assert/strict`, `fetch`).
- **Dependencies**: Zero npm dependencies (`package.json` has no `dependencies` or `devDependencies`; do not add third-party packages without strong justification).
- **Smoke Test Prerequisite**: A standalone `omp` executable on `PATH` (or `OMP_BIN` pointing to the binary) and `git` on `PATH` are required only for `npm run smoke`.

## Verified Commands

Run from the repository root on Node.js 24+ (use `npm.cmd` in Windows PowerShell if `npm` resolves to a script shim):

```sh
# Run unit tests (offline)
npm test

# Validate local catalog schema only (offline)
npm run validate -- --offline

# Validate catalog against live public GitHub releases and git trees
# (Optional: set GH_TOKEN in the environment to raise GitHub API rate limits)
npm run validate

# Check for newer published stable plugin releases without modifying files
npm run check-updates

# Update .omp-plugin/marketplace.json with newer stable release pins
npm run check-updates -- --write

# Preflight a published release from a listed plugin repository
npm run check-release -- <owner/repo> <vX.Y.Z>

# Validate offline and build the static GitHub Pages artifact in dist/
npm run build

# Run disposable-profile OMP installation smoke tests (requires omp or OMP_BIN)
npm run smoke
```

There is no separate linter or TypeScript compile step in this repository.

## Conventions & Safety Notes

- **Protected `main` branch**: The `main` ruleset blocks direct pushes and requires an up-to-date pull request. The auto-merge verifier requires five CI checks: `validate`, `scan`, both Ubuntu/Windows `Install on ... (OMP latest)` jobs and `Install on ubuntu-latest (OMP minimum)`. Keep job names in `.github/workflows/ci.yml` synchronized with `scripts/verify-update.mjs` and the [repository ruleset](docs/publishing.md#repository-settings).
- **Immutable release pins**: Every plugin entry in `.omp-plugin/marketplace.json` must pin a published, non-draft, non-prerelease `vX.Y.Z` tag and its exact 40-character lowercase commit SHA under an allowlisted `Actu4l-Human/*` public repository. Never pin branch names such as `main`.
- **Storefront isolation**: `scripts/build.mjs` intentionally copies only specific allowlisted files to `dist/`. Never copy the repository root, development scripts, or installed plugin code into `dist/`.
- **Secrets & security**: Never place `GH_TOKEN`, `AUTOMATION_APP_PRIVATE_KEY`, or OMP gateway credentials into tracked files, tests, or command arguments. CI enforces Gitleaks scanning on worktrees and commits.
