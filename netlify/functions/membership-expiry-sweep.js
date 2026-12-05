// Scheduled: mark lapsed memberships expired. Runs daily (schedule in netlify.toml).
//
// Access is already date-based: _membership.js treats a subscription as inactive
// once current_period_end (plus a 3-day grace) has passed, so a lapsed member is
// locked out of the dashboard, generation and ITX the moment the date rolls over,
// with or without this job. This sweep simply flips the row's status to 'expired'
// so the admin counts and listings stay honest and nobody shows as "active" after
// their term has ended. All writes use the SERVICE key.

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';
const GRACE_DAYS = 3;

function svcKey() { return process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY; }
function svcHeaders() { var k = svcKey(); return { apikey: k, Authorization: 'Bearer ' + k, 'Content-Type': 'application/json' }; }

exports.handler = async () => {
  try {
    var cutoff = new Date(Date.now() - GRACE_DAYS * 24 * 3600 * 1000).toISOString();
    // Currently-active rows whose term ended before the grace cutoff.
    var url = SB_URL + '/rest/v1/subscriptions?status=in.(active,trialing,past_due)' +
      '&current_period_end=not.is.null&current_period_end=lt.' + encodeURIComponent(cutoff) +
      '&select=id,email,current_period_end';
    var res = await fetch(url, { headers: svcHeaders() });
    var rows = await res.json().catch(function () { return []; });
    if (!Array.isArray(rows) || !rows.length) {
      return { statusCode: 200, body: 'No memberships to expire.' };
    }

    var now = new Date().toISOString();
    var expired = 0;
    for (var i = 0; i < rows.length; i++) {
      var r = await fetch(SB_URL + '/rest/v1/subscriptions?id=eq.' + encodeURIComponent(rows[i].id), {
        method: 'PATCH',
        headers: Object.assign({ Prefer: 'return=minimal' }, svcHeaders()),
        body: JSON.stringify({ status: 'expired', updated_at: now })
      });
      if (r.ok) expired++;
    }
    return { statusCode: 200, body: 'Expired ' + expired + ' of ' + rows.length + ' lapsed memberships.' };
  } catch (err) {
    return { statusCode: 500, body: 'Expiry sweep failed: ' + err.message };
  }
};
