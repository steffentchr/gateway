import { Html, html } from './html.ts';

export type Tab = 'feed' | 'people' | 'explore' | 'agent';

const TABS: [Tab, string, string][] = [
  ['feed', '/feed', 'Feed'],
  ['people', '/people', 'People'],
  ['explore', '/explore', 'Explore'],
  ['agent', '/agent', 'Agent'],
];

export interface LayoutOptions {
  // Signed-in screens show the tab bar; a tab marks which one is current.
  tab?: Tab;
  signedIn?: boolean;
  // Pinned to the bottom of the screen, for the screen's primary action.
  foot?: Html;
  agentBadge?: number;
  back?: string;
}

// Rebuild's visual language: paper and card greys, ink, mono eyebrows, 14px radius, one 390px column.
const STYLE = new Html(`
:root {
  --paper: #e6e9e6; --card: #f4f5f3; --ink: #1b2130; --ink-2: #4a5160; --ink-3: #7d838e;
  --rule: #c9cec9; --ok: #3f6f47; --ai: #5a7bb0; --danger: #9a2020; --page: #d5d9d5;
  --mono: "IBM Plex Mono", ui-monospace, Menlo, monospace;
  --sans: "Inter", -apple-system, system-ui, sans-serif;
  --r: 14px;
}
@media (prefers-color-scheme: dark) {
  :root {
    --paper: #15181f; --card: #1e222b; --ink: #e8ebe8; --ink-2: #b8bdc6; --ink-3: #868c97;
    --rule: #2f3440; --ok: #7fb08a; --ai: #8fa9d6; --danger: #e07a7a; --page: #0e1015;
  }
}
* { box-sizing: border-box; }
html, body { margin: 0; }
body { font: 15.5px/1.5 var(--sans); color: var(--ink); background: var(--page); -webkit-font-smoothing: antialiased; }
.screen { max-width: 390px; min-height: 100vh; margin: 0 auto; background: var(--paper); display: flex; flex-direction: column; position: relative; }
@media (min-width: 760px) { .screen { min-height: calc(100vh - 48px); margin: 24px auto; border-radius: 28px; } }
.topbar { display: flex; align-items: center; gap: 8px; padding: 14px 16px 0; min-height: 44px; }
.topbar .spacer { flex: 1; }
.icon-btn { background: none; border: 0; color: var(--ink); padding: 6px; font: inherit; cursor: pointer; text-decoration: none; }
main { flex: 1; padding: 8px 16px 24px; }
.eyebrow { font: 500 11.5px/1.4 var(--mono); letter-spacing: .08em; text-transform: uppercase; color: var(--ink-3); margin: 18px 0 6px; }
.eyebrow.ai { color: var(--ai); }
h1 { font-size: 30px; line-height: 1.15; font-weight: 600; letter-spacing: -0.01em; margin: 4px 0 10px; }
h2 { font-size: 19px; line-height: 1.25; font-weight: 600; margin: 22px 0 8px; }
h3 { font-size: 16px; margin: 0 0 4px; font-weight: 600; }
.lede { color: var(--ink-2); margin: 0 0 16px; }
.muted { color: var(--ink-3); }
.small { font-size: 13px; }
a { color: var(--ink); text-underline-offset: 3px; }
.card { background: var(--card); border-radius: var(--r); padding: 14px; margin: 10px 0; }
.card.ai { box-shadow: inset 3px 0 0 var(--ai); }
.card.compact { padding: 9px 12px; margin: 6px 0; }
.row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.row .end { margin-left: auto; }
.meta { font: 12px/1.4 var(--mono); color: var(--ink-3); }
.tag { font: 500 10.5px/1 var(--mono); letter-spacing: .08em; text-transform: uppercase; border: 1px solid var(--rule); color: var(--ink-2); border-radius: 999px; padding: 4px 8px; }
.tag.ai { color: var(--ai); border-color: var(--ai); }
.tag.ok { color: var(--ok); border-color: var(--ok); }
.chips { display: flex; gap: 6px; flex-wrap: wrap; margin: 8px 0; }
.chip { border: 1px solid var(--rule); border-radius: 999px; padding: 5px 12px; font: 13.5px/1.3 var(--sans); color: var(--ink-2); text-decoration: none; background: none; cursor: pointer; }
.chip.on { background: var(--ink); color: var(--paper); border-color: var(--ink); }
.btn { display: block; width: 100%; text-align: center; background: var(--ink); color: var(--paper); border: 0; border-radius: var(--r); padding: 14px 16px; font: 600 15.5px/1.2 var(--sans); cursor: pointer; text-decoration: none; }
.btn.secondary { background: transparent; color: var(--ink-2); font-weight: 500; }
.btn-sm { background: transparent; color: var(--ink); border: 1px solid var(--rule); border-radius: 8px; padding: 5px 10px; font: 500 13px/1.2 var(--sans); cursor: pointer; text-decoration: none; display: inline-block; }
.btn-sm.primary { background: var(--ink); color: var(--paper); border-color: var(--ink); }
.foot { position: sticky; bottom: 0; padding: 28px 16px 16px; background: linear-gradient(transparent, var(--paper) 30%); display: grid; gap: 6px; }
.screen.has-tabs .foot { bottom: 58px; }
.tabbar { position: sticky; bottom: 0; display: grid; grid-template-columns: repeat(4, 1fr); background: var(--paper); border-top: 1px solid var(--rule); padding: 6px 4px 10px; }
.tabbar a { text-align: center; text-decoration: none; color: var(--ink-3); font: 500 12px/1.2 var(--mono); padding: 8px 0; }
.tabbar a.on { color: var(--ink); }
.badge { display: inline-block; min-width: 18px; padding: 1px 5px; margin-right: 4px; border-radius: 999px; background: var(--ai); color: var(--paper); font: 600 11px/16px var(--sans); }
label.field { display: block; margin: 14px 0; }
.field-label { display: block; font: 500 11.5px/1.4 var(--mono); letter-spacing: .08em; text-transform: uppercase; color: var(--ink-3); margin-bottom: 6px; }
input, select, textarea { font: inherit; color: var(--ink); background: var(--card); border: 1px solid var(--rule); border-radius: 10px; padding: 11px 12px; width: 100%; }
input[type=checkbox] { width: auto; accent-color: var(--ink); margin-top: 4px; }
textarea { min-height: 7em; }
label.check { display: flex; gap: 10px; align-items: flex-start; background: var(--card); border-radius: var(--r); padding: 12px 14px; margin: 8px 0; cursor: pointer; }
form.inline { display: inline; }
details > summary { cursor: pointer; color: var(--ink-2); font-size: 13.5px; }
pre { white-space: pre-wrap; word-break: break-word; font: 12px/1.5 var(--mono); }
.error { color: var(--danger); }
.stats { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.stat { background: var(--card); border-radius: var(--r); padding: 12px; }
.stat strong { display: block; font-size: 24px; }
.end-note { text-align: center; color: var(--ink-3); font-size: 13.5px; margin: 24px 0 8px; }
.avatar { width: 30px; height: 30px; border-radius: 50%; background: var(--rule); color: var(--ink-2); display: inline-flex; align-items: center; justify-content: center; font: 600 11.5px/1 var(--sans); flex: none; }
`);

