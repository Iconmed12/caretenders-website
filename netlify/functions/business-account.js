// Returns the signed-in member's Business Account (Corporate Billing) state for
// their company: the billing identity is the enterprise owner's email, or the
// member's own email if they are solo. Includes the approved spending limit,
// the outstanding on-account balance and the available balance. Corporate
// Billing is a Cana Gold feature, so non-Gold members get eligible=false.

const { memberInfo, enterpriseScope } = require('./_membership');

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';
const MAX_LIMIT = 150000; // £1,500 in pence

async function verifyUser(event) {
  try {
    var hdrs = (event && event.headers) || {};
    var auth = hdrs.authorization || hdrs.Authorization || '';
    var token = auth.indexOf('Bearer ') === 0 ? auth.slice(7).trim() : '';
    if (!token) return null;
    var anon = process.env.SUPABASE_ANON_KEY;
    var res = await fetch(SB_URL + '/auth/v1/user', { headers: { apikey: anon, Authorization: 'Bearer ' + token } });
    if (!res.ok) return null;
    var u = await res.json();
    if (!u || !u.id) return null;
    return { id: u.id, email: (u.email || '').toLowerCase() };
  } catch (e) { return null; }
}

// Billing identity for this member: the enterprise owner's email when they are
// in a company circle, otherwise their own email. isOwner is true when the
// signed-in member IS that billing identity (only they can apply/settle).
async function billingIdentity(email) {
  var scope = await enterpriseScope(email);
  var accountEmail = (scope && scope.owner_email) ? scope.owner_email : email;
  var emails = (scope && scope.emails && scope.emails.length) ? scope.emails : [email];
  return { accountEmail: accountEmail, isOwner: accountEmail === email, emails: emails };
}

// Sum of charges currently sitting on the account (not yet settled). Charging to
// account is built in a later phase; until then this is simply 0.
async function outstandingFor(emails, svcKey) {
  try {
    if (!emails || !emails.length) return 0;
    var filter = 'email=in.(' + emails.map(function (e) { return encodeURIComponent(e); }).join(',') + ')';
    var url = SB_URL + '/rest/v1/review_charges?' + filter + '&status=eq.on_account&select=amount';
    var res = await fetch(url, { headers: { apikey: svcKey, Authorization: 'Bearer ' + svcKey } });
    if (!res.ok) return 0;
    var rows = await res.json();
    if (!Array.isArray(rows)) return 0;
    return rows.reduce(function (s, r) { return s + (r.amount || 0); }, 0);
  } catch (e) { return 0; }
}

exports.handler = async (event) => {
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };

  try {
    var user = await verifyUser(event);
    if (!user) return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'Please sign in.' }) };

    var svcKey = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY;
    var mem = await memberInfo(user.email);
    var plan = (mem && mem.sub && mem.sub.plan) || null;
    var eligible = false; // credit retired

    var ident = await billingIdentity(user.email);

    // Fetch the account row (tolerant: if the table is not created yet, treat as
    // "no account" rather than erroring the whole page).
    var account = null;
    try {
      var r = await fetch(SB_URL + '/rest/v1/business_accounts?account_email=eq.' + encodeURIComponent(ident.accountEmail) + '&select=*&limit=1', {
        headers: { apikey: svcKey, Authorization: 'Bearer ' + svcKey },
      });
      if (r.ok) { var rows = await r.json(); account = (Array.isArray(rows) && rows[0]) || null; }
    } catch (e) { account = null; }

    var status = account ? account.status : 'none';
    var limit = account ? (account.spending_limit || 0) : 0;
    var outstanding = (account && status === 'approved') ? await outstandingFor(ident.emails, svcKey) : 0;
    var available = Math.max(0, limit - outstanding);

    return {
      statusCode: 200, headers: cors,
      body: JSON.stringify({
        eligible: eligible,
        plan: plan,
        isOwner: ident.isOwner,
        maxLimit: MAX_LIMIT,
        account: account ? {
          status: status,
          spending_limit: limit,
          requested_limit: account.requested_limit || 0,
          outstanding: outstanding,
          available: available,
          authorised_name: account.authorised_name || '',
          company_name: account.company_name || '',
          approved_at: account.approved_at || null,
          applied_at: account.applied_at || null,
        } : { status: 'none' },
      }),
    };
  } catch (err) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
  }
};
