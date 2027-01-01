'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createHandler}=require('../netlify/functions/portal-assist-browser');
const userId='00000000-0000-4000-8000-000000000001',orgId='00000000-0000-4000-8000-000000000002';
function make({member=true,enabled=true,rows=[{org_id:orgId,valid_until:'2099-01-01'}],rate=true,workerResponse={status:201,body:{status:'awaiting_login'}}}={}){
 let queries=0,calls=[];
 const env={PORTAL_ASSIST_BROWSER_ENABLED:String(enabled),SUPABASE_SERVICE_KEY:'test',CANA_BROWSER_URL:'https://worker.example',CANA_BROWSER_SIGNING_KEY:'a'.repeat(64)};
 const handler=createHandler({env,requireMember:async()=>({denied:member?null:{statusCode:403},user:{id:userId}}),checkRate:async()=>rate,fetchImpl:async(url)=>{queries++;assert.equal(url.searchParams.get('user_id'),'eq.'+userId);return {ok:true,json:async()=>rows};},makeClient:()=>async(...args)=>{calls.push(args);return workerResponse;}});
 return {handler,calls,queries:()=>queries};
}
const event=(data)=>({httpMethod:'POST',body:JSON.stringify({action:'sessions',portal:'procontract',...data})});
test('membership, flag, throttle and entitlement checks stop before worker',async()=>{
 for(const opts of [{member:false},{enabled:false},{rate:false},{rows:[]},{rows:[{org_id:orgId,valid_until:'2020-01-01'}]},{rows:[{org_id:orgId,valid_until:'2099-01-01'},{org_id:userId,valid_until:'2099-01-01'}]}]){
  const t=make(opts);assert.notEqual((await t.handler(event())).statusCode,201);assert.equal(t.calls.length,0);
 }
});
test('gateway cannot accept client account identity or arbitrary portal',async()=>{
 const t=make();for(const data of [{userId},{orgId},{portal:'other'},{action:'navigate'},{event:{type:'text',text:'secret'}}])assert.equal((await t.handler(event(data))).statusCode,400);
 assert.equal(t.queries(),0);
});
test('gateway binds actual verified membership to worker, no supplied identity',async()=>{
 const t=make();assert.equal((await t.handler(event())).statusCode,201);assert.deepEqual(t.calls[0],['sessions',{userId,orgId},undefined,undefined]);
});
test('readiness has the same entitlement gate and refuses a session supplied by the caller',async()=>{
 const t=make();assert.equal((await t.handler(event({action:'ready'}))).statusCode,201);
 assert.deepEqual(t.calls[0],['ready',{userId,orgId},undefined,undefined]);
 assert.equal((await t.handler(event({action:'ready',sessionId:userId}))).statusCode,400);
 const denied=make({rows:[]});assert.equal((await denied.handler(event({action:'ready'}))).statusCode,403);assert.equal(denied.calls.length,0);
});

test('disabled production permits signed readiness verification but never a login session',async()=>{
 const t=make({enabled:false,workerResponse:{status:200,body:{available:false,session:null}}});
 assert.deepEqual(JSON.parse((await t.handler(event({action:'ready'}))).body),{available:false,workerVerified:true});
 assert.equal((await t.handler(event())).statusCode,503);
 assert.equal(t.calls.length,1);
 const unexpected=make({enabled:false,workerResponse:{status:200,body:{available:true,session:null}}});
 assert.equal((await unexpected.handler(event({action:'ready'}))).statusCode,503);
});
