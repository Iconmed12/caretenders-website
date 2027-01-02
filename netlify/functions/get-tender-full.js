const { requireMember } = require('./_require-member');
const {publicStages,stageDeadline,finished}=require('./_tender-stages');
const { portalInfo } = require('./_draft-delivery');
const { checkAdmin } = require('./_admin-auth');
// Returns ONE complete tender row, heavy fields included.
// List endpoints (get-tenders) ship light rows; this is the detail fetch
// used when the admin selects a tender to manage or a client opens one.

const { createClient } = require('@supabase/supabase-js');

exports.handler = async (event) => {
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };

  const admin=await checkAdmin(event); const privileged=admin.authenticated && admin.role!=='writer';
  if(!privileged){const gate=await requireMember(event,cors);if(gate.denied)return gate.denied;}
  try {
    const id = event.queryStringParameters && event.queryStringParameters.id;
    if (!id) return { statusCode: 400, headers: cors, body: JSON.stringify({ error: 'Missing id' }) };

    const supabase = createClient('https://igpjfpncfuawikoyzfcd.supabase.co', (process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_ANON_KEY));
    const cols=privileged?'*':'id,status,title,org,category,region,value,duration,deadline,description,eligibility,pricing,lots,submission_portal,link,source_url,tender_stages';
    let query=supabase.from('tenders').select(cols).eq('id',id);
    if(!privileged)query=query.in('status',['live','open','closing','urgent']);
    const {data,error}=await query.single();
    if (error) return { statusCode: 500, headers: cors, body: JSON.stringify({ error: error.message }) };

    if (!privileged&&(finished(data)||data.tender_stages!=null&&data.status!=='live')) return {statusCode:404,headers:cors,body:JSON.stringify({error:'Tender is closed'})};
    return { statusCode: 200, headers: cors, body: JSON.stringify(privileged ? data : {...data, deadline:stageDeadline(data),tender_stages:publicStages(data),submission_portal: portalInfo(data)}) };
  } catch (err) {
    return { statusCode: 500, headers: cors, body: JSON.stringify({ error: err.message }) };
  }
};

