import { afterAll, beforeAll, expect, test } from 'vitest';
import { FakeLlm } from './fake-llm.ts';
import { signIn, startGateway, type TestGateway } from './harness.ts';

let t: TestGateway;
beforeAll(async () => {
  t = await startGateway({ llm: new FakeLlm({ groups: [], signals: [] }) });
});
afterAll(() => t.close());

const connected = async (browser: Awaited<ReturnType<typeof signIn>>) =>
  [...(await browser.get('/explore')).html.matchAll(/data-platform="([^"]+)" data-connected="true"/g)].map((m) => m[1]).sort();

test('the platform step searches the Directory in place and only changes the platforms it shows', async () => {
  const browser = await signIn(t, 'onboarder', { onboard: true });
  await browser.post('/connect/oase', { back: '/start/platforms' });

  const search = (await browser.get('/start/platforms?query=theta')).html;
  expect(search).toMatch(/name="platforms" value="theta"/);
  expect(search).toMatch(/name="platforms" value="facebook"/);

  await browser.post('/start/platforms', { shown: ['facebook', 'linkedin', 'theta'], platforms: ['linkedin', 'theta'] });
  expect(await connected(browser)).toEqual(['linkedin', 'oase', 'theta']);
});

test('the MCP step makes one token, however often it is opened', async () => {
  const browser = await signIn(t, 'tokens', { onboard: true });
  expect((await browser.post('/start/mcp')).html).toMatch(/data-token="gw_/);
  const again = (await browser.post('/start/mcp')).html;
  expect(again).not.toMatch(/data-token=/);
  expect(again).toMatch(/already made a token/);
  expect([...(await browser.get('/account')).html.matchAll(/data-token-id=/g)]).toHaveLength(1);
});

test('the done screen counts platforms, people and no-thank-yous, and onboarding is not shown again', async () => {
  const browser = await signIn(t, 'finisher', { onboard: true });
  const done = (await browser.get('/start/done')).html;
  expect(done).toMatch(/Platforms connected[\s\S]*People you know[\s\S]*No thank yous/);
  expect(done).not.toMatch(/Capsules pushed/);
  await browser.post('/start/done');
  expect((await browser.get('/start')).location).toBe('/feed');
});
