# Security policy

This catalog distributes executable plugins, not sandboxed data. A plugin can access the files, environment and network available to the OMP process. A pinned commit identifies code; it does not make it safe. Review the source, license, upstream changes, dependency manifests and required capabilities. Prefer a dedicated profile and least-privilege credentials.

Report suspected vulnerabilities privately using [GitHub private vulnerability reporting](https://github.com/Actu4l-Human/omp-marketplace/security/advisories/new) when enabled. If unavailable, request a private reporting channel in an issue without describing the vulnerability. For plugin-specific issues, use the plugin repository's security contact. Never include keys, private endpoints, prompts, profile archives or unredacted logs.

Maintainers review new listings, changes to plugin identity or metadata and updates outside the [automatic merge policy](docs/publishing.md#automatic-merges). Stable releases from the two listed upstream repositories can reach the catalog without a second human review. Review permissions, dependencies and code in the plugin repository before releasing. Installation tests use disposable profiles and a synthetic loopback gateway.

Release notifications act as a prompt to check GitHub. Only the configured App can send an accepted notification, and the receiver independently validates release tags and commits. The sender requests a token scoped to this marketplace. Protect every copy of the parent App key in an environment limited to the main branch. Include any upstream release senders when rotating it. Anyone with the key can exercise the App's installation permissions.

Only the release App's OmniRoute and Observability version, tag and commit updates qualify. A read-only job on the default branch checks the exact commit, successful CI jobs and public releases. The separate merge job uses the repository-scoped App token without checking out PR code. Convert the PR to draft or close it to stop an update. Disable **Merge verified plugin releases** to suspend all automatic merges.

If an entry is compromised, disable it, stop active sessions, rotate affected credentials, remove the plugin and review local changes. Maintainers should remove the listing or revert to a known-good pin and publish an advisory. Removing a listing does not uninstall existing copies. A rollback to an older release requires an explicit named upgrade after refreshing the catalog.
