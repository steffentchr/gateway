import type { Account } from '../../auth/accounts.ts';
import type { Core } from '../../core.ts';
import type { Signal } from '../../generation/engine.ts';
import { localTime } from '../../moods.ts';
import { html } from '../html.ts';
import type { PageResult } from '../page.ts';
import type { Person } from '../../people/people.ts';
import { recommendationCard } from './explore.ts';
import { when } from '../format.ts';

const DAY_NAMES: Record<string, string> = { sat: 'Saturday', sun: 'Sunday' };

// Rebuild's greeting: weekend daytime gets the day, otherwise the time of day, in the account's time zone.
export function greeting(at: Date, timeZone: string, name?: string) {
  const { time, day } = localTime(at, timeZone);
  const hour = Number(time.slice(0, 2));
  const text =
    DAY_NAMES[day] && hour >= 9 && hour < 18
      ? `Happy ${DAY_NAMES[day]}`
      : hour >= 4 && hour < 12
        ? 'Good morning'
        : hour >= 12 && hour < 18
          ? 'Good afternoon'
          : 'Good evening';
  return name ? `${text}, ${name}.` : `${text}.`;
}

const TYPE_LABEL: Record<string, string> = { needs_help: 'needs help' };

interface CardContext {
  platformNames: Map<string, string>;
  byRef: Map<string, Person>;
  compact: boolean;
  now: Date;
  timeZone: string;
}

function authorOf(p: Signal['posts'][number], byRef: Map<string, Person>) {
  const person = p.author_ref ? byRef.get(p.author_ref) : undefined;
  return person ? html`<a href="/people/${person.id}">${person.displayName}</a>` : p.author;
}

function neverMissButton(s: Signal, byRef: Map<string, Person>) {
  const author = s.posts.find((p) => p.author_ref);
  if (!author?.author_ref) return '';
  const person = byRef.get(author.author_ref);
  if (person?.neverMiss) return '';
  const name = person?.displayName ?? author.author;
  return html`<form class="inline" method="post" action="/people/never-miss">
  <input type="hidden" name="ref" value="${author.author_ref}"><input type="hidden" name="name" value="${name}">
  <button class="btn-sm">Never miss ${name}</button></form>`;
}

function signalCard(s: Signal, ctx: CardContext) {
  const { platformNames, byRef, compact } = ctx;
  const first = s.posts[0];
  return html`
<div class="card${compact ? ' compact' : ''}" data-signal data-type="${s.type ?? 'post'}">
  <div class="row meta">${platformNames.get(first.platform_id) ?? first.platform_id} · ${when(first.created_at, ctx.now, ctx.timeZone)}
    <span class="tag end ${s.kind === 'digest' ? 'ai' : ''}">${s.kind === 'digest' ? 'digest · AI' : (TYPE_LABEL[s.type] ?? s.type ?? 'post')}</span></div>
  <h3 style="margin:4px 0">${s.title}</h3>
  ${s.summary && !compact ? html`<p class="small">${s.summary}</p>` : ''}
  ${(compact ? s.posts.slice(0, 1) : s.posts).map(
    (p) => html`<div class="small"><a href="${p.url}" rel="noopener">${platformNames.get(p.platform_id) ?? p.platform_id}</a> · ${authorOf(p, byRef)}${p.text ? html`: ${p.text.slice(0, 200)}` : ''}</div>`,
  )}
  <details><summary>Why this?</summary><p class="small">${s.reason}</p></details>
  <div class="row" style="margin-top:8px">
    <form class="inline" method="post" action="/feed/done">
      ${s.posts.map((p) => html`<input type="hidden" name="posts" value="${p.platform_id}:${p.native_id}">`)}<button class="btn-sm">Done</button>
    </form>
    ${neverMissButton(s, byRef)}
    <form class="inline" method="post" action="/agent/handle">
      ${s.posts.map((p) => html`<input type="hidden" name="posts" value="${p.platform_id}:${p.native_id}">`)}<button class="btn-sm">Let my agent handle this</button>
    </form>
  </div>
</div>`;
}

