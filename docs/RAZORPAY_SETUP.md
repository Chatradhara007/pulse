# Razorpay setup (paid host plans)

Razorpay takes the money and tells PULSE it was paid. PULSE switches the plan on and emails the host.
PULSE creates each payment link itself, so nothing (products, plans, pages) is created in Razorpay.

**Never commit keys or secrets.** Locally they go in `web/.env.local` (git ignores it). Live, they go
straight into Vercel and Supabase.

## Values

| Name | Where it comes from | Where it goes |
|---|---|---|
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Razorpay → Accounts & Settings → API Keys | Vercel |
| `NEXT_PUBLIC_SITE_URL` | the live website address | Vercel |
| `RAZORPAY_WEBHOOK_SECRET` | make up a long random string; same string in Razorpay | Supabase secrets |
| `RESEND_API_KEY`, `EMAIL_FROM`, `SITE_URL` | Resend, with your domain verified | Supabase secrets |
| `JOB_SECRET` (+ vault `project_url`, `job_secret`) | see `GO_LIVE.md` | Supabase |

Keys starting `rzp_test_` are test keys. Keys starting `rzp_live_` take real money.

## Deploy (this order)

1. `npx supabase db push` — database first. If the website goes first, hosts can't create tournaments.
2. `npx supabase functions deploy`
3. `npx supabase secrets set ...` (values above)
4. Add the Vercel values, then deploy the website.

Without Razorpay keys the site still works: checkout saves the host's details and an admin can press
**Mark paid** in `/admin/hosts`.

## Webhook (Razorpay → Accounts & Settings → Webhooks → Add New Webhook)

- URL: `https://<project-ref>.supabase.co/functions/v1/razorpay-webhook`
- Secret: the `RAZORPAY_WEBHOOK_SECRET` string
- Event: `payment_link.paid` only
- Alert email: yours (Razorpay disables a webhook that fails for 24 hours and emails you)
- Test Mode and Live Mode each need their own webhook

## Test (Test Mode)

Buy a plan with card `4100 2800 0000 1007`, any CVV, any future expiry, any 6-digit OTP
(webhook form OTP in test mode: `754081`). The plan shows on `/host` and the email arrives.
Test Mode allows only 30 payment links.

## Going live

1. Finish KYC in Razorpay.
2. Razorpay gives live keys only after it checks the website. It asks for links to About us,
   Contact us, Pricing, Terms, Privacy and Refunds, a sample invoice, and a test login.
   PULSE has About (`/about`) and Pricing (`/host/register`). **Contact us, Terms, Privacy and
   Refunds pages still need to be added.** For the test login, give them a spare Google account.
3. Generate live keys, add the webhook again in Live Mode, replace the values in Vercel and Supabase.
4. Make one real payment, check the email, refund it from the Razorpay dashboard.

## If someone paid but has no plan

Check the webhook's delivery log in Razorpay. Then `/admin/hosts` → "Checkouts not paid yet" →
**Mark paid** (only after confirming the money arrived).
