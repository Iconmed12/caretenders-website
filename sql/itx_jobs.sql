-- ITX managed procurement jobs. When a Cana member assigns one of their
-- generated tenders to Icon Tender Experts (ITX), a row is created here and the
-- job appears on the ITX board for a writer / account manager to work through to
-- submission. This is separate from review_charges (the pay-on-account review
-- delivery board): ITX managed procurement is the monthly-retainer service.
--
-- RLS is ON with no policy, so the anon/browser key cannot read or write this
-- table. All access goes through Netlify functions using the SERVICE key
-- (itx-assign.js creates rows; admin-itx-list.js / admin-itx-update.js run the
-- board; get-bid-history.js reads the member's own status). Run once in Supabase.

create table if not exists public.itx_jobs (
  id            uuid primary key default gen_random_uuid(),
  cana_job_id   text,                                   -- the cana_jobs.id this came from
  tender_id     text,
  tender_title  text,
  client_email  text not null,                          -- the member who assigned it
  client_name   text,
  status        text not null default 'new',            -- new|in_progress|awaiting_info|qa|awaiting_client|submitted|closed
  assigned_to   text,                                   -- ITX account manager / writer email
  assigned_at   timestamptz,
  submitted_at  timestamptz,
  outcome       text,                                   -- awarded|unsuccessful, set at close
  authorised_at timestamptz,                            -- when the client authorised the handover
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);

alter table public.itx_jobs enable row level security;

create index if not exists itx_jobs_status_idx  on public.itx_jobs (status);
create index if not exists itx_jobs_client_idx  on public.itx_jobs (client_email);
create index if not exists itx_jobs_canajob_idx on public.itx_jobs (cana_job_id);
