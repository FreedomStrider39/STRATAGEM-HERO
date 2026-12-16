# Multiplayer leaderboard — database setup

Run this once in **Supabase → SQL Editor**. It adds a read-only RPC that
aggregates finished multiplayer duels from `public.matches` into a win/loss
leaderboard.

- Only real duels count (`status = 'completed'`, `started_at` set, an opponent
  present); cancelled lobby rooms are ignored.
- Forfeits count as a win for the player who stayed and a loss for the leaver.
- Global and Friends boards both use this one function: the Friends board simply
  passes the player's own id + their accepted friends' ids.

```sql
create or replace function public.mp_leaderboard(
  p_user_ids uuid[] default null,
  p_limit integer default 50
)
returns table (
  user_id uuid,
  username text,
  duels integer,
  wins integer,
  losses integer,
  draws integer,
  points_for bigint,
  points_against bigint,
  best_score integer,
  last_duel timestamptz
)
language sql
security definer
set search_path = public
stable
as $$
  with participants as (
    select host_id as user_id, winner_id,
           host_score as score_for, opponent_score as score_against, completed_at
    from public.matches
    where status = 'completed' and started_at is not null and opponent_id is not null
    union all
    select opponent_id as user_id, winner_id,
           opponent_score as score_for, host_score as score_against, completed_at
    from public.matches
    where status = 'completed' and started_at is not null and opponent_id is not null
  ),
  agg as (
    select
      p.user_id,
      count(*)::integer as duels,
      count(*) filter (where p.winner_id = p.user_id)::integer as wins,
      count(*) filter (where p.winner_id is not null and p.winner_id <> p.user_id)::integer as losses,
      count(*) filter (where p.winner_id is null)::integer as draws,
      coalesce(sum(p.score_for), 0)::bigint as points_for,
      coalesce(sum(p.score_against), 0)::bigint as points_against,
      coalesce(max(p.score_for), 0)::integer as best_score,
      max(p.completed_at) as last_duel
    from participants p
    where p_user_ids is null or p.user_id = any(p_user_ids)
    group by p.user_id
  )
  select
    a.user_id,
    coalesce(pr.username, 'HELLDIVER') as username,
    a.duels,
    a.wins,
    a.losses,
    a.draws,
    a.points_for,
    a.points_against,
    a.best_score,
    a.last_duel
  from agg a
  left join public.profiles pr on pr.id = a.user_id
  order by
    a.wins desc,
    (a.wins::numeric / nullif(a.duels, 0)) desc nulls last,
    a.points_for desc,
    a.losses asc,
    a.user_id
  limit greatest(1, least(coalesce(p_limit, 50), 100));
$$;

revoke all on function public.mp_leaderboard(uuid[], integer) from public;
grant execute on function public.mp_leaderboard(uuid[], integer) to anon, authenticated;

notify pgrst, 'reload schema';
```

After running it, open **Stats** and switch the board to **Multiplayer**:
- **Global** lists every Helldiver with a finished duel.
- **Friends** lists you + your accepted friends only.

Ranking order: wins → win rate → total duel points → fewest losses.
