-- New status values. Kept in their own migration: Postgres can't use an enum
-- value in the same transaction that adds it.

-- A team that registered (or was accepted) after the category filled up.
alter type public.entry_status add value if not exists 'waitlisted';

-- A tournament called off by its host or the admin. Nothing in it is rated.
alter type public.tournament_status add value if not exists 'cancelled';
