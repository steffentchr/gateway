import type { Account } from '../../auth/accounts.ts';
import type { Core } from '../../core.ts';
import { formatWindow, type Mood } from '../../moods.ts';
import { html } from '../html.ts';
import type { PageResult } from '../page.ts';

function moodForm(action: string, mood?: Mood) {
  return html`
<form method="post" action="${action}">
  <label class="field"><span class="field-label">Name</span><input name="name" value="${mood?.name ?? ''}" required></label>
  <label class="field"><span class="field-label">What should this mood show you?</span><textarea name="prompt" required>${mood?.prompt ?? ''}</textarea></label>
  <label class="field"><span class="field-label">Windows, one per line</span>
    <textarea name="windows" style="min-height:3em" placeholder="mon tue wed thu fri 07:00-09:00">${(mood?.windows ?? []).map(formatWindow).join('\n')}</textarea></label>
  <button class="btn-sm primary">${mood ? 'Save' : 'Create mood'}</button>
</form>`;
}

export async function moodsPage(core: Core, account: Account): Promise<PageResult> {
  const [moods, current] = await Promise.all([core.moods.list(account.id), core.moods.current(account.id)]);
  return { title: 'Moods', tab: 'feed', back: '/feed', body: html`
<div class="eyebrow">Your moods</div>
<h1>Moods</h1>
<p class="muted small">Windows use your time zone, ${current.timeZone}. <a href="/account#time-zone">Change it</a>.</p>
${moods.map(
    (m) => html`
<div class="card" data-mood="${m.id}" data-current="${String(m.id === current.id)}">
  <div class="row">
    <strong>${m.name}</strong>
    ${m.id === current.id ? html`<span class="tag ok">current</span>` : ''}
    <span class="end row">
      ${m.id === current.id ? '' : html`<form class="inline" method="post" action="/moods/${m.id}/current"><button class="btn-sm">Switch to</button></form>`}
      <a class="btn-sm" href="/moods/${m.id}">Edit</a>
    </span>
  </div>
  <div class="chips">${m.windows.map((w) => html`<span class="tag">${formatWindow(w)}</span>`)}</div>
  <div class="muted small">${m.prompt}</div>
</div>`,
  )}
<h2>New mood</h2>
${moodForm('/moods')}` };
}

export async function moodEditPage(core: Core, account: Account, moodId: number): Promise<PageResult> {
  const mood = await core.moods.get(account.id, moodId);
  return { title: mood.name, tab: 'feed', back: '/moods', body: html`
<div class="eyebrow">Mood</div>
<h1>${mood.name}</h1>
${moodForm(`/moods/${mood.id}`, mood)}
<form method="post" action="/moods/${mood.id}/delete" style="margin-top:12px"><button class="btn-sm">Delete mood</button></form>` };
}
