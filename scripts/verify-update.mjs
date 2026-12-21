import { execFileSync } from 'node:child_process';
import { appendFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';
import { CatalogError, compareVersions, errorMessage, githubClient, parseCatalog, validateRemoteCatalog } from './catalog.mjs';

const repo = 'Actu4l-Human/omp-marketplace';
const file = '.omp-plugin/marketplace.json';
const allowed = new Map([
  ['omniroute', 'Actu4l-Human/omp-omniroute'],
  ['observability', 'Actu4l-Human/omp-observability'],
]);
const checks = [
  'validate', 'scan',
  'Install on ubuntu-latest (OMP v19.5.1)', 'Install on ubuntu-latest (OMP latest)',
  'Install on windows-latest (OMP v19.5.1)', 'Install on windows-latest (OMP latest)',
];

function requireThat(ok, message) {
  if (!ok) throw new CatalogError(message);
}

// Rebuild the only permitted diff from the trusted base, including its metadata and ordering.
export function releasePins(before, after) {
  const expected = parseCatalog(before);
  const next = parseCatalog(after);
  let changes = 0;
  for (const [index, item] of expected.plugins.entries()) {
    const candidate = next.plugins[index];
    if (!candidate || candidate.version === item.version) continue;
    requireThat(allowed.get(item.name) === item.source.repo && compareVersions(candidate.version, item.version) > 0,
      'Only newer releases of OmniRoute and Observability can auto-merge.');
    item.version = candidate.version;
    item.source.ref = candidate.source.ref;
    item.source.sha = candidate.source.sha;
    changes++;
  }
  requireThat(changes && JSON.stringify(expected, null, 2) + '\n' === after,
    'Expected only version, tag and commit changes.');
  return next;
}

function successfulChecks(result, id, head) {
  const jobs = result?.jobs;
  return Array.isArray(jobs) && result.total_count === jobs.length
    && checks.every(name => jobs.filter(job => job.name === name).length === 1)
    && jobs.every(job => job.run_id === id && job.head_sha === head && job.status === 'completed'
      && (job.name === 'pages' ? job.conclusion === 'skipped' : job.conclusion === 'success'));
}

export async function verifyUpdate({ runId, attempt, base, botId, cwd, ...options }) {
  requireThat([runId, attempt, botId].every(n => Number.isSafeInteger(n) && n > 0)
    && /^[0-9a-f]{40}$/.test(base), 'Missing merge verification inputs.');
  const api = githubClient(options);
  const get = async path => (await api(repo, path, 'update verification')).data;
  const run = await get('/actions/runs/' + runId);
  const branch = run.head_branch;
  const head = run.head_sha;
  const bot = user => user?.login === 'actu4l-automation[bot]' && user.id === botId && user.type === 'Bot';
  requireThat(run.id === runId && run.run_attempt === attempt && run.event === 'pull_request'
    && run.path === '.github/workflows/ci.yml' && run.status === 'completed' && run.conclusion === 'success'
    && run.head_repository?.full_name === repo && bot(run.actor)
    && /^automation\/plugin-releases-[0-9a-f]{40}$/.test(branch) && /^[0-9a-f]{40}$/.test(head),
    'Expected a successful Marketplace run on the release bot branch.');
  const pulls = await get('/pulls?state=open&base=main&head=' + encodeURIComponent('Actu4l-Human:' + branch));
  if (pulls.length === 0 || pulls[0]?.draft === true) return;
  const [pr] = pulls;
  requireThat(pulls.length === 1 && Number.isSafeInteger(pr.number) && pr.number > 0 && bot(pr.user)
    && pr.state === 'open' && pr.draft === false && pr.base.repo.full_name === repo && pr.base.ref === 'main'
    && pr.base.sha === base && pr.head.repo.full_name === repo && pr.head.ref === branch && pr.head.sha === head,
    'Expected one current, same-repository App PR into main.');
  const jobs = await get('/actions/runs/' + runId + '/jobs?filter=latest&per_page=100');
  requireThat(successfulChecks(jobs, runId, head), 'Every Marketplace PR check must have succeeded on this commit.');

  // Fetch objects only. Never check out or execute the PR, consume its artifacts, or restore its caches.
  const git = (...args) => execFileSync('git', args, { cwd, encoding: 'utf8', timeout: 60000, maxBuffer: 512 * 1024 });
  git('fetch', '--quiet', '--no-tags', '--no-recurse-submodules', '--depth=2', 'origin', head);
  const blob = branch.slice(-40);
  requireThat(git('rev-parse', head + '^@').trim() === base
    && git('diff', '--name-only', '-z', base, head) === file + '\0'
    && git('ls-tree', head, '--', file) === '100644 blob ' + blob + '\t' + file + '\n',
    'Expected one catalog-only commit based on main with the proposed file hash.');
  const next = releasePins(git('show', base + ':' + file), git('show', head + ':' + file));
  await validateRemoteCatalog(next, options);
  return { number: pr.number, head };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const result = await verifyUpdate({
      runId: Number(process.env.RUN_ID), attempt: Number(process.env.ATTEMPT),
      base: process.env.GITHUB_SHA, botId: Number(process.env.BOT_ID),
    });
    if (result) {
      await appendFile(process.env.GITHUB_OUTPUT, 'number=' + result.number + '\nhead=' + result.head + '\n');
      console.log('Verified release updates on PR #' + result.number + ' at ' + result.head);
    } else console.log('No open, ready release PR.');
  } catch (error) {
    console.error(errorMessage(error));
    process.exitCode = 1;
  }
}
