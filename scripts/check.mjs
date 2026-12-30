#!/usr/bin/env node
// @ts-check
/**
 * Installs every plugin of the marketplace the way a person does, and checks that each one works.
 *
 *   node scripts/check.mjs                              the list in this folder
 *   node scripts/check.mjs ryantsullivan/canvas-suite   the published list
 *
 * It uses the Claude Code that npm has installed for everyone (`npm install --global @anthropic-ai/claude-code`), or
 * the program that CLAUDE_PROGRAM names. The home folder is empty and thrown away. It needs no account and asks no
 * model: a session ends as soon as it would ask one.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const windows = process.platform === 'win32';
const repo = resolve(import.meta.dirname, '..');
const market = process.argv[2] ?? repo;

/** @param {string} file */
const json = (file) => JSON.parse(readFileSync(file, 'utf8'));
/** @param {unknown} ok @param {string} what @param {string} [why] */
function expect(ok, what, why = '') {
  if (!ok) throw new Error(`Not true: ${what}. ${why}`);
  console.log(`✓ ${what}`);
}

const catalog = json(join(repo, '.claude-plugin/marketplace.json'));
const readme = readFileSync(join(repo, 'README.md'), 'utf8');

/** The program itself: what npm puts on the PATH on Windows is a script, which cannot be started without a shell. */
function claudeProgram() {
  if (process.env.CLAUDE_PROGRAM) return process.env.CLAUDE_PROGRAM;
  const root = execFileSync('npm root --global', { shell: true, encoding: 'utf8' }).trim();
  return join(root, '@anthropic-ai/claude-code/bin/claude.exe');
}
const program = claudeProgram();

// With a space, as in the home folders of many people.
const lab = mkdtempSync(join(tmpdir(), 'canvas suite '));
const home = join(lab, 'home');
const project = join(lab, 'project');

// Nothing that signs in or leads to another home.
const env = {
  ...Object.fromEntries(Object.entries(process.env).filter(([name]) => !/^(claude|anthropic|xdg_|home$)/i.test(name))),
  HOME: home,
  USERPROFILE: home,
  CLAUDE_CONFIG_DIR: join(home, '.claude'),
  ...(windows && { LOCALAPPDATA: join(home, 'state') }),
};

/** @param {string[]} args @param {NodeJS.ProcessEnv} [more] */
const start = (args, more) =>
  spawnSync(program, args, {
    cwd: project,
    env: { ...env, ...more },
    encoding: 'utf8',
    input: '',
    timeout: 300_000,
    maxBuffer: 64 * 1024 * 1024,
  });

/** @param {string[]} args */
function plugin(...args) {
  const done = start(['plugin', ...args]);
  if (done.error || done.status !== 0) {
    const why = done.error ?? `${done.stdout}${done.stderr}`;
    throw new Error(`claude plugin ${args.join(' ')}: ${why}`);
  }
  return done.stdout;
}

/** The version that a plugin's repository has published. @param {{ url: string, ref: string }} source */
function published({ url, ref }) {
  const folder = mkdtempSync(join(lab, 'published-'));
  const git = (/** @type {string[]} */ ...args) => execFileSync('git', args, { cwd: folder, encoding: 'utf8' });
  git('clone', '--quiet', '--depth=1', '--no-checkout', '--filter=blob:none', `--branch=${ref}`, url, '.');
  return JSON.parse(git('show', 'HEAD:.claude-plugin/plugin.json')).version;
}

try {
  for (const folder of [home, project]) mkdirSync(folder);

  for (const { name, source, version } of catalog.plugins) {
    const right = source.source === 'url' && source.url.startsWith('https://') && source.ref === 'release';
    expect(right, `${name} comes from a release branch over https`);
    expect(version === undefined, `the list leaves the version to ${name}`);
    const commands = [`install ${name}@canvas-suite`, `update ${name}@canvas-suite`, `| [${name}](`];
    const missing = commands.filter((words) => !readme.includes(words));
    expect(missing.length === 0, `the README has ${name}`, `Missing: ${missing.join('; ')}`);
  }

  console.log(start(['--version']).stdout.trim());
  plugin('validate', '--strict', repo);
  plugin('marketplace', 'add', market);
  for (const { name } of catalog.plugins) plugin('install', `${name}@${catalog.name}`);

  /** @type {{ id: string, installPath: string }[]} */
  const installed = JSON.parse(plugin('list', '--json'));
  /** @type {{ name: string, server: string }[]} */
  const wanted = [];
  for (const { name, source } of catalog.plugins) {
    const root = installed.find(({ id }) => id === `${name}@${catalog.name}`)?.installPath ?? '';
    expect(root && existsSync(root), `${name} is installed`);
    const { version } = json(join(root, '.claude-plugin/plugin.json'));
    const newest = published(source);
    expect(version === newest, `${name} is at ${newest}, its newest release`, `It is at ${version}.`);
    for (const key of Object.keys(json(join(root, '.mcp.json')).mcpServers)) {
      wanted.push({ name, server: `plugin:${name}:${key}` });
    }
  }

  const said = start(['-p', 'hello', '--output-format', 'stream-json', '--verbose', '--include-hook-events'], {
    ANTHROPIC_API_KEY: 'none',
    // Nothing listens there.
    ANTHROPIC_BASE_URL: 'http://127.0.0.1:9',
    CLAUDE_CODE_MAX_RETRIES: '0',
  });
  const events = said.stdout.split('\n').flatMap((line) => (line.startsWith('{') ? [JSON.parse(line)] : []));
  /** @type {{ name: string, status: string }[]} */
  const servers = events.find((event) => event.subtype === 'init')?.mcp_servers ?? [];
  for (const { name, server } of wanted) {
    const status = servers.find((one) => one.name === server)?.status ?? 'not listed';
    expect(status === 'connected', `Claude Code connects to ${name}`, `${server}: ${status}. ${said.stderr}`);
  }
  const hooks = events.filter((event) => event.subtype === 'hook_response' && event.hook_event === 'SessionStart');
  const failed = hooks.filter((hook) => hook.outcome !== 'success');
  expect(hooks.length > 0 && failed.length === 0, 'the hooks run at the start of a session', JSON.stringify(failed));
} finally {
  // Windows keeps a program that has just ended for a moment.
  try {
    rmSync(lab, { recursive: true, force: true, maxRetries: 20, retryDelay: 200 });
  } catch {
    console.error(`Could not remove ${lab}.`);
  }
}
