# Multiplayer — score decides the duel (SQL patch)

Run this once in **Supabase → SQL Editor** to make multiplayer duels fair:

- When a player runs out of time their run ends and their **score is locked** —
  they no longer lose instantly.
- The other player keeps playing:
  - If they are already ahead on points they win immediately.
  - If they are behind they must **pass the locked score** before their own
    timer runs out; passing it wins the duel on the spot.
  - If they time out short of it, the locked-score player wins.
- If both runs end, the **higher score wins** (equal scores = draw).
- Leaving/forfeiting mid-duel still counts as a forfeit.

```sql
-- High-frequency progress ping. Unchanged behaviour, plus: if the opponent
-- already locked in a lower score and I just passed it, I win immediately.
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

-- A player's timer hit zero: lock their score, then either finish the duel
-- (if the opponent already finished or is already ahead) or let the opponent
-- keep playing to chase the locked score.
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

  -- Lock the caller's run in. Their score can never go down afterwards.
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

  -- Both runs are over: the higher score wins, equal scores are a draw.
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

  -- Opponent is still playing. If they are already ahead of my locked score
  -- they are guaranteed a higher final score, so they win right now.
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

revoke all on function public.mp_update_progress(uuid, int, int, int, int) from public, anon;
grant execute on function public.mp_update_progress(uuid, int, int, int, int) to authenticated;
revoke all on function public.mp_lose_duel(uuid, int, int, int) from public, anon;
grant execute on function public.mp_lose_duel(uuid, int, int, int) to authenticated;

notify pgrst, 'reload schema';
```
