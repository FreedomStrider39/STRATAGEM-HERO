# Daily Extraction — database setup

Run this once in **Supabase → SQL Editor** to switch on the separate daily
leaderboard for the **Daily Extraction** challenge (`/#/daily`).

- Every UTC day has one shared 5-stratagem code (deterministic from the date).
- Timer: 18s start, +1.5s per cleared stratagem, drain accelerates 1.0 → 1.6/s.
- The leaderboard is one row per player per day, keeping only their **fastest**
  time. It is a separate table, unrelated to the solo high-score board.
- Clients can read the board but cannot write to the table directly; times are
  submitted through `submit_daily_extraction` for **today only** (UTC) and are
  sanity-checked (1.5s – 120s).

```sql
create table if not exists public.daily_extraction_scores (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  username text not null default 'HELLDIVER',
  time_ms integer not null check (time_ms > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (day, user_id)
);

create index if not exists daily_extraction_scores_day_idx
  on public.daily_extraction_scores (day, time_ms);

alter table public.daily_extraction_scores enable row level security;

drop policy if exists "daily_extraction_scores_read" on public.daily_extraction_scores;
create policy "daily_extraction_scores_read"
  on public.daily_extraction_scores for select
  using (true);

revoke insert, update, delete, truncate on public.daily_extraction_scores from anon, authenticated, public;
grant select on public.daily_extraction_scores to anon, authenticated;

-- Submit a finished Daily Extraction run. Only today's (UTC) run counts and
-- only the fastest time per player per day is kept.
create or replace function public.submit_daily_extraction(
  p_day date,
  p_time_ms integer
) returns public.daily_extraction_scores
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (now() at time zone 'utc')::date;
  v_time integer;
  v_name text;
  v_row public.daily_extraction_scores;
begin
  if v_uid is null then raise exception 'SIGN_IN_REQUIRED'; end if;
  if p_day is distinct from v_today then raise exception 'WRONG_DAY'; end if;

  v_time := coalesce(p_time_ms, 0);
  if v_time < 1500 or v_time > 120000 then raise exception 'INVALID_TIME'; end if;

  select coalesce(nullif(btrim(username), ''), 'HELLDIVER') into v_name
  from public.profiles where id = v_uid;
  v_name := upper(left(coalesce(v_name, 'HELLDIVER'), 16));

  insert into public.daily_extraction_scores (day, user_id, username, time_ms, updated_at)
  values (v_today, v_uid, v_name, v_time, clock_timestamp())
  on conflict (day, user_id) do update
    set time_ms = excluded.time_ms,
        username = excluded.username,
        updated_at = clock_timestamp()
    where excluded.time_ms < public.daily_extraction_scores.time_ms
  returning * into v_row;

  if v_row.id is null then
    select * into v_row from public.daily_extraction_scores
    where day = v_today and user_id = v_uid;
  end if;

  return v_row;
end;
$$;

revoke all on function public.submit_daily_extraction(date, integer) from public, anon;
grant execute on function public.submit_daily_extraction(date, integer) to authenticated;

notify pgrst, 'reload schema';
```

After running it, open `/#/daily` (mode picker → **Daily Extraction**), finish
the 5-stratagem code and your time appears on **Today's leaderboard**. The page
also works before the SQL is applied — it just shows "Daily leaderboard not set
up yet" instead of the board.
