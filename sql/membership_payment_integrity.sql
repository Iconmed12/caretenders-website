-- A receipt is immutable for accounting purposes; an erroneous entry is voided, not deleted.
alter table public.membership_payments
  add column if not exists voided_at timestamptz,
  add column if not exists void_reason text;

-- Existing duplicate receipts must be reconciled and voided before this index is created.
-- Fail closed if an unresolved duplicate exists, rather than silently discarding it.
create unique index if not exists membership_payments_active_reference_uidx
  on public.membership_payments (invoice_id, lower(btrim(reference)))
  where voided_at is null and reference is not null and btrim(reference)<>'';

do $$
begin
  if not exists (select 1 from pg_constraint where conname='membership_payments_reference_required' and conrelid='public.membership_payments'::regclass) then
    alter table public.membership_payments add constraint membership_payments_reference_required
      check (voided_at is not null or (reference is not null and btrim(reference)<>'' and char_length(reference)<=120)) not valid;
  end if;
end $$;

-- Persist the billing anchor for annual invoices already collecting.
update public.membership_invoices i
set due_on = (select min((p.paid_at at time zone 'Europe/London')::date)
  from public.membership_payments p where p.invoice_id=i.id and p.instalment_no=1 and p.voided_at is null)
where i.plan='monthly' and i.month_no is null and i.split_months=12 and i.due_on is null
  and exists (select 1 from public.membership_payments p where p.invoice_id=i.id and p.instalment_no=1 and p.voided_at is null);

-- Both the manual endpoint and verified Stripe webhooks use this transaction.
-- The invoice lock serialises concurrent requests; unique references deduplicate
-- provider retries and repeat form submissions. No elevated definer privileges.
create or replace function public.record_cana_membership_payment(
  p_invoice_id uuid, p_instalment integer, p_reference text,
  p_paid_at timestamptz, p_actor text, p_amount integer default null,
  p_anchor_on date default null
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  inv public.membership_invoices%rowtype;
  previous public.membership_payments%rowtype;
  sub public.subscriptions%rowtype;
  v_ref text := btrim(coalesce(p_reference,''));
  v_monthly boolean;
  v_expected integer; v_slot_paid integer; v_amount integer;
  v_paid integer; v_count integer; v_status text; v_anchor date;
  v_new_end timestamptz; v_first boolean; v_duplicate boolean := false;
begin
  if v_ref='' or char_length(v_ref)>120 or coalesce(p_actor,'')='' or p_paid_at is null
    or p_paid_at>now()+interval '1 minute' then
    raise exception 'A valid unique payment reference and receipt date are required.';
  end if;
  select * into inv from public.membership_invoices where id=p_invoice_id for update;
  if not found then raise exception 'Invoice not found.'; end if;
  v_monthly := inv.plan='monthly' and inv.month_no is null and inv.split_months=12;
  if p_instalment is null or p_instalment<1 or p_instalment >
    (case when v_monthly then 12 when inv.inst2_amount>0 then 2 else 1 end) then
    raise exception 'Invalid instalment number.';
  end if;
  if v_monthly then
    v_expected := case when p_instalment=12 then inv.amount_total-(inv.amount_total/12)*11 else inv.amount_total/12 end;
  else
    v_expected := case when p_instalment=1 then inv.inst1_amount else inv.inst2_amount end;
  end if;
  select * into previous from public.membership_payments where invoice_id=inv.id
    and voided_at is null and lower(btrim(reference))=lower(v_ref) limit 1;
  if found then
    if previous.instalment_no<>p_instalment or (p_amount is not null and previous.amount<>p_amount) then
      raise exception 'This payment reference has already been used.';
    end if;
    v_duplicate := true;
  else
    select coalesce(sum(amount),0) into v_slot_paid from public.membership_payments
      where invoice_id=inv.id and instalment_no=p_instalment and voided_at is null;
    select coalesce(sum(amount),0),count(*) into v_paid,v_count from public.membership_payments
      where invoice_id=inv.id and voided_at is null;
    v_first := v_count=0;
    v_amount := coalesce(p_amount,v_expected-v_slot_paid);
    -- The actual provider amount may be less than the due amount (including
    -- pre-launch test payments). Never invent a receipt or mark a shortfall paid.
    if v_amount<=0 or v_amount>v_expected-v_slot_paid or v_paid+v_amount>inv.amount_total then
      raise exception 'Payment exceeds the outstanding instalment balance or the instalment is already paid.';
    end if;
    if p_actor<>'stripe' and v_amount<>v_expected-v_slot_paid then
      raise exception 'Record the exact outstanding instalment amount.';
    end if;
    if v_monthly and inv.due_on is null then
      if p_instalment<>1 and p_anchor_on is null then
        raise exception 'Record the first instalment before recording a later month.';
      end if;
      v_anchor := coalesce(p_anchor_on,(p_paid_at at time zone 'Europe/London')::date);
    else
      v_anchor := inv.due_on;
    end if;
    insert into public.membership_payments(invoice_id,email,instalment_no,amount,reference,recorded_by,paid_at)
      values(inv.id,inv.email,p_instalment,v_amount,v_ref,p_actor,p_paid_at);
    v_paid := v_paid+v_amount;
    v_status := case when v_paid=inv.amount_total then 'paid' else 'part_paid' end;
    update public.membership_invoices set status=v_status,due_on=v_anchor,updated_at=now() where id=inv.id;
    if inv.kind='renewal' and v_first then
      -- The invoice lock makes renewal extension happen only on the first actual receipt.
      select * into sub from public.subscriptions where email=lower(inv.email)
        order by current_period_end desc nulls last limit 1 for update;
      v_new_end := greatest(coalesce(sub.current_period_end,now()),now()) + interval '12 months';
      if found then
        update public.subscriptions set status='active',current_period_end=v_new_end,updated_at=now() where id=sub.id;
      else
        insert into public.subscriptions(id,email,product,plan,term_months,status,current_period_end)
        values('mem_'||inv.id::text,lower(inv.email),'membership','gold',12,'active',v_new_end);
      end if;
    elsif inv.kind<>'renewal' and inv.application_id is not null then
      -- First recorded receipt enables manual approval, as in the existing workflow.
      update public.membership_applications set payment_status='paid',
        paid_at=coalesce(paid_at,p_paid_at), paid_by=coalesce(paid_by,p_actor),
        payment_ref=inv.invoice_number,paid_amount=v_paid,updated_at=now() where id=inv.application_id;
    end if;
    -- Preserve existing suspension recovery, only for a genuinely new receipt.
    update public.subscriptions set status='active',updated_at=now()
    where id=(select id from public.subscriptions where email=lower(inv.email)
      order by current_period_end desc nulls last limit 1)
      and status='suspended' and current_period_end>now();
  end if;
  select coalesce(sum(amount),0), count(distinct instalment_no) filter (where recorded_by='stripe')
    into v_paid,v_count from public.membership_payments where invoice_id=inv.id and voided_at is null;
  return jsonb_build_object('ok',true,'duplicate',v_duplicate,'paid',v_paid,
    'status',case when v_paid=inv.amount_total then 'paid' else 'part_paid' end,
    'stripe_months',v_count,'instalment_no',p_instalment,'extended_to',v_new_end);
end $$;

revoke all on function public.record_cana_membership_payment(uuid,integer,text,timestamptz,text,integer,date)
  from public,anon,authenticated;
grant execute on function public.record_cana_membership_payment(uuid,integer,text,timestamptz,text,integer,date)
  to service_role;
