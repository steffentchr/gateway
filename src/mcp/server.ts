import type { Request, Response } from 'express';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z, type ZodRawShape } from 'zod';
import { capsuleJsonSchema, type Capsule } from '../capsules.ts';
import type { Core } from '../core.ts';
import { GatewayError } from '../errors.ts';
import { DAYS } from '../moods.ts';
import { presentConnection, presentMood, presentNudge, presentPerson, presentPlatform, presentPlatformCard, presentResults } from '../present.ts';

type Handler<S extends ZodRawShape> = (args: z.infer<z.ZodObject<S>>) => Promise<unknown>;

function addTool<S extends ZodRawShape>(server: McpServer, name: string, description: string, shape: S, handler: Handler<S>) {
  server.registerTool(name, { description, inputSchema: shape }, (async (args: z.infer<z.ZodObject<S>>) => {
    try {
      const result = await handler(args);
      return { content: [{ type: 'text', text: JSON.stringify(result ?? { ok: true }) }] };
    } catch (err) {
      if (err instanceof GatewayError) return { isError: true, content: [{ type: 'text', text: err.message }] };
      throw err;
    }
  }) as any);
}

// What a push returns: enough to confirm it landed, without echoing the whole capsule.
function summarize(capsule: Capsule) {
  const counts = Object.fromEntries(
    (['posts', 'feed', 'groups', 'events', 'contacts'] as const).filter((s) => capsule[s]).map((s) => [s, capsule[s]!.length]),
  );
  return { platform: capsule.platform, pushed_at: capsule.pushed_at, has_identity: Boolean(capsule.identity), counts };
}

