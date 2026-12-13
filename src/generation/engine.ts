import { z } from 'zod';
import type { Capsule, Person, Post } from '../capsules.ts';
import { GatewayError } from '../errors.ts';
import type { Llm } from './llm.ts';
import { searchUrl } from './search.ts';

export interface PlatformBrief {
  id: string;
  name: string;
  url: string | null;
  country: string | null;
  categories: string[];
  audience: string;
}

export interface GenerationInput {
  mood: { name: string; prompt: string };
  capsules: Capsule[];
  // "platform_id:native_id" of posts the user has marked done.
  done: Set<string>;
  budgetTokens: number;
  // Platforms a recommendation may point at: not connected, not hidden.
  platforms?: PlatformBrief[];
  // Every Directory platform, for naming platforms in unverified recommendations.
  allPlatforms?: PlatformBrief[];
  coreProfile?: { generated: string; edits: string } | null;
  // Ids of recommendations dismissed in this mood.
  dismissed?: Set<string>;
  // Pairs of person refs the user said are not the same human.
  mismatches?: [string, string][];
}

export interface SignalPost {
  platform_id: string;
  native_id: string;
  url: string;
  author: string;
  created_at: string;
  text?: string;
}

export interface Signal {
  kind: 'post' | 'digest';
  title: string;
  summary?: string;
  reason: string;
  posts: SignalPost[];
}

export interface Recommendation {
  id: string;
  kind: 'person' | 'group' | 'platform';
  verified: boolean;
  platform_id: string;
  name: string;
  url: string | null;
  reason: string;
  // For a person matched across platforms: the contact the match came from.
  matched_from?: { ref: string; platform_id: string; name: string; url: string | null };
  ref?: string;
}

export interface GenerationResult {
  signals: Signal[];
  recommendations: Recommendation[];
}

const replySchema = z.object({
  signals: z.array(
    z.object({
      kind: z.enum(['post', 'digest']),
      title: z.string(),
      summary: z.string().optional(),
      reason: z.string(),
      posts: z.array(z.string()),
    }),
  ),
  recommendations: z
    .array(
      z.object({
        kind: z.enum(['person', 'group', 'platform']),
        reason: z.string(),
        target: z.string().optional(),
        matched_from: z.string().optional(),
        platform_id: z.string().optional(),
        unverified: z.object({ platform_id: z.string(), name: z.string() }).optional(),
      }),
    )
    .default([]),
});

type Reply = z.infer<typeof replySchema>;

const SYSTEM = `You are Gateway, the user's own feed reader across all their social platforms.
The user is in a mood: a plain-language prompt describing what they want to see right now. You decide what to show them.

Reply with one JSON object and nothing else:
{"signals": [{"kind": "post" | "digest", "title": string, "summary"?: string, "reason": string, "posts": [string]}],
 "recommendations": [{"kind": "person" | "group" | "platform", "reason": string,
   "target"?: string, "matched_from"?: string, "platform_id"?: string,
   "unverified"?: {"platform_id": string, "name": string}}]}

Signals:
- Something worth the user's attention: one post, or the same story posted in several places (list every post), or a digest that collates several posts into what is going on (give a short summary).
- Refer to posts only by the ids shown in brackets, like "linkedin:123". Never invent posts or ids.

Recommendations: people, groups and platforms the user should connect to or join.
- A person from the capsules: "target" is their id, like "bluesky:person:abc". If they are the same human as a contact on another platform, set "matched_from" to that contact's id; this is how people the user follows on one platform get recommended on another.
- A group seen in the capsules: "target" is its id, like "facebook:group:123". Never recommend a group the user is already in.
- A platform: "platform_id" from the list of platforms the user hasn't connected.
- A person or group you know of that is not in the capsules: leave out "target" and give "unverified" with a platform id from the Directory and their name. Use this sparingly and only when you are fairly sure they exist.

For both: "reason" is one short sentence on why this mood should show it. Order by how much it matters to this mood and leave out what doesn't fit. Empty lists are fine.`;

export const ref = (platformId: string, nativeId: string) => `${platformId}:${nativeId}`;
const personRef = (platformId: string, nativeId: string) => `${platformId}:person:${nativeId}`;
const groupRef = (platformId: string, nativeId: string) => `${platformId}:group:${nativeId}`;

const CHARS_PER_TOKEN = 4;
const TEXT_LIMIT = 500;

interface Candidate {
  ref: string;
  platform: string;
  post: Post;
  mine: boolean;
}

interface KnownPerson {
  platform: string;
  person: Person;
  contact: boolean;
}

interface KnownGroup {
  platform: string;
  name: string;
  url: string | null;
  mine: boolean;
}

