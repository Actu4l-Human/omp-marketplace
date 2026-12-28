# OMP Marketplace

Install independently released [Oh My Pi](https://github.com/can1357/oh-my-pi) plugins through OMP's native marketplace. No npm login or custom installer is needed.

[Browse plugins](https://actu4l-human.github.io/omp-marketplace/) · [Catalog](.omp-plugin/marketplace.json) · [Installation and migration](docs/installation.md) · [Compatibility](docs/compatibility.md)

## Install Observability

**Observability requires OMP 19.8.6 or newer.** It starts disabled. Add this marketplace once per profile, then install the plugin.

```sh
omp plugin marketplace add Actu4l-Human/omp-marketplace
omp plugin install observability@actu4l-human
```

Restart OMP and run `/otel doctor`. Read the [configuration and privacy guide](https://github.com/Actu4l-Human/omp-observability#decide-whether-to-enable-capture) before opting in. Full capture can send prompts, replies, paths, secrets and tool data to your gateway. Remove any duplicate telemetry extension first.

## Install OmniRoute

**OmniRoute 7 requires OMP 19.8.10 or newer.** Check `omp --version` before installing or upgrading. On an older host, [keep your compatible v5 or v6 installation](docs/installation.md#upgrading-from-omniroute-5).

If you already load OmniRoute manually, [move the existing copy aside](docs/installation.md#migrate-a-manual-install) first. From a terminal with OMP and Git on `PATH`:

```sh
omp plugin marketplace add Actu4l-Human/omp-marketplace
omp plugin install omniroute@actu4l-human
```

Quit and relaunch OMP. Run `/login omniroute` and enter your own gateway URL and key in the prompts. Check `/omniroute status` and use `/model` to select a model. Never paste credentials into a command, issue or pull request.

## Catalog

| Plugin | Use it for | License |
| --- | --- | --- |
| [OmniRoute](https://github.com/Actu4l-Human/omp-omniroute) | Model discovery, streaming chat, tools, media, role previews, request diagnostics and usage on your self-hosted gateway | AGPL-3.0-or-later |
| [Observability](https://github.com/Actu4l-Human/omp-observability) | Opt-in OTLP traces and metrics, request diagnostics and local cost estimates | AGPL-3.0-or-later |

## Browse and update

In OMP, `/marketplace` opens the browser. Add the source only once per profile. To check for updates from a shell:

```sh
omp plugin marketplace update actu4l-human
omp plugin upgrade --dry-run
```

To install the catalog's current version, run `omp plugin upgrade observability@actu4l-human` or `omp plugin upgrade omniroute@actu4l-human` and restart OMP. Refreshing the catalog alone does not upgrade plugins.

## Trust and maintenance

OmniRoute and Observability notify the marketplace when they publish a stable GitHub release. A daily check at 06:17 UTC catches missed notifications. The verifier requires five successful PR checks before automatically merging an eligible update, including installation on each plugin's minimum OMP version. GitHub Pages then publishes the new catalog. Your local plugins change only when you upgrade them. See [release and merge controls](docs/publishing.md#automatic-merges).

The [native catalog](.omp-plugin/marketplace.json) is the source of truth for OMP and the storefront. Each entry identifies a published GitHub release, its tag and full commit SHA. Plugins run with your local privileges. Verify the publisher and review the [security policy](SECURITY.md) before installing.

[Add a plugin](CONTRIBUTING.md) · [Publish a release](docs/publishing.md) · [Troubleshoot](docs/troubleshooting.md)

The [MIT license](LICENSE) covers this catalog and its tooling. Plugin code stays in its own repository and retains its own license.
