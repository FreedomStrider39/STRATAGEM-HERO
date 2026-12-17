# Daily Mission — database setup

Run this once in **Supabase → SQL Editor** to switch on the **Daily Mission**
(`/#/daily`) and its separate daily leaderboard.

- Three random long arrow codes per UTC day (12–16 arrows each, no icon, no
  name), 100% deterministic from the date so every player gets the same rounds.
- One shared 18s timer across all 3 rounds — it never resets between rounds and
  drains faster the further you get; a wrong arrow restarts the current round's
  code from its first arrow.
- **One attempt per player per UTC day — no do-overs.** Both cleared and failed
  runs are recorded, and the RPC rejects a second attempt with `ALREADY_PLAYED`.
  Only cleared runs appear on the leaderboard, ordered by fastest time.

```sql
-- Clean up the superseded first version of the daily mode (safe if absent).
drop function if exists public.submit_daily_extraction(date, integer);
drop table if exists public.daily_extraction_scores;

create table if not exists public.daily_mission_attempts (
  id uuid primary key default gen_random_uuid(),
  day date not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  username text not null default 'HELLDIVER',
  cleared boolean not null default false,
  time_ms integer,
  arrows_entered integer not null default 0,
  created_at timestamptz not null default now(),
  unique (day, user_id)
);

create index if not exists daily_mission_attempts_day_idx
  on public.daily_mission_attempts (day, cleared, time_ms);

alter table public.daily_mission_attempts enable row level security;

drop policy if exists "daily_mission_attempts_read" on public.daily_mission_attempts;
create policy "daily_mission_attempts_read"
  on public.daily_mission_attempts for select
  using (true);

revoke insert, update, delete, truncate on public.daily_mission_attempts from anon, authenticated, public;
grant select on public.daily_mission_attempts to anon, authenticated;

-- Record the single daily attempt. Second attempts raise ALREADY_PLAYED.
create or replace function public.submit_daily_mission(
  p_day date,
  p_cleared boolean,
  p_time_ms integer,
  p_arrows integer
) returns public.daily_mission_attempts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_today date := (now() at time zone 'utc')::date;
  v_cleared boolean := coalesce(p_cleared, false);
  v_time integer := p_time_ms;
  v_arrows integer := greatest(0, coalesce(p_arrows, 0));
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

  if v_cleared then
    if v_time is null or v_time < 500 or v_time > 120000 then
      raise exception 'INVALID_TIME';
    end if;
  else
    v_time := null;
  end if;

  select coalesce(nullif(btrim(username), ''), 'HELLDIVER') into v_name
  from public.profiles where id = v_uid;
  v_name := upper(left(coalesce(v_name, 'HELLDIVER'), 16));

  begin
    insert into public.daily_mission_attempts
      (day, user_id, username, cleared, time_ms, arrows_entered)
    values
      (v_today, v_uid, v_name, v_cleared, v_time, v_arrows)
    returning * into v_row;
  exception when unique_violation then
    raise exception 'ALREADY_PLAYED';
  end;

  return v_row;
end;
$$;

revoke all on function public.submit_daily_mission(date, boolean, integer, integer) from public, anon;
grant execute on function public.submit_daily_mission(date, boolean, integer, integer) to authenticated;

notify pgrst, 'reload schema';
```

After running it, open `/#/daily` (mode picker → **Daily Mission**):

- You must be signed in to play; the page shows **Start Mission** only if you
  have not used today's attempt yet.
- After clearing or failing, the result is saved immediately and the start
  button is never shown again that UTC day ("Come back tomorrow for a new
  mission").
- Today's leaderboard lists cleared runs, fastest first.
