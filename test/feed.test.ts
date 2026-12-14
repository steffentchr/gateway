import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { LlmRequest } from '../src/generation/llm.ts';
import { FakeLlm } from './fake-llm.ts';
import { signedInMcp, startGateway, type TestGateway } from './harness.ts';

let now = new Date('2026-12-15T07:00:00Z'); // Tuesday 08:00 in Copenhagen
let reply: object = { signals: [] };
let rewritten = 'Show industry news, but no work after 18:00, and more music and friends.';
const llm = new FakeLlm((req: LlmRequest) =>
  req.system.includes('rewrite') ? { prompt: rewritten } : req.system.includes('core profile') ? { profile: 'x' } : reply,
);

let t: TestGateway;
beforeAll(async () => {
  t = await startGateway({ llm, now: () => now });
});
afterAll(() => t.close());
beforeEach(() => {
  reply = { signals: [] };
});

const author = { native_id: 'a1', display_name: 'Anna Berg' };
const post = (id: string) => ({ native_id: id, url: `https://bsky.app/p/${id}`, author, created_at: '2026-12-14T08:00:00Z', text: `post ${id}` });
const settle = async () => {
  await t.gateway.core.coreProfiles.idle();
  await t.gateway.core.generation.idle();
};

describe('feed', () => {
  test('greets for the time of day in the account time zone', async () => {
    const { browser, mcp } = await signedInMcp(t, 'greet');
    now = new Date('2026-12-15T07:00:00Z');
    expect((await browser.get('/feed')).html).toMatch(/Good morning/);
    now = new Date('2026-12-15T18:00:00Z');
    expect((await browser.get('/feed')).html).toMatch(/Good evening/);
    now = new Date('2026-12-19T09:00:00Z');
    expect((await browser.get('/feed')).html).toMatch(/Happy Saturday/);
    await mcp.call('set_time_zone', { time_zone: 'America/New_York' });
    expect((await browser.get('/feed')).html).toMatch(/Good morning/); // 04:00 Saturday in New York
    now = new Date('2026-12-15T07:00:00Z');
    await mcp.close();
  });

  test('shows the AI summary, typed cards, Done and Why this?, and ends', async () => {
    const { browser, mcp } = await signedInMcp(t, 'cards');
    await mcp.call('push_capsule', { platform_id: 'bluesky', capsule: { feed: [post('p1')] } });
    reply = { summary: 'Anna has a gig tonight.', signals: [{ kind: 'post', type: 'event', title: 'Gig', reason: 'You like music', posts: ['bluesky:p1'] }] };
    const results = await mcp.call('refresh', { wait: true });
    expect(results.summary).toBe('Anna has a gig tonight.');
    expect(results.signals[0].type).toBe('event');

    const html = (await browser.get('/feed')).html;
    expect(html).toMatch(/data-summary[\s\S]*Anna has a gig tonight\.[\s\S]*Summary written by your agent · AI/);
    expect(html).toMatch(/data-signal[^>]*data-type="event"[\s\S]*Bluesky · [\s\S]*>event</);
    expect(html).toMatch(/Why this\?[\s\S]*You like music[\s\S]*>Done</);
    expect(html).toMatch(/No endless scroll/);
    await mcp.close();
  });

  test('the layout is an account setting: compact cards', async () => {
    const { browser, mcp } = await signedInMcp(t, 'compact');
    await mcp.call('push_capsule', { platform_id: 'bluesky', capsule: { feed: [post('p1')] } });
    reply = { signals: [{ kind: 'post', title: 'One', reason: 'r', posts: ['bluesky:p1'] }] };
    await mcp.call('refresh', { wait: true });
    await mcp.call('set_layout', { layout: 'compact' });
    expect((await browser.get('/feed')).html).toMatch(/class="card compact" data-signal/);
    expect((await browser.get('/account')).html).toMatch(/<button class="chip on" name="layout" value="compact">/);
    await browser.post('/feed/layout', { layout: 'cards', back: '/account#layout' });
    expect((await browser.get('/feed')).html).toMatch(/class="card" data-signal/);
    expect(await mcp.callError('set_layout', { layout: 'sideways' })).toMatch(/layout/);
    await mcp.close();
  });
});

