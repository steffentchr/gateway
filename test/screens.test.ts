import { afterAll, beforeAll, expect, test } from 'vitest';
import { Browser, signIn, startGateway, type TestGateway } from './harness.ts';

// One smoke test per screen: it renders for a signed-in account and shows its main content.
let t: TestGateway;
let browser: Browser;
beforeAll(async () => {
  t = await startGateway();
  browser = await signIn(t.baseUrl);
});
afterAll(() => t.close());

test('sign in', async () => {
  const res = await new Browser(t.baseUrl).get('/sign-in');
  expect(res.html).toMatch(/name="password"/);
});

test('connect', async () => {
  const res = await browser.get('/connect');
  expect(res.status).toBe(200);
  expect(res.html).toMatch(/data-platform="facebook"/);
  expect(res.html).toMatch(/European/);
  expect(res.html).toMatch(/href="\/now">Continue/);
  const theta = await browser.get('/connect?query=theta');
  expect(theta.html).toMatch(/data-platform="theta"[\s\S]*?href="https:\/\/theta\.dk\/"[\s\S]*?Democratic digital infrastructure/);
});

test('platform card', async () => {
  const res = await browser.get('/platforms/theta');
  expect(res.status).toBe(200);
  expect(res.html).toMatch(/Theta/);
  expect((await browser.get('/platforms/nope')).status).toBe(404);
});

test('MCP', async () => {
  const res = await browser.get('/mcp');
  expect(res.html).toMatch(/claude mcp add --transport http gateway http:\/\/127\.0\.0\.1:\d+\/mcp/);
});

test('connections', async () => {
  const res = await browser.get('/connections');
  expect(res.status).toBe(200);
  expect(res.html).toMatch(/Connections/);
});

test('moods', async () => {
  const res = await browser.get('/moods');
  expect(res.html).toMatch(/What(&#39;|')s going on/);
  const id = res.html.match(/data-mood="(\d+)"/)![1];
  expect((await browser.get(`/moods/${id}`)).html).toMatch(/name="prompt"/);
});

test('now', async () => {
  const res = await browser.get('/now');
  expect(res.status).toBe(200);
  expect(res.html).toMatch(/data-empty="no-capsules"/);
});

test('me', async () => {
  const res = await browser.get('/me');
  expect(res.status).toBe(200);
  expect(res.html).toMatch(/name="edits"/);
});
