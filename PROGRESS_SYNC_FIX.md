# Multiplayer progress sync fix — database patch

Run this once in **Supabase → SQL Editor**. It replaces `mp_update_progress`
so `updated_at` uses `clock_timestamp()` (the moment the row is actually
updated) instead of `now()` (the transaction start time).

**Why:** two players push progress at the same time. With `now()`, an update
that commits *later* can carry an *earlier* timestamp, so clients reject it as
a stale row and the opponent's progress bar appears frozen. `clock_timestamp()`
is always in commit order because the row lock serialises the updates.

```sql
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
  elsif v_uid = v_row.opponent_id and v_row.opponent_finished_at is null then
    update public.matches
      set opponent_score = p_score,
          opponent_queue_index = p_queue_index,
          opponent_input_index = p_input_index,
          opponent_mistakes = p_mistakes,
          updated_at = clock_timestamp()
    where id = p_match_id
    returning * into v_row;
  end if;

  return v_row;
end;
$$;

revoke all on function public.mp_update_progress(uuid, int, int, int, int) from public, anon;
grant execute on function public.mp_update_progress(uuid, int, int, int, int) to authenticated;

notify pgrst, 'reload schema';
```
