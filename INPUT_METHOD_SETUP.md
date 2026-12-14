# Input method — database setup

Run once in **Supabase → SQL Editor**:

```sql
alter table public.profiles
  add column if not exists input_method text;
```

That's it. The column stores one of `wasd`, `arrows`, `ijkl`, `numpad`.

How it is used:

- After signing in, if `input_method` is empty the app opens `/setup` once and
  asks the player to pick a control scheme.
- **Edit profile** has a **Controls** dropdown to switch it later.
- The game reads it on load and applies the matching key cluster. Arrow keys
  always work regardless of the choice.
- If this SQL has not been run, the column is missing; the app ignores the
  error and simply keeps the default (WASD / ZQSD) without blocking play.
