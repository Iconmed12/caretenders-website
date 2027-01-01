-- Connection setup requests for all active members. Automation entitlement
-- remains separate; this migration grants no portal access or paid benefits.
begin;
create table if not exists public.portal_assist_member_requests (
 user_id uuid not null references auth.users(id) on delete cascade,
 portal text not null check(portal='procontract'),
 state text not null check(state in ('setup_requested','cancelled')),
 requested_at timestamptz not null,
 expires_at timestamptz not null,
 primary key(user_id,portal)
);
alter table public.portal_assist_member_requests enable row level security;
revoke all on public.portal_assist_member_requests from public,anon,authenticated;
grant select,insert,update,delete on public.portal_assist_member_requests to service_role;

create or replace function public.portal_assist_member_connection_state(p_user_id uuid,p_action text)
returns jsonb language plpgsql security invoker set search_path=public,pg_temp as $$
declare connection_state text;
begin
 if p_user_id is null or p_action is null or p_action not in ('status','request','cancel') then
  raise exception 'Invalid connection action';
 end if;
 -- Called only by the server after validating the caller's active membership.
 if p_action='request' then
  insert into public.portal_assist_member_requests(user_id,portal,state,requested_at,expires_at)
  values(p_user_id,'procontract','setup_requested',now(),now()+interval '24 hours')
  on conflict(user_id,portal) do update set
    state='setup_requested',requested_at=excluded.requested_at,expires_at=excluded.expires_at
  where portal_assist_member_requests.state='cancelled' or portal_assist_member_requests.expires_at<=now();
 elsif p_action='cancel' then
  update public.portal_assist_member_requests set state='cancelled',expires_at=now()
    where user_id=p_user_id and portal='procontract' and state='setup_requested';
 end if;
 select state into connection_state from public.portal_assist_member_requests
  where user_id=p_user_id and portal='procontract' and expires_at>now();
 return jsonb_build_object('eligible',true,'status',
  case when connection_state='setup_requested' then 'setup_requested' else 'not_connected' end);
end $$;
revoke all on function public.portal_assist_member_connection_state(uuid,text) from public,anon,authenticated;
grant execute on function public.portal_assist_member_connection_state(uuid,text) to service_role;
commit;
