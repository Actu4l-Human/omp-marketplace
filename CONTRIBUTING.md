# List an OMP plugin

This marketplace curates independently maintained TypeScript extensions. Request a listing in an issue, or propose a pull request. An entry is an endorsement of executable code, not just a link.

1. Publish from a public repository owned by `Actu4l-Human`. Adding another publisher requires a separate review of the trust policy. Do not vendor the plugin here.
2. Give the plugin a unique catalog ID and a unique runtime package name. Include a license, installation instructions, required permissions, an explicit minimum OMP version and tests. Include real extension entry points in `package.json` under `omp.extensions`.
3. Follow [the publishing checklist](docs/publishing.md). Append an entry to [marketplace.json](.omp-plugin/marketplace.json) using OmniRoute as the example. Set `source.repo`, `source.ref` and `source.sha` to the public repository, exact `vX.Y.Z` and the release commit's full lowercase SHA. Set `version` to `X.Y.Z`. Use the repository URL for `repository` and `homepage`. Keep metadata concise; include category, keywords and tags for search. The release must declare its minimum as `>=X.Y.Z` in `omp.compatibility.host`. The description must include the sentence `Requires OMP X.Y.Z or newer` with that version.
4. Update the README table and [compatibility matrix](docs/compatibility.md). Include an observable plugin-specific CLI check using only disposable profiles and fixtures. Keep the generic smoke install loop working for every listing.
5. Run `npm test`, `npm run validate`, `npm run build` and, **after reviewing the executable sources**, `npm run smoke`. Document the OS and host versions tested. Never paste tokens, private hostnames, chat content or raw logs into a PR.

For an already listed repository, run `npm run check-release -- <owner/repo> <vX.Y.Z>` from the marketplace checkout after publishing. It checks the release without editing the catalog.

The storefront reads the catalog directly; no separate plugin list or copied release source belongs in `site/`. Use issue reports for ordinary setup failures and [private reporting](SECURITY.md) for security concerns.
