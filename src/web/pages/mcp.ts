import type { Request } from 'express';
import type { Account } from '../../auth/accounts.ts';
import type { Core } from '../../core.ts';
import { html } from '../html.ts';

export async function mcpPage(core: Core, account: Account, req: Request, newToken?: string) {
  const endpoint = `${req.protocol}://${req.get('host')}/mcp`;
  const tokens = await core.tokens.list(account.id);
  const snippet = `claude mcp add --transport http gateway ${endpoint} --header "Authorization: Bearer ${newToken ?? '<your token>'}"`;
  return html`
<h1>MCP</h1>
<p>Connect a Claude session to your Gateway account. It can push capsules and do everything this site can.</p>
<p><strong>Endpoint:</strong> <code>${endpoint}</code></p>
${newToken
    ? html`<div class="card"><p>Your new token. Copy it now; it won't be shown again.</p><pre data-token="${newToken}">${newToken}</pre></div>`
    : ''}
<p>Add it to Claude Code:</p>
<pre>${snippet}</pre>
<h2>Tokens</h2>
<form method="post" action="/mcp/tokens" class="row">
  <input name="name" placeholder="Name, e.g. laptop">
  <button>Create token</button>
</form>
${tokens.map(
    (t) => html`
<div class="card row" data-token-id="${t.id}" data-token-name="${t.name}">
  <strong>${t.name}</strong>
  <span class="muted">created ${t.createdAt.toISOString().slice(0, 10)}</span>
  ${t.revokedAt
      ? html`<span class="tag">revoked</span>`
      : html`<form class="inline" method="post" action="/mcp/tokens/${t.id}/revoke"><button>Revoke</button></form>`}
</div>`,
  )}`;
}
