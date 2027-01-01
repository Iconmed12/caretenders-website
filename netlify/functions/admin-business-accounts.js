// Admin-only: Business Account (Corporate Billing) applications and approvals.
//
// GET  -> every business_accounts row (newest first) plus a small summary, so the
//         admin "Business accounts" screen can show pending applications and the
//         live approved accounts.
// POST -> act on one account: approve (and set its spending limit), decline,
//         suspend, or reinstate. All writes use the SERVICE key (the anon key
//         cannot write these rows) and are gated to admins only.
//
// Money is in pence throughout. The spending limit is capped at £1,500 (the
// agreed Business Account ceiling inside Cana Gold).

const { requireAdmin, logAudit } = require('./_admin-auth');
const { billingIdentity, settleOnAccount } = require('./_account');

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';
const MAX_LIMIT = 150000; // £1,500 in pence

function svcKey() { return process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY; }

function clampLimit(n) {
  n = Math.round(Number(n) || 0);
  if (n < 0) n = 0;
  if (n > MAX_LIMIT) n = MAX_LIMIT;
  return n;
}

// All charges still sitting on account, summed per billing email. Charging to
// account is built in a later phase, so today this is almost always empty; the
// map lets the screen show an "on account" figure as soon as it exists.
async function onAccountByEmail(key) {
  var map = {};
  try {
    var res = await fetch(SB_URL + '/rest/v1/review_charges?status=eq.on_account&select=email,amount', {
      headers: { apikey: key, Authorization: 'Bearer ' + key }
    });
    if (!res.ok) return map;
    var rows = await res.json();
    if (!Array.isArray(rows)) return map;
    rows.forEach(function (r) {
      var e = (r.email || '').toLowerCase();
      if (!e) return;
      map[e] = (map[e] || 0) + (r.amount || 0);
    });
  } catch (e) {}
  return map;
}

async function listAccounts(key) {
  var res = await fetch(SB_URL + '/rest/v1/business_accounts?select=*&order=applied_at.desc&limit=500', {
    headers: { apikey: key, Authorization: 'Bearer ' + key }
  });
  var rows = await res.json();
  if (!Array.isArray(rows)) rows = [];
  var onAccount = await onAccountByEmail(key);

  var pending = 0, approved = 0, limitGranted = 0, onAccountTotal = 0;
  var accounts = rows.map(function (a) {
    var limit = a.spending_limit || 0;
    var outstanding = (a.status === 'approved') ? (onAccount[(a.account_email || '').toLowerCase()] || 0) : 0;
    if (a.status === 'pending') pending++;
    if (a.status === 'approved') { approved++; limitGranted += limit; onAccountTotal += outstanding; }
    return {
      id: a.id,
      account_email: a.account_email,
      status: a.status,
      company_name: a.company_name || '',
      company_number: a.company_number || '',
      authorised_name: a.authorised_name || '',
      authorised_email: a.authorised_email || '',
      spending_limit: limit,
      requested_limit: a.requested_limit || 0,
      outstanding: outstanding,
      available: Math.max(0, limit - outstanding),
      applied_at: a.applied_at || null,
      approved_at: a.approved_at || null,
      approved_by: a.approved_by || null,
      decline_reason: a.decline_reason || null
    };
  });

  return {
    accounts: accounts,
    summary: { pending: pending, approved: approved, limitGranted: limitGranted, onAccount: onAccountTotal, maxLimit: MAX_LIMIT }
  };
}

async function patchAccount(key, id, fields) {
  var res = await fetch(SB_URL + '/rest/v1/business_accounts?id=eq.' + encodeURIComponent(id), {
    method: 'PATCH',
    headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Prefer: 'return=representation' },
    body: JSON.stringify(fields)
  });
  var rows = await res.json().catch(function () { return null; });
  if (!res.ok) throw new Error((rows && rows.message) || ('update failed (' + res.status + ')'));
  return (Array.isArray(rows) && rows[0]) || null;
}

exports.handler = async (event) => {
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };

  const denied = await requireAdmin(event, 'admin-business-accounts', cors);
  if (denied) return denied;

  const key = svcKey();

  try {
    if (event.httpMethod === 'GET') {
      var data = await listAccounts(key);
      return { statusCode: 200, headers: cors, body: JSON.stringify(data) };
    }

    if (event.httpMethod === 'POST') {
      var body = {};
      try { body = JSON.parse(event.body || '{}'); } catch (e) { body = {}; }
      var id = body.id;
      var action = body.action;
      if (action !== 'settle') return {statusCode:410,headers:cors,body:JSON.stringify({error:'Business credit is retired. Historical balances may only be settled.'})};
      if (!id || !action) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Missing id or action' }) };

      var admin = (event._adminIdentity && event._adminIdentity.email) || null;
      var now = new Date().toISOString();

      // Settle marks the account's on-account charges as paid, which frees the
      // member's available balance. It does not change the business_accounts row,
      // so it is handled on its own, before the field-patch actions below.
      if (action === 'settle') {
        var one = await fetch(SB_URL + '/rest/v1/business_accounts?id=eq.' + encodeURIComponent(id) + '&select=account_email&limit=1', {
          headers: { apikey: key, Authorization: 'Bearer ' + key }
        });
        var orows = await one.json().catch(function () { return null; });
        var acctEmail = (Array.isArray(orows) && orows[0] && orows[0].account_email) || null;
        if (!acctEmail) return { statusCode: 404, headers: cors, body: JSON.stringify({ error: 'Account not found' }) };
        var ident = await billingIdentity(acctEmail);
        var settled = await settleOnAccount(ident.emails, key);
        await logAudit(event, 'business-account:settle', { id: id, settled: settled });
        return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true, settled: settled }) };
      }

      var fields;

      if (action === 'approve') {
        fields = {
          status: 'approved',
          spending_limit: clampLimit(body.limit),
          approved_at: now,
          approved_by: admin,
          decline_reason: null,
          updated_at: now
        };
      } else if (action === 'set_limit') {
        // Change the limit on an already-approved account without re-approving.
        fields = { spending_limit: clampLimit(body.limit), updated_at: now };
      } else if (action === 'decline') {
        fields = {
          status: 'declined',
          decline_reason: (body.reason || '').toString().slice(0, 500) || null,
          approved_by: admin,
          updated_at: now
        };
      } else if (action === 'suspend') {
        fields = { status: 'suspended', updated_at: now };
      } else if (action === 'reinstate') {
        fields = { status: 'approved', updated_at: now };
      } else {
        return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Unknown action: ' + action }) };
      }

      var row = await patchAccount(key, id, fields);
      await logAudit(event, 'business-account:' + action, { id: id, company: (row && row.company_name) || null, limit: (fields.spending_limit != null ? fields.spending_limit : undefined) });

      return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true, account: row }) };
    }

    return { statusCode: 405, headers: cors, body: JSON.stringify({ error: 'Method not allowed' }) };
  } catch (err) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
  }
};
