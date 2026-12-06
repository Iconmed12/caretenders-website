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
function siteUrl() { return (process.env.SITE_URL || 'https://getcana.co.uk').replace(/\/$/, ''); }
function sha256(s) { return crypto.createHash('sha256').update(s).digest('hex'); }

// Latest invoice per application_id, keyed for quick attach. Degrades to an empty
// map if the invoices table is not there yet (SQL not run), so the page still works.
async function invoicesByApplication() {
  try {
    var r = await fetch(SB_URL + '/rest/v1/membership_invoices?select=id,invoice_number,application_id,amount_total,inst1_amount,inst2_amount,inst2_due,split_months,status,kind,view_token,created_at&order=created_at.desc', { headers: svcHeaders() });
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
  var html = '<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">' +
    '<div style="background:#0B1929;padding:24px;border-radius:8px 8px 0 0;"><h1 style="color:#00C9E0;margin:0;">Cana</h1></div>' +
    '<div style="background:#fff;padding:28px;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 8px 8px;">' +
    '<h2 style="color:#0B1929;margin:0 0 12px;">Your Cana Gold membership is approved</h2>' +
    '<p style="color:#374151;margin:0 0 16px;">Hi ' + name + ', your application for ' + (application.company_name || 'your organisation') + ' has been approved. Click below to activate your account and set your password.</p>' +
    '<p style="margin:0 0 20px;"><a href="' + link + '" style="background:#00C9E0;color:#04303a;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:8px;display:inline-block;">Activate my account</a></p>' +
    '<p style="color:#6b7280;font-size:13px;margin:0;">This link is valid for ' + TOKEN_TTL_DAYS + ' days and can be used once. If the button does not work, paste this into your browser:<br>' + link + '</p>' +
    '</div></div>';
  var r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + RESEND, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'Cana <hello@getcana.co.uk>', to: application.email, subject: 'Activate your Cana Gold membership', html: html })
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
      if (action === 'approve' && app.payment_status !== 'paid') {
        return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Mark this application as paid before approving. No activation link is sent until payment is recorded.' }) };
      }

      if (action === 'approve' || action === 'resend') {
        var raw = await createToken(app);
        var mail = await sendActivationEmail(app, raw);
        var row = await patchApplication(id, { status: 'approved', approved_at: app.approved_at || now, approved_by: app.approved_by || admin, decline_reason: null, updated_at: now });
        await logAudit(event, 'membership:' + action, { id: id, company: app.company_name, email: app.email, emailed: !!mail.sent });
        return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true, emailed: !!mail.sent, account: row }) };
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
