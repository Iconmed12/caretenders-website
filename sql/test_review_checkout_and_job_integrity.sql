-- Synthetic test rows are rolled back inside the subtransaction.
do $$
declare uid uuid:=gen_random_uuid(); req uuid:=gen_random_uuid(); req2 uuid:=gen_random_uuid(); app_id uuid:=gen_random_uuid(); email text:='audit-'||gen_random_uuid()::text||'@example.invalid'; h text:=gen_random_uuid()::text; r jsonb; j text; payload jsonb;
begin
 begin
  payload:=jsonb_build_object('tenderId','synthetic-tender','tenderTitle','Synthetic test','companyDetails',jsonb_build_object('email',email,'name','Test'));
  r:=public.reserve_cana_job(req,uid,email,email,array[email],'response',1,false,100,payload);
  if r->>'review_source'<>'included' or r->>'status'<>'pending' then raise exception 'Included allowance failed';end if;
  r:=public.reserve_cana_job(req,uid,email,email,array[email],'response',1,false,100,payload);
  if (select count(*) from public.review_usage where user_id=uid)<>1 then raise exception 'Duplicate allowance usage';end if;
  r:=public.reserve_cana_job(req2,uid,email,email,array[email],'response',1,false,100,payload);
  if not coalesce((r->>'payment_required')::boolean,false) then raise exception 'Extra review is not pay-as-you-go';end if;
  r:=public.reserve_cana_job(req2,uid,email,email,array[email],'response',1,true,100,payload);
  j:=r->>'job_id';
  if r->>'status'<>'awaiting_payment' then raise exception 'Unpaid review not blocked';end if;
  begin
    perform public.confirm_cana_review_checkout(j,'cs_test','pi_test',25000);
    raise exception 'Wrong payment amount accepted' using errcode='ZX002';
  exception when sqlstate 'P0001' then null;end;
  r:=public.confirm_cana_review_checkout(j,'cs_test_'||req2::text,'pi_test_'||req2::text,100);
  if r->>'status'<>'pending' then raise exception 'Verified payment did not unlock';end if;
  r:=public.confirm_cana_review_checkout(j,'cs_test_'||req2::text,'pi_test_'||req2::text,100);
  if not (r->>'duplicate')::boolean or (select count(*) from public.review_charges where user_id=uid)<>1 then raise exception 'Payment replay created a duplicate';end if;
  insert into public.membership_applications(id,company_name,contact_name,email,status,payment_status)
    values(app_id,'Synthetic audit','Test',email,'pending','unpaid');
  insert into public.membership_activations(application_id,email,token_hash,expires_at) values(app_id,email,h,now()+interval '1 hour');
  begin
    perform public.finalize_cana_activation(h);
    raise exception 'Unpaid application activated' using errcode='ZX002';
  exception when sqlstate 'P0001' then null;end;
  update public.membership_applications set status='approved',payment_status='paid' where id=app_id;
  r:=public.finalize_cana_activation(h);
  if (select count(*) from public.subscriptions s where s.id='mem_'||app_id::text)<>1 then raise exception 'Membership not provisioned';end if;
  begin
    perform public.finalize_cana_activation(h);
    raise exception 'Activation replay accepted' using errcode='ZX002';
  exception when sqlstate 'P0001' then null;end;
  raise exception 'Rollback synthetic tests' using errcode='ZX001';
 exception when sqlstate 'ZX001' then null;
 end;
 if exists(select 1 from public.cana_jobs where request_user_id=uid) or exists(select 1 from public.membership_applications where id=app_id) then raise exception 'Synthetic test rows retained';end if;
end $$;
select 'Checkout, allowance and activation regression tests passed' as result;
