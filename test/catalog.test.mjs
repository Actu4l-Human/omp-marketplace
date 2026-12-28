import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import { descriptionMinimum, parseCatalog, parseHolds, rejectHeld, validateRemoteCatalog } from '../scripts/catalog.mjs';
import { runReleaseCheck } from '../scripts/check-release.mjs';
import { runUpdateCheck } from '../scripts/check-updates.mjs';
import { minimumTargets, ompReleaseTags } from '../scripts/download-omp.mjs';
import { releasePins, verifyUpdate } from '../scripts/verify-update.mjs';

const owner = 'Actu4l-Human';
const commit = 'a'.repeat(40);
const candidate = 'b'.repeat(40);
const tagObject = 'c'.repeat(40);
const tree = 'd'.repeat(40);
const src = 'e'.repeat(40);
const blob = 'f'.repeat(40);
const candidateTree = '1'.repeat(40);
const candidateBlob = '2'.repeat(40);
const repoPath = '/repos/Actu4l-Human/omp-omniroute';
const token = 'fixture-api-token';

function catalog() {
  return {
    name: 'actu4l-human', owner: { name: owner },
    metadata: { description: 'Plugins for Oh My Pi' },
    plugins: [plugin('omniroute', 'omp-omniroute')],
  };
}

function plugin(name, repo) {
  const slug = owner + '/' + repo;
  const identity = 'https://github.com/' + slug;
  return {
    name, version: '4.2.0', source: { source: 'github', repo: slug, ref: 'v4.2.0', sha: commit },
    description: 'Requires OMP 19.8.10 or newer. An extension for Oh My Pi', author: { name: owner },
    homepage: identity, repository: identity, license: 'AGPL-3.0-or-later',
    category: 'providers', keywords: ['routing'], tags: ['gateway'],
  };
}

function release(ref, extra = {}) {
  return { tag_name: ref, draft: false, prerelease: false, published_at: '2026-12-18T03:54:16Z', ...extra };
}

function github({ releases = [release('v4.2.0')], candidateVersion = '4.3.0', change, intercept, runtimeName } = {}) {
  const requests = [];
  const fetchImpl = async (url, options) => {
    const { origin, pathname, search } = new URL(url);
    assert.equal(origin, 'https://api.github.com');
    assert.equal(options.redirect, 'error');
    assert.equal(new Headers(options.headers).get('authorization'), 'Bearer ' + token);
    requests.push(pathname + search);
    const response = intercept?.(pathname, search);
    if (response) return response;
    const [, repo, path = ''] = /^\/repos\/Actu4l-Human\/([a-z-]+)(\/.*)?$/.exec(pathname) ?? [];
    assert.ok(repo, 'unexpected GitHub endpoint: ' + pathname);
    if (path === '') return Response.json({ full_name: owner + '/' + repo, owner: { login: owner }, private: false });
    if (path === '/releases') return Response.json(releases);
    if (path.startsWith('/releases/tags/')) {
      const match = releases.find(item => item.tag_name === path.split('/').at(-1));
      return match ? Response.json(match) : new Response('', { status: 404 });
    }
    if (path.startsWith('/git/ref/tags/')) return Response.json({
      ref: 'refs/tags/' + path.split('/').at(-1),
      object: path.endsWith('/v4.2.0') ? { type: 'commit', sha: commit } : { type: 'tag', sha: tagObject },
    });
    if (path === '/git/tags/' + tagObject) return Response.json({ sha: tagObject, object: { type: 'commit', sha: candidate } });
    if (path === '/git/commits/' + commit) return Response.json({ sha: commit, tree: { sha: tree } });
    if (path === '/git/commits/' + candidate) return Response.json({ sha: candidate, tree: { sha: candidateTree } });
    if (path === '/git/trees/' + tree || path === '/git/trees/' + candidateTree) return Response.json({
      sha: path.split('/').at(-1), truncated: false, tree: [
        { path: 'package.json', mode: '100644', type: 'blob', sha: path.endsWith(tree) ? blob : candidateBlob },
        { path: 'src', mode: '040000', type: 'tree', sha: src },
      ],
    });
    if (path === '/git/trees/' + src) return Response.json({ sha: src, truncated: false, tree: [
      { path: 'index.ts', mode: '100755', type: 'blob', sha: '3'.repeat(40) },
      { path: 'link.ts', mode: '120000', type: 'blob', sha: '4'.repeat(40) },
    ] });
    if (path === '/git/blobs/' + blob || path === '/git/blobs/' + candidateBlob) {
      const manifest = {
        name: runtimeName ?? '@actu4l-human/' + repo,
        version: path.endsWith(blob) ? '4.2.0' : candidateVersion, license: 'AGPL-3.0-or-later',
        omp: { extensions: ['./src/index.ts'], compatibility: { host: '>=19.8.10' } },
      };
      change?.(manifest, repo);
      const contents = Buffer.from(JSON.stringify(manifest));
      return Response.json({ sha: path.split('/').at(-1), size: contents.length, encoding: 'base64', content: contents.toString('base64') });
    }
    assert.fail('unexpected GitHub endpoint: ' + pathname);
  };
  return { fetchImpl, token, requests };
}

