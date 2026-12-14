import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { LlmRequest } from '../src/generation/llm.ts';
import { FakeLlm } from './fake-llm.ts';
import { signedInMcp, startGateway, type TestGateway } from './harness.ts';

let now = new Date('2026-12-14T12:00:00Z');
let nudges: object[] = [];
let wishes: object[] = [];
const llm = new FakeLlm((req: LlmRequest) => {
  if (req.system.includes('turn a signal into a nudge')) return { title: 'Reply to Anna', draft: 'Count me in!' };
  if (req.system.includes('group a user')) return { groups: [] };
  if (req.system.includes('core profile')) return { profile: 'x' };
  return { signals: [{ kind: 'post', title: 'Lunch', reason: 'r', posts: ['linkedin:p1'] }], nudges, wishes };
});

let t: TestGateway;
beforeAll(async () => {
  t = await startGateway({ llm, now: () => now, profileDebounceMs: 20 });
});
afterAll(() => t.close());
beforeEach(() => {
  nudges = [];
  wishes = [];
});

const anna = { native_id: 'anna', display_name: 'Anna Berg', profile_url: 'https://www.linkedin.com/in/anna' };
const lunch = { title: 'Invite Anna to lunch', draft: 'Hi Anna, lunch Thursday?', reason: 'She asked', people: ['linkedin:person:anna'], post: 'linkedin:p1' };

async function setUp(name: string) {
  const session = await signedInMcp(t, name);
  await session.mcp.call('push_capsule', {
    platform_id: 'linkedin',
    capsule: { contacts: [anna], feed: [{ native_id: 'p1', url: 'https://www.linkedin.com/feed/update/p1', author: anna, created_at: '2026-12-13T08:00:00Z', text: 'Lunch anyone?' }] },
  });
  await t.gateway.core.people.idle();
  return session;
}

describe('nudges', () => {
  test('stay across mood switches and regenerations until done', async () => {
    const { mcp } = await setUp('keeper');
    nudges = [lunch];
    await mcp.call('refresh', { wait: true });
    const other = await mcp.call('create_mood', { name: 'Other', prompt: 'other' });
    nudges = [];
    await mcp.call('refresh', { mood_id: other.id, wait: true });
    await mcp.call('set_current_mood', { mood_id: other.id });

    let list = (await mcp.call('list_nudges')).nudges;
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ title: 'Invite Anna to lunch', draft: 'Hi Anna, lunch Thursday?', link: 'https://www.linkedin.com/feed/update/p1', mood: "What's going on" });

    nudges = [lunch];
    await mcp.call('refresh', { wait: true });
    expect((await mcp.call('list_nudges')).nudges).toHaveLength(1);

    await mcp.call('mark_nudge_done', { nudge_id: list[0].id });
    list = (await mcp.call('list_nudges')).nudges;
    expect(list).toEqual([]);
    await mcp.close();
  });

  test('"Not now" keeps the same nudge from coming back for 7 days', async () => {
    const { mcp } = await setUp('putoff');
    nudges = [lunch];
    await mcp.call('refresh', { wait: true });
    const [nudge] = (await mcp.call('list_nudges')).nudges;
    await mcp.call('put_off_nudge', { nudge_id: nudge.id });

    now = new Date('2026-12-18T12:00:00Z');
    await mcp.call('refresh', { wait: true });
    expect((await mcp.call('list_nudges')).nudges).toEqual([]);
    expect(llm.lastPrompt).toMatch(/put off recently[\s\S]*Invite Anna to lunch/);

    now = new Date('2026-12-22T12:00:00Z');
    await mcp.call('refresh', { wait: true });
    expect((await mcp.call('list_nudges')).nudges.map((n: any) => n.title)).toEqual(['Invite Anna to lunch']);
    now = new Date('2026-12-14T12:00:00Z');
    await mcp.close();
  });

  test('"Let my agent handle this" turns a signal into a nudge with a draft', async () => {
    const { browser, mcp } = await setUp('handler');
    await mcp.call('refresh', { wait: true });
    const res = await browser.post('/agent/handle', { posts: 'linkedin:p1' });
    expect(res.location).toBe('/agent');
    const [nudge] = (await mcp.call('list_nudges')).nudges;
    expect(nudge).toMatchObject({ title: 'Reply to Anna', draft: 'Count me in!', link: 'https://www.linkedin.com/feed/update/p1' });
    await mcp.close();
  });

  test('the Agent tab shows nudges and a badge for new ones, which clears once seen', async () => {
    const { browser, mcp } = await setUp('badge');
    nudges = [lunch];
    await mcp.call('refresh', { wait: true });
    expect((await browser.get('/feed')).html).toMatch(/<span class="badge">1<\/span>Agent/);
    const tab = (await browser.get('/agent')).html;
    expect(tab).toMatch(/Invite Anna to lunch[\s\S]*Hi Anna, lunch Thursday\?[\s\S]*href="https:\/\/www\.linkedin\.com\/feed\/update\/p1"/);
    expect(tab).toMatch(/never sends or pays/);
    expect((await browser.get('/feed')).html).not.toMatch(/class="badge"/);

    const id = tab.match(/data-nudge="(\d+)"/)![1];
    await browser.post(`/agent/nudges/${id}/put-off`);
    expect((await browser.get('/agent')).html).not.toMatch(/data-nudge=/);
    await mcp.close();
  });
});

describe('person page', () => {
  test("shows the person's open nudges, and feed cards link to the person", async () => {
    const { browser, mcp } = await setUp('personal');
    nudges = [lunch];
    await mcp.call('refresh', { wait: true });
    const [annaP] = (await mcp.call('list_people')).people;
    expect((await browser.get(`/people/${annaP.id}`)).html).toMatch(/From your agent · AI[\s\S]*Invite Anna to lunch/);
    expect((await browser.get('/feed')).html).toMatch(new RegExp(`href="/people/${annaP.id}">Anna Berg`));
    await mcp.close();
  });
});

describe('wishes', () => {
  test('proposed wishes stay out of the prompt until ticked; written ones are active at once', async () => {
    const { browser, mcp } = await setUp('wisher');
    wishes = [{ text: 'A Spanish language partner, weekly', platform_id: 'tandem' }];
    await mcp.call('refresh', { wait: true });
    let list = (await mcp.call('list_wishes')).wishes;
    expect(list).toEqual([expect.objectContaining({ text: 'A Spanish language partner, weekly', platform_id: 'tandem', active: false, proposed: true })]);

    wishes = [];
    await mcp.call('refresh', { wait: true });
    expect(llm.lastPrompt).not.toMatch(/Spanish language partner/);

    await mcp.call('set_wish', { wish_id: list[0].id, active: true });
    await browser.post('/agent/wishes', { text: 'Play padel twice a week' });
    await mcp.call('refresh', { wait: true });
    expect(llm.lastPrompt).toMatch(/Wishes[\s\S]*(Spanish language partner[\s\S]*Play padel|Play padel[\s\S]*Spanish language partner)/);

    list = (await mcp.call('list_wishes')).wishes;
    await mcp.call('remove_wish', { wish_id: list.find((w: any) => w.text.startsWith('Play')).id });
    expect((await mcp.call('list_wishes')).wishes).toHaveLength(1);
    expect((await browser.get('/agent')).html).toMatch(/A Spanish language partner, weekly[\s\S]*Tandem/);
    await mcp.close();
  });
});
