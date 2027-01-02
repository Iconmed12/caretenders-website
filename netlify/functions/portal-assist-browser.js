'use strict';
// Netlify gateway, intentionally disabled until an authorised private browser
// host has been provisioned and its real login flow has passed verification.
const {workerClient}=require('../../portal-assist/browser-service/client');
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const headers={'Content-Type':'application/json','Cache-Control':'no-store, private','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const response=(statusCode,value)=>({statusCode,headers,body:JSON.stringify(value)});
// Portal sessions are strictly private to the verified member. An enterprise
// seat uses the verified shared company owner as its organisation scope;
// individual memberships use the authenticated user's ID as their scope.
async function resolveOrg(gate,enterpriseSeatOwner){
 if(gate.mem?.member!==true)return null;
 if(gate.mem.via==='direct')return gate.user.id;
 if(gate.mem.via!=='enterprise')return null;
 const owner=await enterpriseSeatOwner(gate.user.email,gate.user.id);
 return UUID.test(owner?.owner_user_id||'')?owner.owner_user_id:null;
}
function createHandler({requireMember,checkRate,enterpriseSeatOwner,fetchImpl=fetch,env=process.env,makeClient=workerClient}){
 return async event=>{
  try{
   if(event.httpMethod!=='POST')return response(405,{error:'Method not allowed'});
   const gate=await requireMember(event,headers);
   if(gate.denied)return gate.denied;
   if(!UUID.test(gate.user?.id||''))return response(403,{error:'Access denied'});
   const enabled=env.PORTAL_ASSIST_BROWSER_ENABLED==='true';
   if(!env.CANA_BROWSER_SIGNING_KEY||!env.CANA_BROWSER_URL)return response(503,{error:'Portal browser unavailable'});
   if(event.isBase64Encoded||typeof event.body!=='string'||event.body.length>4096)return response(400,{error:'Invalid request'});
   let data;try{data=JSON.parse(event.body);}catch{return response(400,{error:'Invalid request'});}
   if(!data||Object.keys(data).some(k=>!['action','portal','sessionId','event','confirmOwnAccount','rememberSession'].includes(k))||data.portal!=='procontract'||!['ready','sessions','status','frame','input','disconnect','resume'].includes(data.action))return response(400,{error:'Invalid request'});
   if(data.action==='sessions' ? data.confirmOwnAccount!==true : data.confirmOwnAccount!==undefined)return response(400,{error:'Account authorisation confirmation required'});
   if(data.rememberSession!==undefined&&(data.action!=='sessions'||data.rememberSession!==true))return response(400,{error:'Invalid retention request'});
   if(!enabled&&data.action!=='ready')return response(503,{error:'Portal browser unavailable'});
   if(['ready','sessions'].includes(data.action)?(data.sessionId!=null||data.event!=null):!UUID.test(data.sessionId||''))return response(400,{error:'Invalid session'});
   if(data.action==='input'){
    if(!data.event||typeof data.event!=='object'||Object.keys(data.event).some(k=>!['frameId','type','x','y','text','key','delta','username','password'].includes(k)))return response(400,{error:'Invalid input'});
    if(data.event.type==='login'&&(Object.keys(data.event).some(k=>!['type','frameId','username','password'].includes(k))||typeof data.event.username!=='string'||!data.event.username.trim()||data.event.username.length>320||typeof data.event.password!=='string'||!data.event.password||data.event.password.length>1024))return response(400,{error:'Invalid login fields'});
   }else if(data.event!=null)return response(400,{error:'Invalid request'});
   if(!await checkRate(event,'portal-browser-'+data.action,['ready','sessions','resume'].includes(data.action)?4:data.event?.type==='login'?8:120,60,true))return response(429,{error:'Please wait and try again'});
   const orgId=await resolveOrg(gate,enterpriseSeatOwner);
   if(!orgId)return response(403,{error:'Membership scope unavailable'});
   const worker=makeClient({baseUrl:env.CANA_BROWSER_URL,key:env.CANA_BROWSER_SIGNING_KEY,fetchImpl});
   const result=await worker(data.action,{userId:gate.user.id,orgId},data.sessionId,data.event,...(data.rememberSession===true?[true]:[]));
   if(data.action==='ready'&&!enabled){
    if(result.status!==200||result.body?.available!==false||result.body?.session!==null)return response(503,{error:'Portal browser unavailable'});
    return response(200,{available:false,workerVerified:true});
   }
   if(![200,201,400,401,404,409,413,429,503].includes(result.status))return response(503,{error:'Portal browser unavailable'});
   return response(result.status===401?503:result.status,result.status===401?{error:'Portal browser unavailable'}:result.body);
  }catch{return response(503,{error:'Portal browser unavailable'});}
 };
}
exports.createHandler=createHandler;
exports.handler=async event=>createHandler({requireMember:require('./_require-member').requireMember,checkRate:require('./_rate-limit').checkRate,enterpriseSeatOwner:require('./_membership').enterpriseSeatOwner})(event);

