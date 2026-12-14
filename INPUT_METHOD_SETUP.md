# Input method — database setup

Run once in **Supabase → SQL Editor**:

```sql
alter table public.profiles
  add column if not exists input_method text;
```

That's it. The column stores one of:

| Value | Layout / cluster | Keys |
|---|---|---|
| `wasd` | QWERTY | W A S D |
| `azerty` | AZERTY (FR/BE) | Z Q S D |
| `qwertz` | QWERTZ (DE/CE) | W A S D |
| `dvorak` | Dvorak | , A O E |
| `colemak` | Colemak | W A R S |
| `workman` | Workman | D A S H |
| `esdf` | ESDF | E S D F |
| `ijkl` | IJKL | I J K L |
| `numpad` | Numpad | 8 2 4 6 |
| `arrows` | Arrow keys only | ↑ ← ↓ → |

All eight Latin layouts put their cluster on the same four physical keys
(`KeyW` `KeyA` `KeyS` `KeyD`), which is why the stored value only changes the
label and the fallback letters — the physical mapping is identical.

How it is used:

- After signing in, if `input_method` is empty the app opens `/setup` once and
  asks the player to pick a control scheme.
- **Edit profile** has a **Controls** dropdown to switch it later.
- The game reads it on load and applies the matching key cluster. Arrow keys
  always work regardless of the choice.
- If this SQL has not been run, the column is missing; the app ignores the
  error and simply keeps the default (WASD / ZQSD) without blocking play.
