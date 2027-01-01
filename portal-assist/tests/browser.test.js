'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {createServer}=require('../src/server');
// Explicitly opt in; the test fails if the browser is unavailable or cannot run sandboxed.
test('Chromium runner scans a real local HTML form, applies drafts and verifies by reading fields', {skip:process.env.PORTAL_MODE!=='browser'}, async()=>{
 const {server,shutdown}=createServer({mode:'browser'});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const base='http://127.0.0.1:'+server.address().port;
 let cookie='';
 const post=async(path,body)=>fetch(base+'/api/'+path,{method:'POST',headers:{origin:base,'content-type':'application/json',cookie},body:JSON.stringify(body)});
 try{
  const start=await post('start',{});assert.equal(start.status,201,await start.clone().text());cookie=start.headers.get('set-cookie').split(';')[0];
  const scan=await (await post('scan',{})).json();assert.equal(scan.drafts.filter(f=>f.status==='ready').length,6);
  const d=await (await post('apply',{scanId:scan.scanId,selected:['legal-name','organisation-type']})).json();assert.equal(d.results.filter(r=>r.ok).length,2);
  assert.equal(d.drafts.find(x=>x.id==='legal-name').status,'existing');assert.equal(d.drafts.find(x=>x.id==='declaration').status,'manual');
  const preview=await fetch(base+'/api/preview',{headers:{cookie}});assert.equal(preview.headers.get('content-type'),'image/png');
  await post('close',{});
 }finally{await shutdown();}
});
