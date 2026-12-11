# Razorpay setup (paid host plans)

Razorpay takes the money. PULSE switches the host plan on and emails the host.
PULSE creates each payment link itself, so nothing (products, plans, pages) is created in Razorpay.

**Never commit keys or secrets.** Locally they go in `web/.env.local` (git ignores it). Live, they go
straight into Vercel and Supabase.

## How a payment reaches PULSE (three ways, any one is enough)

1. **Webhook:** Razorpay sends `payment_link.paid` to the `razorpay-webhook` function.
2. **Return page:** when the host comes back to `/host/register/done`, the page asks Razorpay
   directly through `razorpay-reconcile`.
3. **Sweep:** every 5 minutes the database asks `razorpay-reconcile` to check recent unpaid checkouts
   (every 5 min in the first hour, then hourly, for 3 days; payment links expire after 2 days).

All three end in `activate_host_subscription`, which records each payment once, checks the amount
and starts the plan **at the time the host paid**. Only **captured** payments count (an authorized
payment that is never captured is refunded by Razorpay after 3 days). Wrong amounts, second payments for a paid
checkout and other problems are listed in `/admin/hosts` → **Payment problems** and emailed to
every admin, once.

## Values

| Name | Where it comes from | Where it goes |
|---|---|---|
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Razorpay → Account & Settings → API Keys | **Vercel and Supabase** (both) |
| `RAZORPAY_WEBHOOK_SECRET` | make up a long random string; same string in Razorpay | Supabase |
| `NEXT_PUBLIC_SITE_URL` | the live website address, e.g. `https://pulsepadel.in` | Vercel |
| `SITE_URL` | same address (used for links in emails) | Supabase |
| `RESEND_API_KEY`, `EMAIL_FROM` | Resend, with your domain verified | Supabase |
| `JOB_SECRET` | a long random string | Supabase, and in the database vault (below) |

Keys starting `rzp_test_` are test keys. Keys starting `rzp_live_` take real money.
**Never put test keys on the public site**: anyone could get host access with Razorpay's test card.

```bash
npx supabase secrets set RAZORPAY_KEY_ID=... RAZORPAY_KEY_SECRET=... RAZORPAY_WEBHOOK_SECRET=... \
  JOB_SECRET=... SITE_URL=https://<domain> RESEND_API_KEY=... EMAIL_FROM="PULSE <no-reply@<domain>>"
```

The database calls the functions (sweep, emails) using two vault secrets. **Without them the sweep and
all emails stop silently.** Run once in the Supabase SQL editor:

```sql
select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
select vault.create_secret('<same JOB_SECRET as above>', 'job_secret');
```

## Deploy (this order)

1. `npx supabase db push` — database first. If the website goes first, the payment pages break.
2. `npx supabase functions deploy` — deploys all functions with the settings in `supabase/config.toml`
   (`razorpay-webhook`, `razorpay-reconcile` and `send-email` must have the gateway JWT check OFF;
   step 5 checks it).
3. Set the secrets and vault values above.
4. Add the Vercel values, then deploy the website.
5. **Go-live check** (all must pass):

```bash
U=https://<project-ref>.supabase.co/functions/v1
# webhook reachable and checking signatures: must print 400 (401 = JWT check is on: redeploy it with --no-verify-jwt)
curl -s -o /dev/null -w "%{http_code}\n" -X POST $U/razorpay-webhook -H "X-Razorpay-Signature: x" -d '{}'
# reconcile reachable with Razorpay keys set: must print {"checked":...}
curl -s -X POST $U/razorpay-reconcile -H "x-job-secret: <JOB_SECRET>"
```

```sql
-- must return 2 rows (project_url, job_secret)
select name from vault.decrypted_secrets where name in ('project_url', 'job_secret');
-- the sweep is scheduled and has run successfully (wait 5 minutes after deploying)
select status, start_time from cron.job_run_details d join cron.job j using (jobid)
 where j.jobname = 'razorpay-reconcile' order by start_time desc limit 3;
-- emails are leaving (no 'failed' rows piling up)
select status, count(*) from public.email_outbox group by status;
```

## Webhook (Razorpay → Account & Settings → Webhooks → Add New Webhook)

- URL: `https://<project-ref>.supabase.co/functions/v1/razorpay-webhook`
- Secret: the `RAZORPAY_WEBHOOK_SECRET` string
- Events (tick these four):
  - `payment_link.paid`: switches the plan on
  - `refund.processed`: a full refund ends the plan; a partial refund alerts the admins
  - `payment.dispute.created`: alerts the admins (the plan stays on)
  - `payment.dispute.lost`: ends the plan
- Alert email: one someone reads (Razorpay disables a webhook that fails for 24 hours and emails you)
- **Test Mode and Live Mode each need their own webhook.** Payments still reach PULSE through the
  return page and the sweep if the webhook is wrong, but set it up: it is the fastest path.
- Payment links from other sites on the same Razorpay account are ignored safely.

## Test (Test Mode, never on the public site)

Buy a plan with card `4100 2800 0000 1007`, any future expiry, any CVV, any 6-digit OTP
(webhook form OTP in test mode: `754081`). The return page shows "You're a host", the plan shows
on `/host`, the email arrives. Test Mode allows only 30 payment links.

## Going live

1. Finish KYC in Razorpay.
2. Razorpay gives live keys only after it checks the website: links to About us, Contact us, Pricing,
   Terms, Privacy and Refunds, a sample invoice, and a test login (a spare Google account).
   PULSE has About (`/about`) and Pricing (`/host/register`). **Contact us, Terms, Privacy and
   Refunds pages still need to be added.**
3. Generate live keys, add the webhook again in Live Mode, replace the keys in **Vercel and Supabase**.
4. Check **Payments → Capture settings** in Razorpay: payments must be captured automatically.
5. Make one real payment, check the plan and email, then refund it in full from the Razorpay
   dashboard: the plan must end and the admins get an email (this also proves the refund webhook).

## What Razorpay sent

Every signed webhook is kept once in the `razorpay_events` table (event, payment id, what PULSE did),
readable by admins in the Supabase dashboard:

```sql
select received_at, event, payment_id, result from public.razorpay_events order by received_at desc limit 20;
```

## If someone paid but has no plan

It should fix itself within minutes (sweep). If not: `/admin/hosts` → **Payment problems** says why.
Check the payment in the Razorpay dashboard, then **Mark paid** under "Checkouts not paid yet"
(only after confirming the money arrived), or refund a double payment.
