# Install and manage plugins

Use a current stable OMP and Git. The [compatibility page](compatibility.md) explains which hosts are tested. Review plugin source before installation: TypeScript extensions run in OMP itself. Do not install the same provider using two different methods.

## Migrate a manual install

1. Run `/omniroute setup check` in the current installation if available. Quit all OMP sessions for this profile. Identify the active profile before changing anything.
2. Back up your profile securely. Move **only** the existing `agent/extensions/omniroute` directory or link outside all discovery roots. For a link, move the link, not its destination. Remove any `-e` launcher flag for this copy. Disable any other installation that registers the same provider. Keep `agent/omniroute`, credentials, role assignments, `.env` and overrides in place.
3. Install from the catalog below. Relaunch in a trusted directory, run `/omniroute setup check` and verify a single provider. Existing logins remain subject to the approved gateway binding. Do not import credentials again unless needed.
4. If the new install fails, uninstall the marketplace copy, quit OMP and restore the old directory or launcher. Never keep a backup inside the extension discovery directory.

## Native installation

```sh
omp plugin marketplace add Actu4l-Human/omp-marketplace
omp plugin discover actu4l-human
omp plugin install --dry-run omniroute@actu4l-human
omp plugin install omniroute@actu4l-human
omp plugin list
```

The dry run checks catalog and scope, not plugin execution or GitHub availability. To use the TUI instead, enter `/marketplace add Actu4l-Human/omp-marketplace`, then `/marketplace install omniroute@actu4l-human`. Restart OMP after installing, upgrading or removing extension modules. `/reload` alone is not enough.

In a fresh profile, run `/login omniroute` and enter your trusted gateway root and inference key when prompted. `/omniroute status` is local. `/omniroute doctor` contacts your gateway. See [the plugin guide](https://github.com/Actu4l-Human/omp-omniroute#sign-in-from-omp) for key storage, proxy prefixes and optional features.

## Profiles and projects

The default is the active user's profile. Repeat installation for each named profile, putting the global flag first:

```sh
omp --profile work plugin marketplace add Actu4l-Human/omp-marketplace
omp --profile work plugin install omniroute@actu4l-human
omp --profile work
```

Do not link profiles to a versioned marketplace cache. OmniRoute 4.2.0's `setup profile add` creates such a link when invoked from a marketplace install; use the commands above instead. For an existing profile linked to an old cached release, follow the manual migration steps in that profile.

Use `omp plugin install --scope project omniroute@actu4l-human` only in a trusted project when a project-specific installation is intended. An enabled project copy takes precedence over the same user plugin. Specify `--scope project` or `--scope user` when managing one of two copies.

## Updates and removal

```sh
omp plugin marketplace update actu4l-human
omp plugin upgrade --dry-run
omp plugin upgrade --scope user omniroute@actu4l-human
```

A named upgrade reinstalls the current catalog version, even if that is the same version or a downgrade. Restart OMP and verify the selected model and provider. To remove the plugin and optionally stop receiving the catalog:

```sh
omp plugin uninstall --scope user omniroute@actu4l-human
omp plugin marketplace remove actu4l-human
```

Removing a catalog is **not** an uninstall. Uninstalling is not a credential revocation either. If retiring a gateway key, log out of each enabled provider before removing the extension and revoke the key at the gateway.
