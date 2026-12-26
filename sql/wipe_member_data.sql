-- Powers the owner-only "wipe test accounts" button (admin-wipe-accounts.js).
-- One atomic truncate of every table that holds member data. SECURITY DEFINER so
-- it runs with the owner's privileges when called via the service key, bypassing
-- RLS. It does NOT touch logins or storage files (the function handles those) and
-- it leaves tenders, cana_knowledge, admin_users, admin_audit_log, app_config and
-- waitlist alone. Run this once in the Supabase SQL editor to enable the button.

create or replace function public.wipe_member_data()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  truncate table
    subscriptions,
    membership_applications,
    membership_activations,
    membership_invoices,
    membership_payments,
    saved_tenders,
    business_accounts,
    review_charges,
    review_usage,
    cana_jobs,
    cana_responses,
    company_profiles,
    enterprises,
    enterprise_members,
    enterprise_invites,
    itx_jobs,
    tender_requests,
    tender_alerts,
    push_tokens,
    vault_documents,
    ai_usage
  restart identity cascade;
end;
$$;

-- Only the service role may execute it (the anon/browser key cannot).
revoke all on function public.wipe_member_data() from public, anon, authenticated;
grant execute on function public.wipe_member_data() to service_role;
