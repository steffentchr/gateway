import type { Account } from '../../auth/accounts.ts';
import type { Core } from '../../core.ts';
import type { Recommendation, Signal } from '../../generation/engine.ts';
import { html } from '../html.ts';

function signalCard(s: Signal, platformNames: Map<string, string>) {
  return html`
<div class="card" data-signal>
  <div class="row"><strong>${s.title}</strong>${s.kind === 'digest' ? html`<span class="tag">digest</span>` : ''}
    <form class="inline" method="post" action="/now/done" style="margin-left:auto">
      ${s.posts.map((p) => html`<input type="hidden" name="posts" value="${p.platform_id}:${p.native_id}">`)}<button>Done</button>
    </form>
  </div>
  ${s.summary ? html`<p>${s.summary}</p>` : ''}
  <p class="muted">${s.reason}</p>
  ${s.posts.map(
    (p) => html`<div><a href="${p.url}" rel="noopener">${platformNames.get(p.platform_id) ?? p.platform_id}</a> · ${p.author}${p.text ? html`: ${p.text.slice(0, 200)}` : ''}</div>`,
  )}
</div>`;
}

function recommendationCard(r: Recommendation, platformNames: Map<string, string>) {
  const where = platformNames.get(r.platform_id) ?? r.platform_id;
  return html`
<div class="card" data-recommendation="${r.id}">
  <div class="row">
    <span class="tag">${r.kind}</span>
    ${r.url ? html`<a href="${r.url}" rel="noopener"><strong>${r.name}</strong></a>` : html`<strong>${r.name}</strong>`}
    ${r.kind === 'platform' ? '' : html`<span class="muted">on ${where}</span>`}
    ${r.verified ? '' : html`<span class="tag" title="From the model's own knowledge; the link is a search">unverified</span>`}
    ${r.already_connected ? html`<span class="tag" title="You're connected already; this is someone to reach out to">already connected</span>` : ''}
    <span class="row" style="margin-left:auto">
      ${r.ref && r.matched_from
        ? html`<form class="inline" method="post" action="/now/mismatch"><input type="hidden" name="person_a" value="${r.ref}"><input type="hidden" name="person_b" value="${r.matched_from.ref}"><button>Not the same person</button></form>`
        : ''}
      <form class="inline" method="post" action="/now/dismiss"><input type="hidden" name="recommendation_id" value="${r.id}"><button>Dismiss</button></form>
    </span>
  </div>
  ${r.matched_from ? html`<div class="muted">You know them on ${platformNames.get(r.matched_from.platform_id) ?? r.matched_from.platform_id} as ${r.matched_from.name}</div>` : ''}
  <p class="muted">${r.reason}</p>
</div>`;
}

export async function nowPage(core: Core, account: Account) {
  const [results, moods, summaries] = await Promise.all([
    core.generation.results(account.id),
    core.moods.list(account.id),
    core.capsules.summaries(account.id),
  ]);
  const platformIds = [
    ...new Set([
      ...results.signals.flatMap((s) => s.posts.map((p) => p.platform_id)),
      ...results.recommendations.flatMap((r) => [r.platform_id, ...(r.matched_from ? [r.matched_from.platform_id] : [])]),
    ]),
  ];
  const platformNames = new Map((await Promise.all(platformIds.map((id) => core.directory.get(id)))).map((p) => [p.id, p.name]));

  return html`
<div class="row">
  <h1 style="margin-right:auto">${results.mood.name}</h1>
  ${moods
    .filter((m) => m.id !== results.mood.id)
    .map((m) => html`<form class="inline" method="post" action="/moods/${m.id}/current"><input type="hidden" name="back" value="/now"><button>${m.name}</button></form>`)}
</div>
<p class="muted row">
  ${results.generatedAt ? html`Generated ${results.generatedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC` : 'Not generated yet'}
  ${results.stale ? html`<span class="tag" data-stale>capsules changed since</span>` : ''}
  ${results.running ? html`<span class="tag">generating…</span>` : ''}
  <form class="inline" method="post" action="/now/refresh"><button>Refresh</button></form>
</p>
${results.lastError ? html`<p class="error">The last run failed: ${results.lastError}</p>` : ''}
${summaries.length === 0
    ? html`<div class="card" data-empty="no-capsules"><p>No capsules yet. Connect a Claude session on the <a href="/mcp">MCP page</a> and have it push your data from the platforms you use.</p></div>`
    : results.signals.length === 0 && results.recommendations.length === 0
      ? html`<p class="muted">Nothing to show for this mood${results.generatedAt ? '' : ' yet'}.</p>`
      : results.signals.length === 0
        ? ''
      : html`<h2>Signals</h2>${results.signals.map((s) => signalCard(s, platformNames))}`}
${results.recommendations.length ? html`<h2>Recommendations</h2>${results.recommendations.map((r) => recommendationCard(r, platformNames))}` : ''}`;
}
