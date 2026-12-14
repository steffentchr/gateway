import { describe, expect, test } from 'vitest';
import type { Capsule } from '../src/capsules.ts';
import { generate, nudgeFingerprint, type GenerationInput } from '../src/generation/engine.ts';
import { FakeLlm } from './fake-llm.ts';

const anna = { native_id: 'anna', display_name: 'Anna Berg', profile_url: 'https://www.linkedin.com/in/anna' };
const capsules: Capsule[] = [
  {
    capsule_version: 1,
    platform: 'linkedin',
    pushed_at: '2026-12-14T00:00:00Z',
    contacts: [anna],
    feed: [{ native_id: 'p1', url: 'https://www.linkedin.com/feed/update/p1', author: anna, created_at: '2026-12-13T08:00:00Z', text: 'Lunch anyone?' }],
  },
];
const platforms = [{ id: 'tandem', name: 'Tandem', url: 'https://tandem.net', country: 'Germany', categories: ['Community'], audience: 'language learners' }];

function input(overrides: Partial<GenerationInput> = {}): GenerationInput {
  return { mood: { name: 'Work', prompt: 'Work' }, capsules, done: new Set(), budgetTokens: 20_000, platforms, allPlatforms: platforms, ...overrides };
}

const lunch = { title: 'Invite Anna to lunch', draft: 'Hi Anna, lunch on Thursday?', reason: 'She asked', people: ['linkedin:person:anna'], post: 'linkedin:p1' };

describe('nudges', () => {
  test('come with their people resolved, a draft, and a link to the post or the person', async () => {
    const { nudges } = await generate(input(), new FakeLlm({ signals: [], nudges: [lunch, { ...lunch, title: 'Say hi', post: undefined }] }));
    expect(nudges).toEqual([
      expect.objectContaining({ title: 'Invite Anna to lunch', draft: 'Hi Anna, lunch on Thursday?', link: 'https://www.linkedin.com/feed/update/p1', people: [{ ref: 'linkedin:person:anna', name: 'Anna Berg' }] }),
      expect.objectContaining({ title: 'Say hi', link: 'https://www.linkedin.com/in/anna' }),
    ]);
  });

  test('a nudge put off recently is not proposed again', async () => {
    const putOff = new Set([nudgeFingerprint('Invite Anna to lunch', ['linkedin:person:anna'])]);
    const llm = new FakeLlm({ signals: [], nudges: [lunch] });
    expect((await generate(input({ agent: { wishes: [], openNudgeTitles: [], putOffNudges: putOff, putOffTitles: ['Invite Anna to lunch'] } }), llm)).nudges).toEqual([]);
    expect(llm.lastPrompt).toMatch(/put off[\s\S]*Invite Anna to lunch/i);
  });

  test('people outside the capsules are dropped from a nudge, and a nudge needs a title and draft', async () => {
    const { nudges } = await generate(input(), new FakeLlm({ signals: [], nudges: [{ ...lunch, people: ['x:person:ghost'] }, { title: '', draft: 'x', reason: 'r', people: [] }] }));
    expect(nudges).toHaveLength(1);
    expect(nudges[0].people).toEqual([]);
  });
});

describe('wishes', () => {
  test('active wishes reach the prompt; proposed ones come back with a platform that could fulfil them', async () => {
    const llm = new FakeLlm({
      signals: [],
      wishes: [{ text: 'A Spanish language partner, weekly', platform_id: 'tandem' }, { text: 'Something', platform_id: 'nowhere' }],
    });
    const { wishes } = await generate(input({ agent: { wishes: ['Play padel twice a week'], openNudgeTitles: [], putOffNudges: new Set(), putOffTitles: [] } }), llm);
    expect(llm.lastPrompt).toMatch(/Wishes[\s\S]*Play padel twice a week/);
    expect(wishes).toEqual([{ text: 'A Spanish language partner, weekly', platform_id: 'tandem' }, { text: 'Something', platform_id: null }]);
  });
});
