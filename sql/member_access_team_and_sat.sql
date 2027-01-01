-- Private membership checks for row-level policies. No exposed RPC grants for
-- other users' identity or subscription information. Preserve all existing rows.
create schema if not exists cana_private;
revoke all on schema cana_private from public,anon,authenticated;
grant usage on schema cana_private to authenticated,service_role;

create or replace function cana_private.email_for(p_user uuid)
returns text language sql stable security definer set search_path='' as $$
 select lower(email) from auth.users where id=p_user and email_confirmed_at is not null
$$;
create or replace function cana_private.active_subscription(p_email text)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select case when s.current_period_end is null then s.status='active'
     else s.current_period_end+interval '3 days'>now() end
   from public.subscriptions s where lower(s.email)=lower(p_email)
     and s.status in ('active','trialing','past_due')
   order by s.current_period_end desc nulls first limit 1),false)
$$;
create or replace function cana_private.active_for(p_user uuid)
returns boolean language sql stable security definer set search_path='' as $$
 select cana_private.active_subscription(cana_private.email_for(p_user))
 or exists(select 1 from public.enterprise_members m join public.enterprises e on e.id=m.enterprise_id
   where m.user_id=p_user and lower(m.email)=cana_private.email_for(p_user) and m.status='active'
   and cana_private.active_subscription(e.owner_email))
$$;
create or replace function cana_private.is_active_member()
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce(cana_private.active_for(auth.uid()),false)
$$;
revoke all on function cana_private.email_for(uuid),cana_private.active_subscription(text),cana_private.active_for(uuid) from public,anon,authenticated;
grant execute on function cana_private.email_for(uuid),cana_private.active_subscription(text),cana_private.active_for(uuid) to service_role;
revoke all on function cana_private.is_active_member() from public,anon,authenticated;
grant execute on function cana_private.is_active_member() to authenticated,service_role;

-- Replace overlapping policies with one scoped rule per resource. A valid
-- login alone does not grant membership functionality. Deleting an old user
-- account or its documents is deliberately not part of this migration.
drop policy if exists "Users can manage their own profile" on public.company_profiles;
drop policy if exists company_profiles_own_insert on public.company_profiles;
drop policy if exists company_profiles_own_select on public.company_profiles;
drop policy if exists company_profiles_own_update on public.company_profiles;
create policy cana_member_profile on public.company_profiles for all to authenticated
 using(user_id=(select auth.uid()) and (select cana_private.is_active_member()))
 with check(user_id=(select auth.uid()) and (select cana_private.is_active_member()));

drop policy if exists "members insert own row" on public.members;
drop policy if exists "members see own row" on public.members;
drop policy if exists "members update own row" on public.members;
create policy cana_member_own_select on public.members for select to authenticated
 using(auth_id=(select auth.uid()) and (select cana_private.is_active_member()));
create policy cana_member_own_insert on public.members for insert to authenticated
 with check(auth_id=(select auth.uid()) and (select cana_private.is_active_member()));
create policy cana_member_own_update on public.members for update to authenticated
 using(auth_id=(select auth.uid()) and (select cana_private.is_active_member()))
 with check(auth_id=(select auth.uid()) and (select cana_private.is_active_member()));

drop policy if exists "responses edit own" on public.responses;
drop policy if exists "responses see own" on public.responses;
create policy cana_member_responses on public.responses for all to authenticated
 using((select cana_private.is_active_member()) and member_id in (select id from public.members where auth_id=(select auth.uid())))
 with check((select cana_private.is_active_member()) and member_id in (select id from public.members where auth_id=(select auth.uid())));

drop policy if exists "plans readable" on public.subscription_plans;
create policy cana_plans_read on public.subscription_plans for select to authenticated using(true);

drop policy if exists "Users can manage their own documents" on public.vault_documents;
drop policy if exists vault_documents_own_insert on public.vault_documents;
drop policy if exists vault_documents_own_select on public.vault_documents;
drop policy if exists vault_documents_own_update on public.vault_documents;
create policy cana_member_vault on public.vault_documents for all to authenticated
 using(user_id=(select auth.uid()) and (select cana_private.is_active_member()))
 with check(user_id=(select auth.uid()) and (select cana_private.is_active_member()) and (file_path is null or split_part(file_path,'/',1)=(select auth.uid())::text));

drop policy if exists "Users can delete their own vault files" on storage.objects;
drop policy if exists "Users can read their own vault files" on storage.objects;
drop policy if exists "Users can upload their own vault files" on storage.objects;
create policy cana_member_vault_file_read on storage.objects for select to authenticated
 using(bucket_id='Vault' and (storage.foldername(name))[1]=(select auth.uid())::text and (select cana_private.is_active_member()));
