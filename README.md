# Jadapean Tenant Management

A rent tracker for landlords and property managers in Kenya. Tenants pay rent to your M-Pesa paybill or till as they always have. This app **notices each payment**, works out which tenant it belongs to, and shows who has paid and who owes.

It does **not** send money or take money. It only watches.

## Quick start (on your own computer)

You need [Bun](https://bun.sh) installed.

```bash
bun install
cp .env.example .env          # then fill in the blanks (see docs/env.md)
bun run db:migrate:dev        # creates the local database
bun run db:seed:admin "First" "Last" "0712345678" --dev   # creates your login
bun run dev                       # open http://localhost:3000
```

The seed command prints a passcode **once**. Save it.

## Read the docs in this order

New here? Start at the top and work down. Each page is written for a beginner.

| # | Page | Read it when |
|---|---|---|
| 1 | [docs/overview.md](docs/overview.md) | You want to understand what the app does and how the pieces fit |
| 2 | [docs/env.md](docs/env.md) | You need to set a variable, or want to know which are secrets |
| 3 | [docs/database.md](docs/database.md) | You are changing the database, or need a backup |
| 4 | [docs/deploy.md](docs/deploy.md) | You are putting the app on the internet for the first time |
| 5 | [docs/mpesa.md](docs/mpesa.md) | You are connecting M-Pesa (sandbox or live) |
| 6 | [docs/cron.md](docs/cron.md) | You want to know how the 6-hourly safety net works |
| 7 | [docs/testing.md](docs/testing.md) | You want to check that everything works |
| 8 | [docs/payments-test.md](docs/payments-test.md) | You want the full, tick-the-box payments checklist |

A single Word version of pages 1 to 7 is available as `documentation.docx`.

## Everyday commands

| Task | Command |
|---|---|
| Run the app locally | `bun run dev` |
| Apply database changes locally | `bun run db:migrate:dev` |
| Build for Cloudflare | `bun run build:cloudflare` |
| Try the Cloudflare build locally | `bun run preview` |
