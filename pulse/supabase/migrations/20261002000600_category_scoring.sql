-- Hosts choose each category's scoring format (best of 3, super tie-break,
-- one set, pro set, free/Americano). Fixed once play starts in the category,
-- so a format change can never make entered scores invalid.

create or replace function public.create_tournament(
  p_name text, p_venue text, p_description text, p_starts_on date, p_ends_on date,
  p_registration_closes_at timestamptz, p_categories jsonb)
returns uuid
language plpgsql security definer set search_path = ''
as $$
declare
  t_id uuid;
  cat jsonb;
begin
  if not public.is_host() then
    raise exception 'Only hosts can create tournaments. Ask the admin for host access.' using errcode = '42501';
  end if;
  if char_length(btrim(coalesce(p_name, ''))) < 3 then
    raise exception 'Give the tournament a name.' using errcode = '22023';
  end if;
  if p_ends_on < p_starts_on then
    raise exception 'The end date is before the start date.' using errcode = '22023';
  end if;
  if p_registration_closes_at is not null and p_registration_closes_at::date > p_ends_on then
    raise exception 'Registration can''t close after the tournament ends.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_categories) <> 'array' or jsonb_array_length(p_categories) = 0 then
    raise exception 'Add at least one category.' using errcode = '22023';
  end if;

  insert into public.tournaments (name, venue, description, starts_on, ends_on, registration_closes_at, host_user)
  values (btrim(p_name), coalesce(p_venue, ''), coalesce(p_description, ''), p_starts_on, p_ends_on,
          p_registration_closes_at, auth.uid())
  returning id into t_id;

  for cat in select * from jsonb_array_elements(p_categories) loop
    insert into public.tournament_categories (tournament_id, division, level, max_teams, entry_fee, format, scoring)
    values (t_id, (cat ->> 'division')::public.division, (cat ->> 'level')::public.level,
            coalesce((cat ->> 'max_teams')::int, 16), coalesce((cat ->> 'entry_fee')::int, 0),
            coalesce(cat ->> 'format', 'groups_knockout'), coalesce(cat ->> 'scoring', 'bo3'));
  end loop;
  return t_id;
end
$$;

create function public.set_category_scoring(p_category uuid, p_scoring text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  c public.tournament_categories;
begin
  select * into c from public.tournament_categories where id = p_category for update;
  if c.id is null then raise exception 'Category not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(c.tournament_id);
  if p_scoring not in ('bo3', 'bo3_stb', 'one_set', 'pro_set', 'timed') then
    raise exception 'Unknown scoring format.' using errcode = '22023';
  end if;
  if exists (select 1 from public.matches where category_id = p_category
             and (status <> 'scheduled' or jsonb_array_length(sets) > 0)) then
    raise exception 'Matches in this category have started, so the format is fixed.' using errcode = 'P0001';
  end if;
  update public.tournament_categories set scoring = p_scoring where id = p_category;
end
$$;
revoke execute on function public.set_category_scoring(uuid, text) from public, anon;
