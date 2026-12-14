import type { Account } from '../../auth/accounts.ts';
import type { Core } from '../../core.ts';
import { formatWindow } from '../../moods.ts';
import { html } from '../html.ts';
import type { PageResult } from '../page.ts';

// The algorithm controls: change the current mood in your own words, its close-friends switch,
// the account's layout, and the list of moods.
export async function controlsPage(core: Core, account: Account, proposal?: { change: string; prompt: string }): Promise<PageResult> {
  const [moods, current] = await Promise.all([core.moods.list(account.id), core.moods.current(account.id)]);
  return {
    title: 'Algorithm controls',
    tab: 'feed',
    back: '/feed',
    body: html`
<div class="eyebrow">Your algorithm · ${current.name}</div>
<h1>Make your feed yours.</h1>
${proposal
    ? html`<div class="card ai" data-proposal>
  <div class="eyebrow ai" style="margin-top:0">Rewritten by your agent · AI</div>
  <p class="muted small">You asked: ${proposal.change}</p>
  <p class="small"><strong>Before</strong><br>${current.prompt}</p>
  <form method="post" action="/feed/controls/save">
    <input type="hidden" name="mood_id" value="${current.id}">
    <label class="field"><span class="field-label">After</span><textarea name="prompt">${proposal.prompt}</textarea></label>
    <div class="row"><button class="btn-sm primary">Save</button><a class="btn-sm" href="/feed/controls">Cancel</a></div>
  </form>
</div>`
    : html`<form method="post" action="/feed/controls/rewrite">
  <label class="field"><span class="field-label">What would you like to change?</span>
    <textarea name="change" placeholder="Less work content after 18:00. More music, friends and things happening around me." required></textarea></label>
  <button class="btn-sm primary">Apply</button>
</form>`}

<form method="post" action="/feed/controls/prioritise">
  <input type="hidden" name="mood_id" value="${current.id}">
  <input type="hidden" name="on" value="${current.prioritiseCloseFriends ? '0' : '1'}">
  <label class="check"><input type="checkbox" ${current.prioritiseCloseFriends ? 'checked' : ''} onchange="this.form.submit()">
    <span><strong>Prioritise close friends</strong><br><span class="muted small">In ${current.name}, close friends go to the top.</span></span></label>
  <noscript><button class="btn-sm">${current.prioritiseCloseFriends ? 'Turn off' : 'Turn on'}</button></noscript>
</form>

<div class="eyebrow">Layout</div>
<form method="post" action="/feed/layout" class="chips">
  ${(['cards', 'compact', 'people'] as const).map(
    (l) => html`<button class="chip ${account.layout === l ? 'on' : ''}" name="layout" value="${l}">${{ cards: 'Cards', compact: 'Compact', people: 'People first' }[l]}</button>`,
  )}
</form>

<div class="eyebrow">Your moods</div>
${moods.map(
    (m) => html`
<div class="card" data-mood="${m.id}" data-current="${String(m.id === current.id)}">
  <div class="row"><strong>${m.name}</strong>${m.id === current.id ? html`<span class="tag ok">current</span>` : ''}
    <a class="btn-sm end" href="/moods/${m.id}">Edit</a></div>
  ${m.windows.length ? html`<div class="chips">${m.windows.map((w) => html`<span class="tag">${formatWindow(w)}</span>`)}</div>` : ''}
  <div class="muted small">${m.prompt}</div>
</div>`,
  )}
<details><summary>New mood</summary>
<form method="post" action="/moods">
  <label class="field"><span class="field-label">Name</span><input name="name" required></label>
  <label class="field"><span class="field-label">What should this mood show you?</span><textarea name="prompt" required></textarea></label>
  <label class="field"><span class="field-label">Windows, one per line</span><textarea name="windows" style="min-height:3em" placeholder="mon tue wed thu fri 07:00-09:00"></textarea></label>
  <button class="btn-sm primary">Create mood</button>
</form></details>
<p class="muted small">Windows use your time zone, ${current.timeZone}. <a href="/account#time-zone">Change it</a>.</p>`,
  };
}