export function layout(title: string, body: Html, options: LayoutOptions = {}) {
  const tabs = Boolean(options.signedIn && options.tab);
  const classes = ['screen', tabs ? 'has-tabs' : '', options.foot ? 'has-foot' : ''].filter(Boolean).join(' ');
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#e6e9e6">
<title>${title} · Gateway</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500&family=Inter:wght@400;500;600&display=swap">
<style>${STYLE}</style>
</head>
<body>
<div class="${classes}">
${options.back || tabs
    ? html`<div class="topbar">
  ${options.back ? html`<a class="icon-btn" href="${options.back}" aria-label="Back">←</a>` : ''}
  <span class="spacer"></span>
  ${tabs ? html`<a class="icon-btn small" href="/account">Account</a>` : ''}
</div>`
    : ''}
<main>${body}</main>
${options.foot ? html`<div class="foot">${options.foot}</div>` : ''}
${tabs
    ? html`<nav class="tabbar">${TABS.map(
        ([tab, href, label]) =>
          html`<a href="${href}" class="${tab === options.tab ? 'on' : ''}">${tab === 'agent' && options.agentBadge ? html`<span class="badge">${options.agentBadge}</span>` : ''}${label}</a>`,
      )}</nav>`
    : ''}
</div>
</body>
</html>`;
}
