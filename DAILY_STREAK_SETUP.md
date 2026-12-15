# Daily streaks — database setup

Run this once in **Supabase → SQL Editor** so the profile can track a daily
play streak. Nothing else needs to be changed.

- Finishing any run (Normal or Multiplayer) marks the day as played.
- Playing on consecutive UTC days increments the streak by 1.
- Skipping a whole day breaks the streak: it shows as **0 days** until the
  next run, which starts a new streak at **1 day**.
- `best_streak` keeps the all-time record.

```sql
-- 1) Streak fields on the profile row
alter table public.profiles
  add column if not exists current_streak integer not null default 0,
  add column if not exists best_streak integer not null default 0,
  add column if not exists last_streak_date date;

-- 2) Bump the streak at most once per UTC day.
--    Same day  -> unchanged
--    Yesterday -> current + 1
--    Gap       -> back to 1
create or replace function public.record_daily_streak()
returns table (current_streak integer, best_streak integer, last_streak_date date)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (now() at time zone 'utc')::date;
  v_row public.profiles%rowtype;
  v_next integer;
begin
  if v_uid is null then
    raise exception 'SIGN_IN_REQUIRED';
  end if;

  select * into v_row from public.profiles where id = v_uid for update;
  if not found then
    raise exception 'PROFILE_NOT_FOUND';
  end if;

  -- Already counted today: return the current values unchanged.
  if v_row.last_streak_date is not distinct from v_today then
    return query select v_row.current_streak, v_row.best_streak, v_row.last_streak_date;
    return;
  end if;

  if v_row.last_streak_date = v_today - 1 then
    v_next := v_row.current_streak + 1;
  else
    v_next := 1;
  end if;

  update public.profiles
    set current_streak = v_next,
        best_streak = greatest(v_row.best_streak, v_next),
        last_streak_date = v_today
  where id = v_uid
  returning * into v_row;

  return query select v_row.current_streak, v_row.best_streak, v_row.last_streak_date;
end;
$$;

-- 3) Only signed-in players may call it
revoke all on function public.record_daily_streak() from public, anon;
grant execute on function public.record_daily_streak() to authenticated;

-- 4) Make the new function visible to the API immediately
notify pgrst, 'reload schema';
```

After running it, finish a run and open your profile: **Current streak**
should read `1 day` and **Best streak** at least `1 day`. Return to the main
menu to see the flame row under your personal best.

If you skip a day, the profile shows `0 days` (streak lost) and the next run
starts again at `1 day`. `Best streak` never drops.
