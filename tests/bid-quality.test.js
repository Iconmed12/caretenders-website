const test=require('node:test');
const assert=require('node:assert/strict');
const q=require('../netlify/functions/_bid-quality');
const context={tender:{buyer:'Hackney',lot:'Homecare'},company:'Founded 2023. No verified 2019 contract history.',spec:'Urgent packages start within 24 hours. Allocated neighbourhood only.',quality:'Explain mobilisation.',scoring:'Evidence of operational readiness.',local:''};
const sample=()=>[
 {ref:'MS2',question:'Quality',answer:'Our governance meets the requirements. We have retained contracts since 2019. Report to [INSERT COUNCIL NAME].',wordLimit:30},
 {ref:'L1-Q2',question:'Call-offs',answer:'We start urgent packages within 4 hours. We serve all eight neighbourhoods.',wordLimit:20}
];
test('whole-bid audit includes buyer and company evidence, each answer and actual scoring criteria',()=>{
 const prompt=q.reviewerPrompt(sample(),context);
 for(const v of ['Hackney','Founded 2023','Urgent packages start within 24 hours','Evidence of operational readiness','MS2','L1-Q2','highest applicable scoring descriptor','allocated geography','never claim company trading history before incorporation'])assert.match(prompt,new RegExp(v));
});
test('applies exact edits, reconciles buyer requirements and resolves known buyer placeholder',async()=>{
 const rows=sample();
 const result=await q.finalReview(rows,context,async(prompt,timeout)=>{
  assert.ok(timeout<=90000);
  return JSON.stringify({reviews:[
   {index:1,edits:[{find:'We have retained contracts since 2019. ',replace:'',reason:'Unverified pre-incorporation history'},{find:'[INSERT COUNCIL NAME]',replace:'Hackney',reason:'Known buyer'}],checks:[]},
   {index:2,edits:[{find:'within 4 hours',replace:'within 24 hours',reason:'Match specification'},{find:'all eight neighbourhoods',replace:'our allocated neighbourhood',reason:'Scope'}],checks:['Confirm local base arrangements']}
  ]});
 },120000);
 assert.equal(result.complete,true);assert.equal(result.changes,4);
 assert.doesNotMatch(rows[0].answer,/2019|INSERT/);assert.match(rows[0].answer,/Hackney/);
 assert.match(rows[1].answer,/24 hours.*allocated neighbourhood/);
 assert.equal(rows[1].wordCount,q.wordCount(rows[1].answer));
 assert.deepEqual(result.notes,['L1-Q2: Confirm local base arrangements']);
});
test('rejects ambiguous, overlapping and over-limit edits, preserving draft and flagging checks',()=>{
 const rows=[{answer:'One two one two.',wordLimit:4},{answer:'One two three.',wordLimit:3},{answer:'One two three four.',wordLimit:5}];
 const review={reviews:[
  {index:1,edits:[{find:'one',replace:'a'},{find:'two',replace:'b'}],checks:[]},
  {index:2,edits:[{find:'three',replace:'three four five'}],checks:[]},
  {index:3,edits:[{find:'One two',replace:'X'},{find:'two three',replace:'Y'}],checks:[]}
 ]};
 const r=q.applyReview(rows,JSON.stringify(review));assert.equal(r.complete,false);assert.equal(r.changes,0);
 assert.equal(rows[0].answer,'One two one two.');assert.equal(rows[1].answer,'One two three.');assert.equal(rows[2].answer,'One two three four.');
 assert.equal(r.notes.length,3);
});
test('malformed, omitted or timed-out review never silently passes',async()=>{
 const rows=sample();
 const failed=await q.finalReview(rows,context,async()=>'{bad JSON',60000);
 assert.equal(failed.complete,false);assert.match(failed.notes[0],/not completed/);
 const partial=q.applyReview(rows,JSON.stringify({reviews:[{index:1,edits:[],checks:[]}]}));
 assert.equal(partial.complete,false);assert.match(partial.notes[0],/L1-Q2/);
 let called=false;const skipped=await q.finalReview(rows,context,async()=>{called=true;},1000);
 assert.equal(skipped.complete,false);assert.equal(called,false);
});
test('all placeholder variants flagged and specific attachments only, no generic guidance',()=>{
 const parts=q.placeholderParts('Report to [INSERT COUNCIL NAME], [INSERT], [CONFIRM: role] and [INSERT: borough name].');
 assert.deepEqual(parts.filter(x=>x.flag).map(x=>x.text),['[INSERT COUNCIL NAME]','[INSERT]','[CONFIRM: role]','[INSERT: borough name]']);
 const attachments=q.requiredAttachments([{ref:'MS1',question:'Explain training.\nSupporting documents to upload\nUpload the following as separate files.\n● Workforce structure and staffing model\n● Training matrix\n● Workforce contingency plan\nBuyer guidance: all bidders\n● Upload supporting documents only where they are asked for.'},{ref:'MS7',question:'Supporting documents to upload\n● Detailed mobilisation plan including a mobilisation timetable and risk register\nBuyer guidance: all bidders'},{ref:'MS2',question:'Buyer guidance:\n● Upload supporting documents only where they are asked for.'}]);
 assert.deepEqual(attachments,['MS1: Workforce structure and staffing model','MS1: Training matrix','MS1: Workforce contingency plan','MS7: Detailed mobilisation plan including a mobilisation timetable and risk register']);
});

