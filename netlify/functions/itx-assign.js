// Member action: assign one of my generated tenders to ITX managed procurement.
// The email is taken from the verified token (requireMember), never the body, so
// a caller can only assign their own tenders. Creates an itx_jobs row that then
// appears on the ITX board. Phase 1: membership is the only gate. The ITX-client
// check, monthly allowance and conflict/deadline guards come in Phase 2.

const { requireMember } = require('./_require-member');

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';

function svcKey() { return process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY; }
function svcHeaders() { var k = svcKey(); return { apikey: k, Authorization: 'Bearer ' + k, 'Content-Type': 'application/json' }; }
function clean(s, n) { return String(s == null ? '' : s).trim().slice(0, n || 200); }

exports.handler = async (event) => {
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };
  if (event.httpMethod !== 'POST') return { statusCode: 405, headers: cors, body: JSON.stringify({ error: 'Method not allowed' }) };

  try {
    var gate = await requireMember(event, cors);
    if (gate.denied) return gate.denied;
    var user = gate.user;

    var body = {};
    try { body = JSON.parse(event.body || '{}'); } catch (e) { body = {}; }

    var canaJobId = clean(body.cana_job_id, 120);
    var tenderId = clean(body.tender_id, 120);
    var tenderTitle = clean(body.tender_title, 200);
    if (!canaJobId) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Missing tender reference.' }) };
    if (body.authorised !== true) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Please authorise the handover to ITX.' }) };

    var email = user.email;
    var now = new Date().toISOString();

    // Confirm the generated job really belongs to this member before assigning.
    var jRes = await fetch(SB_URL + '/rest/v1/cana_jobs?id=eq.' + encodeURIComponent(canaJobId) + '&select=id,client_email,client_name,tender_id&limit=1', { headers: svcHeaders() });
    var jobs = await jRes.json();
    var job = Array.isArray(jobs) && jobs[0];
    if (!job || String(job.client_email || '').toLowerCase() !== String(email).toLowerCase()) {
      return { statusCode: 403, headers: cors, body: JSON.stringify({ error: 'That tender is not on your account.' }) };
    }

    // Do not assign the same tender twice while a job is still open.
    var exRes = await fetch(SB_URL + '/rest/v1/itx_jobs?cana_job_id=eq.' + encodeURIComponent(canaJobId) + '&status=neq.closed&select=id,status&limit=1', { headers: svcHeaders() });
    var existing = await exRes.json();
    if (Array.isArray(existing) && existing[0]) {
      return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true, already: true, status: existing[0].status }) };
    }

    var row = {
      cana_job_id: canaJobId,
      tender_id: tenderId || job.tender_id || null,
      tender_title: tenderTitle || null,
      client_email: email,
      client_name: job.client_name || null,
      status: 'new',
      authorised_at: now,
      created_at: now,
      updated_at: now
    };

    var ins = await fetch(SB_URL + '/rest/v1/itx_jobs', {
      method: 'POST',
      headers: Object.assign({ Prefer: 'return=minimal' }, svcHeaders()),
      body: JSON.stringify(row)
    });
    if (!ins.ok) {
      var t = await ins.text();
      return { statusCode: 500, headers: cors, body: JSON.stringify({ error: 'Could not assign to ITX. ' + t.substring(0, 160) }) };
    }

    return { statusCode: 200, headers: cors, body: JSON.stringify({ ok: true, status: 'new' }) };
  } catch (err) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
  }
};