test('offline parsing rejects malformed JSON, unsafe metadata, altered repo identity and ambiguous plugin IDs', () => {
  assert.throws(() => parseCatalog('{"name":'), /valid JSON/);
  const valid = catalog();
  valid.plugins[0].name = 'Plugin.Example';
  assert.deepEqual(parseCatalog(JSON.stringify(valid)), valid);
  const invalid = [
    [p => p.plugins[0].source.sha = 'abc123', /commit SHA/],
    [p => p.plugins[0].source.ref = 'main', /release tag/],
    [p => { p.plugins[0].version = '04.2.0'; p.plugins[0].source.ref = 'v04.2.0'; }, /stable SemVer/],
    [p => p.plugins[0].source.repo = 'Other/omp-omniroute', /allowlisted GitHub/],
    [p => p.plugins[0].source.repo = 'Actu4l-Human/../hidden', /allowlisted GitHub/],
    [p => p.plugins[0].source.source = 'url', /allowlisted GitHub/],
    [p => p.plugins[0].homepage = 'https://github.com@invalid.example/Actu4l-Human/omp-omniroute', /identity URL/],
    [p => p.plugins[0].license = 'Unknown-License', /license/],
    [p => p.plugins[0].description = 'Hello\u001b[31m', /plain text/],
    [p => p.plugins[0].description = '<img src=x>', /plain text/],
    [p => p.plugins[0].hooks = { PostToolUse: [] }, /unexpected fields/],
    [p => p.metadata.pluginRoot = './plugins', /unexpected fields/],
    [p => p.plugins.push(plugin('OmniRoute', 'omp-another')), /Duplicate plugin name/],
    [p => p.plugins.push(plugin('other', 'OMP-OmniRoute')), /Duplicate GitHub repository/],
  ];
  for (const [change, expected] of invalid) {
    const entry = catalog();
    change(entry);
    assert.throws(() => parseCatalog(JSON.stringify(entry)), expected);
  }
});

test('remote validation rejects a missing, draft, prerelease or moved release', async () => {
  for (const releases of [[], [release('v4.2.0', { draft: true })], [release('v4.2.0', { prerelease: true })]]) {
    await assert.rejects(validateRemoteCatalog(catalog(), github({ releases })), /release/);
  }
  const moved = github({ intercept: path => path === repoPath + '/git/ref/tags/v4.2.0'
    ? Response.json({ ref: 'refs/tags/v4.2.0', object: { type: 'commit', sha: candidate } }) : undefined });
  await assert.rejects(validateRemoteCatalog(catalog(), moved), /does not match the pinned commit/);
  assert.ok(!moved.requests.some(path => path.includes('/git/commits/')));
});

test('remote validation checks pinned runtime manifests and tracked regular extension files', async () => {
  await validateRemoteCatalog(catalog(), github());
  const invalid = [
    [p => p.version = '4.1.0', /package\.json version/],
    [p => p.license = 'MIT', /package\.json license/],
    [p => p.name = '@actu4l-human/../evil', /unsafe runtime package name/],
    [p => delete p.omp, /omp\.extensions/],
    [p => p.omp.extensions = ['./src/../index.ts'], /invalid extension path/i],
    [p => p.omp.extensions = ['./src/index.d.ts'], /invalid extension path/i],
    [p => p.omp.extensions = ['./src/link.ts'], /not a tracked regular TypeScript file/],
    [p => p.omp.extensions = ['./src/missing.ts'], /not a tracked regular TypeScript file/],
  ];
  for (const [change, expected] of invalid) {
    await assert.rejects(validateRemoteCatalog(catalog(), github({ change })), expected);
  }
  const second = catalog();
  second.plugins.push(plugin('another', 'omp-another'));
  await assert.rejects(validateRemoteCatalog(second, github({ runtimeName: '@actu4l-human/shared' })), /Duplicate runtime package name/);
});

function described(description) {
  const entry = catalog();
  entry.plugins[0].description = description;
  return entry;
}

