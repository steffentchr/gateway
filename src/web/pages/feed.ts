import type { Account } from '../../auth/accounts.ts';
import type { Core } from '../../core.ts';
import type { Signal } from '../../generation/engine.ts';
import { html } from '../html.ts';
import type { PageResult } from '../page.ts';
import { recommendationCard } from './explore.ts';

function signalCard(s: Signal, platformNames: Map<string, string>) {
  const first = s.posts[0];
  return html`
<div class="card" data-signal>
  <div class="meta">${platformNames.get(first.platform_id) ?? first.platform_id} · ${first.created_at.slice(0, 10)}</div>
  <div class="row" style="margin:4px 0">${s.kind === 'digest' ? html`<span class="tag ai">digest · AI</span>` : ''}<h3>${s.title}</h3></div>
  ${s.summary ? html`<p class="small">${s.summary}</p>` : ''}
  ${s.posts.map(
    (p) => html`<div class="small"><a href="${p.url}" rel="noopener">${platformNames.get(p.platform_id) ?? p.platform_id}</a> · ${p.author}${p.text ? html`: ${p.text.slice(0, 200)}` : ''}</div>`,
  )}
  <details><summary>Why this?</summary><p class="small">${s.reason}</p></details>
  <form method="post" action="/now/done" style="margin-top:8px">
    ${s.posts.map((p) => html`<input type="hidden" name="posts" value="${p.platform_id}:${p.native_id}">`)}<button class="btn-sm">Done</button>
  </form>
</div>`;
}

export async function feedPage(core: Core, account: Account): Promise<PageResult> {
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

  return {
    title: 'Feed',
    tab: 'feed',
    body: html`
<div class="eyebrow">Mood</div>
<h1>${results.mood.name}</h1>
<div class="chips">
  ${moods.map((m) =>
    m.id === results.mood.id
      ? html`<span class="chip on">${m.name}</span>`
      : html`<form class="inline" method="post" action="/moods/${m.id}/current"><input type="hidden" name="back" value="/feed"><button class="chip">${m.name}</button></form>`,
  )}
  <a class="chip" href="/moods">Edit moods</a>
</div>
<div class="row meta">
  ${results.generatedAt ? html`Updated ${results.generatedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC` : 'Not generated yet'}
  ${results.stale ? html`<span class="tag" data-stale>capsules changed</span>` : ''}
  ${results.running ? html`<span class="tag ai">generating…</span>` : ''}
  <form class="inline end" method="post" action="/now/refresh"><button class="btn-sm">Refresh</button></form>
</div>
${results.lastError ? html`<p class="error small">The last run failed: ${results.lastError}</p>` : ''}
${summaries.length === 0
    ? html`<div class="card" data-empty="no-capsules"><p>No capsules yet. Create an MCP token in your <a href="/account">account</a> and have a Claude session push your data from the platforms you use.</p></div>`
    : results.signals.length === 0 && results.recommendations.length === 0
      ? html`<p class="muted">Nothing to show for this mood${results.generatedAt ? '' : ' yet'}.</p>`
      : results.signals.map((s) => signalCard(s, platformNames))}
${results.recommendations.length
    ? html`<div class="eyebrow ai">Suggested by your agent · AI</div>${results.recommendations.map((r) => recommendationCard(r, platformNames, '/feed'))}`
    : ''}
${summaries.length ? html`<p class="end-note">That's everything for now. No endless scroll.</p>` : ''}`,
  };
}
