create table accounts (
  id serial primary key,
  username text not null unique,
  time_zone text not null default 'Europe/Copenhagen',
  created_at timestamptz not null default now()
);

create table platforms (
  id text primary key,
  position integer not null,
  name text not null,
  url text,
  country text,
  categories text[] not null default '{}',
  tier text not null check (tier in ('global', 'european')),
  source text not null,
  directory_description text not null,
  card jsonb,
  hidden boolean not null default false
);

create table connections (
  account_id integer not null references accounts on delete cascade,
  platform_id text not null references platforms,
  connected_at timestamptz not null default now(),
  primary key (account_id, platform_id)
);

create table mcp_tokens (
  id serial primary key,
  account_id integer not null references accounts on delete cascade,
  name text not null,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  revoked_at timestamptz
);
