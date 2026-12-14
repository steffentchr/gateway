import { randomBytes } from 'node:crypto';
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { migrate } from '../src/db/db.ts';
import { ADMIN_URL } from './global-setup.ts';
import { Browser, signIn, signedInMcp, startGateway, type TestGateway } from './harness.ts';

let now = new Date('2026-12-14T08:00:00Z');
let t: TestGateway;
beforeAll(async () => {
  t = await startGateway({ now: () => now });
});
afterAll(() => t.close());

async function requestCode(email: string) {
  const browser = new Browser(t.baseUrl);
  const res = await browser.post('/sign-in/email', { email });
  expect(res.status).toBe(303);
  expect(res.location).toBe(`/sign-in/code?email=${encodeURIComponent(email.trim().toLowerCase())}`);
  return { browser, code: t.mailer.codeFor(email.trim().toLowerCase()) };
}

describe('email and code', () => {
  test('a new address gets a code, signs up, and starts onboarding; next time it goes to the feed', async () => {
    const { browser, code } = await requestCode('new@example.com');
    const res = await browser.post('/sign-in/code', { email: 'new@example.com', code });
    expect(res.status).toBe(303);
    expect(res.location).toBe('/start');
    await browser.post('/start/skip');

    const again = await requestCode('NEW@example.com ');
    const second = await again.browser.post('/sign-in/code', { email: 'new@example.com', code: again.code });
    expect(second.location).toBe('/feed');
  });

  test('a code works once', async () => {
    const { browser, code } = await requestCode('once@example.com');
    await browser.post('/sign-in/code', { email: 'once@example.com', code });
    const reuse = await new Browser(t.baseUrl).post('/sign-in/code', { email: 'once@example.com', code });
    expect(reuse.status).toBe(401);
    expect(reuse.html).toMatch(/used or replaced/);
  });

  test('a code expires after 10 minutes', async () => {
    const { browser, code } = await requestCode('late@example.com');
    now = new Date(now.getTime() + 11 * 60_000);
    const res = await browser.post('/sign-in/code', { email: 'late@example.com', code });
    expect(res.status).toBe(401);
    expect(res.html).toMatch(/expired/);
  });

  test('asking again voids the earlier code', async () => {
    const first = await requestCode('twice@example.com');
    const second = await requestCode('twice@example.com');
    expect((await first.browser.post('/sign-in/code', { email: 'twice@example.com', code: first.code })).status).toBe(401);
    expect((await second.browser.post('/sign-in/code', { email: 'twice@example.com', code: second.code })).status).toBe(303);
  });

  test('five wrong codes burn the code', async () => {
    const { browser, code } = await requestCode('guess@example.com');
    const wrong = code === '000000' ? '000001' : '000000';
    for (let i = 0; i < 4; i++) expect((await browser.post('/sign-in/code', { email: 'guess@example.com', code: wrong })).html).toMatch(/isn.*t right/);
    expect((await browser.post('/sign-in/code', { email: 'guess@example.com', code: wrong })).html).toMatch(/Too many/);
    expect((await browser.post('/sign-in/code', { email: 'guess@example.com', code })).status).toBe(401);
  });

  test('a malformed address is refused', async () => {
    const res = await new Browser(t.baseUrl).post('/sign-in/email', { email: 'not-an-email' });
    expect(res.status).toBe(400);
    expect(res.html).toMatch(/look like an email/);
  });

  test('signing out ends the session', async () => {
    const browser = await signIn(t, 'out');
    expect((await browser.get('/feed')).status).toBe(200);
    await browser.post('/sign-out');
    expect((await browser.get('/feed')).location).toBe('/');
  });
});

describe('changing email', () => {
  test('needs a code sent to the new address', async () => {
    const { browser, mcp } = await signedInMcp(t, 'mover');
    await mcp.call('connect_platform', { platform_id: 'oase' });
    await browser.post('/account/email', { email: 'moved@example.com' });
    const code = t.mailer.codeFor('moved@example.com');

    expect((await browser.post('/account/email/confirm', { email: 'moved@example.com', code: '999999' === code ? '111111' : '999999' })).status).toBe(400);
    expect((await browser.post('/account/email/confirm', { email: 'moved@example.com', code })).status).toBe(303);
    expect((await browser.get('/account')).html).toMatch(/moved@example\.com/);

    const back = await signIn(t, 'moved@example.com');
    expect((await back.get('/explore')).html).toMatch(/data-platform="oase"/);
    await mcp.close();
  });

  test("can't take an address another account uses", async () => {
    await signIn(t, 'taken');
    const browser = await signIn(t, 'taker');
    const res = await browser.post('/account/email', { email: 'taken@example.com' });
    expect(res.status).toBe(400);
    expect(res.html).toMatch(/already uses/);
  });
});

test('the username account steffen moves to steffen@refresh.dk and keeps its data', async () => {
  const dbName = `test_${randomBytes(6).toString('hex')}`;
  const admin = postgres(ADMIN_URL, { max: 1, onnotice: () => {} });
  await admin.unsafe(`create database ${dbName}`);
  const url = new URL(ADMIN_URL);
  url.pathname = `/${dbName}`;
  const sql = postgres(url.toString(), { max: 1, onnotice: () => {} });
  try {
    await migrate(sql, { until: '005' });
    const [{ id }] = await sql`insert into accounts (username) values ('steffen') returning id`;
    await sql`insert into moods (account_id, name, prompt) values (${id}, 'Mine', 'x')`;
    await migrate(sql);
    const [account] = await sql`select email, onboarded_at from accounts where id = ${id}`;
    expect(account.email).toBe('steffen@refresh.dk');
    expect(account.onboarded_at).not.toBeNull();
    expect((await sql`select name from moods where account_id = ${id}`).map((r) => r.name)).toContain('Mine');
  } finally {
    await sql.end();
    await admin.unsafe(`drop database ${dbName} with (force)`);
    await admin.end();
  }
});
