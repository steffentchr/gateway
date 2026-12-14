import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'vitest';
import { FakeLlm } from './fake-llm.ts';
import { signedInMcp, startGateway, type TestGateway } from './harness.ts';

const llm = new FakeLlm();
let t: TestGateway;
beforeAll(async () => {
  t = await startGateway({ usernames: ['steffen', 'anna', 'bo', 'cy', 'di', 'ed', 'fi'], llm });
});
afterAll(() => t.close());
beforeEach(() => llm.reply({ signals: [] }));

const author = { native_id: 'a1', display_name: 'Anna Berg' };
const post = (id: string) => ({ native_id: id, url: `https://bsky.app/p/${id}`, author, created_at: '2026-12-01T08:00:00Z', text: `post ${id}` });
const signal = (...ids: string[]) => ({ kind: 'post', title: `about ${ids.join(' ')}`, reason: 'fits', posts: ids.map((id) => `bluesky:${id}`) });
const settle = () => t.gateway.core.generation.idle();

describe('when generation runs', () => {
  test('saving a mood generates its results', async () => {
    const { mcp } = await signedInMcp(t, 'anna');
    await mcp.call('push_capsule', { platform_id: 'bluesky', capsule: { feed: [post('p1')] } });
    llm.reply({ signals: [signal('p1')] });
    const mood = await mcp.call('create_mood', { name: 'Watches', prompt: 'watch collectors' });
    await settle();

    const results = await mcp.call('get_results', { mood_id: mood.id });
    expect(results.signals.map((s: any) => s.posts[0].url)).toEqual(['https://bsky.app/p/p1']);
    expect(results.stale).toBe(false);
    expect(llm.lastPrompt).toMatch(/watch collectors/);
    await mcp.close();
  });

  test('refresh with wait returns fresh results for the current mood', async () => {
    const { mcp } = await signedInMcp(t, 'bo');
    await mcp.call('push_capsule', { platform_id: 'bluesky', capsule: { feed: [post('p1'), post('p2')] } });
    llm.reply({ signals: [signal('p2'), signal('p1')] });
    const results = await mcp.call('refresh', { wait: true });
    expect(results.mood.name).toBe("What's going on");
    expect(results.signals.map((s: any) => s.title)).toEqual(['about p2', 'about p1']);
    await mcp.close();
  });

  test('a push marks results stale without regenerating', async () => {
    const { mcp } = await signedInMcp(t, 'cy');
    await mcp.call('push_capsule', { platform_id: 'bluesky', capsule: { feed: [post('p1')] } });
    await mcp.call('refresh', { wait: true });
    const before = llm.requests.length;

    await mcp.call('push_capsule', { platform_id: 'bluesky', capsule: { feed: [post('p2')] } });
    await settle();
    expect(llm.requests.length).toBe(before);
    expect((await mcp.call('get_results')).stale).toBe(true);
    await mcp.close();
  });

  test('becoming current regenerates only when capsules changed since the last run', async () => {
    const { mcp } = await signedInMcp(t, 'di');
    await mcp.call('push_capsule', { platform_id: 'bluesky', capsule: { feed: [post('p1')] } });
    const other = await mcp.call('create_mood', { name: 'Other', prompt: 'other things' });
    const home = (await mcp.call('get_current_mood')).id;
    await mcp.call('refresh', { mood_id: home, wait: true });
    await settle();

    // Other was generated when it was saved; nothing changed since, so switching to it doesn't run.
    let before = llm.requests.length;
    await mcp.call('set_current_mood', { mood_id: other.id });
    await settle();
    expect(llm.requests.length).toBe(before);

    // After a push, switching back to home runs it again.
    await mcp.call('push_capsule', { platform_id: 'bluesky', capsule: { feed: [post('p2')] } });
    before = llm.requests.length;
    await mcp.call('set_current_mood', { mood_id: home });
    await settle();
    expect(llm.requests.length).toBe(before + 1);
    expect((await mcp.call('get_results')).stale).toBe(false);
    await mcp.close();
  });

  test('a failed run is reported and the previous results stay', async () => {
    const { mcp } = await signedInMcp(t, 'ed');
    await mcp.call('push_capsule', { platform_id: 'bluesky', capsule: { feed: [post('p1')] } });
    llm.reply({ signals: [signal('p1')] });
    await mcp.call('refresh', { wait: true });

    llm.reply(new Error('Infercom is down'));
    const results = await mcp.call('refresh', { wait: true });
    expect(results.signals.map((s: any) => s.title)).toEqual(['about p1']);
    expect(results.last_error).toMatch(/Infercom is down/);
    await mcp.close();
  });
});

describe('done', () => {
  test('a done post never comes back, in any mood, and its signal disappears straight away', async () => {
    const { mcp } = await signedInMcp(t, 'fi');
    await mcp.call('push_capsule', { platform_id: 'bluesky', capsule: { feed: [post('p1'), post('p2')] } });
    llm.reply({ signals: [signal('p1'), signal('p2')] });
    await mcp.call('refresh', { wait: true });

    await mcp.call('mark_done', { posts: [{ platform_id: 'bluesky', native_id: 'p1' }] });
    expect((await mcp.call('get_results')).signals.map((s: any) => s.title)).toEqual(['about p2']);

    const other = await mcp.call('create_mood', { name: 'Other', prompt: 'other' });
    llm.reply({ signals: [signal('p1'), signal('p2')] });
    const results = await mcp.call('refresh', { mood_id: other.id, wait: true });
    expect(results.signals.map((s: any) => s.title)).toEqual(['about p2']);
    expect(llm.lastPrompt).not.toMatch(/bluesky:p1\b/);
    await mcp.close();
  });
});

describe('now screen', () => {
  test('shows the current mood with signals, deep links and reasons, and marks done', async () => {
    const { browser, mcp } = await signedInMcp(t, 'steffen');
    expect((await browser.get('/now')).html).toMatch(/data-empty="no-capsules"/);

    await mcp.call('push_capsule', { platform_id: 'bluesky', capsule: { feed: [post('p1')] } });
    llm.reply({ signals: [signal('p1')] });
    await browser.post('/now/refresh');
    await settle();

    const page = await browser.get('/now');
    expect(page.html).toMatch(/href="https:\/\/bsky\.app\/p\/p1"/);
    expect(page.html).toMatch(/fits/);
    await browser.post('/now/done', { posts: 'bluesky:p1' });
    expect((await browser.get('/now')).html).not.toMatch(/bsky\.app\/p\/p1/);
    await mcp.close();
  });
});

describe('connections and staleness', () => {
  test('connecting or disconnecting a platform marks results stale', async () => {
    const { mcp } = await signedInMcp(t, 'anna');
    await mcp.call('push_capsule', { platform_id: 'bluesky', capsule: { feed: [post('s1')] } });
    await mcp.call('refresh', { wait: true });
    expect((await mcp.call('get_results')).stale).toBe(false);

    await mcp.call('disconnect_platform', { platform_id: 'bluesky' });
    expect((await mcp.call('get_results')).stale).toBe(true);

    await mcp.call('connect_platform', { platform_id: 'bluesky' });
    await mcp.call('refresh', { wait: true });
    await mcp.call('connect_platform', { platform_id: 'oase' });
    expect((await mcp.call('get_results')).stale).toBe(true);
    await mcp.close();
  });
});
