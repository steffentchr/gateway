create table nudges (
  id serial primary key,
  account_id integer not null references accounts on delete cascade,
  mood_id integer references moods on delete set null,
  fingerprint text not null,
  title text not null,
  draft text not null,
  reason text not null default '',
  link text,
  people jsonb not null default '[]',
  status text not null default 'new' check (status in ('new', 'seen', 'done', 'put_off')),
  created_at timestamptz not null,
  status_at timestamptz
);
create index nudges_open on nudges (account_id, status);

create table wishes (
  id serial primary key,
  account_id integer not null references accounts on delete cascade,
  text text not null,
  platform_id text references platforms,
  active boolean not null default false,
  proposed boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index wishes_unique_text on wishes (account_id, lower(text));
