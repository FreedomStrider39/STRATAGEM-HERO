# Per-category deployment stats — database setup

Run once in **Supabase → SQL Editor**. This adds lifetime "stratagems deployed
per category" (Orbital, Eagle, Support, Backpack, Vehicle, Sentry, Emplacement,
Mission) to every profile.

```sql
-- 1. Storage for the per-category totals (one small JSON object per player)
alter table public.player_stats
  add column if not exists category_deployments jsonb not null default '{}'::jsonb;

-- 2. Additive merge, called once per finished run
create or replace function public.record_category_run(p_counts jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  merged jsonb;
  entry record;
begin
  if auth.uid() is null then
    return;
  end if;

  merged := coalesce((
    select category_deployments
    from public.player_stats
    where user_id = auth.uid()
  ), '{}'::jsonb);

  for entry in
    select key, value from jsonb_each_text(coalesce(p_counts, '{}'::jsonb))
  loop
    -- Only accept non-negative integers; ignore anything else silently.
    if entry.value ~ '^[0-9]+$' then
      merged := jsonb_set(
        merged,
        array[entry.key],
        to_jsonb(coalesce((merged ->> entry.key)::int, 0) + entry.value::int),
        true
      );
    end if;
  end loop;

  insert into public.player_stats (
    user_id, runs, codes, arrows, best_combo, perfect_codes,
    disruptors_destroyed, trump_cards, perfect_runs, best_round,
    fastest_code_ms, playtime_seconds, category_deployments
  )
  values (
    auth.uid(), 0, 0, 0, 0, 0,
    0, 0, 0, 0,
    0, 0, merged
  )
  on conflict (user_id) do update set
    category_deployments = excluded.category_deployments,
    updated_at = now();
end;
$$;

grant execute on function public.record_category_run(jsonb) to authenticated;
```

That's it. The app already calls this function after every finished run, in a
second, separate request. If this SQL has not been applied:

- the run, score and all existing counters still record normally;
- only the category counters stay empty and profiles show **N/A** for them.

## What it stores

```json
{ "Orbital": 42, "Eagle": 7, "Support": 120, "Backpack": 3,
  "Vehicle": 0, "Sentry": 11, "Emplacement": 2, "Mission": 5 }
```

Keys come from the roster's `category` field, so any stratagem added by the
wiki sync counts automatically.

## Related

- `PROFILE_STATS_SETUP.md` — the base counters (runs, codes, arrows, …). The
  `trump_cards` column it creates is now retired: the 500kg rescue mechanic was
  removed from the game and the app sends `0`, so old values simply stop moving.
  You can keep the column as-is or drop it later.
