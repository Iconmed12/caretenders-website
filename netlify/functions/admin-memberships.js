// Admin-only: Cana Gold membership applications and approvals.
//
// GET  -> every membership_applications row (newest first) plus a small summary.
// POST -> act on one application:
//           approve  : create a single-use activation token, email the applicant
//                      a secure activation link, mark the application approved.
//           resend   : issue a fresh token and re-send the activation email.
//           decline  : mark the application declined (optional reason).
//
// Approval does NOT create the account or the membership. Those happen only when
// the applicant opens the activation link and sets a password (membership-
// activate.js). All writes use the SERVICE key and are gated to admins.

const crypto = require('crypto');
const { requireAdmin, logAudit } = require('./_admin-auth');

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';
const TOKEN_TTL_DAYS = 7;

function svcKey() { return process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY; }
function svcHeaders() { var k = svcKey(); return { apikey: k, Authorization: 'Bearer ' + k, 'Content-Type': 'application/json' }; }
// Public links in member emails must use the real site domain. SITE_URL in the
// environment is currently the raw netlify.app address, which we never want in an
// email, so any netlify.app value is ignored in favour of getcana.co.uk.
function siteUrl() {
  var u = (process.env.SITE_URL || '').replace(/\/$/, '');
  if (!u || /netlify\.app/i.test(u)) u = 'https://getcana.co.uk';
  return u;
}
function sha256(s) { return crypto.createHash('sha256').update(s).digest('hex'); }

// Latest invoice per application_id, keyed for quick attach. Degrades to an empty
// map if the invoices table is not there yet (SQL not run), so the page still works.
async function invoicesByApplication() {
  try {
    var r = await fetch(SB_URL + '/rest/v1/membership_invoices?select=id,invoice_number,application_id,amount_total,inst1_amount,inst2_amount,inst2_due,split_months,plan,status,kind,view_token,created_at&order=created_at.desc', { headers: svcHeaders() });
    if (!r.ok) return {};
    var rows = await r.json();
    if (!Array.isArray(rows)) return {};
    var map = {};
    rows.forEach(function (iv) { if (iv.application_id && !map[iv.application_id]) map[iv.application_id] = iv; });
    return map;
  } catch (e) { return {}; }
}

// Latest subscription per email, so activated rows can show the real term and
// whether it is still active. Degrades to {} if the lookup fails.
async function subsByEmail(emails) {
  if (!emails.length) return {};
  try {
    var list = emails.map(function (e) { return encodeURIComponent(e); }).join(',');
    var r = await fetch(SB_URL + '/rest/v1/subscriptions?email=in.(' + list + ')&select=email,status,current_period_end,created_at,plan&order=current_period_end.desc', { headers: svcHeaders() });
    if (!r.ok) return {};
    var rows = await r.json();
    if (!Array.isArray(rows)) return {};
    var map = {};
    rows.forEach(function (s) { var k = (s.email || '').toLowerCase(); if (k && !map[k]) map[k] = s; });
    return map;
  } catch (e) { return {}; }
}

// Build the term summary shown on the board from a subscription row.
function termFrom(sub) {
  if (!sub || !sub.current_period_end) return null;
  var end = new Date(sub.current_period_end);
  var start = sub.created_at ? new Date(sub.created_at) : null;
  var days = Math.ceil((end.getTime() - Date.now()) / (24 * 3600 * 1000));
  var expired = (sub.status === 'expired') || (days < 0);
  return {
    start: start ? start.toISOString() : null,
    end: end.toISOString(),
    days_left: days,
    status: expired ? 'expired' : 'active'
  };
}

// Business Account status per email, so a member row can flag a pending request
// (the standalone Business accounts page was folded into the member profile).
async function businessByEmail() {
  try {
    var r = await fetch(SB_URL + '/rest/v1/business_accounts?select=account_email,status&order=applied_at.desc', { headers: svcHeaders() });
    if (!r.ok) return {};
    var rows = await r.json();
    if (!Array.isArray(rows)) return {};
    var map = {};
    rows.forEach(function (b) { var k = (b.account_email || '').toLowerCase(); if (k && !map[k]) map[k] = b.status; });
    return map;
  } catch (e) { return {}; }
}

