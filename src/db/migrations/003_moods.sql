create table moods (
  id serial primary key,
  account_id integer not null references accounts on delete cascade,
  name text not null,
  prompt text not null,
  windows jsonb not null default '[]',
  last_current_at timestamptz,
  created_at timestamptz not null default now()
);

alter table accounts
  add column current_mood_id integer references moods on delete set null,
  add column current_mood_since timestamptz;

-- Accounts created before moods existed start in the seeded mood, like new ones.
with seeded as (
  insert into moods (account_id, name, prompt)
  select id, 'What''s going on',
    'Show me the latest across all my platforms, collated into what is going on: the stories and conversations that matter most right now. '
    || 'Recommend people, groups and platforms that fit who I am and what I care about.'
  from accounts
  returning id, account_id
)
update accounts a set current_mood_id = s.id, current_mood_since = now() from seeded s where s.account_id = a.id;
