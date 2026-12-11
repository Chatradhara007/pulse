-- Host checkout: the WhatsApp number must be exactly 10 digits.
create or replace function public.start_host_application(
  p_plan text, p_full_name text, p_phone text, p_club text, p_city text,
  p_usual_venue text default '', p_gstin text default '', p_billing_name text default '')
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  em extensions.citext := public.current_email();
  pl public.host_plans;
  -- spaces, dashes and a +91 / 91 / 0 prefix are dropped; what is left must be 10 digits
  ph text := regexp_replace(regexp_replace(coalesce(p_phone, ''), '[\s\-()]', '', 'g'), '^(\+91|91(?=[0-9]{10}$)|0(?=[0-9]{10}$))', '');
  gst text := upper(btrim(coalesce(p_gstin, '')));
  new_id uuid;
begin
  if auth.uid() is null or em is null then
    raise exception 'Please sign in with Google first.' using errcode = '42501';
  end if;
  select * into pl from public.host_plans where code = p_plan and active;
  if pl.code is null then raise exception 'That plan isn''t available.' using errcode = '22023'; end if;
  if char_length(btrim(coalesce(p_full_name, ''))) not between 2 and 100 then
    raise exception 'Please enter your full name.' using errcode = '22023';
  end if;
  if ph !~ '^[0-9]{10}$' then
    raise exception 'Please enter a 10-digit mobile number.' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_club, ''))) not between 2 and 120 then
    raise exception 'Please enter your club or organisation.' using errcode = '22023';
  end if;
  if char_length(btrim(coalesce(p_city, ''))) not between 2 and 60 then
    raise exception 'Please enter your city.' using errcode = '22023';
  end if;
  if gst <> '' and gst !~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$' then
    raise exception 'That GSTIN doesn''t look right. It has 15 characters, like 36ABCDE1234F1Z5.' using errcode = '22023';
  end if;
  if (select count(*) from public.host_applications
       where user_id = auth.uid() and created_at > now() - interval '1 day') >= 10 then
    raise exception 'Too many checkouts today. Please try again tomorrow or contact PULSE.' using errcode = 'P0001';
  end if;
  insert into public.host_applications
    (user_id, email, plan_code, amount_inr, full_name, phone, club, city, usual_venue, gstin, billing_name)
  values
    (auth.uid(), em, pl.code, pl.price_inr, btrim(p_full_name), ph, btrim(p_club), btrim(p_city),
     left(btrim(coalesce(p_usual_venue, '')), 120), gst, left(btrim(coalesce(p_billing_name, '')), 120))
  returning id into new_id;
  return new_id;
end
$$;
