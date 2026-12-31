#!/usr/bin/env node
// @ts-check
/**
 * Keeps one open issue with what is behind (in-step.mjs), and none while nothing is. Only the workflow runs it:
 *
 *   BEHIND='[{"key": "…", "text": "…"}]' node scripts/tell.mjs
 *
 * GitHub sends a message for a new issue and for a comment, not for an edit. So there is a comment only when
 * something else fell behind, and nothing is said twice.
 */
const TITLE = 'Something is behind';
const INTRO =
  'The daily check compares the releases, the documentation sites, this marketplace and the shared code. ' +
  'It keeps this list up to date, and closes the issue when nothing is behind.';

/** @typedef {{ key: string, text: string }} Behind */

/**
 * @param {Behind[]} behind
 * @param {(method: string, path: string, body?: object) => Promise<any>} api of this repository
 * @param {string} owner who gets the issue
 */
export async function tell(behind, api, owner) {
  const open = await api('GET', 'issues?state=open&creator=github-actions%5Bbot%5D&per_page=100');
  const issue = open.find((/** @type {{ title: string }} */ { title }) => title === TITLE);
  if (behind.length === 0) {
    if (issue) await api('PATCH', `issues/${issue.number}`, { state: 'closed', state_reason: 'completed' });
    return issue ? 'closed' : 'nothing to say';
  }
  const list = (/** @type {Behind[]} */ some) => some.map(({ text }) => `- ${text}`).join('\n');
  const keys = behind.map(({ key }) => key).join(' ');
  const body = `${INTRO}\n\n${list(behind)}\n\n<!-- behind: ${keys} -->`;
  if (!issue) {
    await api('POST', 'issues', { title: TITLE, body, assignees: [owner] });
    return 'opened';
  }
  const before = /<!-- behind: (.*) -->/.exec(issue.body ?? '')?.[1]?.split(' ') ?? [];
  const added = behind.filter(({ key }) => !before.includes(key));
  // First the comment: if it fails, the next run says it again.
  if (added.length > 0) await api('POST', `issues/${issue.number}/comments`, { body: `Also behind now:\n\n${list(added)}` });
  if (body !== issue.body) await api('PATCH', `issues/${issue.number}`, { body });
  return added.length > 0 ? 'added to' : 'kept';
}

if (import.meta.main) {
  const { BEHIND, GITHUB_TOKEN, GITHUB_REPOSITORY, GITHUB_REPOSITORY_OWNER } = process.env;
  if (!BEHIND || !GITHUB_TOKEN || !GITHUB_REPOSITORY || !GITHUB_REPOSITORY_OWNER) throw new Error('Only the workflow runs this');
  const done = await tell(
    JSON.parse(BEHIND),
    async (method, path, body) => {
      const answer = await fetch(`https://api.github.com/repos/${GITHUB_REPOSITORY}/${path}`, {
        method,
        headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${GITHUB_TOKEN}` },
        body: body && JSON.stringify(body),
      });
      if (!answer.ok) throw new Error(`GitHub answers ${answer.status} for ${method} ${path}: ${await answer.text()}`);
      return answer.json();
    },
    GITHUB_REPOSITORY_OWNER,
  );
  console.log(`The issue: ${done}.`);
}
