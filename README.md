# Craftar Initiatives

See the initiative of the worktree you are on, in a side panel and on a wide screen: its fronts, demands, plans, priority and backlog.

![Craftar Initiatives beside its wide screen](assets/cover.png)

**Warning**: approving this plugin gives its worker the full rights of a Node process run as you (the `trusted-worker` profile). It writes exactly two kinds of file, only on your press: a new backlog item (`backlog/<id>.md`, never overwriting anything) and the initiative's `priority.md` (replaced only when it did not change since the page showed it). It may create a missing `backlog/` folder (one folder, never recursive). It asks for no write capability, so Orca's approval screen does not show these writes. It runs one read only Orca CLI command (`worktree ps`) to find the folder of the workspace in focus and, for Open screen, the open workspace that holds the file, and two that only change what Orca shows (`plugin open` of its own panel, and of its screen over the initiative's `initiative.md`, which it never edits).

## Install

Requires Orca 1.4.314 or later. The CLI is `orca-ide` on Linux and `orca` elsewhere. Install from this repository:

```
orca-ide plugin install llima/craftar-initiatives
```

Orca asks you to approve it and lists the two capabilities it asks for; the Warning above says what that list does not show.

## Capabilities

- `workspace:read`: which workspace is in focus.
- `settings:own`: its two settings.

## Where the folder comes from

The plugin shows an initiative; it creates none. An initiative is a folder of small Markdown files in your repository, written by whoever plans the work: an agent session that coordinates others, or you, by hand. With no folder, the panel says `No initiative for this worktree.`

It is `docs/initiatives/<YYYY-MM-DD>-<slug>/` in the main checkout of the repository, or of a folder above it, and every linked worktree finds the same one. It is working state, so consider adding `docs/initiatives/` to `.gitignore`. A project added to Orca as a plain folder, not a git repository, is not supported yet.

A file starts with its keys between two `---` lines, one `key: value` a line; what follows is its text, which the screen shows. A file's name without `.md` is its id: lower case letters, digits and hyphens. The smallest whole example:

`docs/initiatives/2026-12-21-acme-billing/initiative.md`:

```markdown
---
schema: 1
kind: initiative
title: Billing for acme
date: 2026-12-21
state: open
---
Invoices that a customer can download.
```

`docs/initiatives/2026-12-21-acme-billing/fronts/1-api.md`:

```markdown
---
kind: front
title: Billing API
state: running
work: ["projects/acme-api feat/invoices"]
---
Everything on the server side.
```

`docs/initiatives/2026-12-21-acme-billing/demands/1-invoice-export.md`:

```markdown
---
kind: demand
title: Export an invoice as PDF
front: 1-api
state: running
---
A customer downloads any invoice from the last two years.
```

`docs/initiatives/2026-12-21-acme-billing/plans/1-invoice-export-1.md`:

```markdown
---
kind: plan
title: PDF export, first step
demand: 1-invoice-export
state: draft
---
1. Render one invoice.
2. Add the download route.
```

| File | States | Other keys it may have |
|---|---|---|
| `initiative.md` | `open`, `paused`, `closing` | `run`, `updated` |
| `fronts/<id>.md` | `queued`, `running`, `waiting`, `done`, `parked` | `agent`, `work`, `waits-on`, `waits-since` |
| `demands/<id>.md` | `queued`, `running`, `done`, `dropped` | `from`, `link`, `created`, `waits-on`, `waits-since`, `delivered` |
| `plans/<id>.md` | `draft`, `running`, `done`, `dropped` | `waits-on`, `waits-since`, `delivered` |

- `proof` is needed in a demand or a plan that is `done` or `dropped`: a link, a commit, or why it was dropped.
- `work` is what marks a front `This worktree`: a list of `"<repository> <branch>"`, the repository's folder relative to the one that holds `docs/`, or `.` for that one itself.
- `waits-on` is on whom a front that is `waiting` waits, or a demand or a plan that is not finished: `user` (you), `fronts/<id>`, or a third party's name such as `CI`.
- `waits-since` is when that wait began, as `2026-12-21T17:20:00Z`; it needs `waits-on`.
- `delivered` is the pull request, or where the work stands, once it is ready and only waits to be merged. Remove it when the item is `done` and has its `proof`.
- `date` is the date in the folder's name.
- Write a value in double quotes when it holds `: ` or ` #`, or starts with a sign such as `[`, `{` or `"`.
- `backlog/` and `priority.md` are optional, and you need not write them: New item and the move buttons do.

A file that cannot be parsed, or lacks a key it needs, is listed as `Cannot read`, or shown as it last was while someone is writing it.

## The panel

Three tabs: Fronts, Priority and Backlog.

- **Fronts** shows each front with its state, agent, progress, demands and plans. Finished fronts (done or parked) are folded.
- **Priority** shows the order. The move buttons Up, Down and First change it.
- **Backlog** shows the items. New item opens a form to add one.

**Open screen**, under the initiative's title, opens the wide screen.

A progress counts done and total demands; dropped demands are left out of both. What is delivered and not done yet is counted apart: `1 of 4 done, 2 delivered`.

A wait says for whom and since when, as far as its file does. It is orange when it waits for you, or when a waiting front does not say for whom, and grey when it waits for another front or a third party. A running demand or plan of a front that waits is shown as waiting with it.

What is open and what is typed stay in the page's memory only: a reload clears them.

## The screen

The whole initiative in one editor tab: the fronts as a board, the priority and the backlog beside it (below it in a narrow tab), with the same New item and move buttons as the panel. A press on a title opens that item's text in a drawer; Escape closes it. The text is drawn as Markdown; a link in it is shown, not followed, and past 10,000 table cells in one text, that table and any after it are shown as they were typed. With more than one initiative, a list at the top chooses which. When the screen cannot tell which initiative of the workspace in focus the file is, it says so and shows none until you choose.

- **Open it** with Open screen in the panel. Orca opens a plugin's editor only over a file, so the tab is the initiative's own `initiative.md`; the screen never edits it.
- Orca opens `initiative.md` as Markdown until you open its screen. That window then keeps the screen for that file, and switching the tab to Source brings the text back. After Orca restarts the file opens as Markdown again: press Open screen.
- Orca opens the tab in the workspace that holds the file, and brings that workspace into focus. Opened from a linked worktree or from a project inside the folder, that is another workspace, and the screen, like the panel, shows the initiatives of the workspace in focus.
- When no open workspace on this computer holds the file, the press is refused, because Orca would add the folder to your projects. It is refused too when the workspace that holds it shows other initiatives, as an outer folder with its own `docs/initiatives/` does, and while a workspace that holds the file is being removed.

## What it reads

The initiative folders under `docs/initiatives/` (read only, links never followed). It also reads `.git` and `<gitdir>/commondir` to find the main checkout from a linked worktree, by lstat and at most 256 KiB, never above home and at most 32 levels up.

## What it writes

On your press only, in the panel or on the screen:

- A new backlog item in the initiative's `backlog/` folder (`backlog/<id>.md`, exclusive create through a hard link, never overwrites).
- The initiative's `priority.md` (replaced only when the file did not change since the page showed it).
- It may create a missing `backlog/` folder (one folder, never recursive).

The order waits, and a move is refused, while `priority.md` is being written or anything under `demands/` or `backlog/` cannot be read (a file whose name is not an id excepted: it is listed as unreadable, but it is no item), so no listed item loses its place.

## Settings

- **Path to the orca CLI**: empty to find it automatically.
- **Refresh interval (seconds)**: how often the panel and the screen read the initiative files again while they are visible (10 to 600, default 20).

## Development

Run tests:

```
orca-ide plugin test .
```

Type check (after `npm ci --ignore-scripts`):

```
orca-ide plugin types .
./node_modules/.bin/tsc -p .
```

The four screenshots in `assets/screenshots/` are the plugin's own pages in a headless browser, loaded as Orca loads them, with its own worker over a temporary folder of made-up `acme` data, never from anybody's Orca. The fourth sets the panel beside the dimmed screen in a plain page. The cover, `assets/cover.png`, sets the name, one sentence and four labels beside a cut of the screen, drawn the same way. Draw them again when the screen or the panel changes.

## License

MIT
