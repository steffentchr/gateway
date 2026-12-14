import { html } from '../html.ts';
import type { PageResult } from '../page.ts';

export function welcomePage(): PageResult {
  return {
    title: 'Welcome',
    body: html`
<div class="eyebrow">Gateway</div>
<h1 style="font-size:40px;margin-top:40vh">Bring your social world with you.</h1>
<p class="lede">One place for the people and platforms you already have. You set the rules.</p>`,
    foot: html`<a class="btn" href="/sign-in/email">Continue with email</a>`,
  };
}

export function emailPage(error?: string, email = ''): PageResult {
  return {
    title: 'Your email',
    back: '/',
    body: html`
<form id="email" method="post" action="/sign-in/email">
  <div class="eyebrow">Step 1 of 2</div>
  <h1>What's your email?</h1>
  <p class="lede">We'll send a 6-digit code. Signing up and signing in are the same thing here.</p>
  ${error ? html`<p class="error">${error}</p>` : ''}
  <label class="field"><span class="field-label">Email</span>
    <input name="email" type="email" inputmode="email" autocomplete="email" placeholder="you@example.com" value="${email}" required autofocus></label>
</form>`,
    foot: html`<button class="btn" form="email">Send code</button>`,
  };
}

export function codePage(email: string, error?: string): PageResult {
  return {
    title: 'Check your inbox',
    back: '/sign-in/email',
    body: html`
<form id="code" method="post" action="/sign-in/code">
  <div class="eyebrow">Step 2 of 2</div>
  <h1>Check your inbox</h1>
  <p class="lede">We sent a code to <strong>${email}</strong>. It works for 10 minutes.</p>
  ${error ? html`<p class="error">${error}</p>` : ''}
  <input type="hidden" name="email" value="${email}">
  <label class="field"><span class="field-label">6-digit code</span>
    <input name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9 ]*" maxlength="7" required autofocus></label>
</form>
<form method="post" action="/sign-in/email"><input type="hidden" name="email" value="${email}"><button class="btn secondary">Resend code</button></form>`,
    foot: html`<button class="btn" form="code">Continue</button>`,
  };
}