async function listApplications() {
  var res = await fetch(SB_URL + '/rest/v1/membership_applications?select=*&order=applied_at.desc&limit=500', { headers: svcHeaders() });
  var rows = await res.json();
  if (!Array.isArray(rows)) rows = [];
  var invMap = await invoicesByApplication();
  var baMap = await businessByEmail();

  var actEmails = [];
  rows.forEach(function (a) { if (a.status === 'activated' && a.email) actEmails.push((a.email || '').toLowerCase()); });
  var subMap = await subsByEmail(actEmails);

  var pending = 0, approved = 0, activated = 0, baPending = 0;
  rows.forEach(function (a) {
    a.invoice = invMap[a.id] || null;
    a.term = (a.status === 'activated') ? termFrom(subMap[(a.email || '').toLowerCase()]) : null;
    a.business_status = baMap[(a.email || '').toLowerCase()] || null;
    if (a.business_status === 'pending') baPending++;
    if (a.status === 'pending') pending++;
    else if (a.status === 'approved') approved++;
    else if (a.status === 'activated') activated++;
  });
  return { applications: rows, summary: { pending: pending, approved: approved, activated: activated, baPending: baPending } };
}

async function getApplication(id) {
  var res = await fetch(SB_URL + '/rest/v1/membership_applications?id=eq.' + encodeURIComponent(id) + '&select=*&limit=1', { headers: svcHeaders() });
  var rows = await res.json();
  return (Array.isArray(rows) && rows[0]) || null;
}

async function patchApplication(id, fields) {
  var res = await fetch(SB_URL + '/rest/v1/membership_applications?id=eq.' + encodeURIComponent(id), {
    method: 'PATCH',
    headers: Object.assign({ Prefer: 'return=representation' }, svcHeaders()),
    body: JSON.stringify(fields)
  });
  var rows = await res.json().catch(function () { return null; });
  if (!res.ok) throw new Error((rows && rows.message) || ('update failed (' + res.status + ')'));
  return (Array.isArray(rows) && rows[0]) || null;
}

// Create a single-use token, store only its hash, return the raw token.
async function createToken(application) {
  var raw = crypto.randomBytes(32).toString('hex');
  var expires = new Date(Date.now() + TOKEN_TTL_DAYS * 24 * 3600 * 1000).toISOString();
  var res = await fetch(SB_URL + '/rest/v1/membership_activations', {
    method: 'POST',
    headers: Object.assign({ Prefer: 'return=minimal' }, svcHeaders()),
    body: JSON.stringify({ application_id: application.id, email: application.email, token_hash: sha256(raw), expires_at: expires })
  });
  if (!res.ok) { var t = await res.text(); throw new Error('Could not create activation token. ' + t.substring(0, 160)); }
  return raw;
}

