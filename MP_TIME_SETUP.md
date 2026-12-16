# Opponent timer bar — database setup

Run this once in **Supabase → SQL Editor** so each player can report their
remaining round timer to the other player's Opponent POV box.

- Adds `matches.host_time_left` and `matches.opponent_time_left` (seconds, 0–45).
- Adds `mp_update_time(p_match_id, p_time_left)` — a tiny security-definer RPC
  that only updates the caller's own time column while the duel is `playing`.
- The client only calls it when the columns/function exist; before this patch is
  applied the opponent timer bar is simply hidden (no errors).

```sql
alter table public.matches
  add column if not exists host_time_left numeric(6,2) not null default 45,
  add column if not exists opponent_time_left numeric(6,2) not null default 45;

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

revoke all on function public.mp_update_time(uuid, numeric) from public, anon;
grant execute on function public.mp_update_time(uuid, numeric) to authenticated;

notify pgrst, 'reload schema';
```
