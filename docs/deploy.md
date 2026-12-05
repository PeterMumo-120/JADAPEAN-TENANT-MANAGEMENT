# Deploying the app (first time, start to finish)

This page takes you from "I have the code" to "the app is live and receiving M-Pesa payments". Follow it in order. Each step says what you should see when it worked.

**Names used in this project** (they come from `wrangler.jsonc`):

| Thing | Name |
|---|---|
| Worker (the app) | `jadapean-tenant-management` |
| D1 database | `tenants` |
| Database binding in code | `DB` |

## Before you start

You need:

- A free **Cloudflare account**
- **Bun**, **Git** and **Node.js** installed on your computer
- The code in a **GitHub** repository (for automatic deploys)
- For live M-Pesa later: a Safaricom paybill or till (see [mpesa.md](mpesa.md))

You do **not** need M-Pesa to deploy. You can deploy first and connect M-Pesa afterwards.

---

## Step 1. Run it on your computer first

This proves the code works before you put it online.

```bash
bun install
cp .env.example .env
```

Open `.env` and fill the blanks. Generate each value like this:

```bash
openssl rand -base64 48    # SESSION_SECRET
openssl rand -hex 24       # MPESA_CALLBACK_SECRET
openssl rand -hex 24       # CRON_SECRET
openssl rand -base64 32    # SHORTCODE_ENC_KEY
```

Then:

```bash
bun run db:migrate:dev
bun run db:seed:admin "First" "Last" "0712345678" --dev
bun run dev
```

**Expect:** open <http://localhost:3000>, sign in with the phone number and the passcode the seed command printed.

## Step 2. Create the Cloudflare pieces

### 2a. Log in

```bash
bunx wrangler login
```

### 2b. Create the database

```bash
bunx wrangler d1 create tenants
```

**Expect:** it prints a `database_id`. Copy it.

(Or use the dashboard: **Storage & Databases > D1 SQL Database > Create database**.)

### 2c. Create a Turnstile widget (the sign-in bot check)

1. Cloudflare dashboard > **Turnstile** > **Add widget**.
2. Add your app's hostname (for example `jadapean-tenant-management.<your-subdomain>.workers.dev`).
3. Copy the **Site key** (public) and the **Secret key** (private).

## Step 3. Edit `wrangler.jsonc`

Check these lines:

```jsonc
"name": "jadapean-tenant-management",
"main": "worker.ts",                         // must be worker.ts, or cron will not run
"d1_databases": [{
  "binding": "DB",                           // do not rename
  "database_name": "tenants",
  "database_id": "PASTE-YOUR-ID-HERE",
  "migrations_dir": "drizzle"
}],
"services": [{
  "binding": "WORKER_SELF_REFERENCE",
  "service": "jadapean-tenant-management"    // must equal "name" above
}],
"vars": {
  "APP_URL": "https://jadapean-tenant-management.<your-subdomain>.workers.dev",
  "SESSION_TTL_HOURS": "12",
  "NEXT_PUBLIC_TURNSTILE_SITE_KEY": "your-turnstile-site-key"
}
```

> **Important:** `"main"` must be `worker.ts`. That file adds the 6-hourly timer on top of the app. If `main` points at `.open-next/worker.js` instead, the timer fires but nothing answers it, and the safety-net sync silently never runs.

Commit the changes.

## Step 4. Deploy

Pick **one** way.

### Way A: automatic, from GitHub (recommended)

1. Cloudflare dashboard > **Workers & Pages** > **Create** > **Import a repository**. Choose your repo.
2. Set:
   - **Build command:** `bun run build:cloudflare`
   - **Deploy command:** `bunx wrangler d1 migrations apply DB --remote && bunx wrangler deploy`
   - **Production branch:** `main`
3. Under **Build variables and secrets** add `NEXT_PUBLIC_TURNSTILE_SITE_KEY` (see [env.md](env.md)).
4. Make sure the build token may edit D1. If the first build fails at the migration step with an authentication error, open **Build > API token** and add **D1: Edit**.
5. Push to `main`.

