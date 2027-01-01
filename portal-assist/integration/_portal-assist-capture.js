'use strict';
// This hook is inactive on ordinary Cana generation and requires a separately
// provisioned, current server-only grant for the exact generation job.
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BYTES = 2 * 1024 * 1024;
function prepareDrafts(responses) {
  if (!Array.isArray(responses) || responses.length > 250) throw Error('Invalid generated response set');
  const drafts = responses.map((r,i)=>{
    if(typeof r.question!=='string'||typeof r.answer!=='string'||r.question.length>20000||r.answer.length>100000) throw Error('Invalid generated response');
    return {index:i,question:r.question,answer:r.answer,
      incomplete:!r.answer.trim()||/Response unavailable|\[(?:INSERT|CONFIRM|VERIFY|PLACEHOLDER)(?:\s|:|\])/i.test(r.answer),
      state:'unverified_draft'};
  });
  if(Buffer.byteLength(JSON.stringify(drafts))>MAX_BYTES)throw Error('Generated response set exceeds limit');
  return drafts;
}
async function capturePortalAssist({jobId, responses, dbUrl, serviceKey, enabled, fetchImpl=fetch}) {
  if(enabled!==true)return false;
  if(!serviceKey||!uuid.test(jobId))throw Error('Portal Assist capture configuration invalid');
  // The RPC checks the existing job and grant; no user-submitted company,
  // organisation, question mapping, or entitlement can authorise the capture.
  const res=await fetchImpl(dbUrl+'/rest/v1/rpc/portal_assist_capture_generation',{
    method:'POST',
    headers:{apikey:serviceKey,Authorization:'Bearer '+serviceKey,'Content-Type':'application/json'},
    body:JSON.stringify({p_job_id:jobId,p_drafts:prepareDrafts(responses)}),
    signal:AbortSignal.timeout(8000)
  });
  if(!res.ok)throw Error('Portal Assist capture unavailable');
  return (await res.json())===true;
}
module.exports={capturePortalAssist,prepareDrafts};
