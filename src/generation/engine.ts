import { z } from 'zod';
import type { Capsule, Person, Post } from '../capsules.ts';
import { GatewayError } from '../errors.ts';
import { contactRef, eventRef, groupRef, keptApart, postRef } from '../refs.ts';
import type { Llm } from './llm.ts';
import { askJson, CHARS_PER_TOKEN } from './reply.ts';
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
  splits?: [string, string][];
  prioritiseCloseFriends?: boolean;
  closeFriends?: PersonRefs[];
  agent?: AgentContext;
}

// What the agent already has, so a run neither repeats nor brings back what the user put off.
export interface AgentContext {
  wishes: string[];
  openNudgeTitles: string[];
  putOffNudges: Set<string>;
  putOffTitles: string[];
}

export interface Nudge {
  fingerprint: string;
  title: string;
  draft: string;
  reason: string;
  link: string | null;
  people: { ref: string; name: string }[];
}

export interface WishProposal {
  text: string;
  platform_id: string | null;
}

// Two proposals of the same nudge have the same title and people.
export function nudgeFingerprint(title: string, people: string[]) {
  return `${title.trim().toLowerCase().replace(/\s+/g, ' ')}|${[...people].sort().join(',')}`;
}

// A person by name with the contact refs that are them.
export interface PersonRefs {
  id: number;
  name: string;
  refs: string[];
}

export const SIGNAL_TYPES = ['post', 'event', 'article', 'activity', 'listing', 'conversation', 'needs_help'] as const;
export type SignalType = (typeof SIGNAL_TYPES)[number];

export interface SignalPost {
  platform_id: string;
  native_id: string;
  url: string;
  author: string;
  author_ref?: string;
  created_at: string;
  text?: string;
}

export interface Signal {
  kind: 'post' | 'digest';
  type: SignalType;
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
  // A person the user is already connected to on that platform: someone to reach out to, not to follow.
  already_connected?: boolean;
  ref?: string;
  // Set when the recommended contact belongs to one of the user's people.
  person_id?: number;
}

export interface GenerationResult {
  summary: string | null;
  signals: Signal[];
  nudges: Nudge[];
  wishes: WishProposal[];
  recommendations: Recommendation[];
}

