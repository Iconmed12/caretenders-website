-- Separate complimentary access from actual membership applications and invoices.
create table public.cana_direct_accounts (
 user_id uuid primary key references auth.users(id) on delete cascade,
 email text not null unique,
 full_name text not null,
 company_name text not null,
 kind text not null check(kind in ('test','trial','complimentary')),
 created_at timestamptz not null default now()
);
alter table public.cana_direct_accounts enable row level security;
revoke all on public.cana_direct_accounts from public,anon,authenticated;
grant select,insert,update,delete on public.cana_direct_accounts to service_role;
create function public.cana_direct_account_available(p_email text) returns boolean language sql security invoker set search_path='' as $$
 select not (exists(select 1 from public.subscriptions where lower(email)=lower(p_email)) or exists(select 1 from public.membership_applications where lower(email)=lower(p_email)) or exists(select 1 from public.enterprise_members where lower(email)=lower(p_email)) or exists(select 1 from public.enterprises where lower(owner_email)=lower(p_email)) or exists(select 1 from public.admin_users where lower(email)=lower(p_email)))
$$;
create function public.cana_direct_account_create(p_user uuid,p_email text,p_name text,p_company text,p_kind text,p_days integer) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_kind not in ('test','trial','complimentary') or p_days not in (7,14,30,90,365) or cana_private.email_for(p_user) is distinct from lower(p_email) then raise exception 'Invalid direct account'; end if;
 if exists(select 1 from public.subscriptions where lower(email)=lower(p_email)) or exists(select 1 from public.membership_applications where lower(email)=lower(p_email)) or exists(select 1 from public.enterprise_members where lower(email)=lower(p_email)) or exists(select 1 from public.enterprises where lower(owner_email)=lower(p_email)) or exists(select 1 from public.admin_users where lower(email)=lower(p_email)) then raise exception 'Existing account record'; end if;
 insert into public.cana_direct_accounts(user_id,email,full_name,company_name,kind) values(p_user,lower(p_email),p_name,p_company,p_kind);
 insert into public.subscriptions(id,email,product,plan,status,current_period_end,term_months) values('direct_'||p_user,lower(p_email),'complimentary','gold','active',now()+make_interval(days=>p_days),null);
 insert into public.company_profiles(user_id,company_name,contact_email,contact_first_name,contact_last_name) select p_user,p_company,lower(p_email),split_part(p_name,' ',1),trim(substr(p_name,length(split_part(p_name,' ',1))+1)) where not exists(select 1 from public.company_profiles where user_id=p_user);
 return true;
end $$;
create function public.cana_direct_accounts_list() returns jsonb language sql security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(a)||jsonb_build_object('status',case when s.status='active' and s.current_period_end<=now() then 'expired' else coalesce(s.status,'inactive') end,'expires_at',s.current_period_end) order by a.created_at desc),'[]'::jsonb) from public.cana_direct_accounts a left join public.subscriptions s on s.id='direct_'||a.user_id
$$;
create function public.cana_direct_account_manage(p_user uuid,p_action text,p_days integer) returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from public.cana_direct_accounts where user_id=p_user) or p_action not in ('suspend','reactivate','extend') or p_days not in (7,14,30,90,365) then raise exception 'Invalid direct account action'; end if;
 update public.subscriptions set status=case when p_action='suspend' then 'suspended' else 'active' end,current_period_end=case when p_action='suspend' then current_period_end when p_action='extend' then greatest(now(),current_period_end)+make_interval(days=>p_days) else now()+make_interval(days=>p_days) end,updated_at=now() where id='direct_'||p_user and product='complimentary';
 if not found then raise exception 'Missing direct membership'; end if;
 return true;
end $$;
revoke all on function public.cana_direct_account_available(text),public.cana_direct_account_create(uuid,text,text,text,text,integer),public.cana_direct_accounts_list(),public.cana_direct_account_manage(uuid,text,integer) from public,anon,authenticated;
grant execute on function public.cana_direct_account_available(text),public.cana_direct_account_create(uuid,text,text,text,text,integer),public.cana_direct_accounts_list(),public.cana_direct_account_manage(uuid,text,integer) to service_role;
-- Complimentary access expires exactly at its set date, without paid renewal grace.
create or replace function cana_private.active_subscription(p_email text)
returns boolean language sql stable security definer set search_path='' as $$
 select coalesce((select case when s.current_period_end is null then s.status='active' and s.product is distinct from 'complimentary' else s.current_period_end+case when s.product='complimentary' then interval '0 days' else interval '3 days' end>now() end from public.subscriptions s where lower(s.email)=lower(p_email) and s.status in ('active','trialing','past_due') order by s.current_period_end desc nulls first limit 1),false)
$$;
