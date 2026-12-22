# Craftar Initiatives

See the initiative of the worktree you are on: its fronts, demands, plans, backlog and priority.

**Warning**: approving this plugin gives its worker the full rights of a Node process run as you (the `trusted-worker` profile). It writes exactly two kinds of file, only on your press: a new backlog item (`backlog/<id>.md`, never overwriting anything) and the initiative's `priority.md` (replaced only when it did not change since the panel showed it). It may create a missing `backlog/` folder (one folder, never recursive). It asks for no write capability, so Orca's approval screen does not show these writes. It runs one read only Orca CLI command (`worktree ps`) to find the folder of the workspace in focus, and one that only changes what Orca shows (`plugin open` of its own panel).

## Install

Requires Orca 1.4.314 or later. The CLI is `orca-ide` on Linux and `orca` elsewhere. Install from this repository:

```
orca-ide plugin install llima/craftar-initiatives
```

Orca asks you to approve it and lists the two capabilities it asks for; the Warning above says what that list does not show.

## Capabilities

- `workspace:read`: which workspace is in focus.
- `settings:own`: its two settings.

## The panel

Three tabs: Fronts, Priority and Backlog.

- **Fronts** shows each front with its state, agent, progress, demands and plans. Finished fronts (done or parked) are folded.
- **Priority** shows the order. The move buttons Up, Down and First change it.
- **Backlog** shows the items. New item opens a form to add one.

A progress counts done and total demands; dropped demands are left out of both.

What is open and what is typed stay in the page's memory only: a reload clears them.

## What it reads

The initiative folders under `docs/initiatives/` (read only, links never followed). It also reads `.git` and `<gitdir>/commondir` to find the main checkout from a linked worktree, by lstat and at most 256 KiB, never above home and at most 32 levels up.

## What it writes

On your press only:

- A new backlog item in the initiative's `backlog/` folder (`backlog/<id>.md`, exclusive create through a hard link, never overwrites).
- The initiative's `priority.md` (replaced only when the file did not change since the panel showed it).
- It may create a missing `backlog/` folder (one folder, never recursive).

The order waits, and a move is refused, while `priority.md` is being written or anything under `demands/` or `backlog/` cannot be read (a file whose name is not an id excepted: it is listed as unreadable, but it is no item), so no listed item loses its place.

## Settings

- **Path to the orca CLI**: empty to find it automatically.
- **Refresh interval (seconds)**: how often the panel reads the initiative files again while it is visible (10 to 600, default 20).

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

## License

MIT
