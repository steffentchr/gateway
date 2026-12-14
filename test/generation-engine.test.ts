import { describe, expect, test } from 'vitest';
import type { Capsule } from '../src/capsules.ts';
import { generate, type GenerationInput } from '../src/generation/engine.ts';
import { FakeLlm } from './fake-llm.ts';

const author = { native_id: 'a1', display_name: 'Anna Berg', username: 'annab' };
const post = (platform: string, id: string, createdAt = '2026-12-01T08:00:00Z', text = `post ${id}`) => ({
  native_id: id,
  url: `https://${platform}.example/${id}`,
  author,
  created_at: createdAt,
  text,
});
const capsule = (platform: string, content: Partial<Capsule>): Capsule => ({
  capsule_version: 1,
  platform,
  pushed_at: '2026-12-02T00:00:00Z',
  ...content,
});

function input(overrides: Partial<GenerationInput> = {}): GenerationInput {
  return {
    mood: { name: 'Morning', prompt: 'Industry news' },
    capsules: [
      capsule('linkedin', { feed: [post('linkedin', 'l1'), post('linkedin', 'l2')] }),
      capsule('bluesky', { feed: [post('bluesky', 'b1')], posts: [] }),
    ],
    done: new Set(),
    budgetTokens: 20_000,
    ...overrides,
  };
}

describe('signals', () => {
  test('a same-story signal keeps every valid post, in the order given, with its deep links', async () => {
    const llm = new FakeLlm({
      signals: [{ kind: 'post', title: 'Launch', reason: 'Everyone is talking about it', posts: ['linkedin:l1', 'bluesky:b1'] }],
    });
    const { signals } = await generate(input(), llm);
    expect(signals).toHaveLength(1);
    expect(signals[0].posts.map((p) => [p.platform_id, p.native_id, p.url])).toEqual([
      ['linkedin', 'l1', 'https://linkedin.example/l1'],
      ['bluesky', 'b1', 'https://bluesky.example/b1'],
    ]);
    expect(signals[0].reason).toBe('Everyone is talking about it');
  });

  test('references that do not resolve are dropped, and a signal left without posts is dropped', async () => {
    const llm = new FakeLlm({
      signals: [
        { kind: 'post', title: 'Half real', reason: 'r', posts: ['linkedin:l1', 'linkedin:invented', 'x:l1'] },
        { kind: 'post', title: 'Invented', reason: 'r', posts: ['bluesky:nope'] },
      ],
    });
    const { signals } = await generate(input(), llm);
    expect(signals.map((s) => s.title)).toEqual(['Half real']);
    expect(signals[0].posts.map((p) => p.native_id)).toEqual(['l1']);
  });

  test('done posts are left out of the prompt and dropped from replies; a digest whose posts are all done is dropped', async () => {
    const llm = new FakeLlm({
      signals: [
        { kind: 'digest', title: 'All done', summary: 's', reason: 'r', posts: ['linkedin:l1'] },
        { kind: 'digest', title: 'Partly done', summary: 's', reason: 'r', posts: ['linkedin:l1', 'linkedin:l2'] },
      ],
    });
    const { signals } = await generate(input({ done: new Set(['linkedin:l1']) }), llm);
    expect(llm.lastPrompt).not.toMatch(/linkedin:l1\b/);
    expect(signals.map((s) => [s.title, s.posts.map((p) => p.native_id)])).toEqual([['Partly done', ['l2']]]);
  });

  test('a digest carries its summary', async () => {
    const llm = new FakeLlm({ signals: [{ kind: 'digest', title: 'Week', summary: 'What happened', reason: 'r', posts: ['linkedin:l1', 'linkedin:l2'] }] });
    const { signals } = await generate(input(), llm);
    expect(signals[0]).toMatchObject({ kind: 'digest', summary: 'What happened' });
  });
});

