import { z } from 'zod';
import type { Sql } from './db/db.ts';
import type { Connections } from './connections.ts';
import type { Directory } from './directory.ts';
import { GatewayError, NotFoundError } from './errors.ts';

// Capsule URLs become links on Gateway's pages, so only web URLs are accepted.
const webUrl = () => z.url({ protocol: /^https?$/ });

const extensions = z.record(z.string(), z.unknown()).optional().describe('Platform-specific fields, kept as pushed');

const person = z.strictObject({
  native_id: z.string().min(1),
  display_name: z.string(),
  username: z.string().optional(),
  profile_url: webUrl().optional(),
  extensions,
});
const personRef = person.omit({ extensions: true });

const post = z.strictObject({
  native_id: z.string().min(1),
  url: webUrl().describe('Required: every signal deep-links to its posts'),
  author: personRef,
  created_at: z.iso.datetime({ offset: true }),
  text: z.string().optional(),
  links: z.array(webUrl()).optional(),
  media: z.array(z.strictObject({ type: z.string(), url: webUrl() })).optional(),
  group_native_id: z.string().optional(),
  extensions,
});

const group = z.strictObject({
  native_id: z.string().min(1),
  name: z.string(),
  url: webUrl().optional(),
  description: z.string().optional(),
  member_count: z.number().int().optional(),
  extensions,
});

const event = z.strictObject({
  native_id: z.string().min(1),
  name: z.string(),
  url: webUrl().optional(),
  starts_at: z.iso.datetime({ offset: true }),
  ends_at: z.iso.datetime({ offset: true }).optional(),
  location: z.string().optional(),
  extensions,
});

const identity = z.strictObject({
  username: z.string(),
  display_name: z.string(),
  profile_url: webUrl().optional(),
  bio: z.string().optional(),
  avatar_url: webUrl().optional(),
  native_id: z.string().optional(),
  extensions,
});

export const SECTIONS = ['identity', 'posts', 'feed', 'groups', 'events', 'contacts', 'extensions'] as const;
export type Section = (typeof SECTIONS)[number];

// What a client pushes: every section optional. A missing section means "not pushed".
const capsuleContent = z.strictObject({
  identity: identity.optional(),
  posts: z.array(post).optional().describe('Posts the user published'),
  feed: z.array(post).optional().describe('Posts the user sees from others'),
  groups: z.array(group).optional().describe('Groups the user is in'),
  events: z.array(event).optional().describe('Events the user is attending'),
  contacts: z.array(person).optional().describe('People the user follows, friends or matched'),
  extensions,
});

export type CapsuleContent = z.infer<typeof capsuleContent>;
export type Post = z.infer<typeof post>;
export type Person = z.infer<typeof person>;
export type Group = z.infer<typeof group>;
export type Capsule = CapsuleContent & { capsule_version: 1; platform: string; pushed_at: string };

export const CAPSULE_VERSION = 1;

export function capsuleJsonSchema() {
  return z.toJSONSchema(capsuleContent);
}

export type PushMode = 'merge' | 'replace';

function formatIssues(error: z.ZodError, prefix: (string | number)[] = []) {
  return error.issues.map((i) => `${[...prefix, ...i.path].join('.') || '(capsule)'}: ${i.message}`).join('; ');
}

function parse<T>(schema: z.ZodType<T>, value: unknown, prefix: (string | number)[] = []): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new GatewayError(`Invalid capsule: ${formatIssues(result.error, prefix)}`);
  return result.data;
}

function assertUniqueIds(section: string, items: { native_id: string }[]) {
  const seen = new Set<string>();
  for (const item of items) {
    if (seen.has(item.native_id)) throw new GatewayError(`Invalid capsule: ${section} has native_id ${item.native_id} more than once`);
    seen.add(item.native_id);
  }
}

// Existing order is kept; items with a known native_id are updated in place, new ones appended.
function mergeById<T extends { native_id: string }>(existing: T[] | undefined, incoming: T[]): T[] {
  if (!existing) return incoming;
  const byId = new Map(incoming.map((i) => [i.native_id, i]));
  const merged = existing.map((e) => byId.get(e.native_id) ?? e);
  const known = new Set(existing.map((e) => e.native_id));
  return [...merged, ...incoming.filter((i) => !known.has(i.native_id))];
}

