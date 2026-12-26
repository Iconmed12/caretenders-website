// OWNER ONLY. Full GDPR wipe of all member accounts: deletes every member
// login, clears all member data tables, and empties the file storage buckets,
// leaving nothing behind. Admin and staff logins are protected and never
// touched, and so are the tenders, knowledge base, config and waitlist.
//
// Safety:
//   - requireOwner: only an owner (KB-level) can call this.
//   - A confirmation phrase must be sent in the body, or nothing happens.
//   - A keep-list of protected emails (the ADMIN_EMAILS allow-list, every
//     admin_users row, and the owner's own login) is NEVER deleted.
//   - Every run is written to the admin audit log.
//
// This is deliberately a single powerful button, so the guards above matter.

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';
const CONFIRM_PHRASE = 'DELETE ALL ACCOUNTS';

// Belt and braces: this login is always protected even if ADMIN_EMAILS is unset.
const ALWAYS_KEEP = ['joelm@icon-medical.co.uk'];

// File storage buckets that hold uploaded member/company documents.
const STORAGE_BUCKETS = ['Vault', 'sq-docs'];

// Member data tables cleared by the wipe_member_data() SQL function. Listed here
// for reference only; the truncate itself lives in that function.
// subscriptions, membership_applications, membership_activations,
// membership_invoices, membership_payments, saved_tenders, business_accounts,
// review_charges, review_usage, cana_jobs, cana_responses, company_profiles,
// enterprises, enterprise_members, enterprise_invites, itx_jobs,
// tender_requests, tender_alerts, push_tokens, vault_documents, ai_usage

const { requireOwner, logAudit } = require('./_admin-auth');

function svcKey() { return process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY; }

async function listAllAuthUsers(key) {
  var users = [];
  var page = 1;
  // GoTrue paginates; 1000 per page is the max. Stop when a page comes back empty.
  for (;;) {
    var res = await fetch(SB_URL + '/auth/v1/admin/users?page=' + page + '&per_page=1000', {
      headers: { apikey: key, Authorization: 'Bearer ' + key }
    });
    if (!res.ok) throw new Error('Could not list logins (' + res.status + ')');
    var data = await res.json();
    var batch = Array.isArray(data) ? data : (data && data.users) || [];
    if (!batch.length) break;
    users = users.concat(batch);
    if (batch.length < 1000) break;
    page += 1;
    if (page > 50) break; // hard stop, 50k users is far beyond pre-launch
  }
  return users;
}

exports.handler = async (event) => {
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers: cors, body: JSON.stringify({ error: 'Method not allowed' }) };

  // Owner only.
  var denied = await requireOwner(event, 'admin-wipe-accounts', cors);
  if (denied) return denied;

  var body = {};
  try { body = JSON.parse(event.body || '{}'); } catch (e) { body = {}; }

  if (body.confirm !== CONFIRM_PHRASE) {
    return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Type ' + CONFIRM_PHRASE + ' to confirm. Nothing was deleted.' }) };
  }

  var key = svcKey();
  if (!key) return { statusCode: 500, headers: cors, body: JSON.stringify({ error: 'Service key not configured on the server; cannot wipe safely.' }) };

  var report = { logins_deleted: 0, logins_kept: 0, tables_cleared: false, buckets_emptied: [], errors: [] };

  // 1) Build the protected keep-list: always-keep + env allow-list + every admin_users row.
  var keep = {};
  ALWAYS_KEEP.forEach(function (e) { keep[e.toLowerCase()] = true; });
  String(process.env.ADMIN_EMAILS || '').split(',').map(function (s) { return s.trim().toLowerCase(); }).filter(Boolean).forEach(function (e) { keep[e] = true; });
  try {
    var aRes = await fetch(SB_URL + '/rest/v1/admin_users?select=email', { headers: { apikey: key, Authorization: 'Bearer ' + key } });
    if (aRes.ok) {
      var staff = await aRes.json();
      (staff || []).forEach(function (r) { if (r && r.email) keep[String(r.email).toLowerCase()] = true; });
    }
  } catch (e) { report.errors.push('Could not read admin_users (kept nobody extra): ' + e.message); }

  // 2) Delete every auth login that is not protected.
  try {
    var all = await listAllAuthUsers(key);
    for (var i = 0; i < all.length; i++) {
      var u = all[i];
      var email = (u && u.email ? String(u.email).toLowerCase() : '');
      if (email && keep[email]) { report.logins_kept += 1; continue; }
      var dRes = await fetch(SB_URL + '/auth/v1/admin/users/' + encodeURIComponent(u.id), {
        method: 'DELETE', headers: { apikey: key, Authorization: 'Bearer ' + key }
      });
      if (dRes.ok) { report.logins_deleted += 1; }
      else { report.errors.push('Login ' + (email || u.id) + ' not deleted (' + dRes.status + ')'); }
    }
  } catch (e) { report.errors.push('Login wipe failed: ' + e.message); }

  // 3) Clear all member data tables via the SQL function (one atomic truncate).
  try {
    var rRes = await fetch(SB_URL + '/rest/v1/rpc/wipe_member_data', {
      method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }, body: '{}'
    });
    if (rRes.ok) { report.tables_cleared = true; }
    else { var rt = await rRes.text(); report.errors.push('Data tables not cleared: ' + rt.substring(0, 160)); }
  } catch (e) { report.errors.push('Data wipe failed: ' + e.message); }

  // 4) Empty the file storage buckets (removes the actual uploaded files).
  for (var b = 0; b < STORAGE_BUCKETS.length; b++) {
    var bucket = STORAGE_BUCKETS[b];
    try {
      var eRes = await fetch(SB_URL + '/storage/v1/bucket/' + encodeURIComponent(bucket) + '/empty', {
        method: 'POST', headers: { apikey: key, Authorization: 'Bearer ' + key }
      });
      if (eRes.ok) { report.buckets_emptied.push(bucket); }
      else { var es = await eRes.text(); report.errors.push('Bucket ' + bucket + ' not emptied: ' + es.substring(0, 120)); }
    } catch (e) { report.errors.push('Bucket ' + bucket + ' empty failed: ' + e.message); }
  }

  await logAudit(event, 'wipe-accounts', 'logins_deleted=' + report.logins_deleted + ' kept=' + report.logins_kept +
    ' tables_cleared=' + report.tables_cleared + ' buckets=' + report.buckets_emptied.join('/') +
    (report.errors.length ? ' errors=' + report.errors.length : ''));

  return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: report.errors.length === 0, report: report }) };
};
