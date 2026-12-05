-- Membership invoicing and payments.
--
-- When a Cana Gold application is accepted, the admin generates an invoice from
-- Cana Technology for the membership fee, split into two instalments (50% on
-- acceptance, 50% at month 3 or 6). Payments received are recorded here, and
-- approval of the membership is gated on the first instalment being recorded.
--
-- RLS is ON with no policy, so the browser (anon) key cannot read or write these
-- tables. invoice-view.js reads one invoice by id + a per-invoice token for the
-- client's emailed copy; every other access goes through admin functions with the
-- SERVICE key (admin-invoice.js). Run once in Supabase.

create sequence if not exists public.invoice_number_seq start 1;

create table if not exists public.membership_invoices (
  id              uuid primary key default gen_random_uuid(),
  invoice_number  text unique not null,
  application_id  uuid,                           -- membership_applications.id
  email           text not null,                  -- the applicant
  company_name    text,
  company_number  text,
  amount_total    integer not null,               -- pence, e.g. 250000 for 2,500
  split_months    integer not null default 6,     -- 3 or 6: when instalment 2 is due
  inst1_amount    integer not null,               -- pence (first half, due now)
  inst2_amount    integer not null,               -- pence (second half)
  inst2_due       date,                           -- when instalment 2 is due
  status          text not null default 'sent',   -- sent|part_paid|paid
  view_token      text not null,                  -- for the client's emailed link
  created_at      timestamptz not null default now(),
  created_by      text,
  updated_at      timestamptz not null default now()
);

create table if not exists public.membership_payments (
  id            uuid primary key default gen_random_uuid(),
  invoice_id    uuid references public.membership_invoices(id) on delete cascade,
  email         text,
  instalment_no integer not null,                 -- 1 or 2
  amount        integer not null,                 -- pence
  reference     text,
  recorded_by   text,
  paid_at       timestamptz not null default now(),
  created_at    timestamptz not null default now()
);

alter table public.membership_invoices enable row level security;
alter table public.membership_payments enable row level security;

create index if not exists mi_app_idx   on public.membership_invoices (application_id);
create index if not exists mi_email_idx on public.membership_invoices (email);
create index if not exists mp_inv_idx   on public.membership_payments (invoice_id);

-- Allocate the next human-friendly invoice number (CANA-YYYY-0001). Called from
-- admin-invoice.js with the service role. The sequence guarantees two invoices
-- raised at the same moment never collide.
create or replace function public.next_invoice_number()
returns text language plpgsql security definer set search_path = public as $$
declare n bigint;
begin
  n := nextval('public.invoice_number_seq');
  return 'CANA-' || to_char(now(), 'YYYY') || '-' || lpad(n::text, 4, '0');
end;
$$;

grant execute on function public.next_invoice_number() to service_role;