describe('talking to the LLM', () => {
  test('invalid JSON is retried once', async () => {
    const llm = new FakeLlm('not json', { signals: [{ kind: 'post', title: 'ok', reason: 'r', posts: ['linkedin:l1'] }] });
    const { signals } = await generate(input(), llm);
    expect(signals).toHaveLength(1);
    expect(llm.requests).toHaveLength(2);
  });

  test('a second invalid reply fails the run', async () => {
    const llm = new FakeLlm('not json', '{"signals": "nope"}');
    await expect(generate(input(), llm)).rejects.toThrow(/invalid/i);
  });

  test('JSON wrapped in prose or a code fence is accepted', async () => {
    const llm = new FakeLlm('Here you go:\n```json\n{"signals": []}\n```');
    expect((await generate(input(), llm)).signals).toEqual([]);
    expect(llm.requests).toHaveLength(1);
  });

  test('the prompt carries the mood and tells missing sections from empty ones', async () => {
    const llm = new FakeLlm();
    await generate(input(), llm);
    expect(llm.lastPrompt).toMatch(/Industry news/);
    expect(llm.lastPrompt).toMatch(/bluesky[\s\S]*posts: pushed, none/);
    expect(llm.lastPrompt).toMatch(/bluesky[\s\S]*groups: not pushed/);
  });

  test('events the user is attending reach the prompt, newest first', async () => {
    const llm = new FakeLlm();
    const events = [
      { native_id: 'e1', name: 'Superliga: FCK v Brøndby', starts_at: '2026-11-01T17:00:00Z', location: 'Parken' },
      { native_id: 'e2', name: 'Watch fair', starts_at: '2026-12-20T10:00:00Z' },
    ];
    await generate(input({ capsules: [capsule('facebook', { events })] }), llm);
    expect(llm.lastPrompt).toMatch(/\[facebook:event:e2\] 2026-12-20T10:00:00Z Watch fair[\s\S]*\[facebook:event:e1\] .*FCK v Brøndby at Parken/);
  });

  test('a large capsule is trimmed to the budget, newest posts first', async () => {
    const feed = Array.from({ length: 2000 }, (_, i) =>
      post('linkedin', `p${i}`, new Date(Date.UTC(2026, 0, 1) + i * 60_000).toISOString(), 'x'.repeat(300)),
    );
    const llm = new FakeLlm();
    await generate(input({ capsules: [capsule('linkedin', { feed })], budgetTokens: 10_000 }), llm);
    const prompt = llm.lastPrompt;
    expect(prompt.length).toBeLessThan(10_000 * 4 + 4_000);
    expect(prompt).toMatch(/linkedin:p1999\b/);
    expect(prompt).not.toMatch(/linkedin:p0\b/);
  });
});

describe('signal types and the summary', () => {
  test('each signal carries a type from the fixed set, and unknown types become post', async () => {
    const llm = new FakeLlm({
      signals: [
        { kind: 'post', type: 'event', title: 'Gig', reason: 'r', posts: ['linkedin:l1'] },
        { kind: 'post', type: 'gossip', title: 'Odd', reason: 'r', posts: ['linkedin:l2'] },
        { kind: 'post', title: 'Untyped', reason: 'r', posts: ['bluesky:b1'] },
      ],
    });
    const { signals } = await generate(input(), llm);
    expect(signals.map((s) => s.type)).toEqual(['event', 'post', 'post']);
  });

  test('the summary is the model\'s summary, or the first digest\'s when it gave none', async () => {
    const withSummary = await generate(input(), new FakeLlm({ summary: 'Two friends posted.', signals: [] }));
    expect(withSummary.summary).toBe('Two friends posted.');
    const fromDigest = await generate(
      input(),
      new FakeLlm({ signals: [{ kind: 'digest', title: 'Week', summary: 'A busy week.', reason: 'r', posts: ['linkedin:l1'] }] }),
    );
    expect(fromDigest.summary).toBe('A busy week.');
    expect((await generate(input(), new FakeLlm({ signals: [] }))).summary).toBeNull();
  });

  test('a mood that prioritises close friends says so in the prompt', async () => {
    const llm = new FakeLlm();
    await generate(input({ prioritiseCloseFriends: true }), llm);
    expect(llm.lastPrompt).toMatch(/close friends first/i);
  });
});
