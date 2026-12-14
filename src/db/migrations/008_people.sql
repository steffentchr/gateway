create table people (
  id serial primary key,
  account_id integer not null references accounts on delete cascade,
  display_name text not null,
  note text not null default '',
  close_friend boolean not null default false,
  never_miss boolean not null default false,
  created_at timestamptz not null default now()
);

-- Each contact (or never-missed author) belongs to exactly one person.
create table person_contacts (
  account_id integer not null references accounts on delete cascade,
  contact_ref text not null,
  person_id integer not null references people on delete cascade,
  kind text not null check (kind in ('contact', 'author')),
  name text not null,
  platform_id text not null,
  profile_url text,
  primary key (account_id, contact_ref)
);

-- The user's corrections, stored as pairs of contact refs with contact_a < contact_b.
create table person_merges (
  account_id integer not null references accounts on delete cascade,
  contact_a text not null,
  contact_b text not null,
  at timestamptz not null default now(),
  primary key (account_id, contact_a, contact_b),
  check (contact_a < contact_b)
);

alter table mismatches rename to person_splits;
alter table person_splits rename column person_a to contact_a;
alter table person_splits rename column person_b to contact_b;
alter table person_splits rename column flagged_at to at;

-- The LLM's last grouping, kept so a correction doesn't need a new call.
create table person_proposals (
  account_id integer primary key references accounts on delete cascade,
  groups jsonb not null,
  proposed_at timestamptz not null default now()
);
