const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const d = require('../netlify/functions/_draft-delivery');
test('only Cana-authored attachments can be sent', () => {
  assert.deepEqual(d.authoredAttachments('QUALITY','PSQ'), [
    {filename:'Cana_Tender_Responses_Draft.docx',content:'QUALITY'},
    {filename:'Cana_PSQ_Draft_Answers.docx',content:'PSQ'}
  ]);
  assert.equal(d.authoredAttachments('QUALITY',null).length,1);
  assert.deepEqual(d.authoredAttachments(null,null),[]);
});
test('portal links, dates and notes are safe and never include buyer file contents', () => {
  const t={deadline:'2027-01-31',completion_docs:[{data:'SECRET_BUYER_FILE'}],submission_portal:{name:'<img>',url:'https://example.org/notice?a=1&b=2',interest_deadline:'2027-01-21T10:00',submission_deadline:'2027-01-31T12:00',originalFile:'SECRET'}};
  const p=d.portalInfo(t);
  assert.deepEqual(Object.keys(p),['name','url','interest_deadline','submission_deadline']);
  const html=d.submissionHtml(t,true);
  assert.match(html,/21\/01\/2027 at 10:00 UK time/);
  assert.match(html,/31\/01\/2027 at 12:00 UK time/);
  assert.match(html,/&lt;img&gt;/);
  assert.match(html,/clarifications/);
  assert.match(html,/Central Digital Platform/);
  assert.doesNotMatch(html,/SECRET|<img>/);
});
test('date-only deadlines do not imply midnight; invalid dates and non-HTTPS links are excluded', () => {
  assert.equal(d.validLocal('2027-02-30T10:00'),'');
  assert.equal(d.formatDeadline('2027-01-21'),'21/01/2027 (check exact time on portal)');
  assert.equal(d.safeUrl('javascript:alert(1)'),'');
  assert.equal(d.safeUrl('https://user:secret@host.test'),'');
  assert.match(d.submissionHtml({},false),/No PSQ draft is attached/);
});
const sq={sections:[{title:'Supplier',fields:[
  {id:'1',question:'Company name',field_type:'auto_fill',profile_key:'company_name'},
  {id:'2',question:'Company number',field_type:'auto_fill',profile_key:'company_number'},
  {id:'3',question:'Confirm no exclusion grounds',field_type:'auto_fill',profile_key:'company_name'},
  {id:'4',question:'Describe technical ability',field_type:'ai_draft'},
  {id:'5',question:'Do you hold insurance?',field_type:'ai_draft'},
  {id:'6',question:'Pricing schedule',field_type:'ai_draft'},
  {id:'7',question:'Signatory',field_type:'client_confirm'}
]}]};
test('PSQ uses existing profile fields; declarations, pricing and missing facts require human review',()=>{
  const rows=d.psqRows(sq,{company_name:'Example company'});
  assert.equal(rows[0].answer,'Example company');
  assert.match(rows[1].answer,/CONFIRM/);
  for(const i of [2,4,5,6]) {assert.equal(rows[i].kind,'manual');assert.match(rows[i].answer,/CONFIRM/);}
  assert.equal(rows[3].kind,'narrative');
});
test('AI draft only receives permitted narrative questions and missing responses remain flagged',async()=>{
  let calls=0;
  const rows=await d.draftPsqRows(sq,{company_name:'Example'},'Evidence',async(prompt)=>{
    calls++;assert.match(prompt,/Describe technical ability/);assert.doesNotMatch(prompt,/Signatory|Pricing schedule|exclusion grounds/);
    return JSON.stringify([{index:3,answer:'Draft narrative'},{index:2,answer:'False declaration'}]);
  });
  assert.equal(calls,1);assert.equal(rows[3].answer,'Draft narrative');assert.match(rows[2].answer,/CONFIRM/);
  const failed=await d.draftPsqRows(sq,{},'',async()=>{throw Error('offline')});
  assert.match(failed[3].answer,/CONFIRM/);
  assert.deepEqual(await d.draftPsqRows(null,{},'',async()=>{throw Error('not called')}),[]);
});
test('member API never selects source file columns; raw buyer attachments cannot reach delivery',()=>{
  const read=p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8');
  const pack=read('netlify/functions/get-delivery-pack.js');
  assert.match(pack,/select\('id,title,deadline,submission_portal,link,source_url'\)/);
  assert.match(pack,/completion_docs: \[\]/);
  const gen=read('netlify/functions/generate-cana-background.js');
  assert.match(gen,/authoredAttachments\(docBase64, sqDocBase64\)/);
  assert.doesNotMatch(gen,/completion_docs|JSZip|SQ_Completed/);
  assert.match(gen,/submissionHtml\(tender, !!sqDocBase64\)/);
});

