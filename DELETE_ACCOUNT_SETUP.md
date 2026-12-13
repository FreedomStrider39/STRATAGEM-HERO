# Self-serve account deletion — database setup

The app's "Delete account" button calls `delete_my_account()`. A normal client
key cannot remove an auth user, so this function runs with definer rights and
only ever deletes the caller's own data (`auth.uid()`).

Run once in **Supabase → SQL Editor**:

```sql
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  -- Uploaded avatar / banner files
  delete from storage.objects
  where bucket_id in ('avatars', 'banners')
    and (storage.foldername(name))[1] = auth.uid()::text;

  -- App data (explicit, in case a table lacks ON DELETE CASCADE)
  delete from public.leaderboard where user_id = auth.uid();
  delete from public.friendships
    where requester_id = auth.uid() or addressee_id = auth.uid();
  delete from public.player_stats where user_id = auth.uid();
  delete from public.profiles where id = auth.uid();

  -- Finally the auth account itself
  delete from auth.users where id = auth.uid();
end;
$$;

revoke all on function public.delete_my_account() from public;
grant execute on function public.delete_my_account() to authenticated;
```

After running it, **Edit profile → Danger zone → Delete account** works:
it asks for confirmation, deletes the data, signs the user out and returns to
the welcome screen.

If the SQL has not been run yet, the button shows an error toast and nothing is
deleted.
