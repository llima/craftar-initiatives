// The wide screen's CSS: the panel's, then a board with the priority and the backlog beside it,
// the drawer, and an item's Markdown. No em dash or en dash anywhere.
import { PANEL_CSS } from './panel-styles'

export const SCREEN_CSS = `${PANEL_CSS}
.content:not([data-show]) .sum {
  display: inline;
}
.stage {
  flex: 1 1 0;
  min-height: 0;
  position: relative;
  display: flex;
  flex-direction: column;
}
.pick {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--ini-muted);
}
.pick select {
  min-width: 0;
  max-width: 100%;
  padding: 4px 8px;
  border: 1px solid var(--ini-border);
  border-radius: 6px;
  background: var(--ini-bg);
  color: var(--ini-fg);
  font: inherit;
  font-size: 13px;
  text-overflow: ellipsis;
}
.pick select:focus-visible {
  outline: 2px solid var(--ini-ring);
  outline-offset: -2px;
}
/* The drawer takes the focus only to be read from its start: it is no control, and no Tab stops at it. */
.drawer:focus {
  outline: none;
}
.it {
  justify-content: flex-start;
}
.cols {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 340px;
  gap: 28px;
  align-items: start;
}
.board {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(280px, 100%), 1fr));
  align-items: start;
}
.board > :not(.front) {
  grid-column: 1 / -1;
}
.board > * {
  min-width: 0;
}
.side {
  display: flex;
  flex-direction: column;
  gap: 22px;
  min-width: 0;
}
.side .backlog > .sec {
  order: -1;
}
.it-btn {
  display: inline;
  margin: 0;
  padding: 0;
  border: 0;
  background: none;
  color: inherit;
  font: inherit;
  text-align: left;
  text-decoration: inherit;
  overflow-wrap: anywhere;
}
.it-btn:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}
.drawer {
  position: absolute;
  inset: 0 0 0 auto;
  width: min(480px, 100%);
  z-index: 2;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 16px 13px 24px 24px;
  scrollbar-gutter: stable;
  scrollbar-width: thin;
  overflow-wrap: anywhere;
  background: var(--ini-bg);
  border-left: 1px solid var(--ini-border);
}
.drawer > .icon-btn {
  float: right;
  position: sticky;
  top: 0;
  margin-left: 8px;
  background: var(--ini-bg);
}
.drawer > div > h2 {
  margin-bottom: 6px;
}
.drawer .chip {
  display: inline-block;
}
.drawer dl {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 4px 12px;
  margin: 12px 0 0;
  font-size: 12.5px;
}
.drawer dt {
  color: var(--ini-muted);
}
.drawer dd {
  margin: 0;
}
.drawer .note {
  margin: 12px 0 0;
}
.md {
  margin-top: 14px;
  padding-top: 14px;
  border-top: 1px solid var(--ini-border);
  line-height: 1.5;
}
.md > * { margin: 0 0 8px; }
.md > :last-child, .md li > :last-child { margin-bottom: 0; }
.md h1, .md h2, .md h3, .md h4, .md h5, .md h6 {
  flex: none;
  font-family: inherit;
  letter-spacing: normal;
  line-height: 1.35;
  overflow: visible;
  white-space: normal;
}
.md h1, .md h2, .md h3 { font-size: 14.5px; font-weight: 650; }
.md h4, .md h5, .md h6 { font-size: 13.5px; font-weight: 600; }
.md em { font-size: inherit; color: inherit; }
.md ul, .md ol { padding-left: 20px; }
.md li + li { margin-top: 3px; }
.md li > ul, .md li > ol { margin: 3px 0 0; }
.md li > p, .md li > pre, .md li > .mdt, .md li > blockquote { margin: 4px 0; }
.md code { font-family: var(--ini-mono); font-size: 12.5px; padding: 1px 4px; border-radius: 4px; background: color-mix(in oklab, var(--ini-fg) 9%, transparent); }
.md pre { max-width: 100%; overflow-x: auto; padding: 8px 10px; border: 1px solid var(--ini-border); border-radius: 8px; background: var(--ini-card); }
.md pre code { display: block; width: max-content; padding: 0; background: none; font-size: 12px; line-height: 1.5; white-space: pre; overflow-wrap: normal; }
.md blockquote { padding-left: 10px; border-left: 2px solid var(--ini-border); color: var(--ini-muted); }
.md hr { height: 0; border: 0; border-top: 1px solid var(--ini-border); }
.md .mdt { max-width: 100%; overflow-x: auto; border: 1px solid var(--ini-border); border-radius: 8px; background: var(--ini-card); }
.md table { min-width: 100%; border-collapse: collapse; font-size: 12.5px; overflow-wrap: normal; }
.md th, .md td { padding: 5px 9px; text-align: left; vertical-align: top; border-bottom: 1px solid var(--ini-border); }
.md th + th, .md td + td { border-left: 1px solid var(--ini-border); }
.md th { font-weight: 600; white-space: nowrap; background: color-mix(in oklab, var(--ini-fg) 4%, transparent); }
.md tbody tr:last-child td { border-bottom: 0; }
.md .mdu { color: var(--ini-muted); overflow-wrap: anywhere; }
.md .mdi { font-style: italic; }
.md > .plain { white-space: pre-wrap; overflow-wrap: anywhere; }
.md > .say { color: var(--ini-muted); }
@media (max-width: 899px) {
  .cols {
    grid-template-columns: minmax(0, 1fr);
  }
  .drawer {
    width: 100%;
    border-left: 0;
  }
}
@media (max-width: 519px) {
  .drawer {
    padding: 14px 2px 24px 12px;
  }
}
`
