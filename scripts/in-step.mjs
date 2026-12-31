#!/usr/bin/env node
// @ts-check
/**
 * Says what is behind among the canvas plugins: a release, a documentation site, this marketplace and its page, or
 * the copy of canvas-design-system that a canvas has.
 *
 *   node scripts/in-step.mjs <folder> <canvas-design-system>
 *
 * It clones what it compares into the folder. The second is a checkout whose `plugin/readme.mjs` says which files
 * matter to a person. It prints what is behind, and in a workflow gives it to the next job as `behind`. Nothing is
 * changed anywhere. GITHUB_TOKEN is only for more questions to GitHub in an hour.
 *
 * Each thing has some time to follow by itself (GRACE), so what is on its way is not called behind.
 */
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const OWNER = 'ryantsullivan';
const SUITE = 'canvas-suite';
const DESIGN = 'canvas-design-system';
/** Also those that are not released yet. One that marketplace.json lists is looked at anyway. */
const CANVASES = ['doc-canvas', 'deck-canvas', 'sheet-canvas', 'dashboard-canvas', 'design-canvas', 'motion-canvas'];
const HOUR = 3600_000;
const DAY = 24 * HOUR;
export const GRACE = { release: 3 * DAY, listing: DAY, site: 3 * HOUR, suiteSite: 2 * DAY, shared: 7 * DAY };

/** What the documentation site of a canvas is made from. @param {string} path */
const inSite = (path) => /^(README\.md|LICENSE|site\/.*|assets\/.*|\.github\/workflows\/site\.yml)$/.test(path);
/** What makes the sites, in canvas-design-system. @param {string} path */
const buildsSite = (path) => /^(plugin\/site|\.github\/workflows\/site\.yml$)/.test(path);
/** What this repository runs from canvas-design-system, by the workflow that says at which commit. */
const PINS = [
  { file: 'site.yml', what: 'the page of the suite', uses: (/** @type {string} */ path) => /^plugin\/(site|suite)/.test(path) },
  { file: 'names.yml', what: 'the names check', uses: (/** @type {string} */ path) => path === 'plugin/names.mjs' },
  { file: 'in-step.yml', what: 'this check', uses: (/** @type {string} */ path) => path === 'plugin/readme.mjs' },
];

/**
 * @typedef {{ key: string, text: string }} Behind `key` stays the same for as long as the same thing is behind
 * @typedef {object} World
 * @property {string} folder with a clone of every repository, by its name
 * @property {number} now
 * @property {(path: string) => Promise<any>} api asks GitHub
 * @property {(url: string) => Promise<number>} status of a page
 * @property {{ noticeable: (path: string) => boolean, releasedFrom: (message: string) => string | undefined }} readme
 */

