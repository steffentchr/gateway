import type { Request } from 'express';
import type { Account } from '../../auth/accounts.ts';
import type { Core } from '../../core.ts';
import { html } from '../html.ts';
import type { PageResult } from '../page.ts';

export async function accountPage(
  core: Core,
  account: Account,
  req: Request,
  extra: { newToken?: string; pendingEmail?: string; error?: string } = {},
): Promise<PageResult> {
  const [coreProfile, tokens] = await Promise.all([core.coreProfiles.get(account.id), core.tokens.list(account.id)]);
  const endpoint = `${req.protocol}://${req.get('host')}/mcp`;
  return {
    title: 'Account',
    back: '/feed',
    body: html`
<div class="eyebrow">Account</div>
<h1>${account.email}</h1>
${extra.error ? html`<p class="error">${extra.error}</p>` : ''}

<h2>Email</h2>
${extra.pendingEmail
    ? html`<form method="post" action="/account/email/confirm">
  <p class="small">We sent a code to <strong>${extra.pendingEmail}</strong>. It works for 10 minutes.</p>
  <input type="hidden" name="email" value="${extra.pendingEmail}">
  <label class="field"><span class="field-label">6-digit code</span><input name="code" inputmode="numeric" autocomplete="one-time-code" required></label>
  <button class="btn-sm primary">Change email</button>
</form>`
    : html`<form method="post" action="/account/email">
  <label class="field"><span class="field-label">New address</span><input name="email" type="email" placeholder="you@example.com" required></label>
  <button class="btn-sm">Send a code to the new address</button>
</form>`}

<h2 id="profile">Core profile</h2>
<p class="muted small">Who you are across your platforms, written by the LLM from your capsules. Your edits are kept on top and win where they disagree.</p>
<div class="card ai" data-generated-profile><div class="eyebrow ai">Written by your agent · AI</div>${coreProfile.generated || html`<span class="muted">Not written yet. It appears after your first capsule push.</span>`}</div>
<form method="post" action="/account/profile">
  <label class="field"><span class="field-label">Your edits</span><textarea name="edits">${coreProfile.edits}</textarea></label>
  <button class="btn-sm">Save</button>
</form>

<h2 id="layout">Layout</h2>
<form method="post" action="/feed/layout" class="chips">
  <input type="hidden" name="back" value="/account#layout">
  ${(['cards', 'compact', 'people'] as const).map(
    (l) => html`<button class="chip ${account.layout === l ? 'on' : ''}" name="layout" value="${l}">${{ cards: 'Cards', compact: 'Compact', people: 'People first' }[l]}</button>`,
  )}
</form>

<h2 id="time-zone">Time zone</h2>
<form method="post" action="/account/time-zone" class="row">
  <input name="time_zone" value="${account.timeZone}" style="flex:1"><button class="btn-sm">Save</button>
</form>

<h2 id="mcp">MCP</h2>
<p class="muted small">Connect a Claude session to push capsules and do everything this site can.</p>
${extra.newToken
    ? html`<div class="card"><p class="small">Your new token. Copy it now; it won't be shown again.</p><pre data-token="${extra.newToken}">${extra.newToken}</pre></div>`
    : ''}
<pre>claude mcp add --scope user --transport http gateway ${endpoint} --header "Authorization: Bearer ${extra.newToken ?? '<your token>'}"</pre>
<form method="post" action="/mcp/tokens" class="row">
  <input name="name" placeholder="Token name, e.g. laptop" style="flex:1"><button class="btn-sm primary">Create token</button>
</form>
${tokens.map(
    (t) => html`
<div class="card compact row" data-token-id="${t.id}" data-token-name="${t.name}">
  <strong>${t.name}</strong>
  <span class="meta">created ${t.createdAt.toISOString().slice(0, 10)}</span>
  ${t.revokedAt
      ? html`<span class="tag end">revoked</span>`
      : html`<form class="inline end" method="post" action="/mcp/tokens/${t.id}/revoke"><button class="btn-sm">Revoke</button></form>`}
</div>`,
  )}`,
    foot: html`<form method="post" action="/sign-out"><button class="btn secondary">Sign out</button></form>`,
  };
}
