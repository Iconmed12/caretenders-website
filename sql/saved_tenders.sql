-- Saved tenders: a member's own bookmarked opportunities. One row per member
-- per tender. The app reads and writes this through the saved-tenders Netlify
-- function (service key), which checks the member's access token and only ever
-- touches rows for that member's user_id, so one member can never see or remove
-- another's saved list.
--
-- A short snapshot of the tender is stored alongside the id so the Saved list
-- still renders if that tender later drops out of the live feed.
--
-- Run this once in the Supabase SQL editor.

create table if not exists public.saved_tenders (
  user_id     uuid  not null,                       -- the member who saved it
  tender_id   text  not null,                       -- the tender's id/reference
  title       text,                                 -- snapshot, for the list + search
  org         text,                                 -- snapshot, for the list + search
  deadline    text,                                 -- snapshot, for display + sort
  tender      jsonb not null default '{}'::jsonb,   -- full snapshot, to render the card
  created_at  timestamptz not null default now(),   -- when it was saved (default sort)
  primary key (user_id, tender_id)                  -- de-dupes: saving twice is a no-op
);

-- Fast "my saved tenders, newest first".
create index if not exists saved_tenders_user_created_idx
  on public.saved_tenders (user_id, created_at desc);

-- Row Level Security ON, with no policies, on purpose. The service-key function
-- (service_role) bypasses RLS, so the app keeps full access to save, list and
-- remove. Everything else, the anon and authenticated keys included, is denied
-- all access to this table. This is safe to enable here precisely because
-- nothing ever reads this table with the public anon key, only the server
-- function does, and it scopes every query to the signed-in member's user_id.
alter table public.saved_tenders enable row level security;
