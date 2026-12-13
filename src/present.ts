import type { Connection } from './connections.ts';
import type { Platform } from './directory.ts';

// The shapes Gateway shows to MCP clients: snake_case, like the capsule schema.

export function presentPlatform(p: Platform) {
  return {
    id: p.id,
    name: p.name,
    url: p.url,
    country: p.country,
    categories: p.categories,
    tier: p.tier,
    directory_description: p.directoryDescription,
    hidden: p.hidden,
  };
}

export function presentPlatformCard(p: Platform) {
  return { ...presentPlatform(p), card: p.card };
}

export function presentConnection(c: Connection) {
  return { platform_id: c.platformId, connected_at: c.connectedAt.toISOString() };
}
