create table if not exists vantex_access_grants (
  user_id text primary key references "user" ("id") on delete cascade,
  code_hash text not null,
  granted_at timestamptz not null default now()
);
