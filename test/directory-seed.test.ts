import { afterAll, beforeAll, expect, test } from 'vitest';
import { seedDirectory } from '../src/directory.ts';
import { signedInMcp, startGateway, type TestGateway } from './harness.ts';

let t: TestGateway;
beforeAll(async () => {
  t = await startGateway();
});
afterAll(() => t.close());

test('the seed loads every platform with unique ids, and reloading leaves connections alone', async () => {
  const { mcp } = await signedInMcp(t);
  await mcp.call('connect_platform', { platform_id: 'theta' });

  expect(await seedDirectory(t.gateway.core.sql)).toBe(709);

  const all = await mcp.call('list_platforms', { include_hidden: true, limit: 1000 });
  expect(new Set(all.platforms.map((p: any) => p.id)).size).toBe(709);
  expect((await mcp.call('list_connections')).connections.map((c: any) => c.platform_id)).toEqual(['theta']);
  await mcp.close();
});

test('platform cards keep the seed file field names', async () => {
  const { mcp } = await signedInMcp(t);
  const { card } = await mcp.call('get_platform_card', { platform_id: 'oase' });
  expect(Object.keys(card)).toEqual(expect.arrayContaining(['capsule_sections', 'is_social', 'signup_url']));
  await mcp.close();
});
