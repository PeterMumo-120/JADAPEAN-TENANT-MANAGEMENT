# Database guide

The app stores everything (tenants, payments, logins) in a database.

| Where | What database | Used for |
|---|---|---|
| Your computer (`bun run dev`) | A plain SQLite file, `dev.db` | Practice and development |
| Preview (`bun run preview`) | Wrangler's local copy of D1 | Testing the real Cloudflare build |
| Production | Cloudflare D1 (named `tenants`) | Real tenants and payments |

All three are SQLite, built from the **same migration files**.

## 1. The one rule

> **The files in the `drizzle/` folder are the single source of truth.** Every database, everywhere, is built by running those files in order. Nothing else may change a table.

So:

- **Do** create changes with `bun run db:generate`.
- **Do** apply them with the migrate commands below.
- **Never** run `drizzle-kit push`. It changes a database without leaving a file, so your computer and production silently drift apart.
- **Never** edit or delete a migration file that has already been applied. Add a new one.
- **Never** run a hand-typed `ALTER TABLE` on production.

## 2. What is in the database

All tables are defined in `db/schema.ts`.

| Table | Holds |
|---|---|
| `admins` | People who can log in. Status is pending, approved or suspended |
| `sessions` | Who is currently logged in |
| `login_attempts` | Failed logins, for rate limiting |
| `shortcodes` | Your paybills and tills, with encrypted Daraja keys |
| `buildings` | Properties. Each points to one shortcode |
| `tenants` | Residents, rent amount, account number, paid-through month, credit |
| `payer_aliases` | What the app has learned about till payers ("this name is that tenant") |
| `payments` | Every M-Pesa payment. The receipt code is unique, so duplicates are impossible |
| `payment_allocations` | Which month(s) each payment paid for |
| `sync_runs` | History of each sync (time, trigger, how many found, errors) |
| `settings` | Rent rules and sync timing |
| `audit_log` | Who did what (assign, ignore, restore, undo...) |
| `notifications` | Reserved for SMS later. Unused |

### Payment statuses

A payment is always one of:

| Status | Meaning | Where you see it |
|---|---|---|
| `matched` | Linked to a tenant | Everywhere |
| `unmatched` | Waiting for you | To do tab |
| `ignored` | You said "not rent" | All transactions tab only. Can be restored |

## 3. Everyday commands

| Task | Command |
|---|---|
| Make a migration after editing `db/schema.ts` | `bun run db:generate` |
| Apply migrations to your local file | `bun run db:migrate:dev` |
| Browse the local database | `bun run db:studio:dev` |
| Apply to Wrangler's local D1 (for `preview`) | `bun run db:migrate:local` |
| Apply to production (emergency only) | `bun run db:migrate` |
| Browse production (needs `CLOUDFLARE_*` in `.env`) | `bun run db:studio` |
| Back up production to `backup.sql` | `bun run db:backup` |
| Create an admin | `bun run db:seed:admin "First" "Last" "07XXXXXXXX" --dev` (or `--local`, `--remote`) |

To start over locally: delete `dev.db`, then run `bun run db:migrate:dev`.

Normally production is migrated **automatically** on every push to `main` (see [deploy.md](deploy.md)).

## 4. Changing the database (step by step)

1. Edit `db/schema.ts`.
2. Run `bun run db:generate`. A new file appears in `drizzle/`.
3. **Open that file and read the SQL.** Make sure it does what you meant.
4. Run `bun run db:migrate:dev` and try the app.
5. Commit the schema change **and** the new migration file together.
6. Push to `main`. The deploy applies the migration first, then the new code goes live.

If a migration fails, the deploy stops and the old code keeps running.

## 5. Rules that prevent trouble

**Be backward compatible.** For a moment, the old code runs against the new database. So:

- Adding a column or table is safe. Give new columns a default or allow empty.
- Renaming or removing a column takes three releases: add the new one and write to both, then switch reads over, then drop the old one in a later release.

**No transactions on D1.** Drizzle's `db.transaction()` does not work. Use `db.batch([...])`, which runs all its statements together or not at all.

**Write idempotently.** Inserting a payment uses `onConflictDoNothing()`, so a repeated webhook or overlapping sync can never count a payment twice.

**Keep batches small.** D1 allows 100 bound values per statement. For big jobs, work in chunks of about 100.

**Read generated SQL.** SQLite cannot change some things in place, so Drizzle rebuilds the table. Take a backup first for anything other than a plain `ADD COLUMN` or `CREATE TABLE`.

## 6. Backups and recovery

**Time Travel** is built into D1. It can restore production to a recent moment.

```bash
bunx wrangler d1 time-travel info tenants          # note this BEFORE a risky change
bunx wrangler d1 time-travel restore tenants --timestamp=<unix-time>
```

**Manual export** before risky changes:

```bash
bun run db:backup
```

The file contains tenant data. Keep it private and never commit it (it is git-ignored).

## 7. Automatic cleanup

Once a day the cron job deletes old log rows so the free plan never fills up:

| Table | Kept for |
|---|---|
| `sync_runs` | 30 days |
| `login_attempts` | 30 days |
| `sessions` (expired) | 7 days |
| `audit_log` | 365 days |

Tenants, buildings, payments and allocations are **never** deleted automatically.

## 8. First admin

Nobody can log in to an empty database, and new accounts need an admin's approval. So the first admin is created by a command. It saves the account as already approved.

```bash
bun run db:seed:admin "First" "Last" "0712345678" --dev      # local file, for bun run dev
bun run db:seed:admin "First" "Last" "0712345678" --local    # for bun run preview
bun run db:seed:admin "First" "Last" "0712345678" --remote   # production, once
```

A strong passcode is generated and shown **once**. Save it in a password manager. To choose your own, add it as a fifth word. Without a flag, the command only prints the SQL and changes nothing. It needs Bun.

## 9. Optional: a staging database

Create a second database, for example `tenants-staging`, and bind it in a `[env.staging]` block of `wrangler.jsonc`. Point non-production branches at it so a bad migration shows up there first.

## 10. Checklist before merging a database change

- [ ] I read the generated SQL
- [ ] I tested it on a fresh database (delete `dev.db`, migrate again)
- [ ] It works with the code that is live right now
- [ ] I did not use `drizzle-kit push`
- [ ] The schema and the migration file are in the same commit
