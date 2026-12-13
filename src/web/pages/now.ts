import type { Account } from '../../auth/accounts.ts';
import type { Core } from '../../core.ts';
import type { Signal } from '../../generation/engine.ts';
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

export async function nowPage(core: Core, account: Account) {
  const [results, moods, summaries] = await Promise.all([
    core.generation.results(account.id),
    core.moods.list(account.id),
    core.capsules.summaries(account.id),
  ]);
  const platformIds = [...new Set(results.signals.flatMap((s) => s.posts.map((p) => p.platform_id)))];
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
    : results.signals.length === 0
      ? html`<p class="muted">Nothing to show for this mood${results.generatedAt ? '' : ' yet'}.</p>`
      : html`<h2>Signals</h2>${results.signals.map((s) => signalCard(s, platformNames))}`}`;
}