export function buildMcpServer(core: Core, accountId: number) {
  const server = new McpServer({ name: 'gateway', version: '0.1.0' });

  addTool(
    server,
    'list_platforms',
    'List platforms in the Directory: twelve global platforms first, then European ones. Non-social and closed platforms are hidden unless include_hidden is true.',
    {
      query: z.string().optional().describe('Part of the platform name'),
      tier: z.enum(['global', 'european']).optional(),
      country: z.string().optional(),
      category: z.string().optional().describe('A Rebuild category such as Dating, Groups or Microblogging'),
      include_hidden: z.boolean().optional(),
      limit: z.number().int().min(1).max(1000).optional(),
      offset: z.number().int().min(0).optional(),
    },
    async (a) => {
      const { total, platforms } = await core.directory.list({
        query: a.query, tier: a.tier, country: a.country, category: a.category,
        includeHidden: a.include_hidden, limit: a.limit, offset: a.offset,
      });
      return { total, platforms: platforms.map(presentPlatform) };
    },
  );

  addTool(server, 'get_platform_card', "A platform's card: what it is for, who uses it, features, languages, apps and the capsule sections it likely has. card is null when the platform's site couldn't be read.", { platform_id: z.string() }, async (a) =>
    presentPlatformCard(await core.directory.get(a.platform_id)),
  );

  addTool(server, 'list_connections', 'The platforms the user has connected.', {}, async () => ({
    connections: (await core.connections.list(accountId)).map(presentConnection),
  }));

  addTool(server, 'connect_platform', 'Connect a Directory platform to the user.', { platform_id: z.string() }, async (a) => {
    await core.connections.connect(accountId, a.platform_id);
  });

  addTool(server, 'disconnect_platform', 'Disconnect a platform; its capsule stops feeding moods. With delete_capsule, the capsule is deleted too.', { platform_id: z.string(), delete_capsule: z.boolean().optional() }, async (a) => {
    await core.connections.disconnect(accountId, a.platform_id);
    if (a.delete_capsule) await core.capsules.delete(accountId, a.platform_id);
  });

  addTool(server, 'get_capsule_schema', 'JSON Schema for a capsule: identity, posts, feed, groups, events, contacts and extensions. Every section is optional; a missing section means "not pushed", an empty list means "pushed, none there".', {}, async () =>
    capsuleJsonSchema(),
  );

  addTool(server, 'get_capsule', "The user's capsule for a platform.", { platform_id: z.string() }, async (a) => core.capsules.get(accountId, a.platform_id));

  const mode = z.enum(['merge', 'replace']).optional().describe('merge (default) adds or updates items by native_id; replace starts each pushed section over');

  addTool(
    server,
    'push_capsule',
    'Push capsule sections for a platform. Only the sections present are touched. Connects the platform if needed.',
    { platform_id: z.string(), capsule: z.record(z.string(), z.unknown()).describe('See get_capsule_schema'), mode },
    async (a) => summarize(await core.capsules.push(accountId, a.platform_id, a.capsule, a.mode)),
  );

  addTool(
    server,
    'push_capsule_section',
    'Push one capsule section: a list of items for posts, feed, groups, events or contacts, or an object for identity or extensions. Connects the platform if needed.',
    { platform_id: z.string(), section: z.string(), items: z.unknown(), mode },
    async (a) => summarize(await core.capsules.pushSection(accountId, a.platform_id, a.section, a.items, a.mode)),
  );

  addTool(server, 'delete_capsule', "Delete the user's capsule for a platform.", { platform_id: z.string() }, async (a) => {
    await core.capsules.delete(accountId, a.platform_id);
  });

  const windows = z
    .array(z.object({ days: z.array(z.enum(DAYS)), start: z.string().describe('HH:MM'), end: z.string().describe('HH:MM, after start') }))
    .optional()
    .describe("Recurring time slots, in the user's time zone, when this mood becomes current by itself. Windows of different moods can't overlap.");

  addTool(server, 'list_moods', "The user's moods.", {}, async () => ({ moods: (await core.moods.list(accountId)).map(presentMood) }));

  addTool(server, 'get_current_mood', 'The mood the user is in now, since when, and their time zone.', {}, async () => {
    const { since, timeZone, ...mood } = await core.moods.current(accountId);
    return { ...presentMood(mood), since: since.toISOString(), time_zone: timeZone };
  });

  addTool(server, 'set_current_mood', 'Switch the current mood. A manual switch holds until the next mood window starts.', { mood_id: z.number().int() }, async (a) => {
    await core.moods.setCurrent(accountId, a.mood_id);
  });

  addTool(server, 'create_mood', 'Create a mood: a name and a plain-language prompt describing what to show.', { name: z.string(), prompt: z.string(), windows }, async (a) =>
    presentMood(await core.moods.create(accountId, a)),
  );

  addTool(
    server,
    'update_mood',
    "Change a mood's name, prompt, windows, or whether it puts close friends first. A new name, prompt or switch regenerates the mood.",
    { mood_id: z.number().int(), name: z.string().optional(), prompt: z.string().optional(), windows, prioritise_close_friends: z.boolean().optional() },
    async (a) => presentMood(await core.moods.update(accountId, a.mood_id, { ...a, prioritiseCloseFriends: a.prioritise_close_friends })),
  );

  addTool(
    server,
    'rewrite_mood_prompt',
    "Fold a change, in the user's words, into a mood's prompt (the current mood by default). Returns the proposed prompt without saving it; save it with update_mood once the user agrees.",
    { change: z.string(), mood_id: z.number().int().optional() },
    async (a) => ({ prompt: await core.generation.rewritePrompt(accountId, a.change, a.mood_id) }),
  );

  addTool(server, 'set_layout', 'How the feed is laid out for the user: cards, compact, or people (grouped by person).', { layout: z.string() }, async (a) => {
    await core.accounts.setLayout(accountId, a.layout);
  });

  addTool(server, 'delete_mood', "Delete a mood. The last mood can't be deleted.", { mood_id: z.number().int() }, async (a) => {
    await core.moods.delete(accountId, a.mood_id);
  });

  addTool(server, 'set_time_zone', 'Set the IANA time zone mood windows use, e.g. Europe/Copenhagen.', { time_zone: z.string() }, async (a) => {
    await core.moods.setTimeZone(accountId, a.time_zone);
  });

  addTool(
    server,
    'get_results',
    "Signals and recommendations for a mood (the current mood by default). Signals are what's worth the user's attention, each linking to its posts; recommendations are people, groups and platforms to connect to or join. Also says when they were generated and whether capsules changed since.",
    { mood_id: z.number().int().optional() },
    async (a) => presentResults(await core.generation.results(accountId, a.mood_id)),
  );

  addTool(
    server,
    'refresh',
    'Generate results for a mood (the current mood by default). With wait, returns the fresh results; otherwise it runs in the background.',
    { mood_id: z.number().int().optional(), wait: z.boolean().optional() },
    async (a) => {
      const moodId = await core.generation.refresh(accountId, a.mood_id, a.wait);
      return presentResults(await core.generation.results(accountId, moodId));
    },
  );

  addTool(
    server,
    'mark_done',
    'Mark posts as dealt with. They never come back as signals, in any mood.',
    { posts: z.array(z.object({ platform_id: z.string(), native_id: z.string() })).min(1) },
    async (a) => {
      await core.generation.markDone(accountId, a.posts);
    },
  );

  addTool(
    server,
    'dismiss',
    'Dismiss a recommendation in one mood (the current mood by default). Other moods still show it.',
    { recommendation_id: z.string(), mood_id: z.number().int().optional() },
    async (a) => {
      await core.generation.dismiss(accountId, a.recommendation_id, a.mood_id);
    },
  );

  addTool(
    server,
    'not_the_same_person',
    'Say two contacts or authors Gateway took to be one human are not (a split). Holds in every mood and through later groupings.',
    { ref_a: z.string().describe('A contact id, like "bluesky:person:abc"'), ref_b: z.string() },
    async (a) => {
      await core.people.notSamePerson(accountId, a.ref_a, a.ref_b);
    },
  );

  addTool(server, 'list_people', "The user's people: one per human, grouping their contacts across platforms.", {}, async () => {
    const people = await core.people.list(accountId);
    return { people: people.map(presentPerson), contacts: people.flatMap((p) => p.contacts).filter((c) => c.kind === 'contact').length };
  });

  addTool(server, 'get_person', 'One person with their contacts.', { person_id: z.number().int() }, async (a) =>
    presentPerson(await core.people.get(accountId, a.person_id)),
  );

  addTool(
    server,
    'update_person',
    "Set a person's note, whether they're a close friend, and whether the user never misses them (every post they make reaches the feed, in every mood).",
    { person_id: z.number().int(), note: z.string().optional(), close_friend: z.boolean().optional(), never_miss: z.boolean().optional() },
    async (a) => {
      await core.people.update(accountId, a.person_id, { note: a.note, closeFriend: a.close_friend, neverMiss: a.never_miss });
    },
  );

  addTool(
    server,
    'merge_people',
    'Say two people are one human (a merge). The first keeps its note and flags. Holds through later groupings.',
    { person_id: z.number().int(), other_person_id: z.number().int() },
    async (a) => {
      await core.people.merge(accountId, a.person_id, a.other_person_id);
    },
  );

  addTool(
    server,
    'split_contact',
    "Say a contact doesn't belong to a person (a split); it becomes a person of its own. Holds through later groupings.",
    { person_id: z.number().int(), contact_ref: z.string() },
    async (a) => {
      await core.people.split(accountId, a.person_id, a.contact_ref);
    },
  );

  addTool(
    server,
    'never_miss_author',
    "Never miss someone seen in the feed. If they aren't one of the user's people yet, they become one.",
    { ref: z.string().describe('The author id from a signal post, like "bluesky:person:abc"'), name: z.string(), profile_url: z.string().optional() },
    async (a) => {
      await core.people.neverMissAuthor(accountId, { ref: a.ref, name: a.name, platformId: a.ref.split(':')[0], profileUrl: a.profile_url });
    },
  );

  addTool(server, 'list_nudges', "Open nudges: things the agent prepared for the user to do themselves, with a draft and a link. Gateway never sends anything.", {}, async () => ({
    nudges: (await core.agent.openNudges(accountId)).map(presentNudge),
  }));

  addTool(server, 'mark_nudge_done', 'The user did it.', { nudge_id: z.number().int() }, async (a) => {
    await core.agent.markDone(accountId, a.nudge_id);
  });

  addTool(server, 'put_off_nudge', 'Not now: the nudge goes away, and the same one is not proposed again for 7 days.', { nudge_id: z.number().int() }, async (a) => {
    await core.agent.putOff(accountId, a.nudge_id);
  });

  addTool(
    server,
    'nudge_from_signal',
    "Let the agent handle a signal: it drafts a nudge for the signal's posts.",
    { posts: z.array(z.object({ platform_id: z.string(), native_id: z.string() })).min(1) },
    async (a) => {
      await core.agent.handle(accountId, a.posts);
    },
  );

  addTool(server, 'list_wishes', "The user's wishes. Active ones shape every mood; proposed ones are the agent's ideas, waiting for a tick.", {}, async () => ({
    wishes: (await core.agent.wishes(accountId)).map((w) => ({ id: w.id, text: w.text, platform_id: w.platformId, active: w.active, proposed: w.proposed })),
  }));

  addTool(server, 'add_wish', 'Add a wish in the user\'s words; it is active at once.', { text: z.string() }, async (a) => {
    await core.agent.addWish(accountId, a.text);
  });

  addTool(server, 'set_wish', 'Tick or untick a wish.', { wish_id: z.number().int(), active: z.boolean() }, async (a) => {
    await core.agent.setWish(accountId, a.wish_id, a.active);
  });

  addTool(server, 'remove_wish', 'Remove a wish.', { wish_id: z.number().int() }, async (a) => {
    await core.agent.removeWish(accountId, a.wish_id);
  });

  addTool(server, 'get_core_profile', "Who the user is across platforms: the LLM's text from their capsules, plus the user's own edits, which win where they disagree.", {}, async () => {
    const coreProfile = await core.coreProfiles.get(accountId);
    return { generated: coreProfile.generated, edits: coreProfile.edits, generated_at: coreProfile.generatedAt?.toISOString() ?? null };
  });

  addTool(server, 'edit_core_profile', "Replace the user's own edits to their core profile. They are kept through every refresh.", { edits: z.string() }, async (a) => {
    await core.coreProfiles.edit(accountId, a.edits);
  });

  return server;
}

// Stateless Streamable HTTP: one server per request, scoped to the token's account.
export function mcpHandler(core: Core) {
  return async (req: Request, res: Response) => {
    const token = req.headers.authorization?.match(/^Bearer (.+)$/)?.[1];
    const accountId = token ? await core.tokens.accountFor(token) : null;
    if (!accountId || !(await core.accounts.find(accountId))) {
      res.status(401).json({ error: 'A valid MCP token is required. Create one on the MCP page.' });
      return;
    }
    const server = buildMcpServer(core, accountId);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      transport.close();
      server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
  };
}
