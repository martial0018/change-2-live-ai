create table if not exists shared_paper_accounts (
  user_id text primary key references "user" ("id") on delete cascade,
  state jsonb not null,
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default now()
);
