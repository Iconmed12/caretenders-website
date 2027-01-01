'use strict';
const SB_URL='https://igpjfpncfuawikoyzfcd.supabase.co';
const headers={'Content-Type':'application/json','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff'};
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
function response(statusCode,body){return {statusCode,headers,body:JSON.stringify(body)};}
function createHandler({requireMember,checkRate,fetchImpl=fetch,env=process.env}){
  return async event=>{
    if(!['GET','POST'].includes(event.httpMethod))return response(405,{error:'Method not allowed.'});
    try{
      const gate=await requireMember(event,headers);
      if(gate.denied)return gate.denied;
      if(!UUID.test(gate.user?.id||''))return response(403,{error:'Access denied.'});
      if(env.PORTAL_ASSIST_CONNECTIONS_ENABLED!=='true')return response(200,{eligible:false});
      if(!env.SUPABASE_SERVICE_KEY)return response(503,{error:'Portal Assist is unavailable.'});
      let action='status';
      if(event.httpMethod==='POST'){
        if(typeof event.body!=='string'||event.body.length>500)return response(400,{error:'Invalid request.'});
        let data;
        try{data=JSON.parse(event.body);}catch{return response(400,{error:'Invalid request.'});}
        if(!data||Object.keys(data).some(k=>!['action','portal'].includes(k))||data.portal!=='procontract'||!['request','cancel'].includes(data.action))return response(400,{error:'Invalid request.'});
        action=data.action;
        if(!await checkRate(event,'portal-assist-connections',12,60,true))return response(429,{error:'Please try again in a moment.'});
      }
      // User and organisation authority come from the membership gate and RPC,
      // not a supplied email, user ID or organisation ID.
      const key=env.SUPABASE_SERVICE_KEY;
      const res=await fetchImpl(SB_URL+'/rest/v1/rpc/portal_assist_connection_state',{
        method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},
        body:JSON.stringify({p_user_id:gate.user.id,p_action:action}),signal:AbortSignal.timeout(8000)
      });
      if(!res.ok)return response(503,{error:'Portal Assist is unavailable.'});
      const value=await res.json();
      if(!value||typeof value.eligible!=='boolean')return response(503,{error:'Portal Assist is unavailable.'});
      if(!value.eligible)return response(action==='status'?200:403,{eligible:false});
      // No true connection state can be emitted until an approved connection
      // implementation exists. No login details or session secrets are collected.
      if(!['not_connected','setup_requested'].includes(value.status))return response(503,{error:'Portal Assist is unavailable.'});
      return response(200,{eligible:true,portal:'procontract',status:value.status});
    }catch{return response(503,{error:'Portal Assist is unavailable.'});}
  };
}
exports.createHandler=createHandler;
exports.handler=async event=>createHandler({
  requireMember:require('./_require-member').requireMember,
  checkRate:require('./_rate-limit').checkRate
})(event);
