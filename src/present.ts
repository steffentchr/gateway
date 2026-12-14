import type { StoredNudge } from './agent/nudges.ts';
import type { Connection } from './connections.ts';
import type { Platform } from './directory.ts';
import type { Results } from './generation/service.ts';
import type { Mood } from './moods.ts';
import type { Person } from './people/people.ts';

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
  return {
    platform_id: c.platformId,
    connected_at: c.connectedAt.toISOString(),
    has_capsule: c.pushedAt !== null,
    pushed_at: c.pushedAt?.toISOString() ?? null,
  };
}

export function presentResults(r: Results) {
  return {
    mood: presentMood(r.mood),
    summary: r.summary,
    generated_at: r.generatedAt?.toISOString() ?? null,
    stale: r.stale,
    running: r.running,
    last_error: r.lastError,
    signals: r.signals,
    recommendations: r.recommendations,
  };
}

export function presentMood(m: Mood) {
  return { id: m.id, name: m.name, prompt: m.prompt, windows: m.windows, prioritise_close_friends: m.prioritiseCloseFriends };
}

export function presentPerson(p: Person) {
  return {
    id: p.id,
    display_name: p.displayName,
    note: p.note,
    close_friend: p.closeFriend,
    never_miss: p.neverMiss,
    contacts: p.contacts.map((c) => ({ ref: c.ref, kind: c.kind, name: c.name, platform_id: c.platformId, profile_url: c.profileUrl })),
  };
}

export function presentNudge(n: StoredNudge) {
  return {
    id: n.id,
    title: n.title,
    draft: n.draft,
    reason: n.reason,
    link: n.link,
    people: n.people,
    mood: n.mood,
    new: n.status === 'new',
    created_at: n.createdAt.toISOString(),
  };
}
