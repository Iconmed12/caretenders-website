'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createHandler}=require('../netlify/functions/portal-assist-connections');
const actor='11111111-1111-4111-8111-111111111111';
const env={PORTAL_ASSIST_CONNECTIONS_ENABLED:'true',SUPABASE_SERVICE_KEY:'test-key'};
const get={httpMethod:'GET'};
const post=(action,extra={})=>({httpMethod:'POST',body:JSON.stringify({action,portal:'procontract',...extra})});
const data=r=>JSON.parse(r.body);
function setup(opts={}){
  let status='not_connected';const calls=[];
  const handler=createHandler({requireMember:async()=>({user:{id:actor},denied:null}),checkRate:async()=>true,env,
    fetchImpl:async(url,o)=>{
      calls.push({url,body:JSON.parse(o.body)});
      assert.ok(url.endsWith('/rpc/portal_assist_member_connection_state'));
      assert.equal(o.headers.Authorization,'Bearer test-key');
      assert.equal(JSON.parse(o.body).p_user_id,actor);
      if(JSON.parse(o.body).p_action==='request')status='setup_requested';
      if(JSON.parse(o.body).p_action==='cancel')status='not_connected';
      return {ok:true,json:async()=>({eligible:true,status,ignored:'not exposed'})};
    },...opts});
  return {handler,calls};
}
test('member check runs before database or disabled feature response',async()=>{
  const {handler,calls}=setup({requireMember:async()=>({denied:{statusCode:401,body:'{}'}})});
  assert.equal((await handler(get)).statusCode,401);assert.equal(calls.length,0);
});
test('feature disabled by default; no database traffic',async()=>{
  const {handler,calls}=setup({env:{}});assert.deepEqual(data(await handler(get)),{eligible:false});assert.equal(calls.length,0);
});
test('request status and cancellation are scoped to authenticated user',async()=>{
  const {handler,calls}=setup();
  assert.equal(data(await handler(get)).status,'not_connected');
  assert.equal(data(await handler(post('request'))).status,'setup_requested');
  assert.equal(data(await handler(get)).status,'setup_requested');
  assert.deepEqual(data(await handler(post('cancel'))),{eligible:true,portal:'procontract',status:'not_connected'});
  assert.equal(calls.length,4);
  assert.ok(calls.every(c=>Object.keys(c.body).sort().join(',')==='p_action,p_user_id'));
});
test('reject supplied user, org or credentials and unsupported portal',async()=>{
  const {handler,calls}=setup();
  for(const b of [post('request',{userId:'other'}),post('request',{password:'test'}),post('request',{portal:'intend'}),post('connect'),post('request',{orgId:'test'})])assert.equal((await handler(b)).statusCode,400);
  assert.equal(calls.length,0);
});
test('unavailable or rejected database fails closed',async()=>{
  const {handler}=setup({fetchImpl:async()=>({ok:true,json:async()=>({eligible:false})})});
  assert.deepEqual(data(await handler(get)),{eligible:false});assert.equal((await handler(post('request'))).statusCode,403);
  const broken=setup({fetchImpl:async()=>({ok:false})});assert.equal((await broken.handler(get)).statusCode,503);
});
test('never report connected even if unexpected backend state',async()=>{
  const {handler}=setup({fetchImpl:async()=>({ok:true,json:async()=>({eligible:true,status:'connected'})})});
  assert.equal((await handler(get)).statusCode,503);
});
test('mutation throttled, service key required and no auth cache',async()=>{
  const {handler,calls}=setup({checkRate:async()=>false});
  assert.equal((await handler(post('request'))).statusCode,429);assert.equal(calls.length,0);
  const missing=setup({env:{PORTAL_ASSIST_CONNECTIONS_ENABLED:'true'}});
  assert.equal((await missing.handler(get)).statusCode,503);
  assert.equal((await setup().handler(get)).headers['Cache-Control'],'no-store, private');
});
