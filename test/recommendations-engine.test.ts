import { describe, expect, test } from 'vitest';
import type { Capsule } from '../src/capsules.ts';
import { generate, type GenerationInput } from '../src/generation/engine.ts';
import { FakeLlm } from './fake-llm.ts';

const anna = { native_id: 'u-anna', display_name: 'Anna Berg', username: 'annab', profile_url: 'https://www.linkedin.com/in/annab' };
const annaBsky = { native_id: 'did-anna', display_name: 'Anna B', username: 'annab.bsky.social', profile_url: 'https://bsky.app/profile/annab.bsky.social' };
const capsule = (platform: string, content: Partial<Capsule>): Capsule => ({ capsule_version: 1, platform, pushed_at: '2026-12-02T00:00:00Z', ...content });

const capsules: Capsule[] = [
  capsule('linkedin', { contacts: [anna], groups: [{ native_id: 'g-mine', name: 'Copenhagen founders' }] }),
  capsule('bluesky', {
    feed: [
      { native_id: 'b1', url: 'https://bsky.app/p/b1', author: annaBsky, created_at: '2026-12-01T08:00:00Z', text: 'hello' },
      { native_id: 'b2', url: 'https://bsky.app/p/b2', author: annaBsky, created_at: '2026-12-01T09:00:00Z', text: 'in a group', group_native_id: 'g-watch' },
    ],
    contacts: [],
  }),
];

const platforms = [
  { id: 'oase', name: 'Oase', url: 'https://oase.app/', country: 'Denmark', categories: ['Groups'], audience: 'local communities' },
  { id: 'theta', name: 'Theta', url: 'https://app.theta.dk/', country: 'Denmark', categories: ['Groups'], audience: 'civil society' },
];

function input(overrides: Partial<GenerationInput> = {}): GenerationInput {
  return {
    mood: { name: 'Network', prompt: 'People and communities' },
    capsules,
    done: new Set(),
    budgetTokens: 20_000,
    platforms,
    allPlatforms: [...platforms, { id: 'linkedin', name: 'LinkedIn', url: 'https://www.linkedin.com', country: null, categories: [], audience: '' }, { id: 'facebook', name: 'Facebook', url: 'https://www.facebook.com', country: null, categories: [], audience: '' }],
    coreProfile: null,
    dismissed: new Set(),
    mismatches: [],
    ...overrides,
  };
}

const reply = (...recommendations: object[]) => new FakeLlm({ signals: [], recommendations });

describe('platform recommendations', () => {
  test('only unconnected, offered platforms survive', async () => {
    const { recommendations } = await generate(input(), reply(
      { kind: 'platform', platform_id: 'oase', reason: 'Your football club is there' },
      { kind: 'platform', platform_id: 'linkedin', reason: 'already connected' },
      { kind: 'platform', platform_id: 'invented', reason: 'nope' },
    ));
    expect(recommendations.map((r) => [r.kind, r.platform_id, r.url, r.verified])).toEqual([['platform', 'oase', 'https://oase.app/', true]]);
  });
});

describe('person recommendations', () => {
  test('a cross-platform recommendation names the matched contact and the person to follow', async () => {
    const { recommendations } = await generate(input(), reply({
      kind: 'person', target: 'bluesky:person:did-anna', matched_from: 'linkedin:person:u-anna', reason: 'You know Anna from LinkedIn',
    }));
    expect(recommendations).toHaveLength(1);
    expect(recommendations[0]).toMatchObject({
      kind: 'person', verified: true, platform_id: 'bluesky', name: 'Anna B', url: 'https://bsky.app/profile/annab.bsky.social',
      matched_from: { platform_id: 'linkedin', name: 'Anna Berg', url: 'https://www.linkedin.com/in/annab' },
    });
  });

  test('people that are not in the capsules are dropped, and a match on the same platform is dropped', async () => {
    const { recommendations } = await generate(input(), reply(
      { kind: 'person', target: 'bluesky:person:ghost', reason: 'r' },
      { kind: 'person', target: 'bluesky:person:did-anna', matched_from: 'bluesky:person:did-anna', reason: 'r' },
    ));
    expect(recommendations).toEqual([]);
  });

  test('a mismatched pair is dropped, in either order', async () => {
    const llm = reply({ kind: 'person', target: 'bluesky:person:did-anna', matched_from: 'linkedin:person:u-anna', reason: 'r' });
    const { recommendations } = await generate(input({ mismatches: [['bluesky:person:did-anna', 'linkedin:person:u-anna']] }), llm);
    expect(recommendations).toEqual([]);
    expect(llm.lastPrompt).toMatch(/not the same person/i);
  });
});

describe('group recommendations', () => {
  test('groups from the capsules are never recommended: the ones listed are groups the user is in, and feed-only ids have no name', async () => {
    const { recommendations } = await generate(input(), reply(
      { kind: 'group', target: 'bluesky:group:g-watch', reason: 'Watch talk' },
      { kind: 'group', target: 'linkedin:group:g-mine', reason: 'already in it' },
    ));
    expect(recommendations).toEqual([]);
  });
});

describe('contacts', () => {
  test('a contact can be recommended to reach out to, flagged as already connected', async () => {
    const { recommendations } = await generate(input(), reply({ kind: 'person', target: 'linkedin:person:u-anna', reason: 'Catch up' }));
    expect(recommendations).toMatchObject([{ kind: 'person', name: 'Anna Berg', already_connected: true }]);
  });
});

describe('unverified recommendations', () => {
  test('carry a search link and no profile URL', async () => {
    const { recommendations } = await generate(input(), reply(
      { kind: 'group', unverified: { platform_id: 'facebook', name: 'Watch Collectors DK' }, reason: 'Big Danish watch group' },
      { kind: 'person', unverified: { platform_id: 'oase', name: 'Some Journalist' }, reason: 'Covers Superliga' },
      { kind: 'person', unverified: { platform_id: 'nowhere', name: 'X' }, reason: 'unknown platform' },
    ));
    expect(recommendations.map((r) => [r.kind, r.verified, r.url])).toEqual([
      ['group', false, 'https://www.facebook.com/search/top?q=Watch%20Collectors%20DK'],
      ['person', false, 'https://duckduckgo.com/?q=site%3Aoase.app%20Some%20Journalist'],
    ]);
  });
});

describe('dismissals and the core profile', () => {
  test('dismissed recommendations are dropped by id', async () => {
    const llm = reply({ kind: 'platform', platform_id: 'oase', reason: 'r' }, { kind: 'platform', platform_id: 'theta', reason: 'r' });
    const first = await generate(input(), llm);
    const oaseId = first.recommendations.find((r) => r.platform_id === 'oase')!.id;
    const second = await generate(input({ dismissed: new Set([oaseId]) }), llm);
    expect(second.recommendations.map((r) => r.platform_id)).toEqual(['theta']);
  });

  test('the core profile and the user edits reach the prompt, edits marked as winning', async () => {
    const llm = reply();
    await generate(input({ coreProfile: { generated: 'Likes watches', edits: 'Actually prefers football' } }), llm);
    expect(llm.lastPrompt).toMatch(/Likes watches/);
    expect(llm.lastPrompt).toMatch(/win[\s\S]*Actually prefers football/i);
  });
});