create policy cana_member_vault_file_insert on storage.objects for insert to authenticated
 with check(bucket_id='Vault' and (storage.foldername(name))[1]=(select auth.uid())::text and (select cana_private.is_active_member()));
create policy cana_member_vault_file_delete on storage.objects for delete to authenticated
 using(bucket_id='Vault' and (storage.foldername(name))[1]=(select auth.uid())::text and (select cana_private.is_active_member()));

-- Serialize company creation, invitation, acceptance and removal. Invite
-- secrets are stored as hashes by the server. Inactive records are retained.
create or replace function public.manage_cana_team(p_user uuid,p_action text,p_team uuid default null,
 p_name text default null,p_email text default null,p_department text default null,p_token text default null,p_seat uuid default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare em text:=cana_private.email_for(p_user); ent public.enterprises%rowtype; m public.enterprise_members%rowtype;
 inv public.enterprise_invites%rowtype; target text:=lower(btrim(coalesce(p_email,''))); n timestamptz:=now();
begin
  if em is null then raise exception 'Confirmed sign-in required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('cana-team-management',0));
  if p_action='create' then
    if not cana_private.active_subscription(em) then raise exception 'Active individual membership required'; end if;
    if exists(select 1 from public.enterprises where owner_user_id=p_user) or exists(select 1 from public.enterprise_members where user_id=p_user and status='active') then raise exception 'Already part of a team'; end if;
    if coalesce(btrim(p_name),'')='' or char_length(p_name)>120 then raise exception 'Invalid company name'; end if;
    insert into public.enterprises(name,owner_user_id,owner_email,seat_limit) values(p_name,p_user,em,2) returning * into ent;
    insert into public.enterprise_members(enterprise_id,user_id,email,role,status,joined_at) values(ent.id,p_user,em,'owner','active',n);
    return jsonb_build_object('ok',true,'enterprise_id',ent.id);
  elsif p_action='accept' then
    select * into inv from public.enterprise_invites where token=p_token;
    if not found or inv.status<>'pending' or inv.expires_at<=n or inv.expires_at is null or lower(inv.email)<>em then raise exception 'Invalid or expired invitation'; end if;
    select * into ent from public.enterprises where id=inv.enterprise_id;
    if not found or not cana_private.active_subscription(ent.owner_email) then raise exception 'Inviting membership inactive'; end if;
    if exists(select 1 from public.enterprise_members where user_id=p_user and status='active') or exists(select 1 from public.enterprises where owner_user_id=p_user) then raise exception 'Already part of a team'; end if;
    select * into m from public.enterprise_members where enterprise_id=ent.id and lower(email)=em and status='invited' limit 1;
    if not found then raise exception 'Seat unavailable'; end if;
    if (select count(*) from public.enterprise_members where enterprise_id=ent.id and status='active')>=least(ent.seat_limit,2) then raise exception 'No available seat'; end if;
    update public.enterprise_members set user_id=p_user,status='active',joined_at=n where id=m.id;
    update public.enterprise_invites set status='accepted' where token=p_token;
    return jsonb_build_object('ok',true,'enterprise',ent.name,'department',inv.department);
  end if;
  select * into ent from public.enterprises where id=p_team and owner_user_id=p_user;
  if not found or not cana_private.active_subscription(em) then raise exception 'Active team owner required'; end if;
  if p_action='invite' then
    if target='' or target=em or char_length(target)>254 or p_token is null or char_length(p_token)<>64 then raise exception 'Invalid invitation'; end if;
    -- Expired invites cannot occupy a seat forever.
    update public.enterprise_invites set status='expired' where enterprise_id=ent.id and status='pending' and expires_at<=n;
    update public.enterprise_members m1 set status='removed' where m1.enterprise_id=ent.id and m1.status='invited'
      and not exists(select 1 from public.enterprise_invites i where i.enterprise_id=ent.id and lower(i.email)=lower(m1.email) and i.status='pending' and i.expires_at>n);
    if exists(select 1 from public.enterprise_members where lower(email)=target and status='active') then raise exception 'This person already belongs to a team'; end if;
    if exists(select 1 from public.enterprise_invites where lower(email)=target and status='pending' and expires_at>n) then raise exception 'This person already has a pending invitation'; end if;
    if (select count(*) from public.enterprise_members where enterprise_id=ent.id and status in ('invited','active'))>=least(ent.seat_limit,2) then raise exception 'All team seats are in use'; end if;
    insert into public.enterprise_members(enterprise_id,email,department,role,status) values(ent.id,target,left(coalesce(p_department,''),100),'member','invited')
      on conflict(enterprise_id,lower(email)) do update set status='invited',user_id=null,joined_at=null,department=excluded.department;
    insert into public.enterprise_invites(token,enterprise_id,email,department,status,expires_at) values(p_token,ent.id,target,left(coalesce(p_department,''),100),'pending',n+interval '7 days');
    return jsonb_build_object('ok',true,'enterprise',ent.name);
  elsif p_action='remove' then
    select * into m from public.enterprise_members where id=p_seat and enterprise_id=ent.id and role<>'owner' and status in ('active','invited');
    if not found then raise exception 'Seat unavailable'; end if;
    update public.enterprise_members set status='removed' where id=m.id;
    update public.enterprise_invites set status='revoked' where enterprise_id=ent.id and lower(email)=lower(m.email) and status='pending';
    return jsonb_build_object('ok',true);
  end if;
  raise exception 'Unknown team action';
end $$;
revoke all on function public.manage_cana_team(uuid,text,uuid,text,text,text,text,uuid) from public,anon,authenticated;
grant execute on function public.manage_cana_team(uuid,text,uuid,text,text,text,text,uuid) to service_role;

alter table public.tender_requests add column if not exists allowance_scope text;
create index if not exists tender_requests_scope_month_idx on public.tender_requests(allowance_scope,created_at);
create or replace function public.cana_sat_request(p_user uuid,p_link text default null,p_company text default null,p_note text default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare em text:=cana_private.email_for(p_user); ent public.enterprises%rowtype; owner_email text; scope_key text;
  team_emails text[]; allowed integer; used integer; plan_name text; start_at timestamptz:=date_trunc('month',now() at time zone 'UTC') at time zone 'UTC';
  sat public.tender_requests%rowtype;
begin
  if em is null or not cana_private.active_for(p_user) then raise exception 'Active membership required'; end if;
  perform pg_advisory_xact_lock(hashtextextended('cana-team-management',0));
  select e.* into ent from public.enterprises e where e.owner_user_id=p_user or exists(select 1 from public.enterprise_members m where m.enterprise_id=e.id and m.user_id=p_user and lower(m.email)=em and m.status='active') limit 1;
  if found then
    owner_email:=ent.owner_email; scope_key:='team:'||ent.id::text;
    select array_agg(distinct lower(email)) into team_emails from public.enterprise_members where enterprise_id=ent.id;
    team_emails:=array_append(coalesce(team_emails,array[]::text[]),lower(owner_email));
  else
    owner_email:=em; scope_key:='member:'||p_user::text; team_emails:=array[em];
  end if;
  if not cana_private.active_subscription(owner_email) then raise exception 'Active membership required'; end if;
  select s.plan into plan_name from public.subscriptions s where lower(s.email)=lower(owner_email) and s.status in ('active','trialing','past_due') order by s.current_period_end desc nulls first limit 1;
  allowed:=case plan_name when 'gold' then 3 when 'pro' then 1 else 0 end;
  select count(*) into used from public.tender_requests t where t.created_at>=start_at and
    (t.allowance_scope=scope_key or (ent.id is not null and t.allowance_scope='member:'||ent.owner_user_id::text) or (t.allowance_scope is null and (lower(t.email)=any(team_emails) or t.user_id=p_user)));
  if p_link is null then return jsonb_build_object('plan',plan_name,'limit',allowed,'used',used,'remaining',greatest(allowed-used,0)); end if;
  if used>=allowed then return jsonb_build_object('limitReached',true,'plan',plan_name,'limit',allowed,'used',used,'remaining',0); end if;
  if char_length(p_link)>2048 or p_link !~ '^https?://' then raise exception 'Invalid tender link'; end if;
  if exists(select 1 from public.tender_requests t where t.created_at>=start_at and t.link=p_link and (t.allowance_scope=scope_key or (ent.id is not null and t.allowance_scope='member:'||ent.owner_user_id::text) or (t.allowance_scope is null and (lower(t.email)=any(team_emails) or t.user_id=p_user)))) then
    return jsonb_build_object('duplicate',true,'plan',plan_name,'limit',allowed,'used',used,'remaining',greatest(allowed-used,0));
  end if;
  insert into public.tender_requests(user_id,email,company_name,link,note,status,allowance_scope)
    values(p_user,em,left(coalesce(p_company,''),300),p_link,left(coalesce(p_note,''),2000),'new',scope_key) returning * into sat;
  return jsonb_build_object('ok',true,'id',sat.id,'plan',plan_name,'limit',allowed,'used',used+1,'remaining',greatest(allowed-used-1,0));
end $$;
revoke all on function public.cana_sat_request(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.cana_sat_request(uuid,text,text,text) to service_role;
