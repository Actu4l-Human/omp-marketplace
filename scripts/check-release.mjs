import { pathToFileURL } from 'node:url';
import { CatalogError, catalogFile, compareVersions, descriptionMinimum, errorMessage, holdsFile, inspectProposedRelease,
  isAutomatedPlugin, readCatalog, readHolds, rejectHeld, stableVersion } from './catalog.mjs';
import { samePackageInstall } from './verify-update.mjs';

export async function runReleaseCheck(args, { file = catalogFile, holds = holdsFile, log = console.log, ...github } = {}) {
  const failures = [];
  const manual = [];
  const pass = (check, message) => log(check + ': ' + message);
  function note(check, message, reasons = failures) {
    pass(check, message);
    reasons.push(message);
  }
  try {
    const [repo, tag] = args;
    const version = tag?.slice(1);
    if (args.length !== 2 || !/^[^/\s]+\/[^/\s]+$/.test(repo) || !tag?.startsWith('v') || !stableVersion(version)) {
      throw new CatalogError('Usage: npm run check-release -- <owner/repo> <vX.Y.Z>');
    }
    const { catalog } = await readCatalog(file);
    const index = catalog.plugins.findIndex(plugin => plugin.source.repo.toLowerCase() === repo.toLowerCase());
    if (index < 0) throw new CatalogError('Repository is not listed in the marketplace catalog.');
    const plugin = catalog.plugins[index];
    pass('Catalog listing', plugin.name);
    if (compareVersions(version, plugin.version) > 0) pass('Version', tag + ' is newer than catalog pin ' + plugin.source.ref + '.');
    else note('Version', tag + ' is not newer than catalog pin ' + plugin.source.ref + '.');
    const held = await readHolds(holds);
    try {
      const proposed = { ...catalog, plugins: catalog.plugins.with(index, { ...plugin, version }) };
      rejectHeld(proposed, held);
      pass('Release hold', 'Not held.');
    } catch (error) {
      note('Release hold', errorMessage(error));
    }
    const { minimum, manifest, pinned, newest } = await inspectProposedRelease(catalog, index, version, pass, github, held);
    if (compareVersions(version, plugin.version) > 0 && newest && newest !== version)
      note('Newest release', tag + ' is not the newest release. The updater will propose v' + newest + ' instead.', manual);
    const automated = isAutomatedPlugin(plugin);
    if (!automated) note('Automation', 'The updater does not propose releases for this listing.', manual);
    try {
      descriptionMinimum(plugin.description, minimum);
      pass('Catalog description', 'Matches the declared minimum OMP ' + minimum + '.');
    } catch (error) {
      note('Catalog description', errorMessage(error) + ' validate will fail on the catalog PR until the description changes. '
        + 'Use: Requires OMP ' + minimum + ' or newer.', manual);
    }
    if (samePackageInstall(pinned, manifest)) pass('Package install', 'Unchanged from the pinned release.');
    else note('Package install', 'Release changes what its package installs.' + (automated && !failures.length
      ? ' It will be proposed but will not merge automatically.' : ''), manual);
  } catch (error) {
    note('Release check', errorMessage(error));
  }
  if (failures.length) pass('Verdict', 'fails — ' + [...failures, ...manual].join(' '));
  else if (manual.length) pass('Verdict', 'needs a maintainer — ' + manual.join(' '));
  else pass('Verdict', 'merges automatically (if the proposal passes PR checks).');
  return failures.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exitCode = await runReleaseCheck(process.argv.slice(2));
}