function applySection(doc: CapsuleContent, section: Section, value: unknown, mode: PushMode) {
  if (section === 'identity' || section === 'extensions') {
    (doc as any)[section] = value;
    return;
  }
  const items = value as { native_id: string }[];
  assertUniqueIds(section, items);
  (doc as any)[section] = mode === 'replace' ? items : mergeById((doc as any)[section], items);
}

export interface CapsuleSummary {
  platformId: string;
  pushedAt: Date;
}

export class Capsules {
  private readonly sql: Sql;
  private readonly directory: Directory;
  private readonly connections: Connections;
  private readonly onChanged: (accountId: number) => Promise<void>;

  constructor(sql: Sql, directory: Directory, connections: Connections, onChanged: (accountId: number) => Promise<void>) {
    this.sql = sql;
    this.directory = directory;
    this.connections = connections;
    this.onChanged = onChanged;
  }

  async get(accountId: number, platformId: string): Promise<Capsule> {
    const [row] = await this.sql`select doc from capsules where account_id = ${accountId} and platform_id = ${platformId}`;
    if (!row) throw new NotFoundError(`No capsule for ${platformId}`);
    return row.doc as Capsule;
  }

  async all(accountId: number): Promise<Capsule[]> {
    return (await this.sql`
      select c.doc from capsules c join connections n using (account_id, platform_id) join platforms p on p.id = c.platform_id
      where c.account_id = ${accountId} order by p.position`).map((r) => r.doc as Capsule);
  }

  async summaries(accountId: number): Promise<CapsuleSummary[]> {
    return this.sql<CapsuleSummary[]>`select platform_id, pushed_at from capsules where account_id = ${accountId}`;
  }

  async push(accountId: number, platformId: string, content: unknown, mode: PushMode = 'merge') {
    const parsed = parse(capsuleContent, content);
    return this.write(accountId, platformId, (doc) => {
      for (const section of SECTIONS) if (parsed[section] !== undefined) applySection(doc, section, parsed[section], mode);
    });
  }

  async pushSection(accountId: number, platformId: string, section: string, value: unknown, mode: PushMode = 'merge') {
    if (!(SECTIONS as readonly string[]).includes(section)) {
      throw new GatewayError(`Unknown section ${section}; use one of ${SECTIONS.join(', ')}`);
    }
    const parsed = parse(capsuleContent, { [section]: value });
    return this.write(accountId, platformId, (doc) => applySection(doc, section as Section, parsed[section as Section], mode));
  }

  async delete(accountId: number, platformId: string) {
    const rows = await this.sql`delete from capsules where account_id = ${accountId} and platform_id = ${platformId} returning 1`;
    if (rows.length) await this.onChanged(accountId);
  }

  private async write(accountId: number, platformId: string, change: (doc: CapsuleContent) => void) {
    await this.directory.get(platformId);
    const capsule = await this.sql.begin(async (tx) => {
      const [row] = await tx`select doc from capsules where account_id = ${accountId} and platform_id = ${platformId} for update`;
      const doc: CapsuleContent = row ? structuredClone(row.doc) : {};
      for (const key of ['capsule_version', 'platform', 'pushed_at']) delete (doc as any)[key];
      change(doc);
      const capsule: Capsule = { capsule_version: CAPSULE_VERSION, platform: platformId, pushed_at: new Date().toISOString(), ...doc };
      await tx`
        insert into capsules (account_id, platform_id, doc, pushed_at) values (${accountId}, ${platformId}, ${tx.json(capsule as any)}, ${capsule.pushed_at})
        on conflict (account_id, platform_id) do update set doc = excluded.doc, pushed_at = excluded.pushed_at`;
      return capsule;
    });
    await this.connections.connect(accountId, platformId);
    await this.onChanged(accountId);
    return capsule;
  }
}
