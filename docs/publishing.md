# Publish a plugin update

The catalog references public release commits, not npm packages. Publish independently from each plugin repository. Do not change code under an existing version or move a release tag.

1. Merge reviewed plugin changes. Test the declared minimum and current stable OMP releases in the plugin's own CI.
2. Publish a stable GitHub release tagged `vX.Y.Z`. Its root `package.json` must declare the same version without `v`, the runtime package name, license and `omp.extensions` entry points. Ship runtime-ready files in Git, not just in a build artifact.
3. **Check plugin releases** runs at 06:17 UTC daily or manually on `main`. It checks the latest release of each existing plugin and proposes a catalog-only PR for newer stable versions. It never discovers new publishers, approves changes or merges. Only one automated proposal stays open at a time. Closing a proposal suppresses identical changes. If a push succeeds but PR creation fails, inspect the existing `automation/plugin-releases-…` branch and open the PR manually; the workflow never force-pushes it.
4. Review the upstream diff, tag, full SHA, license, runtime dependencies and requested permissions. Reject an unexpected new maintainer, moved tag or version mismatch. Require a passing **Marketplace** run on that exact head. The GitHub App starts PR checks automatically. If they do not appear, verify the App identity, token and repository access before considering a retry. A workflow run is not a review or permission to merge.
5. Merge after review. On `main`, the build validates the merged catalog offline and publishes the site without repeating installation tests or the secret scan. Check the Pages deployment and public catalog before announcing the update. Users then [refresh and upgrade](installation.md#updates-and-removal).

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

The `main` ruleset requires an up-to-date PR with `validate`, `scan` and all four Ubuntu/Windows installation checks from GitHub Actions. Direct pushes, force pushes and deletion are blocked for everyone, including administrators. No second reviewer is required. Keep the required checks in sync with workflow job names.

PRs and manual runs test the catalog, validate GitHub releases and build the storefront. Installation tests start after validation; the secret scan runs independently. A manual run on `main` deploys only after all three jobs succeed. A failed or cancelled build never deploys.

Keep the default workflow token read-only. `Check plugin releases` validates releases with read-only access. Its trusted `main` job uses a short-lived installation token for `actu4l-automation[bot]` restricted to this repository with contents and pull requests write access. It does not approve PRs, merge or bypass branch rules. No plugin code runs in that job. Only the Pages deployment job needs Pages write access and an OIDC token. Never run contributed code in a privileged `pull_request_target` job.

Install the private App on selected repositories only. Configure `AUTOMATION_APP_CLIENT_ID` and `AUTOMATION_APP_BOT_ID` as repository variables. The latter is the bot account's numeric ID, not the App ID. Restrict the `automation` environment to branch `main` only (no tags) and store `AUTOMATION_APP_PRIVATE_KEY` there, never in a repository-wide secret. To rotate it, generate a new key and run `gh secret set AUTOMATION_APP_PRIVATE_KEY --env automation -R Actu4l-Human/omp-marketplace < /secure/path/key.pem` from a trusted machine. Replace the key in OmniRoute too, verify both workflows, then revoke the previous key. Revoke compromised keys immediately. See [shared App setup](https://github.com/Actu4l-Human/omp-omniroute/blob/main/docs/development.md#one-time-setup).
