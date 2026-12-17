create table if not exists shared_companion_pairings (
  user_id text primary key references "user" ("id") on delete cascade,
  code_hash text not null unique,
  expires_at timestamptz not null,
  redeemed_apps text[] not null default '{}',
  created_at timestamptz not null default now()
);

create index if not exists shared_companion_pairings_expiry_idx
  on shared_companion_pairings (expires_at);

create table if not exists shared_companion_tokens (
  token_hash text primary key,
  user_id text not null references "user" ("id") on delete cascade,
  app text not null check (app in ('fbs', 'meridian')),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists shared_companion_tokens_user_app_idx
  on shared_companion_tokens (user_id, app);
