// Admin-only: one member's full profile for the Memberships "View profile" panel.
//
// GET /admin-member-profile?email=<member email>
//
// Gathers, for one member, everything we hold: their application, company
// profile (address, sector, regions, turnover), membership term, invoices and
// payments, Business Account, team seats, and activity counts. Read-only; all the
// write actions (record payment, approve business account, etc.) go through the
// existing endpoints. Everything is best-effort per section, so a missing table or
// an empty area never breaks the panel. Gated to admins; uses the SERVICE key.

const { requireAdmin } = require('./_admin-auth');

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';

function svcKey() { return process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY; }
function svcHeaders() { var k = svcKey(); return { apikey: k, Authorization: 'Bearer ' + k }; }

async function sbGet(path) {
  try {
    var r = await fetch(SB_URL + path, { headers: svcHeaders() });
    if (!r.ok) return [];
    var rows = await r.json();
    return Array.isArray(rows) ? rows : [];
  } catch (e) { return []; }
}

// Resolve the auth user id for an email by scanning the admin user list (small
// user base pre-launch). Returns null if not found. company_profiles is keyed by
// user_id, so we need this to read their company profile and vault documents.
async function userIdForEmail(email) {
  try {
    for (var page = 1; page <= 5; page++) {
      var r = await fetch(SB_URL + '/auth/v1/admin/users?page=' + page + '&per_page=200', { headers: svcHeaders() });
      if (!r.ok) return null;
      var data = await r.json();
      var users = (data && data.users) || (Array.isArray(data) ? data : []);
      if (!users.length) return null;
      for (var i = 0; i < users.length; i++) {
        if ((users[i].email || '').toLowerCase() === email) return users[i].id;
      }
      if (users.length < 200) return null;
    }
  } catch (e) {}
  return null;
}

function termFrom(sub) {
  if (!sub || !sub.current_period_end) return null;
  var end = new Date(sub.current_period_end);
  var start = sub.created_at ? new Date(sub.created_at) : null;
  var days = Math.ceil((end.getTime() - Date.now()) / (24 * 3600 * 1000));
  // A cancelled subscription is never "active", even if its end date is still in
  // the future, so a deleted/cancelled member does not read as a live member.
  var cancelled = (sub.status === 'cancelled' || sub.status === 'canceled');
  var suspended = (sub.status === 'suspended');
  var expired = (sub.status === 'expired') || (days < 0);
  var status = cancelled ? 'cancelled' : (suspended ? 'suspended' : (expired ? 'expired' : 'active'));
  return { start: start ? start.toISOString() : null, end: end.toISOString(), days_left: days, status: status };
}

exports.handler = async (event) => {
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, OPTIONS'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };
  if (event.httpMethod !== 'GET') return { statusCode: 405, headers: cors, body: JSON.stringify({ error: 'Method not allowed' }) };

  const denied = await requireAdmin(event, 'admin-member-profile', cors);
  if (denied) return denied;

  try {
    var email = ((event.queryStringParameters || {}).email || '').trim().toLowerCase();
    if (!email) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Missing email' }) };
    var e = encodeURIComponent(email);

    // Everything keyed by email, fetched together.
    var results = await Promise.all([
      sbGet('/rest/v1/membership_applications?email=eq.' + e + '&select=*&order=applied_at.desc&limit=1'),
      sbGet('/rest/v1/subscriptions?email=eq.' + e + '&select=*&order=current_period_end.desc&limit=1'),
      sbGet('/rest/v1/membership_invoices?email=eq.' + e + '&select=*&order=created_at.desc'),
      sbGet('/rest/v1/business_accounts?account_email=eq.' + e + '&select=*&order=applied_at.desc&limit=1'),
      sbGet('/rest/v1/itx_jobs?client_email=eq.' + e + '&select=id'),
      sbGet('/rest/v1/cana_jobs?client_email=eq.' + e + '&select=id'),
      sbGet('/rest/v1/review_charges?email=eq.' + e + '&select=id'),
      sbGet('/rest/v1/enterprises?owner_email=eq.' + e + '&select=*&limit=1')
    ]);
    var application = results[0][0] || null;
    var sub = results[1][0] || null;
    var invoices = results[2] || [];
    var business = results[3][0] || null;
    var itx = results[4] || [];
    var jobs = results[5] || [];
    var reviews = results[6] || [];
    var ownedEnt = results[7][0] || null;

    // Payments for this member's invoices.
    var payments = [];
    var invIds = invoices.map(function (i) { return i.id; });
    if (invIds.length) {
      payments = await sbGet('/rest/v1/membership_payments?invoice_id=in.(' + invIds.map(encodeURIComponent).join(',') + ')&select=*&order=paid_at.asc');
    }

    // Team: the enterprise they OWN, or one they are a member of.
    var team = null;
    var entId = ownedEnt ? ownedEnt.id : null;
    var seatCap = ownedEnt ? (ownedEnt.seat_limit || ownedEnt.seats || 2) : 2;
    if (!entId) {
      var seat = await sbGet('/rest/v1/enterprise_members?email=eq.' + e + '&select=enterprise_id&limit=1');
      if (seat[0]) entId = seat[0].enterprise_id;
    }
    if (entId) {
      var members = await sbGet('/rest/v1/enterprise_members?enterprise_id=eq.' + encodeURIComponent(entId) + '&select=email,role,status&order=role.asc');
      team = {
        owner: !!ownedEnt,
        name: ownedEnt ? (ownedEnt.name || '') : '',
        seats_total: seatCap,
        seats_used: members.filter(function (m) { return m.status === 'active'; }).length,
        members: members.slice(0, 10)
      };
    }

    // Company profile + vault docs need the auth user id.
    var profile = null, vaultCount = 0;
    var uid = await userIdForEmail(email);
    if (uid) {
      var prof = await sbGet('/rest/v1/company_profiles?user_id=eq.' + encodeURIComponent(uid) + '&select=*&limit=1');
      profile = prof[0] || null;
      var vd = await sbGet('/rest/v1/vault_documents?user_id=eq.' + encodeURIComponent(uid) + '&select=id');
      vaultCount = vd.length;
    }

    var out = {
      email: email,
      application: application,
      term: termFrom(sub),
      plan: sub ? (sub.plan || null) : null,
      sub_status: sub ? sub.status : null,
      profile: profile,
      invoices: invoices,
      payments: payments,
      business_account: business,
      team: team,
      activity: { tenders: jobs.length, itx: itx.length, reviews: reviews.length, vault: vaultCount }
    };
    return { statusCode: 200, headers: cors, body: JSON.stringify(out) };
  } catch (err) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
  }
};
