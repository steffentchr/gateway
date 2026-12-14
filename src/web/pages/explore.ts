import type { Account } from '../../auth/accounts.ts';
import type { Core } from '../../core.ts';
import type { Platform } from '../../directory.ts';
import type { Recommendation } from '../../generation/engine.ts';
import { html, type Html } from '../html.ts';
import type { PageResult } from '../page.ts';

const PAGE_SIZE = 60;

// "More to explore" chips, each a set of Rebuild categories.
export const CHIPS: { id: string; label: string; categories?: string[] }[] = [
  { id: 'all', label: 'All' },
  { id: 'meet', label: 'Meet people', categories: ['Dating', 'Networking', 'Events', 'Messaging'] },
  { id: 'communities', label: 'Communities', categories: ['Groups', 'Community', 'Forum'] },
  { id: 'open', label: 'Open social', categories: ['Microblogging', 'Photo sharing', 'Video sharing', 'Bundled', 'Creator platform'] },
  { id: 'local', label: 'Local life', categories: ['Location', 'Resource sharing', 'Social marketplace'] },
];

function siteName(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function connectButton(p: Platform, connected: boolean, back: string, label = connected ? 'Connected' : 'Connect') {
  return html`<form class="inline end" method="post" action="/connect/${p.id}${connected ? '/disconnect' : ''}">
  <input type="hidden" name="back" value="${back}">
  <button class="btn-sm ${connected ? '' : 'primary'}">${label}</button>
</form>`;
}

function platformRow(p: Platform, connected: boolean, back: string, connectLabel?: string) {
  return html`
<div class="card" data-platform="${p.id}" data-connected="${String(connected)}">
  <div class="row">
    <a href="/platforms/${p.id}"><strong>${p.name}</strong></a>
    ${p.categories[0] ? html`<span class="tag">${p.categories[0]}</span>` : ''}
    ${connectButton(p, connected, back, connectLabel)}
  </div>
  <div class="muted small">${p.directoryDescription}</div>
  <div class="meta">${[p.country, p.url ? siteName(p.url) : null].filter(Boolean).join(' · ')}</div>
</div>`;
}

export function recommendationCard(r: Recommendation, platformNames: Map<string, string>, back: string): Html {
  const where = platformNames.get(r.platform_id) ?? r.platform_id;
  return html`
<div class="card ai" data-recommendation="${r.id}">
  <div class="row">
    <span class="tag ai">${r.kind}</span>
    ${r.url ? html`<a href="${r.url}" rel="noopener"><strong>${r.name}</strong></a>` : html`<strong>${r.name}</strong>`}
    ${r.kind === 'platform' ? '' : html`<span class="muted small">on ${where}</span>`}
    ${r.verified ? '' : html`<span class="tag" title="From the model's own knowledge; the link is a search">unverified</span>`}
    ${r.already_connected ? html`<span class="tag ok" title="You're connected already; this is someone to reach out to">already connected</span>` : ''}
  </div>
  ${r.matched_from ? html`<div class="muted small">You know them on ${platformNames.get(r.matched_from.platform_id) ?? r.matched_from.platform_id} as ${r.matched_from.name}</div>` : ''}
  <details><summary>Why this?</summary><p class="small">${r.reason}</p></details>
  <div class="row" style="margin-top:8px">
    ${r.kind === 'platform' ? html`<form class="inline" method="post" action="/connect/${r.platform_id}"><input type="hidden" name="back" value="${back}"><button class="btn-sm primary">Join</button></form>` : ''}
    ${r.ref && r.matched_from
      ? html`<form class="inline" method="post" action="/now/mismatch"><input type="hidden" name="person_a" value="${r.ref}"><input type="hidden" name="person_b" value="${r.matched_from.ref}"><input type="hidden" name="back" value="${back}"><button class="btn-sm">Not the same person</button></form>`
      : ''}
    <form class="inline" method="post" action="/now/dismiss"><input type="hidden" name="recommendation_id" value="${r.id}"><input type="hidden" name="back" value="${back}"><button class="btn-sm">Not for me</button></form>
  </div>
</div>`;
}

// The three sections Rebuild shows: what you're on, what the agent suggests, what else is out there.
export async function exploreSections(core: Core, account: Account, chipId: string, back: string, basePath: string) {
  const [connections, results] = await Promise.all([core.connections.list(account.id), core.generation.results(account.id)]);
  const connected = new Set(connections.map((c) => c.platformId));
  const mine = await Promise.all(connections.map((c) => core.directory.get(c.platformId)));
  const platformRecs = results.recommendations.filter((r) => r.kind === 'platform');
  const chip = CHIPS.find((c) => c.id === chipId) ?? CHIPS[0];
  const more = (await core.directory.list({ tier: 'european', categories: chip.categories, limit: 40 })).platforms
    .filter((p) => !connected.has(p.id))
    .slice(0, 8);
  const names = new Map(mine.map((p) => [p.id, p.name]));

  return html`
<div class="eyebrow">Already yours</div>
<h2>You're already on these</h2>
${mine.length
    ? mine.map((p) => {
        const pushedAt = connections.find((c) => c.platformId === p.id)?.pushedAt;
        return html`
<div class="card" data-platform="${p.id}" data-connected="true" data-has-capsule="${String(Boolean(pushedAt))}">
  <div class="row"><strong>${p.name}</strong>
    ${pushedAt ? html`<span class="tag ok">capsule</span>` : html`<span class="tag">no capsule yet</span>`}
    <span class="end small">${pushedAt ? html`<a href="/connections/${p.id}/capsule">View capsule</a>` : ''}</span>
  </div>
  <div class="meta">${pushedAt ? `last pushed ${pushedAt.toISOString().slice(0, 10)}` : 'Push a capsule over MCP to bring your data in'}</div>
</div>`;
      })
    : html`<p class="muted">Nothing connected yet. Pick the platforms you use below or in the <a href="/explore/directory">full Directory</a>.</p>`}

${platformRecs.length
    ? html`<div class="eyebrow ai">Suggested by your agent · AI</div>
<h2>You might like these</h2>
<p class="muted small">Nobody pays to appear here. Each suggestion says why.</p>
${platformRecs.map((r) => recommendationCard(r, names, back))}`
    : ''}

<div class="eyebrow">The Directory</div>
<h2>More to explore</h2>
<div class="chips">${CHIPS.map((c) => html`<a class="chip ${c.id === chip.id ? 'on' : ''}" href="${basePath}?chip=${c.id}">${c.label}</a>`)}</div>
${more.map((p) => platformRow(p, false, back, 'Join'))}
<p><a href="/explore/directory">See the full Directory →</a></p>`;
}

export async function explorePage(core: Core, account: Account, q: Record<string, string>): Promise<PageResult> {
  return {
    title: 'Explore',
    tab: 'explore',
    body: html`
<h1>Explore</h1>
<p class="lede">The Directory: platforms you use and ones you might like. Join what you like, connect what you use.</p>
${await exploreSections(core, account, q.chip ?? 'all', `/explore?chip=${q.chip ?? 'all'}`, '/explore')}`,
  };
}

export async function directoryPage(core: Core, account: Account, q: Record<string, string>): Promise<PageResult> {
  const includeHidden = q.show_all === '1';
  const offset = Math.max(0, Number(q.offset) || 0);
  const filters = { query: q.query || undefined, country: q.country || undefined, category: q.category || undefined, includeHidden };
  const [connected, global, european, countries, categories] = await Promise.all([
    core.connections.list(account.id).then((cs) => new Set(cs.map((c) => c.platformId))),
    core.directory.list({ ...filters, tier: 'global', limit: 100 }),
    core.directory.list({ ...filters, tier: 'european', limit: PAGE_SIZE, offset }),
    core.directory.countries(),
    core.directory.categories(),
  ]);
  const params = new URLSearchParams(Object.entries(q).filter(([k, v]) => v && k !== 'offset'));
  const back = `/explore/directory?${params}`;
  const pageLink = (o: number) => `/explore/directory?${new URLSearchParams([...params, ['offset', String(o)]])}`;

  return {
    title: 'Directory',
    tab: 'explore',
    back: '/explore',
    body: html`
<div class="eyebrow">The Directory</div>
<h1>Every platform</h1>
<form method="get" action="/explore/directory">
  <label class="field"><span class="field-label">Search</span><input name="query" placeholder="Platform name" value="${q.query ?? ''}"></label>
  <div class="row">
    <select name="country" style="flex:1"><option value="">Any country</option>${countries.map((c) => html`<option ${c === q.country ? 'selected' : ''}>${c}</option>`)}</select>
    <select name="category" style="flex:1"><option value="">Any category</option>${categories.map((c) => html`<option ${c === q.category ? 'selected' : ''}>${c}</option>`)}</select>
  </div>
  <label class="row small" style="margin:10px 0"><input type="checkbox" name="show_all" value="1" ${includeHidden ? 'checked' : ''}> Show shops, tools and closed platforms</label>
  <button class="btn-sm primary">Filter</button>
</form>
${global.platforms.length ? html`<h2>Global</h2>${global.platforms.map((p) => platformRow(p, connected.has(p.id), back))}` : ''}
<h2>European <span class="muted">(${european.total})</span></h2>
${european.platforms.map((p) => platformRow(p, connected.has(p.id), back))}
<p class="row">
  ${offset > 0 ? html`<a href="${pageLink(Math.max(0, offset - PAGE_SIZE))}">Previous</a>` : ''}
  ${offset + PAGE_SIZE < european.total ? html`<a class="end" href="${pageLink(offset + PAGE_SIZE)}">Next</a>` : ''}
</p>`,
  };
}

export async function platformPage(core: Core, account: Account, id: string): Promise<PageResult> {
  const p = await core.directory.get(id);
  const connected = await core.connections.isConnected(account.id, id);
  const c = p.card;
  const apps = c ? Object.entries(c.apps).filter(([, v]) => v).map(([k]) => k) : [];
  return {
    title: p.name,
    tab: 'explore',
    back: '/explore',
    body: html`
<div class="eyebrow">${[p.country, ...p.categories].filter(Boolean).join(' · ')}</div>
<h1>${p.name}</h1>
${p.url ? html`<p><a href="${p.url}" rel="noopener">${siteName(p.url)}</a></p>` : ''}
${c
    ? html`
<p>${c.summary}</p>
<div class="card">
  <p class="small"><strong>For</strong> ${c.audience}</p>
  <p class="small"><strong>Features</strong> ${c.features.join(', ')}</p>
  <p class="small"><strong>Languages</strong> ${c.languages.join(', ') || 'unknown'} · <strong>Apps</strong> ${apps.join(', ') || 'unknown'} · <strong>Status</strong> ${c.status}</p>
  <p class="small"><strong>Data you'd have there</strong> ${c.capsule_sections.join(', ') || 'unknown'}</p>
</div>
${c.signup_url ? html`<p><a href="${c.signup_url}" rel="noopener">Sign up or download ↗</a></p>` : ''}`
    : html`<p>${p.directoryDescription}</p><p class="muted small">Gateway couldn't read this platform's site, so it has no card.</p>`}`,
    foot: html`<form method="post" action="/connect/${p.id}${connected ? '/disconnect' : ''}">
  <input type="hidden" name="back" value="/platforms/${p.id}">
  <button class="btn ${connected ? 'secondary' : ''}">${connected ? 'Disconnect' : 'Connect'}</button>
</form>`,
  };
}
