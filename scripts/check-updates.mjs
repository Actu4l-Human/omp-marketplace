import { mkdtemp, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { CatalogError, catalogFile, discoverUpdates, errorMessage, parseCatalog, readCatalog } from './catalog.mjs';

export async function runUpdateCheck({ file = catalogFile, write = false, log = console.log, ...github } = {}) {
  const { catalog, text } = await readCatalog(file);
  const updates = await discoverUpdates(catalog, github);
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
      await runUpdateCheck({ write: args.length === 1 });
    } catch (error) {
      console.error(errorMessage(error));
      process.exitCode = 1;
    }
  }
}
