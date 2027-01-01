'use strict';
const {fieldAllowed}=require('./policy');
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const normalize=s=>String(s??'').replace(/\s+/g,' ').trim();
const same=(a,b)=> (a??null)===(b??null);
function assertScope(s) {
  if(!s||s.portal!=='procontract'||![s.orgId,s.userId,s.sourceJobId].every(x=>typeof x==='string'&&uuid.test(x))||
     typeof s.tenderId!=='string'||!s.tenderId.trim())throw Error('Invalid generation scope');
}
function createGenerationLoader({dbUrl,serviceKey,fetchImpl=fetch}) {
  if(!serviceKey)throw Error('Service key required');
  return async scope=>{
    assertScope(scope);
    const res=await fetchImpl(dbUrl+'/rest/v1/rpc/portal_assist_read_generation',{
      method:'POST',headers:{apikey:serviceKey,Authorization:'Bearer '+serviceKey,'Content-Type':'application/json'},
      body:JSON.stringify({p_job_id:scope.sourceJobId,p_org_id:scope.orgId,p_user_id:scope.userId,p_tender_id:scope.tenderId,p_lot_ref:scope.lotRef??null,p_lot_name:scope.lotName??null}),
      signal:AbortSignal.timeout(8000)
    });
    if(!res.ok)throw Error('Generation result unavailable');
    return res.json();
  };
}
function createCanaGenerationBridge({loadDrafts,resolveVerifiedEvidence,verifyQualityDraft,resolveApprovedDocuments=async()=>[]}) {
  if(typeof loadDrafts!=='function'||typeof resolveVerifiedEvidence!=='function'||typeof verifyQualityDraft!=='function')throw Error('Trusted server verification required');
  return async(scope,questionnaire)=>{
    assertScope(scope);
    const source=await loadDrafts(scope);
    if(!source||source.orgId!==scope.orgId||source.userId!==scope.userId||source.jobId!==scope.sourceJobId||source.tenderId!==scope.tenderId||
      !same(source.lotName,scope.lotName)||!same(source.lotRef,scope.lotRef)||!Array.isArray(source.drafts))throw Error('Generation result scope mismatch or not ready');
    const answers=[];
    for(const f of questionnaire.fields) {
      if(!fieldAllowed(f)||String(f.value??'').trim()||f.hasExisting===true)continue;
      let result;
      if(f.kind==='psq') {
        // Verified factual answers from tenant evidence, not model guesses.
        result=await resolveVerifiedEvidence(scope,f);
      } else if(f.kind==='quality') {
        // Do not match fuzzy or duplicate questions, nor missing/unverified text.
        const matches=source.drafts.filter(d=>normalize(d.question)===normalize(f.label));
        if(matches.length!==1||matches[0].incomplete!==false||matches[0].state!=='unverified_draft')continue;
        result=await verifyQualityDraft(scope,f,matches[0]);
        if(result?.value!==matches[0].answer)continue;
      }
      // No automatic verification based on a successful generation alone.
      if(!result||result.orgId!==scope.orgId||result.tenderId!==scope.tenderId||result.fieldId!==f.id||
         result.prompt!==f.label||result.verified!==true||!Array.isArray(result.evidenceRefs)||!result.evidenceRefs.length||
         typeof result.value!=='string'||!result.value.trim()||/\[(?:INSERT|CONFIRM|VERIFY|PLACEHOLDER)(?:\s|:|\])/i.test(result.value))continue;
      answers.push(result);
    }
    const documents=await resolveApprovedDocuments(scope,questionnaire.slots||[]);
    return {orgId:scope.orgId,tenderId:scope.tenderId,answers,documents};
  };
}
module.exports={createCanaGenerationBridge,createGenerationLoader,assertScope};
