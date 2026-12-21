import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { parseCatalog, validateRemoteCatalog } from '../scripts/catalog.mjs';
import { runUpdateCheck } from '../scripts/check-updates.mjs';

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
    description: 'An extension for Oh My Pi', author: { name: owner },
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
        omp: { extensions: ['./src/index.ts'] },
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