/** @param {World} world @returns {Promise<Behind[]>} */
export async function whatIsBehind({ folder, now, api, status, readme }) {
  /** @type {Behind[]} */
  const behind = [];
  /** @param {string} key @param {string} text */
  const say = (key, text) => behind.push({ key, text });

  /** @param {string} repo @param {string[]} args */
  const git = (repo, ...args) =>
    execFileSync('git', ['-c', 'core.quotePath=false', ...args], {
      cwd: join(folder, repo),
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    }).trim();
  /** Whether git can say so. @param {string} repo @param {string[]} args */
  const can = (repo, ...args) => {
    try {
      git(repo, ...args);
      return true;
    } catch {
      return false;
    }
  };
  /** A file on main, or nothing when it is not there. @param {string} repo @param {string} path */
  const read = (repo, path) =>
    git(repo, 'ls-tree', 'origin/main', '--', path) ? git(repo, 'show', `origin/main:${path}`) : undefined;
  /** @param {string} repo @param {string | undefined} commit */
  const onMain = (repo, commit) => Boolean(commit) && can(repo, 'merge-base', '--is-ancestor', String(commit), 'origin/main');
  /**
   * The commits on main after this one that change a file which matters, oldest first.
   * @param {string} repo @param {string} from @param {(path: string) => boolean} matters
   */
  const since = (repo, from, matters) =>
    git(repo, 'log', '--reverse', '--first-parent', '--diff-merges=first-parent', '--no-renames', '--name-only', '--format=%x00%ct', `${from}..origin/main`)
      .split('\0')
      .slice(1)
      .map((entry) => entry.trim().split('\n').filter(Boolean))
      .map(([time, ...files]) => ({ time: Number(time) * 1000, files: files.filter(matters) }))
      .filter(({ files }) => files.length > 0);
  /** @param {{ time: number }[]} commits @param {number} grace */
  const late = ([oldest], grace) => oldest !== undefined && now - oldest.time > grace;

  /** @param {string} repo @param {string} from */
  const changes = (repo, from) => `https://github.com/${OWNER}/${repo}/compare/${from.slice(0, 12)}...main`;
  /** @param {{ time: number }[]} commits */
  const many = (commits) => (commits.length === 1 ? '1 change' : `${commits.length} changes`);
  /** @param {number} time */
  const day = (time) => new Date(time).toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

  /** The newest publishing of a repository's site that worked. @param {string} repo */
  const published = async (repo) => {
    const all = await api(`repos/${OWNER}/${repo}/deployments?environment=github-pages&per_page=20`);
    for (const { id, sha, created_at } of all) {
      const states = await api(`repos/${OWNER}/${repo}/deployments/${id}/statuses?per_page=100`);
      // The one before a newer one is called inactive, and had worked too.
      if (states.some((/** @type {{ state: string }} */ { state }) => state === 'success')) {
        return { sha, time: Date.parse(created_at) };
      }
    }
    return undefined;
  };
  /** @param {string} repo */
  const answers = async (repo) => {
    const url = `https://${OWNER}.github.io/${repo}/`;
    const code = await status(url);
    if (code !== 200) say(`${repo}/address`, `**${repo}**: its site does not open. ${url} answers ${code}.`);
  };

  /** @type {string[]} */
  const listed = JSON.parse(read(SUITE, '.claude-plugin/marketplace.json') ?? '').plugins.map(
    (/** @type {{ name: string }} */ { name }) => name,
  );

  for (const name of new Set([...CANVASES, ...listed])) {
    // The release, and whether people can install it.
    const isListed = listed.includes(name);
    if (!can(name, 'rev-parse', '--verify', '-q', 'origin/release')) {
      if (isListed) say(`${name}/release`, `**${name}**: the marketplace lists it, but it has no \`release\` branch.`);
    } else {
      const from = readme.releasedFrom(git(name, 'log', '-1', '--format=%B', 'origin/release'));
      const { version } = JSON.parse(git(name, 'show', 'origin/release:.claude-plugin/plugin.json'));
      const at = Number(git(name, 'log', '-1', '--format=%ct', 'origin/release')) * 1000;
      if (!isListed && now - at > GRACE.listing) {
        say(`${name}/listing`, `**${name}**: ${version} is released, but the marketplace does not list it. The README here says how to add it.`);
      }
      if (!from || !onMain(name, from)) {
        say(`${name}/release`, `**${name}**: release ${version} does not name a commit on main, so nobody can say what it lacks.`);
      } else {
        const waiting = since(name, from, (path) => path === 'README.md' || readme.noticeable(path));
        if (late(waiting, GRACE.release)) {
          const ahead = waiting.some(({ files }) => files.includes('README.md'));
          const site = ahead ? ' Its site may already describe them.' : '';
          say(
            `${name}/release`,
            `**${name}**: [${many(waiting)}](${changes(name, from)}) on main, the first from ${day(waiting[0]?.time ?? 0)}, are not in release ${version}.${site}`,
          );
        }
      }
    }

    // Its documentation site.
    if (read(name, 'site/site.json') === undefined) {
      if (isListed) say(`${name}/site`, `**${name}**: it is released, but has no documentation site.`);
    } else {
      const live = await published(name);
      if (!live) {
        const [added] = git(name, 'log', '--reverse', '--first-parent', '--diff-merges=first-parent', '--format=%ct', 'origin/main', '--', 'site/site.json').split('\n');
        if (now - Number(added) * 1000 > GRACE.listing) {
          say(
            `${name}/site`,
            `**${name}**: its documentation site has never been published. In its settings, Pages needs "GitHub Actions" as the source, and then the workflow "Documentation site" has to run on main.`,
          );
        }
      } else {
        const missing = onMain(name, live.sha) ? since(name, live.sha, inSite) : [{ time: live.time }];
        if (late(missing, GRACE.site)) {
          say(
            `${name}/site`,
            `**${name}**: its site was last published on ${day(live.time)} and lacks [what changed since](${changes(name, live.sha)}). See why the workflow "Documentation site" did not publish.`,
          );
        }
        await answers(name);
      }
      const pin = /\bbuilder: ([0-9a-f]{40})\b/.exec(read(name, '.github/workflows/site.yml') ?? '')?.[1];
      if (pin) older(name, `${name}/builder`, `**${name}**: its site is built`, pin, buildsSite);
    }

    // Its copy of the shared code. What only builds sites comes with the commit above instead.
    const copy = JSON.parse(read(name, 'vendor/canvas-design/VENDORED.json') ?? '{}').commit;
    const matters = (/** @type {string} */ path) =>
      readme.noticeable(`vendor/canvas-design/${path}`) || /^plugin\/(?!site|suite)/.test(path);
    if (copy) older(name, `${name}/shared`, `**${name}**: its copy of ${DESIGN} is`, copy, matters);
  }

  // This marketplace: its page, its weekly try of every plugin, and what it runs from canvas-design-system.
  const page = await published(SUITE);
  if (!page) say(`${SUITE}/site`, `**${SUITE}**: its page has never been published.`);
  else {
    // It is built again every day, since it shows words and pictures of every canvas.
    if (now - page.time > GRACE.suiteSite) {
      say(`${SUITE}/site`, `**${SUITE}**: its page was last published on ${day(page.time)}, and should be every day. See the workflow "Suite site".`);
    }
    await answers(SUITE);
  }
  const { workflow_runs: runs } = await api(
    `repos/${OWNER}/${SUITE}/actions/workflows/check.yml/runs?branch=main&status=completed&per_page=10`,
  );
  /** @type {{ conclusion: string, html_url: string } | undefined} */
  const last = runs.find((/** @type {{ conclusion: string }} */ { conclusion }) => conclusion !== 'cancelled');
  if (last && last.conclusion !== 'success') {
    say(`${SUITE}/install`, `**${SUITE}**: the last try of installing every plugin [failed](${last.html_url}).`);
  }
  for (const { file, what, uses } of PINS) {
    const pin = /\bref: ([0-9a-f]{40})\b/.exec(read(SUITE, `.github/workflows/${file}`) ?? '')?.[1];
    if (pin) older(SUITE, `${SUITE}/${file}`, `**${SUITE}**: ${what} runs`, pin, uses);
  }
  return behind;

  /**
   * Whether something still uses an old commit of canvas-design-system.
   * @param {string} name @param {string} key @param {string} start of the sentence
   * @param {string} commit @param {(path: string) => boolean} matters
   */
  function older(name, key, start, commit, matters) {
    if (!onMain(DESIGN, commit)) {
      say(key, `${start} from ${commit.slice(0, 12)}, which is not on main of ${DESIGN}.`);
      return;
    }
    const missing = since(DESIGN, commit, matters);
    if (!late(missing, GRACE.shared)) return;
    const from = `[${many(missing)}](${changes(DESIGN, commit)})`;
    say(key, `${start} from ${commit.slice(0, 12)} and lacks ${from}, the first from ${day(missing[0]?.time ?? 0)}.`);
  }
}

