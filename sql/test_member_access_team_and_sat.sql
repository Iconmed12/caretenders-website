-- Roll back every synthetic user, subscription, team and SAT request.
do $$
declare a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
  ae text:='audit-'||a||'@example.invalid'; be text:='audit-'||b||'@example.invalid'; ce text:='audit-'||c||'@example.invalid';
  k text:=md5(a::text)||md5(b::text); k2 text:=md5(b::text)||md5(c::text); team uuid; seat uuid; r jsonb;
begin
 begin
  insert into auth.users(id,email,email_confirmed_at,created_at,updated_at,aud,role) values
   (a,ae,now(),now(),now(),'authenticated','authenticated'),
   (b,be,now(),now(),now(),'authenticated','authenticated'),
   (c,ce,now(),now(),now(),'authenticated','authenticated');
  insert into public.subscriptions(id,email,plan,status,current_period_end) values('audit-'||a,ae,'gold','active',now()+interval '1 year');
  assert cana_private.active_for(a), 'owner is active';
  assert not cana_private.active_for(b), 'uninvited user denied';
  r:=public.cana_sat_request(a,'https://example.invalid/a');
  assert (r->>'used')::int=1;
  r:=public.manage_cana_team(a,'create',p_name=>'Audit test');
  team:=(r->>'enterprise_id')::uuid;
  r:=public.cana_sat_request(a);
  assert (r->>'used')::int=1, 'solo allowance carries into team';
  r:=public.manage_cana_team(a,'invite',p_team=>team,p_email=>be,p_token=>k);
  begin
   perform public.manage_cana_team(a,'invite',p_team=>team,p_email=>ce,p_token=>k2);
   raise exception 'Expected two-seat limit';
  exception when others then
   if sqlerrm<>'All team seats are in use' then raise; end if;
  end;
  begin
   perform public.manage_cana_team(c,'accept',p_token=>k);
   raise exception 'Expected wrong recipient rejection';
  exception when others then
   if sqlerrm<>'Invalid or expired invitation' then raise; end if;
  end;
  r:=public.manage_cana_team(b,'accept',p_token=>k);
  assert cana_private.active_for(b), 'accepted seat active';
  r:=public.cana_sat_request(b,'https://example.invalid/b');
  assert (r->>'used')::int=2;
  r:=public.cana_sat_request(a,'https://example.invalid/b');
  assert (r->>'duplicate')::boolean and (r->>'used')::int=2;
  r:=public.cana_sat_request(b,'https://example.invalid/c');
  assert (r->>'used')::int=3;
  r:=public.cana_sat_request(a,'https://example.invalid/d');
  assert (r->>'limitReached')::boolean, 'shared cap';
  select id into seat from public.enterprise_members where enterprise_id=team and user_id=b;
  r:=public.manage_cana_team(a,'remove',p_team=>team,p_seat=>seat);
  assert not cana_private.active_for(b), 'removed seat denied';
  r:=public.manage_cana_team(a,'invite',p_team=>team,p_email=>be,p_token=>k2);
  assert (r->>'ok')::boolean, 'reinvite restores same seat';
  assert not has_function_privilege('authenticated','public.manage_cana_team(uuid,text,uuid,text,text,text,text,uuid)','execute');
  assert not has_function_privilege('anon','public.cana_sat_request(uuid,text,text,text)','execute');
  raise exception using errcode='ZX001',message='Rollback successful test records';
 exception when sqlstate 'ZX001' then null;
 end;
end $$;
select 'PASS: membership, two seats, wrong recipient, shared SAT, removal, reinvitation, RPC grants; records rolled back' as result;
