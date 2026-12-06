// Admin-only: membership invoices and payments.
//
// POST actions (all gated to admins, all writes use the SERVICE key):
//   generate       {application_id, split_months}  -> raise an invoice from Cana
//                                                      Technology for the Gold fee,
//                                                      split 50/50 (second half due
//                                                      at month 3 or 6). Returns the
//                                                      invoice.
//   list           {application_id | email}         -> invoices + their payments.
//   record_payment {invoice_id, instalment_no, reference, amount?}
//                                                    -> log a received payment, move
//                                                       the invoice to part_paid/paid,
//                                                       and mark the application paid
//                                                       (so it can be approved).
//   email          {invoice_id}                     -> email the client a link to
//                                                       view / print the invoice.
//
// Payment is taken OFFLINE (bank transfer): this records money the owner confirms
// has landed. Nothing here touches Stripe.

const crypto = require('crypto');
const { requireAdmin, logAudit } = require('./_admin-auth');

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';
const MEMBERSHIP_FEE = 250000; // pence, Cana Gold 12 months (2,500)

function svcKey() { return process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY; }
function svcHeaders() { var k = svcKey(); return { apikey: k, Authorization: 'Bearer ' + k, 'Content-Type': 'application/json' }; }
function siteUrl() { return (process.env.SITE_URL || 'https://getcana.co.uk').replace(/\/$/, ''); }
function pounds(pence) { return '£' + (pence / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

async function sbGet(path) {
  var r = await fetch(SB_URL + path, { headers: svcHeaders() });
  var rows = await r.json().catch(function () { return []; });
  return Array.isArray(rows) ? rows : [];
}

async function getApplication(id) {
  var rows = await sbGet('/rest/v1/membership_applications?id=eq.' + encodeURIComponent(id) + '&select=*&limit=1');
  return rows[0] || null;
}

async function getInvoice(id) {
  var rows = await sbGet('/rest/v1/membership_invoices?id=eq.' + encodeURIComponent(id) + '&select=*&limit=1');
  return rows[0] || null;
}

async function nextInvoiceNumber() {
  var r = await fetch(SB_URL + '/rest/v1/rpc/next_invoice_number', { method: 'POST', headers: svcHeaders(), body: '{}' });
  if (!r.ok) throw new Error('Could not allocate an invoice number.');
  var val = await r.json();
  return typeof val === 'string' ? val : String(val);
}

// Second instalment due date: today + split_months.
function dueDate(months) {
  var d = new Date();
  d.setMonth(d.getMonth() + (months === 3 ? 3 : 6));
  return d.toISOString().slice(0, 10);
}

// Extend a member's subscription by 12 months when a renewal is paid. Extends from
// the later of (their current end, today) so time is never lost, and sets the row
// active again. Creates a Gold subscription as a safety net if none exists.
async function extendMembership(email) {
  var em = (email || '').toLowerCase();
  var subs = await sbGet('/rest/v1/subscriptions?email=eq.' + encodeURIComponent(em) + '&select=*&order=current_period_end.desc&limit=1');
  var sub = subs[0] || null;
  var now = new Date();
  var base = (sub && sub.current_period_end && new Date(sub.current_period_end) > now) ? new Date(sub.current_period_end) : now;
  var newEnd = new Date(base); newEnd.setMonth(newEnd.getMonth() + 12);
  var nowISO = new Date().toISOString();
  if (sub) {
    await fetch(SB_URL + '/rest/v1/subscriptions?id=eq.' + encodeURIComponent(sub.id), {
      method: 'PATCH', headers: Object.assign({ Prefer: 'return=minimal' }, svcHeaders()),
      body: JSON.stringify({ status: 'active', current_period_end: newEnd.toISOString(), updated_at: nowISO })
    });
  } else {
    await fetch(SB_URL + '/rest/v1/subscriptions', {
      method: 'POST', headers: Object.assign({ Prefer: 'return=minimal' }, svcHeaders()),
      body: JSON.stringify({ id: 'mem_' + Date.now(), email: em, product: 'membership', plan: 'gold', term_months: 12, status: 'active', current_period_end: newEnd.toISOString(), created_at: nowISO, updated_at: nowISO })
    });
  }
  return { extended_to: newEnd.toISOString() };
}

async function sendInvoiceEmail(inv) {
  var RESEND = process.env.RESEND_API_KEY || process.env.Resend_Key;
  if (!RESEND) return { sent: false, reason: 'no RESEND key' };
  var link = siteUrl() + '/invoice.html?id=' + encodeURIComponent(inv.id) + '&t=' + encodeURIComponent(inv.view_token);
  var dueStr = inv.inst2_due ? new Date(inv.inst2_due).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }) : '';
  var html = '<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">' +
    '<div style="background:#0B1929;padding:24px;border-radius:8px 8px 0 0;"><span style="color:#00C9E0;font-size:20px;font-weight:700;">Cana Technology</span></div>' +
    '<div style="background:#fff;padding:28px;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 8px 8px;">' +
    '<h2 style="color:#0B1929;margin:0 0 12px;">Your Cana Gold membership invoice</h2>' +
    '<p style="color:#374151;margin:0 0 16px;">Invoice ' + inv.invoice_number + ' for ' + (inv.company_name || 'your organisation') + '.</p>' +
    '<table style="width:100%;border-collapse:collapse;color:#374151;margin:0 0 16px;">' +
    '<tr><td style="padding:6px 0;">Cana Gold membership (12 months)</td><td style="padding:6px 0;text-align:right;">' + pounds(inv.amount_total) + '</td></tr>' +
    '<tr><td style="padding:6px 0;border-top:1px solid #e2e8f0;">50% on acceptance (due now)</td><td style="padding:6px 0;text-align:right;border-top:1px solid #e2e8f0;">' + pounds(inv.inst1_amount) + '</td></tr>' +
    '<tr><td style="padding:6px 0;">50% due ' + dueStr + '</td><td style="padding:6px 0;text-align:right;">' + pounds(inv.inst2_amount) + '</td></tr>' +
    '</table>' +
    '<p style="margin:0 0 20px;"><a href="' + link + '" style="background:#00C9E0;color:#04303a;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:8px;display:inline-block;">View and print invoice</a></p>' +
    '<p style="color:#6b7280;font-size:13px;margin:0;">Pay by bank transfer to CanaTechnology Ltd, sort code 04-06-05, account 32698921. Please use ' + inv.invoice_number + ' as the reference.</p>' +
    '</div></div>';
  var r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + RESEND, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: 'Cana Technology <hello@getcana.co.uk>', to: inv.email, subject: 'Invoice ' + inv.invoice_number + ' from Cana Technology', html: html })
  });
  return { sent: r.ok };
}

