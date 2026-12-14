import { readdir, readFile } from 'node:fs/promises';
import postgres from 'postgres';

export type Sql = postgres.Sql;

const MIGRATIONS_DIR = new URL('./migrations/', import.meta.url);

export function connect(databaseUrl: string): Sql {
  // Column names become camelCase; jsonb contents (capsules, cards) keep their own keys.
  return postgres(databaseUrl, {
    onnotice: () => {},
    transform: { column: { from: postgres.toCamel, to: postgres.fromCamel }, undefined: null },
  });
}

// `until` stops after the migration whose name starts with it; tests use it to set up old data.
export async function migrate(sql: Sql, options: { until?: string } = {}) {
  await sql`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
  const applied = new Set((await sql`select name from schema_migrations`).map((r) => r.name as string));
  const files = (await readdir(MIGRATIONS_DIR)).filter((f) => f.endsWith('.sql')).sort();
  for (const file of files) {
    if (options.until && file > options.until && !file.startsWith(options.until)) break;
    if (applied.has(file)) continue;
    const body = await readFile(new URL(file, MIGRATIONS_DIR), 'utf8');
    await sql.begin(async (tx) => {
      await tx.unsafe(body);
      await tx`insert into schema_migrations (name) values (${file})`;
    });
  }
}
