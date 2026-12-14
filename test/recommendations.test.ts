import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import type { LlmRequest } from '../src/generation/llm.ts';
import { FakeLlm } from './fake-llm.ts';
import { signedInMcp, startGateway, type TestGateway } from './harness.ts';

let recommendations: object[] = [];
let profileText = 'Steffen builds video software in Copenhagen and collects watches.';
const llm = new FakeLlm((req: LlmRequest) =>
  req.system.includes('core profile') ? { profile: profileText } : { signals: [], recommendations },
);

let t: TestGateway;
beforeAll(async () => {
  t = await startGateway({ llm, profileDebounceMs: 50 });
});
afterAll(() => t.close());
beforeEach(() => {
  recommendations = [];
});

const annaLinkedIn = { native_id: 'u-anna', display_name: 'Anna Berg', profile_url: 'https://www.linkedin.com/in/annab' };
const annaBsky = { native_id: 'did-anna', display_name: 'Anna B', profile_url: 'https://bsky.app/profile/annab' };
const settle = async () => {
  await t.gateway.core.people.idle();
  await t.gateway.core.coreProfiles.idle();
  await t.gateway.core.generation.idle();
};

async function setUp(username: string) {
  const session = await signedInMcp(t, username);
  await session.mcp.call('push_capsule', { platform_id: 'linkedin', capsule: { contacts: [annaLinkedIn] } });
  await session.mcp.call('push_capsule', {
    platform_id: 'bluesky',
    capsule: { feed: [{ native_id: 'b1', url: 'https://bsky.app/p/b1', author: annaBsky, created_at: '2026-12-01T08:00:00Z', text: 'hi' }] },
  });
  await settle();
  return session;
}

const crossPlatform = { kind: 'person', target: 'bluesky:person:did-anna', matched_from: 'linkedin:person:u-anna', reason: 'You know Anna' };

describe('recommendations', () => {
  test('come with results, and a dismissal only hides one in the mood it was made in', async () => {
    const { mcp } = await setUp('anna');
    recommendations = [crossPlatform, { kind: 'platform', platform_id: 'oase', reason: 'Your club is there' }];
    const home = await mcp.call('refresh', { wait: true });
    expect(home.recommendations.map((r: any) => r.id)).toEqual(['person:bluesky:person:did-anna', 'platform:oase']);
    expect(home.recommendations[0].matched_from.name).toBe('Anna Berg');

    const other = await mcp.call('create_mood', { name: 'Other', prompt: 'other' });
    await settle();
    await mcp.call('dismiss', { recommendation_id: 'platform:oase' });

    expect((await mcp.call('get_results')).recommendations.map((r: any) => r.id)).toEqual(['person:bluesky:person:did-anna']);
    expect((await mcp.call('get_results', { mood_id: other.id })).recommendations.map((r: any) => r.id)).toContain('platform:oase');
    await mcp.close();
  });

  test('"not the same person" holds in every mood, straight away and in later runs', async () => {
    const { mcp } = await setUp('bo');
    recommendations = [crossPlatform];
    await mcp.call('refresh', { wait: true });
    const other = await mcp.call('create_mood', { name: 'Other', prompt: 'other' });
    await settle();

    await mcp.call('not_the_same_person', { ref_a: 'bluesky:person:did-anna', ref_b: 'linkedin:person:u-anna' });
    expect((await mcp.call('get_results')).recommendations).toEqual([]);
    expect((await mcp.call('get_results', { mood_id: other.id })).recommendations).toEqual([]);
    expect((await mcp.call('refresh', { wait: true })).recommendations).toEqual([]);
    expect(llm.lastPrompt).toMatch(/Not the same person/);
    await mcp.close();
  });
});

describe('core profile', () => {
  test('is written once after a burst of pushes, and user edits survive refreshes and reach generation', async () => {
    const { mcp } = await signedInMcp(t, 'cy');
    const before = llm.requests.filter((r) => r.system.includes('core profile')).length;
    for (const id of ['1', '2', '3']) {
      await mcp.call('push_capsule_section', { platform_id: 'linkedin', section: 'contacts', items: [{ native_id: id, display_name: `C${id}` }] });
    }
    await settle();
    expect(llm.requests.filter((r) => r.system.includes('core profile')).length).toBe(before + 1);
    expect((await mcp.call('get_core_profile')).generated).toMatch(/collects watches/);

    await mcp.call('edit_core_profile', { edits: 'I no longer collect watches; I follow football.' });
    profileText = 'Steffen builds video software.';
    await mcp.call('push_capsule_section', { platform_id: 'linkedin', section: 'contacts', items: [{ native_id: '4', display_name: 'C4' }] });
    await settle();

    const profile = await mcp.call('get_core_profile');
    expect(profile.generated).toBe('Steffen builds video software.');
    expect(profile.edits).toBe('I no longer collect watches; I follow football.');
    await mcp.call('refresh', { wait: true });
    expect(llm.lastPrompt).toMatch(/Steffen builds video software\.[\s\S]*I follow football/);
    await mcp.close();
  });
});

describe('screens', () => {
  test('Now shows recommendations with dismiss and not-the-same-person; Me shows and edits the profile', async () => {
    const { browser, mcp } = await setUp('steffen');
    recommendations = [
      crossPlatform,
      { kind: 'group', unverified: { platform_id: 'facebook', name: 'Watch Collectors DK' }, reason: 'Watches' },
      { kind: 'person', target: 'linkedin:person:u-anna', reason: 'Catch up' },
    ];
    await mcp.call('refresh', { wait: true });

    const now = await browser.get('/feed');
    expect(now.html).toMatch(/data-recommendation="person:bluesky:person:did-anna"/);
    expect(now.html).toMatch(/href="https:\/\/www\.facebook\.com\/search\/top\?q=Watch%20Collectors%20DK"/);
    expect(now.html).toMatch(/unverified/);
    expect(now.html).toMatch(/data-recommendation="person:linkedin:person:u-anna"[\s\S]*?already connected/);

    await browser.post('/feed/dismiss', { recommendation_id: 'unverified:group:facebook:watch collectors dk' });
    await browser.post('/feed/not-the-same-person', { ref_a: 'bluesky:person:did-anna', ref_b: 'linkedin:person:u-anna' });
    await browser.post('/feed/dismiss', { recommendation_id: 'person:linkedin:person:u-anna' });
    expect((await browser.get('/feed')).html).not.toMatch(/data-recommendation=/);

    expect((await browser.get('/account')).html).toMatch(/collects watches|video software/);
    await browser.post('/account/profile', { edits: 'Prefers football' });
    expect((await mcp.call('get_core_profile')).edits).toBe('Prefers football');
    await mcp.close();
  });
});
