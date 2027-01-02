// Multi-stage generation. A null schedule is the existing single-stage flow.
const { validLocal } = require('./_draft-delivery');
const IDS = ['stage1','stage2'];
const LABELS = {stage1:'Stage 1 - Selection questionnaire',stage2:'Stage 2 - Quality responses'};
const format = new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function ukLocal(date) {
  const p = Object.fromEntries(format.formatToParts(date).map(x=>[x.type,x.value]));
  return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute;
}
function ukInstant(s) {
  if (!validLocal(s)) return null;
  const utc=Date.parse(s+':00Z');
  const candidates=[utc,utc-3600000].filter(x=>ukLocal(new Date(x))===s);
  return candidates.length===1 ? candidates[0] : null;
}
function validateStages(raw) {
  if (raw===null) return null;
  if (!raw || !Array.isArray(raw) || raw.length!==2 || !IDS.every(id=>raw.filter(x=>x?.id===id).length===1)) throw Error('Choose single-stage or configure both stages.');
  const stages=IDS.map(id=>{
    const r=raw.find(x=>x.id===id);
    const opens=r.opens||'', closes=r.closes||'';
    if ((opens && ukInstant(opens)===null)||(closes && ukInstant(closes)===null)) throw Error('Enter valid, unambiguous UK dates and times.');
    if (opens && closes && ukInstant(opens)>=ukInstant(closes)) throw Error('Each stage must close after it opens.');
    if (r.enabled===true && (!opens||!closes)) throw Error('Both dates are required before enabling a stage.');
    return {id,opens,closes,enabled:r.enabled===true};
  });
  if (stages[0].closes && stages[1].opens && ukInstant(stages[1].opens)<ukInstant(stages[0].closes)) throw Error('Stage 2 must not open before Stage 1 closes.');
  return stages;
}
function stageState(s, now=Date.now()) {
  const open=ukInstant(s?.opens), close=ukInstant(s?.closes);
  if (close!==null && now>=close) return 'closed';
  if (!s?.enabled || open===null || close===null) return 'unavailable';
  return now<open?'upcoming':'open';
}
function publicStages(t, now=Date.now()) {
  if (t.tender_stages==null) return null;
  try {return validateStages(t.tender_stages).map(s=>({...s,label:LABELS[s.id],state:stageState(s,now)}));} catch {return [];}
}
function isMulti(t) {return t.tender_stages!=null;}
function stageDeadline(t,now=Date.now()) {
  if(!isMulti(t)) return t.deadline;
  const s=publicStages(t,now)||[];
  return (s.find(x=>x.state==='open')||s.find(x=>x.state==='upcoming')||s.find(x=>x.state==='unavailable'&&x.closes))?.closes?.slice(0,10)||null;
}
function finished(t,now=Date.now()) {
  if(!isMulti(t)) return false;
  const s=publicStages(t,now)||[];
  return s.length===2&&s.find(x=>x.id==='stage2')?.state==='closed';
}
function lotApplies(q,ref) {
  if(!Array.isArray(q.lotRefs)) return false; // explicit metadata required for staged material
  return q.lotRefs.length===0 || (!!ref && q.lotRefs.includes(String(ref)));
}
function stageContent(t,id,ref) {
  const rows=(Array.isArray(t.cana_questions)?t.cana_questions:[]).filter(q=>q?.stage===id&&lotApplies(q,ref)&&typeof q.question==='string'&&q.question.trim());
  const docs={};
  for(const key of ['spec','quality','scoring']) docs[key]=(Array.isArray(t.cana_docs?.[key])?t.cana_docs[key]:[]).filter(d=>d&&(d.stage===id||d.stage==='both')&&lotApplies(d,ref)&&typeof d.text==='string'&&d.text.trim()&&!/^PK/.test(d.text)&&(d.extractionVersion===2||d.text.length!==20000));
  const questions=id==='stage2'?rows.filter(q=>q.answerType==='narrative'&&!/^(?:\s*(?:please\s+)?)?(?:confirm|certify|declare|sign|complete|enter|provide)\b.{0,90}\b(?:declaration|exclusion grounds|signatory|pricing schedule|price|rates|signature)\b/i.test(q.question)):rows;
  const psq=id==='stage1'?{sections:[{title:LABELS[id],fields:rows.map((q,i)=>({id:q.ref||String(i+1),question:q.question,wordLimit:q.wordLimit,field_type:q.answerType==='narrative'?'ai_draft':q.answerType==='profile'?'auto_fill':'client_confirm',profile_key:q.profileKey||''}))}]}:null;
  return {questions:id==='stage2'?questions:[],docs,psq,ready:id==='stage1'?rows.length>0:questions.length>0&&docs.spec.length>0&&docs.scoring.length>0};
}
function admit(t,id,lot,now=Date.now()) {
  if(!isMulti(t)) {if(id) throw Error('This is a single-stage tender.');return null;}
  const list=publicStages(t,now);
  const stage=list.find(s=>s.id===id);
  if(!stage) throw Error('Select a tender stage before generating.');
  if(stage.state!=='open') throw Error('This stage is not open for generation.');
  if(Array.isArray(t.lots)&&t.lots.length&&(!lot||!lot.ref||t.lots.filter(l=>String(l.ref||'')===String(lot.ref)).length!==1)) throw Error('Select a lot before generating.');
  const content=stageContent(t,id,lot?.ref);
  if(!content.ready) throw Error('Questions or reference documents for this stage and lot are not ready.');
  return stage;
}
module.exports={LABELS,validateStages,stageState,publicStages,isMulti,stageDeadline,finished,stageContent,admit,ukInstant};
