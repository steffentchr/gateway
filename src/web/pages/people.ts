import { html } from '../html.ts';
import type { PageResult } from '../page.ts';

export function peoplePage(): PageResult {
  return {
    title: 'People',
    tab: 'people',
    body: html`
<h1>People</h1>
<p class="lede">One person, however many platforms they use.</p>
<div class="card" data-empty="people"><p class="small">Coming soon: Gateway will group your contacts across platforms into people here.</p></div>`,
  };
}
