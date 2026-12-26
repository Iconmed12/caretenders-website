// Scheduled daily (schedule in netlify.toml). Two jobs for membership billing:
//
//   1. Monthly invoices: for members on the monthly plan, raise and email the next
//      month's invoice when its billing date arrives, up to 12 in total. Billing is
//      anchored to the first payment date (admin-invoice.js sets next_bill_on then),
//      so each invoice lands on the same day of the month.
//
//   2. Auto-suspend: a member more than 5 days late on a due payment (a monthly
//      invoice, or the second half of a half-plan invoice) has their subscription
//      set to 'suspended', which blocks access (_membership.js only treats
//      active/trialing/past_due as access). Recording a payment reinstates them
//      (admin-invoice.js). Members not yet activated have no subscription, so a
//      missed first payment never suspends anyone.
//
// All writes use the SERVICE key. Offline (bank transfer) billing; no Stripe.

const crypto = require('crypto');
const { sendInvoiceEmail } = require('./_invoice-email');

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';
const MEMBERSHIP_FEE = 250000;
const MONTHLY_AMOUNT = Math.floor(MEMBERSHIP_FEE / 12); // 20833; month 12 gets the remainder
const GRACE_DAYS = 5;

function svcKey() { return process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY; }
function svcHeaders() { var k = svcKey(); return { apikey: k, Authorization: 'Bearer ' + k, 'Content-Type': 'application/json' }; }
function today10() { return new Date().toISOString().slice(0, 10); }
function daysAgo10(n) { return new Date(Date.now() - n * 24 * 3600 * 1000).toISOString().slice(0, 10); }
function addMonths(dateStr, n) {
  var iso = (dateStr && /^\d{4}-\d{2}-\d{2}/.test(dateStr)) ? dateStr.slice(0, 10) + 'T12:00:00Z' : dateStr;
  var d = new Date(iso);
  if (isNaN(d.getTime())) d = new Date();
  d.setMonth(d.getMonth() + n);
  return d.toISOString().slice(0, 10);
}

async function sbGet(path) {
  var r = await fetch(SB_URL + path, { headers: svcHeaders() });
  var rows = await r.json().catch(function () { return []; });
  return Array.isArray(rows) ? rows : [];
}

async function nextInvoiceNumber() {
  var r = await fetch(SB_URL + '/rest/v1/rpc/next_invoice_number', { method: 'POST', headers: svcHeaders(), body: '{}' });
  if (!r.ok) throw new Error('Could not allocate an invoice number.');
  var val = await r.json();
  return typeof val === 'string' ? val : String(val);
}

// 1. Raise the next monthly invoice for anyone whose billing date has arrived.
async function raiseMonthlyInvoices(report) {
  var today = today10();
  var due = await sbGet('/rest/v1/membership_invoices?plan=eq.monthly&next_bill_on=not.is.null&next_bill_on=lte.' + today + '&select=*&order=next_bill_on.asc');
  for (var i = 0; i < due.length; i++) {
    var prev = due[i];
    var nextNo = (prev.month_no || 1) + 1;
    if (nextNo > 12) {
      // Series complete; stop it firing again.
      await clearTrigger(prev.id);
      continue;
    }
    // Guard against a double-run: skip if this member already has that month.
    var exists = await sbGet('/rest/v1/membership_invoices?email=eq.' + encodeURIComponent(prev.email) + '&plan=eq.monthly&month_no=eq.' + nextNo + '&select=id&limit=1');
    if (exists.length) { await clearTrigger(prev.id); continue; }

    var amount = (nextNo === 12) ? (MEMBERSHIP_FEE - MONTHLY_AMOUNT * 11) : MONTHLY_AMOUNT;
    var dueOn = prev.next_bill_on;                       // this new invoice's due date
    var nextBill = (nextNo < 12) ? addMonths(dueOn, 1) : null;
    var now = new Date().toISOString();
    var row = {
      invoice_number: await nextInvoiceNumber(),
      application_id: prev.application_id || null,
      email: prev.email, company_name: prev.company_name || '', company_number: prev.company_number || '',
      amount_total: amount, plan: 'monthly',
      inst1_amount: amount, inst2_amount: 0, split_months: null, inst2_due: null,
      month_no: nextNo, due_on: dueOn, next_bill_on: nextBill,
      status: 'sent', kind: 'membership', view_token: crypto.randomBytes(24).toString('hex'),
      created_at: now, created_by: 'auto', updated_at: now
    };
    var ins = await fetch(SB_URL + '/rest/v1/membership_invoices', {
      method: 'POST', headers: Object.assign({ Prefer: 'return=representation' }, svcHeaders()), body: JSON.stringify(row)
    });
    if (!ins.ok) { report.errors.push('generate ' + prev.email + ' m' + nextNo); continue; }
    var createdArr = await ins.json().catch(function () { return null; });
    var inv = Array.isArray(createdArr) ? createdArr[0] : createdArr;
    // Move the trigger onto the new invoice.
    await clearTrigger(prev.id);
    if (inv) { try { await sendInvoiceEmail(inv); } catch (e) { /* email best effort */ } report.generated++; }
  }
}

async function clearTrigger(id) {
  await fetch(SB_URL + '/rest/v1/membership_invoices?id=eq.' + encodeURIComponent(id), {
    method: 'PATCH', headers: Object.assign({ Prefer: 'return=minimal' }, svcHeaders()), body: JSON.stringify({ next_bill_on: null })
  }).catch(function () {});
}

// 2. Suspend active members who are more than GRACE_DAYS late on a due payment.
async function suspendLatePayers(report) {
  var cutoff = daysAgo10(GRACE_DAYS); // invoices due on/before this are over the grace period
  var lateMonthly = await sbGet('/rest/v1/membership_invoices?plan=eq.monthly&status=neq.paid&due_on=not.is.null&due_on=lte.' + cutoff + '&select=email');
  var lateHalf = await sbGet('/rest/v1/membership_invoices?plan=eq.half&status=eq.part_paid&inst2_due=not.is.null&inst2_due=lte.' + cutoff + '&select=email');

  var emails = {};
  lateMonthly.concat(lateHalf).forEach(function (r) { if (r && r.email) emails[String(r.email).toLowerCase()] = true; });

  var now = new Date().toISOString();
  for (var em in emails) {
    if (!Object.prototype.hasOwnProperty.call(emails, em)) continue;
    // Only an active subscription can be suspended (skip already suspended/expired,
    // and anyone not yet activated, who has no subscription at all).
    var subs = await sbGet('/rest/v1/subscriptions?email=eq.' + encodeURIComponent(em) + '&status=eq.active&select=id&limit=1');
    if (!subs[0]) continue;
    var r2 = await fetch(SB_URL + '/rest/v1/subscriptions?id=eq.' + encodeURIComponent(subs[0].id), {
      method: 'PATCH', headers: Object.assign({ Prefer: 'return=minimal' }, svcHeaders()), body: JSON.stringify({ status: 'suspended', updated_at: now })
    });
    if (r2.ok) report.suspended++;
  }
}

exports.handler = async () => {
  var report = { generated: 0, suspended: 0, errors: [] };
  try {
    await raiseMonthlyInvoices(report);
    await suspendLatePayers(report);
    return { statusCode: 200, body: 'Billing sweep: raised ' + report.generated + ' monthly invoice(s), suspended ' + report.suspended + ' member(s)' + (report.errors.length ? ', errors: ' + report.errors.length : '') + '.' };
  } catch (err) {
    return { statusCode: 500, body: 'Billing sweep failed: ' + err.message };
  }
};
