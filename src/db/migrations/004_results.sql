create table result_sets (
  id serial primary key,
  account_id integer not null references accounts on delete cascade,
  mood_id integer not null references moods on delete cascade,
  status text not null check (status in ('ok', 'failed')),
  error text,
  signals jsonb not null default '[]',
  recommendations jsonb not null default '[]',
  capsules_as_of timestamptz,
  started_at timestamptz not null,
  finished_at timestamptz not null default now()
);
create index result_sets_by_mood on result_sets (mood_id, id desc);

create table done_posts (
  account_id integer not null references accounts on delete cascade,
  platform_id text not null,
  native_id text not null,
  marked_at timestamptz not null default now(),
  primary key (account_id, platform_id, native_id)
);
