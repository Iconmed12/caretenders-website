-- Run as an authorised database maintainer. The inner subtransaction rolls
-- back all synthetic data, including successful test receipts.
do $$
declare v_id uuid := gen_random_uuid(); v_id2 uuid := gen_random_uuid(); v_result jsonb; v_count integer; m integer; v_sum integer;
begin
  begin
    insert into public.membership_invoices(id,invoice_number,email,amount_total,inst1_amount,inst2_amount,split_months,view_token,plan,kind)
    values(v_id,'TEST-'||v_id::text,'billing-test@example.invalid',250000,250000,0,12,gen_random_uuid()::text,'monthly','membership');
    v_result := public.record_cana_membership_payment(v_id,1,'test-receipt-1',now(),'test-admin');
    if (v_result->>'paid')::int<>20833 then raise exception 'First instalment amount mismatch'; end if;
    v_result := public.record_cana_membership_payment(v_id,1,'test-receipt-1',now(),'test-admin');
    if not (v_result->>'duplicate')::boolean then raise exception 'Duplicate was not identified'; end if;
    begin
      perform public.record_cana_membership_payment(v_id,1,'different-reference',now(),'test-admin');
      raise exception 'Already-paid instalment accepted' using errcode='ZX002';
    exception when sqlstate 'P0001' then null;
    end;
    for m in 2..12 loop
      v_result := public.record_cana_membership_payment(v_id,m,'test-receipt-'||m,now(),'test-admin');
    end loop;
    select count(*),sum(amount) into v_count,v_sum from public.membership_payments where invoice_id=v_id;
    if v_count<>12 or v_sum<>250000 or v_result->>'status'<>'paid' then raise exception 'Annual total mismatch'; end if;
    if not exists(select 1 from public.membership_payments where invoice_id=v_id and instalment_no=12 and amount=20837) then raise exception 'Final instalment rounding mismatch'; end if;
    insert into public.membership_invoices(id,invoice_number,email,amount_total,inst1_amount,inst2_amount,split_months,view_token,plan,kind)
    values(v_id2,'TEST-'||v_id2::text,'billing-test@example.invalid',250000,250000,0,12,gen_random_uuid()::text,'monthly','membership');
    v_result := public.record_cana_membership_payment(v_id2,1,'in_example_1',now(),'stripe',20833);
    v_result := public.record_cana_membership_payment(v_id2,1,'in_example_1',now(),'stripe',20833);
    if not (v_result->>'duplicate')::boolean then raise exception 'Stripe replay was not identified'; end if;
    for m in 2..12 loop
      v_result := public.record_cana_membership_payment(v_id2,m,'in_example_'||m,now(),'stripe',20833);
    end loop;
    if (v_result->>'paid')::int<>249996 or v_result->>'status'<>'part_paid' or (v_result->>'stripe_months')::int<>12 then raise exception 'Stripe shortfall was incorrectly marked paid'; end if;
    v_result := public.record_cana_membership_payment(v_id2,12,'test-final-adjustment',now(),'test-admin');
    if (v_result->>'paid')::int<>250000 or v_result->>'status'<>'paid' then raise exception 'Final balance adjustment failed'; end if;
    raise exception 'Rollback successful synthetic test' using errcode='ZX001';
  exception when sqlstate 'ZX001' then
    null;
  end;
  if exists(select 1 from public.membership_invoices where id in (v_id,v_id2)) then raise exception 'Synthetic rows were not rolled back'; end if;
end $$;
select 'All database billing tests passed; synthetic rows rolled back.' as result;
