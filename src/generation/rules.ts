import type { Capsule } from '../capsules.ts';
import { contactRef, postRef } from '../refs.ts';
import { signalPost, type PersonRefs, type Signal } from './engine.ts';

export interface RuleContext {
  capsules: Capsule[];
  done: Set<string>;
  neverMiss: PersonRefs[];
  closeFriends: PersonRefs[];
  prioritiseCloseFriends: boolean;
}

// The user's rules (ADR 0002), applied whenever results are read, so a change shows at once:
// every not-done feed post by a never-missed person is shown, added as its own signal when the
// LLM left it out, and a mood that prioritises close friends shows their signals first.
export function applyRules(signals: Signal[], ctx: RuleContext): Signal[] {
  const shown = new Set(signals.flatMap((s) => s.posts.map((p) => postRef(p.platform_id, p.native_id))));
  const neverMissName = new Map(ctx.neverMiss.flatMap((p) => p.refs.map((r) => [r, p.name] as const)));
  const added: Signal[] = [];
  for (const c of ctx.capsules) {
    for (const post of c.feed ?? []) {
      const id = postRef(c.platform, post.native_id);
      const name = neverMissName.get(contactRef(c.platform, post.author.native_id));
      if (!name || shown.has(id) || ctx.done.has(id)) continue;
      added.push({
        kind: 'post',
        type: 'post',
        title: post.text ? post.text.replace(/\s+/g, ' ').slice(0, 80) : `${name} posted`,
        reason: `You never miss ${name}`,
        posts: [signalPost(c.platform, post, false)],
      });
    }
  }
  added.sort((a, b) => b.posts[0].created_at.localeCompare(a.posts[0].created_at));
  const all = [...signals, ...added];
  if (!ctx.prioritiseCloseFriends) return all;

  const close = new Set(ctx.closeFriends.flatMap((p) => p.refs));
  const fromClose = (s: Signal) => s.posts.some((p) => p.author_ref && close.has(p.author_ref));
  return [...all.filter(fromClose), ...all.filter((s) => !fromClose(s))];
}
