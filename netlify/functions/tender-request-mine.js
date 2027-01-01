const { requireMember } = require('./_require-member');
// Return the logged-in customer's own tender requests (most recent first) so
// they can see progress. Served server-side with the service key and filtered
// to their own user id, so a customer can never read anyone else's requests
// (Row-Level Security is not yet enabled on the database).

const { memberInfo, enterpriseScope } = require('./_membership');

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';

var SAT_LIMITS = { gold: 3, pro: 1, access: 0 };
function satLimitFor(plan) { return (plan && SAT_LIMITS[plan] != null) ? SAT_LIMITS[plan] : 0; }
function monthStartISO() { var d = new Date(); d.setUTCDate(1); d.setUTCHours(0, 0, 0, 0); return d.toISOString(); }



exports.handler = async (event) => {
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, OPTIONS'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };

  try {
    const gate = await requireMember(event, cors);
    if (gate.denied) return gate.denied;
    const user = gate.user;

    var SB_KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
    var path = '/rest/v1/tender_requests?user_id=eq.' + encodeURIComponent(user.id) +
      '&select=id,created_at,link,note,status,tender_id&order=created_at.desc&limit=50';
    var res = await fetch(SB_URL + path, { headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY } });
    if (!res.ok) { var et = await res.text(); return { statusCode: 500, headers: cors, body: JSON.stringify({ error: et.substring(0, 150) }) }; }
    var rows = await res.json();
    rows = Array.isArray(rows) ? rows : [];

    var quotaRes = await fetch(SB_URL + '/rest/v1/rpc/cana_sat_request', {
      method: 'POST', headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_user: user.id })
    });
    if (!quotaRes.ok) return { statusCode: 503, headers: cors, body: JSON.stringify({ error: 'Could not verify your allowance. Please try again.' }) };
    var quota = await quotaRes.json();
    var scope = await enterpriseScope(user.email, user.id);
    return { statusCode: 200, headers: cors, body: JSON.stringify({
      requests: rows, plan: quota.plan, shared: !!(scope && scope.emails.length > 1),
      limit: quota.limit, unlimited: false, used_this_month: quota.used, remaining: quota.remaining
    }) };
  } catch (err) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
  }
};
