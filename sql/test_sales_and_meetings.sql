-- Transactional assertions. Every synthetic row is rolled back; no email leaves the DB.
do $$
declare em text:='audit-sales-'||gen_random_uuid()||'@example.invalid'; em2 text:='audit-sales-'||gen_random_uuid()||'@example.invalid';
 a jsonb; b jsonb; c jsonb; l uuid; m uuid; l2 uuid; m2 uuid; future_local text:=to_char((now()+interval '15 days') at time zone 'Europe/London','YYYY-MM-DD"T"HH24:MI');
begin
 begin
  a:=public.cana_sales_request(em,'Test Person','Test Company','','demo',null,'Flexible','Test request','website');
  assert (a->>'created')::boolean;
  l:=(a->>'lead_id')::uuid;m:=(a->>'meeting_id')::uuid;
  b:=public.cana_sales_request(em,'Forged name','Forged company','','demo',null,'Flexible','','website');
  assert not (b->>'created')::boolean and b->>'meeting_id'=m::text;
  assert (select contact_name from public.cana_sales_leads where id=l)='Test Person','public duplicate cannot overwrite lead';
  a:=public.cana_sales_manage('schedule',l,'test-staff',m,p_local=>future_local,p_url=>'https://example.invalid/demo');
  assert (a->>'ok')::boolean;
  assert (select count(*) from public.cana_sales_mail where meeting_id=m and kind in ('confirmation','reminder'))=2;
  assert (select stage from public.cana_sales_leads where id=l)='demo_booked';
  b:=public.cana_sales_request(em2,'Other Person','Other Company','','demo',null,'Flexible','','website');
  l2:=(b->>'lead_id')::uuid;m2:=(b->>'meeting_id')::uuid;
  begin
   perform public.cana_sales_manage('schedule',l2,'test-staff',m2,p_local=>future_local,p_url=>'https://example.invalid/demo2');
   raise exception 'Overlap not rejected';
  exception when others then if sqlerrm<>'This time overlaps another meeting' then raise;end if;
  end;
  c:=public.cana_sales_manage('cancel',l,'test-staff',m);
  assert (select status from public.cana_sales_meetings where id=m)='cancelled';
  assert (select count(*) from public.cana_sales_mail where meeting_id=m and cancelled_at is not null and kind in ('confirmation','reminder'))=2;
  c:=public.cana_sales_manage('schedule',l2,'test-staff',m2,p_local=>future_local,p_url=>'https://example.invalid/demo2');
  assert (c->>'ok')::boolean;
  c:=public.cana_sales_manage('update',l2,'test-staff',p_stage=>'awaiting_decision',p_follow_up=>current_date,p_note=>'Test note');
  assert (select follow_up_at from public.cana_sales_leads where id=l2)=current_date;
  assert exists(select 1 from public.cana_sales_activity where lead_id=l2 and note='Test note');
  -- Test completion and invitation queue without altering a real meeting.
  update public.cana_sales_meetings set starts_at=now()-interval '1 hour' where id=m2;
  c:=public.cana_sales_manage('complete',l2,'test-staff',m2);
  c:=public.cana_sales_manage('send_application',l2,'test-staff',m2);
  assert exists(select 1 from public.cana_sales_mail where meeting_id=m2 and kind='follow_up');
  assert not has_table_privilege('anon','public.cana_sales_leads','SELECT');
  assert not has_table_privilege('authenticated','public.cana_sales_meetings','SELECT');
  assert not has_function_privilege('anon','public.cana_sales_request(text,text,text,text,text,date,text,text,text)','EXECUTE');
  assert not has_function_privilege('authenticated','public.cana_sales_manage(text,uuid,text,uuid,text,date,text,text,text)','EXECUTE');
  raise exception using errcode='ZX001',message='Rollback synthetic sales records';
 exception when sqlstate 'ZX001' then null;
 end;
end $$;
select 'PASS: duplicate protection, scheduling, no overlap, cancellation, follow-ups, application invitation, private permissions' as result;
