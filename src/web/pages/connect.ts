import type { Account } from '../../auth/accounts.ts';
import type { Core } from '../../core.ts';
import type { Platform } from '../../directory.ts';
import { html } from '../html.ts';

const PAGE_SIZE = 60;

function siteName(url: string) {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

function platformRow(p: Platform, connected: boolean, back: string) {
  return html`
<div class="card" data-platform="${p.id}" data-connected="${String(connected)}">
  <div class="row">
    <a href="/platforms/${p.id}"><strong>${p.name}</strong></a>
    ${p.country ? html`<span class="muted">${p.country}</span>` : ''}
    ${p.categories.map((c) => html`<span class="tag">${c}</span>`)}
    ${p.url ? html`<a href="${p.url}" rel="noopener" class="muted">${siteName(p.url)}</a>` : ''}
    <form class="inline" method="post" action="/connect/${p.id}${connected ? '/disconnect' : ''}" style="margin-left:auto">
      <input type="hidden" name="back" value="${back}">
      <button>${connected ? 'Disconnect' : 'Connect'}</button>
    </form>
  </div>
  <div class="muted">${p.directoryDescription}</div>
</div>`;
}

export async function connectPage(core: Core, account: Account, q: Record<string, string>) {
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
  const back = `/connect?${params}`;
  const pageLink = (o: number) => `/connect?${new URLSearchParams([...params, ['offset', String(o)]])}`;

  return html`
<h1>Connect your platforms</h1>
<p class="muted">Connecting is a statement that you use a platform. Data arrives when a Claude session pushes a capsule over MCP.</p>
<form method="get" action="/connect" class="row">
  <input name="query" placeholder="Search by name" value="${q.query ?? ''}">
  <select name="country"><option value="">Any country</option>${countries.map((c) => html`<option ${c === q.country ? 'selected' : ''}>${c}</option>`)}</select>
  <select name="category"><option value="">Any category</option>${categories.map((c) => html`<option ${c === q.category ? 'selected' : ''}>${c}</option>`)}</select>
  <label><input type="checkbox" name="show_all" value="1" ${includeHidden ? 'checked' : ''}> Show shops, tools and closed platforms</label>
  <button>Filter</button>
</form>
${global.platforms.length ? html`<h2>Global</h2>${global.platforms.map((p) => platformRow(p, connected.has(p.id), back))}` : ''}
<h2>European <span class="muted">(${european.total})</span></h2>
${european.platforms.map((p) => platformRow(p, connected.has(p.id), back))}
<p class="row">
  ${offset > 0 ? html`<a href="${pageLink(Math.max(0, offset - PAGE_SIZE))}">Previous</a>` : ''}
  ${offset + PAGE_SIZE < european.total ? html`<a href="${pageLink(offset + PAGE_SIZE)}">Next</a>` : ''}
</p>
<p><a href="/now">Continue</a></p>`;
}

export async function platformPage(core: Core, account: Account, id: string) {
  const p = await core.directory.get(id);
  const connected = await core.connections.isConnected(account.id, id);
  const c = p.card;
  const apps = c ? Object.entries(c.apps).filter(([, v]) => v).map(([k]) => k) : [];
  return html`
<h1>${p.name}</h1>
<p class="row">
  ${p.url ? html`<a href="${p.url}" rel="noopener">${p.url}</a>` : ''}
  ${p.country ? html`<span class="muted">${p.country}</span>` : ''}
  ${p.categories.map((cat) => html`<span class="tag">${cat}</span>`)}
</p>
${c
    ? html`
<p>${c.summary}</p>
<p><strong>For:</strong> ${c.audience}</p>
<p><strong>Features:</strong> ${c.features.join(', ')}</p>
<p><strong>Languages:</strong> ${c.languages.join(', ') || 'unknown'} · <strong>Apps:</strong> ${apps.join(', ') || 'unknown'} · <strong>Status:</strong> ${c.status}</p>
<p><strong>Data you'd have there:</strong> ${c.capsule_sections.join(', ') || 'unknown'}</p>
${c.signup_url ? html`<p><a href="${c.signup_url}" rel="noopener">Sign up or download</a></p>` : ''}`
    : html`<p>${p.directoryDescription}</p><p class="muted">Gateway couldn't read this platform's site, so it has no card.</p>`}
<form method="post" action="/connect/${p.id}${connected ? '/disconnect' : ''}">
  <input type="hidden" name="back" value="/platforms/${p.id}">
  <button>${connected ? 'Disconnect' : 'Connect'}</button>
</form>`;
}
