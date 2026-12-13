import type { Account } from '../../auth/accounts.ts';
import type { Core } from '../../core.ts';
import { formatWindow, type Mood } from '../../moods.ts';
import { html } from '../html.ts';

function moodForm(action: string, mood?: Mood) {
  return html`
<form method="post" action="${action}">
  <p><label>Name<br><input name="name" value="${mood?.name ?? ''}" required></label></p>
  <p><label>Prompt: what should this mood show you?<br><textarea name="prompt" required>${mood?.prompt ?? ''}</textarea></label></p>
  <p><label>Windows, one per line, e.g. <code>mon tue wed thu fri 07:00-09:00</code><br>
    <textarea name="windows" style="min-height:3em">${(mood?.windows ?? []).map(formatWindow).join('\n')}</textarea></label></p>
  <button>${mood ? 'Save' : 'Create mood'}</button>
</form>`;
}

export async function moodsPage(core: Core, account: Account) {
  const [moods, current] = await Promise.all([core.moods.list(account.id), core.moods.current(account.id)]);
  return html`
<h1>Moods</h1>
<p class="muted">Windows use your time zone, ${current.timeZone}. <a href="#time-zone">Change it</a>.</p>
${moods.map(
    (m) => html`
<div class="card" data-mood="${m.id}" data-current="${String(m.id === current.id)}">
  <div class="row">
    <strong>${m.name}</strong>
    ${m.id === current.id ? html`<span class="tag">current</span>` : ''}
    ${m.windows.map((w) => html`<span class="tag">${formatWindow(w)}</span>`)}
    <span style="margin-left:auto" class="row">
      ${m.id === current.id ? '' : html`<form class="inline" method="post" action="/moods/${m.id}/current"><button>Switch to</button></form>`}
      <a href="/moods/${m.id}">Edit</a>
    </span>
  </div>
  <div class="muted">${m.prompt}</div>
</div>`,
  )}
<h2>New mood</h2>
${moodForm('/moods')}
<h2 id="time-zone">Time zone</h2>
<form method="post" action="/moods/time-zone" class="row">
  <input name="time_zone" value="${current.timeZone}">
  <button>Save</button>
</form>`;
}

export async function moodEditPage(core: Core, account: Account, moodId: number) {
  const mood = await core.moods.get(account.id, moodId);
  return html`
<h1>${mood.name}</h1>
${moodForm(`/moods/${mood.id}`, mood)}
<form method="post" action="/moods/${mood.id}/delete"><button>Delete mood</button></form>`;
}
