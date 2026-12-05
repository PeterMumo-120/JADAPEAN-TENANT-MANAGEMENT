# Overview: what this app does and how it fits together

Read this page first. It explains the ideas. The other pages explain the steps.

## 1. What the app does

You own or manage buildings. Tenants pay rent by M-Pesa to a **paybill** or **till** number. Without help, you would have to read M-Pesa statements and tick off who paid.

This app does that for you:

1. Safaricom tells the app about each payment the moment it happens.
2. The app works out which tenant paid.
3. It marks that tenant's rent as paid and shows you the totals.
4. Anything it is unsure about waits for you on the **Payments** page.

The app only **watches**. It never asks tenants for money and never sends money.

## 2. The big picture

```
 Tenant pays by M-Pesa
          |
          v
   Safaricom (Daraja)
     |           |
     | webhook   | Pull ("what did I miss?")
     v           v
 +--------------------------------+
 |  This app (Cloudflare Worker)  |
 |  1. store the payment          |
 |  2. match it to a tenant       |
 |  3. update the tenant's rent   |
 +--------------------------------+
          |
          v
   Cloudflare D1 database
```

There are **three ways** a payment reaches the app. They all end in the same place.

| Way | What it is | When it runs |
|---|---|---|
| **Webhook** | Safaricom sends us the payment straight away | Every payment, within seconds |
| **Refresh / page open** | The app asks Safaricom for the last 47 hours | When you press Refresh or open the dashboard |
| **Cron (scheduled)** | The same ask, done automatically | Every 6 hours, even if nobody opens the app |

Why three? Safaricom **never retries** a webhook that failed. If the app was briefly down, that payment would be lost. The other two ways catch it later. Safaricom only remembers the last 48 hours, which is why the cron runs every 6 hours.

Nothing is ever stored twice. Each payment has a unique M-Pesa receipt code, and the database refuses duplicates.

## 3. Words you will see

| Word | Meaning |
|---|---|
| **Paybill** | An M-Pesa business number. The payer also types an **account number**, which tells you who it is for |
| **Till** | An M-Pesa buy-goods number. The payer does **not** type an account number, so the app has to guess who paid |
| **Shortcode** | The app's name for a paybill or a till |
| **Daraja** | Safaricom's developer platform. It is how the app talks to M-Pesa |
| **Webhook** | A message Safaricom sends to the app's web address |
| **Pull** | Asking Safaricom for recent payments |
| **Matched** | A payment linked to a tenant |
| **Unmatched / Waiting** | A payment that arrived but is not linked to anyone yet |
| **Ignored** | A payment you marked as "not rent" (a test, a refund). It is hidden from the to-do list but never deleted |
| **Paid through** | The last month a tenant has fully paid for |
| **Allocation** | The part of a payment applied to one month's rent. One payment can cover several months |
| **Sandbox** | Safaricom's pretend environment for testing. No real money |
| **Production / Live** | The real thing |
| **D1** | Cloudflare's database (it is SQLite underneath) |
| **Worker** | A program that runs on Cloudflare's servers. The whole app runs as one |
| **Cron** | A timer that runs something on a schedule |

## 4. How a payment is matched to a tenant

**Paybill payments** match by the account number the payer typed. The app ignores capital letters, spaces and dashes, so `tc a1` matches `TC-A1`. Only tenants whose building uses that paybill are considered. If nothing matches, the payment waits in **Money received, whose is it?**

**Till payments** have no account number. The app compares the payer's name, the digits of their phone number that Safaricom shows, and the amount against each tenant's rent. How bold it is depends on the till's **matching mode**:

| Mode | Behaviour |
|---|---|
| Off | Never assigns by itself. Suggestions only |
| Balanced | Assigns when fairly sure |
| Strict (default) | Assigns only when very sure |

Anything unsure waits in the **till inbox** with a suggestion pre-selected. When the app assigns a payment by itself, a "Matched automatically" badge appears with **Confirm** and **Undo** buttons. Undo teaches the app never to link that payer to that tenant again.

You can always assign a payment yourself.

## 5. How rent status works

The status is **worked out each time**, never stored.

- **Paid**: nothing owed for the current month.
- **Pending**: one month is unpaid.
- **Overdue**: two or more months are unpaid.

Each tenant has a "paid through" month and a credit balance. A payment fills the oldest unpaid month first, and any leftover becomes credit or pays ahead.

## 6. The pages

| Page | What it is for |
|---|---|
| **Dashboard** | Three "Today" cards (who owes, what needs matching, what came in), plus charts |
| **Tenants** | Everyone, with their rent status. Add, edit, mark paid by hand |
| **Buildings** | Your properties, how full they are, and which paybill or till each uses |
| **Payments > To do** | Payments that need a decision, till totals, and the latest 10 payments |
| **Payments > All transactions** | Every payment ever received, with filters. Includes matched and ignored ones |
| **Settings** | Rent rules, sync timing, and (under Advanced) **Payment numbers** |
| **Settings > Payment numbers** | Add paybills and tills, save Daraja keys, register with Safaricom |
| **Admins** | Approve people who ask for access |

### The Payments page in detail

The page has two tabs under the four number cards.

- **To do** is your daily inbox. Assign or ignore payments here.
- **All transactions** is the full history. You can filter by status, how it was matched, paybill or till, building, date and a search box. Each row has a **Details** section showing the receipt, the payer name, how it arrived and the raw message from Safaricom. An ignored payment has a **Restore to To do** button, so a mistake is never permanent.

## 7. Who can log in

Nobody can see anything without logging in.

1. The **first admin** is created by a command (see [deploy.md](deploy.md)).
2. Everyone else registers on the sign-in page. They wait as **pending**.
3. An existing admin approves them under **Admins**.

Sign-in is protected by a passcode and a Cloudflare Turnstile check (a bot test).

## 8. The technology

| Part | Choice |
|---|---|
| App framework | Next.js 15 (React 19) |
| Styling | Tailwind CSS 4 with shadcn-style components |
| Database | Cloudflare D1 in production, a plain SQLite file on your computer |
| Database tool | Drizzle ORM (describes tables and builds the queries) |
| Hosting | Cloudflare Workers, via OpenNext |
| Package manager | Bun |
| Forms | React Hook Form with Zod checks |

## 9. Where things live in the code

```
app/
  (protected)/        the pages you see after logging in
  api/c2b/            the webhook Safaricom calls
  api/cron/           the sync and cleanup routes the timer calls
components/           buttons, cards, tables, forms
lib/
  mpesa/              talking to Safaricom, saving payments
  payments/           matching payments to tenants, queries, actions
  tenants/            rent status maths
  auth/               login, sessions
db/schema.ts          every database table, in one file
drizzle/              database change files (migrations)
scripts/seed-admin.ts creates the first admin
worker.ts             the Cloudflare entry point (adds the cron timer)
wrangler.jsonc        Cloudflare settings for this app
docs/                 these pages
```

## 10. Free-plan limits (why some code looks careful)

The app is built to run on Cloudflare's free plan. That plan allows only about 50 database calls per request, and D1 allows 100 bound values per statement. So the code works in small batches. If a sync has a lot to do, it stops after about 20 payments and the **next run continues**. Old log rows (sync history, login attempts) are deleted automatically after 30 days. Payments and tenants are never deleted.

## Next

- Setting values: [env.md](env.md)
- Putting it online: [deploy.md](deploy.md)
