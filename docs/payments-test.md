# Payments test guide

Use this to test everything that touches M-Pesa: paybills, tills, matching, manual marking, sync, and the screens around them. Work top to bottom. Each test has a **Do** and an **Expect**. Tick the box when it passes.

Tests marked **(Daraja)** need real Daraja sandbox keys. Everything else works with `curl` only, so you can test most of the flow without Safaricom.

---

## 0. Setup

### 0.1 Environment

| Variable | Where | Notes |
|---|---|---|
| `SHORTCODE_ENC_KEY` | `.env` locally, `wrangler secret put SHORTCODE_ENC_KEY` in production | Any random string of 16+ characters. `openssl rand -base64 32` works. Encrypts consumer secrets. If it changes, saved secrets become unreadable and must be re-entered. |
| `APP_URL` | `.env` / `wrangler.jsonc` vars | Public address of the app. Must be `https` for production shortcodes and for Pull registration. |
| `MPESA_CALLBACK_SECRET` | secret | Part of the webhook URL. Must **not** contain `mpesa`, `safaricom`, `exec`, `cmd`, `sql` or `query`. |
| `CRON_SECRET` | secret | Needed for the cron, pruning and sync-simulation tests (sections 8, 12, 13). |
| `ENABLE_TEST_ROUTES` | `.env` only, **temporarily** | Set to `1` to switch on `/api/dev/pull-sim` for sections 11 and 12. Remove it when you finish testing. |

No longer used (safe to delete): `MPESA_SHORTCODE`, `MPESA_ENV`, `MPESA_CONSUMER_KEY`, `MPESA_CONSUMER_SECRET`, `MPESA_NOMINATED_NUMBER`.

### 0.2 Database

```bash
bun run db:generate        # you run this: creates the migration for the new tables/columns
bun run db:migrate:dev     # local
bun run db:migrate         # production (D1)
```

### 0.3 curl helper

Paste this into your terminal. Change the two variables first.

```bash
export APP_URL="http://localhost:3000"      # or your workers.dev URL
export SECRET="your-MPESA_CALLBACK_SECRET"

# usage: pay <TransID> <amount> <shortcode> [account] [firstName]
pay() {
  curl -s -i -X POST "$APP_URL/api/c2b/$SECRET/confirmation" \
    -H "Content-Type: application/json" \
    -d "{
      \"TransactionType\": \"Pay Bill\",
      \"TransID\": \"$1\",
      \"TransTime\": \"$(TZ=Africa/Nairobi date +%Y%m%d%H%M%S)\",
      \"TransAmount\": \"$2\",
      \"BusinessShortCode\": \"$3\",
      \"BillRefNumber\": \"$4\",
      \"InvoiceNumber\": \"\",
      \"OrgAccountBalance\": \"\",
      \"ThirdPartyTransID\": \"\",
      \"MSISDN\": \"2547 ***** 126\",
      \"FirstName\": \"${5:-TESTER}\",
      \"MiddleName\": \"\",
      \"LastName\": \"\"
    }" | sed -n '1p;$p'
}
```

A good answer always looks like `HTTP/1.1 200 OK` and `{"ResultCode":"0","ResultDesc":"Accepted"}`. Safaricom never retries, so the app always answers "accepted" once the caller is allowed in. What happened to the payment is checked on the **Payments** page.

**Every `TransID` must be unique** (it is the idempotency key). Use `T001`, `T002`… as you go, or add a prefix per run.

### 0.4 Test data used below

Create these in the app (sections 1–3 walk you through it). Keep the names so the later tests make sense.

| Shortcode | Type | Number | Env |
|---|---|---|---|
| Test Paybill A | Paybill | `600111` | Sandbox |
| Test Till B | Till | `600222` | Sandbox |
| Test Paybill C | Paybill | `600333` | Sandbox |

| Building | Shortcode | Houses |
|---|---|---|
| PB One | Test Paybill A | 5 |
| PB Two | Test Paybill C | 5 |
| TL One | Test Till B | 5 |

| Tenant | Building | House | Rent | Account | Phone | Move-in |
|---|---|---|---|---|---|---|
| Alice Wanjiru | PB One | A1 | 10,000 | `ALI-A1` | 0733 000 222 | 1st of this month |
| Bob Otieno | PB One | A2 | 15,000 | `BOB-A2` | 0711 000 333 | 1st of this month |
| Carol Achieng | PB Two | C1 | 12,000 | `ALI-A1` (same text as Alice, on purpose) | 0744 000 444 | 1st of this month |
| Dan Kamau | TL One | T1 | 8,000 | none | **0712 345 126** | 1st of this month |
| Erin Mutua | TL One | T2 | 9,000 | none | **0722 999 111** | 2 months ago |

The phone numbers of Dan and Erin matter for section 11: the callback masks a number as `2547 ***** 126`, so a payer matches when the **first four and last three digits** agree with the tenant's phone.

---|---|---|---|---|---|
| Alice Wanjiru | PB One | A1 | 10,000 | `ALI-A1` | 1st of this month |
| Bob Otieno | PB One | A2 | 15,000 | `BOB-A2` | 1st of this month |
| Carol Achieng | PB Two | C1 | 12,000 | `ALI-A1` (same text as Alice, on purpose) | 1st of this month |
| Dan Kamau | TL One | T1 | 8,000 | none | 1st of this month |
| Erin Mutua | TL One | T2 | 9,000 | none | 2 months ago |

---

## 1. Payment numbers (paybills and tills)

Open **Settings → Payment numbers (Advanced)**. It is deliberately not in the main menu.

