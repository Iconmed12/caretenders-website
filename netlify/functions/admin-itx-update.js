// ITX board actions (staff side). Writers and any admin (requireDelivery) can
// claim a job and move it through the pipeline. The actor's email comes from the
// verified token, so a writer cannot act as someone else. Mirrors
// admin-delivery-update.

const { requireDelivery, logAudit } = require('./_admin-auth');

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';
const STAGES = ['new', 'in_progress', 'awaiting_info', 'qa', 'awaiting_client', 'submitted', 'closed'];

function svcKey() { return process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY; }
function svcHeaders() { var k = svcKey(); return { apikey: k, Authorization: 'Bearer ' + k, 'Content-Type': 'application/json' }; }

async function patch(id, fields) {
  var res = await fetch(SB_URL + '/rest/v1/itx_jobs?id=eq.' + encodeURIComponent(id), {
    method: 'PATCH',
    headers: Object.assign({ Prefer: 'return=minimal' }, svcHeaders()),
    body: JSON.stringify(fields)
  });
  if (!res.ok) { var t = await res.text(); throw new Error(t.substring(0, 160) || ('update failed (' + res.status + ')')); }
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

  const denied = await requireDelivery(event, 'admin-itx-update', cors);
  if (denied) return denied;

  try {
    var body = {};
    try { body = JSON.parse(event.body || '{}'); } catch (e) { body = {}; }
    var id = body.id, action = body.action;
    if (!id || !action) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Missing id or action' }) };

    var me = (event._adminIdentity && event._adminIdentity.email) || null;
    var now = new Date().toISOString();
    var fields = { updated_at: now };

    if (action === 'claim') {
      fields.status = 'in_progress';
      fields.assigned_to = me;
      fields.assigned_at = now;
    } else if (action === 'set_status') {
      var st = String(body.status || '');
      if (STAGES.indexOf(st) === -1) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Unknown status' }) };
      fields.status = st;
      if (st === 'submitted') fields.submitted_at = now;
      if (st === 'closed' && body.outcome) fields.outcome = String(body.outcome).slice(0, 40);
      // Moving a job along the pipeline records who is handling it.
      if (st !== 'new') {
        fields.assigned_to = me;
        fields.assigned_at = now;
      }
    } else if (action === 'reopen') {
      fields.status = 'new';
      fields.assigned_to = null;
      fields.assigned_at = null;
      fields.submitted_at = null;
      fields.outcome = null;
    } else {
      return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Unknown action: ' + action }) };
    }

    await patch(id, fields);
    await logAudit(event, 'itx-' + action, { id: id, status: fields.status || null });
    return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true }) };
  } catch (err) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
  }
};
