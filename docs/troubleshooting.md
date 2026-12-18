# Troubleshooting

| Symptom | What to check |
| --- | --- |
| Catalog not found | Run `omp plugin marketplace list`. Add `Actu4l-Human/omp-marketplace` in the intended profile. Check Git and public GitHub access. |
| Plugin missing | Run `omp plugin marketplace update actu4l-human` and `omp plugin discover actu4l-human`. Use the catalog ID, not the npm package name. |
| Dry run works, install fails | The dry run does not clone the plugin. Check Git connectivity, filesystem permissions and symlink support. Do not replace the pinned SHA with `main`. |
| `/omniroute` missing after install | Restart OMP. Check `/plugins list`, the active profile, project overrides and `--no-extensions` flags. |
| Duplicate registration | Keep one installation. Check both `/plugins` and `/extensions`, manual folders, explicit `-e` flags and gateway-managed models. See [migration](installation.md#migrate-a-manual-install). |
| No models or authentication denied | Check `/omniroute setup check` and the active gateway binding. Verify proxy prefix, key scope and any environment settings before running `/omniroute doctor`. |
| Old plugin after an update | Refresh the catalog, then upgrade the plugin in the correct scope. Restart OMP. A manually linked older profile does not follow an upgraded cache path. |

For help, include the OS, `omp --version`, plugin version, install scope and a sanitized error. Omit your gateway URL, key and local profile contents.
