# Daily Challenge database setup

The daily board needs one table that doesn't exist yet: `public.daily_scores`.
Run this in **Supabase → SQL Editor** for project `oblzusunvgzfaoxkxfma`:

```sql
-- One row per player per day. Upsert keeps only their best attempt.
create table if not exists public.daily_scores (
  user_id       uuid references auth.users(id) on delete cascade not null,
  challenge_date date not null,
  score         integer not null default 0,
  level         integer not null default 1,
  created_at    timestamptz not null default now(),
  primary key (user_id, challenge_date)
);

-- Only the player can write their own scores; everyone can read.
alter table public.daily_scores enable row level security;

create policy "Anyone can read daily scores"
  on public.daily_scores for select
  using (true);

create policy "Players can upsert their own daily score"
  on public.daily_scores for insert
  with check (auth.uid() = user_id);

create policy "Players can update their own daily score"
  on public.daily_scores for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- Helpful index for the daily leaderboard query.
create index if not exists daily_scores_date_score_idx
  on public.daily_scores (challenge_date, score desc);
```

Then **Daily → Deploy** will post to the shared board. Without it, runs still save to `localStorage` and show on the welcome/best-today display — nothing breaks.

Project: `oblzusunvgzfaoxkxfma`
Table created by: `src/lib/daily.ts` (reads `public.daily_scores`)
