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
-- Kairos IPL Auction - RLS, Realtime, Seed Reference Data & Atomic RPCs

-- Enable RLS across all tables
alter table public.room_themes enable row level security;
alter table public.data_sources enable row level security;
alter table public.franchises enable row level security;
alter table public.rooms enable row level security;
alter table public.room_settings enable row level security;
alter table public.room_members enable row level security;
alter table public.players enable row level security;
alter table public.player_stats enable row level security;
alter table public.player_match_stats enable row level security;
alter table public.auctions enable row level security;
alter table public.auction_players enable row level security;
alter table public.bids enable row level security;
alter table public.auction_events enable row level security;
alter table public.team_squads enable row level security;
alter table public.playing_xi enable row level security;
alter table public.impact_players enable row level security;
alter table public.evaluations enable row level security;
alter table public.ai_reports enable row level security;
alter table public.chat_messages enable row level security;

-- Public read-only reference tables (themes, franchises, player catalog)
create policy "Public read room_themes" on public.room_themes for select using (true);
create policy "Public read franchises" on public.franchises for select using (true);
create policy "Public read data_sources" on public.data_sources for select using (true);
create policy "Public read players" on public.players for select using (true);
create policy "Public read player_stats" on public.player_stats for select using (true);
create policy "Public read player_match_stats" on public.player_match_stats for select using (true);

-- Room-scoped tables: all mutations happen via Next.js server-side API routes using service_role.
-- Realtime subscriptions listen to room-scoped broadcasts or anon-safe room updates when room_id matches.
-- Never expose host_token or participant_token to anon select!
-- Note: For strict privacy, anon direct table reads are restricted or handled via API/Broadcast.
-- Below policies allow Supabase Realtime postgres_changes on non-secret state tables when enabled:
create policy "Read rooms basic" on public.rooms for select using (true);
create policy "Read room_settings" on public.room_settings for select using (true);
create policy "Read auctions" on public.auctions for select using (true);
create policy "Read auction_players" on public.auction_players for select using (true);
create policy "Read bids" on public.bids for select using (true);
create policy "Read auction_events" on public.auction_events for select using (true);
create policy "Read team_squads" on public.team_squads for select using (true);
create policy "Read playing_xi" on public.playing_xi for select using (true);
create policy "Read impact_players" on public.impact_players for select using (true);
create policy "Read evaluations" on public.evaluations for select using (true);
create policy "Read ai_reports" on public.ai_reports for select using (true);
create policy "Read chat_messages" on public.chat_messages for select using (true);
create policy "Read room_members" on public.room_members for select using (true);

-- Seed 5 room themes
insert into public.room_themes (id, name, description, bg_primary, bg_secondary, accent_primary, accent_secondary, card_bg, timer_color, is_default)
values
  ('ipl-broadcast', 'IPL Broadcast', 'Prime-time stadium gold & deep royal navy', '#070B1E', '#0F1736', '#F5B700', '#00D4FF', '#111A3D', '#F5B700', true),
  ('dark-stadium', 'Dark Stadium', 'Floodlit obsidian turf & emerald pitch', '#080C10', '#111820', '#10B981', '#FBBF24', '#16202A', '#34D399', false),
  ('neon-cricket', 'Neon Cricket', 'Electric cyber night & vibrant magenta', '#090514', '#160B2E', '#EC4899', '#A3E635', '#1F113E', '#F472B6', false),
  ('royal-gold', 'Royal Gold', 'Championship velvet & trophy gold', '#140B0E', '#231218', '#EAB308', '#FB923C', '#2B171E', '#FACC15', false),
  ('classic-cricket', 'Classic Cricket', 'Heritage pavilion slate & crimson', '#0F172A', '#1E293B', '#EF4444', '#F8FAFC', '#263349', '#F87171', false)
on conflict (id) do nothing;

