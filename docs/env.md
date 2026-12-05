# Environment variables

An **environment variable** is a setting the app reads when it starts. Some are harmless (the app's web address). Some are dangerous if leaked (passwords). Where you store each one depends on which kind it is.

## 1. The one rule

> **If someone could misuse it by reading it, it is a secret.** Secrets never go in `wrangler.jsonc` and never go in git.

## 2. The four places a variable can live

| Place | Use it for | Visible in git? |
|---|---|---|
| `wrangler.jsonc` under `vars` | Harmless settings | Yes |
| Cloudflare **Secrets** | Anything that signs, encrypts or grants access | No |
| Cloudflare **Build variables** | Values needed while the app is being built | No |
| Local `.env` | Everything, with test values, on your computer | No (both are git-ignored) |

## 3. The complete list

### Put in `wrangler.jsonc` (under `vars`)

| Variable | Example | What it does |
|---|---|---|
| `APP_URL` | `https://jadapean-tenant-management.peter-wambua1.workers.dev` | The public address. Used to build the webhook addresses you give Safaricom. No trailing slash needed |
| `SESSION_TTL_HOURS` | `12` | How long a login lasts |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | `0x4AAAA...` | The public half of the bot check. Public by design. **Also** add it as a Build variable (section 5) |

### Set as Secrets in Cloudflare

| Secret | How to make one | What it does | If it is wrong or missing |
|---|---|---|---|
| `SESSION_SECRET` | `openssl rand -base64 48` | Signs login cookies | Nobody can log in |
| `TURNSTILE_SECRET_KEY` | Cloudflare dashboard > Turnstile > your widget | Checks the bot test on sign-in | Sign-in and registration fail |
| `MPESA_CALLBACK_SECRET` | `openssl rand -hex 24` | Becomes part of the webhook address so strangers cannot post fake payments | Webhooks are rejected (403) |
| `CRON_SECRET` | `openssl rand -hex 24` | Lets the timer call the sync route, and nobody else | Cron returns 401 and never syncs |
| `SHORTCODE_ENC_KEY` | `openssl rand -base64 32` | Encrypts the Daraja consumer secrets saved in the database | Saving or using Daraja keys fails |

> **Warning: `SHORTCODE_ENC_KEY` must never change.** If it changes, every saved Daraja secret becomes unreadable. The fix is to re-enter each secret on its Payment number's Edit page. Keep a copy in a password manager.

> **Tip:** `openssl rand -hex` produces only the characters 0-9 and a-f. That means `MPESA_CALLBACK_SECRET` can never accidentally contain a word Safaricom blocks (like `exec` or `cmd`). Use `-hex` for that one.

### Local only (never deployed)

| Variable | File | What it does |
|---|---|---|
| `DATABASE_URL` | `.env` | Points `bun run dev` at your local database file, for example `file:./dev.db`. **Never** put it in Cloudflare. Production uses the `DB` binding |
| `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_DATABASE_ID`, `CLOUDFLARE_D1_TOKEN` | `.env` | Only for `bun run db:studio` against production. The token needs **D1: Edit**. Skip them if you do not browse production from your laptop |
| `ENABLE_TEST_ROUTES` | `.env` | Set to `1` to switch on a test-only route. Turn it off when you finish. **Never set it in production** |

### Not environment variables at all

These used to be env variables. They are now saved **inside the app** under **Settings > Payment numbers**, one set per paybill or till:

- Daraja consumer key and consumer secret (the secret is stored encrypted)
- The shortcode number and whether it is Sandbox or Live
- The nominated phone number for Pull

If you see `MPESA_SHORTCODE`, `MPESA_ENV`, `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET` or `MPESA_NOMINATED_NUMBER` in an old note, ignore it. The app no longer reads them.

## 4. Quick table: where does each one go?

| Variable | `wrangler.jsonc` | Cloudflare Secret | Build variable | Local file |
|---|:-:|:-:|:-:|:-:|
| `APP_URL` | yes | | | yes |
| `SESSION_TTL_HOURS` | yes | | | yes |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | yes | | yes | yes |
| `SESSION_SECRET` | | yes | | yes |
| `TURNSTILE_SECRET_KEY` | | yes | | yes |
| `MPESA_CALLBACK_SECRET` | | yes | | yes |
| `CRON_SECRET` | | yes | | yes |
| `SHORTCODE_ENC_KEY` | | yes | | yes |
| `DATABASE_URL` | | | | yes (`.env` only) |
| `CLOUDFLARE_*` | | | | yes (optional) |
| `ENABLE_TEST_ROUTES` | | | | yes (temporary) |

## 5. How to set each kind

### A. A `vars` value
Edit `wrangler.jsonc`:

```jsonc
"vars": {
  "APP_URL": "https://your-app.workers.dev",
  "SESSION_TTL_HOURS": "12",
  "NEXT_PUBLIC_TURNSTILE_SITE_KEY": "0x4AAAA..."
}
```
Commit and deploy. Changing a `vars` value always needs a new deploy.

### B. A secret
Pick one way.

- **Dashboard:** Workers & Pages > your Worker > **Settings** > **Variables and Secrets** > **Add** > type **Secret**.
- **Command line:** `bunx wrangler secret put SESSION_SECRET` and paste the value when asked.

Changing a secret takes effect without a deploy.

> A Worker must exist before it can hold secrets. So do the first deploy, add the secrets, then deploy again (or push a small change).

### C. A build variable
Workers & Pages > your Worker > **Settings** > **Build** > **Build variables and secrets** > add `NEXT_PUBLIC_TURNSTILE_SITE_KEY`.

Why? Next.js bakes any variable that starts with `NEXT_PUBLIC_` into the page code **while building**. A runtime variable is too late.

### D. Local files
- `.env` is read by `bun run dev` and the database tools. Copy `.env.example` to start.
- `.dev.vars` is read by `wrangler` when you run `bun run preview` or test cron. Copy the same values into it.

For Turnstile on your computer, `.env.example` already contains Cloudflare's official **always-pass test keys**.

## 6. Gotchas

- **Never** start a secret's name with `NEXT_PUBLIC_`. It would be sent to every visitor's browser.
- `keep_vars: true` in `wrangler.jsonc` stops a deploy from deleting variables you added by hand in the dashboard.
- Changing `MPESA_CALLBACK_SECRET` changes the webhook address. In production you would have to re-register with Safaricom, which needs approvals (see [mpesa.md](mpesa.md)). Pick it once and keep it.
- Rotating `SESSION_SECRET` logs everyone out. That is expected.
- A wrong `APP_URL` breaks the registration buttons. Make sure it starts with `https://` for live use.

## Next

[database.md](database.md) or [deploy.md](deploy.md)
