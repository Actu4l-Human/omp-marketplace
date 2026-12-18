# Security policy

This catalog distributes executable plugins, not sandboxed data. A plugin can access the files, environment and network available to the OMP process. A pinned commit identifies code; it does not make it safe. Review the source, license, upstream changes, dependency manifests and required capabilities. Prefer a dedicated profile and least-privilege credentials.

Report suspected vulnerabilities privately using [GitHub private vulnerability reporting](https://github.com/Actu4l-Human/omp-marketplace/security/advisories/new) when enabled. If unavailable, request a private reporting channel in an issue without describing the vulnerability. For plugin-specific issues, use the plugin repository's security contact. Never include keys, private endpoints, prompts, profile archives or unredacted logs.

Maintainers review the publisher, stable release, tag and commit for each new listing and update. A scheduled check can propose a change, but it cannot approve or merge one on its own. The install tests use disposable profiles and a synthetic loopback gateway. Only reviewed changes on `main` are eligible for the public site.

If an entry is compromised, disable it, stop active sessions, rotate affected credentials, remove the plugin and review local changes. Maintainers should remove the listing or revert to a known-good pin and publish an advisory. Removing a listing does not uninstall existing copies. A rollback to an older release requires an explicit named upgrade after refreshing the catalog.
