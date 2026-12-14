-- Kairos IPL Auction - Normalized PostgreSQL Schema (Supabase)
-- Run this migration in your Supabase SQL Editor or via Supabase CLI.

create extension if not exists "pgcrypto";

-- 1. room_themes
create table if not exists public.room_themes (
  id text primary key,
  name text not null,
  description text not null,
  bg_primary text not null,
  bg_secondary text not null,
  accent_primary text not null,
  accent_secondary text not null,
  card_bg text not null,
  timer_color text not null,
  is_default boolean not null default false,
  created_at timestamptz not null default now()
);

-- 2. data_sources
create table if not exists public.data_sources (
  id text primary key,
  name text not null,
  source_type text not null check (source_type in ('seed', 'cricsheet', 'csv_import', 'manual')),
  is_verified_live boolean not null default false,
  notes text,
  imported_at timestamptz not null default now()
);

-- 3. franchises
create table if not exists public.franchises (
  code text primary key,
  name text not null,
  short_name text not null,
  primary_color text not null,
  secondary_color text not null,
  text_color text not null default '#FFFFFF',
  city text not null,
  tagline text not null,
  logo_url text
);

-- 4. rooms
create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  host_token text not null,
  status text not null default 'waiting' check (status in ('waiting', 'ready', 'in_progress', 'paused', 'completed', 'closed')),
  theme_id text not null default 'ipl-broadcast' references public.room_themes(id),
  is_entry_locked boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_rooms_code on public.rooms(code);

-- 5. room_settings
create table if not exists public.room_settings (
  room_id uuid primary key references public.rooms(id) on delete cascade,
  season_pool text not null default 'ipl-2025-mega',
  starting_purse_lakhs integer not null default 12000 check (starting_purse_lakhs >= 1000),
  min_squad_size integer not null default 15 check (min_squad_size >= 11),
  max_squad_size integer not null default 25 check (max_squad_size >= min_squad_size),
  max_overseas integer not null default 8 check (max_overseas >= 1),
  base_price_mode text not null default 'standard' check (base_price_mode in ('standard', 'uniform_50l', 'uniform_200l')),
  bid_increment_mode text not null default 'ipl_tiered' check (bid_increment_mode in ('ipl_tiered', 'fixed_25l', 'fixed_50l', 'fixed_100l')),
  timer_duration_sec integer not null default 15 check (timer_duration_sec between 5 and 120),
  auction_format text not null default 'standard' check (auction_format in ('standard', 'marquee_first', 'accelerated')),
  enabled_franchises text[] not null default array['CSK','MI','RCB','KKR','SRH','RR','DC','PBKS','GT','LSG'],
  roast_level text not null default 'savage' check (roast_level in ('friendly', 'savage', 'no_mercy')),
  updated_at timestamptz not null default now()
);

-- 6. room_members
create table if not exists public.room_members (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  participant_token text not null,
  display_name text not null,
  role text not null default 'spectator' check (role in ('player', 'spectator')),
  franchise_code text references public.franchises(code),
  is_host boolean not null default false,
  is_kicked boolean not null default false,
  is_connected boolean not null default true,
  purse_remaining_lakhs integer not null default 12000,
  joined_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique(room_id, participant_token),
  unique(room_id, franchise_code)
);

create index if not exists idx_room_members_room on public.room_members(room_id);

-- 7. players
create table if not exists public.players (
  id text primary key,
  name text not null,
  country text not null,
  is_overseas boolean not null default false,
  role text not null check (role in ('BAT', 'BOWL', 'AR', 'WK')),
  batting_style text,
  bowling_style text,
  base_price_lakhs integer not null default 100,
  marquee_tier text not null default 'capped' check (marquee_tier in ('marquee', 'capped', 'uncapped')),
  pool_tags text[] not null default array['ipl-2025-mega'],
  previous_teams text[] not null default '{}',
  photo_url text,
  availability_status text not null default 'available' check (availability_status in ('available', 'injured', 'unavailable')),
  data_source_id text references public.data_sources(id),
  data_completeness text not null default 'seed_partial' check (data_completeness in ('verified', 'seed_partial', 'incomplete')),
  created_at timestamptz not null default now()
);

-- 8. player_stats
create table if not exists public.player_stats (
  player_id text primary key references public.players(id) on delete cascade,
  matches integer,
  innings integer,
  runs integer,
  batting_avg numeric(6,2),
  strike_rate numeric(6,2),
  highest_score text,
  fifties integer,
  hundreds integer,
  wickets integer,
  bowling_avg numeric(6,2),
  economy numeric(5,2),
  best_bowling text,
  recent_form_summary text,
  recent_form_rating integer check (recent_form_rating between 1 and 100),
  season_stats jsonb not null default '[]'::jsonb,
  stats_note text
);

