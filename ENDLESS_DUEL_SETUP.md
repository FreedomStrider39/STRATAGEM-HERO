# Endless duels — database setup

Run this once in **Supabase → SQL Editor** after the multiplayer SQL. It adds
the RPC used when a duelist runs out of time: the first player to lose a round
loses the whole duel immediately.

```sql
-- Report a round loss. The caller is the loser; the other player wins at once.
-- Both finished timestamps are set so the result card never says "forfeited".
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
  v_winner uuid;
begin
  if v_uid is null then raise exception 'SIGN_IN_REQUIRED'; end if;

  select * into v_row from public.matches where id = p_match_id for update;
  if not found then raise exception 'MATCH_NOT_FOUND'; end if;
  if v_uid <> v_row.host_id and v_uid is distinct from v_row.opponent_id then
    raise exception 'NOT_A_PARTICIPANT';
  end if;

  -- Already resolved, not started, or no opponent: nothing to do.
  if v_row.status <> 'playing'
     or v_row.started_at is null
     or v_row.opponent_id is null then
    return v_row;
  end if;

  v_winner := case
    when v_uid = v_row.host_id then v_row.opponent_id
    else v_row.host_id
  end;

  if v_uid = v_row.host_id then
    update public.matches
      set host_score = greatest(0, coalesce(p_score, 0)),
          host_mistakes = greatest(0, coalesce(p_mistakes, 0)),
          host_queue_index = greatest(0, coalesce(p_queue_index, 0)),
          host_input_index = 0,
          host_finished_at = now(),
          opponent_finished_at = now(),
          status = 'completed',
          completed_at = now(),
          winner_id = v_winner,
          updated_at = now()
    where id = p_match_id
    returning * into v_row;
  else
    update public.matches
      set opponent_score = greatest(0, coalesce(p_score, 0)),
          opponent_mistakes = greatest(0, coalesce(p_mistakes, 0)),
          opponent_queue_index = greatest(0, coalesce(p_queue_index, 0)),
          opponent_input_index = 0,
          opponent_finished_at = now(),
          host_finished_at = now(),
          status = 'completed',
          completed_at = now(),
          winner_id = v_winner,
          updated_at = now()
    where id = p_match_id
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

revoke all on function public.mp_lose_duel(uuid, int, int, int) from public, anon;
grant execute on function public.mp_lose_duel(uuid, int, int, int) to authenticated;

notify pgrst, 'reload schema';
```

After running it, finish a duel by letting the timer hit zero: the other player
wins immediately, and both see the normal Victory/Defeat result screen.