async function sendActivationEmail(application, rawToken) {
  var RESEND = process.env.RESEND_API_KEY || process.env.Resend_Key;
  if (!RESEND) return { sent: false, reason: 'no RESEND key' };
  var link = siteUrl() + '/activate.html?token=' + rawToken;
  var name = (application.contact_name || '').split(' ')[0] || 'there';
  var company = application.company_name || 'your organisation';
  var row = function (label, value) {
    return '<tr>' +
      '<td style="padding:13px 0;border-bottom:1px solid #e6ebf1;color:#64748b;font-size:14px;">' + label + '</td>' +
      '<td style="padding:13px 0;border-bottom:1px solid #e6ebf1;color:#0B1929;font-size:14px;font-weight:700;text-align:right;">' + value + '</td>' +
      '</tr>';
  };
  var html =
    '<div style="margin:0;padding:0;background:#eef2f6;">' +
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;padding:24px 0;">' +

      // header
      '<div style="background:#0B1929;padding:22px 32px;">' +
        '<table width="100%" cellpadding="0" cellspacing="0"><tr>' +
          '<td style="color:#ffffff;font-size:22px;font-weight:800;letter-spacing:-0.02em;">Cana<span style="color:#00C9E0;">.</span></td>' +
          '<td style="text-align:right;color:#8aa0b4;font-size:11px;font-weight:700;letter-spacing:0.12em;">GOLD MEMBERSHIP</td>' +
        '</tr></table>' +
      '</div>' +
      '<div style="height:4px;background:#00C9E0;"></div>' +

      // body
      '<div style="background:#ffffff;padding:36px 32px;border:1px solid #e6ebf1;border-top:none;">' +
        '<div style="width:52px;height:52px;background:#e7f7f2;text-align:center;line-height:52px;margin-bottom:18px;">' +
          '<span style="color:#16a37b;font-size:26px;font-weight:700;">&#10003;</span>' +
        '</div>' +
        '<p style="margin:0 0 6px;color:#0891a3;font-size:12px;font-weight:700;letter-spacing:0.1em;">MEMBERSHIP APPROVED</p>' +
        '<h1 style="margin:0 0 18px;color:#0B1929;font-size:26px;font-weight:800;letter-spacing:-0.02em;">Welcome to Cana Gold.</h1>' +
        '<p style="margin:0 0 16px;color:#334155;font-size:15px;line-height:1.65;">Hi ' + name + ',</p>' +
        '<p style="margin:0 0 16px;color:#334155;font-size:15px;line-height:1.65;">We are pleased to welcome ' + company + ' to Cana Gold. Your membership has been approved and your account is ready to activate.</p>' +
        '<p style="margin:0 0 24px;color:#334155;font-size:15px;line-height:1.65;">Get started by activating your account and creating your password to access the Cana Bids software.</p>' +

        // membership summary
        '<div style="background:#f8fafc;border:1px solid #e6ebf1;padding:6px 20px 10px;margin:0 0 28px;">' +
          '<p style="margin:14px 0 4px;color:#64748b;font-size:11px;font-weight:700;letter-spacing:0.1em;">YOUR MEMBERSHIP</p>' +
          '<table width="100%" cellpadding="0" cellspacing="0">' +
            row('Organisation', company) +
            row('Membership', 'Cana Gold') +
            '<tr><td style="padding:13px 0;color:#64748b;font-size:14px;">Membership term</td>' +
            '<td style="padding:13px 0;color:#0B1929;font-size:14px;font-weight:700;text-align:right;">12 months</td></tr>' +
          '</table>' +
        '</div>' +

        // CTA
        '<table cellpadding="0" cellspacing="0" style="margin:0 0 14px;"><tr><td style="background:#0B1929;">' +
          '<a href="' + link + '" style="display:inline-block;padding:15px 34px;color:#ffffff;font-size:15px;font-weight:700;text-decoration:none;">Activate your account &#8594;</a>' +
        '</td></tr></table>' +
        '<p style="margin:0 0 26px;color:#94a3b8;font-size:12px;">Secure, single-use link &middot; Valid for ' + TOKEN_TTL_DAYS + ' days</p>' +

        '<div style="border-top:1px solid #e6ebf1;padding-top:22px;">' +
          '<p style="margin:0 0 16px;color:#334155;font-size:14px;line-height:1.6;">If you need any assistance getting started, our team is here to help.</p>' +
          '<p style="margin:0;color:#334155;font-size:14px;line-height:1.6;">Kind regards,<br><strong style="color:#0B1929;">The Cana Team</strong></p>' +
          '<p style="margin:18px 0 0;color:#94a3b8;font-size:12px;line-height:1.6;">If the button does not work, paste this link into your browser:<br>' + link + '</p>' +
        '</div>' +
      '</div>' +

      // footer
      '<div style="background:#0B1929;padding:26px 32px;text-align:center;">' +
        '<p style="margin:0 0 4px;color:#ffffff;font-size:17px;font-weight:800;">Cana<span style="color:#00C9E0;">.</span></p>' +
        '<p style="margin:0 0 8px;color:#8aa0b4;font-size:12px;">Intelligent procurement software.</p>' +
        '<p style="margin:0 0 8px;"><a href="https://getcana.co.uk" style="color:#00C9E0;font-size:12px;text-decoration:none;">www.getcana.co.uk</a></p>' +
        '<p style="margin:0;color:#64748b;font-size:11px;">&copy; ' + new Date().getFullYear() + ' Cana Technology. All rights reserved.</p>' +
      '</div>' +

    '</div></div>';
  var r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + RESEND, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'Cana <hello@getcana.co.uk>', to: application.email, subject: 'Welcome to Cana Gold, activate your account', html: html })
  });
  return { sent: r.ok };
}