test('remote validation requires the description to state the pinned minimum as "Requires OMP X.Y.Z or newer"', async () => {
  const host = value => manifest => { manifest.omp.compatibility = { host: value }; };
  const validate = (description, value) => validateRemoteCatalog(described(description), github({ change: host(value) }));
  const accepted = [
    ['Requires OMP 19.8.10 or newer. An extension for Oh My Pi', '>=19.8.10'],
    ['An extension for Oh My Pi. Requires OMP 19.8.10 or newer', '>=19.8.10'],
    ['Requires OMP 19.8.10 or newer. Uses the OMP 2.0 plugin API. Tested on OMP 19.8.15. Stomp 1.2 support', '>=19.8.10'],
    ['Requires OMP 19.8 or newer', '>=19.8.0'],
    ['Requires OMP 19 or newer', '>=19.0.0'],
  ];
  for (const [description, value] of accepted) await validate(description, value);
  const stale = [
    ['Requires OMP 19.8.4 or newer. An extension for Oh My Pi', '19.8.4'],
    ['Requires OMP 19.8 or newer', '19.8'],
    ['Requires OMP 19.8.100 or newer', '19.8.100'],
    ['Requires OMP 19.8.10.0 or newer', '19.8.10.0'],
    ['Requires OMP 019.8.10 or newer', '019.8.10'],
    ['Requires OMP 19.8.10 or newer. Requires OMP 19.8.4 or newer for images', '19.8.4'],
    ['Requires OMP 19.8.4 or newer for images. Requires OMP 19.8.10 or newer', '19.8.4'],
  ];
  for (const [description, named] of stale) {
    await assert.rejects(validate(description, '>=19.8.10'),
      new RegExp('omniroute: Description names OMP ' + named.replaceAll('.', '\\.') + ', but the pinned release requires OMP 19\\.8\\.10 or newer'), description);
  }
  const reworded = [
    'An extension for Oh My Pi', 'Requires OMP 19.8.10', 'requires omp 19.8.10 or newer', 'Needs OMP v19.8.10+',
    'Requires OMP version 19.8.10 or newer', 'Requires OMP: 19.8.10 or newer', 'Requires OMP19.8.10 or newer',
    'Requires Oh My Pi 19.8.10 or newer', 'OMP (19.8.10+)', 'Minimum host: 19.8.10 (OMP)',
  ];
  for (const description of reworded) {
    await assert.rejects(validate(description, '>=19.8.10'),
      /omniroute: Description must include "Requires OMP 19\.8\.10 or newer"/, description);
  }
});

test('catalog descriptions yield the validated minimum OMP version', () => {
  assert.equal(descriptionMinimum('Tested on OMP 99.0.0. Requires OMP 19.8.6 or newer.'), '19.8.6');
  assert.equal(descriptionMinimum('Requires OMP 19.8 or newer. Requires OMP 19.8.0 or newer.'), '19.8.0');
  assert.throws(() => descriptionMinimum('Tested on OMP 19.8.6.'), /Requires OMP/);
  assert.throws(() => descriptionMinimum('Requires OMP 19.8.6 or newer. Requires OMP 19.8.10 or newer.'), /conflict/i);
  assert.throws(() => descriptionMinimum('Requires OMP 019.8.6 or newer.'), /invalid/i);
});

test('minimum OMP downloads select one exact tag per distinct plugin minimum', () => {
  const plugins = [
    { description: 'Requires OMP 19.8.10 or newer.' },
    { description: 'Requires OMP 19.8.6 or newer.' },
    { description: 'Requires OMP 19.8.10 or newer. Tested on OMP 20.0.0.' },
  ];
  assert.deepEqual(ompReleaseTags('minimum', plugins), ['v19.8.10', 'v19.8.6']);
  assert.deepEqual(ompReleaseTags('latest'), ['latest']);
  assert.deepEqual(ompReleaseTags('v19.8.6'), ['v19.8.6']);
  assert.throws(() => ompReleaseTags('v19.8.6-rc.1'), /stable OMP tag/);
});

test('each plugin is smoke-tested on the binary and exact version of its own minimum', () => {
  const omni = { name: 'omniroute', description: 'Requires OMP 19.8.10 or newer.' };
  const otel = { name: 'observability', description: 'Requires OMP 19.8.6 or newer.' };
  const targets = minimumTargets([omni, otel], tag => join('/downloads', tag, 'omp'));
  assert.deepEqual(targets.map(target => [target.entry.name, target.expectedVersion]),
    [['omniroute', '19.8.10'], ['observability', '19.8.6']]);
  for (const target of targets) {
    assert.equal(target.binary, resolve('/downloads', 'v' + target.expectedVersion, 'omp'));
  }
});

test('remote validation rejects a pinned release that does not declare its minimum as >=X.Y.Z', async () => {
  const host = value => manifest => { manifest.omp.compatibility = { host: value }; };
  const undeclared = [
    manifest => { delete manifest.omp.compatibility; }, manifest => { manifest.omp.compatibility = {}; },
    host('^19.8.4'), host('>=19.8'), host('>=19.8.10 <20'), host(19),
    host('>= 19.8.10'), host('>=19.8.10 '), host('>=19.8.10-beta.1'),
    host(' >=19.8.10'), host('>=v19.8.10'), host('>=19.8.10+build.1'), host('>=19.8.10.0'), host('>=019.8.10'),
    host('19.8.10'), host('>19.8.10'), host('>==19.8.10'), host('=19.8.10'),
  ];
  for (const change of undeclared) {
    for (const description of ['Requires OMP 19.8.10 or newer', 'Uses the OMP 2.0 plugin API']) {
      await assert.rejects(validateRemoteCatalog(described(description), github({ change })),
        /omniroute: Pinned package\.json must declare omp\.compatibility\.host as >=X\.Y\.Z/, description);
    }
  }
});

