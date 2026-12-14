import type { Account } from '../../auth/accounts.ts';
import type { Core } from '../../core.ts';
import { html } from '../html.ts';
import type { PageResult } from '../page.ts';

const COUNTED = ['posts', 'feed', 'groups', 'events', 'contacts'] as const;

export async function capsulePage(core: Core, account: Account, platformId: string): Promise<PageResult> {
  const [platform, capsule] = await Promise.all([core.directory.get(platformId), core.capsules.get(account.id, platformId)]);
  return {
    title: `${platform.name} capsule`,
    tab: 'explore',
    back: '/explore',
    body: html`
<div class="eyebrow">Capsule · pushed ${capsule.pushed_at.slice(0, 16).replace('T', ' ')} UTC</div>
<h1>${platform.name}</h1>
${capsule.identity ? html`<p><strong>${capsule.identity.display_name}</strong> <span class="muted">${capsule.identity.username}</span></p>` : ''}
<div class="stats">${COUNTED.map((s) => html`<div class="stat"><strong>${capsule[s] === undefined ? '–' : capsule[s]!.length}</strong><span class="muted small">${s}${capsule[s] === undefined ? ', not pushed' : ''}</span></div>`)}</div>
<details style="margin-top:16px"><summary>The capsule as stored</summary><pre>${JSON.stringify(capsule, null, 2)}</pre></details>
<form method="post" action="/connections/${platform.id}/capsule/delete" style="margin-top:16px"><button class="btn-sm">Delete capsule</button></form>
<form method="post" action="/connections/${platform.id}/disconnect" style="margin-top:8px">
  <label class="row small"><input type="checkbox" name="delete_capsule" value="1"> Delete the capsule too</label>
  <button class="btn-sm">Disconnect ${platform.name}</button>
</form>`,
  };
}
