// Builds and sends the member-facing membership invoice email from Cana. One
// model: an annual Cana Gold contract (12 months, 2,500) billed monthly by card
// (208.33 a month). Styled to match the Cana Gold welcome email (navy header,
// teal accent, summary box, navy CTA). The "Set up monthly payment" button takes
// the member to Stripe's secure card page; card details never touch us.

function siteUrl() { return (process.env.SITE_URL || 'https://getcana.co.uk').replace(/\/$/, ''); }
function pounds(pence) { return '£' + (pence / 100).toLocaleString('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

const MONTHLY_AMOUNT = 20833; // pence, 2,500 / 12

function invoiceEmailHtml(inv) {
  var viewLink = siteUrl() + '/invoice.html?id=' + encodeURIComponent(inv.id) + '&t=' + encodeURIComponent(inv.view_token);
  var payLink = siteUrl() + '/.netlify/functions/membership-card-setup?id=' + encodeURIComponent(inv.id) + '&t=' + encodeURIComponent(inv.view_token);
  var company = inv.company_name || 'your organisation';
  var row = function (label, value) {
    return '<tr>' +
      '<td style="padding:13px 0;border-bottom:1px solid #e6ebf1;color:#64748b;font-size:14px;">' + label + '</td>' +
      '<td style="padding:13px 0;border-bottom:1px solid #e6ebf1;color:#0B1929;font-size:14px;font-weight:700;text-align:right;">' + value + '</td>' +
      '</tr>';
  };
  return '<div style="margin:0;padding:0;background:#eef2f6;">' +
    '<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;padding:24px 0;">' +

      '<div style="background:#0B1929;padding:22px 32px;">' +
        '<table width="100%" cellpadding="0" cellspacing="0"><tr>' +
          '<td style="color:#ffffff;font-size:22px;font-weight:800;letter-spacing:-0.02em;">Cana<span style="color:#00C9E0;">.</span></td>' +
          '<td style="text-align:right;color:#8aa0b4;font-size:11px;font-weight:700;letter-spacing:0.12em;">GOLD MEMBERSHIP</td>' +
        '</tr></table>' +
      '</div>' +
      '<div style="height:4px;background:#00C9E0;"></div>' +

      '<div style="background:#ffffff;padding:36px 32px;border:1px solid #e6ebf1;border-top:none;">' +
        '<div style="width:52px;height:52px;background:#e2f4f7;text-align:center;line-height:52px;margin-bottom:18px;">' +
          '<span style="color:#0891a3;font-size:24px;font-weight:700;">&pound;</span>' +
        '</div>' +
        '<p style="margin:0 0 6px;color:#0891a3;font-size:12px;font-weight:700;letter-spacing:0.1em;">MEMBERSHIP INVOICE</p>' +
        '<h1 style="margin:0 0 18px;color:#0B1929;font-size:26px;font-weight:800;letter-spacing:-0.02em;">Your Cana Gold invoice.</h1>' +
        '<p style="margin:0 0 16px;color:#334155;font-size:15px;line-height:1.65;">Thank you for choosing Cana Gold. Here is invoice ' + inv.invoice_number + ' for ' + company + '.</p>' +
        '<p style="margin:0 0 24px;color:#334155;font-size:15px;line-height:1.65;">Your membership runs for 12 months and is billed monthly by card. Set up your card below and your membership starts as soon as the first payment goes through.</p>' +

        '<div style="background:#f8fafc;border:1px solid #e6ebf1;padding:6px 20px 10px;margin:0 0 28px;">' +
          '<p style="margin:14px 0 4px;color:#64748b;font-size:11px;font-weight:700;letter-spacing:0.1em;">YOUR INVOICE</p>' +
          '<table width="100%" cellpadding="0" cellspacing="0">' +
            row('Invoice number', inv.invoice_number) +
            row('Membership', 'Cana Gold (12 months)') +
            row('Total', pounds(inv.amount_total)) +
            '<tr><td style="padding:13px 0;color:#64748b;font-size:14px;">Monthly payment</td>' +
            '<td style="padding:13px 0;color:#0B1929;font-size:14px;font-weight:700;text-align:right;">' + pounds(MONTHLY_AMOUNT) + ' / month</td></tr>' +
          '</table>' +
        '</div>' +

        '<table cellpadding="0" cellspacing="0" style="margin:0 0 14px;"><tr><td style="background:#0B1929;">' +
          '<a href="' + payLink + '" style="display:inline-block;padding:15px 34px;color:#ffffff;font-size:15px;font-weight:700;text-decoration:none;">Set up monthly payment &#8594;</a>' +
        '</td></tr></table>' +
        '<p style="margin:0 0 26px;color:#94a3b8;font-size:12px;">You enter your card once on Stripe\u2019s secure page &middot; ' + pounds(MONTHLY_AMOUNT) + ' a month for 12 months</p>' +

        '<div style="border-top:1px solid #e6ebf1;padding-top:22px;">' +
          '<p style="margin:0 0 16px;color:#334155;font-size:14px;line-height:1.6;">You can <a href="' + viewLink + '" style="color:#0891a3;">view or print your invoice</a> any time. If you have any questions, our team is here to help.</p>' +
          '<p style="margin:0;color:#334155;font-size:14px;line-height:1.6;">Kind regards,<br><strong style="color:#0B1929;">The Cana Team</strong></p>' +
        '</div>' +
      '</div>' +

      '<div style="background:#0B1929;padding:26px 32px;text-align:center;">' +
        '<p style="margin:0 0 4px;color:#ffffff;font-size:17px;font-weight:800;">Cana<span style="color:#00C9E0;">.</span></p>' +
        '<p style="margin:0 0 8px;color:#8aa0b4;font-size:12px;">Intelligent procurement software.</p>' +
        '<p style="margin:0 0 8px;"><a href="https://getcana.co.uk" style="color:#00C9E0;font-size:12px;text-decoration:none;">www.getcana.co.uk</a></p>' +
        '<p style="margin:0;color:#64748b;font-size:11px;">&copy; ' + new Date().getFullYear() + ' Cana Technology. All rights reserved.</p>' +
      '</div>' +

    '</div></div>';
}

async function sendInvoiceEmail(inv) {
  var RESEND = process.env.RESEND_API_KEY || process.env.Resend_Key;
  if (!RESEND) return { sent: false, reason: 'no RESEND key' };
  var r = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + RESEND, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      from: 'Cana <hello@getcana.co.uk>',
      to: inv.email,
      subject: 'Your Cana Gold invoice ' + inv.invoice_number,
      html: invoiceEmailHtml(inv)
    })
  });
  return { sent: r.ok };
}

module.exports = { sendInvoiceEmail, invoiceEmailHtml, pounds, siteUrl, MONTHLY_AMOUNT };
