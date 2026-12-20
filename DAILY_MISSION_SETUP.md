# Daily Mission — database setup

Run this once in **Supabase → SQL Editor** (project `oblzusunvgzfaoxkxfma`) to
update the **Daily Mission** (`/#/daily`) leaderboard to the new ranked format.
It is safe to re-run on an existing table — old rows simply get 0 points.

- Two random arrow codes per UTC day (**same length for both rounds**, 12–16
  arrows; the length varies day to day), 100% deterministic from the date so
  every player gets the same rounds.
- One shared 18s timer across both rounds — it never resets between rounds and
  drains faster the further you get; a wrong arrow restarts the current round's
  code from its first arrow and adds an error.
- **One attempt per player per UTC day — no do-overs.** Every run is recorded:
  clearing both rounds or the timer running out, and the leaderboard ranks all
  runs by **points → speed → fewest errors**.
- Points per cleared round: `arrows × 20 + speed bonus (up to 240) − 25 per error`
  (minimum 20).

```sql
-- Fresh installs: creates the table with the new ranking columns.
create table if not exists public.daily_mission_attempts (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  username text not null default 'HELLDIVER',
  cleared boolean not null default false,
  time_ms integer,
  arrows_entered integer not null default 0,
  points integer not null default 0,
  errors integer not null default 0,
  rounds_cleared integer not null default 0,
  created_at timestamptz not null default now(),
  unique (day, user_id)
);

-- Existing installs: add the new columns.
alter table public.daily_mission_attempts
  add column if not exists points integer not null default 0,
  add column if not exists errors integer not null default 0,
  add column if not exists rounds_cleared integer not null default 0;

create index if not exists daily_mission_attempts_day_idx
  on public.daily_mission_attempts (day, cleared, time_ms);
create index if not exists daily_mission_attempts_rank_idx
  on public.daily_mission_attempts (day, points desc, time_ms asc, errors asc);

alter table public.daily_mission_attempts enable row level security;

drop policy if exists "daily_mission_attempts_read" on public.daily_mission_attempts;
create policy "daily_mission_attempts_read"
  on public.daily_mission_attempts for select
  using (true);

revoke insert, update, delete, truncate on public.daily_mission_attempts from anon, authenticated, public;
grant select on public.daily_mission_attempts to anon, authenticated;

-- Replace the old four-argument submit function with the scored version.
drop function if exists public.submit_daily_mission(date, boolean, integer, integer);

create or replace function public.submit_daily_mission(
  p_day date,
  p_cleared boolean,
  p_time_ms integer,
  p_arrows integer,
  p_points integer,
  p_errors integer,
  p_rounds integer
) returns public.daily_mission_attempts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (now() at time zone 'utc')::date;
  v_cleared boolean := coalesce(p_cleared, false);
  v_time integer := coalesce(p_time_ms, 0);
  v_arrows integer := greatest(0, coalesce(p_arrows, 0));
  v_points integer := greatest(0, coalesce(p_points, 0));
  v_errors integer := greatest(0, coalesce(p_errors, 0));
  v_rounds integer := greatest(0, coalesce(p_rounds, 0));
  v_name text;
  v_row public.daily_mission_attempts;
begin
  if v_uid is null then raise exception 'SIGN_IN_REQUIRED'; end if;
  if p_day is distinct from v_today then raise exception 'WRONG_DAY'; end if;

  if exists (
    select 1 from public.daily_mission_attempts
    where day = v_today and user_id = v_uid
  ) then
    raise exception 'ALREADY_PLAYED';
  end if;

  if v_time < 500 or v_time > 120000 then
    raise exception 'INVALID_TIME';
  end if;
  if v_points > 100000 or v_errors > 10000 or v_rounds > 10 or v_arrows > 500 then
    raise exception 'INVALID_SCORE';
  end if;

  select coalesce(nullif(btrim(username), ''), 'HELLDIVER') into v_name
  from public.profiles where id = v_uid;
  v_name := upper(left(coalesce(v_name, 'HELLDIVER'), 16));

  begin
    insert into public.daily_mission_attempts
      (day, user_id, username, cleared, time_ms, arrows_entered, points, errors, rounds_cleared)
    values
      (v_today, v_uid, v_name, v_cleared, v_time, v_arrows, v_points, v_errors, v_rounds)
    returning * into v_row;
  exception when unique_violation then
    raise exception 'ALREADY_PLAYED';
  end;

  return v_row;
end;
$$;

revoke all on function public.submit_daily_mission(date, boolean, integer, integer, integer, integer, integer) from public, anon;
grant execute on function public.submit_daily_mission(date, boolean, integer, integer, integer, integer, integer) to authenticated;

notify pgrst, 'reload schema';
```

After running it, open `/#/daily` (mode picker → **Daily Mission**):

- You must be signed in to play; the page shows **Start Mission** only if you
  have not used today's attempt yet.
- When the run ends (both rounds cleared or the timer runs out) the result is
  saved immediately with **Points, Time, Errors and Rounds** and the start
  button is never shown again that UTC day.
- Today's leaderboard lists every run, ranked by **points → fastest time →
  fewest errors**.
