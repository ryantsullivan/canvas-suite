// @ts-check
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { whatIsBehind } from './in-step.mjs';
import { tell } from './tell.mjs';

const folder = mkdtempSync(join(tmpdir(), 'in step '));
after(() => rmSync(folder, { recursive: true, force: true }));
const DAY = 24 * 3600_000;
const start = Date.parse('2030-01-01T00:00:00Z');

/** @param {string} repo @param {number} day @param {string[]} args */
const git = (repo, day, ...args) => {
  const date = new Date(start + day * DAY).toISOString();
  const who = ['-c', 'user.name=Test', '-c', 'user.email=test@canvas.example'];
  const env = { ...process.env, GIT_COMMITTER_DATE: date, GIT_AUTHOR_DATE: date };
  return execFileSync('git', [...who, ...args], { cwd: join(folder, repo), env, encoding: 'utf8' }).trim();
};
/** A commit on main as a clone sees it. @param {string} repo @param {number} day @param {Record<string, string>} files */
function commit(repo, day, files) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(folder, repo, path)), { recursive: true });
    writeFileSync(join(folder, repo, path), text);
  }
  git(repo, day, 'add', '-A');
  git(repo, day, 'commit', '-qm', 'A change');
  git(repo, day, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  return git(repo, day, 'rev-parse', 'HEAD');
}
/** @param {string} repo @param {number} day @param {string} version @param {string} from */
function release(repo, day, version, from) {
  // Only what the clone knows of the remote counts, so no branch stays behind.
  git(repo, day, 'checkout', '-q', '--detach');
  git(repo, day, 'checkout', '-q', '--orphan', `release-${version}`);
  writeFileSync(join(folder, repo, '.claude-plugin/plugin.json'), JSON.stringify({ version }));
  git(repo, day, 'add', '-A');
  git(repo, day, 'commit', '-qm', `Release ${version} from ${from}`);
  git(repo, day, 'update-ref', 'refs/remotes/origin/release', 'HEAD');
  git(repo, day, 'checkout', '-q', '-f', 'main');
}