const replySchema = z.object({
  summary: z.string().optional(),
  signals: z.array(
    z.object({
      kind: z.enum(['post', 'digest']),
      type: z.string().optional(),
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
  nudges: z
    .array(
      z.object({
        title: z.string(),
        draft: z.string(),
        reason: z.string().default(''),
        people: z.array(z.string()).default([]),
        post: z.string().optional(),
      }),
    )
    .default([]),
  wishes: z.array(z.object({ text: z.string(), platform_id: z.string().optional() })).default([]),
});

type Reply = z.infer<typeof replySchema>;

const SYSTEM = `You are Gateway, the user's own feed reader across all their social platforms.
The user is in a mood: a plain-language prompt describing what they want to see right now. You decide what to show them.

Reply with one JSON object and nothing else:
{"summary": string,
 "signals": [{"kind": "post" | "digest", "type": "post" | "event" | "article" | "activity" | "listing" | "conversation" | "needs_help", "title": string, "summary"?: string, "reason": string, "posts": [string]}],
 "recommendations": [{"kind": "person" | "group" | "platform", "reason": string,
   "target"?: string, "matched_from"?: string, "platform_id"?: string,
   "unverified"?: {"platform_id": string, "name": string}}],
 "nudges": [{"title": string, "draft": string, "reason": string, "people": [string], "post"?: string}],
 "wishes": [{"text": string, "platform_id"?: string}]}

Summary: two or three plain sentences on what is going on in the user's social world for this mood, like a friend catching them up.

Signals:
- "type" says what the signal is about: an event, an article, an activity (a match, a ride, a streak), a listing (something for sale or rent), a conversation, someone who needs help, or a plain post.
- Something worth the user's attention: one post, or the same story posted in several places (list every post), or a digest that collates several posts into what is going on (give a short summary).
- Refer to posts only by the ids shown in brackets, like "linkedin:123". Never invent posts or ids.

Recommendations: people, groups and platforms the user should connect to or join.
- A person from the capsules: "target" is their id, like "bluesky:person:abc". If they are the same human as a contact on another platform, set "matched_from" to that contact's id; this is how people the user follows on one platform get recommended on another.
- A platform: "platform_id" from the list of platforms the user hasn't connected.
- A group, or a person who is not in the capsules: leave out "target" and give "unverified" with a platform id from the Directory and their name. Never recommend a group the user is already in. Use this sparingly and only when you are fairly sure they exist.

Nudges: things the user could do themselves, prepared for them, such as "Invite Anna to lunch" or "Tell Julia you'll walk Luna". Give a short title, a ready-to-send draft message in the user's voice and language, the ids of the people involved, and the post it answers if there is one. Gateway never sends anything; the user does. Propose only a few, only when worth it, and never one that is already open or was put off.

Wishes: things the user might want in their social life that their capsules suggest, such as "A language partner to practise Spanish in person, weekly", each with a Directory platform id that could help. Propose at most two, and none the user already has.

For signals and recommendations: "reason" is one short sentence on why this mood should show it. Order by how much it matters to this mood and leave out what doesn't fit. Empty lists are fine.`;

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

// The people in the capsules a person recommendation can point at: contacts and feed authors.
function collectPeople(capsules: Capsule[]) {
  const people = new Map<string, KnownPerson>();
  for (const c of capsules) {
    for (const p of c.contacts ?? []) people.set(contactRef(c.platform, p.native_id), { platform: c.platform, person: p, contact: true });
    for (const post of c.feed ?? []) {
      const key = contactRef(c.platform, post.author.native_id);
      if (!people.has(key)) people.set(key, { platform: c.platform, person: post.author, contact: false });
    }
  }
  return people;
}

function postLine(c: Candidate) {
  const text = (c.post.text ?? '').replace(/\s+/g, ' ').slice(0, TEXT_LIMIT);
  const links = c.post.links?.length ? ` links: ${c.post.links.join(' ')}` : '';
  const author = c.mine ? 'me' : `${c.post.author.display_name} [${contactRef(c.platform, c.post.author.native_id)}]`;
  const group = c.post.group_native_id ? ` in [${groupRef(c.platform, c.post.group_native_id)}]` : '';
  return `[${c.ref}] ${c.post.created_at} ${author}${group}: ${text}${links}`;
}

function sectionStatus(capsule: Capsule, section: 'posts' | 'feed' | 'groups' | 'events' | 'contacts') {
  const value = capsule[section];
  if (value === undefined) return `${section}: not pushed`;
  return value.length ? `${section}: ${value.length}` : `${section}: pushed, none`;
}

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
    ...(c.feed ?? []).map((post) => ({ ref: postRef(c.platform, post.native_id), platform: c.platform, post, mine: false })),
    ...(c.posts ?? []).map((post) => ({ ref: postRef(c.platform, post.native_id), platform: c.platform, post, mine: true })),
  ]);
  const fresh = all.filter((c) => !input.done.has(c.ref)).sort((a, b) => b.post.created_at.localeCompare(a.post.created_at));
  const people = collectPeople(input.capsules);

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
    ...(input.closeFriends?.length
      ? ['', 'Close friends (people the user is closest to):', ...input.closeFriends.map((p) => `- ${p.name}: ${p.refs.join(', ')}`)]
      : []),
    ...(input.prioritiseCloseFriends ? ['', 'This mood puts close friends first: show what they share before anything else.'] : []),
    ...(input.agent?.wishes.length ? ['', 'Wishes the user has (keep them in mind):', ...input.agent.wishes.map((w) => `- ${w}`)] : []),
    ...(input.agent?.openNudgeTitles.length ? ['', 'Nudges already open:', ...input.agent.openNudgeTitles.map((n) => `- ${n}`)] : []),
    ...(input.agent?.putOffTitles.length
      ? ['', 'Nudges the user put off recently (never propose again):', ...input.agent.putOffTitles.map((n) => `- ${n}`)]
      : []),
    ...(input.splits?.length ? ['', 'Not the same person (never match these):', ...input.splits.map(([a, b]) => `- ${a} and ${b}`)] : []),
  ].join('\n');

  const budget = { chars: input.budgetTokens * CHARS_PER_TOKEN - header.length };
  // Posts get most of the budget; people, groups and platforms share the rest.
  const postShare = Math.floor(budget.chars * 0.6);
  const postBudget = { chars: postShare };
  const postLines = fit(fresh.map(postLine), postBudget);
  const candidates = new Map(fresh.slice(0, postLines.length).map((c) => [c.ref, c]));
  budget.chars -= postShare - postBudget.chars;

  const eventLines = fit(
    input.capsules
      .flatMap((c) => (c.events ?? []).map((e) => ({ platform: c.platform, e })))
      .sort((a, b) => b.e.starts_at.localeCompare(a.e.starts_at))
      .map(({ platform, e }) => `[${eventRef(platform, e.native_id)}] ${e.starts_at} ${e.name}${e.location ? ` at ${e.location}` : ''}`),
    budget,
  );
  const groupLines = fit(
    input.capsules.flatMap((c) => (c.groups ?? []).map((g) => `[${groupRef(c.platform, g.native_id)}] ${g.name}`)),
    budget,
  );
  const contactLines = fit(
    [...people].filter(([, p]) => p.contact).map(([id, p]) => `[${id}] ${p.person.display_name}${p.person.username ? ` (${p.person.username})` : ''}`),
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
    'Events the user is attending, newest first:',
    eventLines.join('\n') || '(none)',
    '',
    'Groups the user is in:',
    groupLines.join('\n') || '(none)',
    '',
    "Platforms the user hasn't connected:",
    platformLines.join('\n') || '(none)',
  ].join('\n');
  return { prompt, candidates, people };
}

