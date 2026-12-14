# Self-serve account deletion — database setup

The app's "Delete account" button first removes the player's uploaded images
through the Storage API, then calls `delete_my_account()` to remove the rows and
the auth user.

Run this once in **Supabase → SQL Editor** (replaces any earlier version):

```sql
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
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

Why no `delete from storage.objects` here: Supabase blocks direct SQL deletes on
storage tables ("Use the Storage API instead"). The client removes
`avatars/<uid>/*` and `banners/<uid>/*` before calling this function.

After running it, **Edit profile → Danger zone → Delete account** deletes the
account, signs the user out and returns to the welcome screen.

The SQL only ever touches rows for `auth.uid()`, so nobody can delete another
player's account.
