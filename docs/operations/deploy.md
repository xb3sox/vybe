# Deploy order

The database (`CI / Publish db`) and the web app (`CI / Publish / Web`) are published by separate
workflows. Most migrations are safe in either order. The ones below are not.

## 0032_host_suspension_backfill (host suspension rules, PR #106)

0032 changes data only. It pauses and flags (`paused_by_suspension`) the live listings of hosts
who are suspended, deleted or no longer a host.

1. **Deploy the web app first**, and wait until no old instance is serving. The old app can
   still ban or demote a host without pausing their listings.
2. **Then run `CI / Publish db`**, which applies 0032.
3. If 0032 ran before the cutover finished, **run the backfill again** afterwards. Paste
   `packages/db/migrations/0032_host_suspension_backfill.sql` into a SQL console on the
   production database. It is idempotent: it only touches `APPROVED` listings of inactive
   hosts, and the listings it already paused are `PAUSED`, so a second run changes nothing
   else. The `sweep` job also re-applies the rule every run (at most 50 hosts per run,
   audited as `user.listings.sync`), so any stragglers are fixed within a few runs.
