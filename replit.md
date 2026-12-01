# MAD STUDIO

MAD STUDIO is a multi-brand marketing workspace for inventory, content generation, campaigns, publishing, and analytics.

## Run & verify

- **Preview needs two processes:** UI (port **24726**) and API (port **8080**). `/api/*` and server actions fail with **502** if only the UI is running.
- If your Repl has a **Workflows** panel, start `artifacts/mad-studio: web` and `artifacts/api-server: API Server`. Do **not** also run `replit-dev.sh` for Vite — port 24726 will already be taken. If the API workflow is off, run `bash scripts/replit-dev.sh` once: it skips Vite when 24726 is busy and only starts the API.
- If you **do not** see Workflows, use **Shell** after `git pull`:

  ```bash
  CI=true pnpm install --frozen-lockfile
  bash scripts/replit-dev.sh
  ```

  If pnpm asks to remove and reinstall `node_modules`, answer **Y**, or set `CI=true` (above) to skip the prompt.

  If Vite reports `Failed to resolve import "@remotion/player"`, dependencies are stale — run `pnpm install --frozen-lockfile` at the repo root and restart the mad-studio dev server.

  Or two tabs: (1) `PORT=8080 pnpm --filter @workspace/api-server run build && pnpm --filter @workspace/api-server run start` (2) `PORT=24726 BASE_PATH=/ pnpm --filter @workspace/mad-studio run dev`.

- **Publishing / Deploy** uses production builds from each artifact’s `.replit-artifact/artifact.toml`; that is separate from the dev preview Shell flow above.
- `pnpm --filter @workspace/mad-studio run typecheck` and `pnpm --filter @workspace/api-server run typecheck` check the applications.
- `pnpm --filter @workspace/api-spec run codegen` regenerates the shared API types.

## Architecture

- `artifacts/mad-studio` is the Vite/React port of the imported Next.js UI. The original visual theme is in `src/index.css`; all user-facing pages live under `src/app`.
- `artifacts/api-server/src/ported` contains the imported server actions, API routes, and server libraries. Express adapters in `src/routes` serve the original `/api/*` endpoints and an action RPC at `/api/actions/:name`. The action contract is documented in `artifacts/api-server/PORTING.md`.
- Authentication, data, and storage remain on the **existing external Supabase project**. The scaffold's `lib/db` package is unused by this app; do not migrate its data to Replit PostgreSQL without explicit authorization.
- Public links use the configured Replit/custom app origin; never derive public or secret-bearing server-to-server targets from request `Host` headers. Remote media must be fetched through the pinned-address, redirect-checked image fetch helper.
- Imported Supabase migration SQL is preserved in `supabase/migrations`. Do not automatically run it against the external project. The app expects the external schema to match those migrations.
- Imported public Supabase settings are exposed to the browser through the Vite config; the service-role key and provider credentials are server-side only. Never log their values.

## Known operational gaps

- The external Supabase `record_link_click` routine currently fails with a missing `link_clicks.last_clicked_at` column; this is an external schema mismatch, not a route/proxy error. Confirm the intended external migration state before changing that database.
- The imported Vercel cron definitions in `.migration-backup/vercel.json` do not automatically schedule jobs on Replit. The API endpoints are ported, but scheduling requires an explicit operational setup.
- The external `cron_heartbeats` table predates the migration and uses `status` / `details` columns, not the migration's `last_status` / `detail`. The cron code reads and writes `status` / `details`. An unused `last_status` column was added on 2026-10-31 and can be dropped.

## Daily shop pull (new Worn Label stock)

`GET /api/cron/pull-arrivals` pulls new stock for every brand with its own shop feed (website intake mode, currently Worn Label Society) so it appears on Today without pressing Refresh. Food-feed brands (FÜDI) stay manual. It needs `CRON_SECRET` sent as `Authorization: Bearer <secret>` and takes about two minutes. To run it every morning, add a Replit **Scheduled Deployment** in the same Repl:

- Run command: `curl -fsS --max-time 600 -H "Authorization: Bearer $CRON_SECRET" https://<published app domain>/api/cron/pull-arrivals`
- Schedule: 6:00am Pacific/Auckland. If the scheduler only takes UTC, use `0 17 * * *` during NZ daylight time (late Sep to early Apr) and `0 18 * * *` during standard time.
- Secrets: make `CRON_SECRET` available to the scheduled deployment with the same value as the main app.

Each run records a `pull-arrivals` row in `cron_heartbeats` and a `pulled_new_arrivals` activity log entry with no user.

### Morning drafts (creative director)

`GET /api/cron/director` drafts the day's posts for every brand that has opened Calendar > Themes. Run it straight after pull-arrivals so new stock is in the briefing, with the same `CRON_SECRET`. A brand that already has today's drafts is skipped. To run both, and the metrics sync, each morning, use this run command in the Scheduled Deployment:

`curl -fsS --max-time 600 -H "Authorization: Bearer $CRON_SECRET" https://<published app domain>/api/cron/pull-arrivals; curl -fsS --max-time 300 -H "Authorization: Bearer $CRON_SECRET" https://<published app domain>/api/cron/director; curl -fsS --max-time 300 -H "Authorization: Bearer $CRON_SECRET" https://<published app domain>/api/cron/sync-metrics`

Drafts use the brand AI cascade (`AI_PRIMARY_MODEL`, then `AI_FALLBACK_MODELS`) and are metered as `creative_director`. The tables come from `supabase/migrations/20261201_creative_director.sql`, which must be applied to the external project by hand.
