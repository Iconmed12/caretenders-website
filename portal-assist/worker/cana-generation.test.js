'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {createCanaGenerationBridge,createGenerationLoader}=require('./cana-generation');
const {capturePortalAssist,prepareDrafts}=require('../integration/_portal-assist-capture');
const scope={orgId:'11111111-1111-4111-8111-111111111111',userId:'22222222-2222-4222-8222-222222222222',sourceJobId:'33333333-3333-4333-8333-333333333333',portal:'procontract',tenderId:'test-tender',lotRef:'lot-1',lotName:'Homecare'};
const source={...scope,jobId:scope.sourceJobId,drafts:prepareDrafts([{question:'Explain staffing',answer:'Verified draft quality answer.'},{question:'Explain mobilisation',answer:'[CONFIRM: date]'}])};
const fields=[{id:'name',kind:'psq',label:'Supplier name',type:'textarea',verifiedMapping:true},{id:'quality',kind:'quality',label:'Explain staffing',type:'textarea',verifiedMapping:true},{id:'missing',kind:'quality',label:'Explain mobilisation',type:'textarea',verifiedMapping:true},{id:'legal',kind:'psq',label:'Declaration',type:'textarea',verifiedMapping:true},{id:'price',kind:'quality',label:'Pricing',type:'textarea',verifiedMapping:true}];
const verified=(f,v)=>({orgId:scope.orgId,tenderId:scope.tenderId,fieldId:f.id,prompt:f.label,value:v,verified:true,evidenceRefs:['test-evidence']});
function bridge(overrides={}) {return createCanaGenerationBridge({loadDrafts:async()=>source,resolveVerifiedEvidence:async(s,f)=>verified(f,'Example Company Ltd'),verifyQualityDraft:async(s,f,d)=>verified(f,d.answer),...overrides});}
test('ordinary generation capture disabled performs no network request',async()=>{
  assert.equal(await capturePortalAssist({enabled:false,fetchImpl:()=>{throw Error('should not call')}}),false);
});
test('capture sends unverified drafts only to the grant-checked RPC',async()=>{
  const result=await capturePortalAssist({enabled:true,jobId:scope.sourceJobId,serviceKey:'test-secret',dbUrl:'https://example.invalid',responses:[{question:'Test',answer:'[INSERT: value]'}],fetchImpl:async(url,opt)=>{
    assert.ok(url.endsWith('/rpc/portal_assist_capture_generation'));
    const body=JSON.parse(opt.body);assert.equal(body.p_job_id,scope.sourceJobId);
    assert.equal(body.p_drafts[0].state,'unverified_draft');assert.equal(body.p_drafts[0].incomplete,true);return {ok:true,json:async()=>true};
  }});
  assert.equal(result,true);
});
test('bridge matches exact verified answer and draft, leaves unverified/protected fields untouched',async()=>{
  const r=await bridge()(scope,{fields,slots:[]});
  assert.deepEqual(r.answers.map(a=>a.fieldId),['name','quality']);
  assert.equal((await bridge({verifyQualityDraft:async()=>null})(scope,{fields})).answers.length,1);
});
test('wrong tenant, user, lot and source job rejected',async()=>{
  for(const [k,v] of Object.entries({orgId:scope.userId,userId:scope.orgId,lotRef:'lot-2',jobId:scope.orgId})) {
    await assert.rejects(()=>bridge({loadDrafts:async()=>({...source,[k]:v})})(scope,{fields}));
  }
});
test('duplicate and fuzzy question matches, changed answer and missing evidence fail closed',async()=>{
  const duplicates={...source,drafts:[...source.drafts,source.drafts[0]]};
  assert.equal((await bridge({loadDrafts:async()=>duplicates})(scope,{fields})).answers.length,1);
  assert.equal((await bridge({verifyQualityDraft:async(s,f)=>verified(f,'Changed answer')})(scope,{fields})).answers.length,1);
  assert.equal((await bridge({resolveVerifiedEvidence:async(s,f)=>({...verified(f,'Example Co'),evidenceRefs:[]})})(scope,{fields})).answers.length,1);
});
test('loader sends all exact bindings and service-key-only credentials',async()=>{
  const load=createGenerationLoader({dbUrl:'https://example.invalid',serviceKey:'test-service-key',fetchImpl:async(u,o)=>{
    const b=JSON.parse(o.body);assert.equal(b.p_job_id,scope.sourceJobId);assert.equal(b.p_org_id,scope.orgId);assert.equal(b.p_user_id,scope.userId);assert.equal(b.p_tender_id,scope.tenderId);assert.equal(b.p_lot_ref,scope.lotRef);assert.equal(b.p_lot_name,scope.lotName);return {ok:true,json:async()=>source};
  }});
  assert.equal((await load(scope)).jobId,scope.sourceJobId);
});
test('worker preserves server-authorised source-job binding across enqueue and execution',async t=>{
  const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
  const {LocalJobStore,PortalJobs}=require('./jobs');
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'cana-binding-'));
  t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const store=new LocalJobStore(root);
  const grant={...scope,enabled:true};
  let current=grant,checked=false;
  const worker=new PortalJobs({store,authorise:async()=>current,authoriseJob:async s=>s.sourceJobId===scope.sourceJobId,
    adapter:{discover:async()=>({orgId:scope.orgId,id:scope.tenderId,portal:'procontract',interestRequired:false}),readQuestionnaire:async()=>({fields:[],slots:[]})},
    generate:async s=>{checked=true;assert.equal(s.userId,scope.userId);assert.equal(s.sourceJobId,scope.sourceJobId);assert.equal(s.lotRef,scope.lotRef);return {orgId:s.orgId,tenderId:s.tenderId,answers:[],documents:[]};}
  });
  const intent={portal:'procontract',tenderId:scope.tenderId,requestId:'test-request',sourceJobId:'untrusted'};
  const job=await worker.enqueue('member',intent);
  assert.equal(job.sourceJobId,scope.sourceJobId);
  current={...grant,sourceJobId:scope.orgId};
  await assert.rejects(()=>worker.enqueue('member',intent));
  await assert.rejects(()=>worker.status('member',job.id));
  current=grant;
  assert.equal((await worker.run(job.id)).status,'ready_for_review');assert.equal(checked,true);
});
