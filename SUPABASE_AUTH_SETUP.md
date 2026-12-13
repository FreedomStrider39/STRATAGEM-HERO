# Supabase auth setup (password resets)

The app sends `redirect_to` to Supabase when it requests a reset email. Supabase
**only honours that value if it is on the project's allow-list** — otherwise it
falls back to the project's *Site URL*, which is `http://localhost:3000` on a
fresh project. That fallback is why reset links can point at localhost instead
of the live site, regardless of what the app asks for.

These are dashboard settings, not code. They must be set once per project.

Project: `oblzusunvgzfaoxkxfma`

## 1. Authentication → URL Configuration

**Site URL**

```
https://freedomstrider39.github.io/STRATAGEM-HERO/
```

**Redirect URLs** (one per line)

```
https://freedomstrider39.github.io/STRATAGEM-HERO/**
http://localhost:8080/**
http://localhost:3000/**
```

The `/**` wildcard covers hash routes and any query string Supabase adds.
Without the live-site entry, every reset link sent to a real user lands on
localhost and looks broken.

## 2. Authentication → Emails → SMTP settings

The built-in mailer is for testing only: it is rate limited to a few messages
per hour per project and is frequently filtered by Gmail/Outlook. For resets
that work for everyone, configure custom SMTP:

- **Resend** — `smtp.resend.com`, port `465`, user `resend`, password = API key
- **Brevo** — `smtp-relay.brevo.com`, port `587`, user = account email, password = SMTP key
- **Gmail** — `smtp.gmail.com`, port `465`, user = address, password = app password

Set the *Sender email* to an address you control (e.g. `noreply@yourdomain`),
then use *Send test email* to confirm delivery.

## 3. Authentication → Emails → Templates → "Reset Password"

The template must contain `{{ .ConfirmationURL }}` so Supabase builds the link
from the Site URL / `redirect_to`. A hardcoded URL there overrides everything
above.

## 4. How the app handles the link

1. `reset-password` request → `redirectTo` = current origin + path
   (`src/integrations/supabase/client.ts` → `authRedirectUrl()`), so the live
   site returns to `/STRATAGEM-HERO/` and local dev returns to
   `http://localhost:8080/`.
2. Supabase appends `#access_token=...&type=recovery` and the SPA picks up the
   session.
3. `RecoveryGate` (`src/App.tsx`) routes to `/#/reset-password`, which lets the
   user set a new password via `supabase.auth.updateUser({ password })`.
4. Expired or reused links (`error_code=otp_expired`) land on the same screen
   with a "request a new link" form instead of a dead page.

## 5. Locked out? Reset without email

Dashboard → SQL Editor:

```sql
-- Who actually exists, and under which address?
select id, email, email_confirmed_at, created_at, last_sign_in_at
from auth.users
order by created_at desc;

-- Set a password directly (no email involved)
update auth.users
set encrypted_password = crypt('NEW_PASSWORD_HERE', gen_salt('bf')),
    updated_at = now()
where email = 'you@example.com';
```
