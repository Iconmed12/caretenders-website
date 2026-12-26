// Builds and sends the member-facing invoice email from Cana Technology, with the
// wording matched to the plan (full / half / monthly). Shared by admin-invoice.js
// (manual "email invoice") and membership-billing-sweep.js (the automatic monthly
// invoice), so both read identically. Payment is offline (bank transfer); nothing
// here touches Stripe.

function siteUrl() { return (process.env.SITE_URL || 'https://getcana.co.uk').replace(/\/$/, ''); }
function pounds(pence) { return '£' + (pence / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
function fmtDate(d) {
  if (!d) return '';
  try { return new Date(d).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }); } catch (e) { return ''; }
}

// The payment breakdown lines, per plan.
function breakdown(inv) {
  var plan = inv.plan || 'half';
  if (plan === 'full') {
    return '<tr><td style="padding:6px 0;border-top:1px solid #e2e8f0;">Full payment (due now)</td>' +
      '<td style="padding:6px 0;text-align:right;border-top:1px solid #e2e8f0;">' + pounds(inv.inst1_amount) + '</td></tr>';
  }
  if (plan === 'monthly') {
    var m = inv.month_no || 1;
    var dueStr = inv.due_on ? fmtDate(inv.due_on) : '';
    return '<tr><td style="padding:6px 0;border-top:1px solid #e2e8f0;">Monthly payment ' + m + ' of 12' + (dueStr ? ' (due ' + dueStr + ')' : ' (due now)') + '</td>' +
      '<td style="padding:6px 0;text-align:right;border-top:1px solid #e2e8f0;">' + pounds(inv.inst1_amount) + '</td></tr>';
  }
  // half
  var dueStr2 = inv.inst2_due ? fmtDate(inv.inst2_due) : '';
  return '<tr><td style="padding:6px 0;border-top:1px solid #e2e8f0;">50% on acceptance (due now)</td>' +
    '<td style="padding:6px 0;text-align:right;border-top:1px solid #e2e8f0;">' + pounds(inv.inst1_amount) + '</td></tr>' +
    '<tr><td style="padding:6px 0;">50% due ' + dueStr2 + '</td><td style="padding:6px 0;text-align:right;">' + pounds(inv.inst2_amount) + '</td></tr>';
}

// The headline line item: what the fee is for.
function lineItem(inv) {
  if ((inv.plan || 'half') === 'monthly') return 'Cana Gold membership (monthly plan, 12 months)';
  return 'Cana Gold membership (12 months)';
}

function invoiceEmailHtml(inv) {
  var link = siteUrl() + '/invoice.html?id=' + encodeURIComponent(inv.id) + '&t=' + encodeURIComponent(inv.view_token);
  var thisAmount = (inv.plan === 'full' || inv.plan === 'monthly') ? inv.inst1_amount : inv.amount_total;
  return '<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">' +
    '<div style="background:#0B1929;padding:24px;border-radius:8px 8px 0 0;"><span style="color:#00C9E0;font-size:20px;font-weight:700;">Cana Technology</span></div>' +
    '<div style="background:#fff;padding:28px;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 8px 8px;">' +
    '<h2 style="color:#0B1929;margin:0 0 12px;">Your Cana Gold membership invoice</h2>' +
    '<p style="color:#374151;margin:0 0 16px;">Invoice ' + inv.invoice_number + ' for ' + (inv.company_name || 'your organisation') + '.</p>' +
    '<table style="width:100%;border-collapse:collapse;color:#374151;margin:0 0 16px;">' +
    '<tr><td style="padding:6px 0;">' + lineItem(inv) + '</td><td style="padding:6px 0;text-align:right;">' + pounds(inv.amount_total) + '</td></tr>' +
    breakdown(inv) +
    '</table>' +
    '<p style="margin:0 0 20px;"><a href="' + link + '" style="background:#00C9E0;color:#04303a;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:8px;display:inline-block;">View and print invoice</a></p>' +
    '<p style="color:#6b7280;font-size:13px;margin:0;">Amount due now: <strong>' + pounds(thisAmount) + '</strong>. Pay by bank transfer to CanaTechnology Ltd, sort code 04-06-05, account 32698921. Please use ' + inv.invoice_number + ' as the reference.</p>' +
    '</div></div>';
}

async function sendInvoiceEmail(inv) {
  var RESEND = process.env.RESEND_API_KEY || process.env.Resend_Key;
  if (!RESEND) return { sent: false, reason: 'no RESEND key' };
  var r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + RESEND, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: 'Cana Technology <hello@getcana.co.uk>',
      to: inv.email,
      subject: 'Invoice ' + inv.invoice_number + ' from Cana Technology',
      html: invoiceEmailHtml(inv)
    })
  });
  return { sent: r.ok };
}

module.exports = { sendInvoiceEmail, invoiceEmailHtml, pounds, siteUrl };
