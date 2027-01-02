// Returns the signed-in customer's own bid history. The email is taken from the
// verified Supabase token, NOT from the request body, so a caller can only ever
// see their own history (previously any email could be queried without auth).

const { requireMember } = require('./_require-member');

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';

exports.handler = async (event) => {
  const cors = { 'Content-Type':'application/json','Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'POST, OPTIONS' };
  if (event.httpMethod === 'OPTIONS') return { statusCode:200, headers:cors, body:'' };

  try {
    var gate = await requireMember(event, cors);
    if (gate.denied) return gate.denied;
    var user = gate.user;

    const sbKey = (process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY);
    const email = user.email;

    var res = await fetch(
      SB_URL + '/rest/v1/cana_jobs?client_email=ilike.' + encodeURIComponent(email) +
      '&select=id,tender_id,client_name,status,created_at,completed_at,request_payload&order=created_at.desc&limit=20',
      { headers: { apikey:sbKey, Authorization:'Bearer '+sbKey } }
    );
    var jobs = await res.json();
    if (!Array.isArray(jobs)) jobs = [];

    // Enrich with tender titles
    var tenderIds = [...new Set(jobs.map(function(j){ return j.tender_id; }).filter(Boolean))];
    var tenders = {};
    if (tenderIds.length) {
      var tRes = await fetch(
        SB_URL + '/rest/v1/tenders?id=in.(' + tenderIds.join(',') + ')&select=id,title,org,deadline',
        { headers: { apikey:sbKey, Authorization:'Bearer '+sbKey } }
      );
      var tData = await tRes.json();
      (tData||[]).forEach(function(t){ tenders[t.id] = t; });
    }

    // Attach any ITX managed-procurement status, so the dashboard can show
    // "assign to ITX" or the current ITX stage per tender.
    var itxByJob = {};
    try {
      var iRes = await fetch(
        SB_URL + '/rest/v1/itx_jobs?client_email=ilike.' + encodeURIComponent(email) + '&select=cana_job_id,status&order=created_at.desc',
        { headers: { apikey:sbKey, Authorization:'Bearer '+sbKey } }
      );
      var iData = await iRes.json();
      (Array.isArray(iData) ? iData : []).forEach(function(r){ if (r && r.cana_job_id && !itxByJob[r.cana_job_id]) itxByJob[r.cana_job_id] = r.status; });
    } catch(e) { /* itx_jobs table may not exist yet; ignore */ }

    var history = jobs.map(function(j) {
      var t = tenders[j.tender_id] || {};
      return {
        id: j.id,
        tender_id: j.tender_id,
        tender_title: (t.title || 'Tender')+(j.request_payload?.stageLabel?' | '+j.request_payload.stageLabel:'')+(j.request_payload?.lotName?' | '+j.request_payload.lotName:''),
        stage_id:j.request_payload?.stageId||null,
        lot_ref:j.request_payload?.lotRef||null,
        org: t.org || '',
        deadline: t.deadline || '',
        client_name: j.client_name,
        status: j.status,
        itx_status: itxByJob[j.id] || null,
        created_at: j.created_at,
        completed_at: j.completed_at
      };
    });

    return { statusCode:200, headers:cors, body: JSON.stringify(history) };
  } catch(e) {
    return { statusCode:500, headers:cors, body: JSON.stringify({ error:e.message }) };
  }
};

