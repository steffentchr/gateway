import { readFile } from 'node:fs/promises';
import type { Sql } from './db/db.ts';
import { NotFoundError } from './errors.ts';

export interface PlatformCard {
  summary: string;
  audience: string;
  features: string[];
  languages: string[];
  apps: { web: boolean | null; ios: boolean | null; android: boolean | null };
  signup_url: string | null;
  capsule_sections: string[];
  status: 'active' | 'beta' | 'closed' | 'unclear';
  is_social: boolean;
}

export interface Platform {
  id: string;
  name: string;
  url: string | null;
  country: string | null;
  categories: string[];
  tier: 'global' | 'european';
  directoryDescription: string;
  card: PlatformCard | null;
  hidden: boolean;
}

interface SeedPlatform {
  id: string;
  name: string;
  url: string | null;
  country: string | null;
  categories: string[];
  tier: 'global' | 'european';
  source: string;
  directory_description: string;
  card: PlatformCard | null;
}

export const DEFAULT_DIRECTORY_PATH = new URL('../data/directory.json', import.meta.url);

// Shops, tools and closed platforms stay in the Directory but off the connect screen by default.
function isHidden(p: SeedPlatform) {
  return p.card !== null && (p.card.is_social === false || p.card.status === 'closed');
}

export async function seedDirectory(sql: Sql, path: URL | string = DEFAULT_DIRECTORY_PATH) {
  const { platforms } = JSON.parse(await readFile(path, 'utf8')) as { platforms: SeedPlatform[] };
  const rows = platforms.map((p, position) => ({
    id: p.id,
    position,
    name: p.name,
    url: p.url,
    country: p.country,
    categories: p.categories,
    tier: p.tier,
    source: p.source,
    directory_description: p.directory_description,
    card: p.card,
    hidden: isHidden(p),
  }));
  await sql.begin(async (tx) => {
    for (let i = 0; i < rows.length; i += 200) {
      const batch = rows.slice(i, i + 200);
      await tx`
        insert into platforms ${tx(batch.map((r) => ({ ...r, card: r.card === null ? null : tx.json(r.card as any) })) as any)}
        on conflict (id) do update set
          position = excluded.position, name = excluded.name, url = excluded.url, country = excluded.country,
          categories = excluded.categories, tier = excluded.tier, source = excluded.source,
          directory_description = excluded.directory_description, card = excluded.card, hidden = excluded.hidden`;
    }
  });
  return rows.length;
}

export interface PlatformQuery {
  query?: string;
  tier?: 'global' | 'european';
  country?: string;
  category?: string;
  // Any of these categories.
  categories?: string[];
  includeHidden?: boolean;
  limit?: number;
  offset?: number;
}

export class Directory {
  private readonly sql: Sql;

  constructor(sql: Sql) {
    this.sql = sql;
  }

  async list(q: PlatformQuery = {}): Promise<{ total: number; platforms: Platform[] }> {
    const sql = this.sql;
    const where = sql`
      where true
      ${q.includeHidden ? sql`` : sql`and not hidden`}
      ${q.query ? sql`and name ilike ${'%' + q.query + '%'}` : sql``}
      ${q.tier ? sql`and tier = ${q.tier}` : sql``}
      ${q.country ? sql`and country = ${q.country}` : sql``}
      ${q.category ? sql`and ${q.category} = any(categories)` : sql``}
      ${q.categories?.length ? sql`and categories && ${q.categories}::text[]` : sql``}`;
    const [{ total }] = await sql`select count(*)::int as total from platforms ${where}`;
    const platforms = await sql<Platform[]>`
      select id, name, url, country, categories, tier, directory_description, card, hidden
      from platforms ${where}
      order by position
      limit ${q.limit ?? 50} offset ${q.offset ?? 0}`;
    return { total, platforms };
  }

  async get(id: string): Promise<Platform> {
    const [platform] = await this.sql<Platform[]>`
      select id, name, url, country, categories, tier, directory_description, card, hidden
      from platforms where id = ${id}`;
    if (!platform) throw new NotFoundError(`Unknown platform: ${id}`);
    return platform;
  }

  async countries(): Promise<string[]> {
    return (await this.sql`select distinct country from platforms where country is not null order by country`).map((r) => r.country);
  }

  async categories(): Promise<string[]> {
    return (await this.sql`select distinct unnest(categories) as category from platforms order by 1`).map((r) => r.category);
  }
}
