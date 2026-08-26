-- ============================================================
-- Notecard Catalog — Supabase schema
-- Run this once in your Supabase project's SQL Editor
-- (Dashboard → SQL Editor → New query → paste → Run)
-- ============================================================

-- 1. Study sets — one row per "deck" a user creates
create table if not exists study_sets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  description text default '',
  created_at timestamptz not null default now()
);

-- 2. Cards — question/answer pairs that belong to a study set
create table if not exists cards (
  id uuid primary key default gen_random_uuid(),
  set_id uuid not null references study_sets(id) on delete cascade,
  question text not null,
  answer text not null,
  position int not null default 0,
  created_at timestamptz not null default now()
);

-- 3. Quiz attempts — optional history of quiz scores (nice for a "last score" badge)
create table if not exists quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  set_id uuid not null references study_sets(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  correct_count int not null,
  total_count int not null,
  created_at timestamptz not null default now()
);

-- Helpful index for ordering cards within a set
create index if not exists cards_set_id_position_idx on cards (set_id, position);

-- ============================================================
-- Row Level Security — every user only ever sees their own data
-- ============================================================

alter table study_sets enable row level security;
alter table cards enable row level security;
alter table quiz_attempts enable row level security;

-- study_sets: owner-only access
create policy "Users can view their own study sets"
  on study_sets for select
  using (auth.uid() = user_id);

create policy "Users can create their own study sets"
  on study_sets for insert
  with check (auth.uid() = user_id);

create policy "Users can update their own study sets"
  on study_sets for update
  using (auth.uid() = user_id);

create policy "Users can delete their own study sets"
  on study_sets for delete
  using (auth.uid() = user_id);

-- cards: access governed by ownership of the parent study set
create policy "Users can view cards in their own sets"
  on cards for select
  using (exists (
    select 1 from study_sets
    where study_sets.id = cards.set_id
    and study_sets.user_id = auth.uid()
  ));

create policy "Users can create cards in their own sets"
  on cards for insert
  with check (exists (
    select 1 from study_sets
    where study_sets.id = cards.set_id
    and study_sets.user_id = auth.uid()
  ));

create policy "Users can update cards in their own sets"
  on cards for update
  using (exists (
    select 1 from study_sets
    where study_sets.id = cards.set_id
    and study_sets.user_id = auth.uid()
  ));

create policy "Users can delete cards in their own sets"
  on cards for delete
  using (exists (
    select 1 from study_sets
    where study_sets.id = cards.set_id
    and study_sets.user_id = auth.uid()
  ));

-- quiz_attempts: owner-only access
create policy "Users can view their own quiz attempts"
  on quiz_attempts for select
  using (auth.uid() = user_id);

create policy "Users can create their own quiz attempts"
  on quiz_attempts for insert
  with check (auth.uid() = user_id);
