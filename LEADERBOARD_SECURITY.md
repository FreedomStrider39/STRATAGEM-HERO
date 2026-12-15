# Leaderboard anti-cheat — database setup

Run this **once** in **Supabase → SQL Editor** if you already ran the lifetime
ranks part of `LIFETIME_RANK_SETUP.md`. It locks down the `leaderboard` table
and the server-owned profile fields.

What it does:

- `leaderboard` becomes read-only for clients (public SELECT kept; every
  INSERT/UPDATE/DELETE/ALL policy is dropped and write privileges revoked).
- Scores can only be submitted through `submit_leaderboard_score(score, level)`
  which uses `auth.uid()`, only ever raises the caller's own score, and rejects
  negative or over-1,000,000 values.
- Direct edits of `profiles.total_score`, `current_streak`, `best_streak` and
  `last_streak_date` are blocked by a trigger (security-definer RPCs keep
  working; normal profile edits still work).

```sql
-- 1) Leaderboard: read-only for clients.
alter table public.leaderboard enable row level security;

drop policy if exists "leaderboard_read_policy" on public.leaderboard;
create policy "leaderboard_read_policy"
  on public.leaderboard for select
  using (true);

do $$
declare
  pol record;
begin
  for pol in
    select policyname
    from pg_policies
    where schemaname = 'public'
      and tablename = 'leaderboard'
      and cmd in ('INSERT', 'UPDATE', 'DELETE', 'ALL')
  loop
    execute format('drop policy if exists %I on public.leaderboard', pol.policyname);
  end loop;
end $$;

revoke insert, update, delete, truncate on public.leaderboard from anon, authenticated, public;
grant select on public.leaderboard to anon, authenticated;

-- 2) The only way to submit a score.
create or replace function public.submit_leaderboard_score(
  p_score integer,
  p_level integer
) returns public.leaderboard
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_score integer;
  v_level integer;
  v_row public.leaderboard;
begin
  if v_uid is null then raise exception 'SIGN_IN_REQUIRED'; end if;

  v_score := coalesce(p_score, 0);
  v_level := coalesce(p_level, 1);
  if v_score < 0 or v_score > 1000000 then
    raise exception 'INVALID_SCORE';
  end if;
  v_level := least(greatest(v_level, 1), 1000);

  if v_score = 0 then
    select * into v_row from public.leaderboard where user_id = v_uid;
    return v_row;
  end if;

  insert into public.leaderboard (user_id, score, level, updated_at)
  values (v_uid, v_score, v_level, now())
  on conflict (user_id) do update
    set score = excluded.score,
        level = excluded.level,
        updated_at = now()
    where public.leaderboard.score < excluded.score;

  select * into v_row from public.leaderboard where user_id = v_uid;
  return v_row;
end;
$$;

revoke all on function public.submit_leaderboard_score(integer, integer) from public, anon;
grant execute on function public.submit_leaderboard_score(integer, integer) to authenticated;

-- 3) Profiles: server-owned columns cannot be edited directly by clients.
create or replace function public.protect_profile_server_fields()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if current_user not in ('anon', 'authenticated') then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.total_score := 0;
    new.current_streak := 0;
    new.best_streak := 0;
    new.last_streak_date := null;
    return new;
  end if;

  if new.total_score is distinct from old.total_score then
    raise exception 'TOTAL_SCORE_IS_READ_ONLY';
  end if;
  if new.current_streak is distinct from old.current_streak
     or new.best_streak is distinct from old.best_streak
     or new.last_streak_date is distinct from old.last_streak_date then
    raise exception 'STREAK_IS_READ_ONLY';
  end if;

  return new;
end;
$$;

drop trigger if exists protect_profile_server_fields on public.profiles;
create trigger protect_profile_server_fields
  before insert or update on public.profiles
  for each row
  execute function public.protect_profile_server_fields();

notify pgrst, 'reload schema';
```
