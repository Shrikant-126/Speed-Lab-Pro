# SpeedLab Pro – notes for contributors and AI assistants

## Keep the documentation in sync (required)
The in-app documentation (Settings → Documentation, and its PDF download) is generated from
`client/src/lib/docsContent.js`. Whenever you add, remove or rename a sidebar page, an inner tab,
a feature, a limit or a setting, update `docsContent.js` in the same change:
- new/removed page → add/remove its entry under “Pages and tabs” (with `path` and a one-line `summary`)
- new/removed/renamed tab → describe it in that page’s blocks (with an example where useful)
- changed limits, env variables or stack → update “Configuration, limits and accounts” / “Technology stack”

`npm test` includes `shared/test/docs.test.js`, which fails when a sidebar page or a tab label is
missing from the documentation. Do not weaken that test – document the change instead.

## Project facts
- Monorepo (npm workspaces): `client` (React 18 + Vite + Tailwind v4), `server` (Express API),
  `worker` (scan worker; Docker image with Playwright), `shared` (analysis engine used everywhere).
- Hosting: Vercel builds `client` and serves `api/index.js`; pushing to `main` deploys automatically.
  On Vercel the worker runs inline (“Lite mode”, no Chromium/Playwright).
- Data and login: Supabase (Postgres + Auth). Auth emails use Supabase’s mailer (~2/hour without custom SMTP).
- Secrets live in Vercel environment variables or a local `.env` (git-ignored) – never in `.env.example` or code.
- Checks before pushing: `npm test` and `npm run build`.
