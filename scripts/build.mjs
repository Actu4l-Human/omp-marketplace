import {copyFile, lstat, mkdir, rm} from 'node:fs/promises';
import {join, resolve} from 'node:path';

const root = resolve(import.meta.dirname, '..');
const output = join(root, 'dist');
await rm(output, {recursive: true, force: true});
await mkdir(join(output,'assets'), {recursive:true});
// Never copy the repository root, installed plugin code, or development files to Pages.
for (const file of ['index.html', 'styles.css', 'app.js', 'assets/mark.svg', 'marketplace.json']) {
  const source = join(root, file === 'marketplace.json' ? '.omp-plugin' : 'site', file);
  if (!(await lstat(source)).isFile()) throw new Error(`Expected a regular file: ${file}`);
  await copyFile(source, join(output, file));
}
