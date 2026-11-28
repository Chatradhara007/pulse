-- New values for pickleball singles and ladder matches. Kept in their own
-- migration: Postgres only lets a new enum value be used once it is committed.
alter type public.division add value if not exists 'MS';        -- men's singles
alter type public.division add value if not exists 'WS';        -- women's singles
alter type public.match_stage add value if not exists 'ladder';
