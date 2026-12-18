# Compatibility

The catalog targets OMP's [native marketplace](https://github.com/can1357/oh-my-pi/blob/v19.8.1/docs/marketplace.md). Use Git and a standalone [OMP release](https://github.com/can1357/oh-my-pi/releases). No separate package registry login is required.

| Plugin | Minimum OMP | Runtime | Configuration |
| --- | --- | --- | --- |
| [OmniRoute](https://github.com/Actu4l-Human/omp-omniroute) | 19.5.1 | TypeScript extension via `omp.extensions` | [Sign-in, permissions and controls](https://github.com/Actu4l-Human/omp-omniroute/blob/main/docs/configuration.md) |

Pull requests and manual runs test OMP 19.5.1 and the latest stable host on Ubuntu and Windows. The deployment after a merge does not rerun the installation matrix. Check the [actual run](https://github.com/Actu4l-Human/omp-marketplace/actions/workflows/ci.yml) for the exact versions and results. Node 24 is used for catalog maintenance and tests, not required by the installer for OmniRoute. `package.json` compatibility metadata describes a plugin's host support; it is not an installer enforcement mechanism.

The smoke test checks discovery, install, package version, Git commit and runtime link for every listing. The OmniRoute-specific scenario also exercises a backed-up manual installation, an upgrade from 4.1.0, one authenticated catalog, command execution, streaming, a real local read-tool round trip and removal. It uses temporary user and named profiles, synthetic credentials and a loopback server. It does not establish live gateway permissions or billing.

Catalog entries use `source: github` with both a release tag and a full SHA. OMP [passes both to its clone operation](https://github.com/can1357/oh-my-pi/blob/v19.8.1/packages/coding-agent/src/extensibility/plugins/marketplace/source-resolver.ts#L165-L175). Its [Git implementation](https://github.com/can1357/oh-my-pi/blob/v19.8.1/crates/vcs/src/git/cli.rs#L731-L788) checks out the specified SHA and fails if it cannot. The catalog version is essential for automatic upgrade detection. Restart OMP after each change to extension code.
