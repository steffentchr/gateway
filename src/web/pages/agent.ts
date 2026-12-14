import { html } from '../html.ts';
import type { PageResult } from '../page.ts';

export function agentPage(): PageResult {
  return {
    title: 'Agent',
    tab: 'agent',
    body: html`
<h1>Agent</h1>
<p class="lede">Works for you, on the rules you set. It prepares; you act. Gateway never sends or pays for anything.</p>
<div class="card" data-empty="agent"><p class="small">Coming soon: nudges the agent has prepared for you, and your wishes.</p></div>`,
  };
}
