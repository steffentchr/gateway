import type { Account } from '../../auth/accounts.ts';
import type { Core } from '../../core.ts';
import { html } from '../html.ts';

export async function mePage(core: Core, account: Account) {
  const profile = await core.profiles.get(account.id);
  return html`
<h1>Core profile</h1>
<p class="muted">Who you are across your platforms, written by the LLM from your capsules. Your edits are kept on top and win where they disagree.</p>
<div class="card" data-generated-profile>${profile.generated || html`<span class="muted">Not written yet. It appears after your first capsule push.</span>`}</div>
${profile.generatedAt ? html`<p class="muted">Written ${profile.generatedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC</p>` : ''}
<form method="post" action="/me">
  <p><label>Your edits<br><textarea name="edits">${profile.edits}</textarea></label></p>
  <button>Save</button>
</form>`;
}
