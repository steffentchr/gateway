import { z } from 'zod';
import type { Llm } from '../generation/llm.ts';
import { askJson, CHARS_PER_TOKEN } from '../generation/reply.ts';
import { keptApart } from '../refs.ts';

export interface ContactInfo {
  ref: string;
  platform: string;
  name: string;
  username?: string;
  profileUrl?: string;
}

const SYSTEM = `You group a user's contacts on different social platforms into people for Gateway.
Each line is one contact: an id in brackets, the name, sometimes a username, and the platform.
Find contacts that are the same human on different platforms. Only group when you are fairly sure: the same full name, or a clearly matching username or profile.
Reply with one JSON object and nothing else: {"groups": [[id, id, ...], ...]}, listing only groups of two or more ids. Use the ids exactly as given.`;

// The LLM's proposal; an invalid reply proposes nothing, which leaves everyone on their own.
export async function proposeGroups(llm: Llm, contacts: ContactInfo[], budgetTokens: number): Promise<string[][]> {
  let budget = budgetTokens * CHARS_PER_TOKEN;
  const lines: string[] = [];
  for (const c of contacts) {
    const line = `[${c.ref}] ${c.name}${c.username ? ` (${c.username})` : ''} on ${c.platform}`;
    if (line.length + 1 > budget) break;
    budget -= line.length + 1;
    lines.push(line);
  }
  if (lines.length < 2) return [];
  const known = new Set(contacts.map((c) => c.ref));
  const reply = await askJson(llm, { system: SYSTEM, user: lines.join('\n') }, z.object({ groups: z.array(z.array(z.string())) }));
  if ('error' in reply) return [];
  return reply.value.groups.map((g) => [...new Set(g)].filter((r) => known.has(r))).filter((g) => g.length > 1);
}

// The user's merges always hold. An LLM grouping is taken only when it doesn't put two contacts
// the user split back together.
export function resolveGroups(refs: string[], proposed: string[][], merges: [string, string][], splits: [string, string][]): string[][] {
  const parent = new Map(refs.map((r) => [r, r]));
  const find = (r: string): string => {
    const p = parent.get(r)!;
    if (p === r) return r;
    const root = find(p);
    parent.set(r, root);
    return root;
  };
  const members = () => {
    const out = new Map<string, string[]>();
    for (const r of refs) out.set(find(r), [...(out.get(find(r)) ?? []), r]);
    return out;
  };
  const apart = keptApart(splits);

  for (const [a, b] of merges) if (parent.has(a) && parent.has(b)) parent.set(find(a), find(b));
  for (const group of proposed) {
    for (const r of group.slice(1)) {
      if (!parent.has(r) || !parent.has(group[0])) continue;
      const [ra, rb] = [find(group[0]), find(r)];
      if (ra === rb) continue;
      const all = members();
      const clash = all.get(ra)!.some((x) => all.get(rb)!.some((y) => apart.has(`${x}|${y}`)));
      if (!clash) parent.set(rb, ra);
    }
  }
  return [...members().values()];
}
