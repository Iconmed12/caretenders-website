-- Corporate Billing: one Business Account per company (the billing identity is
-- the enterprise owner's email, or a solo member's own email). Holds the
-- approved spending limit and the application/approval state. Charges that are
-- put "on account" live in review_charges (status 'on_account') and are summed
-- into the outstanding balance at read time.
--
-- RLS is ON and there is NO policy, so the anon/browser key can neither read
-- nor write this table. Every access goes through a Netlify function using the
-- SERVICE key (business-account.js, business-account-apply.js,
-- admin-business-accounts.js). Run this in the Supabase SQL editor.

create table if not exists business_accounts (
  id                uuid primary key default gen_random_uuid(),
  account_email     text unique not null,              -- billing identity (enterprise owner email, or solo member email)
  status            text not null default 'pending',   -- pending | approved | suspended | declined
  spending_limit    integer not null default 0,        -- pence, set by admin on approval (max 150000 = £1,500)
  requested_limit   integer not null default 150000,   -- pence the member asked for
  authorised_name   text,                              -- authorised purchasing contact
  authorised_email  text,
  company_name      text,
  company_number    text,
  terms_accepted_at timestamptz,
  applied_at        timestamptz default now(),
  approved_at       timestamptz,
  approved_by       text,
  decline_reason    text,
  created_at        timestamptz default now(),
  updated_at        timestamptz default now()
);

alter table business_accounts enable row level security;

create index if not exists business_accounts_status_idx on business_accounts (status);
