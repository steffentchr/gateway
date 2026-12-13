import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { Browser, PASSWORD, connectMcp, createToken, signIn, signedInMcp, startGateway, type TestGateway } from './harness.ts';

let t: TestGateway;
beforeAll(async () => {
  t = await startGateway({ usernames: ['steffen', 'anna'] });
});
afterAll(() => t.close());

describe('sign-in', () => {
  test('a listed user signs in and lands on the connect screen the first time', async () => {
    const browser = new Browser(t.baseUrl);
    const res = await browser.post('/sign-in', { username: 'steffen', password: PASSWORD });
    expect(res.status).toBe(303);
    expect(res.location).toBe('/connect');
    expect((await browser.get('/connect')).status).toBe(200);
  });

  test('a wrong password or an unlisted user is refused', async () => {
    const browser = new Browser(t.baseUrl);
    expect((await browser.post('/sign-in', { username: 'steffen', password: 'nope' })).status).toBe(401);
    expect((await browser.post('/sign-in', { username: 'mallory', password: PASSWORD })).status).toBe(401);
    expect((await browser.get('/connect')).location).toBe('/sign-in');
  });

  test('signing out ends the session', async () => {
    const browser = await signIn(t.baseUrl);
    await browser.post('/sign-out');
    expect((await browser.get('/connect')).location).toBe('/sign-in');
  });
});

describe('MCP tokens', () => {
  test('a revoked token is refused', async () => {
    const browser = await signIn(t.baseUrl);
    const token = await createToken(browser, 'laptop');
    const mcp = await connectMcp(t.baseUrl, token);
    await mcp.close();

    const page = await browser.get('/mcp');
    const id = page.html.match(/data-token-id="(\d+)"[^>]*data-token-name="laptop"/)?.[1];
    await browser.post(`/mcp/tokens/${id}/revoke`);
    await expect(connectMcp(t.baseUrl, token)).rejects.toThrow();
  });

  test('a request without a token is refused', async () => {
    const res = await fetch(`${t.baseUrl}/mcp`, { method: 'POST', body: '{}', headers: { 'content-type': 'application/json' } });
    expect(res.status).toBe(401);
  });
});

describe('Directory over MCP', () => {
  test('lists the twelve global platforms first, and hides non-social and closed platforms by default', async () => {
    const { mcp } = await signedInMcp(t);
    const all = await mcp.call('list_platforms', { include_hidden: true, limit: 1000 });
    expect(all.total).toBe(709);
    expect(all.platforms.slice(0, 12).map((p: any) => p.id)).toEqual([
      'facebook', 'instagram', 'linkedin', 'x', 'threads', 'tiktok', 'youtube', 'reddit', 'bluesky', 'mastodon', 'spotify', 'lastfm',
    ]);

    const visible = await mcp.call('list_platforms', { limit: 1000 });
    expect(visible.total).toBe(709 - 83);
    expect(visible.platforms.find((p: any) => p.name === 'ManoMano')).toBeUndefined();
    await mcp.close();
  });

  test('filters by name, country and category', async () => {
    const { mcp } = await signedInMcp(t);
    const oase = await mcp.call('list_platforms', { query: 'oase' });
    expect(oase.platforms.map((p: any) => p.id)).toContain('oase');

    const danishDating = await mcp.call('list_platforms', { country: 'Denmark', category: 'Dating', limit: 1000 });
    expect(danishDating.platforms.length).toBeGreaterThan(0);
    for (const p of danishDating.platforms) {
      expect(p.country).toBe('Denmark');
      expect(p.categories).toContain('Dating');
    }
    await mcp.close();
  });

  test('returns a platform card, or the Rebuild description when the platform has none', async () => {
    const { mcp } = await signedInMcp(t);
    const theta = await mcp.call('get_platform_card', { platform_id: 'theta' });
    expect(theta.card.summary).toMatch(/Theta/);
    const buycycle = await mcp.call('get_platform_card', { platform_id: 'buycycle' });
    expect(buycycle.card).toBeNull();
    expect(buycycle.directory_description).toBeTruthy();
    expect(await mcp.callError('get_platform_card', { platform_id: 'nope' })).toMatch(/Unknown platform/);
    await mcp.close();
  });
});

describe('connections', () => {
  test('connecting over MCP shows in the web connect screen, and disconnecting removes it', async () => {
    const { browser, mcp } = await signedInMcp(t, 'anna');
    await mcp.call('connect_platform', { platform_id: 'oase' });
    expect((await mcp.call('list_connections')).connections.map((c: any) => c.platform_id)).toEqual(['oase']);
    expect((await browser.get('/connect?query=oase')).html).toMatch(/data-platform="oase"[^>]*data-connected="true"/);

    await browser.post('/connect/oase/disconnect');
    expect((await mcp.call('list_connections')).connections).toEqual([]);
    await mcp.close();
  });

  test('connections belong to one account', async () => {
    const steffen = await signedInMcp(t, 'steffen');
    await steffen.mcp.call('connect_platform', { platform_id: 'linkedin' });
    const anna = await signedInMcp(t, 'anna');
    expect((await anna.mcp.call('list_connections')).connections.map((c: any) => c.platform_id)).not.toContain('linkedin');
    await steffen.mcp.close();
    await anna.mcp.close();
  });
});
