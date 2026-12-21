# Publish a plugin update

The catalog references public release commits, not npm packages. Publish independently from each plugin repository. Do not change code under an existing version or move a release tag.

1. Merge reviewed plugin changes. Test the declared minimum and current stable OMP releases in the plugin's own CI.
2. Publish a stable GitHub release tagged `vX.Y.Z`. Its root `package.json` must declare the same version without `v`, the runtime package name, license and `omp.extensions` entry points. Ship runtime-ready files in Git, not just in a build artifact.
3. **Check plugin releases** runs daily at 06:17 UTC. To check immediately, run it manually on `main`. The App opens one catalog-only PR for newer stable releases, combining updates when both plugins have releases ready. An existing release PR blocks another proposal.
4. Eligible updates [merge automatically](#automatic-merges). Review new listings, changes to permissions and dependencies, metadata changes, rollbacks and other manual PRs separately. Keep compatibility guidance and smoke tests current when a release changes host requirements.
5. After a merge, **Marketplace** validates the catalog offline, builds the site and deploys GitHub Pages. Check [the published catalog](https://actu4l-human.github.io/omp-marketplace/marketplace.json) before announcing the update. Users [refresh and upgrade](installation.md#updates-and-removal) their own profiles.

## Automatic merges

[Merge verified plugin releases](../.github/workflows/merge-updates.yml) runs after **Marketplace** finishes on a release branch. It can squash-merge one update or both together. Each of these conditions must hold.

- The configured `actu4l-automation[bot]` opened the PR from this repository into `main` and started its CI run. The PR is open and ready. The head is one commit directly on the current `main`. The branch name `automation/plugin-releases-<blob>` matches the catalog's Git blob ID.
- Only `.omp-plugin/marketplace.json` changes. Only `version`, `source.ref` and `source.sha` may change on the existing `omniroute` and `observability` entries from `Actu4l-Human/omp-omniroute` and `Actu4l-Human/omp-observability`. Versions must increase. The verifier rechecks public releases, tag targets, package manifests, licenses and entry points.
- `validate`, `scan` and all four Windows and Ubuntu installation jobs for OMP v19.5.1 and latest explicitly succeeded on the same head. A skipped installation fails this requirement. The Pages job runs after merge.
- The App checks the live PR again and requests a squash merge pinned to the verified head SHA. The normal `main` ruleset still applies. No approval or bypass is granted.

### Pause or recover

Convert an open PR to draft or close it before merging to stop an update. Closing a proposal suppresses the identical catalog revision. To pause all automatic merges, disable **Merge verified plugin releases** in Actions and cancel any run already in progress. The daily release checker can continue proposing changes.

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

## Repository settings

The `main` ruleset requires an up-to-date PR with `validate`, `scan` and all four Ubuntu/Windows installation checks from GitHub Actions. Direct pushes, force pushes and deletion are blocked for everyone, including administrators. No second reviewer is required. Keep the ruleset and `scripts/verify-update.mjs` in sync with the job names in `ci.yml`.

PRs and manual runs test the catalog, validate GitHub releases and build the storefront. Installation tests start after validation; the secret scan runs independently. A manual run on `main` deploys only after all three jobs succeed. A failed or cancelled build never deploys.

Keep the default workflow token read-only. The proposal and merge jobs mint separate short-lived App tokens scoped to this repository. The proposal needs contents and pull requests write access. The merge needs contents write and pull requests read access. Only the merge job requests a merge. The App's merge triggers the normal push to `main` and the Pages deployment.

The `workflow_run` verifier uses the default branch code with read-only access to Actions, contents and pull requests. It reads Git objects without checking out the PR. Keep PR code, artifacts and caches out of privileged jobs. The separate merge job has no checkout. Only the Pages deployment job needs Pages write access and an OIDC token.

Install the private App on selected repositories only. Configure `AUTOMATION_APP_CLIENT_ID` and `AUTOMATION_APP_BOT_ID` as repository variables. The latter is the bot account's numeric ID, not the App ID. Restrict the `automation` environment to branch `main` only (no tags) and store `AUTOMATION_APP_PRIVATE_KEY` there, never in a repository-wide secret. To rotate it, generate a new key and run `gh secret set AUTOMATION_APP_PRIVATE_KEY --env automation -R Actu4l-Human/omp-marketplace < /secure/path/key.pem` from a trusted machine. Replace the key in OmniRoute too, verify both workflows, then revoke the previous key. Revoke compromised keys immediately. See [shared App setup](https://github.com/Actu4l-Human/omp-omniroute/blob/main/docs/development.md#one-time-setup).