test('a release that raises the minimum is still proposed, and its catalog fails validation until the description changes', async t => {
  const { file } = await localCatalog(t, described('Requires OMP 19.8.4 or newer.'));
  const api = github({ releases: [release('v4.3.0'), release('v4.2.0')], change: manifest => {
    manifest.omp.compatibility = { host: manifest.version === '4.2.0' ? '>=19.8.4' : '>=19.8.10' };
  } });
  const logs = [];
  await runUpdateCheck({ file, ...api, write: true, log: line => logs.push(line) });
  assert.deepEqual(logs, ['omniroute: 4.2.0 -> 4.3.0']);
  const proposed = JSON.parse(await readFile(file, 'utf8'));
  assert.equal(proposed.plugins[0].source.ref, 'v4.3.0');
  await assert.rejects(validateRemoteCatalog(proposed, api), /requires OMP 19\.8\.10 or newer/);
  proposed.plugins[0].description = 'Requires OMP 19.8.10 or newer.';
  await validateRemoteCatalog(proposed, api);
});

test('GitHub client bounds bodies and does not follow or print untrusted response content', async () => {
  let calls = 0;
  const marker = 'private-upstream-marker';
  const fetchImpl = async () => {
    calls++;
    return new Response(marker, { status: 302, headers: { location: 'https://invalid.example/' + token } });
  };
  await assert.rejects(validateRemoteCatalog(catalog(), { fetchImpl, token }), error =>
    /HTTP 302/.test(error.message) && !error.message.includes(token) && !error.message.includes(marker));
  assert.equal(calls, 1);
  const chunk = new Uint8Array(1024 * 1024);
  const large = github({ intercept: () => new Response(new ReadableStream({
    start(controller) {
      for (let i = 0; i < 9; i++) controller.enqueue(chunk);
      controller.close();
    },
  })) });
  await assert.rejects(validateRemoteCatalog(catalog(), large), /response is too large/);
});

