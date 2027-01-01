-- Additive pilot connection tables. No generation or billing changes.
-- Setup requests are not portal sessions. No passwords, cookies or tokens.
begin;
create table if not exists public.portal_assist_entitlements (
  org_id uuid not null,
  user_id uuid not null,
  enabled boolean not null default false,
  valid_until timestamptz not null,
  primary key(org_id,user_id)
);
alter table public.portal_assist_entitlements enable row level security;
revoke all on public.portal_assist_entitlements from public,anon,authenticated;
grant select,insert,update,delete on public.portal_assist_entitlements to service_role;
create table if not exists public.portal_assist_connections (
  org_id uuid not null,
  user_id uuid not null,
  portal text not null check(portal='procontract'),
  state text not null check(state in ('setup_requested','cancelled')),
  requested_at timestamptz not null,
  expires_at timestamptz not null,
  primary key(org_id,user_id,portal),
  foreign key(org_id,user_id) references public.portal_assist_entitlements(org_id,user_id)
);
alter table public.portal_assist_connections enable row level security;
revoke all on public.portal_assist_connections from public,anon,authenticated;
grant select,insert,update,delete on public.portal_assist_connections to service_role;

create or replace function public.portal_assist_connection_state(p_user_id uuid,p_action text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare
  selected_org uuid;
  grant_count integer;
  connection_state text;
begin
  if p_action is null or p_action not in ('status','request','cancel') then
    raise exception 'Invalid connection action';
  end if;
  -- Serialise requests on the active entitlement, and fail closed if the pilot
  -- user has no unique eligible organisation. Only service-role can execute.
  perform 1 from public.portal_assist_entitlements
    where user_id=p_user_id and enabled and valid_until>now()
    order by org_id for update;
  select count(*),min(org_id::text)::uuid into grant_count,selected_org
    from public.portal_assist_entitlements
    where user_id=p_user_id and enabled and valid_until>now();
  if grant_count<>1 then return jsonb_build_object('eligible',false); end if;

  if p_action='request' then
    insert into public.portal_assist_connections(org_id,user_id,portal,state,requested_at,expires_at)
    values(selected_org,p_user_id,'procontract','setup_requested',now(),now()+interval '24 hours')
    on conflict(org_id,user_id,portal) do update set
      state='setup_requested',requested_at=excluded.requested_at,expires_at=excluded.expires_at
    where portal_assist_connections.state='cancelled' or portal_assist_connections.expires_at<=now();
  elsif p_action='cancel' then
    update public.portal_assist_connections set state='cancelled',expires_at=now()
      where org_id=selected_org and user_id=p_user_id and portal='procontract' and state='setup_requested';
  end if;

  select state into connection_state from public.portal_assist_connections
    where org_id=selected_org and user_id=p_user_id and portal='procontract' and expires_at>now();
  return jsonb_build_object('eligible',true,'status',
    case when connection_state='setup_requested' then 'setup_requested' else 'not_connected' end);
end $$;
revoke all on function public.portal_assist_connection_state(uuid,text) from public,anon,authenticated;
grant execute on function public.portal_assist_connection_state(uuid,text) to service_role;
commit;
