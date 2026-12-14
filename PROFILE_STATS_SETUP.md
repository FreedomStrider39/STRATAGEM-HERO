# Lifetime profile stats — database setup

Run this once in **Supabase → SQL Editor** so profiles can track the full set of
stats (jammers destroyed, 500kg deploys, perfect runs, best round, fastest code,
time played).

```sql
-- Extra counters on player_stats
alter table public.player_stats
  add column if not exists disruptors_destroyed integer not null default 0,
  add column if not exists trump_cards integer not null default 0,
  add column if not exists perfect_runs integer not null default 0,
  add column if not exists best_round integer not null default 0,
  add column if not exists fastest_code_ms integer not null default 0,
  add column if not exists playtime_seconds integer not null default 0,
  add column if not exists updated_at timestamptz default now();

-- Replace the old 4-argument version
drop function if exists public.record_run(integer, integer, integer, integer);

create or replace function public.record_run(
  p_codes integer,
  p_arrows integer,
  p_best_combo integer,
  p_perfect_codes integer,
  p_disruptors integer,
  p_trump_cards integer,
  p_perfect_run integer,
  p_best_round integer,
  p_fastest_ms integer,
  p_playtime integer
) returns void
language sql
security definer
set search_path = public
as $$
  insert into public.player_stats (
    user_id, runs, codes, arrows, best_combo, perfect_codes,
    disruptors_destroyed, trump_cards, perfect_runs, best_round,
    fastest_code_ms, playtime_seconds
  )
  values (
    auth.uid(), 1, p_codes, p_arrows, p_best_combo, p_perfect_codes,
    p_disruptors, p_trump_cards, p_perfect_run, p_best_round,
    p_fastest_ms, p_playtime
  )
  on conflict (user_id) do update set
    runs = player_stats.runs + 1,
    codes = player_stats.codes + excluded.codes,
    arrows = player_stats.arrows + excluded.arrows,
    best_combo = greatest(player_stats.best_combo, excluded.best_combo),
    perfect_codes = player_stats.perfect_codes + excluded.perfect_codes,
    disruptors_destroyed = player_stats.disruptors_destroyed + excluded.disruptors_destroyed,
    trump_cards = player_stats.trump_cards + excluded.trump_cards,
    perfect_runs = player_stats.perfect_runs + excluded.perfect_runs,
    best_round = greatest(player_stats.best_round, excluded.best_round),
    fastest_code_ms = case
      when player_stats.fastest_code_ms = 0 then excluded.fastest_code_ms
      when excluded.fastest_code_ms = 0 then player_stats.fastest_code_ms
      else least(player_stats.fastest_code_ms, excluded.fastest_code_ms)
    end,
    playtime_seconds = player_stats.playtime_seconds + excluded.playtime_seconds,
    updated_at = now();
$$;

grant execute on function public.record_run(
  integer, integer, integer, integer, integer,
  integer, integer, integer, integer, integer
) to authenticated;
```

After running it, finish a run and open your profile: the counters should move.

Note: if the app posts a run before this SQL is applied, the call fails silently
(logged to the console only) and the run simply isn't counted.

## Retired: `trump_cards`

The 500kg rescue (trump card) mechanic was removed from the game. The app now
sends `p_trump_cards: 0`, so the column keeps its historical value and never
moves. Nothing reads it. You can drop it whenever you like:

```sql
-- optional cleanup, only if you do not want the old numbers
alter table public.player_stats drop column if exists trump_cards;
```

Dropping it is safe as long as `record_run` still declares the argument; if you
drop the column, also drop the `trump_cards = ...` line from the function body in
this file's SQL and re-run it.
