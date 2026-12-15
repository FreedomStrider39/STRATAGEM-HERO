# Rematch handshake (run once)

Lets both players confirm a rematch from the result screen:

- **Play Again** no longer leaves the room. It sends a rematch request and
  waits: `Waiting for <opponent>...` with a **Cancel Request** button.
- The opponent sees `<name> wants a rematch` on their result screen; when they
  also press **Play Again**, the **same room** restarts with a fresh seed and
  both players get a new `3-2-1` countdown.
- If the opponent leaves the room instead (**Main Menu**, closing the tab, or
  backing out) while you are waiting, you are sent back to the multiplayer
  menu with **"Opponent has left the room."**
- A finished player who leaves before the opponent finishes racing their
  locked score no longer breaks anything: the racer still finishes, sees
  "Opponent has left the room" on the result card, and gets **Back To Lobby**
  instead of a rematch that can never be answered.

## Run this

Supabase (`oblzusunvgzfaoxkxfma`) -> **SQL Editor** -> **New query** -> paste
the whole block -> **Run**. It is safe to run more than once.

```sql
-- ============================================================
-- STRATAGEM HERO 2 — REMATCH HANDSHAKE (run once)
-- ============================================================

-- 1) New columns: rematch votes per player + who left the result room.
alter table public.matches
  add column if not exists host_rematch boolean not null default false,
  add column if not exists opponent_rematch boolean not null default false,
  add column if not exists closed_by uuid references auth.users(id) on delete set null,
  add column if not exists closed_at timestamptz;

-- 2) Request / accept / cancel a rematch on a finished duel.
--    Each player sets their own flag. The moment both flags are true, the
--    SAME room resets for a brand-new round: fresh seed, scores 0, status
--    'playing'. A single UPDATE per call, so Realtime emits one clean row.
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
          updated_at = now()
    where id = p_match_id
    returning * into v_row;
  else
    update public.matches
      set host_rematch = v_host,
          opponent_rematch = v_opp,
          updated_at = now()
    where id = p_match_id
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

-- 3) Leave / cancel / forfeit — now also marks the finished room as left
--    (closed_by / closed_at) so a waiting opponent gets "Opponent has left
--    the room" and a rematch cannot start in an empty room.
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
            updated_at = now()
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
            updated_at = now()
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
          updated_at = now()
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
            updated_at = now()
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
          updated_at = now()
    where id = p_match_id
    returning * into v_row;
    return v_row;
  end if;

  -- Neither finished: leaving forfeits the duel to the other player.
  v_other := case when v_uid = v_row.host_id then v_row.opponent_id else v_row.host_id end;

  update public.matches
    set status = 'completed',
        completed_at = now(),
        updated_at = now(),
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

-- 4) Grants for the new function + reload PostgREST's schema cache.
revoke all on function public.mp_request_rematch(uuid, boolean) from public, anon;
grant execute on function public.mp_request_rematch(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
```
