import { errorMessage, readCatalog, validateRemoteCatalog } from './catalog.mjs';

const args = process.argv.slice(2);
if (args.length && (args.length !== 1 || args[0] !== '--offline')) {
  console.error('Usage: node scripts/validate.mjs [--offline]');
  process.exitCode = 1;
} else {
  try {
    const { catalog } = await readCatalog();
    if (!args.length) await validateRemoteCatalog(catalog);
    console.log('Marketplace catalog validated (' + (args.length ? 'offline' : 'GitHub') + ').');
  } catch (error) {
    console.error(errorMessage(error));
    process.exitCode = 1;
  }
}
