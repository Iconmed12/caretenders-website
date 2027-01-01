'use strict';
const {randomUUID} = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const {answerFor, documentAllowed} = require('./policy');
const {assertScope} = require('./cana-generation');
const bindingKeys=['sourceJobId','userId','lotRef','lotName'];
function binding(grant) {
  if(!grant.sourceJobId) return {};
  const out={sourceJobId:grant.sourceJobId,userId:grant.userId,lotRef:grant.lotRef??null,lotName:grant.lotName??null};
  assertScope({...out,orgId:grant.orgId,tenderId:grant.tenderId,portal:grant.portal});return out;
}
function sameBinding(a,b){return bindingKeys.every(k=>(a[k]??null)===(b[k]??null));}
const terminal = new Set(['ready_for_review','needs_action','failed']);
const safeId = x=>typeof x==='string' && /^[\w-]{1,100}$/.test(x);
class LocalJobStore {
  // Development-only single-worker store, no credentials or generated answer content.
  constructor(root) {this.root=root; this.lock=Promise.resolve();}
  async serial(fn) {const next=this.lock.then(fn);this.lock=next.catch(()=>{});return next;}
  async read(id) {
    if(!safeId(id)) throw Error('Invalid job ID');
    return JSON.parse(await fs.readFile(path.join(this.root,id+'.json'),'utf8'));
  }
  async save(job) {
    await fs.mkdir(this.root,{recursive:true,mode:0o700});
    const dest=path.join(this.root,job.id+'.json'), tmp=dest+'.'+randomUUID();
    await fs.writeFile(tmp,JSON.stringify(job),{mode:0o600,flag:'wx'});
    await fs.rename(tmp,dest);
  }
  async all() {
    await fs.mkdir(this.root,{recursive:true,mode:0o700});
    return Promise.all((await fs.readdir(this.root)).filter(x=>x.endsWith('.json')).map(x=>this.read(x.slice(0,-5))));
  }
}
class PortalJobs {
  constructor({store,authorise,authoriseJob,adapter,generate}) {Object.assign(this,{store,authorise,authoriseJob,adapter,generate});this.running=new Set();}
  async enqueue(actor,intent) {
    if(!safeId(intent?.tenderId)||!safeId(intent?.requestId)||intent.portal!=='procontract') throw Error('Unsupported request');
    // Authorisation must be supplied by trusted server-side membership/tenant code.
    const grant=await this.authorise(actor,intent);
    if(!grant?.enabled||!safeId(grant.orgId)||grant.tenderId!==intent.tenderId||grant.portal!=='procontract') throw Error('Portal Assist access denied');
    const source=binding(grant);
    return this.store.serial(async()=>{
      const prior=(await this.store.all()).find(j=>j.orgId===grant.orgId&&j.requestId===intent.requestId);
      if(prior){
        if(prior.tenderId!==intent.tenderId||!sameBinding(prior,source)) throw Error('Request already used for another generation');
        return prior;
      }
      if((await this.store.all()).some(j=>j.orgId===grant.orgId&&j.tenderId===intent.tenderId&&!terminal.has(j.status))) throw Error('Tender already has an active job');
      const job={id:randomUUID(),orgId:grant.orgId,tenderId:intent.tenderId,requestId:intent.requestId,portal:'procontract',...source,status:'queued',filled:0,uploaded:0,issues:[],createdAt:new Date().toISOString()};
      await this.store.save(job);
      return job;
    });
  }
  async status(actor,id) {
    const job=await this.store.read(id);
    const grant=await this.authorise(actor,{portal:job.portal,tenderId:job.tenderId,sourceJobId:job.sourceJobId});
    if(!grant?.enabled||grant.orgId!==job.orgId||grant.tenderId!==job.tenderId||grant.portal!==job.portal||!sameBinding(job,binding(grant))) throw Error('Access denied');
    return job;
  }
  async run(id) {
    if(this.running.has(id)) return;
    this.running.add(id);
    let job;
    try {
      job=await this.store.read(id);
      if(terminal.has(job.status)) return job;
      // Never blindly repeat external writes after a crash.
      if(job.status!=='queued') {
        job.status='needs_action';job.issues.push('Interrupted job: reconcile portal state before restarting.');await this.store.save(job);return job;
      }
      const set=async(status)=>{job.status=status;await this.store.save(job);};
      const scope={orgId:job.orgId,tenderId:job.tenderId,portal:job.portal,...Object.fromEntries(bindingKeys.filter(k=>Object.hasOwn(job,k)).map(k=>[k,job[k]]))};
      if(await this.authoriseJob(scope)!==true) throw Error('Current entitlement or connection denied');
      await set('discovering');
      // Adapter must enforce authorised account, exact tender identity and current scope.
      const tender=await this.adapter.discover(scope);
      if(tender.orgId!==job.orgId||tender.id!==job.tenderId||tender.portal!=='procontract') throw Error('Tender scope mismatch');
      if(tender.interestRequired) {
        if(tender.interestPermitted!==true||tender.interestLegal!==false) {
          job.issues.push('Expression of interest requires manual action.');await set('needs_action');return job;
        }
        if(await this.authoriseJob(scope)!==true) throw Error('Access revoked');
        await set('expressing_interest');
        if(await this.adapter.expressInterest(scope)!==true) throw Error('Interest not verified');
      }
      await set('generating');
      const questionnaire=await this.adapter.readQuestionnaire(scope);
      if(!Array.isArray(questionnaire.fields)||!questionnaire.fields.every(f=>safeId(f.id))) throw Error('Invalid questionnaire mapping');
      const generated=await this.generate(scope,questionnaire);
      if(generated.orgId!==job.orgId||generated.tenderId!==job.tenderId) throw Error('Generated data scope mismatch');
      const byId=new Map();
      for(const a of generated.answers||[]) {if(byId.has(a.fieldId)) throw Error('Duplicate answers');byId.set(a.fieldId,a);}
      if(new Set(questionnaire.fields.map(f=>f.id)).size!==questionnaire.fields.length) throw Error('Duplicate questionnaire fields');
      for(const field of questionnaire.fields) {
        const answer=answerFor(field,byId.get(field.id),job.orgId);
        if(!answer) {if(field.required&&!String(field.value??'').trim()) job.issues.push('Manual or missing answer: '+field.id);continue;}
        if(await this.authoriseJob(scope)!==true) throw Error('Access revoked');
        await set('filling');
        if(await this.adapter.fill(scope,answer)!==true) throw Error('Answer write not verified');
        job.filled++;await this.store.save(job);
      }
      for(const slot of questionnaire.slots||[]) {
        const docs=(generated.documents||[]).filter(d=>documentAllowed(slot,d,job.orgId,job.tenderId));
        if(docs.length!==1||slot.existing===true) {if(slot.required&&!slot.existing) job.issues.push('Manual or missing document: '+slot.id);continue;}
        if(await this.authoriseJob(scope)!==true) throw Error('Access revoked');
        await set('uploading');
        if(await this.adapter.upload(scope,slot.id,docs[0])!==true) throw Error('Upload not verified');
        job.uploaded++;await this.store.save(job);
      }
      // Always a draft. There is deliberately no submit, acceptance or signing method.
      await set('ready_for_review');
      return job;
    } catch(e) {
      if(!job) throw e;
      job.issues.push('Worker stopped. Check portal state before retrying.');
      job.status='needs_action';await this.store.save(job);return job;
    } finally {this.running.delete(id);}
  }
}
module.exports={LocalJobStore,PortalJobs};
