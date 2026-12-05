// ITX board (staff side): tenders members have assigned to ITX managed
// procurement, to be worked through to submission. Writers and any admin can see
// it (requireDelivery). Data read from itx_jobs. Mirrors admin-delivery-list.

const { requireDelivery } = require('./_admin-auth');

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';
const SELECT = 'id,cana_job_id,tender_id,tender_title,client_email,client_name,status,assigned_to,assigned_at,submitted_at,outcome,authorised_at,created_at,updated_at';
const OPEN = ['new', 'in_progress', 'awaiting_info', 'qa', 'awaiting_client'];

function svcKey() { return process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY; }

exports.handler = async (event) => {
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, OPTIONS'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };

  const denied = await requireDelivery(event, 'admin-itx-list', cors);
  if (denied) return denied;

  try {
    var key = svcKey();
    var res = await fetch(SB_URL + '/rest/v1/itx_jobs?select=' + SELECT + '&order=created_at.desc&limit=500', {
      headers: { apikey: key, Authorization: 'Bearer ' + key }
    });
    var jobs = await res.json();
    if (!Array.isArray(jobs)) jobs = [];

    var counts = { new: 0, in_progress: 0, awaiting_info: 0, qa: 0, awaiting_client: 0, submitted: 0, open: 0 };
    var byWriter = {};
    jobs.forEach(function (j) {
      var st = j.status || 'new';
      if (counts[st] != null) counts[st] += 1;
      if (OPEN.indexOf(st) !== -1) counts.open += 1;
      if (j.assigned_to && OPEN.indexOf(st) !== -1 && st !== 'new') {
        byWriter[j.assigned_to] = (byWriter[j.assigned_to] || 0) + 1;
      }
    });

    var me = (event._adminIdentity && event._adminIdentity.email) || '';
    return { statusCode: 200, headers: cors, body: JSON.stringify({ jobs: jobs, counts: counts, byWriter: byWriter, me: me }) };
  } catch (err) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
  }
};
