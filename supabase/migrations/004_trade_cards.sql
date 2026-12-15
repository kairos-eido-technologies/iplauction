-- Migration 004: Trade Cards & Pinned 3-Minute Player/Cash Trades

alter table public.room_settings
  add column if not exists trade_cards_per_team integer not null default 3 check (trade_cards_per_team between 0 and 10);

alter table public.room_members
  add column if not exists trade_cards_used integer not null default 0 check (trade_cards_used >= 0);

create table if not exists public.room_trades (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  proposer_member_id uuid not null references public.room_members(id) on delete cascade,
  proposer_franchise text not null references public.franchises(code),
  target_franchise text references public.franchises(code),
  offer_player_ids text[] not null default '{}',
  offer_cash_lakhs integer not null default 0 check (offer_cash_lakhs >= 0),
  request_player_ids text[] not null default '{}',
  request_cash_lakhs integer not null default 0 check (request_cash_lakhs >= 0),
  note text,
  status text not null default 'open' check (status in ('open', 'accepted', 'declined', 'cancelled', 'expired')),
  accepted_by_member_id uuid references public.room_members(id) on delete set null,
  accepted_by_franchise text references public.franchises(code),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  resolved_at timestamptz
);

create index if not exists idx_room_trades_room on public.room_trades(room_id, created_at desc);

alter table public.room_trades enable row level security;
create policy "Read room_trades" on public.room_trades for select using (true);
