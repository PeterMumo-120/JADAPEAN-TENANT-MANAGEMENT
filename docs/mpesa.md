# Connecting M-Pesa

This page explains how the app learns about payments from Safaricom, and how to connect a paybill or till: first in **Sandbox** (pretend money), then **Live**.

## 1. The idea

The app only **tracks** payments. Tenants pay your paybill or till as normal. The app learns about it in two ways, both through Safaricom's developer platform, **Daraja**.

| Way | Daraja name | What it does |
|---|---|---|
| **Webhook** | C2B (Customer to Business) | Safaricom posts each payment to the app as it happens. The fast path |
| **Pull** | Pull Transactions | The app asks for the last 48 hours of payments. The safety net, used by **Refresh**, page opens and the cron |

You can have **many** paybills and tills. Each one has its own Daraja keys, saved in the app. All of them share **one** pair of webhook addresses, because every payment message says which number it belongs to.

### Paybill or till?

| | Paybill | Till (Buy Goods) |
|---|---|---|
| Payer types an account number | Yes | No |
| How the app finds the tenant | The account number | The payer's name, partial phone number and amount |
| Tenant setup | Give each tenant an **account number** | Nothing to type. The app suggests, and you confirm |

## 2. Safaricom's rules to remember

- **Amounts are whole shillings.**
- **Phone numbers are masked** in payment messages. Never use one to identify a person on its own.
- **A failed webhook is never retried.** Pull is the only recovery, which is why the cron exists.
- **Webhook addresses must not contain** `mpesa`, `m-pesa`, `safaricom`, `exe`, `exec`, `cmd`, `sql` or `query`. This includes your app's domain name and your `MPESA_CALLBACK_SECRET`. A hex secret (`openssl rand -hex 24`) is always safe.
- **Live addresses must be https.** Sandbox allows http.
- **Access tokens last about an hour.** Making a new token invalidates the old one. If you create a token by hand in Postman while the app has one saved, you may see `Invalid Access Token` for a short while. The app retries once with a fresh token.

The two addresses the app registers are:

```
{APP_URL}/api/c2b/{MPESA_CALLBACK_SECRET}/confirmation
{APP_URL}/api/c2b/{MPESA_CALLBACK_SECRET}/validation
```

The secret in the address is the lock. Anyone calling with a wrong secret gets a 403. For live shortcodes, the app also refuses callers that are not on Safaricom's list of IP addresses. Sandbox skips the IP check so you can test with curl.

## 3. Part A: Sandbox setup

### A1. Daraja account and app
1. Sign up at the Daraja developer portal and log in.
2. **My Apps** > **Add a new app**. Name it, for example, `rent-sandbox`.
3. Tick **only** these two products:
   - **M-Pesa Sandbox** (gives you the webhook registration)
   - **Pull Transactions API Sandbox**
4. Open the app and copy the **Consumer Key** and **Consumer Secret**.

### A2. Set the app's variables
Make sure `APP_URL` and `MPESA_CALLBACK_SECRET` are set (see [env.md](env.md)). `SHORTCODE_ENC_KEY` must also be set, because the Consumer Secret is encrypted before saving.

`APP_URL` must be reachable from the internet. On your own computer, use a tunnel such as `cloudflared tunnel --url http://localhost:3000`, and set `APP_URL` to the address it gives you. Restart the app after changing `.env`.

### A3. Add the paybill in the app
**Settings > Payment numbers > Add**, then fill in:

| Field | Sandbox value |
|---|---|
| Name | Anything, for example `Sandbox paybill` |
| Type | Paybill |
| Paybill number | `174379` (the shared sandbox number). If registration or the simulator rejects it, use the shortcode the Daraja Simulator shows for your app |
| Environment | **Sandbox** |
| Consumer key / secret | From step A1 |
| Nominated number | `254708374149` |

Save, then use the buttons on the card:

1. **Test keys**: checks Daraja accepts your key and secret.
2. **Register URLs**: registers the webhook with Safaricom. In sandbox you can repeat it as often as you like.
3. **Register Pull**: registers for Pull. It needs a public **https** `APP_URL` and refuses `http://localhost`.

**Expect:** a success message after each. Pull registration answers `1000` (registered) or `1001` (already registered). Both are fine.

### A4. Make a pretend payment
1. In the Daraja portal, open **Simulator > C2B > Simulate Transactions**.
2. Use Command ID `CustomerPayBillOnline`, Msisdn `254708374149`, any amount, and a **Bill Ref Number** equal to a tenant's account number.
3. **Expect:** within seconds the payment appears on **Payments**, matched to that tenant.
4. Press **Refresh**. **Expect:** it is **not** stored a second time.
5. Simulate a payment with a made-up account number. **Expect:** it appears in **Money received, whose is it?**

