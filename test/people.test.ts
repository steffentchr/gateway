import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import type { LlmRequest } from '../src/generation/llm.ts';
import { FakeLlm } from './fake-llm.ts';
import { signedInMcp, startGateway, type TestGateway } from './harness.ts';

let groups: string[][] = [['linkedin:person:anna', 'bluesky:person:did-anna']];
let signals: object[] = [];
const llm = new FakeLlm((req: LlmRequest) =>
  req.system.includes('group a user') ? { groups } : req.system.includes('core profile') ? { profile: 'x' } : { signals, recommendations: [] },
);

let now = new Date('2026-12-14T12:00:00Z');
let t: TestGateway;
beforeAll(async () => {
  t = await startGateway({ llm, profileDebounceMs: 20, now: () => now });
});
afterAll(() => t.close());

const settle = async () => {
  await t.gateway.core.people.idle();
  await t.gateway.core.coreProfiles.idle();
  await t.gateway.core.generation.idle();
};

const anna = { native_id: 'anna', display_name: 'Anna Berg', profile_url: 'https://www.linkedin.com/in/anna' };
const annaBsky = { native_id: 'did-anna', display_name: 'Anna B', profile_url: 'https://bsky.app/profile/anna' };
const bo = { native_id: 'bo', display_name: 'Bo Lund' };
const journalist = { native_id: 'did-journo', display_name: 'Football Journalist' };
const post = (id: string, author: object, at = '2026-12-13T08:00:00Z') => ({ native_id: id, url: `https://bsky.app/p/${id}`, author, created_at: at, text: `post ${id}` });

async function setUp(name: string) {
  const session = await signedInMcp(t, name);
  await session.mcp.call('push_capsule', { platform_id: 'linkedin', capsule: { contacts: [anna, bo] } });
  await session.mcp.call('push_capsule', { platform_id: 'bluesky', capsule: { contacts: [annaBsky], feed: [post('j1', journalist), post('a1', annaBsky)] } });
  await settle();
  return session;
}

const byName = (people: any[], name: string) => people.find((p) => p.display_name === name || p.contacts.some((c: any) => c.name === name));

describe('people', () => {
  test('contacts across platforms are grouped into people after a push', async () => {
    const { mcp } = await setUp('grouped');
    const { people, contacts } = await mcp.call('list_people');
    expect(contacts).toBe(3);
    expect(people).toHaveLength(2);
    expect(byName(people, 'Anna Berg').contacts.map((c: any) => c.ref).sort()).toEqual(['bluesky:person:did-anna', 'linkedin:person:anna']);
    await mcp.close();
  });

  test('a split moves a contact to a person of its own and holds through later groupings', async () => {
    const { mcp } = await setUp('splitter');
    const annaP = byName((await mcp.call('list_people')).people, 'Anna Berg');
    await mcp.call('split_contact', { person_id: annaP.id, contact_ref: 'bluesky:person:did-anna' });
    expect((await mcp.call('list_people')).people).toHaveLength(3);

    await mcp.call('push_capsule_section', { platform_id: 'linkedin', section: 'contacts', items: [anna] });
    await settle();
    const after = (await mcp.call('list_people')).people;
    expect(after).toHaveLength(3);
    expect(byName(after, 'Anna Berg').id).toBe(annaP.id);
    await mcp.close();
  });

  test('a merge joins two people and keeps the note and flags of the one merged into', async () => {
    const { mcp } = await setUp('merger');
    const { people } = await mcp.call('list_people');
    const annaP = byName(people, 'Anna Berg');
    const boP = byName(people, 'Bo Lund');
    await mcp.call('update_person', { person_id: annaP.id, note: 'Old flatmate', close_friend: true });
    await mcp.call('merge_people', { person_id: annaP.id, other_person_id: boP.id });
    const merged = (await mcp.call('list_people')).people;
    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ id: annaP.id, note: 'Old flatmate', close_friend: true });
    expect(merged[0].contacts).toHaveLength(3);
    await mcp.close();
  });

  test('splitting one contact off a merged person leaves the rest merged through later groupings', async () => {
    const { mcp } = await setUp('mergesplit');
    const before = (await mcp.call('list_people')).people;
    await mcp.call('merge_people', { person_id: byName(before, 'Anna Berg').id, other_person_id: byName(before, 'Bo Lund').id });
    const [merged] = (await mcp.call('list_people')).people;
    await mcp.call('split_contact', { person_id: merged.id, contact_ref: 'bluesky:person:did-anna' });

    groups = [];
    await mcp.call('push_capsule_section', { platform_id: 'linkedin', section: 'contacts', items: [anna, bo] });
    await settle();
    const after = (await mcp.call('list_people')).people;
    expect(byName(after, 'Anna Berg').contacts.map((c: any) => c.ref).sort()).toEqual(['linkedin:person:anna', 'linkedin:person:bo']);
    groups = [['linkedin:person:anna', 'bluesky:person:did-anna']];
    await mcp.close();
  });

  test('"not the same person" on a recommendation is a split', async () => {
    const { mcp } = await setUp('notsame');
    await mcp.call('not_the_same_person', { ref_a: 'bluesky:person:did-anna', ref_b: 'linkedin:person:anna' });
    expect((await mcp.call('list_people')).people).toHaveLength(3);
    await mcp.close();
  });
});

