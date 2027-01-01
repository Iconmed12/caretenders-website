// Admin-only: membership invoices and payments.
//
// POST actions (all gated to admins, all writes use the SERVICE key):
//   generate       {application_id, split_months}  -> raise an invoice from Cana
//                                                      Technology for the Gold fee,
//                                                      split 50/50 (second half due
//                                                      at month 3 or 6). Returns the
//                                                      invoice.
//   list           {application_id | email}         -> invoices + their payments.
//   record_payment {invoice_id, instalment_no, reference, paid_on?}
//                                                    -> log a received payment, move
//                                                       the invoice to part_paid/paid,
//                                                       and mark the application paid
//                                                       (so it can be approved).
//   email          {invoice_id}                     -> email the client a link to
//                                                       view / print the invoice.
//
// Manual recording logs money the owner confirms has been received. This endpoint
// never charges a card; Stripe receipts use the same atomic database writer.

const crypto = require('crypto');
const { requireAdmin, logAudit } = require('./_admin-auth');
const { sendInvoiceEmail } = require('./_invoice-email');

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';
const MEMBERSHIP_FEE = 250000;                    // pence, Cana Gold 12 months (2,500)

function svcKey() { return process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY; }
function svcHeaders() { var k = svcKey(); return { apikey: k, Authorization: 'Bearer ' + k, 'Content-Type': 'application/json' }; }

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
      var kind = (body.kind === 'renewal') ? 'renewal' : 'membership';
      var number = await nextInvoiceNumber();
      // One model: the annual Cana Gold contract (2,500, 12 months) billed monthly
      // by card. The member sets up the card from this invoice; Stripe then charges
      // MONTHLY_AMOUNT a month and the webhook records each payment.
      var row = {
        invoice_number: number,
        application_id: app.id,
        email: (app.email || '').toLowerCase(),
        company_name: app.company_name || '',
        company_number: app.company_number || '',
        amount_total: MEMBERSHIP_FEE,
        plan: 'monthly',
        inst1_amount: MEMBERSHIP_FEE,
        inst2_amount: 0,
        split_months: 12,   // billed over 12 months; column is NOT NULL, value unused otherwise
        inst2_due: null,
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
      await logAudit(event, 'invoice:generate', { number: number, company: row.company_name });
      return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true, invoice: inv }) };
    }

    if (action === 'record_payment') {
      var inv2 = await getInvoice(body.invoice_id);
      if (!inv2) return { statusCode: 404, headers: cors, body: JSON.stringify({ error: 'Invoice not found' }) };
      var instNo = Number(body.instalment_no);
      var ref = typeof body.reference === 'string' ? body.reference.trim() : '';
      if (!Number.isInteger(instNo) || instNo < 1 || instNo > 12 || !ref || ref.length > 120) {
        return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Select an instalment and enter its unique payment reference.' }) };
      }
      var paidAt = now;
      if (body.paid_on) {
        var pd = new Date(body.paid_on + 'T00:00:00Z');
        var today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/London', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
        if (!/^\d{4}-\d{2}-\d{2}$/.test(body.paid_on) || isNaN(pd.getTime()) || pd.toISOString().slice(0,10) !== body.paid_on || body.paid_on > today) {
          return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Enter a valid payment date that is not in the future.' }) };
        }
        // Store the date independently from the due date. For today's date use
        // the actual recording time to avoid a future timestamp around midnight.
        paidAt = body.paid_on === today ? now : pd.toISOString();
      }
      var result = await fetch(SB_URL + '/rest/v1/rpc/record_cana_membership_payment', {
        method: 'POST', headers: svcHeaders(),
        body: JSON.stringify({ p_invoice_id: inv2.id, p_instalment: instNo, p_reference: ref, p_paid_at: paidAt, p_actor: admin, p_amount: null })
      });
      var data = await result.json().catch(function () { return {}; });
      if (!result.ok) {
        var message = data.code === 'P0001' ? data.message : 'Payment could not be recorded. Check the invoice and try again.';
        return { statusCode: data.code === 'P0001' ? 409 : 503, headers: cors, body: JSON.stringify({ error: message }) };
      }
      if (!data.duplicate) await logAudit(event, 'invoice:payment', { number: inv2.invoice_number, instalment: instNo, status: data.status });
      return { statusCode: 200, headers: cors, body: JSON.stringify(data) };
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

