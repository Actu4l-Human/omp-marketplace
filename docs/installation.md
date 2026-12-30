# Install and manage plugins

Use a current stable OMP and Git. The [compatibility page](compatibility.md) explains which hosts are tested. Review plugin source before installation: TypeScript extensions run in OMP itself. Do not install the same provider using two different methods.

## Observability

Run `omp --version`. Upgrade to stable OMP 19.9.0 or newer before installing Observability 3.0.19. Older hosts leave capture disabled. Close any manual telemetry client, back up its state and remove it using its own instructions before installing another owner of `/otel`. Add the marketplace once, then run `omp plugin install observability@actu4l-human`. Restart and check `/otel doctor`. The first launch should report that capture is disabled. Review [permissions and configuration](https://github.com/Actu4l-Human/omp-observability#configure-one-profile) before opting into full content export.

For an existing marketplace installation, run `omp plugin marketplace update actu4l-human` and `omp plugin upgrade observability@actu4l-human`. Open a new session and run `/otel doctor`. Sessions already in progress keep their loaded extension. To remove, stop capture and close active sessions before running `omp plugin uninstall observability@actu4l-human`. Retire the local credentials and usage files separately.

## Upgrading OmniRoute

Run `omp --version` first. **Upgrade to stable OMP 19.9.0 or newer before installing OmniRoute 8.**

If you need an older host, keep a compatible installation and disable automatic upgrades. On OMP 19.8.10 through 19.8.16, you can keep OmniRoute 7.8.3. OmniRoute 6 needs OMP 19.8.4 or newer, and OmniRoute 5 needs OMP 19.5.1 or newer.

The marketplace lists one release per plugin. A named upgrade cannot select an earlier release. If you already installed OmniRoute 8 on an unsupported host, remove only that copy in the original scope and follow the [rollback instructions](https://github.com/Actu4l-Human/omp-omniroute/blob/main/docs/configuration.md#upgrade-and-rollback).

On a supported host, [refresh and upgrade](#updates-and-removal), then quit and relaunch OMP. Keep your existing credentials, gateway binding, model IDs and overrides. Run `/omniroute setup check`, `/omniroute status refresh` and `/omniroute route roles validate`. Role comparison is now read-only: change assignments in `/model` → **Roles** and apply presets with `/modelpreset`.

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
omp plugin upgrade --scope user --dry-run omniroute@actu4l-human
omp plugin upgrade --scope user omniroute@actu4l-human
```

A named upgrade reinstalls the current catalog version, even if that is the same version or a downgrade. Restart OMP and verify the selected model and provider. To remove the plugin and optionally stop receiving the catalog:

```sh
omp plugin uninstall --scope user omniroute@actu4l-human
omp plugin marketplace remove actu4l-human
```

Removing a catalog is **not** an uninstall. Uninstalling is not a credential revocation either. If retiring a gateway key, log out of each enabled provider before removing the extension and revoke the key at the gateway.
