'use strict';

// Synthetic data only. No customer, portal account or confidential tender is used.
const fields = Object.freeze([
  { id:'legal-name', label:'Registered company name', section:'Supplier information', type:'text', required:true },
  { id:'company-number', label:'Companies House registration number', section:'Supplier information', type:'text', required:true },
  { id:'registered-office', label:'Registered office address', section:'Supplier information', type:'textarea', required:true },
  { id:'organisation-type', label:'Organisation type', section:'Supplier information', type:'select', options:['Limited company','Sole trader','Partnership','Charity'], required:true },
  { id:'insurance', label:'Public liability insurance cover', section:'Insurance and compliance', type:'text', required:true },
  { id:'experience', label:'Relevant contract experience', section:'Technical and professional ability', type:'textarea', required:true },
  { id:'turnover', label:'Annual turnover for the last financial year', section:'Economic and financial standing', type:'text', required:true },
  { id:'insurance-document', label:'Upload current insurance certificate', section:'Insurance and compliance', type:'file', required:true, manual:true },
  { id:'exclusions', label:'Confirm that the mandatory exclusion grounds do not apply', section:'Declarations', type:'checkbox', required:true, manual:true, legal:true },
  { id:'declaration', label:'I certify that the information provided is accurate and complete', section:'Declarations', type:'checkbox', required:true, manual:true, legal:true }
]);
const evidence = Object.freeze({
  'legal-name': { value:'Northbridge Example Services Ltd', source:'Sample company profile', reference:'Company name' },
  'company-number': { value:'SAMPLE-001', source:'Sample company profile', reference:'Fictitious registration reference' },
  'registered-office': { value:'10 Example Business Park, Sampletown, UK (test address)', source:'Sample company profile', reference:'Registered address' },
  'organisation-type': { value:'Limited company', source:'Sample company profile', reference:'Company type' },
  'insurance': { value:'£5,000,000 public liability cover (sample only)', source:'Sample insurance evidence', reference:'Policy schedule, cover limit' },
  'experience': { value:'Sample contract: Northbridge delivered a fictional facilities support service for a local organisation. The evidence record describes mobilisation, service monitoring and monthly reporting. No real contract is claimed.', source:'Sample case study', reference:'Delivery and monitoring' }
});
const allowed = new Map(fields.map(f=>[f.id,f]));
function prepare(scanned) {
  if(!Array.isArray(scanned)) throw new Error('Invalid questionnaire');
  return scanned.map(s=>{
    const f=allowed.get(s.id);
    // Exact allowlist, plus label and input type agreement. Never infer signatures or legal declarations.
    if(!f || f.label!==s.label || f.type!==s.type || f.manual || f.legal)
      return {id:s.id,label:s.label,section:s.section||'Other fields',type:s.type,required:!!s.required,status:'manual',reason:'Manual review required. Cana will not populate this field.'};
    if(String(s.value??'').trim()!=='') return {...f,status:'existing',reason:'Already contains an answer; left unchanged.'};
    const e=evidence[f.id];
    if(!e) return {...f,status:'missing',reason:'No verified sample evidence is available. Enter this information manually.'};
    if(f.type==='select'&&!s.options?.includes(e.value)) return {...f,status:'manual',reason:'The available options do not match the evidence.'};
    return {...f,status:'ready',answer:e.value,source:e.source,reference:e.reference};
  });
}
function selectedAnswers(drafts,selected) {
  if(!Array.isArray(selected) || !selected.length || selected.length>fields.length || new Set(selected).size!==selected.length) throw new Error('Select at least one valid draft');
  const ready=new Map(drafts.filter(f=>f.status==='ready').map(f=>[f.id,f]));
  return selected.map(id=>{
    if(typeof id!=='string'||!ready.has(id)) throw new Error('Only approved evidence-backed drafts can be populated');
    const f=ready.get(id);
    return {id:f.id,label:f.label,type:f.type,value:f.answer};
  });
}
module.exports={fields,evidence,prepare,selectedAnswers};
