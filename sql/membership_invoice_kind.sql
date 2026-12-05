-- Adds a 'kind' flag to membership invoices so renewals are told apart from the
-- first membership invoice. 'membership' = the initial Gold invoice (recording the
-- first payment lets the application be approved). 'renewal' = re-invoicing an
-- existing member near the end of their 12 months (recording the first payment
-- extends their subscription by another 12 months). Safe to run once; the add is
-- idempotent.

alter table public.membership_invoices
  add column if not exists kind text not null default 'membership';