**Expect:** the build runs, the migrations are applied to the empty production database, and the Worker is deployed.

### Way B: by hand from your computer

```bash
bun run build:cloudflare
bunx wrangler d1 migrations apply DB --remote
bunx wrangler deploy
```

**Expect:** the output shows your Worker URL and a line mentioning the schedule `0 */6 * * *`.

## Step 5. Add the secrets

A Worker must exist before it can hold secrets, which is why this comes after the first deploy.

```bash
bunx wrangler secret put SESSION_SECRET
bunx wrangler secret put TURNSTILE_SECRET_KEY
bunx wrangler secret put MPESA_CALLBACK_SECRET
bunx wrangler secret put CRON_SECRET
bunx wrangler secret put SHORTCODE_ENC_KEY
```

Paste each value when asked. Or use the dashboard: Worker > **Settings** > **Variables and Secrets**. Full details are in [env.md](env.md).

Then deploy again (push any small change, or run `bunx wrangler deploy`).

> Use the real Turnstile secret here, not the test one.

## Step 6. Check the tables exist

Dashboard > D1 > `tenants` > **Console**:

```sql
SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name;
```

**Expect:** `admins`, `buildings`, `payments`, `shortcodes`, `tenants`, `d1_migrations` and the rest.

## Step 7. Create the first admin

```bash
bun run db:seed:admin "First" "Last" "0712345678" --remote
```

**Expect:** it prints a passcode **once**. Save it. Open your app's address and sign in.

## Step 8. Add your data

In the app:

1. **Settings > Payment numbers > Add**: your paybill or till.
2. **Buildings > Add building**: choose that paybill or till.
3. **Tenants > Add tenant**: for paybill buildings give each tenant an **account number** (what they type when paying).

## Step 9. Connect M-Pesa

Follow [mpesa.md](mpesa.md). Start in **Sandbox**. Move to **Live** only when sandbox works.

## Step 10. Confirm the timer is registered

Dashboard > Worker > **Settings** > **Trigger Events** > **Cron Triggers** should show `0 */6 * * *`. More on checking it in [cron.md](cron.md).

---

## Checklist: is it really live?

- [ ] I can sign in on the live address
- [ ] `wrangler.jsonc` has `"main": "worker.ts"`
- [ ] All five secrets are set
- [ ] `NEXT_PUBLIC_TURNSTILE_SITE_KEY` is also a **Build variable**
- [ ] The production database has the tables
- [ ] Payment URLs and Pull are registered (see [mpesa.md](mpesa.md))
- [ ] A cron trigger is listed in the dashboard
- [ ] One real payment arrived and appeared on the Payments page

## Updating the app later

1. Make your change and test locally (`bun run dev`, `bun run lint`, `npx tsc --noEmit`).
2. If the database changed, follow [database.md](database.md).
3. Push to `main`. Migrations run first, then the new code goes live.

## Rolling back

- **Bad code:** Dashboard > Worker > **Deployments**, pick the previous version, and roll back. Or revert the commit and push.
- **Bad data or bad migration:** use D1 Time Travel (see [database.md](database.md)).

## Troubleshooting

| Symptom | Likely cause |
|---|---|
| Build fails on `.open-next/worker.js` | Run `bun run build:cloudflare` before deploying. `worker.ts` imports a file that build creates |
| Build fails at the migration step | The build token lacks **D1: Edit** |
| Sign-in page shows no bot check | `NEXT_PUBLIC_TURNSTILE_SITE_KEY` missing as a **Build** variable. Rebuild after adding it |
| "The D1 binding DB is missing" | `d1_databases` is missing or the binding is not named `DB` |
| Everything returns errors after deploy | A secret is missing. Check all five |
| Cron never runs | `main` is not `worker.ts`, or no trigger listed. See [cron.md](cron.md) |
| Registration buttons say the URL is invalid | `APP_URL` is wrong or not https |
