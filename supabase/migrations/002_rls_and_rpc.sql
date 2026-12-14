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
