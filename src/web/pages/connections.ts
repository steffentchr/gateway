import type { Account } from '../../auth/accounts.ts';
import type { Core } from '../../core.ts';
import { html } from '../html.ts';

const COUNTED = ['posts', 'feed', 'groups', 'events', 'contacts'] as const;

export async function connectionsPage(core: Core, account: Account) {
  const [connections, summaries] = await Promise.all([core.connections.list(account.id), core.capsules.summaries(account.id)]);
  const pushed = new Map(summaries.map((s) => [s.platformId, s.pushedAt]));
  const platforms = await Promise.all(connections.map((c) => core.directory.get(c.platformId)));

  return html`
<h1>Connections</h1>
${connections.length === 0
    ? html`<p>No platforms connected yet. <a href="/connect">Connect some</a>.</p>`
    : html`<p class="muted">A capsule arrives when a Claude session pushes it over <a href="/mcp">MCP</a>.</p>`}
${platforms.map((p) => {
    const pushedAt = pushed.get(p.id);
    return html`
<div class="card row" data-connection="${p.id}" data-has-capsule="${String(Boolean(pushedAt))}">
  <strong>${p.name}</strong>
  ${pushedAt
      ? html`<span class="muted">last pushed ${pushedAt.toISOString().slice(0, 16).replace('T', ' ')} UTC</span> <a href="/connections/${p.id}/capsule">View capsule</a>`
      : html`<span class="muted">no capsule yet</span>`}
  <form class="inline" method="post" action="/connections/${p.id}/disconnect" style="margin-left:auto">
    ${pushedAt ? html`<label><input type="checkbox" name="delete_capsule" value="1"> delete capsule</label>` : ''}
    <button>Disconnect</button>
  </form>
</div>`;
  })}`;
}

export async function capsulePage(core: Core, account: Account, platformId: string) {
  const [platform, capsule] = await Promise.all([core.directory.get(platformId), core.capsules.get(account.id, platformId)]);
  const counts = COUNTED.map((s) => `${s}: ${capsule[s] === undefined ? 'not pushed' : capsule[s]!.length}`).join(' · ');
  return html`
<h1>${platform.name} capsule</h1>
<p class="muted">Pushed ${capsule.pushed_at} · ${counts}</p>
${capsule.identity ? html`<p><strong>${capsule.identity.display_name}</strong> (${capsule.identity.username})</p>` : ''}
<form method="post" action="/connections/${platform.id}/capsule/delete"><button>Delete capsule</button></form>
<pre>${JSON.stringify(capsule, null, 2)}</pre>`;
}
