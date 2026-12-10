-- Membership applications: a prospective member applies for Cana Gold on
-- become-member.html. No account exists yet (membership is invite-activated
-- after approval). The owner reviews each application in the admin area and, on
-- approval, the member is provisioned and emailed a secure activation link.
--
-- RLS is ON and there is NO policy, so the anon/browser key can neither read nor
-- write this table. Every access goes through a Netlify function using the
-- SERVICE key (membership-apply.js, and the admin approval function). Run this
-- in the Supabase SQL editor.

create table if not exists membership_applications (
  id                   uuid primary key default gen_random_uuid(),
  company_name         text not null,
  contact_name         text not null,
  email                text not null,                     -- the authorised contact / future member login
  phone                text,
  job_title            text,
  company_number       text,
  address_line1        text,
  address_line2        text,
  city                 text,
  postcode             text,
  website              text,
  agreement_accepted_at timestamptz,
  status               text not null default 'pending',   -- pending | approved | declined | activated
  note                 text,                              -- optional admin note
  applied_at           timestamptz default now(),
  approved_at          timestamptz,
  approved_by          text,
  activated_at         timestamptz,                       -- set when they activate their account
  decline_reason       text,
  created_at           timestamptz default now(),
  updated_at           timestamptz default now()
);

-- Safe to run on an existing table (adds the column only if missing).
alter table membership_applications add column if not exists job_title text;

-- Organisation / invoicing details captured on become-member.html (2026-12-10).
alter table membership_applications add column if not exists address_line1 text;
alter table membership_applications add column if not exists address_line2 text;
alter table membership_applications add column if not exists city text;
alter table membership_applications add column if not exists postcode text;
alter table membership_applications add column if not exists website text;

alter table membership_applications enable row level security;

create index if not exists membership_applications_status_idx on membership_applications (status);
create index if not exists membership_applications_email_idx on membership_applications (email);
