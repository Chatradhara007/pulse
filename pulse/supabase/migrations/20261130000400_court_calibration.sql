-- M4 · Court camera calibration (build plan §6, §9.1; vulnerability V2).
--
-- One court_calibration.v1 record per fixed camera (contracts/ingest.py:
-- CourtCalibration). Stored on the court so every match filmed there reuses it.
-- Re-calibrate when the camera moves.

alter table public.tournament_courts
  add column calibration   jsonb,
  add column calibrated_at timestamptz,
  add column camera_note   text check (camera_note is null or char_length(camera_note) <= 300);

-- Host or admin saves a calibration. The shape is checked here; the numbers are
-- checked by the pipeline (reprojection error gate).
create function public.set_court_calibration(p_court uuid, p_calibration jsonb, p_note text default null)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  c public.tournament_courts;
  h jsonb := p_calibration -> 'H';
begin
  select * into c from public.tournament_courts where id = p_court;
  if c.id is null then raise exception 'Court not found.' using errcode = 'P0001'; end if;
  perform public.require_host_of(c.tournament_id, true);
  if p_calibration is null or jsonb_typeof(p_calibration) <> 'object'
     or coalesce(p_calibration -> 'stamp' ->> 'contract', '') <> 'court_calibration.v1' then
    raise exception 'This is not a court_calibration.v1 record.' using errcode = '22023';
  end if;
  if jsonb_typeof(h) <> 'array' or jsonb_array_length(h) <> 3
     or exists (select 1 from jsonb_array_elements(h) r where jsonb_typeof(r) <> 'array' or jsonb_array_length(r) <> 3) then
    raise exception 'H must be a 3x3 matrix.' using errcode = '22023';
  end if;
  if jsonb_typeof(p_calibration -> 'reproj_error_m') <> 'number' then
    raise exception 'reproj_error_m is required.' using errcode = '22023';
  end if;
  update public.tournament_courts
     set calibration = p_calibration, calibrated_at = now(), camera_note = coalesce(p_note, camera_note)
   where id = p_court;
  perform public.write_audit('set_court_calibration',
    jsonb_build_object('court', p_court, 'reproj_error_m', p_calibration -> 'reproj_error_m'), '');
end
$$;
revoke execute on function public.set_court_calibration(uuid, jsonb, text) from public, anon;
grant execute on function public.set_court_calibration(uuid, jsonb, text) to authenticated, service_role;
