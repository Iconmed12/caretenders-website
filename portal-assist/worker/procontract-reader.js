'use strict';
// Read-only layout adapter, based on observed supplier-facing ProContract pages.
// Requires an independently authorised, isolated browser session. No login,
// credential storage, navigation, upload, save, or submission occurs here.
const ORIGIN = 'https://procontract.due-north.com';
const INDEX = '/supplier/evaluationresponse/viewevaluationquestions';
const ANSWER = '/supplier/evaluationresponse/answerquestion';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const protectedText = /\b(confirmations?|declarations?|signed|signatures?|signatory|artificial intelligence|ai[- ]assisted|machine learning|accuracy verification|verification.{0,15}accuracy|debarment|exclusions?|legal capacity|legally binding|self[- ]?certif\w*|commit to|undertaking|financial submission|pricing|price schedule|payment terms|payment systems|resolving disputed invoices|form of tender|non[- ]collusion|non[- ]canvassing|contractual agreement|conflict of interest)\b/i;
const normalize = s=>String(s??'').replace(/\s+/g,' ').trim();
function scopeUrl(raw, scope, path) {
  const u = new URL(raw, ORIGIN);
  if(u.origin!==ORIGIN || u.pathname.toLowerCase()!==path || u.username || u.password || u.hash) throw Error('Unexpected ProContract page');
  for(const [k,v] of Object.entries({rfxResponseId:scope.responseId,evaluationId:scope.evaluationId,returnPage:scope.rfxId})) {
    if(!uuid.test(v)||u.searchParams.getAll(k).length!==1||u.searchParams.get(k)!==v) throw Error('Response scope mismatch');
  }
  return u;
}
function classifyQuestion(q) {
  if(protectedText.test([q.label,q.section,q.description,q.help].map(normalize).join(' '))) return 'manual';
  if(q.type==='attachment') return 'evidence-candidate';
  if(['textarea','text','select'].includes(q.type)) return 'answer-candidate';
  return 'manual';
}
function classifyAttachment(name) {
  const s=normalize(name);
  if(protectedText.test(s)||/\b(financial|pricing|commercial|rates?)\b/i.test(s)||/\.(xlsx?|xlsm|csv)$/i.test(s)) return 'manual';
  if(/\b(quality questions?|supplier response|quality response|method statement)\b/i.test(s)) {
    if(/\.docx$/i.test(s)) return 'quality-word';
    if(/\.pdf$/i.test(s)) return 'quality-pdf-source';
  }
  if(/\b(psq|procurement specific questionnaire|selection questionnaire)\b/i.test(s)&&/\.docx$/i.test(s)) return 'psq-word';
  return 'reference';
}
function parseIndex(records,scope) {
  if(!Array.isArray(records)||records.length===0||records.length>1000) throw Error('Question index not recognised');
  const seen=new Set();
  return records.map(r=>{
    const u=scopeUrl(r.href,scope,ANSWER);
    const id=u.searchParams.get('questionId');
    if(!uuid.test(id)||u.searchParams.getAll('questionId').length!==1||seen.has(id)||!normalize(r.label)||!normalize(r.section)) throw Error('Invalid or duplicate question mapping');
    seen.add(id);
    return {id,label:normalize(r.label),section:normalize(r.section),url:u.href,classification:classifyQuestion(r)};
  });
}
function inspectQuestion(raw,scope,expected) {
  const u=scopeUrl(raw.url,scope,ANSWER);
  if(u.searchParams.getAll('questionId').length!==1||u.searchParams.get('questionId')!==expected.id||
    normalize(raw.label)!==normalize(expected.label).replace(/^\d+(?:\.\d+)*\.?\s+/,'')) throw Error('Question identity changed');
  const controls=raw.controls||[];
  const text=controls.filter(c=>c.id==='text-answer'&&c.tag==='textarea'&&c.enabled);
  const attachment=controls.filter(c=>c.id==='uploadFile-AttachmentAnswer_Public'&&c.tag==='a'&&c.enabled);
  const others=controls.filter(c=>c.id!=='FlagQuestion'&&c.id!=='text-answer'&&c.id!=='uploadFile-AttachmentAnswer_Public');
  // Other controls are not mapped yet, especially radio/checkbox and compound forms.
  const type=others.length?'unknown':text.length===1&&attachment.length===0?'textarea':attachment.length===1&&text.length===0?'attachment':'unknown';
  const item={id:expected.id,label:normalize(raw.label),section:expected.section,description:normalize(raw.description),help:normalize(raw.help),type,
    required:raw.required===true,hasExisting:raw.hasExisting===true,verifiedMapping:false};
  return {...item,classification:classifyQuestion(item)};
}
async function readIndex(page,scope) {
  scopeUrl(page.url(),scope,INDEX);
  const records=await page.evaluate(()=>{
    return Array.from(document.querySelectorAll('.grid-row')).filter(row=>row.getClientRects().length).flatMap(row=>{
      const links=Array.from(row.querySelectorAll('a')).filter(a=>a.innerText.trim()==='Answer question'&&a.getClientRects().length);
      if(links.length!==1) return [];
      const title=row.querySelector('.main-col7');
      const section=row.closest('.grid-panel')?.querySelector('h2');
      return [{href:links[0].href,label:title?.innerText,section:section?.innerText}];
    });
  });
  return parseIndex(records,scope);
}
// Export only read-only operations. No session secrets or real IDs shipped.
module.exports={scopeUrl,parseIndex,inspectQuestion,classifyQuestion,classifyAttachment,readIndex};
