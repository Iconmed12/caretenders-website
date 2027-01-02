'use strict';
const {secretKey,sign,owner}=require('./auth');
// Server-side only. Pass the identity resolved from Cana's validated membership
// and organisation authorization, never a user-supplied identity. Recheck active
// access on EVERY action before calling this client.
function workerClient({baseUrl,key,fetchImpl=fetch}){
 const base=new URL(baseUrl);
 if(base.protocol!=='https:'||base.username||base.password||base.pathname!=='/'||base.search||base.hash)throw Error('HTTPS worker origin required');
 const signingKey=secretKey(key);
 return async(action,actor,sessionId,event,rememberSession)=>{
  if(!['ready','sessions','status','frame','input','disconnect','resume'].includes(action))throw Error('Invalid worker action');
  const path='/'+action;
  const data=Buffer.from(JSON.stringify({...owner(actor),...(sessionId?{sessionId}:{}),...(event?{event}:{}),...(rememberSession===true?{rememberSession:true}:{})}));
  const res=await fetchImpl(new URL(path,base),{method:'POST',redirect:'error',headers:{'content-type':'application/json',...sign(signingKey,'POST',path,data)},body:data,signal:AbortSignal.timeout(30_000)});
  return {status:res.status,body:await res.json()};
 };
}
module.exports={workerClient};
