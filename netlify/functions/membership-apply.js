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

    return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true, status: 'pending' }) };
  } catch (err) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
  }
};
