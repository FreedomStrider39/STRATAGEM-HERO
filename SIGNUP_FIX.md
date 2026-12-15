# Sign-up fix + multiplayer fairness patch (run once)

## The bug

Every new auth user got a profile with the hardcoded name `HELLDIVER`, but
`profiles.username` is **UNIQUE**. The first account kept `HELLDIVER`; every
later sign-up rolled back with HTTP 500:

```
duplicate key value violates unique constraint "profiles_username_key"
Key (username)=(HELLDIVER) already exists.
```

So only one account could ever register. The block below replaces the
`auth.users` trigger function with one that picks a free default name:
`HELLDIVER` for the first, then `HELLDIVER` + 3 random letters/digits (always
12 characters or fewer). It also makes `mp_leave_match` fair when the player
who already finished leaves first.

## Run this

Supabase (`oblzusunvgzfaoxkxfma`) -> **SQL Editor** -> **New query** -> paste
the whole block -> **Run**.

```sql
-- ============================================================
-- STRATAGEM HERO 2 - SIGN-UP + MULTIPLAYER MAINTENANCE (run once)
-- ============================================================

-- 1) SIGN-UP FIX
-- Replace the profile-creation trigger function on auth.users with one
-- that picks a free username instead of always inserting 'HELLDIVER'.
do $$
declare
  r record;
  v_found boolean := false;
begin
  for r in
    select distinct n.nspname as schema_name, p.proname as func_name
    from pg_trigger t
    join pg_proc p on p.oid = t.tgfoid
    join pg_namespace n on n.oid = p.pronamespace
    where t.tgrelid = 'auth.users'::regclass
      and not t.tgisinternal
      and p.prosrc ilike '%profiles%'
  loop
    v_found := true;
    execute format($f$
      create or replace function %1$I.%2$I()
      returns trigger
      language plpgsql
      security definer
      set search_path = public
      as $body$
      declare
        v_name text := 'HELLDIVER';
        v_chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        v_tries int := 0;
      begin
        while exists (select 1 from public.profiles where username = v_name) loop
          v_tries := v_tries + 1;
          exit when v_tries > 40;
          v_name := 'HELLDIVER'
            || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1)
            || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1)
            || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1);
        end loop;

        if exists (select 1 from public.profiles where username = v_name) then
          v_name := 'HD-' || upper(substr(md5(new.id::text || clock_timestamp()::text || random()::text), 1, 9));
        end if;

        insert into public.profiles (id, username)
        values (new.id, v_name)
        on conflict (id) do nothing;
        return new;
      end;
      $body$;
    $f$, r.schema_name, r.func_name);
  end loop;

  -- No profile trigger found at all? Create the standard one.
  if not v_found then
    execute $f$
      create or replace function public.handle_new_user()
      returns trigger
      language plpgsql
      security definer
      set search_path = public
      as $body$
      declare
        v_name text := 'HELLDIVER';
        v_chars text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        v_tries int := 0;
      begin
        while exists (select 1 from public.profiles where username = v_name) loop
          v_tries := v_tries + 1;
          exit when v_tries > 40;
          v_name := 'HELLDIVER'
            || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1)
            || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1)
            || substr(v_chars, 1 + floor(random() * length(v_chars))::int, 1);
        end loop;

        if exists (select 1 from public.profiles where username = v_name) then
          v_name := 'HD-' || upper(substr(md5(new.id::text || clock_timestamp()::text || random()::text), 1, 9));
        end if;

        insert into public.profiles (id, username)
        values (new.id, v_name)
        on conflict (id) do nothing;
        return new;
      end;
      $body$;
      drop trigger if exists on_auth_user_created on auth.users;
      create trigger on_auth_user_created
        after insert on auth.users
        for each row execute function public.handle_new_user();
    $f$;
  end if;
end $$;

-- 2) MULTIPLAYER FAIRNESS
-- If the player who already finished leaves, do NOT instantly award them
-- the win: keep the duel open so the other player can still beat their
-- locked score. If the unfinished player leaves, the finished player wins.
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
  if v_row.status = 'completed' then
    return v_row;
  end if;

  if v_row.status = 'waiting' and v_uid = v_row.host_id and v_row.opponent_id is null then
    delete from public.matches where id = v_row.id;
    return v_row;
  end if;

  -- Host finished first: if the host steps away, the opponent keeps racing
  -- the host's locked score; if the opponent leaves, the host wins.
  if v_row.host_finished_at is not null and v_row.opponent_finished_at is null then
    if v_uid = v_row.host_id then
      return v_row;
    end if;
    update public.matches
      set status = 'completed',
          completed_at = now(),
          winner_id = v_row.host_id,
          opponent_finished_at = now(),
          updated_at = now()
    where id = p_match_id
    returning * into v_row;
    return v_row;
  end if;

  -- Opponent finished first: mirror image.
  if v_row.opponent_finished_at is not null and v_row.host_finished_at is null then
    if v_uid = v_row.opponent_id then
      return v_row;
    end if;
    update public.matches
      set status = 'completed',
          completed_at = now(),
          winner_id = v_row.opponent_id,
          host_finished_at = now(),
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
        host_finished_at = case when v_uid = v_row.host_id then coalesce(host_finished_at, now()) else host_finished_at end,
        opponent_finished_at = case when v_uid = v_row.opponent_id then coalesce(opponent_finished_at, now()) else opponent_finished_at end
  where id = p_match_id
  returning * into v_row;

  return v_row;
end;
$$;

notify pgrst, 'reload schema';
```

After running it, sign-up works for any number of new accounts — each starts
as `HELLDIVER` (first one) or `HELLDIVER` + 3 characters, and can be renamed in
**Profile**.
