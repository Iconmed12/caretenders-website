-- Invoice / offline payment gate for Cana Gold memberships.
-- A membership application cannot be approved (and no activation link is sent)
-- until it is marked paid in the admin. Payment is taken offline (invoice /
-- bank transfer) for the 2,500 GBP annual fee, so these columns just record that
-- the owner has confirmed the money landed. No card details are stored here.
--
-- Safe to run on the existing table (adds the columns only if missing).
-- Run this once in the Supabase SQL editor.

alter table membership_applications add column if not exists payment_status text not null default 'unpaid'; -- unpaid | paid
alter table membership_applications add column if not exists paid_at     timestamptz;
alter table membership_applications add column if not exists paid_by     text;          -- admin who confirmed payment
alter table membership_applications add column if not exists payment_ref text;          -- invoice number / bank reference
alter table membership_applications add column if not exists paid_amount integer;       -- pence, optional record of the amount