- [ ] **1.1 Empty state.** *Do:* open the page with no shortcodes. *Expect:* "No paybills or tills yet" with an Add button.
- [ ] **1.2 Form starts empty.** *Do:* click Add. *Expect:* every field blank, Type and Environment show "Select…", nothing pre-filled.
- [ ] **1.3 Validation.** *Do:* submit empty. *Expect:* errors on name, type, number, environment. Enter `12` as the number: error "5 to 7 digit number". Enter letters: same error.
- [ ] **1.4 Create without keys.** *Do:* add Test Paybill A (`600111`, Sandbox), leave keys empty. *Expect:* saved. Card shows "Daraja keys · Not added yet". **Test keys**, **Register URLs** and **Register Pull** are disabled.
- [ ] **1.5 Create Till and second Paybill.** *Do:* add Test Till B (`600222`) and Test Paybill C (`600333`). *Expect:* three cards. The till card shows the note that till payments are never auto-matched.
- [ ] **1.6 Duplicate number.** *Do:* add another shortcode with `600111`. *Expect:* "This number is already saved." under the number field.
- [ ] **1.7 Key and secret go together.** *Do:* add a shortcode with a key but no secret. *Expect:* error asking for both.
- [ ] **1.8 Secret is never shown.** *Do:* save a shortcode with a key and secret, then open Edit. *Expect:* key is shown, secret box is empty with dots as placeholder and the hint "A secret is saved…". Leave it empty and save: keys still work (1.10).
- [ ] **1.9 Secret is encrypted.** *Do:* in the database run `SELECT consumer_key, consumer_secret_enc FROM shortcodes;` *Expect:* the secret column starts with `v1.` and is not your plain secret.
- [ ] **1.10 Test keys (Daraja).** *Do:* click Test keys on a shortcode with real sandbox keys. *Expect:* green toast "Keys work…". With a wrong secret: red toast "Daraja auth failed…".
- [ ] **1.11 Register URLs (Daraja).** *Do:* click Register URLs (needs a publicly reachable `APP_URL`). *Expect:* success toast, card shows "Payment URLs registered" with a date. Click again: still success (already registered is treated as fine).
- [ ] **1.12 Register Pull (Daraja).** *Do:* add a nominated number, then click Register Pull. *Expect:* success. Without a nominated number the button is disabled. With an `http://` APP_URL: error asking for https.
- [ ] **1.13 URL rules.** *Do:* set a production shortcode and an `APP_URL`/secret containing `mpesa`. *Expect:* Register URLs refuses with the explanation about blocked words.
- [ ] **1.14 Deactivate / activate.** *Do:* deactivate a shortcode. *Expect:* confirm dialog, then an "Inactive" badge. It no longer appears in the New building dropdown. Activate it again and it returns.
- [ ] **1.15 Locking.** *Do:* attach a building to Test Paybill A (section 2), then edit the shortcode. *Expect:* banner "…type and number are locked". Type and number inputs are disabled. Label, keys and environment still editable.
- [ ] **1.16 Environment change resets registration.** *Do:* switch Sandbox to Production on a registered shortcode and save. *Expect:* toast mentions registering URLs again, and the "registered" ticks clear.
- [ ] **1.17 Delete rules.** *Do:* delete an unused shortcode. *Expect:* deleted. Delete one used by a building or payment: refused with "Deactivate it instead".

---

## 2. Buildings

- [ ] **2.1 No shortcode yet.** *Do:* with zero shortcodes, open Add building. *Expect:* "Add a paybill or till first" with a link.
- [ ] **2.2 Form starts empty.** *Do:* open Add building with shortcodes present. *Expect:* name, houses and area are blank (houses is **not** pre-filled with 10). The dropdown says "Select a paybill or till".
- [ ] **2.3 Shortcode is required.** *Do:* fill name and houses, skip the dropdown, submit. *Expect:* error "Choose the paybill or till…".
- [ ] **2.4 Hint changes.** *Do:* pick a paybill, then a till in the dropdown. *Expect:* hint says "Tenants will need an account number…" then "No account numbers. You mark tenants as paid yourself."
- [ ] **2.5 Create all three buildings** from section 0.4. *Expect:* each saves and lands on the buildings list showing a Paybill/Till pill.
- [ ] **2.6 Building page is its own page.** *Do:* click a building card. *Expect:* it opens `/buildings/<id>` showing stats, its paybill/till, and its tenants. **It does not redirect to `/edit`.** Edit, Archive and Delete buttons are on this page.
- [ ] **2.7 Shortcode is locked.** *Do:* Edit a building. *Expect:* the paybill/till is shown with a lock icon and cannot be changed. Name, houses and area save normally.
- [ ] **2.8 Lock is enforced by the server.** *Do:* (optional) call `updateBuilding` with a different `shortcodeId` from the browser console or a test. *Expect:* "A building's paybill or till can't be changed…".
- [ ] **2.9 Houses vs tenants.** *Do:* after adding tenants, lower "Number of houses" below the occupied count. *Expect:* error "N houses are occupied. Use at least N."
- [ ] **2.10 Older building without a shortcode.** *Do:* in the database set `shortcode_id = NULL` on a test building, then open it. *Expect:* "No paybill or till yet" pill; Edit shows an enabled dropdown. Pick one and save: it becomes locked from then on.
- [ ] **2.11 Archive.** *Do:* try to archive a building that has active tenants. *Expect:* refused: move them out first. Archive an empty building: it disappears from the main list, the "Archived (1)" tab appears, and it is missing from the tenant form. Restore it from its page.
- [ ] **2.12 Delete.** *Do:* delete an empty building: works, returns to the list. Delete one that ever had tenants: refused with "Archive it instead".

---

## 3. Tenants

- [ ] **3.1 Form starts empty.** *Do:* open Add tenant. *Expect:* every field blank, including rent and move-in date. No account number is suggested automatically.
- [ ] **3.2 Building choices.** *Do:* open the Building dropdown. *Expect:* archived buildings and buildings with no paybill/till are disabled with a reason. Full buildings are disabled.
- [ ] **3.3 Paybill building shows the account field.** *Do:* choose PB One. *Expect:* "Paybill account number" appears, and the paybill number in the hint. Submitting it empty gives "Enter the account number this tenant pays with."
- [ ] **3.4 No auto-fill and no suggest button.** *Do:* type a house number. *Expect:* the account number stays empty, and there is no "Suggest" button anywhere in the form.
- [ ] **3.5 Till building hides the account field.** *Do:* choose TL One. *Expect:* no account field, and a grey note: "Tills have no account number, so you'll mark this tenant's rent as paid yourself." The tenant saves without one.
- [ ] **3.6 Switching building.** *Do:* choose PB One, type an account number, then switch to TL One. *Expect:* the field disappears; the saved tenant has no account number (check that `account_ref` is `NULL` in the database).
- [ ] **3.7 Create the five tenants** from section 0.4. *Expect:* each saves and opens its own tenant page.
- [ ] **3.8 Account numbers are unique per paybill.**
  - *Do:* add Carol to PB Two with `ALI-A1` (same as Alice on PB One). *Expect:* allowed.
  - *Do:* add another tenant to PB One with `ALI-A1`, or `ali a1`, or `ALIA1`. *Expect:* "Another tenant on this paybill already uses this account number."
- [ ] **3.9 House number.** *Do:* add a second active tenant to PB One house A1. *Expect:* "House A1 already has an active tenant."
- [ ] **3.10 Tenant page is its own page.** *Do:* click a tenant row or card. *Expect:* it opens `/tenants/<id>` with details, balance, how they pay, and payment history. **No redirect to `/edit`.** Mark as paid, Edit, Move out and Delete live here.
- [ ] **3.11 How they pay.** *Do:* open Alice, then Dan. *Expect:* Alice shows Paybill `600111` and her account number. Dan shows Till `600222` and the note that payments are never matched automatically.
- [ ] **3.12 Edit.** *Do:* click Edit. *Expect:* form pre-filled with the tenant's data (editing is the one place where prefill is expected). Cancel returns to the tenant page, saving returns to the tenant page.
- [ ] **3.13 Moving between buildings.** *Do:* edit Alice and try the Building dropdown. *Expect:* PB Two and TL One are disabled as "different paybill/till". Only buildings on the same paybill are selectable.
- [ ] **3.14 Move out.** *Do:* Move out on a tenant. *Expect:* confirm, then the page shows "Moved out". Their house can be reused. Payment history stays.
- [ ] **3.15 Delete.** *Do:* delete a brand new tenant with no payments: works. Delete one with payments: refused, pointing you to Move out.

