import type { Account } from '../../auth/accounts.ts';
import type { Core } from '../../core.ts';
import { html } from '../html.ts';
import type { PageResult } from '../page.ts';
import type { StoredNudge } from '../../agent/nudges.ts';
import { initials } from '../format.ts';

export function nudgeCard(n: StoredNudge, back: string) {
  return html`
<div class="card ai" data-nudge="${n.id}">
  <div class="row">${n.people.map((p) => html`<span class="avatar" title="${p.name}">${initials(p.name)}</span>`)}<h3 style="margin:0">${n.title}</h3>
    ${n.status === 'new' ? html`<span class="tag ai end">new</span>` : ''}</div>
  ${n.reason ? html`<p class="muted small">${n.reason}${n.mood ? ` · from ${n.mood}` : ''}</p>` : ''}
  <div class="eyebrow ai">Draft · AI</div>
  <pre style="font-family:var(--sans);font-size:14px">${n.draft}</pre>
  <div class="row">
    ${n.link ? html`<a class="btn-sm primary" href="${n.link}" rel="noopener">Open ↗</a>` : ''}
    <form class="inline" method="post" action="/agent/nudges/${n.id}/done"><input type="hidden" name="back" value="${back}"><button class="btn-sm">Done</button></form>
    <form class="inline" method="post" action="/agent/nudges/${n.id}/put-off"><input type="hidden" name="back" value="${back}"><button class="btn-sm">Not now</button></form>
  </div>
</div>`;
}

export async function agentPage(core: Core, account: Account): Promise<PageResult> {
  const [nudges, wishes] = await Promise.all([core.nudges.openNudges(account.id), core.wishes.list(account.id)]);
  await core.nudges.markSeen(account.id);
  const platformIds = [...new Set(wishes.map((w) => w.platformId).filter((id) => id !== null))];
  const names = new Map((await Promise.all(platformIds.map((id) => core.directory.get(id)))).map((p) => [p.id, p.name]));

  return {
    title: 'Agent',
    tab: 'agent',
    body: html`
<h1>Agent</h1>
<p class="lede">Works for you, on the rules you set. It prepares; you act. Gateway never sends or pays for anything.</p>

${nudges.length
    ? nudges.map((n) => nudgeCard(n, '/agent'))
    : html`<div class="card" data-empty="nudges"><p class="small">Nothing prepared right now. On any feed card, "Let my agent handle this" asks the agent to draft something for you.</p></div>`}

<div class="eyebrow">Your wishes</div>
<p class="muted small">What you'd like in your social life. Ticked wishes shape every mood.</p>
${wishes.map(
    (w) => html`
<form method="post" action="/agent/wishes/${w.id}" data-wish="${w.id}">
  <input type="hidden" name="active" value="${w.active ? '0' : '1'}">
  <label class="check"><input type="checkbox" ${w.active ? 'checked' : ''} onchange="this.form.submit()">
    <span style="flex:1">${w.text}${w.platformId ? html`<br><span class="muted small">Via ${names.get(w.platformId) ?? w.platformId}</span>` : ''}
      ${w.proposed && !w.active ? html`<span class="tag ai">proposed · AI</span>` : ''}</span>
    <noscript><button class="btn-sm">${w.active ? 'Untick' : 'Tick'}</button></noscript>
  </label>
</form>
<form method="post" action="/agent/wishes/${w.id}/remove" style="text-align:right"><button class="btn-sm">Remove</button></form>`,
  )}
<form method="post" action="/agent/wishes" class="row">
  <input name="text" placeholder="A language partner to practise Spanish in person, weekly" style="flex:1" required>
  <button class="btn-sm primary">Add</button>
</form>`,
  };
}
