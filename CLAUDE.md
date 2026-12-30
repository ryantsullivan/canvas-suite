# canvas-suite

The marketplace that lists the canvas plugins for Claude Code. It holds a list and a check, and no plugin.

- `README.md`, under "Develop", says how a plugin is added.
- A plugin gets an entry only when its repository is public and has a `release` branch.
- Run `node scripts/check.mjs` before pushing. Merge only when the check has passed on Linux and Windows.
- Write in plain, calm sentences, in sentence case, with no exclamation marks. The AI is called "AI"; "Claude Code"
  is the app.
- Name no company, client or work environment anywhere, commit messages and pull requests included.