### Things that are normal in sandbox
- The sandbox number is shared by every developer. You will see **strangers' test payments** after a sync. They show up as unmatched. That is not a bug. Use **Ignore** on them (you can restore them later under All transactions).
- Simulation exists only in sandbox. Live needs a real phone paying a real number.

## 4. Part B: Going live

### Requirements
- A live **Paybill or Till** with Safaricom (to apply: `M-PESABusiness@Safaricom.co.ke`).
- An existing live **C2B integration** (Safaricom lists this as a requirement for Pull).
- Access to the **M-Pesa Organization Portal** as a Business Administrator or Business Manager. The portal user needs a Safaricom phone number, because the go-live code is sent there.

### Steps
1. On the Daraja portal open the **Go Live** tab.
2. Give your shortcode, your organisation name (short, no symbols) and your M-Pesa portal username (case-sensitive).
3. Enter the one-time code sent to the portal user's phone.
4. Wait for approval. You receive **production** keys.
5. In the app, **Settings > Payment numbers > Add** a new entry (or edit the sandbox one): set **Environment** to **Production** and enter the **production** keys. Use your real paybill or till number.
6. Make sure `APP_URL` is your real **https** address.
7. Press **Register URLs**.

> **Warning: live URL registration is effectively one-time.** To change the addresses later you must delete them in the Daraja portal (**Self Services > URL Management**), which needs approval from **two** operators on the M-Pesa org portal, or an email to `apisupport@safaricom.co.ke`. The error `Urls are already registered` means exactly this. Decide your `APP_URL` and `MPESA_CALLBACK_SECRET` carefully **before** you register.

8. Press **Register Pull** with the real **nominated number**. That is the Safaricom number tied to your organisation account (find it under the shortcode's details in the M-Pesa portal).
9. **Clean the database.** Delete any sandbox test payments before real use.
10. **Pay one small real amount** from a real phone, then check that:
    - it arrived by webhook and is stored once,
    - **Refresh** and the next cron do not create a duplicate,
    - the payer name was captured (if Safaricom gave it),
    - the account number is saved exactly as typed.

### Go-live checklist
- [ ] Production keys saved, **Environment = Production**
- [ ] `APP_URL` is https and has no blocked words
- [ ] `MPESA_CALLBACK_SECRET`, `CRON_SECRET` and `SHORTCODE_ENC_KEY` are set
- [ ] **Register URLs** succeeded (one time)
- [ ] **Register Pull** succeeded with the real nominated number
- [ ] Sandbox data removed
- [ ] The cron trigger is listed (see [cron.md](cron.md))
- [ ] One real payment worked end to end

## 5. Reading the Payment numbers screen

Each card shows the number, its type and environment, and whether URLs and Pull are registered. If a sync fails, the card shows the last error in plain words. The buttons are:

| Button | Does |
|---|---|
| Test keys | Asks Daraja for a token to prove the key and secret work |
| Register / Re-register URLs | Tells Safaricom where to send webhooks |
| Register / Re-register Pull | Tells Safaricom to allow Pull for this number (needs a nominated number) |

## 6. Common errors

| Error | What to do |
|---|---|
| `400.003.02 Invalid ValidationURL, URL has the word MPESA` | A blocked word is in `APP_URL` or the secret. Change it. Tunnel names sometimes contain one |
| `404.001.04 Invalid Authentication Header` | Wrong HTTP method (only the token call is GET) |
| `401.001` or `404.001.03 Invalid Access Token` | Token expired, wrong key or secret, or another token was created. The app retries once. If it persists, re-check the keys |
| `400.002.05 Invalid Request Payload` | A misspelled or malformed field |
| `500.003.1001 Service is currently unreachable` | A temporary Safaricom problem. Wait a minute and retry once |
| `500.003.1001 Urls are already registered` | Live only. Delete them in the Daraja portal first |
| `500.003.02 Spike arrest` | Too many requests too quickly. Wait |
| Pull `1001` | Already registered, or no transactions in the window. Not an error |
| Pull `400.001` | The shortcode is not registered for Pull, or is mistyped |
| Webhook returns **403** | Wrong secret in the address, or (live) the caller is not a Safaricom IP |
| "Couldn't decrypt the saved secret" | `SHORTCODE_ENC_KEY` changed. Re-enter the secret on the number's Edit page |

## 7. Support

`apisupport@safaricom.co.ke`, the Daraja incident-management page, and the chatbot inside the Daraja portal.
