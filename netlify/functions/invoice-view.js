// Public: fetch one membership invoice for the client's emailed copy.
//
// GET /invoice-view?id=<uuid>&t=<view_token>
//
// The link emailed to the client carries the invoice id and its per-invoice
// view_token. We look the invoice up with the SERVICE key, check the token
// matches, and return only the fields the printable invoice page needs. No other
// invoice is reachable without its own token, and no admin session is required.

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';

function svcKey() { return process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY; }
function svcHeaders() { var k = svcKey(); return { apikey: k, Authorization: 'Bearer ' + k }; }

// Constant-time-ish compare so the token cannot be guessed by timing.
function safeEqual(a, b) {
  a = String(a || ''); b = String(b || '');
  if (a.length !== b.length) return false;
  var out = 0;
  for (var i = 0; i < a.length; i++) out |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return out === 0;
}

exports.handler = async (event) => {
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET, OPTIONS'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };

  try {
    var q = event.queryStringParameters || {};
    var id = (q.id || '').trim();
    var token = (q.t || '').trim();
    if (!id || !token) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Missing invoice reference' }) };

    var r = await fetch(SB_URL + '/rest/v1/membership_invoices?id=eq.' + encodeURIComponent(id) + '&select=*&limit=1', { headers: svcHeaders() });
    var rows = await r.json().catch(function () { return []; });
    var inv = Array.isArray(rows) && rows[0];
    if (!inv || !safeEqual(token, inv.view_token)) {
      return { statusCode: 404, headers: cors, body: JSON.stringify({ error: 'Invoice not found' }) };
    }

    // Only the fields the printable page shows: never the token or internal ids.
    var safe = {
      invoice_number: inv.invoice_number,
      issued: inv.created_at,
      company_name: inv.company_name,
      company_number: inv.company_number,
      amount_total: inv.amount_total,
      inst1_amount: inv.inst1_amount,
      inst2_amount: inv.inst2_amount,
      inst2_due: inv.inst2_due,
      plan: inv.plan || 'half',
      month_no: inv.month_no || null,
      due_on: inv.due_on || null,
      status: inv.status
    };
    return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true, invoice: safe }) };
  } catch (err) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
  }
};
