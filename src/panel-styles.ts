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
  --ini-card: var(--orca-card);
  /* Orca's own ring is a grey no text can be read in: what runs has its own blue. */
  --ini-run: color-mix(in oklab, #6b8afd 86%, var(--ini-fg));
  --ini-attn: color-mix(in oklab, #f08a24 86%, var(--ini-fg));
  --ini-ok: color-mix(in oklab, #35b46a 86%, var(--ini-fg));
  --ini-mono: "JetBrains Mono", ui-monospace, Menlo, Consolas, monospace;
}
html.dark {
  color-scheme: dark;
}
html.light {
  color-scheme: light;
  --ini-run: color-mix(in oklab, #3557d4 90%, var(--ini-fg));
  --ini-attn: color-mix(in oklab, #b85900 86%, var(--ini-fg));
  --ini-ok: color-mix(in oklab, #1d7f45 90%, var(--ini-fg));
}
html, body {
  background: transparent;
  margin: 0;
  height: 100%;
}
body {
  color: var(--ini-fg);
  font: 14px/1.4 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  -webkit-font-smoothing: antialiased;
  overflow-x: hidden;
}
* {
  box-sizing: border-box;
}
[hidden] {
  display: none !important;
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
svg.logo {
  width: 20px;
  height: 20px;
  flex: none;
}
h1 {
  margin: 0;
  flex: 1 1 0;
  min-width: 0;
  font: 800 14px/1.45 var(--ini-mono);
  letter-spacing: -0.04em;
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
.tabs {
  padding: 10px 12px 0;
  flex: none;
}
.vtabs {
  display: flex;
  width: fit-content;
  max-width: 100%;
  gap: 2px;
  padding: 3px;
  border: 1px solid var(--ini-border);
  border-radius: 10px;
}
.vtab {
  border: 0;
  background: none;
  color: var(--ini-muted);
  font-size: 13px;
  font-weight: 500;
  padding: 4px 12px;
  border-radius: 7px;
  white-space: nowrap;
}
.vtab[aria-pressed="true"] {
  color: var(--ini-fg);
  background: var(--ini-accent);
  font-weight: 600;
}
.vtab i {
  font-style: normal;
  font-size: 11px;
  font-weight: 700;
  color: var(--ini-attn);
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
  position: relative;
}
.content > * {
  flex: none;
  min-width: 0;
  overflow-wrap: anywhere;
}
.content[data-show="fronts"] .pane:not(.fronts) {
  display: none;
}
.content[data-show="priority"] .pane:not(.priority) {
  display: none;
}
.content[data-show="backlog"] .pane:not(.backlog) {
  display: none;
}
.content:not([data-show="fronts"]) .sum {
  display: none;
}
.pane {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
  overflow-wrap: anywhere;
}
section + section {
  margin-top: 18px;
  padding-top: 18px;
  border-top: 1px solid var(--ini-border);
}
.muted {
  color: var(--ini-muted);
}
.error {
  color: #c45f00;
}
.ih {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.it {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  justify-content: space-between;
}
.ih > .btn {
  margin-top: 6px;
}
h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 650;
  line-height: 1.3;
  min-width: 0;
}
.im {
  color: var(--ini-muted);
  font-size: 12.5px;
  margin: 2px 0 0;
}
.hint {
  margin: 0;
  color: var(--ini-muted);
  font-size: 12.5px;
}
.note {
  margin: 4px 0;
  padding: 6px 10px;
  background: color-mix(in oklab, var(--ini-muted) 14%, transparent);
  border-radius: 8px;
  font-size: 12.5px;
  color: var(--ini-muted);
}
.sec {
  margin: 10px 0 0;
  font-size: 13px;
  font-weight: 650;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: var(--ini-muted);
  display: flex;
  gap: 8px;
  align-items: center;
  text-align: left;
}
.sec .n {
  color: var(--ini-attn);
}
.fold {
  border: 0;
  background: none;
  padding: 2px 0;
  width: 100%;
}
.fold::after {
  content: '';
  width: 6px;
  height: 6px;
  margin: 0 4px 0 auto;
  border: solid currentColor;
  border-width: 0 1.5px 1.5px 0;
  transform: rotate(-45deg);
}
.fold[aria-expanded="true"]::after {
  transform: rotate(45deg);
}
.card {
  background: var(--ini-card);
  border: 1px solid var(--ini-border);
  border-radius: 12px;
  padding: 10px 12px;
  min-width: 0;
}
.card.rows {
  padding-block: 4px;
}
.front {
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.front.matched {
  border-color: var(--ini-run);
  box-shadow: 0 0 0 1px var(--ini-run);
}
.ft {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  justify-content: space-between;
}
.ft h4 {
  margin: 0;
  font-size: 14.5px;
  font-weight: 650;
  min-width: 0;
}
.fm {
  display: flex;
  flex-wrap: wrap;
  gap: 4px 8px;
  align-items: center;
  font-size: 12.5px;
  color: var(--ini-muted);
}
.wt {
  font-size: 12.5px;
  color: var(--ini-muted);
}
.pg {
  margin-left: auto;
}
.chip {
  flex: none;
  font-size: 11.5px;
  font-weight: 600;
  line-height: 18px;
  padding: 0 8px;
  border-radius: 999px;
  color: var(--c, var(--ini-muted));
  background: color-mix(in oklab, var(--c, var(--ini-muted)) 15%, transparent);
}
.chip.running, .chip.open {
  --c: var(--ini-run);
}
.chip.waiting, .chip.new, .chip.closing {
  --c: var(--ini-attn);
}
.chip.done {
  --c: var(--ini-ok);
}
.tag {
  padding: 0 6px;
  border: 1px solid var(--ini-border);
  border-radius: 999px;
  font-size: 11px;
  font-weight: 500;
}
.bar {
  appearance: none;
  display: block;
  width: 100%;
  height: 3px;
  border: 0;
  border-radius: 2px;
  overflow: hidden;
  background: color-mix(in oklab, var(--ini-muted) 25%, transparent);
}
.bar::-webkit-progress-bar {
  background: color-mix(in oklab, var(--ini-muted) 25%, transparent);
  border-radius: 2px;
}
.bar::-webkit-progress-value {
  background: var(--ini-ok);
  border-radius: 2px;
}
.mk {
  width: 14px;
  height: 14px;
  flex: none;
  color: var(--c, var(--ini-muted));
}
.mk.running, .mk.open {
  --c: var(--ini-run);
}
.mk.waiting, .mk.new, .mk.closing {
  --c: var(--ini-attn);
}
.mk.done {
  --c: var(--ini-ok);
}
.row {
  display: flex;
  gap: 8px;
  align-items: flex-start;
  padding: 7px 0;
  border-top: 1px solid color-mix(in oklab, var(--ini-border) 70%, transparent);
}
.card.rows > :first-child {
  border-top: 0;
}
.front .rows {
  margin-bottom: -6px;
}
.row > .mk {
  margin-top: 3px;
}
.rt {
  flex: 1 1 0;
  min-width: 0;
}
.rs {
  flex: none;
  font-size: 12px;
  line-height: 20px;
  color: var(--c, var(--ini-muted));
}
.rs.running, .rs.open {
  --c: var(--ini-run);
}
.rs.waiting, .rs.new, .rs.closing {
  --c: var(--ini-attn);
}
.rs.done {
  --c: var(--ini-ok);
}
.row.done .rt, .row.dropped .rt {
  color: var(--ini-muted);
}
.row.dropped .rt {
  text-decoration: line-through;
}
.rt small {
  display: flex;
  gap: 5px;
  align-items: center;
  font-size: 12px;
  color: var(--ini-muted);
}
.rt small .mk {
  width: 12px;
  height: 12px;
}
.rt small.lk {
  display: block;
}
em {
  font-size: 12px;
  color: var(--ini-muted);
}
.plan {
  display: flex;
  gap: 7px;
  padding: 2px 0 6px 22px;
  font-size: 13px;
}
.card.rows > .plan {
  padding: 7px 0;
}
.plan .mk {
  width: 12px;
  height: 12px;
  margin-top: 3px;
}
.plan small {
  color: var(--ini-muted);
  font-size: 12px;
}
.no {
  width: 18px;
  flex: none;
  color: var(--ini-muted);
  font-variant-numeric: tabular-nums;
  font-size: 13px;
  line-height: 20px;
}
.gone .rt {
  color: var(--ini-muted);
  font-style: italic;
  font-size: 13px;
}
.mv {
  display: inline-flex;
  gap: 4px;
  flex: none;
}
.mv button {
  width: 26px;
  height: 24px;
  display: grid;
  place-items: center;
  padding: 0;
  border: 1px solid var(--ini-border);
  border-radius: 6px;
  background: var(--orca-secondary, transparent);
}
.mv svg {
  width: 13px;
  height: 13px;
}
.btn {
  align-self: flex-start;
  padding: 4px 12px;
  font-size: 13px;
  border: 1px solid var(--ini-border);
  border-radius: 6px;
  background: var(--orca-secondary, transparent);
}
.go {
  font-weight: 600;
  background: var(--ini-accent);
}
.form textarea, .form input {
  width: 100%;
  display: block;
  padding: 8px;
  border: 1px solid var(--ini-border);
  border-radius: 6px;
  background: transparent;
  color: inherit;
  font: inherit;
  margin-bottom: 8px;
}
.form textarea {
  min-height: 64px;
  resize: vertical;
}
.fr {
  display: flex;
  gap: 8px;
}
.bad {
  margin: 0;
  font-size: 12.5px;
  color: var(--ini-attn);
}
.save-message {
  font-size: 12px;
}
.priority-message {
  margin-top: 8px;
  font-size: 12px;
}
/* Narrower than Craftar Graph's, so that the count of new items fits at 220 px. */
@media (max-width: 259px) {
  .vtabs button {
    padding: 4px 7px;
    font-size: 12px;
  }
  .q {
    flex-wrap: wrap;
  }
  .q .rt {
    flex-basis: calc(100% - 26px);
  }
  .q .mv {
    margin-left: 26px;
  }
  .ft {
    flex-wrap: wrap;
  }
  .ft h4 {
    flex: 0 1 auto;
    min-width: min-content;
  }
  .sec {
    font-size: 12px;
    letter-spacing: 0.03em;
  }
  .row:not(.q) > .rs {
    clip: rect(0 1px 0 0);
    clip-path: inset(50%);
    height: 1px;
    overflow: hidden;
    position: absolute;
    white-space: nowrap;
    width: 1px;
  }
}
@media (min-width: 520px) {
  header {
    padding-inline: 24px;
  }
  .tabs {
    padding: 12px 24px 0;
  }
  .content {
    padding: 12px 13px 24px 24px;
    gap: 12px;
  }
  .pane {
    gap: 12px;
  }
  section {
    gap: 12px;
  }
  .card {
    padding: 12px 16px;
  }
}
`
