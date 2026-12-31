# canvas-suite

Install the canvas plugins for Claude Code from one place. In each canvas, you and the AI work on the same file at
the same time: you in the browser, the AI through Claude Code. The files stay in your project.

| Plugin                                                        | What you make with it                                    |
| ------------------------------------------------------------- | -------------------------------------------------------- |
| [doc-canvas](https://github.com/ryantsullivan/doc-canvas)     | Documents, kept as Markdown, with export to Word and PDF |
| [sheet-canvas](https://github.com/ryantsullivan/sheet-canvas) | Spreadsheets and dashboards, with export to Excel        |

## Install

Add the marketplace once, then install the plugins you want:

```sh
claude plugin marketplace add ryantsullivan/canvas-suite
claude plugin install doc-canvas@canvas-suite
claude plugin install sheet-canvas@canvas-suite
```

Then start Claude Code in your project, or restart it. Type `/mcp` there to check that the plugins are connected.

You need [Claude Code](https://code.claude.com/docs/en/overview), git and a browser, on Windows or Linux with a
64-bit Intel or AMD processor. doc-canvas also needs Node 20.19 or later.

### Update

```sh
claude plugin marketplace update canvas-suite
claude plugin update doc-canvas@canvas-suite
claude plugin update sheet-canvas@canvas-suite
```

Restart Claude Code afterwards. To have the plugins update by themselves, type `/plugin` in Claude Code, open
**Marketplaces**, choose canvas-suite and turn on auto-update.

### If you installed one before

A plugin that you installed from its own repository does not move over by itself, and with the old and the new copy
both installed, both are on. Close Claude Code, remove the old copy first, then install the plugin as above. The files
in your project stay as they are.

- **sheet-canvas**: remove its own marketplace, which also uninstalls the plugin that came from it.

  ```sh
  claude plugin marketplace remove sheet-canvas
  ```

- **doc-canvas**: delete the folder `.claude/skills/doc-canvas` in your home folder, where you cloned it.

## Good to know

- **There is no version for macOS or Arm yet.**
- **On Windows, use Claude Code 2.1.296 or newer.** `claude update` gets it.
- **Each plugin has its own repository**, with its guide, its source and its issues. This one holds only the list.

## When something is wrong

**A plugin does not install.** Run `claude plugin marketplace update canvas-suite` and try again. The plugins come from
GitHub, so `https://github.com` has to be reachable.

**A plugin is there twice.** The copy from before is still installed. See
[If you installed one before](#if-you-installed-one-before).

**Anything in a canvas.** The README of each plugin has a section with the same name as this one.

## Develop

`.claude-plugin/marketplace.json` lists the plugins. Each entry points to the `release` branch of the plugin's own
repository, where that repository publishes its finished plugin. A new release needs no change here: people get it
when the `version` in the plugin's `plugin.json` goes up.

To add a plugin, once its repository is public and has a `release` branch with the finished plugin:

1. Add an entry to `.claude-plugin/marketplace.json`. Copy one that is there, and leave out `version`, which belongs
   only in the plugin.
2. Add the plugin to the table above, and to the commands under Install and Update.
3. Run `node scripts/check.mjs`, and open a pull request.

Never rename or remove an entry without a line for it in `renames`, or it breaks for everyone who has the plugin. The
[Claude Code documentation](https://code.claude.com/docs/en/plugins/host-marketplace#rename-or-remove-a-plugin)
explains how.

`node scripts/check.mjs` installs every listed plugin with Claude Code in an empty home folder, starts a session, and
checks that the plugin's server connects and its hooks run. It needs no account. The same check runs on Linux and
Windows for each change here and once a week.

The page at https://ryantsullivan.github.io/canvas-suite/ is built from this README, `site/site.json` and the site of each
canvas, by `plugin/suite.mjs` in canvas-design-system. It is built again when this repository changes, and once a day. It takes
the sections Install, Good to know and When something is wrong by their names, so keep those. `soon` in `site/site.json`
says what is coming.

Once a day, `scripts/in-step.mjs` compares what should agree, and an issue here called "Something is behind" says what
does not. It closes by itself once all is well. Each thing first gets some time to follow:

| What is compared                                                                         | Time to follow |
| ---------------------------------------------------------------------------------------- | -------------- |
| What people can notice on main of a canvas, and its newest release                       | 3 days         |
| A released canvas, and this list                                                         | 1 day          |
| The README of a canvas, and its documentation site                                       | 3 hours        |
| The page of the suite, which is built every day                                          | 2 days         |
| The shared code of canvas-design-system, and the copy in each canvas and what runs here | 7 days         |

It also says when the last try of installing every plugin failed, or a site does not open. A canvas that is not in the
marketplace yet has to be in `CANVASES` in that script. GitHub stops daily runs in a repository without any commit for
60 days, and sends a message before it does.

## License

MIT, see [LICENSE](LICENSE). Each plugin has its own license in its repository.
