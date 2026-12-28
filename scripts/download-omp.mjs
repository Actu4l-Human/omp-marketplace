import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {createWriteStream} from 'node:fs';
import {appendFile, chmod, mkdir} from 'node:fs/promises';
import {dirname, join, resolve} from 'node:path';
import {pipeline} from 'node:stream/promises';
import {pathToFileURL} from 'node:url';
import {descriptionMinimum, readCatalog, stableVersion} from './catalog.mjs';

const windows = process.platform === 'win32';
const filename = `omp-${windows ? 'windows' : process.platform}-${process.arch}${windows ? '.exe' : ''}`;
const stableTag = tag => typeof tag === 'string' && tag.startsWith('v') && stableVersion(tag.slice(1));

export function ompReleaseTags(selection, plugins) {
  if (selection === 'minimum') return [...new Set(plugins.map(plugin => 'v' + descriptionMinimum(plugin.description)))];
  if (selection === 'latest' || stableTag(selection)) return [selection];
  throw new Error('Expected latest, minimum or a stable OMP tag');
}

/** Each plugin with the binary and exact version of its own declared minimum. */
export function minimumTargets(plugins, binaryPath = ompBinaryPath) {
  return plugins.map(entry => {
    const minimum = descriptionMinimum(entry.description);
    return { entry, binary: resolve(binaryPath('v' + minimum)), expectedVersion: minimum };
  });
}

export function ompBinaryPath(tag) {
  const directory = process.env.RUNNER_TEMP;
  if (!directory) throw new Error('Set RUNNER_TEMP to the download directory.');
  return tag ? join(directory, tag, filename) : join(directory, filename);
}

async function downloadOmp(version, target) {
  const api = 'https://api.github.com/repos/can1357/oh-my-pi/releases/';
  const headers = process.env.GH_TOKEN ? {Authorization:`Bearer ${process.env.GH_TOKEN}`} : {};
  const response = await fetch(api + (version === 'latest' ? version : `tags/${version}`), {
    headers, redirect:'error', signal:AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error(`Could not resolve OMP release (HTTP ${response.status})`);
  const {tag_name:tag, draft, prerelease, assets} = await response.json();
  if (draft || prerelease || !stableTag(tag) || (version !== 'latest' && version !== tag)) {
    throw new Error('Expected a published stable OMP release');
  }
  const asset = assets.find(item => item.name === filename);
  if (!/^sha256:[0-9a-f]{64}$/.test(asset?.digest)) throw new Error(`Missing release digest for ${filename}`);
  const download = await fetch(`https://github.com/can1357/oh-my-pi/releases/download/${tag}/${filename}`, {
    signal:AbortSignal.timeout(180_000),
  });
  if (!download.ok) throw new Error(`Download failed (HTTP ${download.status})`);
  await mkdir(dirname(target), {recursive:true});
  const hash = createHash('sha256');
  await pipeline(download.body, async function* (stream) {
    for await (const chunk of stream) { hash.update(chunk); yield chunk; }
  }, createWriteStream(target, {flags:'wx',mode:0o600}));
  if (`sha256:${hash.digest('hex')}` !== asset.digest) throw new Error('OMP binary digest mismatch');
  await chmod(target, 0o700);
  const actual = execFileSync(target, ['--version'], {encoding:'utf8',timeout:15_000}).trim();
  if (actual !== `omp/${tag.slice(1)}`) throw new Error(`Expected OMP ${tag}`);
  console.log(`Verified ${actual} (${filename})`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const selection = process.argv[2];
  const minimum = selection === 'minimum';
  const plugins = minimum ? (await readCatalog()).catalog.plugins : undefined;
  for (const tag of ompReleaseTags(selection, plugins)) {
    const target = ompBinaryPath(minimum ? tag : undefined);
    await downloadOmp(tag, target);
    if (!minimum && process.env.GITHUB_ENV) await appendFile(process.env.GITHUB_ENV, `OMP_BIN=${target}\n`);
  }
}
