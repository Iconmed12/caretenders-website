// Manually deletes ALL expired tenders. Called by the admin "Clear all expired"
// button on the Expired tab. Uses the service key because the anon key cannot
// delete. Expired tenders are public listings whose deadline has passed, so
// removing them does not touch any member or billing data.

const { requireAdmin, logAudit } = require('./_admin-auth');

exports.handler = async (event) => {
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers: cors, body: JSON.stringify({ error: 'Method not allowed' }) };

  var _denied = await requireAdmin(event, 'clear-expired', cors);
  if (_denied) return _denied;

  const sbKey = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY;
  const sbUrl = 'https://igpjfpncfuawikoyzfcd.supabase.co';

  // Read the optional body. mode:'count' returns the number only (no delete),
  // so the button can show the real figure before asking to confirm.
  let body = {};
  try { body = JSON.parse(event.body || '{}'); } catch (e) {}

  try {
    // Count first, so we report (and can preview) how many would be removed.
    const countRes = await fetch(
      `${sbUrl}/rest/v1/tenders?select=id&status=eq.expired`,
      { headers: { apikey: sbKey, Authorization: 'Bearer ' + sbKey } }
    );
    const rows = countRes.ok ? await countRes.json() : [];
    const count = Array.isArray(rows) ? rows.length : 0;

    // Count-only preview: do not delete.
    if (body.mode === 'count') {
      return { statusCode: 200, headers: cors, body: JSON.stringify({ count }) };
    }

    if (!count) {
      return { statusCode: 200, headers: cors, body: JSON.stringify({ deleted: 0 }) };
    }

    const delRes = await fetch(
      `${sbUrl}/rest/v1/tenders?status=eq.expired`,
      {
        method: 'DELETE',
        headers: {
          apikey: sbKey,
          Authorization: 'Bearer ' + sbKey,
          'Content-Type': 'application/json',
          Prefer: 'return=minimal'
        }
      }
    );

    if (!delRes.ok) {
      const errTxt = await delRes.text();
      throw new Error('Delete failed: ' + delRes.status + ' ' + errTxt.substring(0, 200));
    }

    await logAudit(event, 'clear-expired', { deleted: count });
    return { statusCode: 200, headers: cors, body: JSON.stringify({ deleted: count }) };
  } catch (err) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
  }
};
