# Deploying on Cloudflare Pages

Cloudflare Pages is a better fit than GitHub Pages here: no bandwidth cap,
global CDN (good for the ~2 MB audio files), and deploys that don't get stuck.

## 1. Create the project

1. Sign in at <https://dash.cloudflare.com> (free account).
2. **Workers & Pages → Create → Pages → Connect to Git**.
3. Authorise GitHub and pick `FreedomStrider39/STRATAGEM-HERO`.
4. Build settings:
   - **Framework preset:** Vite
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
   - **Node version:** 24 (or leave the default; the project needs 20+)
5. **Save and Deploy**. First build takes 1–2 minutes.

You get a URL like `https://stratagem-hero.pages.dev`. Every push to `main`
redeploys automatically; each deploy can be rolled back from the dashboard.

## 2. Custom domain

**Pages project → Custom domains → Set up a domain**

- **Domain already on Cloudflare:** pick it, done (DNS + SSL are automatic).
- **Domain elsewhere:** add a `CNAME` for the host (e.g. `www`) pointing to
  `<project>.pages.dev`. For an apex/root domain, Cloudflare recommends moving
  the nameservers to Cloudflare so it can flatten the CNAME.
- SSL is provisioned automatically.

## 3. Supabase (required)

After the domain works, update **Authentication → URL Configuration**:

- **Site URL:** `https://yourdomain.com`
- **Redirect URLs:** `https://yourdomain.com/**`

Keep the old `https://freedomstrider39.github.io/**` entry until you are sure
you want to abandon GitHub Pages, so existing links keep working.

## 4. GitHub Pages

Both hosts can run side by side from the same repo. If you want GitHub Pages
to stop deploying, delete or disable `.github/workflows/deploy.yml`.

## Notes

- `public/_headers` sets long-lived caching for hashed assets and no-cache for
  `index.html`. `public/_redirects` serves the shell for stray paths (the app
  itself uses hash routes, so this is only a fallback).
- The build uses relative asset paths (`base: "./"`), so it works at the root
  and in a sub-path.
- Free plan: 500 builds/month, unlimited requests and bandwidth.