test('mocked PSQ-only generation sends a Cana draft, never the buyer attachment', async () => {
  const vm = require('node:vm');
  const genPath = path.join(__dirname,'../netlify/functions/generate-cana-background.js');
  const source = fs.readFileSync(genPath,'utf8');
  const emails=[], statuses=[];
  const tender={id:'T-1',title:'Example tender',category:'care',deadline:'2027-01-21',
    cana_questions:[],sq_data:sq,completion_docs:[{fileName:'buyer.docx',data:'BUYER_PRIVATE'}]};
  const job={id:'job1',client_email:'example@example.com',request_user_id:'user1',request_payload:{tenderId:'T-1',companyDetails:{name:'Example',email:'example@example.com'}}};
  const response=(data)=>({ok:true,status:200,json:async()=>data,text:async()=>JSON.stringify(data)});
  const fetch=async(url,opts={})=>{
    if(url.includes('status=eq.pending')) return response([job]);
    if(url.includes('cana_jobs?id=eq.')) { statuses.push(JSON.parse(opts.body).status);return response([]); }
    if(url.includes('app_config')) return response([{value:{paused:false,daily_budget_pennies:10000}}]);
    if(url.includes('/ai_usage')) return response([]);
    if(url.includes('/tenders?')) return response([tender]);
    if(url.includes('/cana_knowledge')) return response([{}]);
    if(url.includes('/vault_documents?')) return response([]);
    if(url.includes('anthropic.com')) {
      const b=JSON.parse(opts.body);
      return response({content:[{type:'text',text:b.model.includes('haiku')?'[{"index":3,"answer":"Draft narrative"}]':'No local research'}],usage:{}});
    }
    if(url.includes('resend.com')) {emails.push(JSON.parse(opts.body));return response({id:'email'});}
    throw Error('Unexpected mock request: '+url);
  };
  const mod={exports:{}};
  const requireHere=(name)=>name==='./_membership'?{enterpriseSeatOwner:async()=>null,companyProfileByUser:async()=>({company_name:'Example'})}:name==='./_draft-delivery'?d:name==='./_tender-stages'?require('../netlify/functions/_tender-stages'):name==='./_bid-quality'?require('../netlify/functions/_bid-quality'):name==='./_bid-document'?require('../netlify/functions/_bid-document'):require(name);
  vm.runInNewContext(source,{require:requireHere,exports:mod.exports,module:mod,fetch,process:{env:{SUPABASE_SERVICE_KEY:'test',RESEND_API_KEY:'test',ANTHROPIC_API_KEY:'test'}},console:{log(){},error(){}},Buffer,URL,Intl,Date,AbortSignal});
  await mod.exports.handler({body:JSON.stringify({jobId:'job1'})});
  assert.equal(emails.length,2);
  for(const email of emails) {
    assert.deepEqual(email.attachments.map(a=>a.filename),['Cana_PSQ_Draft_Answers.docx']);
    assert.doesNotMatch(JSON.stringify(email),/BUYER_PRIVATE|buyer.docx/);
    assert.match(email.html,/draft answers/);
  }
  assert.equal(statuses.at(-1),'complete');
});
