'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {LocalJobStore,PortalJobs}=require('./jobs');
async function setup(t,overrides={}) {
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'cana-worker-'));
  t.after(()=>fs.rm(dir,{recursive:true,force:true}));
  const store=new LocalJobStore(dir);
  const calls=[];
  const fields=[
    {id:'psq',label:'Describe your company experience',kind:'psq',type:'textarea',verifiedMapping:true,required:true},
    {id:'quality',label:'Explain staff training',kind:'quality',type:'textarea',verifiedMapping:true,required:true},
    {id:'pricing',label:'Hourly pricing',kind:'quality',type:'text',verifiedMapping:true,required:true},
    {id:'legal',label:'Confirm exclusion grounds',kind:'psq',type:'text',verifiedMapping:true,required:true},
    {id:'missing',label:'Describe mobilisation',kind:'quality',type:'textarea',verifiedMapping:true,required:true},
    {id:'unmapped',label:'Describe reporting',kind:'quality',type:'textarea',required:true}
  ];
  const slots=[{id:'insurance',kind:'supporting-evidence',label:'Insurance certificate',verifiedMapping:true,required:true},{id:'form',kind:'supporting-evidence',label:'Form of tender',verifiedMapping:true,required:true}];
  const bytes=Buffer.from('%PDF-1.4 synthetic');
  const doc={orgId:'org',tenderId:'tender',slotId:'insurance',kind:'supporting-evidence',filename:'insurance.pdf',mime:'application/pdf',bytes,sha256:crypto.createHash('sha256').update(bytes).digest('hex'),approved:true};
  const service=new PortalJobs({store,authorise:async(actor,intent)=>({enabled:actor!=='denied',orgId:actor,tenderId:intent.tenderId,portal:'procontract'}),authoriseJob:async()=>true,
    adapter:{discover:async()=>({orgId:'org',id:'tender',portal:'procontract',interestRequired:true,interestPermitted:true,interestLegal:false}),
      expressInterest:async()=>{calls.push('interest');return true;},readQuestionnaire:async()=>({fields,slots}),
      fill:async(scope,a)=>{calls.push(a.id);return true;},upload:async(scope,id)=>{calls.push(id);return true;},
      ...overrides.adapter},
    generate:async()=>({orgId:'org',tenderId:'tender',answers:fields.filter(f=>f.id!=='missing').map(f=>({orgId:'org',fieldId:f.id,prompt:f.label,value:'Verified example',verified:true,evidenceRefs:['e1']})),documents:[doc,{...doc,slotId:'form'}]}),
    ...overrides.service});
  return {service,store,calls,intent:{portal:'procontract',tenderId:'tender',requestId:'click-1'}};
}
test('one click produces a durable draft; pricing, legal and unknown fields remain manual',async t=>{
  const {service,store,calls,intent}=await setup(t);
  const job=await service.enqueue('org',intent);
  assert.equal(job.status,'queued');
  assert.equal((await service.enqueue('org',intent)).id,job.id);
  await assert.rejects(()=>service.status('other',job.id));
  await service.run(job.id);
  const done=await service.status('org',job.id);
  assert.equal(done.status,'ready_for_review');
  assert.equal(done.filled,2);assert.equal(done.uploaded,1);assert.equal(done.issues.length,5);
  assert.deepEqual(calls,['interest','psq','quality','insurance']);
  await service.run(job.id);
  assert.equal(calls.length,4);
  assert.equal((await store.read(job.id)).status,'ready_for_review');
});
test('unapproved or legally binding expression of interest stops',async t=>{
  const {service,calls,intent}=await setup(t,{adapter:{discover:async()=>({orgId:'org',id:'tender',portal:'procontract',interestRequired:true,interestPermitted:true,interestLegal:true})}});
  const job=await service.enqueue('org',intent);
  assert.equal((await service.run(job.id)).status,'needs_action');
  assert.deepEqual(calls,[]);
});
test('interrupted upload is never retried blindly',async t=>{
  const {service,store,calls,intent}=await setup(t);
  const job=await service.enqueue('org',intent);await store.save({...job,status:'uploading'});
  assert.equal((await service.run(job.id)).status,'needs_action');assert.deepEqual(calls,[]);
});
test('unsupported portal and missing entitlement are refused',async t=>{
  const {service,intent}=await setup(t);
  await assert.rejects(()=>service.enqueue('org',{...intent,portal:'intend'}));
  await assert.rejects(()=>service.enqueue('denied',intent));
});
test('revoked entitlement stops worker before any writes',async t=>{
  const {service,calls,intent}=await setup(t,{service:{authoriseJob:async()=>false}});
  const job=await service.enqueue('org',intent);
  assert.equal((await service.run(job.id)).status,'needs_action');assert.deepEqual(calls,[]);
});
