import { afterAll, beforeAll, describe, expect, test } from 'vitest';
import { signedInMcp, startGateway, type TestGateway } from './harness.ts';

// A settable clock, shared with the gateway.
let now = new Date('2026-12-14T08:00:00Z');
const clock = () => now;

let t: TestGateway;
beforeAll(async () => {
  t = await startGateway({ usernames: ['steffen', 'anna', 'bo', 'cy', 'di', 'ed'], now: clock });
});
afterAll(() => t.close());

describe('moods', () => {
  test('a new account starts in "What\'s going on"', async () => {
    const { mcp } = await signedInMcp(t, 'anna');
    const { moods } = await mcp.call('list_moods');
    expect(moods.map((m: any) => m.name)).toEqual(["What's going on"]);
    expect((await mcp.call('get_current_mood')).name).toBe("What's going on");
    await mcp.close();
  });

  test('moods can be created, edited, switched to and deleted, but not the last one', async () => {
    const { mcp } = await signedInMcp(t, 'bo');
    const watches = await mcp.call('create_mood', { name: 'Vintage watches', prompt: 'Show me watch collectors and auctions' });
    await mcp.call('update_mood', { mood_id: watches.id, prompt: 'Show me watch collectors, auctions and fairs' });
    await mcp.call('set_current_mood', { mood_id: watches.id });
    const current = await mcp.call('get_current_mood');
    expect(current.name).toBe('Vintage watches');
    expect(current.prompt).toMatch(/fairs/);

    // Deleting the current mood falls back to the most recently used other mood.
    await mcp.call('delete_mood', { mood_id: watches.id });
    expect((await mcp.call('get_current_mood')).name).toBe("What's going on");
    const { moods } = await mcp.call('list_moods');
    expect(await mcp.callError('delete_mood', { mood_id: moods[0].id })).toMatch(/last mood/);
    await mcp.close();
  });

  test("one account can't see or touch another account's moods", async () => {
    const a = await signedInMcp(t, 'anna');
    const b = await signedInMcp(t, 'bo');
    const secret = await a.mcp.call('create_mood', { name: 'Secret', prompt: 'x' });
    expect(await b.mcp.callError('set_current_mood', { mood_id: secret.id })).toMatch(/Unknown mood/);
    expect(await b.mcp.callError('delete_mood', { mood_id: secret.id })).toMatch(/Unknown mood/);
    await a.mcp.close();
    await b.mcp.close();
  });
});

describe('mood windows', () => {
  const weekdays = ['mon', 'tue', 'wed', 'thu', 'fri'];

  test('overlapping windows are refused, naming the clash', async () => {
    const { mcp } = await signedInMcp(t, 'cy');
    await mcp.call('create_mood', { name: 'Commute', prompt: 'news', windows: [{ days: weekdays, start: '07:00', end: '09:00' }] });
    const message = await mcp.callError('create_mood', {
      name: 'Breakfast',
      prompt: 'family',
      windows: [{ days: ['fri', 'sat'], start: '08:30', end: '10:00' }],
    });
    expect(message).toMatch(/overlaps.*Commute/);
    expect(await mcp.callError('create_mood', { name: 'Bad', prompt: 'x', windows: [{ days: ['mon'], start: '10:00', end: '09:00' }] })).toMatch(/end/);
    await mcp.close();
  });

  test('a window start makes its mood current, and a manual switch holds until the next window starts', async () => {
    now = new Date('2026-12-14T05:00:00Z');
    const { mcp } = await signedInMcp(t, 'di');
    const commute = await mcp.call('create_mood', { name: 'Commute', prompt: 'news', windows: [{ days: weekdays, start: '07:00', end: '09:00' }] });
    const watches = await mcp.call('create_mood', { name: 'Watches', prompt: 'watches' });

    // Monday 14 Dec 2026, 06:30 in Copenhagen (UTC+1): before the window.
    now = new Date('2026-12-14T05:30:00Z');
    await t.gateway.scheduler.tick();
    expect((await mcp.call('get_current_mood')).name).toBe("What's going on");

    now = new Date('2026-12-14T06:01:00Z'); // 07:01 local
    await t.gateway.scheduler.tick();
    expect((await mcp.call('get_current_mood')).id).toBe(commute.id);

    now = new Date('2026-12-14T07:00:00Z'); // 08:00 local, inside the window
    await mcp.call('set_current_mood', { mood_id: watches.id });
    now = new Date('2026-12-14T07:30:00Z');
    await t.gateway.scheduler.tick();
    expect((await mcp.call('get_current_mood')).id).toBe(watches.id);

    now = new Date('2026-12-14T12:00:00Z'); // after the window: the last current mood stays
    await t.gateway.scheduler.tick();
    expect((await mcp.call('get_current_mood')).id).toBe(watches.id);

    now = new Date('2026-12-15T06:00:00Z'); // Tuesday 07:00 local: the next window starts
    await t.gateway.scheduler.tick();
    expect((await mcp.call('get_current_mood')).id).toBe(commute.id);
    await mcp.close();
  });

  test("windows follow the account's time zone across a daylight saving change", async () => {
    const { mcp } = await signedInMcp(t, 'ed');
    const commute = await mcp.call('create_mood', { name: 'Commute', prompt: 'news', windows: [{ days: ['mon'], start: '07:00', end: '09:00' }] });
    // Summer time starts on Sunday 28 March 2027; on Monday 07:30 in Copenhagen is 05:30 UTC.
    now = new Date('2027-03-29T05:30:00Z');
    await t.gateway.scheduler.tick();
    expect((await mcp.call('get_current_mood')).id).toBe(commute.id);
    await mcp.close();
  });

  test('a mood can be given windows in another time zone', async () => {
    const { mcp } = await signedInMcp(t, 'steffen');
    expect((await mcp.call('get_current_mood')).time_zone).toBe('Europe/Copenhagen');
    await mcp.call('set_time_zone', { time_zone: 'America/New_York' });
    const evening = await mcp.call('create_mood', { name: 'Evening', prompt: 'family', windows: [{ days: ['mon'], start: '18:00', end: '22:00' }] });
    now = new Date('2027-03-29T22:30:00Z'); // Monday 18:30 in New York
    await t.gateway.scheduler.tick();
    expect((await mcp.call('get_current_mood')).id).toBe(evening.id);
    expect(await mcp.callError('set_time_zone', { time_zone: 'Mars/Olympus' })).toMatch(/time zone/);
    await mcp.close();
  });
});

describe('moods screen', () => {
  test('lists moods and switches the current mood', async () => {
    const { browser, mcp } = await signedInMcp(t, 'anna');
    const footy = await mcp.call('create_mood', { name: 'Football', prompt: 'Superliga' });
    const page = await browser.get('/moods');
    expect(page.html).toMatch(/data-mood="\d+"[^>]*data-current="true"[^>]*>[\s\S]*?What(&#39;|')s going on/);
    await browser.post(`/moods/${footy.id}/current`);
    expect((await mcp.call('get_current_mood')).name).toBe('Football');

    await browser.post('/moods', { name: 'Morning', prompt: 'industry news', windows: 'mon tue 07:00-08:00' });
    const morning = (await mcp.call('list_moods')).moods.find((m: any) => m.name === 'Morning');
    expect(morning.windows).toEqual([{ days: ['mon', 'tue'], start: '07:00', end: '08:00' }]);
    await mcp.close();
  });
});
