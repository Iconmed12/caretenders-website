// A Gold member applies for a Business Account (Corporate Billing). Only the
// company's billing identity (enterprise owner, or a solo member) can apply;
// a non-owner member is told to ask their account owner. Creates/updates a
// business_accounts row with status 'pending' for an admin to approve. No money
// moves here; the facility is not usable until an admin approves it.

const { checkRate, tooMany } = require('./_rate-limit');
const { memberInfo, enterpriseScope, companyProfileByUser } = require('./_membership');

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';
const MAX_LIMIT = 150000; // £1,500 in pence

async function verifyUser(token) {
  try {
    if (!token) return null;
    var anon = process.env.SUPABASE_ANON_KEY;
    var res = await fetch(SB_URL + '/auth/v1/user', { headers: { apikey: anon, Authorization: 'Bearer ' + token } });
    if (!res.ok) return null;
    var u = await res.json();
    if (!u || !u.id) return null;
    return { id: u.id, email: (u.email || '').toLowerCase() };
  } catch (e) { return null; }
}

exports.handler = async (event) => {
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };
  if (!(await checkRate(event, 'business-account-apply', 5, 60))) return tooMany(cors);

  try {
    var body = JSON.parse(event.body || '{}');
    var auth = (event.headers && (event.headers.authorization || event.headers.Authorization)) || '';
    var token = auth.indexOf('Bearer ') === 0 ? auth.slice(7).trim() : '';
    var user = await verifyUser(token);
    if (!user) return { statusCode: 401, headers: cors, body: JSON.stringify({ error: 'Please sign in to apply.' }) };

    if (!body.termsAccepted) {
      return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Please accept the Corporate Billing Terms to apply.' }) };
    }
    var authorisedName = String(body.authorised_name || '').trim();
    var authorisedEmail = String(body.authorised_email || '').trim().toLowerCase();
    if (!authorisedName || !authorisedEmail) {
      return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Please give an authorised purchasing contact name and email.' }) };
    }

    var svcKey = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY;

    // Must be a Gold member.
    var mem = await memberInfo(user.email);
    var plan = (mem && mem.sub && mem.sub.plan) || null;
    if (plan !== 'gold') {
      return { statusCode: 403, headers: cors, body: JSON.stringify({ error: 'Corporate Billing is available on Cana Gold.' }) };
    }

    // Billing identity: only the enterprise owner (or a solo member) may apply.
    var scope = await enterpriseScope(user.email);
    var accountEmail = (scope && scope.owner_email) ? scope.owner_email : user.email;
    if (accountEmail !== user.email) {
      return { statusCode: 403, headers: cors, body: JSON.stringify({ error: 'Only your account owner can apply for a Business Account.' }) };
    }

    // Already has an application or facility?
    var existRes = await fetch(SB_URL + '/rest/v1/business_accounts?account_email=eq.' + encodeURIComponent(accountEmail) + '&select=status&limit=1', {
      headers: { apikey: svcKey, Authorization: 'Bearer ' + svcKey },
    });
    var existRows = existRes.ok ? await existRes.json() : [];
    var exist = Array.isArray(existRows) && existRows[0];
    if (exist && ['pending', 'approved', 'suspended'].indexOf(exist.status) !== -1) {
      var msg = exist.status === 'pending' ? 'You already have an application under review.' : 'You already have a Business Account.';
      return { statusCode: 409, headers: cors, body: JSON.stringify({ error: msg }) };
    }

    // Company details from the saved profile (for admin verification).
    var companyName = '', companyNumber = '';
    try {
      var prof = await companyProfileByUser(user.id);
      if (prof) {
        companyName = prof.company_name || '';
        var ch = prof.ch_data ? (typeof prof.ch_data === 'string' ? JSON.parse(prof.ch_data) : prof.ch_data) : {};
        companyNumber = (ch && (ch.company_number || ch.company_no)) || prof.company_number || '';
      }
    } catch (e) { /* non-fatal */ }

    var requested = Math.min(MAX_LIMIT, Math.max(0, parseInt(body.requested_limit, 10) || MAX_LIMIT));
    var now = new Date().toISOString();
    var row = {
      account_email: accountEmail,
      status: 'pending',
      spending_limit: 0,
      requested_limit: requested,
      authorised_name: authorisedName,
      authorised_email: authorisedEmail,
      company_name: companyName,
      company_number: companyNumber,
      terms_accepted_at: now,
      applied_at: now,
      approved_at: null,
      approved_by: null,
      decline_reason: null,
      updated_at: now,
    };

    // Upsert on the unique account_email so a previously declined application can
    // be re-submitted.
    var up = await fetch(SB_URL + '/rest/v1/business_accounts?on_conflict=account_email', {
      method: 'POST',
      headers: {
        apikey: svcKey, Authorization: 'Bearer ' + svcKey,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify(row),
    });
    if (!up.ok) {
      var t = await up.text();
      return { statusCode: 500, headers: cors, body: JSON.stringify({ error: 'Could not save your application. ' + t.substring(0, 160) }) };
    }

    // Best-effort ops notification (never blocks the application).
    try {
      var RESEND = process.env.RESEND_API_KEY || process.env.Resend_Key;
      if (RESEND) {
        await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + RESEND, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: 'Cana <hello@getcana.co.uk>', to: 'hello@getcana.co.uk',
            subject: 'Business Account application: ' + (companyName || accountEmail),
            html: '<p><strong>New Corporate Billing application</strong></p>' +
              '<p>Account: ' + accountEmail + '<br>Company: ' + (companyName || '(not set)') + ' ' + (companyNumber ? '(' + companyNumber + ')' : '') +
              '<br>Requested limit: £' + (requested / 100).toFixed(0) +
              '<br>Authorised contact: ' + authorisedName + ' (' + authorisedEmail + ')</p>' +
              '<p>Review and approve it in the admin area.</p>',
          }),
        });
      }
    } catch (e) { /* ignore */ }

    return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true, status: 'pending' }) };
  } catch (err) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
  }
};