-- 9. player_match_stats
create table if not exists public.player_match_stats (
  id uuid primary key default gen_random_uuid(),
  player_id text not null references public.players(id) on delete cascade,
  season integer not null,
  match_label text not null,
  opponent text,
  runs_scored integer,
  balls_faced integer,
  wickets_taken integer,
  runs_conceded integer,
  overs_bowled numeric(4,1),
  created_at timestamptz not null default now()
);

create index if not exists idx_player_match_stats_player on public.player_match_stats(player_id);

-- 10. auctions
create table if not exists public.auctions (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null unique references public.rooms(id) on delete cascade,
  current_lot_index integer not null default 0,
  current_player_id text references public.players(id),
  lot_status text not null default 'idle' check (lot_status in ('idle', 'bidding', 'paused', 'sold', 'unsold', 'completed')),
  current_bid_lakhs integer not null default 0,
  highest_bidder_member_id uuid references public.room_members(id),
  highest_bidder_franchise text references public.franchises(code),
  timer_duration_sec integer not null default 15,
  timer_ends_at timestamptz,
  paused_remaining_ms integer,
  passed_member_ids uuid[] not null default '{}',
  version integer not null default 0,
  updated_at timestamptz not null default now()
);

-- 11. auction_players
create table if not exists public.auction_players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  player_id text not null references public.players(id),
  lot_order integer not null,
  base_price_lakhs integer not null,
  custom_timer_sec integer,
  status text not null default 'pending' check (status in ('pending', 'active', 'sold', 'unsold', 'skipped')),
  sold_to_member_id uuid references public.room_members(id),
  sold_to_franchise text references public.franchises(code),
  sold_price_lakhs integer,
  round_number integer not null default 1,
  unique(room_id, player_id)
);

create index if not exists idx_auction_players_room_order on public.auction_players(room_id, lot_order);

-- 12. bids
create table if not exists public.bids (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  auction_player_id uuid not null references public.auction_players(id) on delete cascade,
  player_id text not null references public.players(id),
  member_id uuid not null references public.room_members(id) on delete cascade,
  franchise_code text not null references public.franchises(code),
  amount_lakhs integer not null,
  created_at timestamptz not null default now()
);

create index if not exists idx_bids_room_player on public.bids(room_id, player_id, created_at desc);

-- 13. auction_events
create table if not exists public.auction_events (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  event_type text not null,
  actor_member_id uuid references public.room_members(id) on delete set null,
  franchise_code text references public.franchises(code),
  player_id text references public.players(id),
  amount_lakhs integer,
  summary text not null,
  payload jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_auction_events_room on public.auction_events(room_id, created_at desc);

-- 14. team_squads
create table if not exists public.team_squads (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  member_id uuid not null references public.room_members(id) on delete cascade,
  franchise_code text not null references public.franchises(code),
  player_id text not null references public.players(id),
  purchase_price_lakhs integer not null,
  acquired_at timestamptz not null default now(),
  unique(room_id, player_id)
);

create index if not exists idx_team_squads_room_member on public.team_squads(room_id, member_id);

-- 15. playing_xi
create table if not exists public.playing_xi (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  member_id uuid not null references public.room_members(id) on delete cascade,
  franchise_code text not null references public.franchises(code),
  player_ids text[] not null,
  captain_id text not null references public.players(id),
  vice_captain_id text not null references public.players(id),
  submitted_at timestamptz not null default now(),
  unique(room_id, member_id)
);

-- 16. impact_players
create table if not exists public.impact_players (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  member_id uuid not null references public.room_members(id) on delete cascade,
  franchise_code text not null references public.franchises(code),
  player_id text not null references public.players(id),
  submitted_at timestamptz not null default now(),
  unique(room_id, member_id)
);

-- 17. evaluations
create table if not exists public.evaluations (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  member_id uuid not null references public.room_members(id) on delete cascade,
  franchise_code text not null references public.franchises(code),
  rank integer not null,
  overall_score numeric(5,2) not null,
  batting_score numeric(5,2) not null,
  bowling_score numeric(5,2) not null,
  balance_score numeric(5,2) not null,
  form_score numeric(5,2) not null,
  metrics jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique(room_id, member_id)
);

-- 18. ai_reports
create table if not exists public.ai_reports (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  member_id uuid references public.room_members(id) on delete cascade,
  roast_level text not null default 'savage',
  provider text not null,
  verdict text not null,
  roast text not null,
  highlights jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 19. chat_messages
create table if not exists public.chat_messages (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  member_id uuid references public.room_members(id) on delete set null,
  sender_name text not null,
  sender_role text not null check (sender_role in ('player', 'spectator', 'system')),
  franchise_code text references public.franchises(code),
  message_type text not null default 'text' check (message_type in ('text', 'gif', 'system', 'reaction')),
  content text not null,
  gif_url text,
  created_at timestamptz not null default now()
);

create index if not exists idx_chat_messages_room on public.chat_messages(room_id, created_at asc);