/** @param {string} url @param {RequestInit} [how] @returns {Promise<Response>} */
async function ask(url, how) {
  for (let left = 3; ; left -= 1) {
    try {
      const answer = await fetch(url, { ...how, signal: AbortSignal.timeout(20_000) });
      if (answer.status < 500 || left === 0) return answer;
    } catch (error) {
      if (left === 0) throw new Error(`${url} does not answer`, { cause: error });
    }
    await new Promise((done) => setTimeout(done, 5000));
  }
}

if (import.meta.main) {
  const [folder, design] = process.argv.slice(2).map((path) => resolve(path));
  if (!folder || !design) throw new Error('Say a folder for the clones, and one with canvas-design-system');
  const token = process.env.GITHUB_TOKEN;
  const readme = await import(pathToFileURL(join(design, 'plugin/readme.mjs')).href);

  const plugins = JSON.parse(
    execFileSync('git', ['show', 'HEAD:.claude-plugin/marketplace.json'], { cwd: resolve(import.meta.dirname, '..'), encoding: 'utf8' }),
  ).plugins.map((/** @type {{ name: string }} */ { name }) => name);
  for (const name of new Set([SUITE, DESIGN, ...CANVASES, ...plugins])) {
    // The history with the names of its files, and a file only when it is read.
    const url = `https://github.com/${OWNER}/${name}.git`;
    execFileSync('git', ['clone', '-q', '--no-checkout', '--filter=blob:none', url, join(folder, name)], { stdio: 'inherit' });
  }

  const behind = await whatIsBehind({
    folder,
    now: Date.now(),
    readme,
    status: async (url) => (await ask(url)).status,
    api: async (path) => {
      const headers = { accept: 'application/vnd.github+json', ...(token && { authorization: `Bearer ${token}` }) };
      const answer = await ask(`https://api.github.com/${path}`, { headers });
      if (!answer.ok) throw new Error(`GitHub answers ${answer.status} for ${path}`);
      return answer.json();
    },
  });
  console.log(behind.length ? behind.map(({ text }) => `- ${text}`).join('\n') : 'Nothing is behind.');
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `behind=${JSON.stringify(behind)}\n`);
}
