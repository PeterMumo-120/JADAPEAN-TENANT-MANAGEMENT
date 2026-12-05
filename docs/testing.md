# Testing guide

Use this page to check the app works. For a long, tick-the-box payments checklist, see [payments-test.md](payments-test.md).

## 1. Automatic checks (30 seconds)

Run these before every push:

```bash
bun run lint
npx tsc --noEmit
```

Both should print nothing bad. The second checks the types of every file.

## 2. Look-and-feel checks

| Check | Where | Expect |
|---|---|---|
| Card buttons line up | Dashboard, the three **Today** cards | The three buttons sit at the same height at the bottom of their cards, whatever the text above |
| Shortcode buttons fit | Settings > Payment numbers. Resize the browser to 1024, 1100 and 1200 px wide | Every label (for example **Re-register Pull**) stays inside its button. Long labels wrap onto two lines |
| Narrow phone | Payments page at about 375 px | The tabs, filters and rows do not push the page sideways |

## 3. Pretend a payment arrives (no Safaricom needed)

Create a test tenant first: building **Test Court**, tenant **Jane Test**, rent **10000**, account number **TC-A1**, on a paybill whose Environment is **Sandbox** (the IP check is skipped for sandbox).

Then send a fake webhook from a terminal:

```bash
APP=http://localhost:3000
SECRET=your-MPESA_CALLBACK_SECRET
curl -X POST "$APP/api/c2b/$SECRET/confirmation" -H "Content-Type: application/json" -d '{
  "TransactionType":"Pay Bill","TransID":"TEST'$RANDOM'","TransTime":"20261127101500",
  "TransAmount":"10000","BusinessShortCode":"174379","BillRefNumber":"TC-A1",
  "MSISDN":"2547 ***** 126","FirstName":"JANE","MiddleName":"","LastName":"TEST"
}'
```

**Expect:** `{"ResultCode":"0","ResultDesc":"Accepted"}`, and the payment on **Payments**.

| # | What to do | Expect |
|---|---|---|
| 1 | Send with `BillRefNumber` `TC-A1` | Matched to Jane. She shows **Paid** |
| 2 | Send with `tc a1` | Still matches (case, spaces and dashes are ignored) |
| 3 | Send with `NOPE-99` | Appears under **Money received, whose is it?** |
| 4 | Send the **same `TransID`** twice | Both answer Accepted, only **one** payment is stored |
| 5 | Change the secret in the address | HTTP **403**, nothing stored |

## 4. Testing the All transactions tab

Make a handful of payments first (the steps above), including one matched, one unmatched and one you **Ignore** from the To do tab.

| # | What to do | Expect |
|---|---|---|
| 1 | Open **Payments** and click **All transactions** | A list of every payment, newest first, with a count and a total |
| 2 | Set **Status** to **Ignored** and press **Apply filters** | Only ignored payments. The address now contains `status=ignored` |
| 3 | Press **Restore to To do** on one | A toast says it moved. It disappears from this filter and appears on the **To do** tab |
| 4 | Filter **Status: Matched** and **How: Account number** | Only payments matched by account number |
| 5 | Pick a **Paybill or till** | Only that number's payments |
| 6 | Pick a **Building** | Only payments for that building's tenants |
| 7 | **When: This month**, then **Last month** | The list and total change. Rows are inside the month (Nairobi time) |
| 8 | Fill **From date** and **To date** | Only payments between the two days, inclusive |
| 9 | Type a receipt code, payer name, account number or tenant name in **Search** | The matching rows only |
| 10 | Press **Clear filters** | Everything is back |
| 11 | Click **Details** on a row | Receipt, payer name, account typed, how it arrived, and the raw message |
| 12 | More than 25 payments: use **Older** and **Newer** | The page number changes and filters are kept |
| 13 | Copy the address of a filtered view into a new tab | The same filtered list opens |
| 14 | Filter to something that matches nothing | "Nothing matches these filters" |

## 5. Testing the sync and the cron

- **Sync by hand:** `curl -X POST "$APP/api/cron/sync" -H "Authorization: Bearer $CRON_SECRET"`. Running it twice should give `inserted: 0` the second time.
- **Cron:** see [cron.md](cron.md), section 7.
- **Refresh button:** on **Payments**, press **Refresh**. Within the cooldown (60 seconds by default) it says "Already up to date".

## 6. Cleaning up after testing

Test payments are real rows. Before real use, either start from a new database (delete `dev.db` and migrate again), or delete them in `bun run db:studio:dev` (delete from `payment_allocations`, then `payments`, then reset the test tenants' `paid_through` and `credit_balance`).
