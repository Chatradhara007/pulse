-- M1 · Player fields the video pipeline needs (build plan §5, §12.3; vulnerability V9).
--
--   handedness      L / R. Forehand vs backhand and the poach bands depend on it.
--   preferred_side  D (drive, right) / R (revés, left) / F (flex). Selects the
--                   role weights. matches.a1_side…b2_side still record the side
--                   actually played in each match; this is the player's default.
--   video_consent   the player agreed to be filmed and to have stats computed.
--   guardian_consent for players under 18: a parent or guardian agreed too.
--   dossier_public  the player allows a public scouting profile. Off by default;
--                   only the player can turn it on.
--
-- Only the player sets these, through the two RPCs below. Nothing here touches
-- ratings.

alter table public.players
  add column handedness       char(1) check (handedness in ('L', 'R')),
  add column preferred_side   char(1) check (preferred_side in ('D', 'R', 'F')),
  add column video_consent    boolean not null default false,
  add column guardian_consent boolean not null default false,
  add column consent_at       timestamptz,
  add column dossier_public   boolean not null default false;

comment on column public.players.handedness is 'L or R; null = not given yet';
comment on column public.players.preferred_side is 'D drive (right), R revés (left), F flex';
comment on column public.players.video_consent is 'Agreed to filming and video stats (registration consent)';

-- How the player plays.
create function public.set_my_play_profile(p_handedness text, p_side text)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me text := public.current_player_id();
begin
  if me is null then raise exception 'Please complete your profile first.' using errcode = 'P0001'; end if;
  if p_handedness is not null and p_handedness not in ('L', 'R') then
    raise exception 'Handedness is L or R.' using errcode = '22023';
  end if;
  if p_side is not null and p_side not in ('D', 'R', 'F') then
    raise exception 'Side is D (drive), R (revés) or F (flex).' using errcode = '22023';
  end if;
  update public.players set handedness = p_handedness, preferred_side = p_side where id = me;
end
$$;
revoke execute on function public.set_my_play_profile(text, text) from public, anon;
grant execute on function public.set_my_play_profile(text, text) to authenticated;

-- Filming consent. Withdrawing consent keeps the date of the change.
create function public.set_my_video_consent(p_consent boolean, p_dossier_public boolean default false,
                                            p_guardian boolean default false)
returns void
language plpgsql security definer set search_path = ''
as $$
declare
  me text := public.current_player_id();
begin
  if me is null then raise exception 'Please complete your profile first.' using errcode = 'P0001'; end if;
  update public.players
     set video_consent    = coalesce(p_consent, false),
         dossier_public   = coalesce(p_consent, false) and coalesce(p_dossier_public, false),
         guardian_consent = coalesce(p_guardian, false),
         consent_at       = now()
   where id = me;
  perform public.write_audit('set_video_consent',
    jsonb_build_object('player', me, 'consent', coalesce(p_consent, false), 'dossier_public', coalesce(p_dossier_public, false)), '');
end
$$;
revoke execute on function public.set_my_video_consent(boolean, boolean, boolean) from public, anon;
grant execute on function public.set_my_video_consent(boolean, boolean, boolean) to authenticated;
