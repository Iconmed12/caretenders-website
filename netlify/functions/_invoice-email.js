// Builds and sends the member-facing membership invoice email from Cana
// Technology. One model: an annual Cana Gold contract (12 months, 2,500) billed
// monthly by card (208.33 a month). The email carries a "Set up monthly payment"
// button that takes the member to Stripe's secure card page, plus a link to view
// the printable invoice. Shared by admin-invoice.js (manual "email invoice") and
// any other sender. Card details stay with Stripe; we never see them.

function siteUrl() { return (process.env.SITE_URL || 'https://getcana.co.uk').replace(/\/$/, ''); }
function pounds(pence) { return '£' + (pence / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

const MONTHLY_AMOUNT = 20833; // pence, 2,500 / 12

function invoiceEmailHtml(inv) {
  var viewLink = siteUrl() + '/invoice.html?id=' + encodeURIComponent(inv.id) + '&t=' + encodeURIComponent(inv.view_token);
  var payLink = siteUrl() + '/.netlify/functions/membership-card-setup?id=' + encodeURIComponent(inv.id) + '&t=' + encodeURIComponent(inv.view_token);
  return '<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;">' +
    '<div style="background:#0B1929;padding:24px;border-radius:8px 8px 0 0;"><span style="color:#00C9E0;font-size:20px;font-weight:700;">Cana Technology</span></div>' +
    '<div style="background:#fff;padding:28px;border:1px solid #e2e8f0;border-top:none;border-radius:0 0 8px 8px;">' +
    '<h2 style="color:#0B1929;margin:0 0 12px;">Your Cana Gold membership invoice</h2>' +
    '<p style="color:#374151;margin:0 0 16px;">Invoice ' + inv.invoice_number + ' for ' + (inv.company_name || 'your organisation') + '. Your membership runs for 12 months and is billed monthly by card.</p>' +
    '<table style="width:100%;border-collapse:collapse;color:#374151;margin:0 0 16px;">' +
    '<tr><td style="padding:6px 0;">Cana Gold membership (12 months)</td><td style="padding:6px 0;text-align:right;">' + pounds(inv.amount_total) + '</td></tr>' +
    '<tr><td style="padding:6px 0;border-top:1px solid #e2e8f0;">Billed monthly by card</td><td style="padding:6px 0;text-align:right;border-top:1px solid #e2e8f0;">' + pounds(MONTHLY_AMOUNT) + ' / month</td></tr>' +
    '</table>' +
    '<p style="margin:0 0 14px;"><a href="' + payLink + '" style="background:#00C9E0;color:#04303a;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:8px;display:inline-block;">Set up monthly payment</a></p>' +
    '<p style="color:#6b7280;font-size:13px;margin:0 0 6px;">You enter your card once on Stripe\u2019s secure page; ' + pounds(MONTHLY_AMOUNT) + ' is then taken automatically each month for 12 months. Your membership starts as soon as the first payment goes through.</p>' +
    '<p style="color:#6b7280;font-size:13px;margin:0;"><a href="' + viewLink + '" style="color:#0B1929;">View or print your invoice</a></p>' +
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

module.exports = { sendInvoiceEmail, invoiceEmailHtml, pounds, siteUrl, MONTHLY_AMOUNT };
