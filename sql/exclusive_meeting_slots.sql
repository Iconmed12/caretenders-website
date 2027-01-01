-- Exclusive UK meeting slots, shared by demos and member onboarding.
-- Confirmed bookings keep their slot even before a joining link is added.
-- Existing unconfirmed legacy requests remain untouched.
alter table public.cana_sales_meetings add constraint cana_sales_no_double_booking
 exclude using gist (tsrange(starts_at at time zone 'UTC',
 (starts_at at time zone 'UTC')+make_interval(mins=>duration_minutes+15),'[)') with &&)
 where (status='confirmed' and starts_at is not null);

create or replace function public.cana_sales_available_slots(p_date date,p_kind text,p_exclude uuid default null)
returns table(slot text) language sql stable security invoker set search_path='' as $$
 select to_char(t.local_start,'HH24:MI')
 from generate_series(p_date::timestamp+interval '9 hours',p_date::timestamp+interval '17 hours',interval '30 minutes') t(local_start)
 cross join lateral (select t.local_start at time zone 'Europe/London' as st, case when p_kind='onboarding' then 45 else 30 end as mins) v
 where p_kind in ('demo','onboarding') and extract(isodow from p_date) between 1 and 5
 and t.local_start+make_interval(mins=>v.mins)<=p_date::timestamp+interval '17 hours'
 and v.st>=now()+interval '24 hours' and v.st<=now()+interval '180 days'
 and not exists (select 1 from public.cana_sales_meetings m where m.status='confirmed'
 and (p_exclude is null or m.id<>p_exclude) and m.starts_at<v.st+make_interval(mins=>v.mins+15)
 and m.starts_at+make_interval(mins=>m.duration_minutes+15)>v.st)
 order by t.local_start
$$;
revoke all on function public.cana_sales_available_slots(date,text,uuid) from public,anon,authenticated;
grant execute on function public.cana_sales_available_slots(date,text,uuid) to service_role;

create or replace function public.cana_sales_book(p_email text,p_name text,p_company text,p_phone text,p_kind text,p_date date,p_time text,p_note text,p_source text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r jsonb; m public.cana_sales_meetings%rowtype; l public.cana_sales_leads%rowtype; st timestamptz; payload jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('cana-sales-calendar',0));
 if not exists(select 1 from public.cana_sales_available_slots(p_date,p_kind,null) s where s.slot=p_time) then raise exception 'This time is no longer available'; end if;
 r:=public.cana_sales_request(p_email,p_name,p_company,p_phone,p_kind,p_date,p_time,p_note,p_source);
 if not coalesce((r->>'created')::boolean,false) then raise exception 'Unable to book another meeting. Please contact hello@getcana.co.uk'; end if;
 st:=(p_date+p_time::time) at time zone 'Europe/London';
 update public.cana_sales_meetings set status='confirmed',starts_at=st,revision=1,updated_at=now() where id=(r->>'meeting_id')::uuid returning * into m;
 select * into l from public.cana_sales_leads where id=m.lead_id;
 if m.kind='demo' and l.stage in ('new','demo_booked') then update public.cana_sales_leads set stage='demo_booked',updated_at=now() where id=l.id; end if;
 insert into public.cana_sales_activity(lead_id,actor,action,note) values(l.id,p_source,m.kind||'_booked','');
 payload:=jsonb_build_object('name',l.contact_name,'company',l.company_name,'kind',m.kind,'starts_at',m.starts_at,'duration',m.duration_minutes,'url','');
 update public.cana_sales_mail set payload=cana_sales_mail.payload||jsonb_build_object('booked',true,'starts_at',st) where meeting_id=m.id and kind='request';
 insert into public.cana_sales_mail(meeting_id,revision,kind,recipient,payload) values(m.id,m.revision,'confirmation',l.email,payload);
 insert into public.cana_sales_mail(meeting_id,revision,kind,recipient,payload,available_at) values(m.id,m.revision,'reminder',l.email,payload,case when st>now()+interval '25 hours' then st-interval '24 hours' else st-interval '1 hour' end);
 return jsonb_build_object('ok',true,'lead_id',l.id,'meeting_id',m.id,'starts_at',st);
 exception when exclusion_violation then raise exception 'This time is no longer available';
end $$;
revoke all on function public.cana_sales_book(text,text,text,text,text,date,text,text,text) from public,anon,authenticated;
grant execute on function public.cana_sales_book(text,text,text,text,text,date,text,text,text) to service_role;
create or replace function public.cana_sales_manage(p_action text,p_lead uuid,p_actor text,p_meeting uuid default null,p_stage text default null,p_follow_up date default null,p_note text default null,p_local text default null,p_url text default null)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare l public.cana_sales_leads%rowtype; m public.cana_sales_meetings%rowtype; st timestamptz; payload jsonb;
begin
 perform pg_advisory_xact_lock(hashtextextended('cana-sales-calendar',0));
 select * into l from public.cana_sales_leads where id=p_lead;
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

