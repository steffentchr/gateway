import { html, type Html } from './html.ts';

const NAV = [
  ['/now', 'Now'],
  ['/moods', 'Moods'],
  ['/connect', 'Connect'],
  ['/connections', 'Connections'],
  ['/me', 'Me'],
  ['/mcp', 'MCP'],
] as const;

export function layout(title: string, body: Html, options: { signedIn?: boolean; nav?: readonly (readonly [string, string])[] } = {}) {
  const nav = options.nav ?? NAV;
  return html`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title} · Gateway</title>
<style>
  :root { --fg: #1d1d1f; --muted: #6e6e73; --line: #e3e3e6; --bg: #fff; --accent: #2f5bea; --soft: #f5f5f7; }
  @media (prefers-color-scheme: dark) { :root { --fg: #f2f2f2; --muted: #a1a1a6; --line: #333; --bg: #161617; --accent: #7aa2ff; --soft: #1f1f21; } }
  * { box-sizing: border-box; }
  body { margin: 0; font: 15px/1.5 system-ui, sans-serif; color: var(--fg); background: var(--bg); }
  header { display: flex; gap: 16px; align-items: center; padding: 12px 16px; border-bottom: 1px solid var(--line); flex-wrap: wrap; }
  header strong { margin-right: auto; }
  main { max-width: 960px; margin: 0 auto; padding: 16px; }
  a { color: var(--accent); }
  .muted { color: var(--muted); }
  .card { border: 1px solid var(--line); border-radius: 8px; padding: 12px; margin: 8px 0; background: var(--soft); }
  .row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
  .tag { font-size: 12px; border: 1px solid var(--line); border-radius: 999px; padding: 0 8px; }
  input, select, textarea, button { font: inherit; padding: 6px 8px; }
  textarea { width: 100%; min-height: 6em; }
  form.inline { display: inline; }
  pre { white-space: pre-wrap; word-break: break-word; }
  .error { color: #c62828; }
</style>
</head>
<body>
<header><strong>Gateway</strong>${options.signedIn
    ? html`${nav.map(([href, label]) => html`<a href="${href}">${label}</a>`)}<form class="inline" method="post" action="/sign-out"><button>Sign out</button></form>`
    : ''}</header>
<main>${body}</main>
</body>
</html>`;
}
