import { afterAll, beforeAll, expect, test } from 'vitest';
import { Browser, signIn, startGateway, type TestGateway } from './harness.ts';

// One smoke test per screen: it renders and shows its main content.
let t: TestGateway;
let browser: Browser;
beforeAll(async () => {
  t = await startGateway();
  browser = await signIn(t);
});
afterAll(() => t.close());

const ok = async (path: string, pattern: RegExp, b = browser) => {
  const res = await b.get(path);
  expect(res.status, path).toBe(200);
  expect(res.html, path).toMatch(pattern);
  return res.html;
};

test('welcome, email and code', async () => {
  const visitor = new Browser(t.baseUrl);
  await ok('/', /Bring your social world with you[\s\S]*href="\/sign-in\/email"/, visitor);
  await ok('/sign-in/email', /What(&#39;|')s your email\?[\s\S]*name="email"/, visitor);
  await ok('/sign-in/code?email=a%40b.example', /Check your inbox[\s\S]*a@b\.example[\s\S]*name="code"/, visitor);
});

test('onboarding', async () => {
  const fresh = await signIn(t, 'fresh', { onboard: true });
  await ok('/start', /start from zero[\s\S]*Skip, start empty/, fresh);
  await ok('/start/platforms', /name="platforms" value="facebook"/, fresh);
  await ok('/start/mcp', /Create my MCP token/, fresh);
  await ok('/start/world', /Here(&#39;|')s your social world[\s\S]*More to explore/, fresh);
  await ok('/start/done', /Platforms connected[\s\S]*Open my feed/, fresh);
});

test('the four tabs', async () => {
  const feed = await ok('/feed', /data-empty="no-capsules"/);
  expect(feed).toMatch(/<nav class="tabbar">[\s\S]*href="\/feed" class="on"[\s\S]*\/people[\s\S]*\/explore[\s\S]*\/agent/);
  await ok('/people', /data-empty="people"/);
  await ok('/explore', /You(&#39;|')re already on these[\s\S]*More to explore[\s\S]*href="\/explore\/directory"/);
  await ok('/agent', /never sends or pays/);
});

test('Directory and platform card', async () => {
  await ok('/explore/directory', /data-platform="facebook"[\s\S]*European/);
  await ok('/explore/directory?query=theta', /data-platform="theta"[\s\S]*Democratic digital infrastructure[\s\S]*theta\.dk/);
  await ok('/platforms/theta', /Theta/);
  expect((await browser.get('/platforms/nope')).status).toBe(404);
});

test('moods and account', async () => {
  const moods = await ok('/feed/controls', /Make your feed yours[\s\S]*Your moods[\s\S]*What(&#39;|')s going on/);
  const id = moods.match(/data-mood="(\d+)"/)![1];
  await ok(`/moods/${id}`, /name="prompt"/);
  await ok('/account', /fresh|steffen@example\.com[\s\S]*Core profile[\s\S]*Time zone[\s\S]*claude mcp add --scope user --transport http gateway http:\/\/127\.0\.0\.1:\d+\/mcp/);
});

test('old pages redirect to their new homes', async () => {
  for (const [from, to] of [['/now', '/feed'], ['/connect', '/explore/directory'], ['/connections', '/explore'], ['/me', '/account#profile'], ['/mcp', '/account#mcp']]) {
    const res = await browser.get(from);
    expect(res.status, from).toBe(301);
    expect(res.location, from).toBe(to);
  }
});
