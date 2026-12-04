// Public: consume a membership activation token.
//
//   action 'check'    {token}            -> validates the token and returns the
//                                           email + company so activate.html can
//                                           greet the member. No side effects.
//   action 'activate' {token, password}  -> creates the member's account (email
//                                           already verified by the link),
//                                           provisions Cana Gold (12 months), and
//                                           marks the token used + the application
//                                           activated.
//
// Only the SHA-256 hash of the token is stored, so we hash the incoming token and
// look it up. Tokens are single-use and expire. All writes use the SERVICE key.

const crypto = require('crypto');

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';
const TERM_MONTHS = 12;

function svcKey() { return process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY; }
function svcHeaders() { var k = svcKey(); return { apikey: k, Authorization: 'Bearer ' + k, 'Content-Type': 'application/json' }; }
function sha256(s) { return crypto.createHash('sha256').update(s).digest('hex'); }

async function tokenRow(raw) {
  var hash = sha256(raw);
  var res = await fetch(SB_URL + '/rest/v1/membership_activations?token_hash=eq.' + hash + '&select=*&limit=1', { headers: svcHeaders() });
  var rows = await res.json();
  return (Array.isArray(rows) && rows[0]) || null;
}

async function applicationFor(row) {
  if (!row.application_id) return null;
  var res = await fetch(SB_URL + '/rest/v1/membership_applications?id=eq.' + encodeURIComponent(row.application_id) + '&select=*&limit=1', { headers: svcHeaders() });
  var rows = await res.json();
  return (Array.isArray(rows) && rows[0]) || null;
}

// A token is usable only if it exists, has not been used, and has not expired.
function tokenState(row) {
  if (!row) return 'invalid';
  if (row.used_at) return 'used';
  if (new Date(row.expires_at).getTime() < Date.now()) return 'expired';
  return 'ok';
}

exports.handler = async (event) => {
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers: cors, body: JSON.stringify({ error: 'Method not allowed' }) };

  try {
    var body = {};
    try { body = JSON.parse(event.body || '{}'); } catch (e) { body = {}; }
    var raw = String(body.token || '').trim();
    var action = body.action || 'check';
    if (!raw) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Missing activation token', state: 'invalid' }) };

    var row = await tokenRow(raw);
    var state = tokenState(row);

    if (action === 'check') {
      if (state !== 'ok') return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: false, state: state }) };
      var app = await applicationFor(row);
      return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true, state: 'ok', email: row.email, company_name: app ? app.company_name : '' }) };
    }

    if (action === 'activate') {
      if (state !== 'ok') return { statusCode: 400, headers: cors, body: JSON.stringify({ error: state === 'used' ? 'This link has already been used.' : state === 'expired' ? 'This link has expired. Please ask us to re-send it.' : 'This activation link is not valid.', state: state }) };

      var password = String(body.password || '');
      if (password.length < 8) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Password must be at least 8 characters' }) };

      var email = String(row.email || '').toLowerCase();
      var app2 = await applicationFor(row);

      // Create the account, already confirmed (the link proves the email).
      var existed = false;
      var cRes = await fetch(SB_URL + '/auth/v1/admin/users', {
        method: 'POST', headers: svcHeaders(),
        body: JSON.stringify({ email: email, password: password, email_confirm: true, user_metadata: { company_name: app2 ? app2.company_name : '', full_name: app2 ? app2.contact_name : '' } })
      });
      if (!cRes.ok) {
        var t = await cRes.text();
        if (/already.*regist|already exists|duplicate|has been/i.test(t)) {
          existed = true; // Account already exists; we still provision membership below.
        } else {
          return { statusCode: 502, headers: cors, body: JSON.stringify({ error: 'Could not create your account. ' + t.slice(0, 160) }) };
        }
      }

      // Provision Cana Gold (same shape as the admin manual-grant path).
      var end = new Date(); end.setMonth(end.getMonth() + TERM_MONTHS);
      var nowISO = new Date().toISOString();
      var subPayload = {
        id: 'mem_' + Date.now(), email: email, product: 'membership', plan: 'gold',
        term_months: TERM_MONTHS, status: 'active', current_period_end: end.toISOString(),
        created_at: nowISO, updated_at: nowISO
      };
      var sRes = await fetch(SB_URL + '/rest/v1/subscriptions', {
        method: 'POST', headers: Object.assign({ Prefer: 'return=minimal' }, svcHeaders()), body: JSON.stringify(subPayload)
      });
      if (!sRes.ok) {
        var st = await sRes.text();
        return { statusCode: 502, headers: cors, body: JSON.stringify({ error: 'Account ready but membership could not be set. Please contact us. ' + st.slice(0, 120) }) };
      }

      // Burn the token and mark the application activated (best-effort).
      try {
        await fetch(SB_URL + '/rest/v1/membership_activations?id=eq.' + encodeURIComponent(row.id), {
          method: 'PATCH', headers: Object.assign({ Prefer: 'return=minimal' }, svcHeaders()), body: JSON.stringify({ used_at: nowISO })
        });
        if (row.application_id) {
          await fetch(SB_URL + '/rest/v1/membership_applications?id=eq.' + encodeURIComponent(row.application_id), {
            method: 'PATCH', headers: Object.assign({ Prefer: 'return=minimal' }, svcHeaders()), body: JSON.stringify({ status: 'activated', activated_at: nowISO, updated_at: nowISO })
          });
        }
      } catch (e) { /* non-fatal */ }

      return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true, email: email, existed: existed }) };
    }

    return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Unknown action' }) };
  } catch (err) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
  }
};
