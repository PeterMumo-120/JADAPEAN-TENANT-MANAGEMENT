# The 6-hourly safety net (cron)

A **cron trigger** is a timer. Cloudflare wakes the app on a schedule and the app checks Safaricom for payments it missed.

## 1. Why it exists

- Safaricom sends each payment to the app instantly (the webhook).
- If the app was down at that moment, Safaricom does **not** try again.
- Safaricom only remembers the last **48 hours** of payments.

So the timer asks Safaricom for the last **47 hours** every **6 hours**. Even if nobody opens the app for days, a missed payment is found long before it falls out of Safaricom's memory.

## 2. When it runs

The schedule is `0 */6 * * *`. Cloudflare uses **UTC**.

| UTC | Nairobi (UTC+3) |
|---|---|
| 00:00 | 03:00 |
| 06:00 | 09:00 |
| 12:00 | 15:00 |
| 18:00 | 21:00 |

## 3. What happens on each tick

1. Cloudflare fires the trigger. `worker.ts` receives it in its `scheduled` function.
2. The worker calls the app's own `POST /api/cron/sync`, proving who it is with `Authorization: Bearer <CRON_SECRET>`.
3. The route:
   - pulls the last 47 hours for **every active paybill or till that has Daraja keys**,
   - stores anything new (never twice),
   - tries again to match payments that were waiting,
   - once a day, deletes old log rows (sync history, login attempts and so on).
4. A row is saved in the `sync_runs` table with trigger `cron`.

One paybill failing does not stop the others.

## 4. The pieces (already in the project)

| Piece | Where |
|---|---|
| Schedule | `wrangler.jsonc` > `triggers.crons` |
| Entry point with the `scheduled` function | `worker.ts` |
| **`main` must be `worker.ts`** | `wrangler.jsonc` > `"main"` |
| Self-call binding | `wrangler.jsonc` > `services` > `WORKER_SELF_REFERENCE` (its `service` must equal `name`) |
| The route | `app/api/cron/sync/route.ts` |
| Cleanup route (manual use) | `app/api/cron/prune/route.ts` |

> **Common mistake:** `"main": ".open-next/worker.js"`. That file has no timer handler, so the trigger fires and nothing happens. Use `worker.ts`.

## 5. Setting it up (once)

1. `wrangler.jsonc` has `"main": "worker.ts"` and the `triggers` block.
2. Deploy (see [deploy.md](deploy.md)). Migrations must be applied, or the `sync_runs` table will not exist.
3. Add the secret: `bunx wrangler secret put CRON_SECRET`.
4. Add Daraja keys to at least one paybill or till in the app. Without keys, the cron has nothing to ask Safaricom for.
5. Check the dashboard: Worker > **Settings** > **Trigger Events** > **Cron Triggers** shows `0 */6 * * *`.

## 6. How to check it works

### 6a. Call the route by hand (30 seconds)

```bash
curl -X POST https://YOUR-APP-URL/api/cron/sync -H "Authorization: Bearer YOUR_CRON_SECRET"
```

Healthy answer (the numbers will differ):

```json
{ "ok": true, "skipped": false, "message": "No new payments.", "fetched": 0, "inserted": 0, "matched": 0, "deferred": 0 }
```

| Answer | Meaning |
|---|---|
| `401` | The secret is wrong or `CRON_SECRET` is not set on the Worker |
| `"skipped": true` and "isn't set up yet" | No active paybill or till has Daraja keys |
| `ok: false`, "Couldn't reach M-Pesa" | A Daraja problem. Check keys under Settings > Payment numbers |

### 6b. Watch a real tick without waiting 6 hours

1. In `wrangler.jsonc` change the schedule to `"*/2 * * * *"` (every 2 minutes) and deploy.
2. Run `bunx wrangler tail jadapean-tenant-management`.
3. Wait up to 2 minutes. **Expect:** a line such as `[cron] sync 200 {...}`.
4. **Change the schedule back to `0 */6 * * *` and deploy again.** Otherwise it keeps calling Safaricom every 2 minutes.

### 6c. Look at the history

```bash
bunx wrangler d1 execute DB --remote --command "SELECT * FROM sync_runs ORDER BY rowid DESC LIMIT 10"
```

A healthy cron shows a new row about every 6 hours, trigger `cron`, status `ok`. `inserted` is usually 0 because the webhook already stored the payments. A `failed` row explains why in its `error` column.

### 6d. In the app

On **Payments**, the footer's "Last synced" time moves forward after each good sync.

### 6e. Keep logs (optional)

`wrangler tail` shows only live logs. To keep them, set `observability.logs.enabled` to `true` in `wrangler.jsonc`, deploy, and open Worker > **Logs**.

## 7. Testing on your computer

`bun run dev` and `bun run preview` never fire cron. To test:

1. Copy your `.env` values into `.dev.vars`.
2. `bun run build:cloudflare && npx wrangler dev --test-scheduled`
3. In another terminal: `curl "http://localhost:8787/__scheduled?cron=0+*/6+*+*+*"`
4. **Expect:** `[cron] sync 200 {...}` in the wrangler terminal and a new `cron` row in `sync_runs`.

## 8. Troubleshooting

| Symptom | Likely cause |
|---|---|
| No cron trigger in the dashboard | Deployed without `triggers`. Fix `wrangler.jsonc` and deploy |
| Trigger listed but nothing happens | `main` is not `worker.ts` |
| Tick appears in logs but the route says 401 | `CRON_SECRET` is missing on the Worker |
| Log says the self binding is undefined | The `services` binding is missing, or its `service` differs from `name` |
| Nothing in `sync_runs` | A database migration was not applied (see [database.md](database.md)) |
| Rows say `failed` | Daraja keys wrong, the shortcode is not registered for Pull, or Safaricom is down. Read the `error` column |
| Payments missing for hours | Remember the schedule is UTC. Press **Refresh** on Payments to sync right now |

If the cron stops silently, you would see a gap in `sync_runs`. A weekly look at the query in 6c is enough.
