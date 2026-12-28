import { open } from 'node:fs/promises';

export const catalogFile = new URL('../.omp-plugin/marketplace.json', import.meta.url);
export const holdsFile = new URL('../release-holds.json', import.meta.url);
const owner = 'Actu4l-Human';
const automated = new Map([
  ['omniroute', 'Actu4l-Human/omp-omniroute'],
  ['observability', 'Actu4l-Human/omp-observability'],
]);

export function isAutomatedPlugin(plugin) {
  return automated.get(plugin.name) === plugin.source.repo;
}

const apiOrigin = 'https://api.github.com';
const webOrigin = 'https://github.com';
const marketName = /^[A-Za-z0-9](?:[A-Za-z0-9.-]{0,62}[A-Za-z0-9])?$/;
const repoName = /^[A-Za-z0-9_.-]{1,100}$/;
const versionPattern = /^(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)\.(?:0|[1-9][0-9]*)$/;
const commitSha = /^[0-9a-f]{40}$/;
const packageName = /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/;
const deviceName = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
const licenses = new Set([
  '0BSD', 'AGPL-3.0-only', 'AGPL-3.0-or-later', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause',
  'GPL-2.0-only', 'GPL-2.0-or-later', 'GPL-3.0-only', 'GPL-3.0-or-later', 'ISC',
  'LGPL-2.1-only', 'LGPL-2.1-or-later', 'LGPL-3.0-only', 'LGPL-3.0-or-later', 'MIT', 'MPL-2.0', 'Unlicense',
]);
const maxCatalogBytes = 256 * 1024;
const maxManifestBytes = 256 * 1024;
const maxResponseBytes = 8 * 1024 * 1024;
const decoder = new TextDecoder('utf-8', { fatal: true });

export class CatalogError extends Error {}
function requireThat(condition, message) {
  if (!condition) throw new CatalogError(message);
}

export function errorMessage(error) {
  return error instanceof CatalogError ? error.message : 'Marketplace operation failed.';
}

