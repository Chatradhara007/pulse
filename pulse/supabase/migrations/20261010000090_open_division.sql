-- "Open" categories: any gender combination (e.g. Deccan Padel Cup's
-- Advanced / Intermediate / Beginners). Own migration: Postgres can't use an
-- enum value in the same transaction that adds it.
alter type public.division add value if not exists 'OD';
