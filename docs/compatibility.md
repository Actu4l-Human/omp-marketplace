# Compatibility

The catalog targets OMP's [native marketplace](https://github.com/can1357/oh-my-pi/blob/v19.8.1/docs/marketplace.md). Use Git and a standalone [OMP release](https://github.com/can1357/oh-my-pi/releases). No separate package registry login is required.

| Plugin | Minimum OMP | Runtime | Configuration |
| --- | --- | --- | --- |
| [OmniRoute 8](https://github.com/Actu4l-Human/omp-omniroute) | 19.9.0 | TypeScript extension via `omp.extensions` | [Sign-in, permissions and controls](https://github.com/Actu4l-Human/omp-omniroute/blob/main/docs/configuration.md) |
| [Observability](https://github.com/Actu4l-Human/omp-observability) | 19.9.0 | TypeScript extension via `omp.extensions` | [Opt-in, permissions and privacy](https://github.com/Actu4l-Human/omp-observability#configure-one-profile) |

Observability registers local upgrade guidance on older hosts. On supported hosts, a fresh installation registers `/otel` with capture disabled. Marketplace smoke checks exercise the disabled state on the minimum and latest stable OMP releases in disposable profiles without an ingest token. The plugin’s own tests cover older hosts.

Use a stable OMP release. The marketplace can install a plugin even when the host is too old to run it. OmniRoute refuses to activate on unsupported hosts and offers local upgrade guidance. See [upgrading OmniRoute](installation.md#upgrading-omniroute). Node 24 is used for catalog maintenance and tests, not required by the installer for OmniRoute.

Pull requests and manual runs check Ubuntu and Windows against the latest stable OMP release, exercising discovery, commands, streaming and a real local read-tool round trip. `Install on ubuntu-latest (OMP minimum)` installs each plugin on Ubuntu, on exactly the OMP version in its catalog description. The minimum versions are not tested on Windows. Each plugin's own CI also checks refusal behavior on older hosts.

The [marketplace checks](https://github.com/Actu4l-Human/omp-marketplace/actions/workflows/ci.yml) cover the pinned commit, version, runtime link, manual backup, named-profile upgrade and removal. They use disposable profiles, synthetic credentials and a loopback server, not live gateway permissions or billing. The deployment after a merge does not repeat the installation checks.

Catalog entries use `source: github` with both a release tag and a full SHA. OMP [passes both to its clone operation](https://github.com/can1357/oh-my-pi/blob/v19.8.1/packages/coding-agent/src/extensibility/plugins/marketplace/source-resolver.ts#L165-L175). Its [Git implementation](https://github.com/can1357/oh-my-pi/blob/v19.8.1/crates/vcs/src/git/cli.rs#L731-L788) checks out the specified SHA and fails if it cannot. The catalog version is essential for automatic upgrade detection. Restart OMP after each change to extension code.