test('V3 source index calculates an elapsed date interval, keeps original numerical requirements and rejects ambiguous dates',()=>{
 const source={spec:'Hospital discharge starts within 24 hours.\nComplaints: 90% within 10 working days.\nDefined neighbourhood footprint.',quality:'Award decision: 7 July 2027\nContract commencement: 1 September 2027',scoring:'Score 4 requires robust evidence.'};
 const index=q.sourceFactIndex(source);
 assert.equal(index.interval.days,56);assert.equal(index.interval.weeks,8);
 assert.ok(index.facts.some(f=>f.quote.includes('90% within 10 working days')));
 assert.equal(q.sourceFactIndex({...source,quality:source.quality+'\nAward decision: 14 July 2027'}).interval,null);
 assert.equal(q.sourceFactIndex({...source,quality:'Award decision: 31 February 2027\nContract commencement: 1 September 2027'}).interval,null);
});
test('V3 never releases cut-off or over-limit text, and validates a corrected answer independently',async()=>{
 const row={ref:'MS7',question:'Explain mobilisation',answer:'We mobilise in ten weeks and',wordLimit:18};
 let calls=0;
 const result=await q.auditQuestion(row,async(prompt)=>{
  calls++;
  assert.match(prompt,/Explain mobilisation/);
  if(calls===1)return JSON.stringify({score:'2/5',coverage:[{criterion:'Mobilisation',status:'missing'}],issues:['Incomplete and inaccurate timeline'],replacement:'We plan mobilisation over eight weeks, with readiness checked before the start date.',checks:[]});
  assert.match(prompt,/eight weeks/);
  return JSON.stringify({score:'4/5',coverage:[{criterion:'Mobilisation',status:'covered'}],issues:[],replacement:null,checks:[]});
 },()=>120000);
 assert.equal(calls,2);assert.equal(result.score,'4/5');assert.equal(q.answerIntegrity(row.answer,row.wordLimit),'');
 assert.equal(q.answerIntegrity('The plan includes',10),'Answer does not end in complete sentence punctuation');
 assert.equal(q.answerIntegrity('One two three.',2),'Word limit exceeded');
});
test('V3 retries invalid model JSON; rejects fabricated pass with missing subpoints and reports genuine client evidence checks',async()=>{
 const row={ref:'MS1',question:'How will you recruit?',answer:'We recruit locally. [CONFIRM: vacancy rate].',wordLimit:20};let calls=0;
 const result=await q.auditQuestion(row,async()=>{
  if(++calls===1)return '{bad';
  return JSON.stringify({score:'3/5',coverage:[{criterion:'Recruitment evidence',status:'confirmation'}],issues:[],replacement:null,checks:['Confirm vacancy rate']});
 },()=>120000);
 assert.equal(calls,2);assert.deepEqual(result.notes,['Confirm vacancy rate']);
 await assert.rejects(q.auditQuestion(row,async()=>JSON.stringify({score:'5/5',coverage:[{criterion:'Vacancy',status:'missing'}],issues:[],replacement:null,checks:[]}),()=>120000),/no correction/);
 await assert.rejects(q.auditQuestion(row,async()=>{throw Error('should not call')},()=>0),/budget/);
});
test('V3 compact cross review requires explicit coverage of every answer and retains indexed findings',async()=>{
 let calls=0;const rows=sample();
 const r=await q.crossAudit(rows,async(prompt)=>{
  assert.match(prompt,/2019/);assert.match(prompt,/4 hours/);
  if(++calls===1)return JSON.stringify({reviewed:[1],issues:[],checks:[]});
  return JSON.stringify({reviewed:[1,2],issues:[{index:2,detail:'Check urgent package SLA'}],checks:[]});
 },()=>100000);
 assert.equal(calls,2);assert.equal(r.issues[0].index,2);
 await assert.rejects(q.crossAudit(rows,async()=>'{bad',()=>100000),/unavailable/);
});
