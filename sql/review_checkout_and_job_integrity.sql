-- Keep historical credit records intact. New jobs use a signed-in owner and
-- server-authorised request data. Service role only.
alter table public.cana_jobs add column if not exists request_id uuid,
  add column if not exists request_user_id uuid,
  add column if not exists request_payload jsonb,
  add column if not exists checkout_amount integer,
  add column if not exists payment_intent_id text;
create unique index if not exists cana_jobs_request_uidx on public.cana_jobs(request_id) where request_id is not null;
create unique index if not exists cana_jobs_payment_intent_uidx on public.cana_jobs(payment_intent_id) where payment_intent_id is not null;

create or replace function public.reserve_cana_job(p_id uuid,p_user uuid,p_email text,
 p_account text,p_scope text[],p_review text,p_limit integer,p_confirm boolean,p_amount integer,p_payload jsonb)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.cana_jobs%rowtype; used integer; src text; state text:='pending'; payload jsonb;
begin
  if p_id is null or p_user is null or p_email is null or p_account is null or
    coalesce(p_payload->>'tenderId','')='' or (p_review is not null and p_review not in ('response','full')) then
    raise exception 'Invalid generation request';
  end if;
  perform pg_advisory_xact_lock(hashtextextended('cana-review:'||lower(p_account),0));
  select * into j from public.cana_jobs where request_id=p_id;
  if found then
    if j.request_user_id<>p_user or j.tender_id<>p_payload->>'tenderId' or
      coalesce(j.request_payload->>'reviewScope','')<>coalesce(p_review,'') then raise exception 'Request already used'; end if;
    return jsonb_build_object('job_id',j.id,'status',j.status,'review_source',j.request_payload->>'reviewSource','checkout_amount',j.checkout_amount,'session_id',j.stripe_session_id);
  end if;
  if not exists(select 1 from public.cana_jobs where request_user_id=p_user and tender_id=p_payload->>'tenderId' and created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC')
    and (select count(distinct tender_id) from public.cana_jobs where request_user_id=p_user and created_at>=date_trunc('day',now() at time zone 'UTC') at time zone 'UTC')>=10 then
    raise exception 'Daily distinct tender limit reached';
  end if;
  if p_review is not null then
    select count(*) into used from public.review_usage where review_type=p_review
      and (email=any(p_scope) or user_id=p_user)
      and created_at>=date_trunc('year',now() at time zone 'UTC') at time zone 'UTC';
    if used<greatest(p_limit,0) then
      src:='included';
      insert into public.review_usage(email,user_id,tender_id,review_type)
        values(p_email,p_user,p_payload->>'tenderId',p_review);
    else
      if not p_confirm then return jsonb_build_object('payment_required',true); end if;
      if p_amount is null or p_amount not in (100,25000,75000) or
        (p_amount<>100 and p_amount<>case when p_review='response' then 25000 else 75000 end) then
        raise exception 'Checkout is unavailable';
      end if;
      src:='paid'; state:='awaiting_payment';
    end if;
  end if;
  payload:=p_payload||jsonb_build_object('reviewScope',p_review,'reviewSource',src,'tier',case when p_review is null then 'none' when src='paid' and p_review='full' then 'review_docs' else 'review' end,'wantsReview',p_review is not null);
  insert into public.cana_jobs(id,request_id,request_user_id,request_payload,status,tender_id,client_email,client_name,checkout_amount)
    values('job_'||p_id::text,p_id,p_user,payload,state,payload->>'tenderId',p_email,payload->'companyDetails'->>'name',case when state='awaiting_payment' then p_amount else null end)
    returning * into j;
  return jsonb_build_object('job_id',j.id,'status',j.status,'review_source',src,'checkout_amount',j.checkout_amount);
end $$;

-- Called only after Stripe's paid session has been retrieved and validated.
-- Payment and delivery record are atomic; replay returns the same job.
create or replace function public.confirm_cana_review_checkout(p_job text,p_session text,p_intent text,p_amount integer)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare j public.cana_jobs%rowtype;
begin
  select * into j from public.cana_jobs where id=p_job for update;
  if not found or j.request_payload->>'reviewSource'<>'paid' or j.checkout_amount is null or
    j.checkout_amount<>p_amount or p_session is null or p_intent is null or
    (j.stripe_session_id is not null and j.stripe_session_id<>p_session) then raise exception 'Checkout mismatch'; end if;
  if j.payment_intent_id is not null then
    if j.payment_intent_id<>p_intent then raise exception 'Payment already recorded'; end if;
    return jsonb_build_object('job_id',j.id,'status',j.status,'duplicate',true);
  end if;
  if j.status<>'awaiting_payment' then raise exception 'Invalid job state'; end if;
  update public.cana_jobs set status='pending',stripe_session_id=p_session,payment_intent_id=p_intent where id=j.id;
  insert into public.review_charges(user_id,email,review_type,tender_id,tender_title,amount,status,stripe_payment_intent,paid_at)
    values(j.request_user_id,j.client_email,j.request_payload->>'reviewScope',j.tender_id,j.request_payload->>'tenderTitle',p_amount,'paid',p_intent,now());
  return jsonb_build_object('job_id',j.id,'status','pending','duplicate',false);
end $$;
revoke all on function public.reserve_cana_job(uuid,uuid,text,text,text[],text,integer,boolean,integer,jsonb) from public,anon,authenticated;
grant execute on function public.reserve_cana_job(uuid,uuid,text,text,text[],text,integer,boolean,integer,jsonb) to service_role;
revoke all on function public.confirm_cana_review_checkout(text,text,text,integer) from public,anon,authenticated;
grant execute on function public.confirm_cana_review_checkout(text,text,text,integer) to service_role;

-- Only server-side callers should use these privileged helpers.
revoke execute on function public.next_invoice_number() from public,anon,authenticated;
grant execute on function public.next_invoice_number() to service_role;
revoke execute on function public.rl_hit(text,integer,integer) from public,anon,authenticated;
grant execute on function public.rl_hit(text,integer,integer) to service_role;

-- Finish activation once, even when requests arrive together. The auth user
-- may already exist; the membership term and token consumption are atomic.
create or replace function public.finalize_cana_activation(p_hash text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare a public.membership_activations%rowtype; app public.membership_applications%rowtype; n timestamptz:=now();
begin
  select * into a from public.membership_activations where token_hash=p_hash;
  if not found then raise exception 'Invalid activation'; end if;
  select * into app from public.membership_applications where id=a.application_id for update;
  select * into a from public.membership_activations where token_hash=p_hash for update;
  if a.used_at is not null or a.expires_at<n or app.status<>'approved' or app.payment_status<>'paid' or lower(app.email)<>lower(a.email) then
    raise exception 'Activation no longer valid';
  end if;
  insert into public.subscriptions(id,email,product,plan,term_months,status,current_period_end,created_at,updated_at)
    values('mem_'||app.id::text,lower(app.email),'membership','gold',12,'active',n+interval '12 months',n,n)
    on conflict (id) do nothing;
  update public.membership_activations set used_at=n where application_id=app.id and used_at is null;
  update public.membership_applications set status='activated',activated_at=n,updated_at=n where id=app.id;
  return jsonb_build_object('ok',true);
end $$;
revoke all on function public.finalize_cana_activation(text) from public,anon,authenticated;
grant execute on function public.finalize_cana_activation(text) to service_role;