// Everything in the capsules a recommendation can point at.
function collect(capsules: Capsule[]) {
  const people = new Map<string, KnownPerson>();
  const groups = new Map<string, KnownGroup>();
  for (const c of capsules) {
    for (const g of c.groups ?? []) groups.set(groupRef(c.platform, g.native_id), { platform: c.platform, name: g.name, url: g.url ?? null, mine: true });
    for (const p of c.contacts ?? []) people.set(personRef(c.platform, p.native_id), { platform: c.platform, person: p, contact: true });
    for (const post of c.feed ?? []) {
      const key = personRef(c.platform, post.author.native_id);
      if (!people.has(key)) people.set(key, { platform: c.platform, person: post.author, contact: false });
      if (post.group_native_id) {
        const g = groupRef(c.platform, post.group_native_id);
        if (!groups.has(g)) groups.set(g, { platform: c.platform, name: `a group on ${c.platform}`, url: post.url, mine: false });
      }
    }
  }
  return { people, groups };
}

function postLine(c: Candidate) {
  const text = (c.post.text ?? '').replace(/\s+/g, ' ').slice(0, TEXT_LIMIT);
  const links = c.post.links?.length ? ` links: ${c.post.links.join(' ')}` : '';
  const author = c.mine ? 'me' : `${c.post.author.display_name} [${personRef(c.platform, c.post.author.native_id)}]`;
  const group = c.post.group_native_id ? ` in [${groupRef(c.platform, c.post.group_native_id)}]` : '';
  return `[${c.ref}] ${c.post.created_at} ${author}${group}: ${text}${links}`;
}

function sectionStatus(capsule: Capsule, section: 'posts' | 'feed' | 'groups' | 'events' | 'contacts') {
  const value = capsule[section];
  if (value === undefined) return `${section}: not pushed`;
  return value.length ? `${section}: ${value.length}` : `${section}: pushed, none`;
}

// Fills lines until the character budget runs out.
function fit(lines: string[], budget: { chars: number }) {
  const out: string[] = [];
  for (const l of lines) {
    if (l.length + 1 > budget.chars) break;
    budget.chars -= l.length + 1;
    out.push(l);
  }
  return out;
}

// Newest first, until the budget runs out; done posts never reach the LLM.
export function buildPrompt(input: GenerationInput) {
  const all: Candidate[] = input.capsules.flatMap((c) => [
    ...(c.feed ?? []).map((post) => ({ ref: ref(c.platform, post.native_id), platform: c.platform, post, mine: false })),
    ...(c.posts ?? []).map((post) => ({ ref: ref(c.platform, post.native_id), platform: c.platform, post, mine: true })),
  ]);
  const fresh = all.filter((c) => !input.done.has(c.ref)).sort((a, b) => b.post.created_at.localeCompare(a.post.created_at));
  const known = collect(input.capsules);

  const profile = input.coreProfile;
  const header = [
    `Mood: ${input.mood.name}`,
    `What the user wants to see: ${input.mood.prompt}`,
    '',
    ...(profile?.generated || profile?.edits
      ? [
          'Who the user is (core profile):',
          profile.generated || '(not written yet)',
          ...(profile.edits ? ['', 'The user\'s own corrections, which win where they disagree with the profile above:', profile.edits] : []),
          '',
        ]
      : []),
    'Connected platforms:',
    ...input.capsules.map((c) => {
      const who = c.identity ? ` as ${c.identity.display_name} (${c.identity.username})` : '';
      const sections = (['posts', 'feed', 'groups', 'events', 'contacts'] as const).map((s) => sectionStatus(c, s)).join(', ');
      return `- ${c.platform}${who}: ${sections}`;
    }),
    ...(input.mismatches?.length ? ['', 'Not the same person (never match these):', ...input.mismatches.map(([a, b]) => `- ${a} and ${b}`)] : []),
  ].join('\n');

  const budget = { chars: input.budgetTokens * CHARS_PER_TOKEN - header.length };
  // Posts get most of the budget; people, groups and platforms share the rest.
  const postShare = Math.floor(budget.chars * 0.6);
  const postBudget = { chars: postShare };
  const postLines = fit(fresh.map(postLine), postBudget);
  const candidates = new Map(fresh.slice(0, postLines.length).map((c) => [c.ref, c]));
  budget.chars -= postShare - postBudget.chars;

  const groupLines = fit(
    [...known.groups].map(([id, g]) => `[${id}] ${g.name}${g.mine ? ' (user is a member)' : ''}`),
    budget,
  );
  const contactLines = fit(
    [...known.people].filter(([, p]) => p.contact).map(([id, p]) => `[${id}] ${p.person.display_name}${p.person.username ? ` (${p.person.username})` : ''}`),
    budget,
  );
  const platformLines = fit(
    (input.platforms ?? []).map((p) => `${p.id}: ${p.name}${p.country ? `, ${p.country}` : ''}${p.categories.length ? `, ${p.categories.join('/')}` : ''}${p.audience ? `, for ${p.audience}` : ''}`),
    budget,
  );

  const prompt = [
    header,
    '',
    'Posts, newest first ("me" marks the user\'s own posts):',
    postLines.join('\n') || '(none)',
    '',
    "Contacts (people the user is connected to):",
    contactLines.join('\n') || '(none)',
    '',
    'Groups seen in the capsules:',
    groupLines.join('\n') || '(none)',
    '',
    "Platforms the user hasn't connected:",
    platformLines.join('\n') || '(none)',
  ].join('\n');
  return { prompt, candidates, known };
}

