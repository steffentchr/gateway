import { GatewayError } from './errors.ts';

// Gateway names capsule items as "<platform>:<native_id>" for posts and
// "<platform>:<kind>:<native_id>" for contacts, groups and events, so they read the same in prompts,
// stored results and forms.

export const postRef = (platformId: string, nativeId: string) => `${platformId}:${nativeId}`;
export const contactRef = (platformId: string, nativeId: string) => `${platformId}:person:${nativeId}`;
export const groupRef = (platformId: string, nativeId: string) => `${platformId}:group:${nativeId}`;
export const eventRef = (platformId: string, nativeId: string) => `${platformId}:event:${nativeId}`;

const CONTACT_REF = /^([^:]+):person:(.+)$/;

export function parseContactRef(ref: string): { platformId: string; nativeId: string } {
  const match = ref.match(CONTACT_REF);
  if (!match) throw new GatewayError(`Give a contact id, like "bluesky:person:abc", not "${ref}"`);
  return { platformId: match[1], nativeId: match[2] };
}

export function parsePostRef(ref: string): { platform_id: string; native_id: string } | null {
  const at = ref.indexOf(':');
  return at > 0 ? { platform_id: ref.slice(0, at), native_id: ref.slice(at + 1) } : null;
}

// Splits are stored one way round; lookups need both.
export function keptApart(splits: [string, string][]): Set<string> {
  return new Set(splits.flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]));
}

export const orderedPair = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);