exports.handler = async (event) => {
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };

  const denied = await requireAdmin(event, 'admin-memberships', cors);
  if (denied) return denied;

  try {
    if (event.httpMethod === 'GET') {
      var data = await listApplications();
      return { statusCode: 200, headers: cors, body: JSON.stringify(data) };
    }

    if (event.httpMethod === 'POST') {
      var body = {};
      try { body = JSON.parse(event.body || '{}'); } catch (e) { body = {}; }
      var id = body.id, action = body.action;
      if (!id || !action) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Missing id or action' }) };

      var admin = (event._adminIdentity && event._adminIdentity.email) || null;
      var now = new Date().toISOString();
      var app = await getApplication(id);
      if (!app) return { statusCode: 404, headers: cors, body: JSON.stringify({ error: 'Application not found' }) };

      // Invoice / offline gate: record that the fee has been paid before any
      // approval can go out. Payment is taken offline, so this is the owner
      // confirming the money landed.
      if (action === 'mark_paid') {
        var pr = await patchApplication(id, {
          payment_status: 'paid', paid_at: now, paid_by: admin,
          payment_ref: (body.payment_ref || '').toString().slice(0, 120) || null,
          paid_amount: (typeof body.paid_amount === 'number' ? body.paid_amount : null),
          updated_at: now
        });
        await logAudit(event, 'membership:mark_paid', { id: id, company: app.company_name, ref: body.payment_ref || null });
        return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true, account: pr }) };
      }

      if (action === 'mark_unpaid') {
        var pu = await patchApplication(id, { payment_status: 'unpaid', paid_at: null, paid_by: null, updated_at: now });
        await logAudit(event, 'membership:mark_unpaid', { id: id, company: app.company_name });
        return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true, account: pu }) };
      }

      // Approval sends the activation link, so it is blocked until paid. Resend
      // only applies to an already-approved (so already-paid) application.
      if ((action === 'approve' || action === 'resend') && (app.payment_status !== 'paid' || (action === 'resend' && app.status !== 'approved') || (action === 'approve' && !['pending','approved'].includes(app.status)))) {
        return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Mark this application as paid before approving. No activation link is sent until payment is recorded.' }) };
      }

      if (action === 'approve' || action === 'resend') {
        var retire = await fetch(SB_URL + '/rest/v1/membership_activations?application_id=eq.' + encodeURIComponent(app.id) + '&used_at=is.null',{method:'PATCH',headers:Object.assign({Prefer:'return=minimal'},svcHeaders()),body:JSON.stringify({used_at:now})});
        if (!retire.ok) throw Error('Could not revoke previous invitations');
        var raw = await createToken(app);
        var mail = await sendActivationEmail(app, raw);
        var row = await patchApplication(id, { status: 'approved', approved_at: app.approved_at || now, approved_by: app.approved_by || admin, decline_reason: null, updated_at: now });
        await logAudit(event, 'membership:' + action, { id: id, company: app.company_name, email: app.email, emailed: !!mail.sent });
        // Return the activation link too, so the owner can copy and share it
        // manually when email does not arrive (e.g. caught in spam).
        var link = siteUrl() + '/activate.html?token=' + raw;
        return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true, emailed: !!mail.sent, link: link, account: row }) };
      }

      if (action === 'decline') {
        var r2 = await patchApplication(id, { status: 'declined', decline_reason: (body.reason || '').toString().slice(0, 500) || null, updated_at: now });
        await logAudit(event, 'membership:decline', { id: id, company: app.company_name });
        return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true, account: r2 }) };
      }

      return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Unknown action: ' + action }) };
    }

    return { statusCode: 405, headers: cors, body: JSON.stringify({ error: 'Method not allowed' }) };
  } catch (err) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
  }
};

