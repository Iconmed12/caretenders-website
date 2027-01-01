'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createHandler}=require('../netlify/functions/portal-assist-browser');
const userId='00000000-0000-4000-8000-000000000001',orgId='00000000-0000-4000-8000-000000000002',email='test@example.test';
function make({member=true,enabled=true,via='direct',owner=orgId,rate=true,workerResponse={status:201,body:{status:'awaiting_login'}}}={}){
 let calls=[],lookups=0;
 const env={PORTAL_ASSIST_BROWSER_ENABLED:String(enabled),CANA_BROWSER_URL:'https://worker.example',CANA_BROWSER_SIGNING_KEY:'a'.repeat(64)};
 const handler=createHandler({env,requireMember:async()=>({denied:member?null:{statusCode:403},user:{id:userId,email},mem:{member,via}}),checkRate:async()=>rate,enterpriseSeatOwner:async(e,id)=>{lookups++;assert.equal(e,email);assert.equal(id,userId);return owner?{owner_user_id:owner}:null;},makeClient:()=>async(...args)=>{calls.push(args);return workerResponse;}});
 return {handler,calls,lookups:()=>lookups};
}
const event=(data)=>({httpMethod:'POST',body:JSON.stringify({action:'sessions',portal:'procontract',...(data?.action&&data.action!=='sessions'?{}:{confirmOwnAccount:true}),...data})});
test('membership, disabled flag, rate limit and invalid membership scope stop before worker',async()=>{
 for(const opts of [{member:false},{enabled:false},{rate:false},{via:'enterprise',owner:null},{via:'unknown'}]){
  const t=make(opts);assert.notEqual((await t.handler(event())).statusCode,201);assert.equal(t.calls.length,0);
 }
});
test('gateway cannot accept client account identity or arbitrary portal',async()=>{
 const t=make();for(const data of [{userId},{orgId},{portal:'other'},{action:'navigate'},{event:{type:'text',text:'secret'}}])assert.equal((await t.handler(event(data))).statusCode,400);
 assert.equal(t.calls.length,0);
});
test('every verified direct member can access the worker without a separate entitlement',async()=>{
 const t=make();assert.equal((await t.handler(event())).statusCode,201);assert.deepEqual(t.calls[0],['sessions',{userId,orgId:userId},undefined,undefined]);assert.equal(t.lookups(),0);
});
test('enterprise member uses verified owner organisation scope, not client input',async()=>{
 const t=make({via:'enterprise'});assert.equal((await t.handler(event())).statusCode,201);assert.deepEqual(t.calls[0],['sessions',{userId,orgId},undefined,undefined]);assert.equal(t.lookups(),1);
});
test('disabled worker readiness accessible to any active member; no login is enabled',async()=>{
 const t=make({enabled:false,workerResponse:{status:200,body:{available:false,session:null}}});
 assert.deepEqual(JSON.parse((await t.handler(event({action:'ready'}))).body),{available:false,workerVerified:true});
 assert.equal((await t.handler(event())).statusCode,503);
 assert.equal(t.calls.length,1);
 const unexpected=make({enabled:false,workerResponse:{status:200,body:{available:true,session:null}}});
 assert.equal((await unexpected.handler(event({action:'ready'}))).statusCode,503);
});

test('user controlled login requires explicit own-account acknowledgement',async()=>{
 const t=make();
 assert.equal((await t.handler(event({confirmOwnAccount:false}))).statusCode,400);
 assert.equal(t.calls.length,0);
 assert.equal((await t.handler(event())).statusCode,201);
});