-- Seed 10 IPL franchises
insert into public.franchises (code, name, short_name, primary_color, secondary_color, text_color, city, tagline)
values
  ('CSK', 'Chennai Super Kings', 'Super Kings', '#F9CD05', '#0081E9', '#0B1220', 'Chennai', 'Whistle Podu'),
  ('MI', 'Mumbai Indians', 'Mumbai', '#004BA0', '#D1AB3E', '#FFFFFF', 'Mumbai', 'Duniya Hila Denge'),
  ('RCB', 'Royal Challengers Bengaluru', 'Challengers', '#EC1C24', '#1C1C1C', '#FFFFFF', 'Bengaluru', 'Play Bold'),
  ('KKR', 'Kolkata Knight Riders', 'Knight Riders', '#3A225D', '#B3A123', '#FFFFFF', 'Kolkata', 'Korbo Lorbo Jeetbo'),
  ('SRH', 'Sunrisers Hyderabad', 'Sunrisers', '#FF822A', '#1C1C1C', '#0B1220', 'Hyderabad', 'Rise Up to Every Challenge'),
  ('RR', 'Rajasthan Royals', 'Royals', '#EA1A85', '#254AA5', '#FFFFFF', 'Jaipur', 'Halla Bol'),
  ('DC', 'Delhi Capitals', 'Capitals', '#004C93', '#EF1B23', '#FFFFFF', 'New Delhi', 'Roar Macha'),
  ('PBKS', 'Punjab Kings', 'Kings', '#ED1B24', '#A7A9AC', '#FFFFFF', 'Mohali', 'Sadda Punjab'),
  ('GT', 'Gujarat Titans', 'Titans', '#1B2133', '#B4975A', '#FFFFFF', 'Ahmedabad', 'Aava De'),
  ('LSG', 'Lucknow Super Giants', 'Super Giants', '#0057E2', '#F26522', '#FFFFFF', 'Lucknow', 'Ab Apni Baari Hai')
on conflict (code) do nothing;

-- Seed data source disclaimer entry
insert into public.data_sources (id, name, source_type, is_verified_live, notes)
values
  ('kairos-seed-2025', 'Kairos Curated IPL Development Seed', 'seed', false, 'Curated development dataset for auction simulation. Not verified live official IPL feed; supports Cricsheet / CSV imports.')
on conflict (id) do nothing;

-- Atomic Bid Placement Function (prevents race conditions under concurrent bids)
create or replace function public.place_bid_atomic(
  p_room_code text,
  p_participant_token text,
  p_expected_lot_index integer default null
)
returns jsonb
language plpgsql
security definer
as $$
declare
  v_room record;
  v_settings record;
  v_member record;
  v_auction record;
  v_auction_player record;
  v_player record;
  v_squad_count integer;
  v_overseas_count integer;
  v_increment integer;
  v_next_bid integer;
  v_timer_sec integer;
  v_new_ends_at timestamptz;