exports.handler = async (event) => {
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers: cors, body: JSON.stringify({ error: 'Method not allowed' }) };

  const denied = await requireAdmin(event, 'admin-invoice', cors);
  if (denied) return denied;

  try {
    var body = {};
    try { body = JSON.parse(event.body || '{}'); } catch (e) { body = {}; }
    var action = body.action;
    var admin = (event._adminIdentity && event._adminIdentity.email) || null;
    var now = new Date().toISOString();

    if (action === 'list') {
      var where = body.application_id
        ? 'application_id=eq.' + encodeURIComponent(body.application_id)
        : 'email=eq.' + encodeURIComponent((body.email || '').toLowerCase());
      var invoices = await sbGet('/rest/v1/membership_invoices?' + where + '&select=*&order=created_at.desc');
      var ids = invoices.map(function (i) { return i.id; });
      var payments = [];
      if (ids.length) {
        payments = await sbGet('/rest/v1/membership_payments?invoice_id=in.(' + ids.map(encodeURIComponent).join(',') + ')&select=*&order=paid_at.asc');
      }
      return { statusCode: 200, headers: cors, body: JSON.stringify({ invoices: invoices, payments: payments }) };
    }

    if (action === 'generate') {
      var app = await getApplication(body.application_id);
      if (!app) return { statusCode: 404, headers: cors, body: JSON.stringify({ error: 'Application not found' }) };
      var split = (body.split_months === 3) ? 3 : 6;
      var kind = (body.kind === 'renewal') ? 'renewal' : 'membership';
      var inst1 = Math.round(MEMBERSHIP_FEE / 2);
      var inst2 = MEMBERSHIP_FEE - inst1;
      var number = await nextInvoiceNumber();
      var row = {
        invoice_number: number,
        application_id: app.id,
        email: (app.email || '').toLowerCase(),
        company_name: app.company_name || '',
        company_number: app.company_number || '',
        amount_total: MEMBERSHIP_FEE,
        split_months: split,
        inst1_amount: inst1,
        inst2_amount: inst2,
        inst2_due: dueDate(split),
        status: 'sent',
        kind: kind,
        view_token: crypto.randomBytes(24).toString('hex'),
        created_at: now, created_by: admin, updated_at: now
      };
      var ins = await fetch(SB_URL + '/rest/v1/membership_invoices', {
        method: 'POST', headers: Object.assign({ Prefer: 'return=representation' }, svcHeaders()), body: JSON.stringify(row)
      });
      var created = await ins.json().catch(function () { return null; });
      if (!ins.ok) throw new Error((created && created.message) || 'Could not create invoice');
      var inv = Array.isArray(created) ? created[0] : created;
      await logAudit(event, 'invoice:generate', { number: number, company: row.company_name, split: split });
      return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true, invoice: inv }) };
    }

    if (action === 'record_payment') {
      var inv2 = await getInvoice(body.invoice_id);
      if (!inv2) return { statusCode: 404, headers: cors, body: JSON.stringify({ error: 'Invoice not found' }) };
      var instNo = (body.instalment_no === 2) ? 2 : 1;
      var amount = (typeof body.amount === 'number' && body.amount > 0)
        ? Math.round(body.amount)
        : (instNo === 1 ? inv2.inst1_amount : inv2.inst2_amount);
      // Date the money was received, chosen by the admin (defaults to today).
      var paidAt = now;
      if (body.paid_on && /^\d{4}-\d{2}-\d{2}$/.test(body.paid_on)) {
        var pd = new Date(body.paid_on + 'T12:00:00Z');
        if (!isNaN(pd.getTime())) paidAt = pd.toISOString();
      }
      var pay = {
        invoice_id: inv2.id, email: inv2.email, instalment_no: instNo,
        amount: amount, reference: (body.reference || '').toString().slice(0, 120) || null,
        recorded_by: admin, paid_at: paidAt, created_at: now
      };
      var pr = await fetch(SB_URL + '/rest/v1/membership_payments', {
        method: 'POST', headers: Object.assign({ Prefer: 'return=minimal' }, svcHeaders()), body: JSON.stringify(pay)
      });
      if (!pr.ok) { var pt = await pr.text(); throw new Error('Could not record payment. ' + pt.slice(0, 140)); }

      // Total paid so far decides invoice status.
      var paidRows = await sbGet('/rest/v1/membership_payments?invoice_id=eq.' + encodeURIComponent(inv2.id) + '&select=amount');
      var paidSum = paidRows.reduce(function (t, r) { return t + (r.amount || 0); }, 0);
      var newStatus = paidSum >= inv2.amount_total ? 'paid' : 'part_paid';
      await fetch(SB_URL + '/rest/v1/membership_invoices?id=eq.' + encodeURIComponent(inv2.id), {
        method: 'PATCH', headers: Object.assign({ Prefer: 'return=minimal' }, svcHeaders()), body: JSON.stringify({ status: newStatus, updated_at: now })
      });

      var extra = {};
      if (inv2.kind === 'renewal') {
        // A renewal's first payment extends the member's term by 12 months. Only on
        // the first payment (paidRows now includes the one just inserted), so a
        // two-part payment never extends twice.
        if (paidRows.length === 1) extra = await extendMembership(inv2.email);
      } else if (inv2.application_id) {
        // Initial membership: mark the application paid so it can be approved
        // (the first instalment is enough).
        await fetch(SB_URL + '/rest/v1/membership_applications?id=eq.' + encodeURIComponent(inv2.application_id), {
          method: 'PATCH', headers: Object.assign({ Prefer: 'return=minimal' }, svcHeaders()),
          body: JSON.stringify({ payment_status: 'paid', paid_at: paidAt, paid_by: admin, payment_ref: inv2.invoice_number, paid_amount: paidSum, updated_at: now })
        });
      }
      await logAudit(event, 'invoice:payment', { number: inv2.invoice_number, kind: inv2.kind || 'membership', instalment: instNo, amount: amount, status: newStatus });
      return { statusCode: 200, headers: cors, body: JSON.stringify(Object.assign({ ok: true, status: newStatus, paid: paidSum }, extra)) };
    }

    if (action === 'email') {
      var inv3 = await getInvoice(body.invoice_id);
      if (!inv3) return { statusCode: 404, headers: cors, body: JSON.stringify({ error: 'Invoice not found' }) };
      var mail = await sendInvoiceEmail(inv3);
      await logAudit(event, 'invoice:email', { number: inv3.invoice_number, emailed: !!mail.sent });
      return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true, emailed: !!mail.sent }) };
    }

    return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Unknown action: ' + action }) };
  } catch (err) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
  }
};
