import type { Account } from '../../auth/accounts.ts';
import type { Core } from '../../core.ts';
import type { Person } from '../../people/people.ts';
import { html } from '../html.ts';
import type { PageResult } from '../page.ts';
import { initials } from '../format.ts';
import { nudgeCard } from './agent.ts';
import { recommendationCard } from './explore.ts';
import { contactRef } from '../../refs.ts';

async function platformNames(core: Core, people: Person[]) {
  const ids = [...new Set(people.flatMap((p) => p.contacts.map((c) => c.platformId)))];
  return new Map((await Promise.all(ids.map((id) => core.directory.get(id)))).map((p) => [p.id, p.name]));
}

export async function peoplePage(core: Core, account: Account): Promise<PageResult> {
  const people = await core.people.list(account.id);
  const accounts = people.flatMap((p) => p.contacts).filter((c) => c.kind === 'contact').length;
  const names = await platformNames(core, people);
  return {
    title: 'People',
    tab: 'people',
    body: html`
<h1>People</h1>
${people.length
    ? html`<p class="lede">${people.length} people, not ${accounts} accounts. Follow one person, however many platforms they use.</p>
${people.map(
        (p) => html`
<a class="card row" href="/people/${p.id}" style="text-decoration:none" data-person="${p.id}">
  <span class="avatar">${initials(p.displayName)}</span>
  <span style="flex:1;min-width:0"><strong>${p.displayName}</strong><br><span class="muted small">${p.note || [...new Set(p.contacts.map((c) => names.get(c.platformId) ?? c.platformId))].join(' · ')}</span></span>
  ${p.closeFriend ? html`<span class="tag ok">close</span>` : ''}
  ${p.neverMiss ? html`<span class="tag">never miss</span>` : ''}
</a>`,
      )}`
    : html`<div class="card" data-empty="people"><p class="small">Your people appear here once a Claude session pushes contacts from your platforms. Gateway groups the same human across platforms into one person.</p></div>`}`,
  };
}

export async function personPage(core: Core, account: Account, personId: number): Promise<PageResult> {
  const [person, everyone, capsules, nudges, results] = await Promise.all([
    core.people.get(account.id, personId),
    core.people.list(account.id),
    core.capsules.all(account.id),
    core.nudges.openNudges(account.id),
    core.generation.results(account.id),
  ]);
  const names = await platformNames(core, [person]);
  const refs = new Set(person.contacts.map((c) => c.ref));
  const posts = capsules
    .flatMap((c) => (c.feed ?? []).filter((p) => refs.has(contactRef(c.platform, p.author.native_id))).map((p) => ({ platform: c.platform, post: p })))
    .sort((a, b) => b.post.created_at.localeCompare(a.post.created_at))
    .slice(0, 10);
  const others = everyone.filter((p) => p.id !== person.id);
  const theirNudges = nudges.filter((n) => n.people.some((p) => refs.has(p.ref)));
  const theirRecommendations = results.recommendations.filter((r) => r.person_id === person.id || (r.ref && refs.has(r.ref)));
  const back = `/people/${person.id}`;

  return {
    title: person.displayName,
    tab: 'people',
    back: '/people',
    body: html`
<div class="row"><span class="avatar">${initials(person.displayName)}</span><div class="eyebrow" style="margin:0">Person</div></div>
<h1>${person.displayName}</h1>

<form method="post" action="/people/${person.id}">
  <label class="field"><span class="field-label">Who they are to you</span><input name="note" value="${person.note}" placeholder="Padel partner since 2019"></label>
  <label class="check"><input type="checkbox" name="close_friend" value="1" ${person.closeFriend ? 'checked' : ''}><span><strong>Close friend</strong><br><span class="muted small">Moods that prioritise close friends put them first.</span></span></label>
  <label class="check"><input type="checkbox" name="never_miss" value="1" ${person.neverMiss ? 'checked' : ''}><span><strong>Never miss</strong><br><span class="muted small">Everything they post reaches your feed, in every mood.</span></span></label>
  <button class="btn-sm primary">Save</button>
</form>

<div class="eyebrow">On ${person.contacts.length} platform${person.contacts.length === 1 ? '' : 's'}</div>
${person.contacts.map(
    (c) => html`
<div class="card compact row" data-contact="${c.ref}">
  <span><strong>${names.get(c.platformId) ?? c.platformId}</strong> · ${c.profileUrl ? html`<a href="${c.profileUrl}" rel="noopener">${c.name}</a>` : c.name}${c.kind === 'author' ? html` <span class="tag">not followed</span>` : ''}</span>
  ${person.contacts.length > 1
      ? html`<form class="inline end" method="post" action="/people/${person.id}/split"><input type="hidden" name="contact_ref" value="${c.ref}"><button class="btn-sm" title="This contact is someone else">Not them</button></form>`
      : ''}
</div>`,
  )}
${others.length
    ? html`<details><summary>Same human as someone else?</summary>
<form method="post" action="/people/${person.id}/merge" class="row" style="margin-top:8px">
  <select name="other_person_id" style="flex:1">${others.map((o) => html`<option value="${o.id}">${o.displayName}</option>`)}</select>
  <button class="btn-sm">Merge</button>
</form></details>`
    : ''}

${theirNudges.length || theirRecommendations.length
    ? html`<div class="eyebrow ai">From your agent · AI</div>
${theirNudges.map((n) => nudgeCard(n, back))}
${theirRecommendations.map((r) => recommendationCard(r, names, back))}`
    : ''}

<div class="eyebrow">Recent posts</div>
${posts.length
    ? posts.map(
        ({ platform, post }) => html`<div class="card compact"><div class="meta">${names.get(platform) ?? platform} · ${post.created_at.slice(0, 10)}</div>
<div class="small"><a href="${post.url}" rel="noopener">${(post.text ?? 'Open post').slice(0, 200)}</a></div></div>`,
      )
    : html`<p class="muted small">Nothing in your capsules' feeds from them yet.</p>`}`,
  };
}
