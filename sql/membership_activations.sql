-- Membership activation tokens: when the owner approves a membership
-- application, a single-use, expiring token is created and emailed as a secure
-- activation link (activate.html?token=...). Only the SHA-256 hash of the token
-- is stored here, never the raw token, so a database leak cannot be used to
-- activate an account. The raw token lives only in the email link.
--
-- RLS is ON and there is NO policy, so the anon/browser key cannot read or write
-- this table. Access goes through Netlify functions using the SERVICE key
-- (admin-memberships.js creates them, membership-activate.js consumes them).
-- Run this in the Supabase SQL editor.

create table if not exists membership_activations (
  id             uuid primary key default gen_random_uuid(),
  application_id uuid,                                -- the membership_applications row this came from
  email          text not null,                       -- the member login to be created
  token_hash     text not null unique,                -- sha256 of the raw token (raw token is only in the email)
  expires_at     timestamptz not null,
  used_at        timestamptz,                          -- set once the account is activated
  created_at     timestamptz default now()
);

alter table membership_activations enable row level security;

create index if not exists membership_activations_email_idx on membership_activations (email);
create index if not exists membership_activations_tokenhash_idx on membership_activations (token_hash);
