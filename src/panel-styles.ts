// Craftar Initiatives panel CSS: Orca theme variables, transparent background, narrow layout.
// No em dash or en dash anywhere.

export const PANEL_CSS = `
:root {
  --ini-bg: var(--orca-background);
  --ini-fg: var(--orca-foreground);
  --ini-muted: var(--orca-muted-foreground);
  --ini-border: var(--orca-border, rgba(127, 127, 127, .35));
  --ini-accent: var(--orca-accent);
  --ini-ring: var(--orca-ring, #6b8afd);
}
html, body {
  background: transparent;
  margin: 0;
  height: 100%;
}
body {
  color: var(--ini-fg);
  font: 13px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  -webkit-font-smoothing: antialiased;
  overflow-x: hidden;
}
* {
  box-sizing: border-box;
}
.shell {
  display: flex;
  flex-direction: column;
  height: 100vh;
  min-width: 0;
}
header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-bottom: 1px solid var(--ini-border);
  flex: none;
}
svg.logo { width: 20px; height: 20px; flex: none; }
h1 {
  margin: 0;
  flex: 1 1 0;
  min-width: 0;
  font-size: 14px;
  font-weight: 700;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.worktree-name {
  color: var(--ini-muted);
  font-weight: 400;
  margin-left: 6px;
}
button {
  font: inherit;
  color: inherit;
  cursor: pointer;
}
button:focus-visible {
  outline: 2px solid var(--ini-ring);
  outline-offset: 1px;
}
button:disabled {
  opacity: 0.5;
  cursor: default;
}
.icon-btn {
  width: 26px;
  height: 26px;
  flex: none;
  display: grid;
  place-items: center;
  padding: 0;
  border-radius: 6px;
  border: 1px solid var(--ini-border);
  background: var(--orca-secondary, transparent);
}
.icon-btn:hover:not(:disabled) {
  background: var(--ini-accent);
}
.icon-btn svg {
  width: 14px;
  height: 14px;
}
.content {
  flex: 1 1 0;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 10px 2px 24px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
  scrollbar-gutter: stable;
  scrollbar-width: thin;
}
.content > * {
  flex: none;
  min-width: 0;
  overflow-wrap: anywhere;
}
.muted {
  color: var(--ini-muted);
}
.error {
  color: #c45f00;
}
section {
  border: 1px solid var(--ini-border);
  border-radius: 8px;
  padding: 10px 12px;
}
section h2 {
  margin: 0 0 4px;
  font-size: 14px;
  font-weight: 600;
}
section h3 {
  margin: 12px 0 4px;
  font-size: 13px;
  font-weight: 600;
  color: var(--ini-muted);
}
.section-header {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  align-items: baseline;
}
.section-date {
  color: var(--ini-muted);
  font-size: 12px;
}
.section-state {
  color: var(--ini-muted);
  font-size: 12px;
}
.note {
  margin: 4px 0;
  padding: 4px 8px;
  background: color-mix(in oklab, var(--ini-muted) 15%, transparent);
  border-radius: 4px;
  font-size: 12px;
  color: var(--ini-muted);
}
.front-row {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  align-items: center;
  padding: 4px 0;
  border-bottom: 1px solid color-mix(in oklab, var(--ini-border) 50%, transparent);
}
.front-row:last-child {
  border-bottom: 0;
}
.front-row.matched {
  border-left: 3px solid var(--ini-ring);
  padding-left: 8px;
  margin-left: -8px;
}
.front-title {
  font-weight: 500;
  min-width: 0;
  overflow-wrap: anywhere;
}
.state-mark {
  font-size: 12px;
  color: var(--ini-muted);
}
.badge {
  display: inline-block;
  padding: 1px 6px;
  border: 1px solid var(--ini-border);
  border-radius: 999px;
  font-size: 11px;
  color: var(--ini-muted);
}
.demand-row, .plan-row {
  padding: 2px 0 2px 16px;
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  align-items: center;
}
.plan-row {
  padding-left: 32px;
}
.backlog-item {
  padding: 4px 0;
  border-bottom: 1px solid color-mix(in oklab, var(--ini-border) 50%, transparent);
}
.backlog-item:last-child {
  border-bottom: 0;
}
.backlog-link {
  font-size: 12px;
  color: var(--ini-muted);
  display: block;
  overflow-wrap: anywhere;
}
.priority-list {
  list-style: decimal;
  margin: 0;
  padding-left: 24px;
}
.priority-list li {
  padding: 4px 0;
  overflow-wrap: anywhere;
}
.priority-buttons {
  display: inline-flex;
  gap: 4px;
  margin-left: 8px;
}
.priority-buttons button {
  padding: 2px 6px;
  font-size: 11px;
  border: 1px solid var(--ini-border);
  border-radius: 4px;
  background: transparent;
}
.priority-buttons button:hover:not(:disabled) {
  background: var(--ini-accent);
}
.gone {
  color: var(--ini-muted);
  font-style: italic;
}
.unreadable {
  color: var(--ini-muted);
  font-size: 12px;
}
.new-item {
  margin-top: 12px;
}
.new-item textarea {
  width: 100%;
  min-height: 60px;
  padding: 8px;
  border: 1px solid var(--ini-border);
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  resize: vertical;
}
.new-item input[type="url"] {
  width: 100%;
  margin-top: 8px;
  padding: 6px 8px;
  border: 1px solid var(--ini-border);
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
}
.new-item .save-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-top: 8px;
}
.new-item button[data-save] {
  padding: 6px 16px;
  border: 1px solid var(--ini-border);
  border-radius: 6px;
  background: var(--orca-secondary, transparent);
}
.new-item button[data-save]:hover:not(:disabled) {
  background: var(--ini-accent);
}
.save-message {
  font-size: 12px;
}
.priority-message {
  margin-top: 8px;
  font-size: 12px;
}
.stale-note {
  font-size: 11px;
  color: var(--ini-muted);
  font-style: italic;
}
/* With room, the wider measures Craftar Graph's panel takes. */
@media (min-width: 520px) {
  header {
    padding-inline: 24px;
  }
  .content {
    padding: 12px 13px 24px 24px;
    gap: 12px;
  }
  section {
    padding: 12px 16px;
  }
}
`
