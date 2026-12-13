import { html } from '../html.ts';

export function signInPage(error?: string) {
  return html`
<h1>Sign in</h1>
${error ? html`<p class="error">${error}</p>` : ''}
<form method="post" action="/sign-in">
  <p><label>Username<br><input name="username" autocomplete="username" required></label></p>
  <p><label>Password<br><input name="password" type="password" autocomplete="current-password" required></label></p>
  <button>Sign in</button>
</form>`;
}
