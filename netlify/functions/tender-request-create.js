const { requireMember } = require('./_require-member');
// A logged-in customer sends us the link to a tender they want but cannot find
// on Cana. We save it as a "new" request for the team to source manually. The
// customer's email is taken from their verified Supabase session, never from
// the request body, so a request can never be filed under someone else.

const { checkRate, checkKey, tooMany } = require('./_rate-limit');
const { memberInfo, enterpriseScope } = require('./_membership');

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';

// Monthly S.A.T. allowance by plan. Gold 3 per month, Pro 1, Access none.
var SAT_LIMITS = { gold: 3, pro: 1, access: 0 };
function satLimitFor(plan) { return (plan && SAT_LIMITS[plan] != null) ? SAT_LIMITS[plan] : 0; }
function monthStartISO() { var d = new Date(); d.setUTCDate(1); d.setUTCHours(0, 0, 0, 0); return d.toISOString(); }

// Verify the caller's Supabase access token and return their identity, or null.


exports.handler = async (event) => {
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers: cors, body: JSON.stringify({ error: 'Method not allowed' }) };
  if (!(await checkRate(event, 'tender-request', 6, 60))) return tooMany(cors);

  try {
    const gate = await requireMember(event, cors);
    if (gate.denied) return gate.denied;
    const user = gate.user;

    // Daily cap: at most 10 tender requests per account per day.
    var dayStr = new Date().toISOString().split('T')[0];
    if (!(await checkKey('treq:' + user.id + ':' + dayStr, 10, 86400))) {
      return { statusCode: 429, headers: cors, body: JSON.stringify({ error: 'You have reached today\'s limit of 10 tender requests. Please try again tomorrow, or email hello@getcana.co.uk.' }) };
    }

    var body = JSON.parse(event.body || '{}');
    var link = (body.link || '').trim();
    var note = (body.note || '').trim().substring(0, 1000);
    var companyName = (body.companyName || '').trim().substring(0, 200);
    if (!link) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Please paste the tender link.' }) };
    if (!/^https?:\/\/.+/i.test(link)) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'That does not look like a link. It should start with http.' }) };
    if (link.length > 1000) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'That link is too long.' }) };
    // Reject characters that do not belong in a URL and could be used to inject
    // markup/script when the link is later displayed (defence in depth).
    if (/[\s<>"'`\\]/.test(link)) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'That link contains invalid characters. Please paste the plain web address.' }) };

    var SB_KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;

    var rpc = await fetch(SB_URL + '/rest/v1/rpc/cana_sat_request', {
      method: 'POST', headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ p_user: user.id, p_link: link, p_company: companyName, p_note: note })
    });
    if (!rpc.ok) return { statusCode: 503, headers: cors, body: JSON.stringify({ error: 'Could not verify your allowance. Please try again.' }) };
    var result = await rpc.json();
    if (result.limitReached) return { statusCode: 429, headers: cors, body: JSON.stringify({ ...result, error: 'Your monthly S.A.T. allowance has been used.' }) };
    if (result.duplicate) return { statusCode: 409, headers: cors, body: JSON.stringify({ ...result, error: 'This tender has already been requested this month.' }) };
    if (!result.ok) return { statusCode: 503, headers: cors, body: JSON.stringify({ error: 'Could not save your request.' }) };

    // Let the team know a request came in (best effort, never blocks the save).
    // Every customer-supplied value is HTML-escaped before going into the email.
    function esc(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
    try {
      var RESEND = process.env.RESEND_API_KEY;
      if (RESEND) {
        await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + RESEND, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: 'Cana <noreply@getcana.co.uk>',
            to: 'hello@getcana.co.uk',
            subject: 'Tender request from ' + (companyName || user.email),
            html: '<p><strong>New tender request</strong></p>' +
              '<p>From: ' + esc(user.email) + (companyName ? ' (' + esc(companyName) + ')' : '') + '</p>' +
              '<p>Link: <a href="' + esc(link) + '">' + esc(link) + '</a></p>' +
              (note ? '<p>Note: ' + esc(note) + '</p>' : '') +
              '<p>See the Requests inbox in the admin panel to action it.</p>'
          })
        });
      }
    } catch (e) { console.log('Request notify email failed:', e.message); }

    return { statusCode: 200, headers: cors, body: JSON.stringify(result) };
  } catch (err) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
  }
};
