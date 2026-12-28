# Publish a plugin update

The catalog references public release commits, not npm packages. Publish independently from each plugin repository. Do not change code under an existing version or move a release tag.

1. Merge reviewed plugin changes. Test the declared minimum and current stable OMP releases in the plugin's own CI.
2. Publish a stable GitHub release tagged `vX.Y.Z`. Its root `package.json` must declare the same version without `v`, the runtime package name, license and `omp.extensions` entry points. Ship runtime-ready files in Git, not just in a build artifact. From the marketplace checkout, run `npm run check-release -- <owner/repo> <vX.Y.Z>` to see whether the proposed pin is eligible for automatic merge, needs a maintainer, or fails release checks. The command is read-only; it does not run PR checks or open a PR.
3. **Check plugin releases** runs when either plugin [announces a stable release](#release-notifications). The daily run at 06:17 UTC is a fallback. You can also run the check manually on `main`. The App opens one catalog-only PR for newer stable releases, combining updates when both plugins have releases ready. An existing release PR blocks another proposal.
4. Eligible updates [merge automatically](#automatic-merges). Review new listings, changes to permissions and dependencies, metadata changes, rollbacks and other manual PRs separately. A release that changes what its package installs is proposed but does not merge: verification fails with `Release changes what its package installs`. Review the change, then merge that PR yourself. Keep compatibility guidance and smoke tests current when a release changes host requirements. A release that changes `omp.compatibility.host` fails `validate` on its catalog PR until the entry's description says `Requires OMP X.Y.Z or newer` with the new minimum. Correct the description in that PR, or close it and open a PR that carries the same pins and the corrected description. Merge it yourself. An edited proposal does not merge automatically. A release that does not declare its minimum as `>=X.Y.Z` in `omp.compatibility.host` also fails `validate`, whatever the description says. Close that proposal, then publish a plugin release that declares the minimum. If you published that release before you closed the proposal, run **Check plugin releases** manually on `main` after you close it, or wait for the daily run.
5. After a merge, **Marketplace** validates the catalog offline, builds the site and deploys GitHub Pages. Check [the published catalog](https://actu4l-human.github.io/omp-marketplace/marketplace.json) before announcing the update. Users [refresh and upgrade](installation.md#updates-and-removal) their own profiles.

## Release notifications

Each publisher runs **Notify marketplace** on `main`. The workflow verifies the public stable release and sends an `omp-plugin-released` repository dispatch using a short-lived App token scoped to `Actu4l-Human/omp-marketplace` with contents write access. GitHub requires this permission to [send a dispatch](https://docs.github.com/en/rest/repos/repos#create-a-repository-dispatch-event). No marketplace credential is passed to plugin tests.

The receiver accepts a dispatch only from the configured App's login and numeric ID. The repository and tag identify the announcement. The marketplace discovers both publishers' releases from GitHub itself, retries a delayed release list for up to 50 seconds and revalidates each release before writing any pins. Duplicate or out-of-order signals cannot downgrade an entry. A catalog push by the release App starts another scan, so a second release that arrived during the first PR can be picked up after merge.

To replay an announcement, run **Notify marketplace** on the publisher's `main` branch with the exact stable tag. For example, to check the already published Observability release without creating a new one, run the following.

```sh
gh workflow run notify-marketplace.yml -R Actu4l-Human/omp-observability --ref main -f tag=v2.1.1
```

Check the publisher's notification run and the marketplace's [release checks](https://github.com/Actu4l-Human/omp-marketplace/actions/workflows/check-updates.yml). Delivery starts discovery. The public catalog changes only after the PR passes CI and merges. A blocked release PR still needs attention.

## Automatic merges

[Merge verified plugin releases](../.github/workflows/merge-updates.yml) runs after **Marketplace** finishes on a release branch. It can squash-merge one update or both together. Each of these conditions must hold.

- The configured `actu4l-automation[bot]` opened the PR from this repository into `main` and started its CI run. The PR is open and ready. The head is one commit directly on the current `main`. The branch name `automation/plugin-releases-<blob>` matches the catalog's Git blob ID.
- Only `.omp-plugin/marketplace.json` changes. Only `version`, `source.ref` and `source.sha` may change on the existing `omniroute` and `observability` entries from `Actu4l-Human/omp-omniroute` and `Actu4l-Human/omp-observability`. Versions must increase. The verifier rechecks public releases, tag targets, package manifests, licenses, entry points, the `>=X.Y.Z` minimum that each release declares and the minimum OMP version stated in each description. It rechecks the releases pinned on `main` in the same way, so a current release whose tag moved or disappeared stops the update.
- No release changes a `package.json` field that decides what OMP installs: `dependencies`, `optionalDependencies`, `peerDependencies`, `peerDependenciesMeta`, `bundleDependencies`, `bundledDependencies`, `overrides`, `resolutions`, `patchedDependencies`, `workspaces`, `catalog` or `catalogs`. Key order is not a change.
- `release-holds.json` on `main` does not hold any release in the proposal.
- All five checks succeeded on the same head: `validate`, `scan`, `Install on ubuntu-latest (OMP latest)`, `Install on windows-latest (OMP latest)` and `Install on ubuntu-latest (OMP minimum)`. A skipped installation fails this requirement. The Pages job runs after merge.
- The App checks the live PR again and requests a squash merge pinned to the verified head SHA. The normal `main` ruleset still applies. No approval or bypass is granted.

### Pause or recover

Convert an open PR to draft or close it before merging to stop an update. Closing a proposal suppresses only the identical catalog revision. When the other plugin publishes, a new proposal carries the closed release again.

To keep a release out, convert its proposal to draft first, so that it cannot merge while you work. Add `name@X.Y.Z` to `release-holds.json` in a reviewed PR and merge it. Then close the proposal. To hold the release that the catalog already pins, roll its pin back in the same PR. The updater skips a held release and proposes the newest release that is not held. `validate` and the verifier refuse a catalog that pins a held release. A hold must name a listed plugin. To allow the release again, remove the entry, then run **Check plugin releases** manually on `main`. To pause all automatic merges, disable **Merge verified plugin releases** in Actions and cancel any run already in progress. Release notifications and the fallback checker can continue proposing changes.

For a transient CI failure, rerun the failed Marketplace jobs on the same commit. For a transient verification or merge failure, rerun **Merge verified plugin releases** after investigating. Review changed heads, outdated branches, unexpected metadata and edited proposals manually. Resolve or close the open PR before expecting another proposal. If a push succeeded but PR creation failed, inspect the existing branch and open a manual PR. The updater never force-pushes it.

## Local checks

From a trusted checkout on Node 24 or later (no dependency installation):

```sh
npm test
npm run validate -- --offline
npm run validate
npm run check-updates
npm run check-updates -- --write
npm run build
npm run smoke
```

`--write` changes only the catalog. The network checks use GitHub's public API. An optional `GH_TOKEN` raises API limits; never paste it into a file. `npm run smoke` executes plugins from the catalog. Review them first. Set `OMP_BIN` to the path of a standalone OMP binary or put `omp` on PATH. `npm run smoke -- --published` uses the real public marketplace instead of the checkout and expects it to match the checked-out catalog.

To smoke-test each plugin on its declared minimum, set `RUNNER_TEMP` to a fresh temporary directory. Run `node scripts/download-omp.mjs minimum` to download and verify one binary per distinct minimum. After the downloads succeed, keep the same `RUNNER_TEMP` and run `npm run smoke -- --minimum`. Each plugin uses its own disposable profile and exactly the OMP version in its catalog description.

## Repository settings

The `main` ruleset requires an up-to-date PR with `validate`, `scan` and both Ubuntu/Windows `OMP latest` installation checks from GitHub Actions. A maintainer must also add `Install on ubuntu-latest (OMP minimum)` to the ruleset's required status checks. Until then, only the auto-merge verifier enforces the new check. Direct pushes, force pushes and deletion are blocked for everyone, including administrators. No second reviewer is required. Keep the ruleset and `scripts/verify-update.mjs` in sync with the job names in `ci.yml`.

PRs and manual runs test the catalog, validate GitHub releases and build the storefront. Installation tests start after validation; the secret scan runs independently. A manual run on `main` deploys only after validation, the scan and all three installation checks succeed. A failed or cancelled build never deploys.

Keep the default workflow token read-only. The proposal and merge jobs mint separate short-lived App tokens scoped to this repository. The proposal needs contents and pull requests write access. The merge needs contents write and pull requests read access. Only the merge job requests a merge. The App's merge triggers the normal push to `main` and the Pages deployment.

The `workflow_run` verifier uses the default branch code with read-only access to Actions, contents and pull requests. It reads Git objects without checking out the PR. Keep PR code, artifacts and caches out of privileged jobs. The separate merge job has no checkout. Only the Pages deployment job needs Pages write access and an OIDC token.

Install the private App on selected repositories only. The marketplace receives notifications for both plugins. Each plugin needs App installation access for its own writes, including [verified Observability updates](https://github.com/Actu4l-Human/omp-observability#verified-upstream-releases). Configure `AUTOMATION_APP_CLIENT_ID` and `AUTOMATION_APP_BOT_ID` as repository variables. The latter is the bot account's numeric ID, not the App ID. Restrict the `automation` environment to branch `main` only (no tags) and store `AUTOMATION_APP_PRIVATE_KEY` there, never in a repository-wide secret. To rotate it, generate a new key and run `gh secret set AUTOMATION_APP_PRIVATE_KEY --env automation -R Actu4l-Human/omp-marketplace < /secure/path/key.pem` from a trusted machine. Update every protected copy, including OmniRoute, Observability and any upstream senders. Verify each publisher and the marketplace before revoking the previous key. Revoke compromised keys immediately. See [shared App setup](https://github.com/Actu4l-Human/omp-omniroute/blob/main/docs/development.md#one-time-setup).
