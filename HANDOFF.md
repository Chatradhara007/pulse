# Handoff: branch `payment-ready`

For whoever pulls this and puts it live. Built on `feature/host-plans` at `8ceaaa4` (the deployed branch),
so merging it there is a fast-forward. No keys or secrets are in this branch.

## 1. Why this should go live soon

The site built from `feature/host-plans` learns about a payment only from Razorpay's webhook. If that
one message is lost, **a host pays and gets no access**. This branch fixes that.

## 2. Pull and merge

```bash
git fetch origin
git checkout feature/host-plans && git pull
git merge --ff-only origin/payment-ready   # if this refuses, someone has pushed since: merge normally and re-run the tests
```

Do not push to the deployed branch until step 3.1 is done on the live database.

## 3. Integrate, in this order

The old website keeps working after the database update, so doing the database first is safe.
The new website does **not** work before it (announcements and payment pages would fail).

### 3.1 Database
```bash
npx supabase db push
```
New in this branch:

| Migration | What it does |
|---|---|
| `20261211000100_payment_safety` | Reconcile column, `payment_issues` table, plan starts at payment time, 5-minute cron sweep |
| `20261211000200_payment_events` | `razorpay_events` log, revoke plan on refund or lost dispute |
| `20261211000300_host_phone_10_digits` | Host WhatsApp number must be 10 digits |
| `20261211000400_announce_to_new_entrants` | Announcements also reach players who register later |

### 3.2 Edge functions
```bash
npx supabase functions deploy
```
`razorpay-reconcile` is new. `razorpay-webhook` and `send-email` changed. `supabase/config.toml` turns the
gateway JWT check off for these; do not turn it on.

### 3.3 Secrets (names only; enter the values yourself)

| Where | Names |
|---|---|
| Supabase secrets | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `JOB_SECRET`, `SITE_URL`, `RESEND_API_KEY`, `EMAIL_FROM` |
| Supabase vault | `project_url`, `job_secret` (same value as `JOB_SECRET`) |
| Vercel | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `NEXT_PUBLIC_SITE_URL` (plus the existing Supabase ones) |

- The Razorpay keys are needed in **both** Supabase and Vercel.
- `SITE_URL` = `https://www.playonpulse.com`; `EMAIL_FROM` = `PULSE <no-reply@playonpulse.com>`.
  The domain is already verified in the PULSE Resend account.
- Without the two vault secrets, the payment sweep **and all emails stop silently**.
- `NEXT_PUBLIC_DEV_LOGIN` must **not** be set on the live site.

### 3.4 Website
Merge and push so Vercel deploys. `web/public/pulse-ball.png` is the logo the emails load.

### 3.5 Razorpay webhook
URL `https://<project-ref>.supabase.co/functions/v1/razorpay-webhook`, with these events:
`payment_link.paid`, `refund.processed`, `payment.dispute.created`, `payment.dispute.lost`.
Test Mode and Live Mode each need their own.

### 3.6 Check it
Run the **go-live check** in [docs/RAZORPAY_SETUP.md](docs/RAZORPAY_SETUP.md) (step 5). All of it must pass.
Then one real payment, check Host access and the email, and refund it in full: the plan should end.

## 4. What changed

**Payments never get lost**
- Three ways a payment reaches PULSE: webhook, the return page asking Razorpay, and a 5-minute sweep.
- One plan per payment; only captured money counts; plan starts when the host paid.
- Full refund or lost chargeback ends the plan. Wrong amount, double payment, partial refund and disputes
  are emailed to admins once and listed in `/admin/hosts` → Payment problems.
- Payment links expire after 2 days. Links from other sites on the same Razorpay account are ignored.
- The top bar shows **Host** right after payment.

**Forms**
- Host WhatsApp number: `+91` prefix, exactly 10 digits.
- Entry fee and team boxes: the `0` can be deleted; fees are no longer limited to multiples of 100.

**Emails**
- PULSE look for every email (dark header, ball logo, volt button); payment email is a receipt.
- Sender and header say `PULSE`.

**Announcements**
- Toggle "Also send to players who register later", on by default.

**Clean-up**
- Removed 368 files: a copy of the whole project that had been committed inside `pulse/`.
  The rating engine in `pulse/` is untouched.

## 5. What was tested (on a local Supabase, Razorpay Test Mode)

| Test | Result |
|---|---|
| Database tests | 795 run; 2 files fail locally (below). Payment, host plan and announcement tests pass |
| Webhook with signed imitation messages (bad signature, wrong amount, repeat, refund, dispute, uncaptured) | 19 of 19 |
| Real test-card payments through the website | Plan switched on, by the return page and by the sweep |
| Real emails through Resend from `playonpulse.com` | Delivered to Gmail |
| Plan limits: 2 tournaments one at a time, then access removed | Pass |
| Typecheck, production build | Pass |

The two local failures: `06_tournament_day` expects a `net.calls` table the local stack does not have;
`26_in_app_notifications` test 8 counts every notification, including rows left from manual testing.

## 6. Not tested / not done

- **Razorpay's own webhook has never reached PULSE** (only a temporary tunnel was available). Confirm it
  on the live Supabase: after a test payment, `razorpay_events` should have a row.
- Real refunds and chargebacks (only imitated).
- No load test.
- Razorpay requires **Contact us, Terms, Privacy and Refunds** pages before it gives live keys. They are not built.
- No pop-up after payment explaining the plan rules (the email does).
- **Never use test keys on the public site**: anyone could get host access with the test card.
- Pre-existing, not fixed: `npm run lint` errors (21) and 2 type errors in `supabase/functions/_shared/pulse`
  under `deno check`, so some CI checks stay red.
- Stray files at the repo root from earlier commits (`pulse-*.patch`, `footer.tsx`, `page.tsx`, `nav.tsx` and
  similar) look accidental. Left as they are.
