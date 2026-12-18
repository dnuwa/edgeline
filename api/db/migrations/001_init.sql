-- Edgeline initial schema. Runs on Supabase Postgres (auth.users is Supabase Auth).
-- The API connects with a server-side role and always filters by user_id itself;
-- row level security below is a second line of defence if the tables are ever
-- reached through Supabase's own client libraries.

-- gen_random_uuid() is built into Postgres 13+.

create table if not exists profiles (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  time_zone   text not null default 'Africa/Kampala',
  created_at  timestamptz not null default now()
);

create table if not exists accounts (
  id                          uuid primary key default gen_random_uuid(),
  user_id                     uuid not null references auth.users (id) on delete cascade,
  name                        text not null,
  broker                      text not null,
  login                       text,
  platform                    text not null default 'mt5' check (platform in ('mt4', 'mt5', 'other')),
  currency                    text not null default 'USD',
  starting_balance            numeric(14, 2) not null,
  server_utc_offset_minutes   integer not null default 120,
  profit_target               numeric(14, 2),
  daily_loss_limit            numeric(14, 2),
  max_loss_limit              numeric(14, 2),
  -- sha256 of the key the MT5 add-on uses to send trades; the key itself is never stored
  ingest_key_hash             text unique,
  archived                    boolean not null default false,
  created_at                  timestamptz not null default now()
);
create index if not exists accounts_user_idx on accounts (user_id);

create table if not exists trades (
  id           uuid primary key default gen_random_uuid(),
  account_id   uuid not null references accounts (id) on delete cascade,
  user_id      uuid not null references auth.users (id) on delete cascade,
  external_id  text,
  symbol       text not null,
  side         text not null check (side in ('buy', 'sell')),
  volume       numeric(14, 4) not null default 0,
  open_time    timestamptz not null,
  close_time   timestamptz not null,
  open_price   numeric(18, 6) not null default 0,
  close_price  numeric(18, 6) not null default 0,
  commission   numeric(14, 2) not null default 0,
  swap         numeric(14, 2) not null default 0,
  profit       numeric(14, 2) not null,
  source       text not null check (source in ('live', 'upload', 'manual')),
  note         text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint trades_close_after_open check (close_time >= open_time),
  constraint trades_unique_external unique (account_id, external_id)
);
create index if not exists trades_account_open_idx on trades (account_id, open_time);
create index if not exists trades_user_idx on trades (user_id);

create table if not exists rule_sets (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  rules       jsonb not null,
  updated_at  timestamptz not null default now()
);

alter table profiles  enable row level security;
alter table accounts  enable row level security;
alter table trades    enable row level security;
alter table rule_sets enable row level security;

drop policy if exists own_profile on profiles;
create policy own_profile on profiles for all using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists own_accounts on accounts;
create policy own_accounts on accounts for all using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists own_trades on trades;
create policy own_trades on trades for all using (user_id = auth.uid()) with check (user_id = auth.uid());
drop policy if exists own_rules on rule_sets;
create policy own_rules on rule_sets for all using (user_id = auth.uid()) with check (user_id = auth.uid());
