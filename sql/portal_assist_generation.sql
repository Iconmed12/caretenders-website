-- Development branch only. Do not apply until approved and tested against the
-- actual database schema. No existing membership, billing or generation changes.
begin;
create table if not exists public.portal_assist_entitlements (
  org_id uuid not null,
  user_id uuid not null,
  enabled boolean not null default false,
  valid_until timestamptz not null,
  primary key(org_id,user_id)
);
create table if not exists public.portal_assist_generation_links (
  job_id uuid primary key,
  org_id uuid not null,
  user_id uuid not null,
  tender_id text not null,
  lot_ref text,
  lot_name text,
  portal text not null default 'procontract' check(portal='procontract'),
  expires_at timestamptz not null,
  state text not null default 'linked' check(state in ('linked','drafts_ready','revoked')),
  drafts jsonb,
  captured_at timestamptz,
  foreign key(org_id,user_id) references public.portal_assist_entitlements(org_id,user_id)
);
alter table public.portal_assist_entitlements enable row level security;
alter table public.portal_assist_generation_links enable row level security;
revoke all on public.portal_assist_entitlements, public.portal_assist_generation_links from public, anon, authenticated;
grant select, insert, update, delete on public.portal_assist_entitlements, public.portal_assist_generation_links to service_role;

-- Capture only a currently authorised, linked, exact source job. Ordinary Gold
-- generation has no link and returns false, without persisting any answer.
create or replace function public.portal_assist_capture_generation(p_job_id uuid,p_drafts jsonb)
returns boolean language plpgsql security invoker set search_path=public,pg_temp as $$
declare affected integer;
begin
  if p_drafts is null or jsonb_typeof(p_drafts) <> 'array' then return false; end if;
  if jsonb_array_length(p_drafts)>250 or octet_length(p_drafts::text)>2097152 then return false; end if;
  update public.portal_assist_generation_links l
  set drafts=p_drafts,state='drafts_ready',captured_at=now()
  from public.portal_assist_entitlements e, public.cana_jobs j
  where l.job_id=p_job_id and l.state='linked' and l.expires_at>now()
    and e.org_id=l.org_id and e.user_id=l.user_id and e.enabled and e.valid_until>now()
    and j.id::text=l.job_id::text and j.request_user_id::text=l.user_id::text
    and j.status='completing_sq'
    and j.request_payload->>'tenderId'=l.tender_id
    and (j.request_payload->>'lotRef') is not distinct from l.lot_ref
    and (j.request_payload->>'lotName') is not distinct from l.lot_name;
  get diagnostics affected = row_count;
  return affected=1;
end $$;
revoke all on function public.portal_assist_capture_generation(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.portal_assist_capture_generation(uuid,jsonb) to service_role;

-- Read requires exact tenant/user/tender/lot binding and current entitlement,
-- not simply a job ID. Only successful ordinary generation is consumed.
create or replace function public.portal_assist_read_generation(
  p_job_id uuid,p_org_id uuid,p_user_id uuid,p_tender_id text,p_lot_ref text,p_lot_name text
) returns jsonb language sql stable security invoker set search_path=public,pg_temp as $$
  select jsonb_build_object('jobId',l.job_id,'orgId',l.org_id,'userId',l.user_id,'tenderId',l.tender_id,
      'lotRef',l.lot_ref,'lotName',l.lot_name,'drafts',l.drafts)
  from public.portal_assist_generation_links l
  join public.portal_assist_entitlements e on e.org_id=l.org_id and e.user_id=l.user_id
  join public.cana_jobs j on j.id::text=l.job_id::text and j.request_user_id::text=l.user_id::text
  where l.job_id=p_job_id and l.org_id=p_org_id and l.user_id=p_user_id and l.tender_id=p_tender_id
    and l.lot_ref is not distinct from p_lot_ref and l.lot_name is not distinct from p_lot_name
    and l.state='drafts_ready' and l.expires_at>now() and e.enabled and e.valid_until>now()
    and j.status='complete' and j.request_payload->>'tenderId'=l.tender_id
    and (j.request_payload->>'lotRef') is not distinct from l.lot_ref
    and (j.request_payload->>'lotName') is not distinct from l.lot_name
$$;
revoke all on function public.portal_assist_read_generation(uuid,uuid,uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.portal_assist_read_generation(uuid,uuid,uuid,text,text,text) to service_role;
commit;
