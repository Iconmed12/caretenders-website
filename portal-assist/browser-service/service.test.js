'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {randomBytes}=require('node:crypto');
const {createService}=require('./server');
const {secretKey,sign}=require('./auth');
const {providerConfig,allowedURL,classifyPage}=require('./chromium');
const A={userId:'00000000-0000-4000-8000-000000000001',orgId:'00000000-0000-4000-8000-000000000010'};
const B={userId:'00000000-0000-4000-8000-000000000002',orgId:A.orgId};
const C={userId:A.userId,orgId:'00000000-0000-4000-8000-000000000020'};
async function setup(limits={}){
 const key=randomBytes(32),browsers=[];let now=1800000000000;
 const launch=async(cookies=[])=>{
  let state=cookies.length?'authenticated':'login',closed=false;
  const browser={get closed(){return closed;},async state(){if(closed)throw Error('Closed');return state;},async screenshot(){return Buffer.from('fixture-frame');},
   async input(e){if((e.type==='key'&&e.key==='Enter')||e.type==='login')state='authenticated';},async close(){closed=true;},async cookies(){return [{name:'session',value:'fixture-token',domain:'procontract.due-north.com',path:'/',expires:-1,httpOnly:true,secure:true,sameSite:'Lax'}];},expire(){state='login';},unexpected(){state='unknown';},pending(){state='verification_pending';},verified(){state='authenticated';}};
  browsers.push(browser);return browser;
 };
 const service=createService({key,launch,clock:()=>now,...limits});
 await new Promise(r=>service.server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+service.server.address().port;
 const make=(path,data)=>{const body=Buffer.from(JSON.stringify(data));return {body,headers:{'content-type':'application/json',...sign(key,'POST',path,body,now)}};};
 const raw=async(path,request)=>{const r=await fetch(base+path,{method:'POST',...request});return {status:r.status,value:await r.json()};};
 const post=(path,data)=>raw(path,make(path,data));
 return {post,raw,make,browsers,service,advance:ms=>now+=ms,close:()=>service.close()};
}
test('only signed backend requests are accepted; tampering and replay rejected',async()=>{
 const t=await setup();try{
  let req=t.make('/sessions',A);assert.equal((await t.raw('/sessions',{...req,body:JSON.stringify(B)})).status,401);
  assert.equal((await t.raw('/sessions',{...req,headers:{'content-type':'application/json'}})).status,401);
  assert.equal((await t.raw('/sessions',req)).status,201);assert.equal((await t.raw('/sessions',req)).status,401);
  req=t.make('/status',A);t.advance(31_000);assert.equal((await t.raw('/status',req)).status,401);
 }finally{await t.close();}
});
test('isolate members and organisations, one browser each, enforce capacity',async()=>{
 const t=await setup({capacity:2});try{
  const a=(await t.post('/sessions',A)).value;
  assert.equal(a.status,'awaiting_login');assert.ok(!a.image);
  assert.equal((await t.post('/sessions',A)).status,409);
  assert.equal((await t.post('/sessions',C)).status,409);
  const b=(await t.post('/sessions',B)).value;assert.notEqual(a.sessionId,b.sessionId);
  for(const actor of [B,C])for(const op of ['status','frame','disconnect'])assert.equal((await t.post('/'+op,{...actor,sessionId:a.sessionId})).status,404);
  assert.equal((await t.post('/sessions',{...B,userId:'00000000-0000-4000-8000-000000000003'})).status,503);
  assert.equal(t.browsers.length,2);
 }finally{await t.close();}
});
test('login frame and bounded input; connected status only after authenticated marker; no controls after login',async()=>{
 const t=await setup();try{
  const {sessionId}=(await t.post('/sessions',A)).value,data={...A,sessionId};
  let f=(await t.post('/frame',data)).value;assert.equal(Buffer.from(f.image,'base64').toString(),'fixture-frame');
  const input=event=>t.post('/input',{...data,event:{frameId:f.frameId,...event}});
  assert.equal((await input({type:'click',x:1024,y:20})).status,400);
  assert.equal((await input({type:'key',key:'Control+L'})).status,400);
  assert.equal((await input({type:'text',text:'x\n'})).status,400);
  assert.equal((await input({type:'navigate',url:'https://other.test'})).status,400);
  assert.equal((await input({type:'text',text:'fixture only'})).status,200);
  assert.equal((await input({type:'key',key:'Enter'})).status,409);
  f=(await t.post('/frame',data)).value;
  assert.equal((await input({type:'key',key:'Enter'})).value.status,'connected');
  const state=(await t.post('/frame',data)).value;assert.equal(state.status,'connected');assert.ok(!state.image);
  assert.equal((await input({type:'key',key:'Enter'})).status,409);
  t.browsers[0].expire();assert.equal((await t.post('/status',data)).value.status,'awaiting_login');
  assert.equal((await t.post('/disconnect',data)).value.status,'disconnected');assert.ok(t.browsers[0].closed);
  assert.equal((await t.post('/status',data)).status,404);
 }finally{await t.close();}
});
test('expiry, unrecognised page and shutdown discard sessions and close browsers',async()=>{
 const t=await setup({loginMs:100,idleMs:300,lifeMs:1000});try{
  const x=(await t.post('/sessions',A)).value;t.advance(101);
  assert.equal((await t.post('/status',{...A,sessionId:x.sessionId})).status,404);assert.ok(t.browsers[0].closed);
  const y=(await t.post('/sessions',A)).value;t.browsers[1].unexpected();
  assert.equal((await t.post('/frame',{...A,sessionId:y.sessionId})).status,503);assert.ok(t.browsers[1].closed);
  await t.post('/sessions',A);await t.service.sessions.close();assert.ok(t.browsers[2].closed);
 }finally{await t.close();}
});
test('provider and key fail closed; only exact HTTPS provider origin allowed',()=>{
 assert.throws(()=>secretKey('weak'));assert.throws(()=>providerConfig({}));assert.throws(()=>providerConfig({PORTAL_ASSIST_PROVIDER_AUTHORISED:'true'}));
 assert.throws(()=>providerConfig({PORTAL_ASSIST_USER_LOGIN_ENABLED:'true',PROCONTRACT_LOGIN_PATHS:'/Login,/SupplierPostLoginHome'}));
 const cfg=providerConfig({PORTAL_ASSIST_USER_LOGIN_ENABLED:'true'});
 assert.equal(cfg.start,'https://procontract.due-north.com/Login');
 for(const x of ['https://procontract.due-north.com.evil.test/Login','http://procontract.due-north.com/Login','https://procontract.due-north.com@evil.test/','file:///etc/passwd','https://user@procontract.due-north.com/Login','https://127.0.0.1/'])assert.equal(allowedURL(x,cfg.origin),false);
 assert.equal(allowedURL(cfg.start,cfg.origin),true);
});

test('observed supplier home requires the exact portal origin, path and both unique visible labels',async()=>{
 const cfg=providerConfig({PORTAL_ASSIST_USER_LOGIN_ENABLED:'true'});
 let url='https://procontract.due-north.com/SupplierPostLoginHome?initialLogin=True';
 let labels={'Vendor profile':{count:1,visible:true},Workgroups:{count:1,visible:true}};
 const page={url:()=>url,getByText:(label,opts)=>{
  assert.equal(opts.exact,true);
  return {count:async()=>labels[label]?.count||0,isVisible:async()=>labels[label]?.visible||false};
 }};
 assert.equal(await classifyPage(page,cfg),'authenticated');
 labels.Workgroups.visible=false;
 assert.equal(await classifyPage(page,cfg),'verification_pending');
 labels.Workgroups.visible=true;labels.Workgroups.count=2;
 assert.equal(await classifyPage(page,cfg),'verification_pending');
 labels.Workgroups.count=1;delete labels['Vendor profile'];
 assert.equal(await classifyPage(page,cfg),'verification_pending');
 labels['Vendor profile']={count:1,visible:true};
 labels.Workgroups.visible=false;labels['Company details summary']={count:1,visible:true};
 assert.equal(await classifyPage(page,cfg),'authenticated');
 labels.Workgroups.visible=true;delete labels['Company details summary'];
 url='https://procontract.due-north.com/SupplierPostLoginHomeOther';
 assert.equal(await classifyPage(page,cfg),'unknown');
 url='https://procontract.due-north.com.evil.test/SupplierPostLoginHome';
 assert.equal(await classifyPage(page,cfg),'unknown');
 url='https://procontract.due-north.com/Login';
 assert.equal(await classifyPage(page,cfg),'login');
});

test('signed readiness returns only the calling member and organisation session',async()=>{
 const t=await setup();try{
  assert.equal((await t.raw('/ready',{body:JSON.stringify(A),headers:{'content-type':'application/json'}})).status,401);
  assert.deepEqual((await t.post('/ready',A)).value,{available:true,session:null});
  const {sessionId}=(await t.post('/sessions',A)).value;
  assert.equal((await t.post('/ready',A)).value.session.sessionId,sessionId);
  assert.equal((await t.post('/ready',B)).value.session,null);
  assert.equal((await t.post('/ready',C)).value.session,null);
  assert.equal((await t.post('/ready',{...A,sessionId})).status,400);
 }finally{await t.close();}
});

test('installed but disabled worker is healthy and signed requests cannot create browser sessions',async()=>{
 const t=await setup({enabled:false});try{
  assert.deepEqual((await t.post('/ready',A)).value,{available:false,session:null});
  assert.equal((await t.post('/sessions',A)).status,503);
  assert.equal(t.browsers.length,0);
 }finally{await t.close();}
});

test('one explicit login action requires a current frame and never returns credentials',async()=>{
 const t=await setup();try{
  const {sessionId}=(await t.post('/sessions',A)).value;
  const {frameId}=(await t.post('/frame',{...A,sessionId})).value;
  const event={type:'login',frameId,username:'fixture-user',password:'fixture-secret'};
  assert.equal((await t.post('/input',{...B,sessionId,event})).status,404);
  assert.equal((await t.post('/input',{...A,sessionId,event:{...event,password:''}})).status,400);
  const signed=await t.post('/input',{...A,sessionId,event});
  assert.equal(signed.value.status,'connected');
  assert.doesNotMatch(JSON.stringify(signed.value),/fixture-secret|fixture-user/);
  assert.equal((await t.post('/input',{...A,sessionId,event})).status,409);
 }finally{await t.close();}
});

test('known supplier home awaiting markers preserves private session without exposing a frame or accepting input',async()=>{
 const t=await setup();try{
  const {sessionId}=(await t.post('/sessions',A)).value,data={...A,sessionId};
  const {frameId}=(await t.post('/frame',data)).value;
  t.browsers[0].pending();
  const pending=await t.post('/frame',data);
  assert.equal(pending.value.status,'verification_pending');assert.ok(!pending.value.image);assert.ok(!t.browsers[0].closed);
  assert.equal((await t.post('/input',{...data,event:{frameId,type:'key',key:'Enter'}})).status,409);
  assert.equal((await t.post('/status',{...B,sessionId})).status,404);
  t.browsers[0].verified();
  assert.equal((await t.post('/status',data)).value.status,'connected');
 }finally{await t.close();}
});

test('explicit opt-in persists encrypted cookies across idle and worker restart; scope and disconnect enforced',async()=>{
 const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
 const {ConnectionStore}=require('./connection-store');
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'cana-test-'));
 const key=randomBytes(32);
 let now=1800000000000;
 const store=new ConnectionStore({dir,key,clock:()=>now});
 let t=await setup({store,idleMs:100,lifeMs:1000});
 try{
  const ready=(await t.post('/ready',A)).value;assert.equal(ready.persistentSupported,true);
  const {sessionId}=(await t.post('/sessions',{...A,rememberSession:true})).value;
  const {frameId}=(await t.post('/frame',{...A,sessionId})).value;
  const r=await t.post('/input',{...A,sessionId,event:{frameId,type:'login',username:'fake',password:'fixture-password'}});
  assert.equal(r.value.persistent,true);assert.equal(r.value.status,'connected');
  const contents=await fs.readFile(store.file(A));assert.doesNotMatch(contents.toString(),/fixture-token|fixture-password/);
  assert.equal((await t.post('/ready',B)).value.session,null);
  assert.equal((await t.post('/resume',{...C,sessionId})).status,404);
  t.advance(200);now+=200;
  assert.equal((await t.post('/ready',A)).value.session.status,'saved');
  assert.ok(t.browsers[0].closed);
  await t.close();t=await setup({store});
  assert.equal((await t.post('/ready',A)).value.session.status,'saved');
  assert.equal((await t.post('/resume',{...A,sessionId})).value.status,'connected');
  assert.equal((await t.post('/disconnect',{...B,sessionId})).status,404);
  assert.equal((await t.post('/disconnect',{...A,sessionId})).value.status,'disconnected');
  assert.equal(await store.load(A),null);
 }finally{await t.close();await fs.rm(dir,{recursive:true,force:true});}
});
test('snapshot expiry, owner-bound authentication and corruption fail closed',async()=>{
 const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
 const {ConnectionStore,LIMIT}=require('./connection-store');
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'cana-test-'));
 let now=1800000000000;
 const store=new ConnectionStore({dir,key:randomBytes(32),clock:()=>now});
 try{
  const record={id:A.userId,expires:now+LIMIT,cookies:[{name:'session',value:'token',domain:'procontract.due-north.com',path:'/',expires:-1},{name:'bad',value:'other',domain:'other.test',path:'/',expires:-1}]};
  await store.save(A,record);assert.equal((await store.load(A)).cookies.length,1);
  await fs.copyFile(store.file(A),store.file(B));assert.equal(await store.load(B),null);
  now+=LIMIT+1;assert.equal(await store.load(A),null);
 }finally{await fs.rm(dir,{recursive:true,force:true});}
});