---

## 4. Incoming payments: webhook

Use the `pay` helper from 0.3. After each call, look at the **Payments** page (or the tenant's page).

### 4.1 Security

- [ ] **4.1.1 Wrong secret.** `curl -i -X POST "$APP_URL/api/c2b/wrong/confirmation" -H "Content-Type: application/json" -d '{}'` *Expect:* `403`.
- [ ] **4.1.2 Sandbox shortcodes skip the IP check.** `pay T001 1 600111 ALI-A1` from your laptop. *Expect:* `200 Accepted` and the payment appears.
- [ ] **4.1.3 Production shortcode needs a Safaricom IP.** *Do:* switch Test Paybill C to Production, then `pay T002 1 600333 X`. *Expect:* `403` (your IP is not Safaricom's) and nothing stored. Switch it back to Sandbox.
- [ ] **4.1.4 Unknown shortcode needs a Safaricom IP.** `pay T003 1 999999 X` from your laptop. *Expect:* `403`.

### 4.2 Paybill matching (automatic)

Alice (rent 10,000) and Bob (15,000) are on Test Paybill A (`600111`). Carol is on Test Paybill C (`600333`).

- [ ] **4.2.1 Exact match.** `pay T010 10000 600111 ALI-A1 ALICE` *Expect:* payment is **matched** to Alice. Alice's page shows it in history, balance "None", status Paid, "Paid through" this month. Source "M-Pesa".
- [ ] **4.2.2 Case, spaces and dashes are ignored.** `pay T011 15000 600111 "bob a2"` *Expect:* matched to Bob. Try `bob-a2` and `BOBA2` on later payments too.
- [ ] **4.2.3 Same account text, different paybill.** `pay T012 12000 600333 ALI-A1` *Expect:* matched to **Carol**, not Alice. This is the key isolation test.
- [ ] **4.2.4 Wrong account number.** `pay T013 5000 600111 NOBODY` *Expect:* stays **unmatched**, appears under "Money received, whose is it?" showing "Account typed: NOBODY" and the `Paybill 600111` pill.
- [ ] **4.2.5 Empty account number.** `pay T014 5000 600111 ""` *Expect:* unmatched.
- [ ] **4.2.6 Account number from another paybill.** `pay T016 5000 600333 BOB-A2` *Expect:* **unmatched**. `BOB-A2` belongs to a tenant on paybill A, and paybill C has no tenant with that account number.
- [ ] **4.2.7 Moved-out tenants don't match.** *Do:* move Bob out, then `pay T017 15000 600111 BOB-A2`. *Expect:* unmatched. Re-add Bob later for the remaining tests (or use another tenant).

### 4.3 Till payments (basics; the matching rules are in section 11)

Tills have no account number. Use `pay` with an empty account, or the `tpay` helper from section 11.

- [ ] **4.3.1 Unknown payer stays in the inbox.** `pay T020 8000 600222 "" DAN` *Expect:* stored as **unmatched**. It appears under **Payments waiting to be matched to a tenant** (not under "Money received, whose is it?"), labelled with the till, and likely with a suggestion for Dan (first name + rent amount).
- [ ] **4.3.2 An account number is ignored on a till.** `pay T021 8000 600222 DAN-T1` *Expect:* still unmatched. Tills never match on account text.
- [ ] **4.3.3 Sidebar badge.** *Expect:* the Payments item in the sidebar shows the number of unmatched payments, till ones included.

### 4.4 Idempotency and bad input

- [ ] **4.4.1 Duplicate TransID.** Send `pay T010 10000 600111 ALI-A1` again. *Expect:* `200 Accepted`, **no** second payment, Alice not charged twice.
- [ ] **4.4.2 Zero or negative amount.** `pay T030 0 600111 ALI-A1` *Expect:* `200`, nothing stored.
- [ ] **4.4.3 Missing TransID.** Send a body without `TransID`. *Expect:* `200`, nothing stored (check server logs for "ignored a payload").
- [ ] **4.4.4 Not JSON.** `curl -i -X POST "$APP_URL/api/c2b/$SECRET/confirmation" -d 'hello'` *Expect:* `200 Accepted`, nothing stored, no crash.
- [ ] **4.4.5 Decimal amount.** `pay T031 10000.50 600111 ALI-A1` *Expect:* stored as a whole number (rounded). Only whole shillings are supported.

### 4.5 Validation URL

- [ ] **4.5.1** `curl -i -X POST "$APP_URL/api/c2b/$SECRET/validation" -H "Content-Type: application/json" -d '{"BusinessShortCode":"600111"}'` *Expect:* `200` and `{"ResultCode":"0","ResultDesc":"Accepted"}`. With a wrong secret: `403`.

---

## 5. Rent allocation (applies to paybill matches and manual payments)

Use Bob (rent 15,000, moved in on the 1st of this month, nothing paid). Re-add him if you moved him out.

- [ ] **5.1 Part payment.** `pay T040 5000 600111 BOB-A2` *Expect:* matched; Bob's balance is KES 10,000; "Credit carried" KES 5,000; status Pending.
- [ ] **5.2 Completing the month.** `pay T041 10000 600111 BOB-A2` *Expect:* balance None, credit 0, status Paid. The history shows two payments, each with its month badge.
- [ ] **5.3 Overpayment spills into next months.** `pay T042 45000 600111 BOB-A2` *Expect:* three further months are marked paid. Month badges appear on that payment. "Paid through" moves 3 months ahead. Status stays Paid.
- [ ] **5.4 Overdue tenant.** Erin moved in two months ago and has paid nothing. *Expect:* status Overdue, balance = 3 × her rent, "3 months unpaid".

---

## 6. Manual flows

### 6.1 Assign a payment from the Payments page

- [ ] **6.1.1 Assign a till payment.** *Do:* on Payments, find T020 under **Payments waiting to be matched to a tenant** (KES 8,000). The tenant dropdown lists **only** tenants on Test Till B (Dan and Erin). Dan may already be selected as the suggestion. Click Assign. *Expect:* "Payment assigned.", the row leaves the inbox, Dan is now Paid, history shows the receipt.
- [ ] **6.1.2 Dropdown is filtered by shortcode.** *Do:* look at the dropdown of T013 (paybill A, unmatched). *Expect:* only Alice and Bob (PB One tenants), not Carol, Dan or Erin.
- [ ] **6.1.3 Wrong shortcode is refused by the server.** *(Optional)* call `assignPayment` with a tenant from another shortcode. *Expect:* "That tenant pays to a different paybill or till than this payment."
- [ ] **6.1.4 Assign twice.** Open the Payments page in two tabs, assign the same payment in both. *Expect:* second attempt says "already assigned".
- [ ] **6.1.5 Ignore.** Click Ignore on T014. *Expect:* it disappears from the lists and from the badge count; not counted as rent.

### 6.2 Mark as paid on the tenant page

- [ ] **6.2.1 Dialog starts clean.** *Do:* open Dan's page, click **Mark as paid**. *Expect:* amount empty, date set to today, code and note empty.
- [ ] **6.2.2 Use full rent.** *Do:* click "Use full rent (KES 8,000)". *Expect:* amount fills in.
- [ ] **6.2.3 Cash payment.** *Do:* enter 8,000, no code, note "Cash", submit. *Expect:* success toast, Dan's page shows the payment with source "Marked manually" and a receipt starting `MAN-`.
- [ ] **6.2.4 With an M-Pesa code.** *Do:* mark Erin paid 9,000 with code `QWE123RTY4`. *Expect:* receipt shows that code in uppercase.
- [ ] **6.2.5 Code that already exists.** *Do:* mark someone paid using code `T020`. *Expect:* error "A payment with this code already exists. Assign it from the Payments page instead."
- [ ] **6.2.6 Validation.** *Do:* empty amount → "Enter the amount received". Future date → "The date can't be in the future." Code with symbols → error.
- [ ] **6.2.7 Moved-out tenants.** *Do:* move Dan out. *Expect:* **Mark as paid** is no longer shown on his page.
- [ ] **6.2.8 Dashboard and Payments update.** After marking, *Expect:* "Collected this month" on Overview and Payments includes the amount.

---

## 7. Late-arriving matches

- [ ] **7.1 Tenant added after the payment arrived.** *Do:* `pay T051 10000 600111 NEWREF`. It stays unmatched. Now add a tenant on PB One with account `NEWREF` (rent 10,000). *Expect:* as soon as the tenant is saved, the payment is matched to them and disappears from "Money received, whose is it?". Editing a tenant's account number to match an unmatched payment does the same.
- [ ] **7.2 Till payments are evaluated once.** *Do:* leave a till payment unmatched (strict mode, weak signals), then add or edit tenants. *Expect:* it stays in the inbox. Auto-matching looks at a payment when it arrives, or when it has not been looked at yet (see 11.5.3).
- [ ] **7.3 Payment that arrived before its shortcode existed.** *Do:* create Test Paybill D (`600444`, Sandbox), a building on it, then insert a payment the way an early arrival would look:
  ```sql
  INSERT INTO payments (id, mpesa_receipt, amount, bill_ref, shortcode_number, paid_at, status, source)
  VALUES ('test-early-1', 'T052', 10000, 'LATE-1', '600444', unixepoch(), 'unmatched', 'c2b');
  ```
  Add a tenant on that building with account `LATE-1`. *Expect:* the payment is linked to Test Paybill D (its Paybill pill appears) and matched to the tenant.

---

## 8. Sync (Daraja)

These need sandbox keys and a registered Pull. If your sandbox doesn't return Pull data, check only the behaviour around it.

- [ ] **8.1 No keys.** *Do:* with no shortcode having keys, press **Refresh** on Payments. *Expect:* message "No active paybill or till has Daraja keys yet…" (no error screen).
- [ ] **8.2 Refresh with keys.** *Do:* add keys to one shortcode, press Refresh. *Expect:* either "No new payments." or "N new payments found." The shortcode card shows "last synced …".
- [ ] **8.3 Cooldown.** *Do:* press Refresh twice quickly. *Expect:* second says "Already up to date (synced Ns ago)." The delay is the "Minimum seconds between refreshes" setting.
- [ ] **8.4 One bad shortcode doesn't block the others.** *Do:* give one shortcode a wrong secret, keep another valid, press Refresh. *Expect:* message mentions "Couldn't sync: <bad one>" while the good one still syncs. The bad shortcode's card shows a red error line.
- [ ] **8.5 All fail.** *Do:* all shortcodes with wrong keys. *Expect:* "Couldn't reach M-Pesa. Check each shortcode's keys…".
- [ ] **8.6 Pull payments are tagged with the right shortcode.** *Expect:* synced payments show the correct Paybill/Till pill. Paybill ones match by account number, till ones stay unmatched.
- [ ] **8.7 Inactive shortcodes are skipped.** *Do:* deactivate a shortcode with keys, Refresh. *Expect:* it is not synced.
- [ ] **8.8 Cron endpoint.**
  ```bash
  curl -i -X POST "$APP_URL/api/cron/sync" -H "Authorization: Bearer $CRON_SECRET"
  ```
  *Expect:* `200` JSON including `matched`, `deferred` and a `prune` object. Without the header: `401`. Cron ignores the cooldown. With no shortcode keys it returns `skipped: true` plus a `rematched` count.
- [ ] **8.9 Dashboard auto-sync.** *Do:* open Overview. *Expect:* it syncs quietly in the background (respecting the cooldown) and never shows a crash if no shortcode has keys.

---

## 9. Screens

### 9.1 Payments page

- [ ] **9.1.1** The fourth stat card says "Last checked" with the time of the last sync, or "Not yet".
- [ ] **9.1.2** Recent payments show the `Paybill …` / `Till …` text after the building name.
- [ ] **9.1.3** The "Money received, whose is it?" section appears only for paybill payments with an unknown account number (till payments are in the till section).

### 9.2 Sidebar

- [ ] **9.2.1 Desktop scroll.** *Do:* shrink the browser window height to about 450px. *Expect:* the navigation scrolls vertically; the brand stays at the top and the user menu stays pinned at the bottom.
- [ ] **9.2.2 Mobile drawer scroll.** *Do:* open the menu (the **More** button at the bottom) at phone width and landscape orientation (short screen). *Expect:* the list scrolls; the last items (Paybills & Tills, Admins, Settings) are reachable.
- [ ] **9.2.4 Collapse and expand (lg and up).** See section 14.
- [ ] **9.2.3 Active item.** Open `/shortcodes`: only "Settings" is highlighted. Open a building page: "Buildings" is highlighted.

### 9.3 Tenants list layout

Test at **360px**, **414px**, **640px**, **768px** and **1200px** wide.

- [ ] **9.3.1 360–414px (xs).** One card per tenant, full width: avatar, name, building · house, status badge top row; rent and balance in a 2-column row; "Pays via" at the bottom with a chevron. Nothing is cut off or overlapping. The whole card is tappable.
- [ ] **9.3.2 640–767px (sm).** Cards in two columns.
- [ ] **9.3.3 768px+ (md).** Table. The "Pays via" column appears from about 1024px.
- [ ] **9.3.4 Filters on phone.** Search box is full width; the status chips scroll sideways with counts; building dropdown appears when you have 2+ buildings.
- [ ] **9.3.5 Balance colour.** A balance above zero is red on the card.
- [ ] **9.3.6 Till tenants** show `Till 600222`; paybill tenants show their account number.
- [ ] **9.3.7 Empty states.** A search with no results shows "No tenants found". With zero tenants you get the "Add tenant"/"Add building" prompt.

### 9.4 Detail pages on phone

- [ ] **9.4.1** Tenant page at 360px: action buttons wrap into a clean grid (Mark as paid full width, then Edit / Move out, then Delete). No horizontal scrolling.
- [ ] **9.4.2** Building page at 360px: stat cards stack; tenant rows stay on one line each with the status badge.

---

## 10. Regression checks

- [ ] **10.1** Admin login, approval and Settings page still work. Settings has the "Payment numbers (Advanced)" link card.
- [ ] **10.2** Overview numbers (collected, expected, outstanding, overdue) match what the Payments and Tenants pages show.
- [ ] **10.3** Audit log gets rows: `shortcode.create`, `shortcode.update`, `shortcode.register_urls`, `building.create`, `building.archive`, `tenant.create`, `tenant.delete`, `payment.manual`, and so on.
  ```sql
  SELECT action, entity, created_at FROM audit_log ORDER BY created_at DESC LIMIT 30;
  ```
- [ ] **10.4 Moving a tenant out frees the house**, and adding a new tenant to that house works.
- [ ] **10.5 Production build.** `bun run build:cloudflare` completes; `bun run preview` loads every page above.

---

## 11. Till auto-matching

Make sure **Test Till B** is set to **Strict** (Settings → Payment numbers → Edit → Till payment matching). Add a second helper for payments that carry a payer name and a masked phone number:

```bash
# usage: tpay <TransID> <amount> <shortcode> "<FIRST LAST>" "<masked phone>"
tpay() {
  FIRST="${4%% *}"; REST=""; [ "$4" != "$FIRST" ] && REST="${4#* }"
  curl -s -i -X POST "$APP_URL/api/c2b/$SECRET/confirmation" -H "Content-Type: application/json" -d "{
    \"TransactionType\":\"Buy Goods\",\"TransID\":\"$1\",\"TransTime\":\"$(TZ=Africa/Nairobi date +%Y%m%d%H%M%S)\",
    \"TransAmount\":\"$2\",\"BusinessShortCode\":\"$3\",\"BillRefNumber\":\"\",\"MSISDN\":\"$5\",
    \"FirstName\":\"$FIRST\",\"MiddleName\":\"\",\"LastName\":\"$REST\" }" | sed -n '1p;$p'
}
```

Use fresh `TransID`s (`T100` onwards). The matcher looks at three things: the **payer's M-Pesa name**, the **first 4 and last 3 phone digits**, and the **amount**. Dan's phone is `0712 345 126` (masked `2547 ***** 126`); Erin's is `0722 999 111` (masked `2547 ***** 111`).

### 11.1 Strict mode (the default)

Strict auto-assigns only (a) for a payer you have confirmed before, or (b) when **both** the name and the phone digits match **exactly one** tenant.

- [ ] **11.1.1 Name + digits.** `tpay T100 8000 600222 "DAN KAMAU" "2547 ***** 126"` *Expect:* the payment is **assigned to Dan automatically**. On Payments (Recent) and on Dan's page it carries a tag such as "Matched automatically · full name + phone digits + rent amount…" with **Confirm** and **Undo** buttons. Dan is Paid.
- [ ] **11.1.2 Name only.** `tpay T101 8000 600222 "KAMAU" "2547 ***** 999"` *Expect:* **not** assigned. It appears under *Payments waiting to be matched to a tenant* with "Likely Dan Kamau (name + rent amount…)" and Dan already selected in the dropdown.
- [ ] **11.1.3 Digits only.** `tpay T102 5000 600222 "SOMEONE ELSE" "2547 ***** 126"` *Expect:* not assigned. The suggestion shows Dan with "phone digits" among the reasons.
- [ ] **11.1.4 Unrelated payer.** `tpay T103 777 600222 "PAUL NJOROGE" "2547 ***** 444"` *Expect:* in the inbox with **no** suggestion.
- [ ] **11.1.5 No payer name.** `tpay T104 8000 600222 "" "2547 ***** 126"` *Expect:* in the inbox. A payer with no name is never learned or auto-assigned, because a phone's end digits alone are too weak.

### 11.2 Learning a payer

- [ ] **11.2.1 One-tap assign.** *Do:* on T101, click Assign (Dan is pre-selected). *Expect:* "Payment assigned." Dan's page now has a **Known payers** card listing `KAMAU` · `2547***999` · "Confirmed 1 time".
- [ ] **11.2.2 Learned payer is recognised.** `tpay T105 5000 600222 "KAMAU" "2547 ***** 999"` *Expect:* auto-assigned to Dan with the tag "known payer (confirmed 1 time)", even though the digits don't match Dan's own phone.
- [ ] **11.2.3 Same-payer siblings.** `tpay T106 3000 600222 "WANJIKU MWANGI" "2547 ***** 555"` and `tpay T107 3000 600222 "WANJIKU MWANGI" "2547 ***** 555"` (both land in the inbox). *Do:* assign T106 to Erin. *Expect:* the toast says "1 more payment from the same payer was assigned too", and T107 is already assigned to Erin (tag "same payer as one you assigned").
- [ ] **11.2.4 Confirm.** *Do:* on an auto-assigned payment (e.g. T100) click **Confirm**. *Expect:* the tag disappears, and the payer appears in (or its count rises on) Dan's Known payers.
- [ ] **11.2.5 A payer shared by two tenants is never auto-assigned.** *Do:* send `tpay T108 1000 600222 "SHARED PAYER" "2547 ***** 777"` and assign it to Dan. Send another and assign it to Erin. Send a third. *Expect:* it stays in the inbox with the message "This payer has paid for more than one tenant, so you choose."

### 11.3 Undo

- [ ] **11.3.1 Undo an automatic match.** *Do:* send `tpay T109 8000 600222 "DAN KAMAU" "2547 ***** 126"` (it auto-assigns to Dan), note Dan's balance and "Paid through", then click **Undo**. *Expect:* toast "Moved back to the inbox…". The payment is back under *Payments waiting to be matched to a tenant*. Dan's totals drop by 8,000 and his history no longer lists it.
- [ ] **11.3.2 The payer is blocked for that tenant.** *Do:* send another payment with the same name and number. *Expect:* **not** auto-assigned to Dan, and Dan is no longer suggested. Dan's Known payers shows "Not this tenant (you undid a match)".
- [ ] **11.3.3 Forget.** *Do:* click **Forget** on that row. *Expect:* the block is removed and the payer is treated as new again.
- [ ] **11.3.4 Undo is only for automatic matches.** A payment you assigned yourself has no Undo button.
- [ ] **11.3.5 Rent maths after undo.** *Do:* give Dan three automatic payments, then undo the **middle** one. *Expect:* his "Paid through" and balance are recalculated correctly, and the allocations still add up to the payments that remain (use the allocation query at the end).

### 11.4 "Also pays from"

- [ ] **11.4.1 Field visibility.** *Do:* open the tenant form. *Expect:* "Also pays from (optional)" appears only for tenants in a **till** building, never for paybill buildings.
- [ ] **11.4.2 Name and number.** *Do:* edit Erin, set "Also pays from" to `Peter Otieno, 0755 123 456`, save. Then `tpay T110 9000 600222 "PETER OTIENO" "2547 ***** 456"` *Expect:* assigned to **Erin** automatically in Strict mode (name and phone digits both match through the extra payer). Erin's page shows the field under Details.

### 11.5 Balanced and Off

- [ ] **11.5.1 Balanced.** *Do:* set Test Till B to **Balanced**. `tpay T111 9000 600222 "ERIN MUTUA" "2547 ***** 000"` *Expect:* auto-assigned to Erin (full name + rent amount; the digits don't need to match). `tpay T112 123 600222 "ERIN" "2547 ***** 000"` *Expect:* **not** assigned (weak signal), suggestion only.
- [ ] **11.5.2 Off.** *Do:* set the till to **Off**. `tpay T113 9000 600222 "ERIN MUTUA" "2547 ***** 111"` *Expect:* **not** assigned, but the inbox still suggests Erin.
- [ ] **11.5.3 Switching mode re-evaluates.** *Do:* edit the till and set it back to **Strict**, then save. *Expect:* T113 (name + digits) is assigned to Erin straight away. (Adding a tenant, or a real sync, also re-checks waiting till payments that were never evaluated.) Payments you ignored or undid are not touched.
- [ ] **11.5.4 Mode form.** Adding a **till** requires choosing a matching mode; the field does not show for paybills. Editing a till shows its current mode. The card on Payment numbers shows "Till matching: Strict".

### 11.6 Full phone number from Pull (test route)

The Pull sync returns the **full** phone number, which beats the masked one. Test it without Daraja (needs `ENABLE_TEST_ROUTES=1`):

```bash
curl -s -X POST "$APP_URL/api/dev/pull-sim" -H "Authorization: Bearer $CRON_SECRET" -H "Content-Type: application/json" -d '{
  "shortCode": "600222",
  "items": [ { "transactionId": "T102", "trxDate": "2026-11-21T10:00:00Z", "msisdn": "712345126", "amount": "5000", "billreference": "" } ]
}'
```

- [ ] **11.6.1** *Expect:* `{"fetched":1,"inserted":0,"matched":1,...}`. T102 (the digits-only payment from 11.1.3, still in the inbox) is now assigned to Dan with the tag "full phone number". It was not inserted twice.
- [ ] **11.6.2 Unknown full number.** Repeat with `"msisdn": "799999999"` for another inbox payment. *Expect:* `matched: 0`, still in the inbox.
- [ ] **11.6.3 Route is locked.** Without `ENABLE_TEST_ROUTES=1` the route answers `404`. Without the bearer token: `401`.

### 11.7 Screens

- [ ] **11.7.1 Till inbox.** Payments shows **Payments waiting to be matched to a tenant**, one section per till (the matching mode is not shown to the user). On a 360px phone each item stacks (amount, payer, suggestion line, dropdown, then Assign / Ignore).
- [ ] **11.7.2 "Money received, whose is it?" excludes tills.** Till payments are not duplicated under "Money received, whose is it?", which now shows only paybill payments and unknown-shortcode ones.
- [ ] **11.7.3 Till totals.** "Till money this month" shows Received / Matched / Not matched yet per till. *Expect:* Received = Matched + Not matched yet, and the figures match this query:
  ```sql
  SELECT status, SUM(amount) FROM payments
  WHERE shortcode_id = (SELECT id FROM shortcodes WHERE number = '600222')
    AND paid_at >= unixepoch('now','start of month') AND status != 'ignored'
  GROUP BY status;
  ```
- [ ] **11.7.4 Dashboard banner.** With unassigned till payments, Overview shows "N till payments to assign · KES X" linking to `/payments#till-inbox`. It disappears when the inbox is empty.
- [ ] **11.7.5 Ignored payments** don't count in the banner, totals or inbox.
- [ ] **11.7.6 A tenant on another till is never offered.** Create a second till with its own building and tenant. Its payments' dropdowns list only its own tenants.

---

## 12. Sync batching (free-plan limits)

The sync must use a **fixed, small number of database calls** however many payments arrive, and it caps how many payments it assigns per run (20), leaving the rest for the next run. Test it with the simulation route (set `ENABLE_TEST_ROUTES=1`).

**Generate 60 paybill payments for Alice** (account `ali a1`, KES 1,000 each) and send them in one request:

```bash
python3 - <<'PY' > /tmp/items.json
import json
items = [{"transactionId": f"SIM{i:04d}", "trxDate": "2026-11-21T10:00:00Z", "msisdn": "733000222",
          "sender": "UAT", "transactiontype": "c2b-pay-bill-debit", "billreference": "ali a1",
          "amount": "1000", "organizationname": "Test"} for i in range(60)]
print(json.dumps({"shortCode": "600111", "items": items}))
PY
curl -s -X POST "$APP_URL/api/dev/pull-sim" -H "Authorization: Bearer $CRON_SECRET" -H "Content-Type: application/json" --data @/tmp/items.json
```

- [ ] **12.1 First run.** *Expect:* `"fetched":60,"inserted":60,"matched":20,"deferred":40`. In the database 60 `SIM…` payments exist and 20 are matched:
  ```sql
  SELECT status, COUNT(*) FROM payments WHERE mpesa_receipt LIKE 'SIM%' GROUP BY status;
  ```
- [ ] **12.2 Leftovers are picked up by later runs.** *Do:* call the cron route repeatedly:
  ```bash
  curl -s -X POST "$APP_URL/api/cron/sync" -H "Authorization: Bearer $CRON_SECRET"
  ```
  *Expect:* each call matches up to 15 more (`"rematched":15`, then 15, then 10). After about three calls all 60 are matched and Alice has 60,000 allocated. (With Daraja keys saved, a real sync re-matches too.)
- [ ] **12.3 Idempotent.** *Do:* send the same JSON again. *Expect:* `"inserted":0,"matched":0`. Alice's totals do not change.
- [ ] **12.4 Large batches.** *Do:* generate 150 items with the unmatched account `nobody` and send them. *Expect:* `"inserted":150` in one call, a small `ms` value, no error. (Inserts are chunked because D1 allows only 100 bound parameters per statement.)
- [ ] **12.5 Till batch.** Send 30 till items with unknown payers. *Expect:* all inserted, none matched, all in the inbox, and the Payments page still loads quickly.
- [ ] **12.6 Real-sync log.** After a real Refresh with Daraja keys, the Worker logs contain one line like `[sync] shortcodes=2 fetched=12 inserted=3 matched=2 deferred=0 failed=0`.
- [ ] **12.7 Deferred till payments are retried.** *Do:* send 30 till payments that would auto-match (name + digits), with `"budget": 5` added to the simulation body. *Expect:* `matched: 5, deferred: 25`. Then press Refresh or call the cron route: the remaining ones are evaluated and assigned in later runs.

---

## 13. Pruning old rows

Housekeeping runs from the cron route at most about once a day and deletes only **log-style** rows:

| Table | Deleted when older than |
|---|---|
| `sync_runs` | 30 days |
| `login_attempts` | 30 days |
| `sessions` | expired for more than 7 days |
| `audit_log` | 365 days |

`payments`, `tenants`, `buildings`, `payment_allocations`, `shortcodes` and `payer_aliases` are **never** pruned.

### 13.1 Seed test rows

Run against the database you are testing (local: `bun run db:studio:dev`, or production: `wrangler d1 execute DB --remote --command "<sql>"`).

```sql
INSERT INTO sync_runs (id, trigger, status, started_at) VALUES
  ('old1','cron','ok',unixepoch('now','-40 days')),
  ('old2','cron','ok',unixepoch('now','-31 days')),
  ('keep1','cron','ok',unixepoch('now','-5 days'));
INSERT INTO login_attempts (id, key, success, created_at) VALUES
  ('la-old','ip:test',0,unixepoch('now','-45 days')),
  ('la-keep','ip:test',0,unixepoch('now','-2 days'));
INSERT INTO audit_log (id, action, entity, created_at) VALUES
  ('au-old','test','x',unixepoch('now','-400 days')),
  ('au-keep','test','x',unixepoch('now','-100 days'));
INSERT INTO sessions (id, admin_id, expires_at, created_at)
  SELECT 's-old', id, unixepoch('now','-20 days'), unixepoch('now','-30 days') FROM admins LIMIT 1;
INSERT INTO sessions (id, admin_id, expires_at, created_at)
  SELECT 's-keep', id, unixepoch('now','+1 day'), unixepoch('now') FROM admins LIMIT 1;
```

Record the business-data counts first so you can prove they are untouched:

```sql
SELECT (SELECT COUNT(*) FROM payments) AS payments, (SELECT COUNT(*) FROM tenants) AS tenants,
       (SELECT COUNT(*) FROM payment_allocations) AS allocations, (SELECT COUNT(*) FROM payer_aliases) AS aliases;
```

### 13.2 Run it

```bash
curl -s -X POST "$APP_URL/api/cron/prune?force=1" -H "Authorization: Bearer $CRON_SECRET"
```

- [ ] **13.2.1 Deleted.** *Expect:* `"ran":true` and `deleted` showing at least `sync_runs: 2`, `login_attempts: 1`, `expired_sessions: 1`, `audit_log: 1`.
- [ ] **13.2.2 Right rows only.**
  ```sql
  SELECT id FROM sync_runs WHERE id IN ('old1','old2','keep1');       -- only keep1 remains
  SELECT id FROM login_attempts WHERE id IN ('la-old','la-keep');     -- only la-keep
  SELECT id FROM audit_log WHERE id IN ('au-old','au-keep');          -- only au-keep (100 days is kept)
  SELECT id FROM sessions WHERE id IN ('s-old','s-keep');             -- only s-keep
  ```
- [ ] **13.2.3 Business data untouched.** Re-run the counts query from 13.1. *Expect:* identical numbers.
- [ ] **13.2.4 Daily gate.** Run the same curl **without** `?force=1`. *Expect:* `"ran":false,"reason":"Already pruned within the last day."` The stamp is visible with `SELECT * FROM settings WHERE key = 'last_prune_at';`.
- [ ] **13.2.5 The cron route prunes when the gate is open.** `DELETE FROM settings WHERE key = 'last_prune_at';`, seed one old `sync_runs` row again, then call `POST /api/cron/sync`. *Expect:* the JSON contains `"prune":{"ran":true,...}` and the old row is gone.
- [ ] **13.2.6 Recent sync history survives.** The `keep1` row (5 days old) is still there, and the Payments page still shows "Last synced…".

### 13.3 Big backlog

Each run deletes at most 2,000 rows per table (4 passes of 500), so a huge backlog clears over several runs and never overloads one request.

```sql
WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM n WHERE i < 2500)
INSERT INTO sync_runs (id, trigger, status, started_at)
SELECT 'bulk-' || i, 'cron', 'ok', unixepoch('now','-60 days') FROM n;
```

- [ ] **13.3.1** `POST /api/cron/prune?force=1` *Expect:* `sync_runs` deleted = 2000, and `SELECT COUNT(*) FROM sync_runs WHERE id LIKE 'bulk-%'` returns 500.
- [ ] **13.3.2** Run it again. *Expect:* the remaining 500 are deleted and the count is 0.

### 13.4 Safety

- [ ] **13.4.1 Auth.** Without the bearer token the route answers `401`.
- [ ] **13.4.2 Over time.** After a week of cron, `SELECT COUNT(*) FROM sync_runs;` stays at roughly 30 days of runs and never grows without bound. Check once a month.

---

## 14. Collapsible sidebar (lg and up)

- [ ] **14.1 Open by default.** On a fresh browser (or after clearing the `sidebar_collapsed` cookie) the desktop sidebar is open.
- [ ] **14.2 Collapse.** *Do:* click the panel icon in the top bar (visible from 1024px up). *Expect:* the sidebar shrinks to an icon strip (about 76px), the page content widens, the brand shows only the logo mark, and only the user's avatar remains at the bottom.
- [ ] **14.3 Icons are usable.** Hover an icon: the browser shows its name. Click one: it navigates, and the current page's icon stays highlighted. A pending-admin or unmatched-payments count shows as a small dot on its icon.
- [ ] **14.4 Persistence.** Reload the page and open another page. *Expect:* it stays collapsed, with no flash of the open sidebar. Expand it again and reload: it stays open.
- [ ] **14.5 Scroll.** At 450px window height both states scroll vertically; the logo and the avatar stay pinned.
- [ ] **14.6 Below 1024px.** The toggle is hidden. The bottom bar's **More** button opens the drawer, which always shows full labels, whatever the desktop state.
- [ ] **14.7 Resize.** Collapse on desktop, shrink below 1024px, grow again. *Expect:* it returns collapsed. The user menu (sign out) works in both states.

---

## 15. Easy-to-use changes (do these on a real phone)

Test on an actual phone if you can, ideally with the person who will use the app. Their reactions matter more than any checklist.

### 15.1 Technical parts are out of the way

- [ ] **15.1.1 Main menu.** The sidebar and the phone menu list only everyday items: Overview, Tenants, Buildings, Payments, Admins, Settings. **Payment numbers** is not there.
- [ ] **15.1.2 Where it lives.** *Do:* open Settings. *Expect:* a card "Payment numbers" with an **Advanced** tag, and it opens the paybill/till set-up. While on that page, "Settings" is highlighted in the menu.
- [ ] **15.1.3 No jargon on daily screens.** Walk through Overview, Tenants, Payments and a tenant page. *Expect:* none of the words Daraja, shortcode, Strict, Balanced, fingerprint or "reconcile". Till and paybill numbers appear only as plain labels (for example "Till 600222").
- [ ] **15.1.4 Renamed headings.** Payments shows "Money received, whose is it?" (paybill payments with an unknown account), "Payments waiting to be matched to a tenant" (till payments), and "Till money this month" with Received / Matched / Not matched yet. Automatic matches say "Matched automatically".
- [ ] **15.1.5 Friendly refresh messages.** With no keys saved, press Refresh. *Expect:* "Automatic payment checking isn't set up yet. Ask your administrator…", not a technical message.
- [ ] **15.1.6 Forms.** The building form asks "Rent is paid to" with "Choose the M-Pesa number". The tenant form for a paybill building says "Account number"; for a till building it explains in one sentence that there is no account number.

### 15.2 Home screen: "Today"

- [ ] **15.2.1 Three cards.** Overview opens with a **Today** section of three big cards, each with a single large button: tenants who haven't paid, payments that need a tenant, and money received this month.
- [ ] **15.2.2 Owing.** With tenants who haven't paid, the card says "N tenants haven't paid yet" and "KES X still to collect". **See who owes** opens Tenants already filtered to **Owing**. When nobody owes, the card says "All paid up".
- [ ] **15.2.3 Matching.** With unmatched payments (paybill or till) the card says "N payments need a tenant" with the amount. **Match payments** jumps to the matching section on Payments. With none, it says "Nothing to match".
- [ ] **15.2.4 Received.** The third card shows this month's total and "NN% of KES X expected".
- [ ] **15.2.5 Numbers agree.** The counts on the cards match the Tenants "Owing" chip and the Payments page.
- [ ] **15.2.6 Details below.** The charts and tables are under a "More details" heading, and the page is not cluttered.

### 15.3 Easy to read and tap

- [ ] **15.3.1 Text size.** Compared with before, normal text is a little larger. Press **Bigger text** in the top bar: all text, including small labels, becomes clearly larger and nothing is cut off or overlapping on a 360px phone. The button now says **Normal text**; pressing it returns to normal.
- [ ] **15.3.2 Remembered.** Reload and open other pages. *Expect:* the choice sticks, with no flash of small text. It also applies after signing out and in on the same phone.
- [ ] **15.3.3 Bottom bar.** On a phone (below 1024px) there are four big labelled buttons at the bottom: **Home, Tenants, Payments, More**. The current one is highlighted. The Payments button shows a red number when payments are waiting to be matched.
- [ ] **15.3.4 More.** *Do:* tap **More**. *Expect:* the full menu slides in, scrolls, and has Buildings, Admins and Settings. Choosing an item closes it.
- [ ] **15.3.5 Nothing hidden behind the bar.** Scroll to the very bottom of long pages (Tenants, Payments, a tenant page). *Expect:* the last item and the page's buttons are fully visible above the bar. Notification messages appear above the bar, not under it.
- [ ] **15.3.6 Desktop unchanged.** At 1024px and wider the bottom bar is hidden and the sidebar and the Hide menu / Show menu button work as in section 14.
- [ ] **15.3.7 Big enough to tap.** On a phone, every button, dropdown and text box is at least about 44px tall, and tapping a field does not make the page zoom in.
- [ ] **15.3.8 Contrast.** Grey helper text is easy to read outdoors or with the brightness low.
- [ ] **15.3.9 Words with icons.** Every icon button has a word beside it (Bigger text, Hide menu, Home, More…). Nothing relies on an icon alone.

### 15.4 Watch someone use it

Ask the person to do these five jobs without help, and write down where they hesitate:

1. Find out who has not paid this month.
2. Find a particular tenant and see their payments.
3. Match a till payment to the right tenant.
4. Add a new tenant.
5. Make the text bigger.

---

## Useful queries

```sql
-- Where did each payment go?
SELECT p.mpesa_receipt, p.amount, p.status, p.source, s.number AS shortcode, p.bill_ref, t.name AS tenant
FROM payments p
LEFT JOIN shortcodes s ON s.id = p.shortcode_id
LEFT JOIN tenants t ON t.id = p.tenant_id
ORDER BY p.paid_at DESC;

-- Months each payment covered
SELECT p.mpesa_receipt, a.period, a.amount
FROM payment_allocations a JOIN payments p ON p.id = a.payment_id
ORDER BY p.paid_at, a.period;

-- Tenants and which paybill/till they belong to
SELECT t.name, t.account_ref, b.name AS building, s.type, s.number
FROM tenants t JOIN buildings b ON b.id = t.building_id LEFT JOIN shortcodes s ON s.id = b.shortcode_id;

-- How each payment was matched
SELECT p.mpesa_receipt, p.amount, p.status, p.match_method, p.match_reason, t.name AS tenant
FROM payments p LEFT JOIN tenants t ON t.id = p.tenant_id ORDER BY p.paid_at DESC;

-- What the app has learned about payers
SELECT t.name AS tenant, a.payer_name, a.masked_msisdn, a.confirmed_count, a.blocked
FROM payer_aliases a JOIN tenants t ON t.id = a.tenant_id;
```

Local: `bun run db:studio:dev`. Production: `wrangler d1 execute DB --remote --command "<query>"`.

### Clean up test data

Delete in this order (foreign keys):

```sql
DELETE FROM payment_allocations;
DELETE FROM payments;
DELETE FROM tenants;
DELETE FROM buildings;
DELETE FROM shortcodes;
```

Do **not** run this against production once you have real data.