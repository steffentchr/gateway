import type { Account } from '../../auth/accounts.ts';
import type { Core } from '../../core.ts';
import { html } from '../html.ts';

export async function mePage(core: Core, account: Account) {
  const coreProfile = await core.coreProfiles.get(account.id);
  return html`
<h1>Core profile</h1>
<p class="muted">Who you are across your platforms, written by the LLM from your capsules. Your edits are kept on top and win where they disagree.</p>
<div class="card" data-generated-profile>${coreProfile.generated || html`<span class="muted">Not written yet. It appears after your first capsule push.</span>`}</div>
${coreProfile.generatedAt ? html`<p class="muted">Written ${coreProfile.generatedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC</p>` : ''}
<form method="post" action="/me">
  <p><label>Your edits<br><textarea name="edits">${coreProfile.edits}</textarea></label></p>
  <button>Save</button>
</form>`;
}
