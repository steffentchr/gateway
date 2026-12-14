import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { signedInMcp, startGateway, type TestGateway } from './harness.ts';

let t: TestGateway;
beforeAll(async () => {
  t = await startGateway({ usernames: ['steffen', 'anna', 'bo', 'cy', 'di', 'ed', 'fi'] });
});
afterAll(() => t.close());

const anna = { native_id: 'u1', display_name: 'Anna Berg', username: 'annab', profile_url: 'https://bsky.app/profile/annab' };
const post = (id: string, text = `post ${id}`) => ({
  native_id: id,
  url: `https://bsky.app/profile/annab/post/${id}`,
  author: anna,
  created_at: '2026-12-01T08:00:00Z',
  text,
});

describe('pushing capsules', () => {
  test('a pushed capsule reads back with pushed_at set by Gateway, and connects the platform', async () => {
    const { mcp } = await signedInMcp(t, 'anna');
    await mcp.call('push_capsule', {
      platform_id: 'bluesky',
      capsule: { identity: { username: 'steffentchr', display_name: 'Steffen' }, feed: [post('p1')], groups: [] },
    });

    const capsule = await mcp.call('get_capsule', { platform_id: 'bluesky' });
    expect(capsule.capsule_version).toBe(1);
    expect(capsule.platform).toBe('bluesky');
    expect(Date.parse(capsule.pushed_at)).not.toBeNaN();
    expect(capsule.identity.username).toBe('steffentchr');
    expect(capsule.feed).toHaveLength(1);
    const { connections } = await mcp.call('list_connections');
    expect(connections).toMatchObject([{ platform_id: 'bluesky', has_capsule: true, pushed_at: capsule.pushed_at }]);
    await mcp.close();
  });

  test('a missing section stays missing and an empty section stays empty', async () => {
    const { mcp } = await signedInMcp(t, 'bo');
    await mcp.call('push_capsule', { platform_id: 'oase', capsule: { groups: [] } });
    const capsule = await mcp.call('get_capsule', { platform_id: 'oase' });
    expect(capsule.groups).toEqual([]);
    expect('events' in capsule).toBe(false);
    await mcp.close();
  });

  test('merging keeps earlier items and updates changed ones by native_id', async () => {
    const { mcp } = await signedInMcp(t, 'cy');
    await mcp.call('push_capsule', { platform_id: 'bluesky', capsule: { feed: [post('p1'), post('p2')] } });
    await mcp.call('push_capsule_section', { platform_id: 'bluesky', section: 'feed', items: [post('p2', 'edited'), post('p3')] });

    const { feed } = await mcp.call('get_capsule', { platform_id: 'bluesky' });
    expect(feed.map((p: any) => [p.native_id, p.text])).toEqual([
      ['p1', 'post p1'],
      ['p2', 'edited'],
      ['p3', 'post p3'],
    ]);
    await mcp.close();
  });

  test('a second whole-capsule push merges each section it carries and leaves the others alone', async () => {
    const { mcp } = await signedInMcp(t, 'cy');
    await mcp.call('push_capsule', { platform_id: 'oase', capsule: { feed: [post('a')], contacts: [anna] } });
    await mcp.call('push_capsule', { platform_id: 'oase', capsule: { feed: [post('b')] } });
    const capsule = await mcp.call('get_capsule', { platform_id: 'oase' });
    expect(capsule.feed.map((p: any) => p.native_id)).toEqual(['a', 'b']);
    expect(capsule.contacts).toHaveLength(1);
    await mcp.close();
  });

  test('replace mode starts a section over', async () => {
    const { mcp } = await signedInMcp(t, 'di');
    await mcp.call('push_capsule', { platform_id: 'bluesky', capsule: { feed: [post('p1'), post('p2')] } });
    await mcp.call('push_capsule_section', { platform_id: 'bluesky', section: 'feed', items: [post('p9')], mode: 'replace' });
    expect((await mcp.call('get_capsule', { platform_id: 'bluesky' })).feed.map((p: any) => p.native_id)).toEqual(['p9']);
    await mcp.close();
  });

  test('extensions are kept as pushed', async () => {
    const { mcp } = await signedInMcp(t, 'di');
    await mcp.call('push_capsule', {
      platform_id: 'linkedin',
      capsule: { identity: { username: 'st', display_name: 'S', extensions: { headline: 'CTO' } }, extensions: { someKey: [1, 2] } },
    });
    const capsule = await mcp.call('get_capsule', { platform_id: 'linkedin' });
    expect(capsule.identity.extensions).toEqual({ headline: 'CTO' });
    expect(capsule.extensions).toEqual({ someKey: [1, 2] });
    await mcp.close();
  });
});

