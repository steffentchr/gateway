create table capsules (
  account_id integer not null references accounts on delete cascade,
  platform_id text not null references platforms,
  doc jsonb not null,
  pushed_at timestamptz not null,
  primary key (account_id, platform_id)
);

alter table accounts add column capsules_changed_at timestamptz;
