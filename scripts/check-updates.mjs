import { mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { CatalogError, catalogFile, compareVersions, discoverUpdates, errorMessage, holdsFile, isAutomatedPlugin, parseCatalog, readCatalog, readHolds, stableVersion } from './catalog.mjs';

// Dispatch metadata is a hint for retrying the release list. Only GitHub discovery supplies pins.
function expectedRelease(catalog, event) {
  if (event === undefined) return;
  const { repository, tag } = event?.client_payload ?? {};
  const index = catalog.plugins.findIndex(p => isAutomatedPlugin(p) && p.source.repo === repository);
  if (event?.action !== 'omp-plugin-released' || index < 0 || typeof tag !== 'string'
      || !tag.startsWith('v') || !stableVersion(tag.slice(1))) {
    throw new CatalogError('Expected a stable release notification from a listed publisher.');
  }
  return { index, version: tag.slice(1) };
}

export async function runUpdateCheck({ file = catalogFile, holds = holdsFile, write = false, log = console.log,
  event, wait = delay, ...github } = {}) {
  const { catalog, text } = await readCatalog(file);
  const announced = expectedRelease(catalog, event);
  const held = await readHolds(holds);
  // Discovery skips a held release, so its announcement has nothing to wait for.
  const expected = announced && !held.has(catalog.plugins[announced.index].name + '@' + announced.version) ? announced : undefined;
  let updates;
  for (const pause of [0, 5000, 15000, 30000]) {
    if (pause) await wait(pause);
    updates = await discoverUpdates(catalog, held, github);
    if (!expected) break;
    const visible = updates.find(item => item.index === expected.index)?.version
      ?? catalog.plugins[expected.index].version;
    if (compareVersions(visible, expected.version) >= 0) break;
    updates = undefined;
  }
  if (!updates) throw new CatalogError('Announced release is not visible yet. Rerun the release check.');
  if (updates.length === 0) {
    log('No stable release updates.');
    return;
  }
  if (write) {
    for (const { index, version, ref, sha } of updates) {
      const plugin = catalog.plugins[index];
      plugin.version = version;
      plugin.source.ref = ref;
      plugin.source.sha = sha;
    }
    const next = JSON.stringify(catalog, null, 2) + '\n';
    parseCatalog(next);
    const target = file instanceof URL ? fileURLToPath(file) : file;
    const directory = await mkdtemp(join(dirname(target), '.marketplace-'));
    try {
      const staged = join(directory, 'marketplace.json');
      await writeFile(staged, next);
      // Do not overwrite a catalog edited while release verification was in progress.
      if ((await readCatalog(file)).text !== text) {
        throw new CatalogError('Catalog changed during the check; rerun to apply updates.');
      }
      await rename(staged, target);
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  }
  for (const { name, previous, version } of updates) log(name + ': ' + previous + ' -> ' + version);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || args[0] !== '--write')) {
    console.error('Usage: node scripts/check-updates.mjs [--write]');
    process.exitCode = 1;
  } else {
    try {
      const event = process.env.GITHUB_EVENT_NAME === 'repository_dispatch'
        ? JSON.parse(await readFile(process.env.GITHUB_EVENT_PATH, 'utf8')) : undefined;
      await runUpdateCheck({ write: args.length === 1, event });
    } catch (error) {
      console.error(errorMessage(error));
      process.exitCode = 1;
    }
  }
}
