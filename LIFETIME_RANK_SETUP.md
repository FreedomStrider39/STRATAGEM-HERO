# Lifetime score ranks + leaderboard protection — database setup

Run this **once** in **Supabase → SQL Editor**. It makes two related changes:

1. **Lifetime ranks** — rank is based on the total score of every finished
   Normal-mode run (`profiles.total_score`), not on a single high score.
2. **Anti-cheat** — clients can no longer write to `leaderboard` directly, and
   direct edits of `profiles.total_score` / streak fields are blocked. Scores
   are submitted through a server function that only touches the caller's own
   row, only raises the score, and rejects absurd values.

```sql
-- ============================================================
-- 1. LIFETIME RANKS
-- ============================================================

-- 1a) Lifetime career score on profiles
alter table public.profiles
  add column if not exists total_score bigint not null default 0;

-- 1b) Backfill: credit existing players with their best run once.
update public.profiles p
set total_score = greatest(
  coalesce(p.total_score, 0),
  coalesce((select l.score from public.leaderboard l where l.user_id = p.id), 0)
);

-- 1c) Add a finished run's score to the caller's lifetime total atomically.
create or replace function public.record_run_score(p_score bigint)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_add bigint;
  v_total bigint;
begin
  if v_uid is null then raise exception 'SIGN_IN_REQUIRED'; end if;

  v_add := least(greatest(coalesce(p_score, 0), 0), 1000000);

  update public.profiles
    set total_score = coalesce(total_score, 0) + v_add
  where id = v_uid
  returning total_score into v_total;

  if v_total is null then
    raise exception 'PROFILE_NOT_FOUND';
  end if;

  return v_total;
end;
$$;

revoke all on function public.record_run_score(bigint) from public, anon;
grant execute on function public.record_run_score(bigint) to authenticated;

-- ============================================================
-- 2. LEADERBOARD ANTI-CHEAT
-- ============================================================

-- 2a) Leaderboard is read-only for clients: keep public SELECT, remove every
--     INSERT / UPDATE / DELETE / ALL policy (whatever its name), and revoke
--     the write privileges.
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

-- 2b) The only way to submit a score: a security-definer function that
--     - uses auth.uid() (cannot target another player's row),
--     - only raises the stored score (never lowers/reset it),
--     - rejects negative / implausibly high scores and clamps the round.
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

-- 2c) Profiles: server-owned columns cannot be edited directly by clients
--     (normal profile edits still work). Inside security-definer functions
--     current_user is the function owner, so those RPCs keep working; direct
--     PostgREST writes run as anon/authenticated and are blocked.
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

After running it:

- Finish a Normal run: the main-menu rank, results-screen rank bar and profile
  badge move with the added career points, and **Career score** appears in the
  profile stat grid.
- The leaderboard (`/stats`) stays ordered by **high score**; rank badges
  reflect **career points** (`CAREER 123,456` shown under max round).
- Guests (signed out) accumulate a local career total so ranks still work
  without an account. Multiplayer duels do not add to career score.
- Trying to PATCH `leaderboard` or `profiles.total_score` directly with the
  public API key now fails; only the RPCs above can change them.