test('says what is behind, and only after some time to follow', async () => {
  for (const repo of ['canvas-suite', 'canvas-design-system', 'doc-canvas', 'deck-canvas', 'sheet-canvas', 'dashboard-canvas', 'design-canvas', 'motion-canvas']) {
    mkdirSync(join(folder, repo));
    git(repo, 0, 'init', '-q', '-b', 'main');
  }
  const shared = commit('canvas-design-system', 0, { 'src/one.ts': '1' });
  const suite = commit('canvas-suite', 0, {
    '.claude-plugin/marketplace.json': JSON.stringify({ plugins: [{ name: 'doc-canvas' }] }),
    '.github/workflows/names.yml': `ref: ${shared}\n`,
  });
  const copy = { 'vendor/canvas-design/VENDORED.json': JSON.stringify({ commit: shared }) };
  const doc = commit('doc-canvas', 0, {
    ...copy,
    '.claude-plugin/plugin.json': '{"version":"0.1.0"}',
    'README.md': 'One',
    'site/site.json': '{}',
  });
  release('doc-canvas', 0, '0.1.1', doc);
  for (const repo of ['deck-canvas', 'sheet-canvas', 'dashboard-canvas', 'design-canvas', 'motion-canvas']) commit(repo, 0, { ...copy, '.claude-plugin/plugin.json': '{}' });

  /** @type {Record<string, { sha: string, day: number }>} */
  const sites = { 'doc-canvas': { sha: doc, day: 0 }, 'canvas-suite': { sha: suite, day: 0 } };
  let [install, code] = ['success', 200];
  /** @param {number} day */
  const at = async (day) => {
    sites['canvas-suite'] = { sha: suite, day };
    const found = await whatIsBehind({
      folder,
      now: start + day * DAY,
      status: async () => code,
      api: async (path) => {
        const repo = path.split('/')[2] ?? '';
        if (path.includes('/runs')) return { workflow_runs: [{ conclusion: 'cancelled' }, { conclusion: install, html_url: 'https://runs.example/1' }] };
        const site = sites[repo];
        if (path.includes('/statuses')) return [{ state: path.includes('/2/') ? 'failure' : 'inactive' }, ...(path.includes('/2/') ? [] : [{ state: 'success' }])];
        const created_at = new Date(start + (site?.day ?? 0) * DAY).toISOString();
        // The newest one failed.
        return site ? [{ id: 2, sha: 'f'.repeat(40), created_at }, { id: 1, sha: site.sha, created_at }] : [];
      },
      readme: {
        noticeable: (path) => !/(^|\/)(docs|plugin)\/|README/.test(path),
        releasedFrom: (message) => / from (\w+)/.exec(message)?.[1],
      },
    });
    return found.map(({ key }) => key);
  };

  assert.deepEqual(await at(1), []);

  commit('doc-canvas', 1, { 'docs/PLAN.md': 'Later' });
  assert.deepEqual(await at(20), []);

  const second = commit('doc-canvas', 20, { 'README.md': 'Two', 'src/page.ts': '2' });
  assert.deepEqual(await at(20.1), []);
  assert.deepEqual(await at(20.5), ['doc-canvas/site']);
  sites['doc-canvas'] = { sha: second, day: 20 };
  assert.deepEqual(await at(22), []);
  assert.deepEqual(await at(24), ['doc-canvas/release']);
  release('doc-canvas', 24, '0.1.2', second);
  assert.deepEqual(await at(30), []);

  commit('canvas-design-system', 30, { 'docs/PLUGIN.md': 'More' });
  commit('canvas-design-system', 31, { 'src/one.ts': '2' });
  commit('canvas-design-system', 32, { 'plugin/names.mjs': '2' });
  assert.deepEqual(await at(37), []);
  const behind = ['doc-canvas/shared', 'deck-canvas/shared', 'sheet-canvas/shared', 'dashboard-canvas/shared', 'design-canvas/shared', 'motion-canvas/shared'];
  assert.deepEqual(await at(38.5), behind);
  assert.deepEqual(await at(39.5), [...behind, 'canvas-suite/names.yml']);

  release('deck-canvas', 30, '0.1.1', 'e'.repeat(40));
  commit('motion-canvas', 30, { 'site/site.json': '{}' });
  [install, code] = ['failure', 404];
  const all = await at(32);
  assert.deepEqual(all, [
    ...['doc-canvas/address', 'deck-canvas/listing', 'deck-canvas/release', 'motion-canvas/site'],
    ...['canvas-suite/address', 'canvas-suite/install'],
  ]);
});

test('keeps one issue, and speaks up only for something new', async () => {
  /** @type {any[]} */
  let issues = [{ number: 1, title: 'Something else', body: '' }];
  /** @type {string[]} */
  let calls = [];
  /** @param {string} method @param {string} path @param {any} [body] */
  const api = async (method, path, body) => {
    if (method === 'GET') return issues.filter(({ state }) => state !== 'closed');
    calls.push(`${method} ${path}`);
    if (path === 'issues') issues.push({ number: 2, ...body });
    else if (method === 'PATCH') Object.assign(issues[1], body);
    else calls.push(body.body);
  };
  const [one, two] = [
    { key: 'doc-canvas/site', text: 'The site.' },
    { key: 'doc-canvas/release', text: 'The release.' },
  ];
  /** @param {{ key: string, text: string }[]} behind */
  const run = async (behind) => {
    calls = [];
    return tell(behind, api, 'owner');
  };
  assert.equal(await run([]), 'nothing to say');
  assert.equal(await run([one]), 'opened');
  assert.deepEqual(issues[1].assignees, ['owner']);
  assert.equal(await run([one]), 'kept');
  assert.deepEqual(calls, []);
  assert.equal(await run([one, two]), 'added to');
  assert.deepEqual(calls, ['POST issues/2/comments', 'Also behind now:\n\n- The release.', 'PATCH issues/2']);
  assert.equal(await run([two]), 'kept');
  assert.deepEqual(calls, ['PATCH issues/2']);
  assert.equal(await run([]), 'closed');
  assert.equal(await run([]), 'nothing to say');
  assert.equal(await run([one]), 'opened');
});
