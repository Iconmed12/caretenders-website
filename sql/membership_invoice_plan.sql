-- Payment plans for membership invoices. Adds the plan each invoice belongs to and
-- the fields the monthly plan needs for its automatic billing.
--
--   plan         full    : one invoice, the whole fee, due now.
--                half    : one invoice, 50% now + 50% at 6 months (inst2_due).
--                monthly : twelve invoices of 1/12 each. This row is one month.
--   month_no     monthly only: which of the 12 months this invoice is (1..12).
--   due_on       monthly only: the date this month's payment is due.
--   next_bill_on monthly only: when the NEXT month's invoice should be raised.
--                Anchored to the first payment date, so billing lands on the same
--                day each month. Null once the final (12th) invoice has been raised.
--
-- The daily membership-billing-sweep function reads next_bill_on to raise the next
-- invoice, and due_on to suspend a member who is more than 5 days late. Safe to run
-- once; every add is idempotent.

alter table public.membership_invoices
  add column if not exists plan         text not null default 'half',
  add column if not exists month_no     integer,
  add column if not exists due_on       date,
  add column if not exists next_bill_on date;

create index if not exists mi_nextbill_idx on public.membership_invoices (next_bill_on);
create index if not exists mi_plan_idx     on public.membership_invoices (plan);