async function localCatalog(t, data = catalog()) {
  const dir = await mkdtemp(join(tmpdir(), 'omp-marketplace-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const file = join(dir, 'marketplace.json');
  const original = JSON.stringify(data, null, 2) + '\n';
  await writeFile(file, original);
  return { dir, file, original };
}

test('publisher preflight reports the outcome for an exact published tag', async t => {
  const { dir, file, original } = await localCatalog(t);
  const holds = join(dir, 'release-holds.json');
  const normal = [release('v4.2.0'), release('v4.3.0')];
  const cases = [
    { label: 'eligible', status: 0, verdict: /merges automatically/i, reasons: [
      /Repository identity: Actu4l-Human\/omp-omniroute/, /Published stable release: v4\.3\.0/,
      /Release tag and commit: v4\.3\.0 at b{40}/, /package\.json version, license, runtime name and omp\.extensions:/,
      /omp\.compatibility\.host: >=19\.8\.10/, /Catalog description: Matches/, /Package install: Unchanged/,
    ] },
    { label: 'higher minimum', status: 0, verdict: /needs a maintainer/i,
      change: p => { p.omp.compatibility.host = '>=19.9.0'; },
      reasons: [/validate will fail.*until the description changes/i, /Requires OMP 19\.9\.0 or newer/] },
    { label: 'dependencies', status: 0, verdict: /needs a maintainer/i,
      change: p => { p.dependencies = { leftpad: '1.0.0' }; },
      reasons: [/proposed but will not merge automatically/i] },
    { label: 'held', held: ['omniroute@4.3.0'], status: 1, verdict: /fails/i, reasons: [/held in release-holds\.json/i] },
    { label: 'older', tag: 'v4.1.0', releases: [...normal, release('v4.1.0')], status: 1, verdict: /fails/i,
      reasons: [/not newer than.*4\.2\.0/i] },
    { label: 'superseded', releases: [...normal, release('v4.4.0')], status: 0, verdict: /needs a maintainer/i,
      reasons: [/the updater will propose v4\.4\.0 instead/i] },
    { label: 'superseded by a held release', held: ['omniroute@4.4.0'], releases: [...normal, release('v4.4.0')],
      status: 0, verdict: /merges automatically/i, reasons: [/Not held/] },
    { label: 'already pinned', tag: 'v4.2.0', status: 1, verdict: /fails/i, reasons: [/not newer than.*4\.2\.0/i] },
    { label: 'draft', releases: [normal[0], release('v4.3.0', { draft: true })], status: 1, verdict: /fails/i,
      reasons: [/not a published stable GitHub release/i] },
    { label: 'missing', releases: [normal[0]], status: 1, verdict: /fails/i, reasons: [/release.*HTTP 404/i] },
    { label: 'unlisted', repo: owner + '/not-listed', status: 1, verdict: /fails/i, reasons: [/not listed/i] },
    { label: 'invalid tag', tag: 'v4.3.0-rc.1', status: 1, verdict: /fails/i, reasons: [/usage:/i] },
    { label: 'invalid host range', status: 1, verdict: /fails/i,
      change: p => { p.omp.compatibility.host = '>=19.8.10 <20'; }, reasons: [/omp\.compatibility\.host as >=X\.Y\.Z/] },
    { label: 'unsafe response body', status: 1, verdict: /fails/i,
      intercept: path => path === repoPath ? new Response('private response data', { status: 403 }) : undefined,
      reasons: [/repository.*HTTP 403/i] },
  ];
  for (const row of cases) await t.test(row.label, async () => {
    await writeFile(holds, JSON.stringify(row.held ?? []));
    const lines = [];
    const tag = row.tag ?? 'v4.3.0';
    const api = github({ releases: row.releases ?? normal, candidateVersion: tag.slice(1), intercept: row.intercept,
      change: manifest => { if (manifest.version !== '4.2.0') row.change?.(manifest); } });
    const status = await runReleaseCheck([row.repo ?? owner + '/omp-omniroute', tag],
      { file, holds, log: line => lines.push(line), ...api });
    assert.equal(status, row.status);
    assert.match(lines.at(-1), row.verdict);
    for (const reason of row.reasons ?? []) assert.match(lines.join('\n'), reason);
    assert.doesNotMatch(lines.join('\n'), /private response data/);
  });
  assert.equal(await readFile(file, 'utf8'), original, 'preflight must not change the catalog');
});

test('update check picks the greatest published stable SemVer across pages, peels its tag, and is idempotent', async t => {
  const { file, original } = await localCatalog(t);
  const releases = [
    release('v4.10.0'), release('v4.9.0'), release('v4.2.0'),
    release('v8.0.0', { draft: true }), release('v7.0.0', { prerelease: true }),
    release('v9.0.0-rc.1'), release('v4.3.0'),
  ];
  const api = github({ releases, candidateVersion: '4.10.0', intercept: (path, search) => {
    if (path !== repoPath + '/releases') return;
    const page = new URLSearchParams(search).get('page');
    if (page === '1') return Response.json(releases.slice(1), {
      headers: { link: '<https://invalid.example/releases?page=2>; rel="next"' },
    });
    assert.equal(page, '2');
    return Response.json(releases.slice(0, 1));
  } });
  const logs = [];
  const opts = { file, ...api, log: line => logs.push(line) };
  await runUpdateCheck(opts);
  assert.match(logs.join('\n'), /omniroute.*4\.2\.0.*4\.10\.0/);
  assert.equal(await readFile(file, 'utf8'), original);
  await runUpdateCheck({ ...opts, write: true });
  const written = await readFile(file, 'utf8');
  const entry = JSON.parse(written).plugins[0];
  assert.equal(entry.version, '4.10.0');
  assert.deepEqual(entry.source, { source: 'github', repo: 'Actu4l-Human/omp-omniroute', ref: 'v4.10.0', sha: candidate });
  await runUpdateCheck({ ...opts, write: true });
  assert.equal(await readFile(file, 'utf8'), written);
});

test('a new Observability release updates only its version and pin alongside OmniRoute', async t => {
  const seed = catalog();
  seed.plugins.push(plugin('observability', 'omp-observability'));
  const { file } = await localCatalog(t, seed);
  const api = github({
    releases: [release('v4.3.0'), release('v4.2.0')],
    intercept: path => path === repoPath + '/releases' ? Response.json([release('v4.2.0')]) : undefined,
  });
  const logs = [];
  await runUpdateCheck({ file, ...api, write: true, log: line => logs.push(line) });
  assert.deepEqual(logs, ['observability: 4.2.0 -> 4.3.0']);
  const next = seed.plugins[1];
  next.version = '4.3.0';
  next.source.ref = 'v4.3.0';
  next.source.sha = candidate;
  assert.deepEqual(JSON.parse(await readFile(file, 'utf8')), seed);
});

test('a failing replacement does not write a partial catalog', async t => {
  const seed = catalog();
  seed.plugins.push(plugin('another', 'omp-another'));
  const { file, dir, original } = await localCatalog(t, seed);
  const api = github({ releases: [release('v4.3.0'), release('v4.2.0')], change: (pkg, repo) => {
    if (repo === 'omp-another') pkg.omp.extensions[0] = './src/missing.ts';
  } });
  await assert.rejects(runUpdateCheck({ file, ...api, write: true, log: assert.fail }), /not a tracked regular TypeScript file/);
  assert.equal(await readFile(file, 'utf8'), original);
  assert.deepEqual(await readdir(dir), ['marketplace.json']);
});

function listings() {
  const data = catalog();
  data.plugins.push(plugin('observability', 'omp-observability'));
  return data;
}

const pretty = data => JSON.stringify(data, null, 2) + '\n';
function bump(item, version = '4.3.0') {
  item.version = version;
  item.source.ref = 'v' + version;
  item.source.sha = candidate;
}

test('auto-merge accepts either or both plugin bumps, preserving all other catalog data', () => {
  for (const indices of [[0], [1], [0, 1]]) {
    const next = listings();
    for (const index of indices) bump(next.plugins[index]);
    assert.deepEqual(releasePins(pretty(listings()), pretty(next)), next);
  }
  const changes = [
    next => next.plugins.pop(),
    next => next.plugins.reverse(),
    next => next.plugins.push(plugin('new', 'omp-new')),
    next => next.plugins[1].description = 'Changed',
    next => next.plugins[1].license = 'MIT',
    next => next.plugins[1].source.sha = candidate,
    next => next.plugins[0].source.ref = 'v4.4.0',
    next => next.metadata.description = 'Replaced',
    next => bump(next.plugins[1], '4.1.0'),
  ];
  for (const change of changes) {
    const next = listings();
    bump(next.plugins[0]);
    change(next);
    assert.throws(() => releasePins(pretty(listings()), pretty(next)));
  }
  for (const extra of [plugin('future', 'omp-future'), plugin('observability', 'omp-lookalike')]) {
    const before = catalog();
    before.plugins.push(extra);
    const next = structuredClone(before);
    bump(next.plugins[1]);
    assert.throws(() => releasePins(pretty(before), pretty(next)), /Only newer releases/);
  }
  assert.throws(() => releasePins(pretty(listings()), pretty(listings())));
});

async function proposal(t, held = []) {
  const dir = await mkdtemp(join(tmpdir(), 'marketplace-merge-'));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 3 }));
  const remote = join(dir, 'upstream');
  const cwd = join(dir, 'main');
  const path = '.omp-plugin/marketplace.json';
  const git = (...args) => execFileSync('git', ['-c', 'user.name=Fixture', '-c', 'user.email=test@example.invalid',
    '-c', 'core.autocrlf=false', '-c', 'commit.gpgsign=false', ...args], { cwd: remote, encoding: 'utf8' }).trim();
  await mkdir(join(remote, '.omp-plugin'), {recursive: true});
  git('init', '-q', '-b', 'main');
  const data = listings();
  async function save() {
    await writeFile(join(remote, path), pretty(data));
    git('add', '--', path);
    git('commit', '-qm', 'Catalog fixture');
    return git('rev-parse', 'HEAD');
  }
  if (held) {
    await writeFile(join(remote, 'release-holds.json'), JSON.stringify(held) + '\n');
    git('add', '--', 'release-holds.json');
  }
  const base = await save();
  git('clone', '-q', '--no-local', '--depth=1', remote, cwd);
  bump(data.plugins[1]);
  const head = await save();
  const branch = 'automation/plugin-releases-' + git('rev-parse', 'HEAD:' + path);
  const repo = {full_name: owner + '/omp-marketplace'};
  const bot = {login: 'actu4l-automation[bot]', id: 41, type: 'Bot'};
  const run = {
    id: 17, run_attempt: 2, event: 'pull_request', path: '.github/workflows/ci.yml', status: 'completed',
    conclusion: 'success', actor: bot, head_repository: repo, head_branch: branch, head_sha: head,
  };
  const pr = {number: 12, state: 'open', draft: false, user: bot,
    head: {repo, ref: branch, sha: head}, base: {repo, ref: 'main', sha: base}};
  const jobs = ['validate', 'scan', 'Install on ubuntu-latest (OMP latest)', 'Install on windows-latest (OMP latest)',
    'Install on ubuntu-latest (OMP minimum)', 'pages'].map(name =>
    ({name, status: 'completed', run_id: run.id, head_sha: head, conclusion: name === 'pages' ? 'skipped' : 'success'}));
  const state = {run, pr, jobs: {jobs, total_count: jobs.length}};
  async function check(change = () => {}, manifestChange, publisher) {
    const copy = structuredClone(state);
    change(copy);
    const api = github({ releases: [release('v4.2.0'), release('v4.3.0')], change: manifestChange,
      intercept(path, search) {
        const response = publisher?.(path);
        if (response) return response;
        const prefix = '/repos/Actu4l-Human/omp-marketplace';
        if (path === prefix + '/actions/runs/17') return Response.json(copy.run);
        if (path === prefix + '/actions/runs/17/jobs') return Response.json(copy.jobs);
        if (path === prefix + '/pulls') {
          assert.equal(new URLSearchParams(search).get('head'), owner + ':' + copy.run.head_branch);
          return Response.json(copy.pr ? [copy.pr] : []);
        }
      },
    });
    return verifyUpdate({runId: 17, attempt: 2, base, botId: 41, cwd, ...api});
  }
  return {check, state, cwd, path, git, remote, base};
}