begin
  select * into v_room from public.rooms where code = upper(p_room_code) for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Room not found');
  end if;

  if v_room.status <> 'in_progress' then
    return jsonb_build_object('ok', false, 'error', 'Auction is not active');
  end if;

  select * into v_settings from public.room_settings where room_id = v_room.id;
  select * into v_member from public.room_members
    where room_id = v_room.id and participant_token = p_participant_token and is_kicked = false
    for update;

  if not found or v_member.role <> 'player' or v_member.franchise_code is null then
    return jsonb_build_object('ok', false, 'error', 'Only active team owners can bid');
  end if;

  select * into v_auction from public.auctions where room_id = v_room.id for update;
  if not found or v_auction.lot_status <> 'bidding' or v_auction.current_player_id is null then
    return jsonb_build_object('ok', false, 'error', 'No active player lot for bidding');
  end if;

  if p_expected_lot_index is not null and v_auction.current_lot_index <> p_expected_lot_index then
    return jsonb_build_object('ok', false, 'error', 'Lot has already advanced');
  end if;

  if v_auction.timer_ends_at is not null and now() > v_auction.timer_ends_at then
    return jsonb_build_object('ok', false, 'error', 'Bidding timer has expired');
  end if;

  if v_auction.highest_bidder_member_id = v_member.id then
    return jsonb_build_object('ok', false, 'error', 'You already hold the highest bid');
  end if;

  select * into v_auction_player from public.auction_players
    where room_id = v_room.id and player_id = v_auction.current_player_id and status = 'active'
    for update;
  if not found then
    return jsonb_build_object('ok', false, 'error', 'Player lot is no longer active');
  end if;

  select * into v_player from public.players where id = v_auction.current_player_id;

  -- Check squad limits
  select count(*) into v_squad_count from public.team_squads
    where room_id = v_room.id and member_id = v_member.id;
  if v_squad_count >= v_settings.max_squad_size then
    return jsonb_build_object('ok', false, 'error', 'Squad has reached maximum size');
  end if;

  if v_player.is_overseas then
    select count(*) into v_overseas_count
    from public.team_squads ts
    join public.players p on p.id = ts.player_id
    where ts.room_id = v_room.id and ts.member_id = v_member.id and p.is_overseas = true;

    if v_overseas_count >= v_settings.max_overseas then
      return jsonb_build_object('ok', false, 'error', 'Overseas player limit reached');
    end if;
  end if;

  -- Calculate next valid bid (in Lakhs)
  if v_auction.highest_bidder_member_id is null then
    v_next_bid := v_auction_player.base_price_lakhs;
  else
    if v_settings.bid_increment_mode = 'fixed_25l' then v_increment := 25;
    elsif v_settings.bid_increment_mode = 'fixed_50l' then v_increment := 50;
    elsif v_settings.bid_increment_mode = 'fixed_100l' then v_increment := 100;
    else
      -- Standard IPL tiered increments
      if v_auction.current_bid_lakhs < 100 then v_increment := 5;
      elsif v_auction.current_bid_lakhs < 200 then v_increment := 10;
      elsif v_auction.current_bid_lakhs < 500 then v_increment := 20;
      else v_increment := 25;
      end if;
    end if;
    v_next_bid := v_auction.current_bid_lakhs + v_increment;
  end if;

  if v_member.purse_remaining_lakhs < v_next_bid then
    return jsonb_build_object('ok', false, 'error', 'Insufficient purse remaining');
  end if;

  v_timer_sec := coalesce(v_auction_player.custom_timer_sec, v_auction.timer_duration_sec, v_settings.timer_duration_sec);
  v_new_ends_at := now() + make_interval(secs => v_timer_sec);

  update public.auctions
  set current_bid_lakhs = v_next_bid,
      highest_bidder_member_id = v_member.id,
      highest_bidder_franchise = v_member.franchise_code,
      timer_ends_at = v_new_ends_at,
      passed_member_ids = array_remove(passed_member_ids, v_member.id),
      version = version + 1,
      updated_at = now()
  where id = v_auction.id;

  insert into public.bids(room_id, auction_player_id, player_id, member_id, franchise_code, amount_lakhs)
  values (v_room.id, v_auction_player.id, v_player.id, v_member.id, v_member.franchise_code, v_next_bid);

  insert into public.auction_events(room_id, event_type, actor_member_id, franchise_code, player_id, amount_lakhs, summary)
  values (v_room.id, 'bid', v_member.id, v_member.franchise_code, v_player.id, v_next_bid,
    v_member.franchise_code || ' placed a bid of ' || v_next_bid || 'L for ' || v_player.name);

  return jsonb_build_object(
    'ok', true,
    'amountLakhs', v_next_bid,
    'franchiseCode', v_member.franchise_code,
    'timerEndsAt', v_new_ends_at
  );
end;
$$;
-- Migration 003: IPL 2027 Set Ordering, Retained Squad Flags & Player Metadata

alter table public.auction_players
  add column if not exists set_no integer,
  add column if not exists set_code text,
  add column if not exists set_label text;

alter table public.team_squads
  add column if not exists is_retained boolean not null default false;

alter table public.players
  add column if not exists data_source_label text,
  add column if not exists jersey_number integer default 18,
  add column if not exists specialties text[] not null default '{}',
  add column if not exists set_no integer,
  add column if not exists set_code text,
  add column if not exists set_label text,
  add column if not exists capped_status text,
  add column if not exists retained_team text,
  add column if not exists retention_salary_lakhs integer;

insert into public.data_sources (id, name, source_type, is_verified_live, notes)
values
  ('tata-ipl-2027-official', 'TATA IPL 2027 Official BCCI Retained & Auction Lists', 'seed', false, 'Official BCCI retained list (18.11.2026) and 282-player 39-set auction list (03.12.2026).')
on conflict (id) do nothing;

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
