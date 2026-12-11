# PULSE: food partners + pickleball (phases 1–3)

## 1. Database (Supabase SQL editor), in this order, each as its own run
1. supabase/migrations/20261016000100_food.sql
2. supabase/migrations/20261017000100_food_partners.sql
3. supabase/migrations/20261018000100_pickleball.sql
4. supabase/migrations/20261019000100_pickleball_enums.sql   <- run ALONE (new enum values must commit before use)
5. supabase/migrations/20261019000200_pickleball_formats.sql

Skip any you already ran. Or with the CLI: `supabase db push`.

## 2. Emails
`supabase functions deploy send-email` (adds food_invite, food_invite_reply, ladder_challenge templates)

## 3. Web
Copy web/src over your web/src, then:
```
cd web
npm install
npm run build
npx vercel --prod
```

## Tests (optional)
`supabase test db` runs supabase/tests/database (15–18 are new; all 533 checks pass).