test('verify the actual commit and published release, leaving the main checkout untouched', async t => {
  const {check, state, cwd, path} = await proposal(t);
  assert.deepEqual(await check(), {number: 12, head: state.pr.head.sha});
  assert.equal((await readFile(join(cwd, path), 'utf8')).replaceAll('\r\n', '\n'), pretty(listings()));
  await assert.rejects(check(undefined, pkg => pkg.license = 'MIT'), /license/);
});

test('ignore closed and draft PRs, reject untrusted runs, stale heads and incomplete checks', async t => {
  const {check} = await proposal(t);
  assert.equal(await check(f => f.pr = null), undefined);
  assert.equal(await check(f => f.pr.draft = true), undefined);
  for (const change of [
    f => f.run.actor = {...f.run.actor, id: 12},
    f => f.run.run_attempt++,
    f => f.run.path = '.github/workflows/other.yml',
    f => f.run.event = 'push',
    f => f.run.conclusion = 'cancelled',
    f => f.run.head_branch = 'automation/other',
    f => f.pr.user = {...f.pr.user, login: 'other[bot]'},
    f => f.pr.head.repo = {full_name: 'fork/omp-marketplace'},
    f => f.pr.head.sha = commit,
    f => f.pr.base.sha = commit,
    f => f.pr.base.ref = 'staging',
    f => f.jobs.jobs[0].conclusion = 'skipped',
    f => f.jobs.jobs[1].conclusion = 'failure',
    f => f.jobs.jobs[2].status = 'in_progress',
    f => f.jobs.jobs[3].head_sha = candidate,
    f => f.jobs.jobs[3].name = 'validate',
    f => f.jobs.jobs[3].run_id++,
    f => { f.jobs.jobs.shift(); f.jobs.total_count--; },
    f => f.jobs.total_count++,
    f => f.jobs.jobs.find(job => job.name === 'pages').conclusion = 'success',
  ]) await assert.rejects(check(change), /successful Marketplace|same-repository|must have succeeded/);
});

