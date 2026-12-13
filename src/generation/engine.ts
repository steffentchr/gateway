import { z } from 'zod';
import type { Capsule, Post } from '../capsules.ts';
import { GatewayError } from '../errors.ts';
import type { Llm } from './llm.ts';

export interface GenerationInput {
  mood: { name: string; prompt: string };
  capsules: Capsule[];
  // "platform_id:native_id" of posts the user has marked done.
  done: Set<string>;
  budgetTokens: number;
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

export interface GenerationResult {
  signals: Signal[];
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
});

type Reply = z.infer<typeof replySchema>;

const SYSTEM = `You are Gateway, the user's own feed reader across all their social platforms.
The user is in a mood: a plain-language prompt describing what they want to see right now. You decide what to show them.

Reply with one JSON object and nothing else:
{"signals": [{"kind": "post" | "digest", "title": string, "summary"?: string, "reason": string, "posts": [string]}]}

Rules:
- A signal is something worth the user's attention: one post, or the same story posted in several places (list every post), or a digest that collates several posts into what is going on (give a short summary).
- Refer to posts only by the ids shown in brackets, like "linkedin:123". Never invent posts or ids.
- "reason" is one short sentence on why this mood should show it.
- Order signals by how much they matter to this mood. Leave out what doesn't fit the mood. An empty list is fine.`;

export const ref = (platformId: string, nativeId: string) => `${platformId}:${nativeId}`;

const CHARS_PER_TOKEN = 4;
const TEXT_LIMIT = 500;

interface Candidate {
  ref: string;
  platform: string;
  post: Post;
  mine: boolean;
}

function line(c: Candidate) {
  const text = (c.post.text ?? '').replace(/\s+/g, ' ').slice(0, TEXT_LIMIT);
  const links = c.post.links?.length ? ` links: ${c.post.links.join(' ')}` : '';
  return `[${c.ref}] ${c.post.created_at} ${c.mine ? 'me' : c.post.author.display_name}: ${text}${links}`;
}

function sectionStatus(capsule: Capsule, section: 'posts' | 'feed' | 'groups' | 'events' | 'contacts') {
  const value = capsule[section];
  if (value === undefined) return `${section}: not pushed`;
  return value.length ? `${section}: ${value.length}` : `${section}: pushed, none`;
}

// Newest first, until the budget runs out; done posts never reach the LLM.
export function buildPrompt(input: GenerationInput): { prompt: string; candidates: Map<string, Candidate> } {
  const all: Candidate[] = input.capsules.flatMap((c) => [
    ...(c.feed ?? []).map((post) => ({ ref: ref(c.platform, post.native_id), platform: c.platform, post, mine: false })),
    ...(c.posts ?? []).map((post) => ({ ref: ref(c.platform, post.native_id), platform: c.platform, post, mine: true })),
  ]);
  const fresh = all.filter((c) => !input.done.has(c.ref)).sort((a, b) => b.post.created_at.localeCompare(a.post.created_at));

  const header = [
    `Mood: ${input.mood.name}`,
    `What the user wants to see: ${input.mood.prompt}`,
    '',
    'Platforms:',
    ...input.capsules.map((c) => {
      const who = c.identity ? ` as ${c.identity.display_name} (${c.identity.username})` : '';
      const sections = (['posts', 'feed', 'groups', 'events', 'contacts'] as const).map((s) => sectionStatus(c, s)).join(', ');
      return `- ${c.platform}${who}: ${sections}`;
    }),
    '',
    'Posts, newest first ("me" marks the user\'s own posts):',
  ].join('\n');

  let remaining = input.budgetTokens * CHARS_PER_TOKEN - header.length;
  const lines: string[] = [];
  const candidates = new Map<string, Candidate>();
  for (const c of fresh) {
    const l = line(c);
    if (l.length + 1 > remaining) break;
    remaining -= l.length + 1;
    lines.push(l);
    candidates.set(c.ref, c);
  }
  return { prompt: `${header}\n${lines.join('\n') || '(none)'}`, candidates };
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

export async function generate(input: GenerationInput, llm: Llm): Promise<GenerationResult> {
  const { prompt, candidates } = buildPrompt(input);
  const reply = await ask(llm, prompt);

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
  return { signals };
}
