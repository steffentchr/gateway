import { describe, expect, test } from 'vitest';
import type { Capsule } from '../src/capsules.ts';
import { generate, type GenerationInput } from '../src/generation/engine.ts';
import { applyRules, type RuleContext } from '../src/generation/rules.ts';
import { proposeGroups, resolveGroups, type ContactInfo } from '../src/people/grouping.ts';
import { FakeLlm } from './fake-llm.ts';

const contacts: ContactInfo[] = [
  { ref: 'linkedin:person:anna', platform: 'linkedin', name: 'Anna Berg' },
  { ref: 'bluesky:person:did-anna', platform: 'bluesky', name: 'Anna B', username: 'annab.bsky.social' },
  { ref: 'x:person:42', platform: 'x', name: 'Anna Berg' },
  { ref: 'linkedin:person:bo', platform: 'linkedin', name: 'Bo Lund' },
];
const refs = contacts.map((c) => c.ref);
const sorted = (groups: string[][]) => groups.map((g) => [...g].sort()).sort((a, b) => a[0].localeCompare(b[0]));

describe('grouping contacts into people', () => {
  test('the LLM proposes groups; contacts it leaves out stay on their own', async () => {
    const llm = new FakeLlm({ groups: [['linkedin:person:anna', 'bluesky:person:did-anna', 'x:person:42'], ['nope:person:1']] });
    const proposed = await proposeGroups(llm, contacts, 10_000);
    expect(llm.lastPrompt).toMatch(/\[bluesky:person:did-anna\] Anna B \(annab\.bsky\.social\) on bluesky/);
    expect(sorted(resolveGroups(refs, proposed, [], []))).toEqual(
      sorted([['linkedin:person:anna', 'bluesky:person:did-anna', 'x:person:42'], ['linkedin:person:bo']]),
    );
  });

  test("a split keeps two contacts apart even when the LLM groups them", () => {
    const proposed = [['linkedin:person:anna', 'bluesky:person:did-anna', 'x:person:42']];
    const groups = resolveGroups(refs, proposed, [], [['linkedin:person:anna', 'x:person:42']]);
    const withAnna = groups.find((g) => g.includes('linkedin:person:anna'))!;
    expect(withAnna).not.toContain('x:person:42');
    expect(groups.flat().sort()).toEqual([...refs].sort());
  });

  test('a merge keeps two contacts together even when the LLM keeps them apart', () => {
    const groups = resolveGroups(refs, [], [['linkedin:person:bo', 'x:person:42']], []);
    expect(groups.find((g) => g.includes('linkedin:person:bo'))!.sort()).toEqual(['linkedin:person:bo', 'x:person:42']);
  });

  test('an invalid reply leaves everyone on their own', async () => {
    expect(await proposeGroups(new FakeLlm('nonsense', 'still nonsense'), contacts, 10_000)).toEqual([]);
  });
});

const anna = { native_id: 'did-anna', display_name: 'Anna B' };
const capsule = (content: Partial<Capsule>): Capsule => ({ capsule_version: 1, platform: 'bluesky', pushed_at: '2026-12-14T00:00:00Z', ...content });
const post = (id: string, createdAt: string, author = anna) => ({ native_id: id, url: `https://bsky.app/p/${id}`, author, created_at: createdAt, text: id });
const capsules = [
  capsule({
    feed: [
      post('a1', '2026-12-13T08:00:00Z'),
      post('a2', '2026-12-12T08:00:00Z'),
      post('old', '2025-01-01T08:00:00Z'),
      post('c1', '2026-12-13T09:00:00Z', { native_id: 'cy', display_name: 'Cy' }),
    ],
  }),
];
const annaRefs = { id: 1, name: 'Anna', refs: ['bluesky:person:did-anna'] };

function input(overrides: Partial<GenerationInput> = {}): GenerationInput {
  return { mood: { name: 'Work', prompt: 'Only work' }, capsules, done: new Set(['bluesky:a2']), budgetTokens: 20_000, ...overrides };
}

const rules = (overrides: Partial<RuleContext> = {}): RuleContext => ({
  capsules,
  done: new Set(['bluesky:a2']),
  neverMiss: [annaRefs],
  closeFriends: [],
  prioritiseCloseFriends: false,
  ...overrides,
});

describe('rules', () => {
  test('every not-done feed post by a never-missed person is added when the LLM left it out, however old', async () => {
    const { signals } = await generate(input(), new FakeLlm({ signals: [{ kind: 'post', title: 'Cy', reason: 'r', posts: ['bluesky:c1'] }] }));
    expect(applyRules(signals, rules()).map((s) => [s.posts[0].native_id, s.reason])).toEqual([
      ['c1', 'r'],
      ['a1', 'You never miss Anna'],
      ['old', 'You never miss Anna'],
    ]);
  });

  test('a post the LLM already shows is not added twice', async () => {
    const { signals } = await generate(input(), new FakeLlm({ signals: [{ kind: 'digest', title: 'D', summary: 's', reason: 'r', posts: ['bluesky:a1', 'bluesky:c1'] }] }));
    expect(applyRules(signals, rules({ capsules: [capsule({ feed: [post('a1', '2026-12-13T08:00:00Z')] })] }))).toHaveLength(1);
  });

  test("a mood that prioritises close friends shows their signals first, keeping the LLM's order otherwise", async () => {
    const { signals } = await generate(
      input(),
      new FakeLlm({ signals: ['c1', 'a1', 'a2'].map((id) => ({ kind: 'post', title: id, reason: 'r', posts: [`bluesky:${id}`] })) }),
    );
    const ordered = applyRules(signals, rules({ neverMiss: [], closeFriends: [annaRefs], prioritiseCloseFriends: true }));
    expect(ordered.map((s) => s.title)).toEqual(['a1', 'c1']);
    expect(applyRules(signals, rules({ neverMiss: [], closeFriends: [annaRefs] })).map((s) => s.title)).toEqual(['c1', 'a1']);
  });

  test('close friends are named in the prompt', async () => {
    const llm = new FakeLlm();
    await generate(input({ closeFriends: [annaRefs] }), llm);
    expect(llm.lastPrompt).toMatch(/Close friends[\s\S]*Anna[\s\S]*bluesky:person:did-anna/);
  });

  test("signal posts carry their author's ref", async () => {
    const { signals } = await generate(input(), new FakeLlm({ signals: [{ kind: 'post', title: 'Cy', reason: 'r', posts: ['bluesky:c1'] }] }));
    expect(signals[0].posts[0].author_ref).toBe('bluesky:person:cy');
  });
});