// People first: the LLM's order is kept within each person, people in order of their first signal.
function peopleFirst(signals: Signal[], byRef: Map<string, Person>): [string, Signal[]][] {
  const groups = new Map<number, [string, Signal[]]>();
  const rest: Signal[] = [];
  for (const s of signals) {
    const person = s.posts.map((p) => (p.author_ref ? byRef.get(p.author_ref) : undefined)).find(Boolean);
    if (person) groups.set(person.id, [person.displayName, [...(groups.get(person.id)?.[1] ?? []), s]]);
    else rest.push(s);
  }
  return [...groups.values(), ...(rest.length ? ([['Everything else', rest]] as [string, Signal[]][]) : [])];
}

export async function feedPage(core: Core, account: Account): Promise<PageResult> {
  const [results, moods, summaries, capsules, people] = await Promise.all([
    core.generation.results(account.id),
    core.moods.list(account.id),
    core.capsules.summaries(account.id),
    core.capsules.all(account.id),
    core.people.list(account.id),
  ]);
  const byRef = new Map(people.flatMap((p) => p.contacts.map((c) => [c.ref, p] as const)));
  const card = (s: Signal, compactCard = account.layout === 'compact') =>
    signalCard(s, { platformNames, byRef, compact: compactCard, now: core.now(), timeZone: account.timeZone });
  const name = capsules.find((c) => c.identity)?.identity?.display_name.split(' ')[0];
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
<h1>${greeting(core.now(), account.timeZone, name)}</h1>
<div class="row"><div class="eyebrow" style="margin:0">Mood · ${results.mood.name}</div><a class="btn-sm end" href="/feed/controls">Algorithm controls</a></div>
<div class="chips">
  ${moods.map((m) =>
    m.id === results.mood.id
      ? html`<span class="chip on">${m.name}</span>`
      : html`<form class="inline" method="post" action="/moods/${m.id}/current"><input type="hidden" name="back" value="/feed"><button class="chip">${m.name}</button></form>`,
  )}
</div>
<div class="row meta">
  ${results.generatedAt ? html`Updated ${results.generatedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC` : 'Not generated yet'}
  ${results.stale ? html`<span class="tag" data-stale>capsules changed</span>` : ''}
  ${results.running ? html`<span class="tag ai">generating…</span>` : ''}
  <form class="inline end" method="post" action="/feed/refresh"><button class="btn-sm">Refresh</button></form>
</div>
${results.lastError ? html`<p class="error small">The last run failed: ${results.lastError}</p>` : ''}
${results.summary
    ? html`<div class="card ai" data-summary><div class="eyebrow ai" style="margin-top:0">Your social world · ${results.mood.name}</div><p>${results.summary}</p><div class="meta">Summary written by your agent · AI</div></div>`
    : ''}
${summaries.length === 0
    ? html`<div class="card" data-empty="no-capsules"><p>No capsules yet. Create an MCP token in your <a href="/account">account</a> and have a Claude session push your data from the platforms you use.</p></div>`
    : results.signals.length === 0 && results.recommendations.length === 0
      ? html`<p class="muted">Nothing to show for this mood${results.generatedAt ? '' : ' yet'}.</p>`
      : account.layout === 'people'
        ? peopleFirst(results.signals, byRef).map(
            ([name, signals]) => html`<div data-person-group="${name}"><div class="eyebrow">${name}</div>${signals.map((s) => card(s, false))}</div>`,
          )
        : results.signals.map((s) => card(s))}
${results.recommendations.length
    ? html`<div class="eyebrow ai">Recommended by your agent · AI</div>${results.recommendations.map((r) => recommendationCard(r, platformNames, '/feed'))}`
    : ''}
${summaries.length ? html`<p class="end-note">That's everything for now. No endless scroll.</p>` : ''}`,
  };
}