// Models sometimes wrap JSON in prose or a code fence.
function extractJson(text: string): unknown {
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new Error('no JSON object');
  return JSON.parse(text.slice(start, end + 1));
}

async function ask(llm: Llm, prompt: string): Promise<Reply> {
  let lastError = '';
  for (let attempt = 0; attempt < 2; attempt++) {
    const raw = await llm.complete({ system: SYSTEM, user: prompt });
    try {
      return replySchema.parse(extractJson(raw));
    } catch (err) {
      lastError = err instanceof z.ZodError ? err.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') : String(err);
    }
  }
  throw new GatewayError(`The model gave an invalid reply twice: ${lastError}`);
}

function toSignalPost(c: Candidate): SignalPost {
  return {
    platform_id: c.platform,
    native_id: c.post.native_id,
    url: c.post.url,
    author: c.mine ? 'you' : c.post.author.display_name,
    created_at: c.post.created_at,
    text: c.post.text?.slice(0, TEXT_LIMIT),
  };
}

function signalsFrom(reply: Reply, candidates: Map<string, Candidate>): Signal[] {
  const signals: Signal[] = [];
  for (const s of reply.signals) {
    const refs = [...new Set(s.posts)].filter((r) => candidates.has(r));
    if (!refs.length) continue;
    signals.push({
      kind: s.kind,
      title: s.title,
      ...(s.kind === 'digest' && s.summary ? { summary: s.summary } : {}),
      reason: s.reason,
      posts: refs.map((r) => toSignalPost(candidates.get(r)!)),
    });
  }
  return signals;
}

function recommendationsFrom(reply: Reply, input: GenerationInput, known: ReturnType<typeof collect>): Recommendation[] {
  const offered = new Map((input.platforms ?? []).map((p) => [p.id, p]));
  const everyPlatform = new Map((input.allPlatforms ?? input.platforms ?? []).map((p) => [p.id, p]));
  const mismatched = new Set((input.mismatches ?? []).flatMap(([a, b]) => [`${a}|${b}`, `${b}|${a}`]));
  const out = new Map<string, Recommendation>();

  for (const r of reply.recommendations) {
    let rec: Recommendation | null = null;
    if (r.kind === 'platform') {
      const p = r.platform_id ? offered.get(r.platform_id) : undefined;
      if (p) rec = { id: `platform:${p.id}`, kind: 'platform', verified: true, platform_id: p.id, name: p.name, url: p.url, reason: r.reason };
    } else if (r.target) {
      if (r.kind === 'person') {
        const target = known.people.get(r.target);
        if (!target) continue;
        let matched: Recommendation['matched_from'];
        if (r.matched_from) {
          const from = known.people.get(r.matched_from);
          if (!from || !from.contact || from.platform === target.platform || target.contact || mismatched.has(`${r.target}|${r.matched_from}`)) continue;
          matched = { ref: r.matched_from, platform_id: from.platform, name: from.person.display_name, url: from.person.profile_url ?? null };
        }
        rec = {
          id: `person:${r.target}`, kind: 'person', verified: true, platform_id: target.platform, name: target.person.display_name,
          url: target.person.profile_url ?? null, reason: r.reason, ref: r.target, ...(matched ? { matched_from: matched } : {}),
        };
      } else {
        const g = known.groups.get(r.target);
        if (!g || g.mine) continue;
        rec = { id: `group:${r.target}`, kind: 'group', verified: true, platform_id: g.platform, name: g.name, url: g.url, reason: r.reason, ref: r.target };
      }
    } else if (r.unverified) {
      const p = everyPlatform.get(r.unverified.platform_id);
      const name = r.unverified.name.trim();
      if (!p || !name) continue;
      rec = {
        id: `unverified:${r.kind}:${p.id}:${name.toLowerCase()}`, kind: r.kind, verified: false, platform_id: p.id, name,
        url: searchUrl(p, name), reason: r.reason,
      };
    }
    if (rec && !input.dismissed?.has(rec.id) && !out.has(rec.id)) out.set(rec.id, rec);
  }
  return [...out.values()];
}

export async function generate(input: GenerationInput, llm: Llm): Promise<GenerationResult> {
  const { prompt, candidates, known } = buildPrompt(input);
  const reply = await ask(llm, prompt);
  return { signals: signalsFrom(reply, candidates), recommendations: recommendationsFrom(reply, input, known) };
}
