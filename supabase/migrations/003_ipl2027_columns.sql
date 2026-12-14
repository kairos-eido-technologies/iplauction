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
