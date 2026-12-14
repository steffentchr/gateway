alter table accounts add column email text, add column onboarded_at timestamptz;

-- Accounts from the username list move to email; they have used Gateway already, so they skip onboarding.
update accounts set
  email = case username when 'steffen' then 'steffen@refresh.dk' else username || '@users.invalid' end,
  onboarded_at = now();

alter table accounts alter column email set not null, add constraint accounts_email_key unique (email), drop column username;

create table sign_in_codes (
  id serial primary key,
  email text not null,
  purpose text not null check (purpose in ('sign-in', 'change-email')),
  account_id integer references accounts on delete cascade,
  code_hash text not null,
  expires_at timestamptz not null,
  wrong_attempts integer not null default 0,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index sign_in_codes_by_email on sign_in_codes (email, purpose, id desc);