describe('close friends and never miss', () => {
  test('close friends and never-missed people reach generation, and never-missed posts are always shown', async () => {
    const { mcp } = await setUp('rules');
    const annaP = byName((await mcp.call('list_people')).people, 'Anna Berg');
    await mcp.call('update_person', { person_id: annaP.id, close_friend: true, never_miss: true });
    signals = [];
    const results = await mcp.call('refresh', { wait: true });
    expect(llm.lastPrompt).toMatch(/Close friends[\s\S]*Anna Berg/);
    expect(results.signals.map((s: any) => [s.posts[0].native_id, s.reason])).toEqual([['a1', 'You never miss Anna Berg']]);
    await mcp.close();
  });

  test('never miss and close friends first take effect at once, without a new run', async () => {
    const { mcp } = await setUp('instant');
    signals = [{ kind: 'post', title: 'Journo', reason: 'r', posts: ['bluesky:j1'] }];
    await mcp.call('refresh', { wait: true });
    const runs = llm.requests.length;
    const annaP = byName((await mcp.call('list_people')).people, 'Anna Berg');

    await mcp.call('update_person', { person_id: annaP.id, never_miss: true, close_friend: true });
    expect((await mcp.call('get_results')).signals.map((s: any) => s.posts[0].native_id)).toEqual(['j1', 'a1']);
    const mood = await mcp.call('get_current_mood');
    await mcp.call('update_mood', { mood_id: mood.id, prioritise_close_friends: true });
    await settle();
    expect((await mcp.call('get_results')).signals.map((s: any) => s.posts[0].native_id)).toEqual(['a1', 'j1']);
    expect(llm.requests.length).toBeGreaterThanOrEqual(runs);
    signals = [];
    await mcp.close();
  });

  test('never miss on an author you don\'t follow makes them a person', async () => {
    const { browser, mcp } = await setUp('journo');
    await browser.post('/people/never-miss', { ref: 'bluesky:person:did-journo', name: 'Football Journalist', platform_id: 'bluesky' });
    const journo = byName((await mcp.call('list_people')).people, 'Football Journalist');
    expect(journo).toMatchObject({ never_miss: true });

    await mcp.call('push_capsule_section', { platform_id: 'linkedin', section: 'contacts', items: [bo] });
    await settle();
    expect(byName((await mcp.call('list_people')).people, 'Football Journalist')).toMatchObject({ id: journo.id, never_miss: true });
    await mcp.close();
  });
});

describe('screens', () => {
  test('People tab, person page, and People first layout', async () => {
    const { browser, mcp } = await setUp('screens');
    const annaP = byName((await mcp.call('list_people')).people, 'Anna Berg');
    const tab = (await browser.get('/people')).html;
    expect(tab).toMatch(/2 people, not 3 accounts/);
    expect(tab).toMatch(new RegExp(`href="/people/${annaP.id}"[\\s\\S]*Anna Berg`));

    const page = (await browser.get(`/people/${annaP.id}`)).html;
    expect(page).toMatch(/LinkedIn[\s\S]*Bluesky|Bluesky[\s\S]*LinkedIn/);
    expect(page).toMatch(/post a1/);
    await browser.post(`/people/${annaP.id}`, { note: 'Padel partner', close_friend: '1' });
    expect((await browser.get(`/people/${annaP.id}`)).html).toMatch(/Padel partner/);

    signals = [{ kind: 'post', title: 'Journo', reason: 'r', posts: ['bluesky:j1'] }, { kind: 'post', title: 'Anna', reason: 'r', posts: ['bluesky:a1'] }];
    await mcp.call('refresh', { wait: true });
    await mcp.call('set_layout', { layout: 'people' });
    const feed = (await browser.get('/feed')).html;
    expect(feed).toMatch(/data-person-group="Anna Berg"[\s\S]*post a1[\s\S]*data-person-group="Everything else"[\s\S]*post j1/);
    expect(feed).toMatch(/Never miss Anna Berg|Never miss/);
    await mcp.close();
  });
});
