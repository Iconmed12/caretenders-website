-- Soft deletion keeps CRM audit and cancellation mail. No membership or billing changes.
alter table public.cana_sales_leads add column archived_at timestamptz;
create unique index cana_sales_active_email_key on public.cana_sales_leads(email) where archived_at is null;
alter table public.cana_sales_leads drop constraint cana_sales_leads_email_key;

create or replace function public.cana_sales_archive(p_lead uuid,p_actor text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare l public.cana_sales_leads%rowtype; m public.cana_sales_meetings%rowtype; count_cancelled int:=0;
begin
 perform pg_advisory_xact_lock(hashtextextended('cana-sales-calendar',0));
 select * into l from public.cana_sales_leads where id=p_lead and archived_at is null;
 if not found then raise exception 'Prospect not found'; end if;
 for m in select * from public.cana_sales_meetings where lead_id=l.id and (status='requested' or (status='confirmed' and starts_at>now())) loop
   perform public.cana_sales_manage('cancel',l.id,p_actor,m.id,null,null,'Prospect removed from CRM',null,null);
   count_cancelled:=count_cancelled+1;
 end loop;
 update public.cana_sales_mail set cancelled_at=now()
 where meeting_id in (select id from public.cana_sales_meetings where lead_id=l.id)
 and sent_at is null and cancelled_at is null and kind<>'cancelled';
 update public.cana_sales_leads set archived_at=now(),updated_at=now(),follow_up_at=null where id=l.id;
 insert into public.cana_sales_activity(lead_id,actor,action,note) values(l.id,p_actor,'prospect_deleted','Removed from active CRM; history retained');
 return jsonb_build_object('ok',true,'cancelled',count_cancelled);
end $$;
revoke all on function public.cana_sales_archive(uuid,text) from public,anon,authenticated;
grant execute on function public.cana_sales_archive(uuid,text) to service_role;
create or replace function public.cana_sales_request(p_email text,p_name text,p_company text,p_phone text,p_kind text,p_date date,p_time text,p_note text,p_source text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare l public.cana_sales_leads%rowtype; m public.cana_sales_meetings%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended('cana-sales-calendar',0));
 if p_kind not in ('demo','onboarding') or p_source not in ('website','member','staff') or p_email is null then raise exception 'Invalid request'; end if;
 insert into public.cana_sales_leads(email,contact_name,company_name,phone,stage,source)
 values(lower(p_email),p_name,p_company,coalesce(p_phone,''),case when p_source='member' then 'activated' else 'new' end,p_source)
 on conflict(email) where archived_at is null do nothing;
 select * into l from public.cana_sales_leads where email=lower(p_email) and archived_at is null;
 if p_source='member' and l.stage<>'activated' then update public.cana_sales_leads set stage='activated',updated_at=now() where id=l.id; end if;
 select * into m from public.cana_sales_meetings where lead_id=l.id and kind=p_kind and status in ('requested','confirmed') limit 1;
 if found then return jsonb_build_object('created',false,'lead_id',l.id,'meeting_id',m.id); end if;
 -- Repeated public requests cannot generate unlimited email to the team.
 if p_source<>'staff' and exists(select 1 from public.cana_sales_meetings where lead_id=l.id and kind=p_kind and created_at>now()-interval '24 hours') then return jsonb_build_object('created',false,'lead_id',l.id); end if;
 insert into public.cana_sales_meetings(lead_id,kind,preferred_date,preferred_time,request_note,duration_minutes)
 values(l.id,p_kind,p_date,coalesce(p_time,''),coalesce(p_note,''),case when p_kind='demo' then 30 else 45 end) returning * into m;
 update public.cana_sales_leads set updated_at=now() where id=l.id;
 insert into public.cana_sales_activity(lead_id,actor,action,note) values(l.id,p_source,p_kind||'_requested',coalesce(p_note,''));
 insert into public.cana_sales_mail(meeting_id,revision,kind,recipient,payload)
 values(m.id,0,'request','hello@getcana.co.uk',jsonb_build_object('name',l.contact_name,'company',l.company_name,'email',l.email,'kind',m.kind,'preferred_date',m.preferred_date,'preferred_time',m.preferred_time));
 return jsonb_build_object('created',true,'lead_id',l.id,'meeting_id',m.id);
end $$;
revoke all on function public.cana_sales_request(text,text,text,text,text,date,text,text,text) from public,anon,authenticated;
grant execute on function public.cana_sales_request(text,text,text,text,text,date,text,text,text) to service_role;

create or replace function public.cana_sales_manage(p_action text,p_lead uuid,p_actor text,p_meeting uuid default null,p_stage text default null,p_follow_up date default null,p_note text default null,p_local text default null,p_url text default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare l public.cana_sales_leads%rowtype; m public.cana_sales_meetings%rowtype; st timestamptz; payload jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('cana-sales-calendar',0));
 select * into l from public.cana_sales_leads where id=p_lead and archived_at is null;
 if not found then raise exception 'Prospect not found'; end if;
 if p_action='update' then
   update public.cana_sales_leads set stage=coalesce(p_stage,stage),follow_up_at=p_follow_up,updated_at=now() where id=l.id;
   insert into public.cana_sales_activity(lead_id,actor,action,note) values(l.id,p_actor,'pipeline_updated',coalesce(p_note,''));
   return jsonb_build_object('ok',true);
 end if;
 select * into m from public.cana_sales_meetings where id=p_meeting and lead_id=l.id;
 if not found then raise exception 'Meeting not found'; end if;
 if p_action='schedule' then
   if m.status not in ('requested','confirmed') then raise exception 'Meeting cannot be scheduled'; end if;
   st:=p_local::timestamp at time zone 'Europe/London';
   if st is null or st<=now() or st>now()+interval '180 days' or (st at time zone 'Europe/London')<>p_local::timestamp then raise exception 'Choose a valid future UK date and time'; end if;
   if m.starts_at is distinct from st and not exists(select 1 from public.cana_sales_available_slots((st at time zone 'Europe/London')::date,m.kind,m.id) s where s.slot=to_char(st at time zone 'Europe/London','HH24:MI')) then raise exception 'This time is no longer available'; end if;
   if p_url is null or p_url !~ '^https://[^[:space:]]+$' then raise exception 'A valid HTTPS meeting link is required'; end if;
   if m.starts_at is distinct from st and exists(select 1 from public.cana_sales_meetings x where x.id<>m.id and x.status='confirmed' and x.starts_at<st+make_interval(mins=>m.duration_minutes+15) and x.starts_at+make_interval(mins=>x.duration_minutes+15)>st) then raise exception 'This time overlaps another meeting'; end if;
   update public.cana_sales_meetings set status='confirmed',starts_at=st,preferred_date=(st at time zone 'Europe/London')::date,preferred_time=to_char(st at time zone 'Europe/London','HH24:MI'),meeting_url=p_url,revision=revision+1,updated_at=now() where id=m.id returning * into m;
   if m.kind='demo' and l.stage in ('new','demo_booked') then update public.cana_sales_leads set stage='demo_booked',updated_at=now() where id=l.id; end if;
   update public.cana_sales_mail set cancelled_at=now() where meeting_id=m.id and kind<>'request' and sent_at is null;
   payload:=jsonb_build_object('name',l.contact_name,'company',l.company_name,'kind',m.kind,'starts_at',m.starts_at,'duration',m.duration_minutes,'url',m.meeting_url);
   insert into public.cana_sales_mail(meeting_id,revision,kind,recipient,payload) values(m.id,m.revision,'confirmation',l.email,payload);
   if st>now()+interval '1 hour' then
     insert into public.cana_sales_mail(meeting_id,revision,kind,recipient,payload,available_at)
       values(m.id,m.revision,'reminder',l.email,payload,case when st>now()+interval '25 hours' then st-interval '24 hours' else st-interval '1 hour' end);
   end if;
 elsif p_action in ('complete','cancel','no_show') then
   if (p_action='complete' or p_action='no_show') and (m.status<>'confirmed' or m.starts_at>now()) then raise exception 'Meeting has not taken place'; end if;
   if p_action='cancel' and m.status not in ('requested','confirmed') then raise exception 'Meeting cannot be cancelled'; end if;
   if p_action='cancel' and m.status='confirmed' then
     insert into public.cana_sales_mail(meeting_id,revision,kind,recipient,payload)
     values(m.id,m.revision+1,'cancelled',l.email,jsonb_build_object('name',l.contact_name,'kind',m.kind,'starts_at',m.starts_at));
   end if;
   update public.cana_sales_mail set cancelled_at=now() where meeting_id=m.id and kind in ('confirmation','reminder') and sent_at is null;
   update public.cana_sales_meetings set status=case p_action when 'complete' then 'completed' when 'cancel' then 'cancelled' else 'no_show' end,revision=revision+1,updated_at=now() where id=m.id;
   if p_action='complete' and m.kind='demo' and l.stage in ('new','demo_booked') then update public.cana_sales_leads set stage='demo_completed',updated_at=now() where id=l.id; end if;
   if p_action in ('cancel','no_show') and m.kind='demo' and l.stage='demo_booked' then update public.cana_sales_leads set stage='awaiting_decision',updated_at=now() where id=l.id; end if;
 elsif p_action='send_application' then
   if m.kind<>'demo' or m.status<>'completed' then raise exception 'Complete the demo first'; end if;
   insert into public.cana_sales_mail(meeting_id,revision,kind,recipient,payload) values(m.id,m.revision,'follow_up',l.email,jsonb_build_object('name',l.contact_name,'kind',m.kind)) on conflict do nothing;
   update public.cana_sales_leads set stage='awaiting_decision',updated_at=now() where id=l.id and stage in ('new','demo_booked','demo_completed');
 else raise exception 'Invalid action'; end if;
 insert into public.cana_sales_activity(lead_id,actor,action,note) values(l.id,p_actor,p_action||'_'||m.kind,coalesce(p_note,''));
 return jsonb_build_object('ok',true);
end $$;
revoke all on function public.cana_sales_manage(text,uuid,text,uuid,text,date,text,text,text) from public,anon,authenticated;
grant execute on function public.cana_sales_manage(text,uuid,text,uuid,text,date,text,text,text) to service_role;

