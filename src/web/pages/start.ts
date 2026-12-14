import type { Account } from '../../auth/accounts.ts';
import type { Core } from '../../core.ts';
import { html } from '../html.ts';
import type { PageResult } from '../page.ts';
import { exploreSections } from './explore.ts';

// Onboarding for a new account: Rebuild's rhythm, with picking platforms and the MCP hand-off
// in place of scanning, which Gateway can't do.

export function zeroPage(): PageResult {
  return {
    title: 'Welcome',
    body: html`
<div class="eyebrow">You're in</div>
<h1>You don't have to start from zero.</h1>
<p class="lede">Tell Gateway which platforms you use, then let a Claude session bring your posts, people, groups and events in. You choose what comes.</p>
<div class="card"><p class="small">→ Nothing is collected until you push it.</p><p class="small">→ You can see, change or delete all of it later.</p></div>`,
    foot: html`<a class="btn" href="/start/platforms">Pick my platforms</a>
<form method="post" action="/start/skip"><button class="btn secondary">Skip, start empty</button></form>`,
  };
}

export async function platformsStep(core: Core, account: Account, query = ''): Promise<PageResult> {
  const [global, found, connections] = await Promise.all([
    core.directory.list({ tier: 'global', limit: 100 }),
    query.trim() ? core.directory.list({ tier: 'european', query: query.trim(), limit: 20 }) : Promise.resolve({ total: 0, platforms: [] }),
    core.connections.list(account.id),
  ]);
  const connected = new Set(connections.map((c) => c.platformId));
  const shown = [...global.platforms, ...found.platforms];
  return {
    title: 'Your platforms',
    back: '/start',
    body: html`
<div class="eyebrow">Step 1 of 3</div>
<h1>Which platforms do you use?</h1>
<p class="lede">Tick the ones you're on. Search for the European ones.</p>
<form method="get" action="/start/platforms" class="row">
  <input name="query" placeholder="Search the Directory, e.g. Oase" value="${query}" style="flex:1"><button class="btn-sm">Search</button>
</form>
<form id="platforms" method="post" action="/start/platforms">
  ${shown.map((p) => html`<input type="hidden" name="shown" value="${p.id}">`)}
  ${query.trim() ? html`<div class="eyebrow">Found ${found.total}</div>${found.platforms.map((p) => platformCheck(p, connected))}<div class="eyebrow">Global</div>` : ''}
  ${global.platforms.map((p) => platformCheck(p, connected))}
</form>`,
    foot: html`<button class="btn" form="platforms">Continue</button>`,
  };
}

function platformCheck(p: { id: string; name: string; directoryDescription: string }, connected: Set<string>) {
  return html`<label class="check"><input type="checkbox" name="platforms" value="${p.id}" ${connected.has(p.id) ? 'checked' : ''}>
    <span><strong>${p.name}</strong><br><span class="muted small">${p.directoryDescription}</span></span></label>`;
}

export async function mcpStep(core: Core, account: Account, host: string, newToken?: string, alreadyMade = false): Promise<PageResult> {
  const endpoint = `${host}/mcp`;
  return {
    title: 'Bring your data in',
    back: '/start/platforms',
    body: html`
<div class="eyebrow">Step 2 of 3</div>
<h1>Bring your data in</h1>
<p class="lede">A Claude session collects your content, from platform downloads or by reading your feed in your own browser, and pushes it here over MCP.</p>
${newToken
    ? html`<div class="card"><div class="eyebrow">Your token</div><p class="small">Copy it now; it won't be shown again.</p><pre data-token="${newToken}">${newToken}</pre>
<div class="eyebrow">Add Gateway to Claude Code</div><pre>claude mcp add --scope user --transport http gateway ${endpoint} --header "Authorization: Bearer ${newToken}"</pre></div>`
    : alreadyMade
      ? html`<div class="card"><p class="small">You've already made a token during setup. If you've lost it, revoke it and make a new one in your <a href="/account#mcp">account</a>.</p></div>`
      : html`<form method="post" action="/start/mcp"><button class="btn-sm primary">Create my MCP token</button></form>`}
<div class="card">
  <div class="eyebrow">Then, in the Gateway repo</div>
  <p class="small">Ask Claude to <em>"ingest my LinkedIn download from ~/Downloads/linkedin"</em>, or to <em>"browse my Facebook feed into Gateway"</em>. The gateway-ingest skill does the rest.</p>
</div>`,
    foot: html`<a class="btn" href="/start/world">Continue</a>`,
  };
}

export async function worldStep(core: Core, account: Account, q: Record<string, string>): Promise<PageResult> {
  return {
    title: 'Your social world',
    body: html`
<div class="eyebrow">Step 3 of 3</div>
<h1>Welcome. Here's your social world.</h1>
${await exploreSections(core, account, q.chip ?? 'all', `/start/world?chip=${q.chip ?? 'all'}`, '/start/world')}`,
    foot: html`<a class="btn" href="/start/done">Continue</a>`,
  };
}

export async function doneStep(core: Core, account: Account): Promise<PageResult> {
  const [connections, people, dismissed] = await Promise.all([
    core.connections.list(account.id),
    core.people.list(account.id),
    core.sql`select count(*)::int as n from dismissals d join moods m on m.id = d.mood_id where m.account_id = ${account.id}`,
  ]);
  return {
    title: 'All set',
    body: html`
<div class="eyebrow">All set</div>
<h1>Your social world, in one place.</h1>
<div class="stats">
  <div class="stat"><strong>${connections.length}</strong><span class="muted small">Platforms connected</span></div>
  <div class="stat"><strong>${people.length}</strong><span class="muted small">People you know</span></div>
  <div class="stat"><strong>${dismissed[0].n}</strong><span class="muted small">"No thank yous" kept</span></div>
</div>
<p class="lede" style="margin-top:16px">Your capsules, connections and no-thank-yous are yours: you can see, change or delete all of it.</p>`,
    foot: html`<form method="post" action="/start/done"><button class="btn">Open my feed</button></form>`,
  };
}
