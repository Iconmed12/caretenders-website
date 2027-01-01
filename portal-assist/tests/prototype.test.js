'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {fields,prepare,selectedAnswers}=require('../src/questionnaire');
const {createServer}=require('../src/server');
const {FixtureRunner}=require('../src/runner');

test('drafts use exact evidence, never invent missing financial data or fill legal declarations',()=>{
 const drafts=prepare(fields.map(f=>({...f,value:''})));
 assert.equal(drafts.filter(f=>f.status==='ready').length,6);
 assert.equal(drafts.find(f=>f.id==='turnover').status,'missing');
 assert.equal(drafts.find(f=>f.id==='declaration').status,'manual');
 assert.equal(drafts.find(f=>f.id==='insurance-document').status,'manual');
 assert.throws(()=>selectedAnswers(drafts,['declaration']));
 assert.throws(()=>selectedAnswers(drafts,['turnover']));
 assert.equal(selectedAnswers(drafts,['legal-name'])[0].value,'Northbridge Example Services Ltd');
});
test('detects unexpected labels, types and options; leaves existing answers unchanged',()=>{
 const f=fields[0],select=fields.find(x=>x.id==='organisation-type');
 assert.equal(prepare([{...f,label:'Different label',value:''}])[0].status,'manual');
 assert.equal(prepare([{...f,type:'checkbox',value:''}])[0].status,'manual');
 assert.equal(prepare([{...f,value:'Manual entry'}])[0].status,'existing');
 assert.equal(prepare([{...select,options:['Charity'],value:''}])[0].status,'manual');
});
test('fixture session integration: permissions, scan, explicit approval, fill, verify and isolation',async()=>{
 const {server,shutdown}=createServer({mode:'fixture'});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 let a='',b='';
 async function api(route,{cookie='',body,origin=base}={}){
  return fetch(base+'/api/'+route,{method:body===undefined?'GET':'POST',headers:{...(cookie?{cookie}:{}),...(body===undefined?{}:{'content-type':'application/json',origin})},...(body===undefined?{}:{body:JSON.stringify(body)})});
 }
 try{
  assert.equal((await api('scan',{body:{}})).status,401);
  assert.equal((await api('start',{body:{},origin:'https://untrusted.invalid'})).status,403);
  let r=await api('start',{body:{}});assert.equal(r.status,201);a=r.headers.get('set-cookie').split(';')[0];assert.match(r.headers.get('set-cookie'),/HttpOnly/);
  r=await api('start',{body:{}});assert.equal(r.status,201);b=r.headers.get('set-cookie').split(';')[0];assert.notEqual(a,b);
  let d=await (await api('scan',{cookie:a,body:{}})).json();assert.equal(d.drafts.filter(x=>x.status==='ready').length,6);
  let scanId=d.scanId;
  assert.equal((await api('apply',{cookie:a,body:{scanId,selected:['declaration']}})).status,400);
  assert.equal((await api('apply',{cookie:b,body:{scanId,selected:['legal-name']}})).status,409);
  r=await api('apply',{cookie:a,body:{scanId,selected:['legal-name','organisation-type']}});assert.equal(r.status,200);d=await r.json();
  assert.equal(d.results.filter(x=>x.ok).length,2);
  assert.equal(d.drafts.find(x=>x.id==='legal-name').status,'existing');
  assert.equal(d.drafts.find(x=>x.id==='declaration').status,'manual');
  assert.equal((await api('apply',{cookie:a,body:{scanId,selected:['company-number']}})).status,409);
  const html=await (await api('preview',{cookie:a})).text();assert.match(html,/value="Northbridge Example Services Ltd"/);assert.doesNotMatch(html,/id="declaration" type="checkbox" checked/);
  const other=await (await api('scan',{cookie:b,body:{}})).json();assert.equal(other.drafts.find(x=>x.id==='legal-name').status,'ready');
  assert.equal((await api('close',{cookie:a,body:{}})).status,200);
  assert.equal((await api('preview',{cookie:a})).status,401);
  assert.equal((await api('preview',{cookie:b})).status,200);
 }finally{await shutdown();}
});
test('fixture runner refuses to overwrite an existing answer',async()=>{
 const r=new FixtureRunner();
 const initial=prepare(await r.scan());const selected=selectedAnswers(initial,['legal-name']);
 assert.equal((await r.apply(selected))[0].ok,true);
 assert.equal((await r.apply(selected))[0].ok,false);
});
test('expired session is unavailable',async()=>{
 const {server,shutdown}=createServer({ttl:15});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 try{
  const r=await fetch(base+'/api/start',{method:'POST',headers:{origin:base,'content-type':'application/json'},body:'{}'});
  const cookie=r.headers.get('set-cookie').split(';')[0];
  await new Promise(r=>setTimeout(r,40));
  assert.equal((await fetch(base+'/api/preview',{headers:{cookie}})).status,401);
 }finally{await shutdown();}
});