function record(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function shape(value, fields, label) {
  requireThat(record(value), label + ' must be an object.');
  requireThat(Object.keys(value).every(key => fields.includes(key)), label + ' has unexpected fields.');
  requireThat(fields.every(key => Object.hasOwn(value, key)), label + ' is missing required fields.');
}

function plain(value, max, label) {
  requireThat(typeof value === 'string' && value.length > 0 && value.length <= max && value === value.trim()
    && !/[<>\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(value), label + ' must be bounded plain text.');
}

export function stableVersion(value) {
  return typeof value === 'string' && value.length <= 127 && versionPattern.test(value);
}

function sha(value) {
  return typeof value === 'string' && commitSha.test(value);
}

function allowedRepo(value) {
  if (typeof value !== 'string' || !value.startsWith(owner + '/')) return false;
  const name = value.slice(owner.length + 1);
  return repoName.test(name) && name !== '.' && name !== '..' && !name.toLowerCase().endsWith('.git');
}

function unique(set, value, message) {
  requireThat(!set.has(value), message);
  set.add(value);
}

function validateCatalog(catalog) {
  shape(catalog, ['name', 'owner', 'metadata', 'plugins'], 'Catalog');
  requireThat(typeof catalog.name === 'string' && marketName.test(catalog.name), 'Invalid marketplace name.');
  shape(catalog.owner, ['name'], 'Catalog owner');
  requireThat(catalog.owner.name === owner, 'Catalog owner must be ' + owner + '.');
  shape(catalog.metadata, ['description'], 'Catalog metadata');
  plain(catalog.metadata.description, 1000, 'Catalog description');
  requireThat(Array.isArray(catalog.plugins) && catalog.plugins.length > 0 && catalog.plugins.length <= 100,
    'Catalog must contain 1–100 plugins.');
  const names = new Set();
  const repos = new Set();
  for (const [index, plugin] of catalog.plugins.entries()) {
    const label = 'Plugin #' + (index + 1);
    shape(plugin, ['name', 'version', 'source', 'description', 'author', 'homepage', 'repository', 'license', 'category', 'keywords', 'tags'], label);
    requireThat(typeof plugin.name === 'string' && marketName.test(plugin.name)
      && plugin.name.length + 1 + catalog.name.length <= 128, label + ' has an invalid name or plugin ID.');
    unique(names, plugin.name.toLowerCase(), 'Duplicate plugin name (case-insensitive).');
    requireThat(stableVersion(plugin.version), label + ' version must be stable SemVer (X.Y.Z).');
    shape(plugin.source, ['source', 'repo', 'ref', 'sha'], label + ' source');
    requireThat(plugin.source.source === 'github' && allowedRepo(plugin.source.repo), label + ' must use an allowlisted GitHub repository.');
    unique(repos, plugin.source.repo.toLowerCase(), 'Duplicate GitHub repository (case-insensitive).');
    requireThat(plugin.source.ref === 'v' + plugin.version, label + ' must pin the corresponding vX.Y.Z release tag.');
    requireThat(sha(plugin.source.sha), label + ' must pin a full lowercase commit SHA.');
    const identity = webOrigin + '/' + plugin.source.repo;
    requireThat(plugin.repository === identity && plugin.homepage === identity, label + ' must use its canonical GitHub identity URL.');
    requireThat(licenses.has(plugin.license), label + ' must use an allowed SPDX license identifier.');
    shape(plugin.author, ['name'], label + ' author');
    plain(plugin.author.name, 120, label + ' author name');
    plain(plugin.description, 1000, label + ' description');
    plain(plugin.category, 64, label + ' category');
    for (const key of ['keywords', 'tags']) {
      requireThat(Array.isArray(plugin[key]) && plugin[key].length <= 24, label + ' ' + key + ' must be a list of at most 24 values.');
      for (const value of plugin[key]) plain(value, 64, label + ' ' + key);
    }
  }
  return catalog;
}

export function parseCatalog(text) {
  requireThat(typeof text === 'string' && Buffer.byteLength(text) <= maxCatalogBytes, 'Catalog exceeds the size limit.');
  let value;
  try { value = JSON.parse(text); }
  catch { throw new CatalogError('Catalog is not valid JSON.'); }
  return validateCatalog(value);
}

async function readText(file, label, name) {
  try {
    const handle = await open(file, 'r');
    try {
      const info = await handle.stat();
      requireThat(info.isFile() && info.size <= maxCatalogBytes, label + ' must be a regular file within the size limit.');
      const bytes = Buffer.allocUnsafe(info.size + 1);
      let offset = 0;
      while (offset < bytes.length) {
        const { bytesRead } = await handle.read(bytes, offset, bytes.length - offset, null);
        if (bytesRead === 0) break;
        offset += bytesRead;
      }
      requireThat(offset === info.size, label + ' size changed during the read; try again.');
      return decoder.decode(bytes.subarray(0, offset));
    } finally {
      await handle.close();
    }
  } catch (error) {
    if (error instanceof CatalogError) throw error;
    throw new CatalogError('Could not read ' + name + ' as UTF-8.');
  }
}

export async function readCatalog(file = catalogFile) {
  const text = await readText(file, 'Catalog', '.omp-plugin/marketplace.json');
  return { text, catalog: parseCatalog(text) };
}

// Releases a maintainer rejected, as name@X.Y.Z. Discovery skips them and no catalog may pin one.
export function parseHolds(text) {
  let value;
  try { value = JSON.parse(text); }
  catch { throw new CatalogError('release-holds.json is not valid JSON.'); }
  requireThat(Array.isArray(value) && value.length <= 100 && new Set(value).size === value.length
    && value.every(entry => {
      const [name, version, ...rest] = typeof entry === 'string' ? entry.split('@') : [];
      return rest.length === 0 && marketName.test(name ?? '') && stableVersion(version);
    }), 'release-holds.json must list at most 100 unique name@X.Y.Z entries.');
  return new Set(value);
}

export async function readHolds(file = holdsFile) {
  return parseHolds(await readText(file, 'Holds', 'release-holds.json'));
}

export function rejectHeld(catalog, held) {
  const listed = new Set(catalog.plugins.map(plugin => plugin.name));
  // A hold that names no listed plugin holds nothing, so a typo must not pass.
  for (const entry of held) requireThat(listed.has(entry.split('@')[0]), 'release-holds.json names a plugin that is not listed: ' + entry + '.');
  for (const { name, version } of catalog.plugins) {
    requireThat(!held.has(name + '@' + version), name + ': ' + version + ' is held in release-holds.json.');
  }
}

async function readJsonResponse(response, signal, label) {
  requireThat(response.body && !(Number(response.headers.get('content-length')) > maxResponseBytes),
    'GitHub ' + label + ' response is too large or missing a body.');
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  let text = '';
  let size = 0;
  const utf8 = new TextDecoder('utf-8', { fatal: true });
  try {
    signal.throwIfAborted();
    for (;;) {
      const { value, done } = await reader.read();
      signal.throwIfAborted();
      if (done) break;
      size += value.byteLength;
      requireThat(size <= maxResponseBytes, 'GitHub ' + label + ' response is too large.');
      text += utf8.decode(value, { stream: true });
    }
    return JSON.parse(text + utf8.decode());
  } catch (error) {
    cancel();
    if (error instanceof CatalogError) throw error;
    throw new CatalogError('GitHub ' + label + (signal.aborted ? ' request timed out.' : ' response was not readable JSON.'));
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

export function githubClient({ fetchImpl = fetch, token = process.env.GH_TOKEN } = {}) {
  const limit = AbortSignal.timeout(120_000);
  const headers = { accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28' };
  if (token) headers.authorization = 'Bearer ' + token;
  return async (slug, suffix, label) => {
    const signal = AbortSignal.any([limit, AbortSignal.timeout(10_000)]);
    const url = apiOrigin + '/repos/' + slug + suffix;
    let response;
    try { response = await fetchImpl(url, { headers, redirect: 'error', signal }); }
    catch { throw new CatalogError('GitHub ' + label + (signal.aborted ? ' request timed out.' : ' request failed.')); }
    if (!response.ok || response.redirected) {
      void response.body?.cancel().catch(() => {});
      throw new CatalogError('GitHub ' + label + ' request failed (HTTP ' + response.status + ').');
    }
    try {
      return { data: await readJsonResponse(response, signal, label), link: response.headers.get('link') };
    } catch (error) {
      if (!response.body?.locked) void response.body?.cancel().catch(() => {});
      if (error instanceof CatalogError) throw error;
      throw new CatalogError('GitHub ' + label + ' response could not be read.');
    }
  };
}

function isPublishedRelease(release) {
  return release?.draft === false && release.prerelease === false
    && typeof release.published_at === 'string' && Number.isFinite(Date.parse(release.published_at));
}

export function compareVersions(a, b) {
  const left = a.split('.');
  const right = b.split('.');
  for (let i = 0; i < 3; i++) {
    if (left[i].length !== right[i].length) return left[i].length - right[i].length;
    if (left[i] !== right[i]) return left[i] > right[i] ? 1 : -1;
  }
  return 0;
}

async function latestVersion(get, { name, version: pinned }, held) {
  let best = pinned;
  // Use only the continuation bit from GitHub. Never follow a response-supplied URL.
  for (let page = 1; page <= 20; page++) {
    const { data, link } = await get('/releases?per_page=100&page=' + page, 'releases');
    requireThat(Array.isArray(data) && data.length <= 100, 'GitHub returned an invalid release list.');
    for (const release of data) {
      const tag = release?.tag_name;
      if (!isPublishedRelease(release) || typeof tag !== 'string' || !tag.startsWith('v')) continue;
      const version = tag.slice(1);
      if (stableVersion(version) && !held.has(name + '@' + version) && compareVersions(version, best) > 0) best = version;
    }
    if (!/;\s*rel="next"/.test(link ?? '')) return best;
  }
  throw new CatalogError('GitHub release list exceeded the pagination limit.');
}

async function releaseCommit(get, ref, report) {
  const { data: release } = await get('/releases/tags/' + ref, 'release');
  requireThat(release?.tag_name === ref && isPublishedRelease(release), 'Pinned tag is not a published stable GitHub release.');
  report?.('Published stable release', ref);
  const { data: reference } = await get('/git/ref/tags/' + ref, 'release tag');
  requireThat(reference?.ref === 'refs/tags/' + ref, 'GitHub did not return the exact release tag.');
  let object = reference.object;
  const seen = new Set();
  while (object?.type === 'tag') {
    requireThat(sha(object.sha) && seen.size < 8 && !seen.has(object.sha), 'Invalid annotated release tag chain.');
    seen.add(object.sha);
    const { data: tag } = await get('/git/tags/' + object.sha, 'annotated release tag');
    requireThat(tag?.sha === object.sha, 'GitHub returned a different annotated tag object.');
    object = tag.object;
  }
  requireThat(object?.type === 'commit' && sha(object.sha), 'Release tag does not resolve to a commit.');
  return object.sha;
}

function portableSegment(value) {
  return /^[A-Za-z0-9._-]{1,255}$/.test(value) && !value.endsWith('.') && value.toLowerCase() !== '.git' && !deviceName.test(value);
}

function extensionParts(value) {
  requireThat(typeof value === 'string' && value.length <= 1024, 'Invalid extension path in omp.extensions.');
  const path = value.startsWith('./') ? value.slice(2) : value;
  const parts = path.split('/');
  requireThat(parts.length <= 16 && parts.every(portableSegment) && path.endsWith('.ts') && !path.endsWith('.d.ts'),
    'Invalid extension path in omp.extensions: expected an in-root .ts module.');
  return parts;
}

function regularFile(entry) {
  return entry?.type === 'blob' && (entry.mode === '100644' || entry.mode === '100755') && sha(entry.sha);
}

async function packageManifest(get, entry) {
  requireThat(regularFile(entry), 'Pinned commit must contain a tracked, regular package.json.');
  const { data: blob } = await get('/git/blobs/' + entry.sha, 'package.json blob');
  requireThat(blob?.sha === entry.sha && blob.encoding === 'base64' && typeof blob.content === 'string'
    && Number.isSafeInteger(blob.size) && blob.size > 0 && blob.size <= maxManifestBytes,
    'GitHub returned an invalid or oversized package.json blob.');
  const encoded = blob.content.replace(/[\r\n]/g, '');
  requireThat(encoded.length === Math.ceil(blob.size / 3) * 4 && /^[A-Za-z0-9+/]*={0,2}$/.test(encoded),
    'GitHub returned an invalid package.json blob.');
  const bytes = Buffer.from(encoded, 'base64');
  requireThat(bytes.length === blob.size, 'GitHub returned an invalid package.json blob.');
  let manifest;
  try { manifest = JSON.parse(decoder.decode(bytes)); }
  catch { throw new CatalogError('Pinned package.json is not valid UTF-8 JSON.'); }
  requireThat(record(manifest), 'Pinned package.json must be an object.');
  return manifest;
}

function declaredMinimum(manifest) {
  const host = manifest.omp?.compatibility?.host;
  const minimum = typeof host === 'string' && host.startsWith('>=') && stableVersion(host.slice(2)) ? host.slice(2) : undefined;
  requireThat(minimum, 'Pinned package.json must declare omp.compatibility.host as >=X.Y.Z.');
  return minimum;
}

// The updater rewrites pins only, so the minimum in a description goes stale when a release changes it.
// Only the requirement sentence is compared: free text can mention other OMP versions.
export function descriptionMinimum(description, expected) {
  let minimum;
  for (const [, stated] of description.matchAll(/Requires OMP (\d+(?:\.\d+)*) or newer/g)) {
    const parts = stated.split('.');
    while (parts.length < 3) parts.push('0');
    const version = parts.join('.');
    if (expected !== undefined) {
      requireThat(version === expected, 'Description names OMP ' + stated + ', but the pinned release requires OMP ' + expected + ' or newer.');
    } else {
      requireThat(stableVersion(version), 'Description names an invalid OMP minimum.');
      requireThat(minimum === undefined || version === minimum, 'Description names conflicting OMP minimums.');
    }
    minimum = version;
  }
  requireThat(minimum, expected === undefined ? 'Description must include "Requires OMP X.Y.Z or newer".'
    : 'Description must include "Requires OMP ' + expected + ' or newer", the minimum that the pinned release declares.');
  return minimum;
}

async function verifyPackage(get, commit, version, license) {
  const { data: pinned } = await get('/git/commits/' + commit, 'pinned commit');
  requireThat(pinned?.sha === commit && sha(pinned.tree?.sha), 'GitHub returned an invalid pinned commit.');
  const trees = new Map();
  async function getTree(id) {
    if (trees.has(id)) return trees.get(id);
    // Non-recursive Git trees let us validate every ancestor mode, including symlinks and submodules.
    const { data } = await get('/git/trees/' + id, 'pinned commit tree');
    requireThat(data?.sha === id && data.truncated === false && Array.isArray(data.tree), 'GitHub returned an invalid or truncated commit tree.');
    const entries = new Map(data.tree.map(entry => [entry?.path, entry]));
    trees.set(id, entries);
    return entries;
  }
  const root = await getTree(pinned.tree.sha);
  const manifest = await packageManifest(get, root.get('package.json'));
  requireThat(manifest.version === version, 'Pinned package.json version does not match the release.');
  requireThat(manifest.license === license, 'Pinned package.json license does not match the catalog.');
  requireThat(typeof manifest.name === 'string' && manifest.name.length <= 214 && packageName.test(manifest.name)
    && manifest.name.replace(/^@/, '').split('/').every(part => portableSegment(part) && part !== 'node_modules' && part !== 'favicon.ico'),
    'Pinned package.json has an unsafe runtime package name.');
  const extensions = manifest.omp?.extensions;
  requireThat(Array.isArray(extensions) && extensions.length > 0 && extensions.length <= 16, 'Pinned package.json must declare 1–16 omp.extensions.');
  const entries = new Set();
  for (const value of extensions) {
    const parts = extensionParts(value);
    unique(entries, parts.join('/').toLowerCase(), 'Duplicate extension path in omp.extensions.');
    let directory = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const entry = directory.get(parts[i]);
      requireThat(entry?.type === 'tree' && entry.mode === '040000' && sha(entry.sha), 'omp.extensions entry is not a tracked regular TypeScript file.');
      directory = await getTree(entry.sha);
    }
    requireThat(regularFile(directory.get(parts.at(-1))), 'omp.extensions entry is not a tracked regular TypeScript file.');
  }
  return manifest;
}

async function inspectPackage(get, plugin, version, report) {
  const ref = 'v' + version;
  const commit = await releaseCommit(get, ref, report);
  if (version === plugin.version) requireThat(commit === plugin.source.sha, 'Release tag does not match the pinned commit.');
  report?.('Release tag and commit', ref + ' at ' + commit);
  const manifest = await verifyPackage(get, commit, version, plugin.license);
  report?.('package.json version, license, runtime name and omp.extensions', manifest.name);
  return { ref, commit, manifest };
}

// With `held`, discover the newest release not held. With `candidate`, inspect an exact release and its baseline.
async function inspectRemote(catalog, options, { held, candidate } = {}) {
  validateCatalog(catalog);
  const api = githubClient(options);
  const names = new Set();
  const updates = [];
  const manifests = [];
  let comparison;
  for (const [index, plugin] of catalog.plugins.entries()) {
    const { repo } = plugin.source;
    const get = (suffix, label) => api(repo, suffix, label);
    const target = candidate?.index === index ? candidate : undefined;
    const report = target?.report;
    try {
      const { data: repository } = await get('', 'repository');
      requireThat(repository?.owner?.login === owner && typeof repository.full_name === 'string'
        && repository.full_name.toLowerCase() === repo.toLowerCase() && repository.private === false,
        'GitHub did not confirm the allowlisted public repository identity.');
      report?.('Repository identity', repo);
      const version = target?.version ?? (held ? await latestVersion(get, plugin, held) : plugin.version);
      const { ref, commit, manifest } = await inspectPackage(get, plugin, version, report);
      unique(names, manifest.name, 'Duplicate runtime package name.');
      if (version === plugin.version || target) {
        const minimum = declaredMinimum(manifest);
        report?.('omp.compatibility.host', '>=' + minimum);
        if (version === plugin.version) descriptionMinimum(plugin.description, minimum);
        if (target) {
          const pinned = version === plugin.version ? manifest : (await inspectPackage(get, plugin, plugin.version)).manifest;
          if (pinned !== manifest) descriptionMinimum(plugin.description, declaredMinimum(pinned));
          // The updater proposes the newest release that is not held, which need not be this one.
          const newest = version === plugin.version ? version : await latestVersion(get, plugin, held);
          comparison = { minimum, manifest, pinned, newest };
        }
      }
      if (version !== plugin.version) updates.push({ index, name: plugin.name, previous: plugin.version, version, ref, sha: commit });
      manifests.push(manifest);
    } catch (error) {
      throw new CatalogError(plugin.name + ': ' + errorMessage(error));
    }
  }
  if (comparison && comparison.pinned.name !== comparison.manifest.name) {
    requireThat(!manifests.some((manifest, index) => index !== candidate.index && manifest.name === comparison.pinned.name),
      'Duplicate runtime package name in the pinned catalog.');
  }
  return { updates, manifests, comparison };
}

/** Resolves to each plugin's pinned `package.json`, in catalog order. */
export async function validateRemoteCatalog(catalog, options) {
  return (await inspectRemote(catalog, options)).manifests;
}

export async function discoverUpdates(catalog, held, options) {
  return (await inspectRemote(catalog, options, { held })).updates;
}

export async function inspectProposedRelease(catalog, index, version, report, options, held = new Set()) {
  return (await inspectRemote(catalog, options, { candidate: { index, version, report }, held })).comparison;
}