async function ask(llm: Llm, prompt: string): Promise<Reply> {
  const reply = await askJson(llm, { system: SYSTEM, user: prompt }, replySchema);
  if ('error' in reply) throw new GatewayError(`The model gave an invalid reply twice: ${reply.error}`);
  return reply.value;
}

function toSignalPost(c: Candidate): SignalPost {
  return signalPost(c.platform, c.post, c.mine);
}

export function signalPost(platform: string, post: Post, mine: boolean): SignalPost {
  const c = { platform, post, mine };
  return {
    platform_id: c.platform,
    native_id: c.post.native_id,
    url: c.post.url,
    author: c.mine ? 'you' : c.post.author.display_name,
    ...(c.mine ? {} : { author_ref: contactRef(c.platform, c.post.author.native_id) }),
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
      type: (SIGNAL_TYPES as readonly string[]).includes(s.type ?? '') ? (s.type as SignalType) : 'post',
      title: s.title,
      ...(s.kind === 'digest' && s.summary ? { summary: s.summary } : {}),
      reason: s.reason,
      posts: refs.map((r) => toSignalPost(candidates.get(r)!)),
    });
  }
  return signals;
}

function recommendationsFrom(reply: Reply, input: GenerationInput, people: Map<string, KnownPerson>): Recommendation[] {
  const offered = new Map((input.platforms ?? []).map((p) => [p.id, p]));
  const everyPlatform = new Map((input.allPlatforms ?? input.platforms ?? []).map((p) => [p.id, p]));
  const apart = keptApart(input.splits ?? []);
  const out = new Map<string, Recommendation>();

  for (const r of reply.recommendations) {
    let rec: Recommendation | null = null;
    if (r.kind === 'platform') {
      const p = r.platform_id ? offered.get(r.platform_id) : undefined;
      if (p) rec = { id: `platform:${p.id}`, kind: 'platform', verified: true, platform_id: p.id, name: p.name, url: p.url, reason: r.reason };
    } else if (r.target) {
      // Groups in the capsules are ones the user is in, so only people can be capsule-backed.
      const target = r.kind === 'person' ? people.get(r.target) : undefined;
      if (!target) continue;
      let matched: Recommendation['matched_from'];
      if (r.matched_from) {
        const from = people.get(r.matched_from);
        if (!from || !from.contact || from.platform === target.platform || target.contact || apart.has(`${r.target}|${r.matched_from}`)) continue;
        matched = { ref: r.matched_from, platform_id: from.platform, name: from.person.display_name, url: from.person.profile_url ?? null };
      }
      rec = {
        id: `person:${r.target}`, kind: 'person', verified: true, platform_id: target.platform, name: target.person.display_name,
        url: target.person.profile_url ?? null, reason: r.reason, ref: r.target,
        ...(matched ? { matched_from: matched } : {}),
        ...(target.contact ? { already_connected: true } : {}),
      };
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

function nudgesFrom(reply: Reply, input: GenerationInput, people: Map<string, KnownPerson>, candidates: Map<string, Candidate>): Nudge[] {
  const out = new Map<string, Nudge>();
  for (const n of reply.nudges) {
    const title = n.title.trim();
    const draft = n.draft.trim();
    if (!title || !draft) continue;
    const known = [...new Set(n.people)].filter((r) => people.has(r));
    const fingerprint = nudgeFingerprint(title, known);
    if (input.agent?.putOffNudges.has(fingerprint) || out.has(fingerprint)) continue;
    const post = n.post ? candidates.get(n.post) : undefined;
    const link = post?.post.url ?? known.map((r) => people.get(r)!.person.profile_url).find(Boolean) ?? null;
    out.set(fingerprint, {
      fingerprint,
      title,
      draft,
      reason: n.reason.trim(),
      link,
      people: known.map((r) => ({ ref: r, name: people.get(r)!.person.display_name })),
    });
  }
  return [...out.values()];
}

function wishesFrom(reply: Reply, input: GenerationInput): WishProposal[] {
  const platforms = new Set((input.allPlatforms ?? input.platforms ?? []).map((p) => p.id));
  const existing = new Set((input.agent?.wishes ?? []).map((w) => w.trim().toLowerCase()));
  return reply.wishes
    .map((w) => ({ text: w.text.trim(), platform_id: w.platform_id && platforms.has(w.platform_id) ? w.platform_id : null }))
    .filter((w) => w.text && !existing.has(w.text.toLowerCase()));
}

export async function generate(input: GenerationInput, llm: Llm): Promise<GenerationResult> {
  const { prompt, candidates, people } = buildPrompt(input);
  const reply = await ask(llm, prompt);
  const signals = signalsFrom(reply, candidates);
  const summary = reply.summary?.trim() || signals.find((s) => s.kind === 'digest' && s.summary)?.summary || null;
  return {
    summary,
    signals,
    recommendations: recommendationsFrom(reply, input, people),
    nudges: nudgesFrom(reply, input, people, candidates),
    wishes: wishesFrom(reply, input),
  };
}
