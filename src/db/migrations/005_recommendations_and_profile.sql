create table core_profiles (
  account_id integer primary key references accounts on delete cascade,
  generated text not null default '',
  edits text not null default '',
  generated_at timestamptz
);

create table dismissals (
  mood_id integer not null references moods on delete cascade,
  recommendation_id text not null,
  dismissed_at timestamptz not null default now(),
  primary key (mood_id, recommendation_id)
);

-- Stored with person_a < person_b so each pair appears once.
create table mismatches (
  account_id integer not null references accounts on delete cascade,
  person_a text not null,
  person_b text not null,
  flagged_at timestamptz not null default now(),
  primary key (account_id, person_a, person_b),
  check (person_a < person_b)
);
