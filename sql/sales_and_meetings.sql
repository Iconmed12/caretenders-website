-- Sales CRM. Only service-role Netlify functions access these tables.
create table public.cana_sales_leads (
 id uuid primary key default gen_random_uuid(),
 email text not null unique check (email=lower(email) and length(email)<=254),
 contact_name text not null check (length(contact_name) between 1 and 150),
 company_name text not null check (length(company_name) between 1 and 200),
 phone text not null default '' check(length(phone)<=40),
 stage text not null default 'new' check(stage in ('new','demo_booked','demo_completed','awaiting_decision','application','activated','closed')),
 source text not null default 'website',
 follow_up_at date,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table public.cana_sales_meetings (
 id uuid primary key default gen_random_uuid(),
 lead_id uuid not null references public.cana_sales_leads(id),
 kind text not null check(kind in ('demo','onboarding')),
 status text not null default 'requested' check(status in ('requested','confirmed','completed','cancelled','no_show')),
 preferred_date date,
 preferred_time text not null default '',
 request_note text not null default '',
 starts_at timestamptz,
 duration_minutes int not null check(duration_minutes in (30,45)),
 meeting_url text not null default '',
 revision int not null default 0,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create unique index cana_sales_one_open_meeting on public.cana_sales_meetings(lead_id,kind) where status in ('requested','confirmed');
create index cana_sales_meetings_date on public.cana_sales_meetings(starts_at) where status='confirmed';
create table public.cana_sales_activity (
 id uuid primary key default gen_random_uuid(),
 lead_id uuid not null references public.cana_sales_leads(id),
 actor text not null,
 action text not null,
 note text not null default '',
 created_at timestamptz not null default now()
);
create index cana_sales_activity_lead on public.cana_sales_activity(lead_id,created_at desc);
create table public.cana_sales_mail (
 id uuid primary key default gen_random_uuid(),
 meeting_id uuid not null references public.cana_sales_meetings(id),
 revision int not null,
 kind text not null check(kind in ('request','confirmation','reminder','cancelled','follow_up')),
 recipient text not null,
 payload jsonb not null,
 available_at timestamptz not null default now(),
 sent_at timestamptz,
 cancelled_at timestamptz,
 lease_until timestamptz,
 attempts int not null default 0,
 last_error text,
 unique(meeting_id,revision,kind)
);
create index cana_sales_mail_due on public.cana_sales_mail(available_at) where sent_at is null and cancelled_at is null;
alter table public.cana_sales_leads enable row level security;
alter table public.cana_sales_meetings enable row level security;
alter table public.cana_sales_activity enable row level security;
alter table public.cana_sales_mail enable row level security;
revoke all on public.cana_sales_leads,public.cana_sales_meetings,public.cana_sales_activity,public.cana_sales_mail from public,anon,authenticated;
grant select,insert,update,delete on public.cana_sales_leads,public.cana_sales_meetings,public.cana_sales_activity,public.cana_sales_mail to service_role;

-- Atomic deduplication and request record. An anonymous visitor cannot update a prior lead.
create function public.cana_sales_request(p_email text,p_name text,p_company text,p_phone text,p_kind text,p_date date,p_time text,p_note text,p_source text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare l public.cana_sales_leads%rowtype; m public.cana_sales_meetings%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended('cana-sales-calendar',0));
 if p_kind not in ('demo','onboarding') or p_source not in ('website','member','staff') or p_email is null then raise exception 'Invalid request'; end if;
 insert into public.cana_sales_leads(email,contact_name,company_name,phone,stage,source)
 values(lower(p_email),p_name,p_company,coalesce(p_phone,''),case when p_source='member' then 'activated' else 'new' end,p_source)
 on conflict(email) do nothing;
 select * into l from public.cana_sales_leads where email=lower(p_email);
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

-- One shared sales calendar. All schedule/complete/cancel operations are serialised.
create function public.cana_sales_manage(p_action text,p_lead uuid,p_actor text,p_meeting uuid default null,p_stage text default null,p_follow_up date default null,p_note text default null,p_local text default null,p_url text default null)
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
   if p_url is null or p_url !~ '^https://[^[:space:]]+$' then raise exception 'A valid HTTPS meeting link is required'; end if;
   if exists(select 1 from public.cana_sales_meetings x where x.id<>m.id and x.status='confirmed' and x.starts_at<st+make_interval(mins=>m.duration_minutes) and x.starts_at+make_interval(mins=>x.duration_minutes)>st) then raise exception 'This time overlaps another meeting'; end if;
   update public.cana_sales_meetings set status='confirmed',starts_at=st,meeting_url=p_url,revision=revision+1,updated_at=now() where id=m.id returning * into m;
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

-- Queue leases survive overlapping scheduled executions. Resend uses stable IDs.
create function public.cana_sales_claim_mail()
returns setof public.cana_sales_mail language sql security invoker set search_path='' as $$
 update public.cana_sales_mail m set lease_until=now()+interval '2 minutes',attempts=m.attempts+1
 where m.id in(select id from public.cana_sales_mail where sent_at is null and cancelled_at is null and available_at<=now()
 and attempts<8 and (lease_until is null or lease_until<now()) order by available_at limit 15 for update skip locked)
 returning m.*
$$;
revoke all on function public.cana_sales_claim_mail() from public,anon,authenticated;
grant execute on function public.cana_sales_claim_mail() to service_role;