test('reject a release proposal if the minimum OMP installation check is missing or skipped', async t => {
  const {check} = await proposal(t);
  const name = 'Install on ubuntu-latest (OMP minimum)';
  await assert.rejects(check(f => {
    f.jobs.jobs = f.jobs.jobs.filter(job => job.name !== name);
    f.jobs.total_count = f.jobs.jobs.length;
  }), /Every Marketplace PR check must have succeeded/);
  await assert.rejects(check(f => { f.jobs.jobs.find(job => job.name === name).conclusion = 'skipped'; }),
    /Every Marketplace PR check must have succeeded/);
});

test('reject additional files, extra commits and a branch name that does not match the catalog blob', async t => {
  const {check, remote, git} = await proposal(t);
  await assert.rejects(check(f => f.pr.head.ref = f.run.head_branch = 'automation/plugin-releases-' + commit), /catalog-only/);
  await writeFile(join(remote, 'other.txt'), 'extra file');
  git('add', '--', 'other.txt');
  for (const flags of [['--amend'], ['--allow-empty']]) {
    git('commit', '-qm', 'Additional changes', ...flags);
    const head = git('rev-parse', 'HEAD');
    await assert.rejects(check(f => {
      f.pr.head.sha = f.run.head_sha = head;
      for (const job of f.jobs.jobs) job.head_sha = head;
    }), /catalog-only/);
  }
});

test('leave a release that changes what its package installs, or whose current pin moved, for a human', async t => {
  const {check, state} = await proposal(t);
  const released = fields => pkg => { if (pkg.version === '4.3.0') Object.assign(pkg, fields); };
  for (const field of ['dependencies', 'optionalDependencies', 'peerDependencies', 'peerDependenciesMeta', 'bundleDependencies',
    'bundledDependencies', 'overrides', 'resolutions', 'patchedDependencies', 'workspaces', 'catalog', 'catalogs']) {
    await assert.rejects(check(undefined, released({[field]: {leftpad: '1.0.0'}})),
      /observability: Release changes what its package installs/, field);
  }
  const bumped = pkg => { pkg.dependencies = {leftpad: pkg.version === '4.3.0' ? '1.0.1' : '1.0.0'}; };
  await assert.rejects(check(undefined, bumped), /observability: Release changes what its package installs/);
  const reordered = pkg => { pkg.dependencies = pkg.version === '4.3.0' ? {b: '1.0.0', a: '2.0.0'} : {a: '2.0.0', b: '1.0.0'}; };
  assert.deepEqual(await check(undefined, reordered), {number: 12, head: state.pr.head.sha});
  const moved = path => path.endsWith('/omp-observability/git/ref/tags/v4.2.0')
    ? Response.json({ref: 'refs/tags/v4.2.0', object: {type: 'commit', sha: candidate}}) : undefined;
  await assert.rejects(check(undefined, undefined, moved), /observability: Release tag does not match the pinned commit/);
});

test('refuse a proposal that carries a held release', async t => {
  const {check} = await proposal(t, ['observability@4.3.0']);
  await assert.rejects(check(), /observability: 4\.3\.0 is held in release-holds\.json/);
  const missing = await proposal(t, null);
  await assert.rejects(missing.check(), /Command failed/);
});

test('holds accept only unique name@X.Y.Z entries for listed plugins, and a catalog cannot pin a held release', () => {
  assert.deepEqual([...parseHolds('["omniroute@4.3.0", "omniroute@4.4.0"]')], ['omniroute@4.3.0', 'omniroute@4.4.0']);
  for (const text of ['', '{}', '[4]', '["omniroute"]', '["omniroute@4.3"]', '["omniroute@v4.3.0"]', '["@4.3.0"]',
    '["omniroute@4.3.0 "]', '["omniroute@4.3.0@x"]', '["omniroute@4.3.0","omniroute@4.3.0"]',
    JSON.stringify(Array.from({length: 101}, (_, patch) => 'omniroute@1.0.' + patch))]) {
    assert.throws(() => parseHolds(text), /release-holds\.json/, text);
  }
  rejectHeld(catalog(), parseHolds('["omniroute@4.3.0"]'));
  assert.throws(() => rejectHeld(catalog(), parseHolds('["omniroute@4.2.0"]')), /omniroute: 4\.2\.0 is held in release-holds\.json/);
  assert.throws(() => rejectHeld(catalog(), parseHolds('["OmniRoute@4.3.0"]')), /release-holds\.json names a plugin that is not listed/);
});