describe('invalid pushes', () => {
  test('a post without a url is rejected with the field named, and the capsule is unchanged', async () => {
    const { mcp } = await signedInMcp(t, 'ed');
    await mcp.call('push_capsule', { platform_id: 'bluesky', capsule: { feed: [post('p1')] } });
    const { url: _url, ...noUrl } = post('p2');
    const message = await mcp.callError('push_capsule_section', { platform_id: 'bluesky', section: 'feed', items: [noUrl] });
    expect(message).toMatch(/feed\.0\.url/);
    expect((await mcp.call('get_capsule', { platform_id: 'bluesky' })).feed).toHaveLength(1);
    await mcp.close();
  });

  test('duplicate native_ids in one push are rejected', async () => {
    const { mcp } = await signedInMcp(t, 'ed');
    expect(await mcp.callError('push_capsule', { platform_id: 'x', capsule: { feed: [post('d'), post('d')] } })).toMatch(/native_id d/);
    await mcp.close();
  });

  test('unknown platforms and unknown sections are rejected', async () => {
    const { mcp } = await signedInMcp(t, 'ed');
    expect(await mcp.callError('push_capsule', { platform_id: 'nope', capsule: {} })).toMatch(/Unknown platform/);
    expect(await mcp.callError('push_capsule_section', { platform_id: 'x', section: 'likes', items: [] })).toMatch(/section/);
    await mcp.close();
  });
});

describe('deleting and disconnecting', () => {
  test('disconnecting can keep or delete the capsule', async () => {
    const { mcp } = await signedInMcp(t, 'fi');
    await mcp.call('push_capsule', { platform_id: 'bluesky', capsule: { feed: [post('p1')] } });
    await mcp.call('push_capsule', { platform_id: 'oase', capsule: { feed: [post('p1')] } });

    await mcp.call('disconnect_platform', { platform_id: 'bluesky' });
    expect((await mcp.call('get_capsule', { platform_id: 'bluesky' })).feed).toHaveLength(1);

    await mcp.call('disconnect_platform', { platform_id: 'oase', delete_capsule: true });
    expect(await mcp.callError('get_capsule', { platform_id: 'oase' })).toMatch(/No capsule/);

    await mcp.call('delete_capsule', { platform_id: 'bluesky' });
    expect(await mcp.callError('get_capsule', { platform_id: 'bluesky' })).toMatch(/No capsule/);
    await mcp.close();
  });

  test('the capsule schema is available to MCP clients', async () => {
    const { mcp } = await signedInMcp(t, 'fi');
    const schema = await mcp.call('get_capsule_schema');
    expect(schema.properties.feed).toBeTruthy();
    expect(JSON.stringify(schema)).toMatch(/native_id/);
    await mcp.close();
  });
});

describe('connections screen', () => {
  test('shows each connected platform with its capsule status, and the capsule viewer shows the capsule', async () => {
    const { browser, mcp } = await signedInMcp(t, 'steffen');
    await mcp.call('connect_platform', { platform_id: 'oase' });
    await mcp.call('push_capsule', { platform_id: 'bluesky', capsule: { feed: [post('p1', 'hello from bluesky')] } });

    const page = await browser.get('/connections');
    expect(page.html).toMatch(/data-connection="bluesky"[^>]*data-has-capsule="true"/);
    expect(page.html).toMatch(/data-connection="oase"[^>]*data-has-capsule="false"/);
    expect((await browser.get('/connections/bluesky/capsule')).html).toMatch(/hello from bluesky/);

    await browser.post('/connections/bluesky/capsule/delete');
    expect(await mcp.callError('get_capsule', { platform_id: 'bluesky' })).toMatch(/No capsule/);
    expect((await mcp.call('list_connections')).connections.find((c: any) => c.platform_id === 'bluesky').has_capsule).toBe(false);

    await mcp.call('push_capsule', { platform_id: 'bluesky', capsule: { feed: [post('p2')] } });
    await browser.post('/connections/bluesky/disconnect', { delete_capsule: '1' });
    expect(await mcp.callError('get_capsule', { platform_id: 'bluesky' })).toMatch(/No capsule/);
    await mcp.close();
  });
});

test('only web URLs are accepted', async () => {
  const { mcp } = await signedInMcp(t, 'fi');
  const bad = { ...post('js'), url: 'javascript:alert(1)' };
  expect(await mcp.callError('push_capsule_section', { platform_id: 'x', section: 'feed', items: [bad] })).toMatch(/feed\.0\.url/);
  await mcp.close();
});
