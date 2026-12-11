-- Sample brands for the Brands & sponsors directory: Decathlon and sports-drink brands.
-- Contacts are each brand's own published channels, read 21 Oct 2026. They are general
-- customer/business lines, not named sponsorship managers: ask to be put through to
-- marketing or sponsorships. Safe to run again (same name = updated).
-- Run in the Supabase SQL editor AFTER the migration 20261021000300_brand_directory.sql.
insert into public.brand_directory (name, category, website, email, whatsapp, phone, contact_note, source_url) values
  ('Decathlon India', 'Sports retail & equipment', 'https://www.decathlon.in', null, '+917676798989', '+91 76767 98989',
   'Decathlon India support line (the page doesn''t say if it takes WhatsApp; call if no reply). Ask for the local store or sports-events team.',
   'https://www.decathlon.in/support/695/decathlon-sports-india-customer-support-channels'),
  ('Fast&Up', 'Sports nutrition & electrolytes', 'https://in.fastandup.com', 'customercare@fastandup.in', null, '1800 120 9656',
   'Customer care (Mon–Fri 9:30–6:30, Sat 10–2). Ask for marketing / athlete partnerships.',
   'https://in.fastandup.com/pages/contact-us'),
  ('Gatorade (PepsiCo India)', 'Sports drink', 'https://www.pepsicoindia.co.in', 'consumer.feedback@pepsico.com', null, '1800 22 4020 · +91 124 458 3550',
   'PepsiCo India consumer response team and Gurugram office. Ask to reach the Gatorade brand team.',
   'https://www.pepsicoindia.co.in/contact'),
  ('Enerzal (FDC Limited)', 'Energy & electrolyte drink', 'https://www.fdcindia.com', 'contact@fdcindia.com', null, '022 6910 7100',
   'FDC corporate office, Mumbai (makers of Enerzal). Hyderabad distributor: 040-24152071.',
   'https://www.fdcindia.com/contact'),
  ('Unived', 'Sports nutrition & electrolytes', 'https://unived.com', 'business@unived.com', '+919321149091', '+91 93211 49091 (WhatsApp)',
   'Business enquiries email; WhatsApp is their official support line.',
   'https://unived.com/blogs/articles/shopping-support-with-unived-email-whatsapp')
on conflict (name) do update set category = excluded.category, website = excluded.website, email = excluded.email,
  whatsapp = excluded.whatsapp, phone = excluded.phone, contact_note = excluded.contact_note, source_url = excluded.source_url;

select name, email, whatsapp, phone from public.brand_directory order by name;