test('update check skips held releases and does not wait for a held announcement', async t => {
  const {dir, file, original} = await localCatalog(t);
  const holds = join(dir, 'release-holds.json');
  const run = async (held, extra) => {
    await writeFile(file, original);
    await writeFile(holds, JSON.stringify(held));
    const logs = [];
    const api = github({releases: [release('v4.2.0'), release('v4.3.0'), release('v4.4.0')]});
    await runUpdateCheck({file, holds, ...api, write: true, log: line => logs.push(line), wait: assert.fail, ...extra});
    return logs;
  };
  assert.deepEqual(await run(['omniroute@4.4.0']), ['omniroute: 4.2.0 -> 4.3.0']);
  assert.equal(JSON.parse(await readFile(file, 'utf8')).plugins[0].version, '4.3.0');
  const both = ['omniroute@4.3.0', 'omniroute@4.4.0'];
  assert.deepEqual(await run(both), ['No stable release updates.']);
  assert.deepEqual(await run(both, {event: notify('omp-omniroute', 'v4.4.0')}), ['No stable release updates.']);
  assert.equal(await readFile(file, 'utf8'), original);
  const pair = await localCatalog(t, listings());
  await writeFile(holds, '["observability@4.3.0"]');
  await runUpdateCheck({file: pair.file, holds, ...github({releases: [release('v4.2.0'), release('v4.3.0')]}),
    write: true, log() {}, wait: assert.fail});
  assert.deepEqual(JSON.parse(await readFile(pair.file, 'utf8')).plugins.map(item => item.version), ['4.3.0', '4.2.0']);
  await assert.rejects(run(['omniroute@4.4']), /release-holds\.json/);
});

const notify = (repo = 'omp-observability', tag = 'v4.3.0') => ({
  action: 'omp-plugin-released', client_payload: {repository: owner + '/' + repo, tag},
});

test('either publisher can trigger a full verified scan without supplying a pin', async t => {
  for (const repo of ['omp-omniroute', 'omp-observability']) {
    const {file} = await localCatalog(t, listings());
    const event = notify(repo);
    event.client_payload.sha = '0'.repeat(40);
    const api = github({releases: [release('v4.2.0'), release('v4.3.0')]});
    await runUpdateCheck({file, ...api, event, write: true, log() {}, wait: assert.fail});
    const result = JSON.parse(await readFile(file, 'utf8'));
    for (const plugin of result.plugins) {
      assert.equal(plugin.version, '4.3.0');
      assert.equal(plugin.source.sha, candidate);
    }
    const logs = [];
    await runUpdateCheck({file, ...api, event, write: true, log: line => logs.push(line), wait: assert.fail});
    assert.deepEqual(logs, ['No stable release updates.']);
  }
});

test('wait for a newly published release to appear on GitHub before proposing the catalog', async t => {
  const {file, original} = await localCatalog(t, listings());
  let attempts = 0;
  const api = github({releases: [release('v4.2.0'), release('v4.3.0')], intercept(path) {
    if (path.endsWith('/omp-observability/releases') && !attempts++) return Response.json([release('v4.2.0')]);
  }});
  const pauses = [];
  await runUpdateCheck({file, ...api, event: notify(), write: true, log() {}, wait: async ms => {
    pauses.push(ms);
    assert.equal(await readFile(file, 'utf8'), original);
  }});
  assert.deepEqual(pauses, [5000]);
  assert.equal(JSON.parse(await readFile(file, 'utf8')).plugins[1].source.sha, candidate);
});

test('ignore a delayed older signal and fail closed on invalid, missing or unpublished releases', async t => {
  const {file, original} = await localCatalog(t, listings());
  const api = github({releases: [release('v4.2.0'), release('v4.3.0', {prerelease:true})]});
  for (const event of [null, {}, {action:'other',client_payload:notify().client_payload},
    notify('omp-unknown'), notify('omp-observability','v4.3.0-rc.1'), notify('omp-omniroute','main'),
    notify('omp-omniroute','v4.3.0/other'), notify('omp-observability',false)]) {
    await assert.rejects(runUpdateCheck({file, ...api, event, write:true, wait:assert.fail}), /stable release notification/);
  }
  assert.equal(api.requests.length, 0);
  await runUpdateCheck({file, ...api, event:notify('omp-omniroute','v4.1.0'), write:true, wait:assert.fail,log() {}});
  const pauses = [];
  await assert.rejects(runUpdateCheck({file, ...api, event:notify(), write:true, wait:ms=>pauses.push(ms)}), /not visible/);
  assert.deepEqual(pauses,[5000,15000,30000]);
  assert.equal(await readFile(file,'utf8'),original);
});
