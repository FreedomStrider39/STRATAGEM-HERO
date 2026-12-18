# Multiplayer Setup (Supabase)

Live 1v1 duels need one SQL script. It creates the `matches` table, locks it
down with Row Level Security (players can only read their own match; every
change goes through a security-definer function), and enables Supabase
Realtime on the table.

## Steps

1. Open your Supabase project (`oblzusunvgzfaoxkxfma`) → **SQL Editor** → **New query**.
2. Paste everything in the block below and click **Run**.
3. That's it — no other dashboard settings are required (the script adds the
   table to the `supabase_realtime` publication itself).

> Both players need a free account and must be signed in on the game site.
> One player creates a duel and shares the 6-character code; the other joins
> with that code.

```sql
-- ============================================================
-- STRATAGEM HERO 2 — MULTIPLAYER (run once)
-- ============================================================

-- 1. Table: one row per duel, shared live by both players
create table if not exists public.matches (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  host_id uuid not null references auth.users(id) on delete cascade,
  opponent_id uuid references auth.users(id) on delete set null,
  host_name text not null default 'HELLDIVER',
  opponent_name text,
  seed bigint not null,
  status text not null default 'waiting'
    check (status in ('waiting', 'lobby', 'playing', 'completed')),
  host_ready boolean not null default false,
  opponent_ready boolean not null default false,
  host_score int not null default 0,
  opponent_score int not null default 0,
  host_queue_index int not null default 0,
  opponent_queue_index int not null default 0,
  host_input_index int not null default 0,
  opponent_input_index int not null default 0,
  host_mistakes int not null default 0,
  opponent_mistakes int not null default 0,
  host_finished_at timestamptz,
  opponent_finished_at timestamptz,
  winner_id uuid references auth.users(id) on delete set null,
  host_rematch boolean not null default false,
  opponent_rematch boolean not null default false,
  closed_by uuid references auth.users(id) on delete set null,
  closed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  completed_at timestamptz
);

create index if not exists matches_host_id_idx on public.matches (host_id);
create index if not exists matches_opponent_id_idx on public.matches (opponent_id);

-- Remaining round timer (seconds) last reported by each player, for the
-- opponent POV timer bar. Safe to re-run on an existing table.
alter table public.matches
  add column if not exists host_time_left numeric(6,2) not null default 45,
  add column if not exists opponent_time_left numeric(6,2) not null default 45;

-- 2. Row-level security: players can only read the match they are in.
--    All writes happen through the functions below.
alter table public.matches enable row level security;

drop policy if exists "matches_select_participants" on public.matches;
create policy "matches_select_participants"
  on public.matches for select
  to authenticated
  using (auth.uid() = host_id or auth.uid() = opponent_id);

revoke all on public.matches from anon;
revoke insert, update, delete on public.matches from authenticated;
grant select on public.matches to authenticated;

-- 3. Create a duel room. Returns the new match row.
create or replace function public.mp_create_match(p_seed bigint, p_name text default 'HELLDIVER')
returns public.matches
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code text;
  v_name text;
  v_row public.matches;
  v_chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  v_i int;
begin
  if v_uid is null then
    raise exception 'SIGN_IN_REQUIRED';
  end if;

  v_name := upper(left(coalesce(nullif(btrim(p_name), ''), 'HELLDIVER'), 16));

  -- Keep the seed a 32-bit unsigned integer so both clients can reproduce it.
  p_seed := ((p_seed % 4294967296) + 4294967296) % 4294967296;

  loop
    v_code := '';
    for v_i in 1..6 loop
      v_code := v_code || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1);
    end loop;
    exit when not exists (select 1 from public.matches where code = v_code);
  end loop;

  insert into public.matches (code, host_id, host_name, seed, status)
  values (v_code, v_uid, v_name, p_seed, 'waiting')
  returning * into v_row;

  return v_row;
end;
$$;

-- 4. Join an open room by its 6-character code.
create or replace function public.mp_join_match(p_code text, p_name text default 'HELLDIVER')
returns public.matches
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_code text := upper(btrim(coalesce(p_code, '')));
  v_name text;
  v_row public.matches;
begin
  if v_uid is null then
    raise exception 'SIGN_IN_REQUIRED';
  end if;

  select * into v_row from public.matches where code = v_code for update;
  if not found then
    raise exception 'MATCH_NOT_FOUND';
  end if;
  if v_row.host_id = v_uid then
    raise exception 'CANNOT_JOIN_OWN_MATCH';
  end if;
  -- The same opponent re-entering the code gets back into their room.
  if v_row.opponent_id = v_uid then
    return v_row;
  end if;
  if v_row.status <> 'waiting' or v_row.opponent_id is not null then
    raise exception 'MATCH_NOT_OPEN';
  end if;

  v_name := upper(left(coalesce(nullif(btrim(p_name), ''), 'HELLDIVER'), 16));

  update public.matches
    set opponent_id = v_uid,
        opponent_name = v_name,
        status = 'lobby',
        updated_at = clock_timestamp()
  where id = v_row.id
  returning * into v_row;

  return v_row;
end;
$$;

-- 5. Toggle ready. When both players are ready the duel starts.
create or replace function public.mp_set_ready(p_match_id uuid, p_ready boolean)
returns public.matches
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.matches;
begin
  if v_uid is null then
    raise exception 'SIGN_IN_REQUIRED';
  end if;

  select * into v_row from public.matches where id = p_match_id for update;
  if not found then
    raise exception 'MATCH_NOT_FOUND';
  end if;
  if v_uid <> v_row.host_id and v_uid is distinct from v_row.opponent_id then
    raise exception 'NOT_A_PARTICIPANT';
  end if;
  if v_row.status <> 'lobby' then
    return v_row;
  end if;

  if v_uid = v_row.host_id then
    update public.matches
      set host_ready = coalesce(p_ready, false), updated_at = clock_timestamp()
    where id = p_match_id
    returning * into v_row;
  else
    update public.matches
      set opponent_ready = coalesce(p_ready, false), updated_at = clock_timestamp()
    where id = p_match_id
    returning * into v_row;
  end if;

  if v_row.host_ready and v_row.opponent_ready then
    update public.matches
      set status = 'playing', started_at = now(), updated_at = clock_timestamp()
    where id = p_match_id
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

-- 6. High-frequency progress ping (called after each arrow / score change).
--    Score-decided duel: if the opponent already locked in a lower score and I
--    just passed it, I win immediately. (clock_timestamp(), not now(): now()
--    is the transaction start time, so two overlapping writes could commit out
--    of timestamp order and the newer row would be dropped as stale.)
create or replace function public.mp_update_progress(
  p_match_id uuid,
  p_score int,
  p_queue_index int,
  p_input_index int,
  p_mistakes int
) returns public.matches
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.matches;
begin
  if v_uid is null then raise exception 'SIGN_IN_REQUIRED'; end if;

  select * into v_row from public.matches where id = p_match_id for update;
  if not found then raise exception 'MATCH_NOT_FOUND'; end if;
  if v_uid <> v_row.host_id and v_uid is distinct from v_row.opponent_id then
    raise exception 'NOT_A_PARTICIPANT';
  end if;
  if v_row.status <> 'playing' then return v_row; end if;

  p_score := greatest(0, coalesce(p_score, 0));
  p_queue_index := greatest(0, coalesce(p_queue_index, 0));
  p_input_index := greatest(0, coalesce(p_input_index, 0));
  p_mistakes := greatest(0, coalesce(p_mistakes, 0));

  if v_uid = v_row.host_id and v_row.host_finished_at is null then
    update public.matches
      set host_score = p_score,
          host_queue_index = p_queue_index,
          host_input_index = p_input_index,
          host_mistakes = p_mistakes,
          updated_at = clock_timestamp()
    where id = p_match_id
    returning * into v_row;

    if v_row.opponent_finished_at is not null
       and v_row.opponent_id is not null
       and v_row.host_score > v_row.opponent_score then
      update public.matches
        set status = 'completed',
            completed_at = now(),
            winner_id = v_row.host_id,
            host_finished_at = now(),
            updated_at = clock_timestamp()
      where id = p_match_id
      returning * into v_row;
    end if;
  elsif v_uid = v_row.opponent_id and v_row.opponent_finished_at is null then
    update public.matches
      set opponent_score = p_score,
          opponent_queue_index = p_queue_index,
          opponent_input_index = p_input_index,
          opponent_mistakes = p_mistakes,
          updated_at = clock_timestamp()
    where id = p_match_id
    returning * into v_row;

    if v_row.host_finished_at is not null
       and v_row.opponent_score > v_row.host_score then
      update public.matches
        set status = 'completed',
            completed_at = now(),
            winner_id = v_row.opponent_id,
            opponent_finished_at = now(),
            updated_at = clock_timestamp()
      where id = p_match_id
      returning * into v_row;
    end if;
  end if;

  return v_row;
end;
$$;

-- 6b. Timer heartbeat: each player reports their remaining round time so the
--     opponent's POV box can show it. Only touches the caller's own column.
create or replace function public.mp_update_time(
  p_match_id uuid,
  p_time_left numeric
) returns public.matches
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.matches;
  v_time numeric;
begin
  if v_uid is null then raise exception 'SIGN_IN_REQUIRED'; end if;

  select * into v_row from public.matches where id = p_match_id for update;
  if not found then raise exception 'MATCH_NOT_FOUND'; end if;
  if v_uid <> v_row.host_id and v_uid is distinct from v_row.opponent_id then
    raise exception 'NOT_A_PARTICIPANT';
  end if;
  if v_row.status <> 'playing' then return v_row; end if;

  v_time := round(greatest(0, least(45, coalesce(p_time_left, 0))), 2);

  if v_uid = v_row.host_id and v_row.host_finished_at is null then
    update public.matches
      set host_time_left = v_time,
          updated_at = clock_timestamp()
    where id = p_match_id
    returning * into v_row;
  elsif v_uid = v_row.opponent_id and v_row.opponent_finished_at is null then
    update public.matches
      set opponent_time_left = v_time,
          updated_at = clock_timestamp()
    where id = p_match_id
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

-- 7. Lock in a finished run. When both players are done the winner is decided:
--    higher score wins; a score tie goes to whoever finished first.
create or replace function public.mp_finish_run(
  p_match_id uuid,
  p_score int,
  p_mistakes int,
  p_total int
) returns public.matches
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.matches;
begin
  if v_uid is null then raise exception 'SIGN_IN_REQUIRED'; end if;

  select * into v_row from public.matches where id = p_match_id for update;
  if not found then raise exception 'MATCH_NOT_FOUND'; end if;
  if v_uid <> v_row.host_id and v_uid is distinct from v_row.opponent_id then
    raise exception 'NOT_A_PARTICIPANT';
  end if;
  if v_row.status <> 'playing' then
    return v_row;
  end if;

  if v_uid = v_row.host_id and v_row.host_finished_at is null then
    update public.matches
      set host_score = greatest(0, coalesce(p_score, 0)),
          host_mistakes = greatest(0, coalesce(p_mistakes, 0)),
          host_queue_index = greatest(0, coalesce(p_total, 0)),
          host_input_index = 0,
          host_finished_at = now(),
          updated_at = clock_timestamp()
    where id = p_match_id
    returning * into v_row;
  elsif v_uid = v_row.opponent_id and v_row.opponent_finished_at is null then
    update public.matches
      set opponent_score = greatest(0, coalesce(p_score, 0)),
          opponent_mistakes = greatest(0, coalesce(p_mistakes, 0)),
          opponent_queue_index = greatest(0, coalesce(p_total, 0)),
          opponent_input_index = 0,
          opponent_finished_at = now(),
          updated_at = clock_timestamp()
    where id = p_match_id
    returning * into v_row;
  end if;

  if v_row.host_finished_at is not null and v_row.opponent_finished_at is not null then
    update public.matches
      set status = 'completed',
          completed_at = now(),
          updated_at = clock_timestamp(),
          winner_id = case
            when v_row.host_score > v_row.opponent_score then v_row.host_id
            when v_row.opponent_score > v_row.host_score then v_row.opponent_id
            when v_row.host_finished_at < v_row.opponent_finished_at then v_row.host_id
            when v_row.opponent_finished_at < v_row.host_finished_at then v_row.opponent_id
            else null
          end
    where id = p_match_id
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

-- 7b. Score-decided duels: report that my timer ran out. My score is locked;
--     if the opponent already finished or is already ahead I win/lose right
--     away, otherwise the opponent keeps playing to chase my locked score.
--     When both runs end, the higher score wins (equal scores = draw).
create or replace function public.mp_lose_duel(
  p_match_id uuid,
  p_score int,
  p_mistakes int,
  p_queue_index int
) returns public.matches
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.matches;
  v_is_host boolean;
  v_my_score int := greatest(0, coalesce(p_score, 0));
  v_winner uuid;
begin
  if v_uid is null then raise exception 'SIGN_IN_REQUIRED'; end if;

  select * into v_row from public.matches where id = p_match_id for update;
  if not found then raise exception 'MATCH_NOT_FOUND'; end if;
  if v_uid <> v_row.host_id and v_uid is distinct from v_row.opponent_id then
    raise exception 'NOT_A_PARTICIPANT';
  end if;

  if v_row.status <> 'playing'
     or v_row.started_at is null
     or v_row.opponent_id is null then
    return v_row;
  end if;

  v_is_host := v_uid = v_row.host_id;

  if v_is_host then
    update public.matches
      set host_score = greatest(host_score, v_my_score),
          host_mistakes = greatest(0, coalesce(p_mistakes, 0)),
          host_queue_index = greatest(host_queue_index, greatest(0, coalesce(p_queue_index, 0))),
          host_input_index = 0,
          host_finished_at = coalesce(host_finished_at, clock_timestamp()),
          updated_at = clock_timestamp()
    where id = p_match_id
    returning * into v_row;
  else
    update public.matches
      set opponent_score = greatest(opponent_score, v_my_score),
          opponent_mistakes = greatest(0, coalesce(p_mistakes, 0)),
          opponent_queue_index = greatest(opponent_queue_index, greatest(0, coalesce(p_queue_index, 0))),
          opponent_input_index = 0,
          opponent_finished_at = coalesce(opponent_finished_at, clock_timestamp()),
          updated_at = clock_timestamp()
    where id = p_match_id
    returning * into v_row;
  end if;

  -- Both runs over: higher score wins, equal scores are a draw.
  if v_row.host_finished_at is not null and v_row.opponent_finished_at is not null then
    v_winner := case
      when v_row.host_score > v_row.opponent_score then v_row.host_id
      when v_row.opponent_score > v_row.host_score then v_row.opponent_id
      else null
    end;
    update public.matches
      set status = 'completed',
          completed_at = now(),
          winner_id = v_winner,
          updated_at = clock_timestamp()
    where id = p_match_id
    returning * into v_row;
    return v_row;
  end if;

  -- Opponent still playing: if they are already ahead of my locked score they
  -- are guaranteed a higher final score, so the duel ends right now.
  if v_is_host then
    if v_row.opponent_score > v_row.host_score then
      update public.matches
        set status = 'completed',
            completed_at = now(),
            winner_id = v_row.opponent_id,
            opponent_finished_at = coalesce(opponent_finished_at, clock_timestamp()),
            updated_at = clock_timestamp()
      where id = p_match_id
      returning * into v_row;
    end if;
  else
    if v_row.host_score > v_row.opponent_score then
      update public.matches
        set status = 'completed',
            completed_at = now(),
            winner_id = v_row.host_id,
            host_finished_at = coalesce(host_finished_at, clock_timestamp()),
            updated_at = clock_timestamp()
      where id = p_match_id
      returning * into v_row;
    end if;
  end if;

  return v_row;
end;
$$;

-- 8. Leave / cancel / forfeit.
--    - Host cancelling an empty waiting room deletes it.
--    - Leaving a lobby or a duel in progress forfeits (opponent wins).
--    - If a run is already locked in, the finished player stepping away does
--      not end the duel: the other player keeps racing the locked score.
--    - If the unfinished player leaves, the finished player wins.
--    - Leaving the result room (or the run-complete screen) marks the room
--      as left (closed_by / closed_at) and clears any rematch request, so a
--      waiting opponent is told "Opponent has left the room".
create or replace function public.mp_leave_match(p_match_id uuid)
returns public.matches
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.matches;
  v_other uuid;
begin
  if v_uid is null then raise exception 'SIGN_IN_REQUIRED'; end if;

  select * into v_row from public.matches where id = p_match_id for update;
  if not found then raise exception 'MATCH_NOT_FOUND'; end if;
  if v_uid <> v_row.host_id and v_uid is distinct from v_row.opponent_id then
    raise exception 'NOT_A_PARTICIPANT';
  end if;

  -- Finished duel, still on the result screen: mark the room as left and
  -- cancel any pending rematch request. Idempotent.
  if v_row.status = 'completed' then
    if v_row.started_at is not null and v_row.closed_at is null then
      update public.matches
        set closed_by = v_uid,
            closed_at = now(),
            host_rematch = false,
            opponent_rematch = false,
            updated_at = clock_timestamp()
      where id = p_match_id
      returning * into v_row;
    end if;
    return v_row;
  end if;

  if v_row.status = 'waiting' and v_uid = v_row.host_id and v_row.opponent_id is null then
    delete from public.matches where id = v_row.id;
    return v_row;
  end if;

  -- Host finished first: if the host steps away, the opponent keeps racing
  -- the host's locked score (the room is just marked as left, so no rematch);
  -- if the opponent leaves, the host wins.
  if v_row.host_finished_at is not null and v_row.opponent_finished_at is null then
    if v_uid = v_row.host_id then
      update public.matches
        set closed_by = coalesce(closed_by, v_uid),
            closed_at = coalesce(closed_at, now()),
            updated_at = clock_timestamp()
      where id = p_match_id
      returning * into v_row;
      return v_row;
    end if;
    update public.matches
      set status = 'completed',
          completed_at = now(),
          winner_id = v_row.host_id,
          opponent_finished_at = now(),
          closed_by = v_uid,
          closed_at = now(),
          updated_at = clock_timestamp()
    where id = p_match_id
    returning * into v_row;
    return v_row;
  end if;

  -- Opponent finished first: mirror image.
  if v_row.opponent_finished_at is not null and v_row.host_finished_at is null then
    if v_uid = v_row.opponent_id then
      update public.matches
        set closed_by = coalesce(closed_by, v_uid),
            closed_at = coalesce(closed_at, now()),
            updated_at = clock_timestamp()
      where id = p_match_id
      returning * into v_row;
      return v_row;
    end if;
    update public.matches
      set status = 'completed',
          completed_at = now(),
          winner_id = v_row.opponent_id,
          host_finished_at = now(),
          closed_by = v_uid,
          closed_at = now(),
          updated_at = clock_timestamp()
    where id = p_match_id
    returning * into v_row;
    return v_row;
  end if;

  -- Neither finished: leaving forfeits the duel to the other player.
  v_other := case when v_uid = v_row.host_id then v_row.opponent_id else v_row.host_id end;

  update public.matches
    set status = 'completed',
        completed_at = now(),
        updated_at = clock_timestamp(),
        winner_id = v_other,
        closed_by = v_uid,
        closed_at = now(),
        host_finished_at = case when v_uid = v_row.host_id then coalesce(host_finished_at, now()) else host_finished_at end,
        opponent_finished_at = case when v_uid = v_row.opponent_id then coalesce(opponent_finished_at, now()) else opponent_finished_at end
  where id = p_match_id
  returning * into v_row;

  return v_row;
end;
$$;

-- 8b. Rematch handshake on a finished duel. Each player sets their own
--     flag; when both accept, the SAME room restarts with a fresh seed and
--     status 'playing'. One UPDATE per call so Realtime emits one row.
create or replace function public.mp_request_rematch(p_match_id uuid, p_want boolean default true)
returns public.matches
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.matches;
  v_host boolean;
  v_opp boolean;
begin
  if v_uid is null then raise exception 'SIGN_IN_REQUIRED'; end if;

  select * into v_row from public.matches where id = p_match_id for update;
  if not found then raise exception 'MATCH_NOT_FOUND'; end if;
  if v_uid <> v_row.host_id and v_uid is distinct from v_row.opponent_id then
    raise exception 'NOT_A_PARTICIPANT';
  end if;

  -- Only a finished duel that is still open for a rematch can be answered.
  if v_row.status <> 'completed' or v_row.started_at is null
     or v_row.closed_at is not null or v_row.opponent_id is null then
    return v_row;
  end if;

  v_host := v_row.host_rematch;
  v_opp := v_row.opponent_rematch;
  if v_uid = v_row.host_id then
    v_host := coalesce(p_want, false);
  else
    v_opp := coalesce(p_want, false);
  end if;

  if v_host and v_opp then
    update public.matches
      set seed = floor(random() * 4294967296)::bigint,
          status = 'playing',
          started_at = now(),
          completed_at = null,
          winner_id = null,
          closed_by = null,
          closed_at = null,
          host_ready = false,
          opponent_ready = false,
          host_rematch = false,
          opponent_rematch = false,
          host_score = 0,
          opponent_score = 0,
          host_queue_index = 0,
          opponent_queue_index = 0,
          host_input_index = 0,
          opponent_input_index = 0,
          host_mistakes = 0,
          opponent_mistakes = 0,
          host_finished_at = null,
          opponent_finished_at = null,
          updated_at = clock_timestamp()
    where id = p_match_id
    returning * into v_row;
  else
    update public.matches
      set host_rematch = v_host,
          opponent_rematch = v_opp,
          updated_at = clock_timestamp()
    where id = p_match_id
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

-- 9. Only signed-in players may call the functions.
revoke all on function public.mp_create_match(bigint, text) from public, anon;
revoke all on function public.mp_join_match(text, text) from public, anon;
revoke all on function public.mp_set_ready(uuid, boolean) from public, anon;
revoke all on function public.mp_update_progress(uuid, int, int, int, int) from public, anon;
revoke all on function public.mp_update_time(uuid, numeric) from public, anon;
revoke all on function public.mp_finish_run(uuid, int, int, int) from public, anon;
revoke all on function public.mp_lose_duel(uuid, int, int, int) from public, anon;
revoke all on function public.mp_leave_match(uuid) from public, anon;
revoke all on function public.mp_request_rematch(uuid, boolean) from public, anon;

grant execute on function public.mp_create_match(bigint, text) to authenticated;
grant execute on function public.mp_join_match(text, text) to authenticated;
grant execute on function public.mp_set_ready(uuid, boolean) to authenticated;
grant execute on function public.mp_update_progress(uuid, int, int, int, int) to authenticated;
grant execute on function public.mp_update_time(uuid, numeric) to authenticated;
grant execute on function public.mp_finish_run(uuid, int, int, int) to authenticated;
grant execute on function public.mp_lose_duel(uuid, int, int, int) to authenticated;
grant execute on function public.mp_leave_match(uuid) to authenticated;
grant execute on function public.mp_request_rematch(uuid, boolean) to authenticated;

-- 10. Live updates through Supabase Realtime.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'matches'
  ) then
    alter publication supabase_realtime add table public.matches;
  end if;
end $$;

notify pgrst, 'reload schema';
```
