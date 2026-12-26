// Public: a prospective member applies for Cana Gold. No account is required to
// apply (membership is invite-activated after approval). We store the
// application as 'pending' using the service key and send a best-effort ops
// notification. Approval, provisioning and the activation invite happen in the
// admin area (a later step), never here.

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';

function svcKey() { return process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY; }
function validEmail(e) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e); }
function clean(s, max) { return String(s == null ? '' : s).trim().slice(0, max || 200); }

exports.handler = async (event) => {
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers: cors, body: JSON.stringify({ error: 'Method not allowed' }) };

  try {
    var body = {};
    try { body = JSON.parse(event.body || '{}'); } catch (e) { body = {}; }

    var companyName = clean(body.company_name, 200);
    var contactName = clean(body.contact_name, 120);
    var email = clean(body.email, 160).toLowerCase();
    var phone = clean(body.phone, 40);
    var companyNumber = clean(body.company_number, 40);
    var jobTitle = clean(body.job_title, 120);
    var addressLine1 = clean(body.address_line1, 200);
    var addressLine2 = clean(body.address_line2, 200);
    var city = clean(body.city, 120);
    var postcode = clean(body.postcode, 20);
    var website = clean(body.website, 200);
    var agreed = body.agreement_accepted === true;

    if (!companyName) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Please enter your company name.' }) };
    if (!contactName) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Please enter the contact name.' }) };
    if (!validEmail(email)) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Please enter a valid work email.' }) };
    if (!phone) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Please enter your phone number.' }) };
    if (!jobTitle) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Please enter your job title.' }) };
    if (!addressLine1) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Please enter your company address.' }) };
    if (!city) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Please enter your town or city.' }) };
    if (!postcode) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Please enter your postcode.' }) };
    if (!companyNumber) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Please enter your Companies House number.' }) };
    if (!agreed) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Please accept the membership agreement.' }) };

    var key = svcKey();
    var now = new Date().toISOString();

    var row = {
      company_name: companyName,
      contact_name: contactName,
      email: email,
      phone: phone || null,
      company_number: companyNumber || null,
      job_title: jobTitle || null,
      address_line1: addressLine1,
      address_line2: addressLine2 || null,
      city: city,
      postcode: postcode,
      website: website || null,
      agreement_accepted_at: now,
      status: 'pending',
      applied_at: now,
      created_at: now,
      updated_at: now
    };

    var up = await fetch(SB_URL + '/rest/v1/membership_applications', {
      method: 'POST',
      headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
      body: JSON.stringify(row)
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
            subject: 'Membership application: ' + companyName,
            html: '<p><strong>New Cana Gold membership application</strong></p>' +
              '<p>Company: ' + companyName + (companyNumber ? ' (' + companyNumber + ')' : '') +
              '<br>Address: ' + addressLine1 + (addressLine2 ? ', ' + addressLine2 : '') + ', ' + city + ', ' + postcode +
              (website ? '<br>Website: ' + website : '') +
              '<br>Contact: ' + contactName + ' (' + email + ')' +
              (phone ? '<br>Phone: ' + phone : '') + '</p>' +
              '<p>Review and approve it in the admin area.</p>'
          })
        });
      }
    } catch (e) { /* ignore */ }

    // Best-effort acknowledgement to the applicant (never blocks the application).
    try {
      var RESEND2 = process.env.RESEND_API_KEY || process.env.Resend_Key;
      if (RESEND2) {
        var firstName = (contactName.split(/\s+/)[0]) || 'there';
        var ackHtml =
          '<div style="margin:0;padding:0;background:#eef2f6;">' +
          '<div style="font-family:Arial,Helvetica,sans-serif;max-width:600px;margin:0 auto;padding:24px 0;">' +
            '<div style="background:#0B1929;padding:22px 32px;">' +
              '<table width="100%" cellpadding="0" cellspacing="0"><tr>' +
                '<td style="color:#ffffff;font-size:22px;font-weight:800;letter-spacing:-0.02em;">Cana<span style="color:#00C9E0;">.</span></td>' +
                '<td style="text-align:right;color:#8aa0b4;font-size:11px;font-weight:700;letter-spacing:0.12em;">GOLD MEMBERSHIP</td>' +
              '</tr></table>' +
            '</div>' +
            '<div style="height:4px;background:#00C9E0;"></div>' +
            '<div style="background:#ffffff;padding:36px 32px;border:1px solid #e6ebf1;border-top:none;">' +
              '<div style="width:52px;height:52px;background:#e7f7f2;text-align:center;line-height:52px;margin-bottom:18px;">' +
                '<span style="color:#16a37b;font-size:26px;font-weight:700;">&#10003;</span>' +
              '</div>' +
              '<p style="margin:0 0 6px;color:#0891a3;font-size:12px;font-weight:700;letter-spacing:0.1em;">APPLICATION RECEIVED</p>' +
              '<h1 style="margin:0 0 18px;color:#0B1929;font-size:26px;font-weight:800;letter-spacing:-0.02em;">Thanks, we have your application.</h1>' +
              '<p style="margin:0 0 16px;color:#334155;font-size:15px;line-height:1.65;">Hi ' + firstName + ',</p>' +
              '<p style="margin:0 0 16px;color:#334155;font-size:15px;line-height:1.65;">Thank you for applying for Cana Gold membership for ' + companyName + '. Our team is reviewing your application now.</p>' +
              '<p style="margin:0 0 24px;color:#334155;font-size:15px;line-height:1.65;">Once it is approved we will email your membership invoice. Your account is activated as soon as your first payment goes through, and your secure access details follow straight after.</p>' +
              '<div style="border-top:1px solid #e6ebf1;padding-top:22px;">' +
                '<p style="margin:0 0 16px;color:#334155;font-size:14px;line-height:1.6;">If you have any questions in the meantime, just reply to this email and our team will help.</p>' +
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
        await fetch('https://api.resend.com/emails', {
          method: 'POST',
          headers: { Authorization: 'Bearer ' + RESEND2, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            from: 'Cana <hello@getcana.co.uk>', to: email,
            subject: 'We have received your Cana Gold application',
            html: ackHtml
          })
        });
      }
    } catch (e) { /* ignore */ }

    return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true, status: 'pending' }) };
  } catch (err) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
  }
};
