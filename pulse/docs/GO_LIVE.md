# Going live

Everything runs locally first (see the README). This is the checklist for putting PULSE on the internet.
**Part A is yours** (it needs your logins and card, about 30–45 minutes). **Part B is mine** (Claude runs it with what you hand over).
Nothing here touches the local setup.

---

## Part A: what you do

### A1. Supabase (the backend), about 10 minutes

1. Go to <https://supabase.com> → **Start your project** → sign in with GitHub or Google.
2. Create an **organisation** (for example "PULSE Padel") → choose the **Pro** plan ($25/month). The free plan pauses after 7 idle days, so it isn't usable for production.
3. **New project**:
   - Name: `pulse-prod`
   - Database password: click *Generate*, then save it in your password manager. You rarely need it, but you can't recover it.
   - Region: **South Asia (Mumbai) — ap-south-1** (closest to Hyderabad).
4. Wait about 2 minutes for it to start. Then send me:
   - **Project ref**: the part of the dashboard URL after `/project/`, for example `abcdxyzabcdxyz`.
   - **Access token**: avatar (top right) → *Account preferences* → *Access Tokens* → *Generate new token*, named `claude-deploy`. Send it privately and revoke it after go-live.
5. Optional but recommended: a second, **free** project named `pulse-staging` in the same region, to try changes before production.

### A2. Google sign-in (Gmail), about 15 minutes

1. Go to <https://console.cloud.google.com> → project picker → **New project** → name it `PULSE Padel` → Create.
2. **APIs & Services → OAuth consent screen** (now called *Google Auth Platform → Branding*):
   - App name `PULSE Padel`, support email = your Gmail, logo optional.
   - Audience: **External**.
   - Authorised domain: your website domain (for example `pulsepadel.in`).
   - Contact email: yours → Save.
   - **Data access / Scopes**: add `openid`, `.../auth/userinfo.email`, `.../auth/userinfo.profile`. These are basic scopes, so Google doesn't need to review them.
   - **Publish app** (Audience → *Publish*). Until you do, only listed test users can sign in.
3. **Credentials → Create credentials → OAuth client ID → Web application**:
   - Name: `PULSE web`
   - Authorised JavaScript origins: `https://<your-domain>`
   - Authorised redirect URIs: `https://<project-ref>.supabase.co/auth/v1/callback`
   - Create, then copy the **Client ID** and **Client secret**.
4. In **Supabase dashboard → Authentication → Sign In / Providers**:
   - **Google** → Enable → paste the Client ID and Client secret → Save.
   - **Email** → turn **off** "Enable email provider" (Gmail only, no passwords).
5. **Authentication → URL Configuration**:
   - Site URL: `https://<your-domain>`
   - Redirect URLs: add `https://<your-domain>/auth/callback`

### A3. Email sending (Resend), about 10 minutes plus DNS wait

Partner requests and confirmations are sent from your domain.

1. Sign up at <https://resend.com> (free: 3,000 emails/month and 100/day; Pro is $20 if you outgrow it).
2. **Domains → Add domain** → `<your-domain>` → region **ap-south-1** if offered.
3. Resend shows 3–4 DNS records (MX, TXT for SPF, TXT for DKIM). Add them exactly at your domain registrar (GoDaddy, Namecheap, Cloudflare and so on). They usually verify within an hour.
4. **API Keys → Create** → name `pulse-prod`, permission *Sending access* → send me the key privately.
5. Tell me the "from" address you want, for example `PULSE Padel <no-reply@pulsepadel.in>`.

### A4. Website hosting (Vercel), about 10 minutes

1. Push this repository to GitHub (or tell me to: I'll push the `website` branch when you say so).
2. <https://vercel.com> → sign in with GitHub → **Add New → Project** → import `vijayaakash723-art/pulse`.
3. **Root Directory: `web`**. Framework: Next.js (auto-detected).
4. **Environment variables** (Production):
   - `NEXT_PUBLIC_SUPABASE_URL` = `https://<project-ref>.supabase.co`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` = Supabase → *Project Settings → API Keys* → the **publishable / anon** key (never the secret / service_role key)
   - **Do not** set `NEXT_PUBLIC_DEV_LOGIN`. It enables test accounts and must never exist in production.
5. Deploy. Then **Settings → Domains** → add `<your-domain>` and follow Vercel's DNS instructions.
6. Plan: Vercel's free Hobby plan is non-commercial only. Once you charge entry fees through PULSE or run it as a business, switch to **Pro** ($20/month).

### A5. Tell me who the Admin is

Send me the Gmail address (or addresses) that should have full Admin access. Admin can only be granted by SQL, never from the website.

---

## Part B: what Claude runs

With the project ref, access token, Resend key and admin Gmail:

```bash
# 1. connect this repo to the production project
npx supabase login --token <access-token>
npx supabase link --project-ref <project-ref>

# 2. schema, security rules, functions, cron jobs (NOT the local test seed)
npx supabase db push

# 3. secrets the database uses to call Edge Functions
#    (SQL editor or psql; generate a long random JOB_SECRET first)
select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
select vault.create_secret('<random JOB_SECRET>', 'job_secret');

# 4. secrets the functions read
npx supabase secrets set JOB_SECRET=<same random value> \
  SITE_URL=https://<your-domain> RESEND_API_KEY=<resend key> \
  EMAIL_FROM="PULSE Padel <no-reply@<your-domain>>"

# 5. deploy the rating engine and email sender
npx supabase functions deploy rating-job send-email

# 6. the Admin (SQL only, by design), then check it
insert into public.admins (email, note) values ('<admin gmail>', 'owner');
```

Then a production smoke test, done together:

1. Open the site → **Continue with Google** with the Admin Gmail → the **Admin** tab appears.
2. Admin → Hosts → grant host access to a second Gmail → sign in with that Gmail → the **Host** tab appears.
3. As host: create a small test tournament → open registration.
4. As two real players: register as a team → the partner request email arrives from your domain → accept → both confirmation emails arrive.
5. Host: add a match, score it live on a phone while someone watches the public match page.
6. Host: complete → submit. Admin: recognise → Admin overview shows the rating run finishing in about a minute.
7. Delete or un-recognise the test tournament before announcing.

## After go-live

- Backups: Pro takes **daily backups** automatically (7 days kept). Do a restore test once (see RUNBOOK).
- Calibrate the engine once there's real data: spec §5.1 (gamma, tau) and the level thresholds after about 3 tournaments (Admin → Thresholds).
- Watch Admin → Overview after every event: "One scale?", failed emails, runs.