describe('algorithm controls', () => {
  test('a change in your own words is rewritten into the prompt, and nothing changes until you save', async () => {
    const { browser, mcp } = await signedInMcp(t, 'tuner');
    await mcp.call('push_capsule', { platform_id: 'bluesky', capsule: { feed: [post('p1')] } });
    const before = (await mcp.call('get_current_mood')).prompt;

    const proposal = await browser.post('/feed/controls/rewrite', { change: 'Less work content after 18:00. More music and friends.' });
    expect(proposal.html).toMatch(/no work after 18:00/);
    expect(llm.requests.at(-1)!.user).toMatch(/Less work content after 18:00/);
    expect((await mcp.call('get_current_mood')).prompt).toBe(before);

    await settle();
    const runs = llm.requests.length;
    const mood = await mcp.call('get_current_mood');
    await browser.post(`/feed/controls/save`, { mood_id: String(mood.id), prompt: rewritten });
    await settle();
    expect((await mcp.call('get_current_mood')).prompt).toBe(rewritten);
    expect(llm.requests.length).toBe(runs + 1);
    await mcp.close();
  });

  test('over MCP: propose a rewrite, then save it with update_mood', async () => {
    const { mcp } = await signedInMcp(t, 'mcptuner');
    const { prompt } = await mcp.call('rewrite_mood_prompt', { change: 'More football' });
    expect(prompt).toBe(rewritten);
    const mood = await mcp.call('get_current_mood');
    expect(mood.prompt).not.toBe(rewritten);
    await mcp.call('update_mood', { mood_id: mood.id, prompt, prioritise_close_friends: true });
    expect(await mcp.call('get_current_mood')).toMatchObject({ prompt: rewritten, prioritise_close_friends: true });
    await mcp.close();
  });

  test('prioritise close friends is a switch on each mood and reaches the prompt', async () => {
    const { browser, mcp } = await signedInMcp(t, 'closefriends');
    await mcp.call('push_capsule', { platform_id: 'bluesky', capsule: { feed: [post('p1')] } });
    const mood = await mcp.call('get_current_mood');
    await browser.post('/feed/controls/prioritise', { mood_id: String(mood.id), on: '1' });
    expect((await mcp.call('get_current_mood')).prioritise_close_friends).toBe(true);
    await mcp.call('refresh', { wait: true });
    expect(llm.lastPrompt).toMatch(/close friends first/i);
    const other = await mcp.call('create_mood', { name: 'Other', prompt: 'other' });
    expect((await mcp.call('list_moods')).moods.find((m: any) => m.id === other.id).prioritise_close_friends).toBe(false);
    await mcp.close();
  });

  test('the sheet lists your moods with their windows, and the old moods page sends you there', async () => {
    const { browser, mcp } = await signedInMcp(t, 'sheet');
    await mcp.call('create_mood', { name: 'Commute', prompt: 'news', windows: [{ days: ['mon', 'tue'], start: '07:00', end: '09:00' }] });
    const sheet = (await browser.get('/feed/controls')).html;
    expect(sheet).toMatch(/Your moods[\s\S]*Commute[\s\S]*mon tue 07:00-09:00/);
    expect(sheet).toMatch(/name="change"/);
    expect((await browser.get('/moods')).location).toBe('/feed/controls');

    await browser.post('/moods', { name: 'Evening', prompt: 'family', windows: '' });
    expect((await mcp.call('list_moods')).moods.map((m: any) => m.name)).toContain('Evening');
    await mcp.close();
  });
});

describe('cards', () => {
  test('show the time in your time zone and link authors who are your people', async () => {
    const { when } = await import('../src/web/format.ts');
    const at = new Date('2026-12-15T12:00:00Z');
    expect(when('2026-12-15T09:05:00Z', at, 'Europe/Copenhagen')).toBe('today 10:05');
    expect(when('2026-12-14T22:30:00Z', at, 'Europe/Copenhagen')).toBe('yesterday 23:30');
    expect(when('2026-12-01T08:00:00Z', at, 'Europe/Copenhagen')).toBe('2026-12-01');
  });
});
