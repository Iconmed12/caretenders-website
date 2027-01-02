const test=require('node:test');
const assert=require('node:assert/strict');
const s=require('../netlify/functions/_tender-stages');
const d=require('../netlify/functions/_draft-delivery');
const {sheetRows}=require('../netlify/functions/_xlsx-text');
const config=s.validateStages([{id:'stage1',opens:'2027-01-01T09:00',closes:'2027-01-21T12:00',enabled:true},{id:'stage2',opens:'2027-02-05T09:00',closes:'2027-02-25T12:00',enabled:true}]);
const t={tender_stages:config,lots:[{name:'Lot A',ref:'1'},{name:'Lot B',ref:'2'}],cana_questions:[
  {stage:'stage1',lotRefs:[],question:'Company name',answerType:'profile',profileKey:'company_name'},
  {stage:'stage1',lotRefs:['1'],question:'Describe your experience',answerType:'narrative',ref:'PSQ 1',wordLimit:'500'},
  {stage:'stage1',lotRefs:[],question:'Confirm exclusions',answerType:'narrative'},
  {stage:'stage2',lotRefs:['2'],question:'Lot B quality',answerType:'narrative'},
  {stage:'stage2',lotRefs:['1'],question:'Lot A quality',answerType:'narrative'},
  {stage:'stage2',lotRefs:[],question:'Common quality',answerType:'narrative'},
  {stage:'stage2',lotRefs:[],question:'Price schedule',answerType:'manual'},
  {question:'Legacy unassigned',answerType:'narrative'}],
  cana_docs:{spec:[{stage:'both',lotRefs:['1'],text:'Specification for A'},{stage:'stage2',lotRefs:['2'],text:'Spec B'},{text:'Not assigned'}],scoring:[{stage:'stage2',lotRefs:[],text:'Scores'}]}};
const ms=v=>Date.parse(v+'Z');
test('independent stages, no qualification or previous job required',()=>{
  assert.equal(s.admit(t,'stage1',t.lots[0],ms('2027-01-02T10:00')).id,'stage1');
  assert.throws(()=>s.admit(t,'stage2',t.lots[0],ms('2027-01-02T10:00')),/not open/);
  assert.throws(()=>s.admit(t,'stage1',t.lots[0],ms('2027-01-21T12:00')),/not open/);
  assert.equal(s.admit(t,'stage2',t.lots[1],ms('2027-02-05T09:00')).id,'stage2');
  assert.throws(()=>s.admit(t,'stage2',null,ms('2027-02-05T09:00')),/Select a lot/);
  assert.throws(()=>s.admit(t,null,t.lots[0],ms('2027-02-05T09:00')),/Select a tender stage/);
  assert.equal(s.finished(t,ms('2027-02-25T12:00')),true);
  assert.equal(s.finished(t,ms('2027-01-22T12:00')),false);
});
test('independent stage schedules allow both stages to be open simultaneously',()=>{
  const overlap=s.validateStages([{...config[0]},{...config[1],opens:'2027-01-02T09:00'}]);
  const now=ms('2027-01-02T10:00');
  const both={...t,tender_stages:overlap};
  assert.deepEqual(s.publicStages(both,now).map(stage=>stage.state),['open','open']);
  assert.equal(s.admit(both,'stage1',both.lots[0],now).id,'stage1');
  assert.equal(s.admit(both,'stage2',both.lots[0],now).id,'stage2');
  assert.throws(()=>s.validateStages([{...config[0],closes:'2027-01-01T08:00'},config[1]]),/close after/);
  const earlyEnd={...both,tender_stages:s.validateStages([overlap[0],{...overlap[1],closes:'2027-01-03T12:00'}])};
  assert.equal(s.finished(earlyEnd,ms('2027-01-04T10:00')),false);
});
test('stage 1 writes narrative only; old profile fields excluded and legal declarations remain manual',()=>{
  const c=s.stageContent(t,'stage1','1');
  assert.equal(c.questions.length,0);assert.equal(c.ready,true);
  assert.deepEqual(d.psqRows(c.psq,{company_name:'Test company'}).map(r=>r.kind),['narrative','manual']);
  assert.equal(c.psq.sections[0].fields[0].wordLimit,'500');
});
test('stage 2 uses only its applicable questions and documents',()=>{
  const c=s.stageContent(t,'stage2','1');
  assert.deepEqual(c.questions.map(q=>q.question),['Lot A quality','Common quality']);
  assert.deepEqual(c.docs.spec.map(x=>x.text),['Specification for A']);
  assert.equal(c.psq,null);assert.equal(c.ready,true);
  const noSpec={...t,cana_docs:{scoring:t.cana_docs.scoring}};
  assert.throws(()=>s.admit(noSpec,'stage2',t.lots[0],ms('2027-02-05T09:00')),/not ready/);
});
test('UK summer time, invalid schedules and manual close',()=>{
  assert.equal(s.ukInstant('2027-07-01T12:00'),ms('2027-07-01T11:00'));
  assert.equal(s.ukInstant('2027-03-28T01:30'),null);
  assert.equal(s.ukInstant('2027-10-31T01:30'),null);
  assert.throws(()=>s.validateStages([{id:'stage1',enabled:true},{id:'stage2',enabled:false}]),/Both dates/);
  assert.equal(s.stageState({...config[0],enabled:false},ms('2027-01-02T10:00')),'unavailable');
  assert.equal(s.admit({},null,null),null);
  assert.throws(()=>s.admit({},'stage2',null),/single-stage/);
});
test('reads Excel cells, including shared strings and inline text, rather than ZIP bytes',()=>{
 const xml='<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>Health &amp; safety</t></is></c><c r="C1"><v>500</v></c></row></sheetData></worksheet>';
 assert.equal(sheetRows(xml,['Q1']),'A1: Q1 | B1: Health & safety | C1: 500');
});
test('binary/legacy truncated source not used in a multi-stage generation',()=>{
  const bad={...t,cana_docs:{spec:[{stage:'stage2',lotRefs:[],text:'a'.repeat(20000)}],scoring:t.cana_docs.scoring}};
  assert.equal(s.stageContent(bad,'stage2','1').ready,false);
});
test('real XLSX archive decode using JSZip, preserves row values',async()=>{
  const JSZip=require('jszip');const zip=new JSZip();
  zip.file('xl/sharedStrings.xml','<sst><si><t>Question &amp; reference</t></si></sst>');
  zip.file('xl/worksheets/sheet1.xml','<worksheet><sheetData><row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="inlineStr"><is><t>Technical experience</t></is></c></row></sheetData></worksheet>');
  const bin=await zip.generateAsync({type:'nodebuffer'});
  const contents=await require('../netlify/functions/_xlsx-text').xlsxText(bin);
  assert.match(contents,/A1: Question & reference \| B1: Technical experience/);
});
test('single-stage material ignores stage tags and respects explicit lot selection',()=>{
 const standalone={...t,tender_stages:null};
 const {questions,docs}=s.singleStageContent(standalone,'2');
 assert.deepEqual(questions.map(x=>x.question),['Company name','Confirm exclusions','Lot B quality','Common quality','Price schedule','Legacy unassigned']);
 assert.deepEqual(docs.spec.map(x=>x.text),['Spec B','Not assigned']);
 assert.equal(s.singleStageContent(standalone,null).questions.length,t.cana_questions.length);
 assert.equal(s.admit(standalone,null,t.lots[1]),null);
 assert.throws(()=>s.admit({...standalone,cana_questions:[{question:'Only lot A',lotRefs:['1']}]},null,t.lots[1]),/not ready/);
});
test('mocked standalone and staged delivery respect selected lot and stage, with actual Word files',async()=>{
  const vm=require('node:vm'), fs=require('node:fs'), JSZip=require('jszip');
  const source=fs.readFileSync(require.resolve('../netlify/functions/generate-cana-background'),'utf8');
  for(const stageId of ['stage1','stage2',null,'stage2-failed-review']){
    const failedReview=stageId==='stage2-failed-review';
    const emails=[],statuses=[],prompts=[];
    const tender={...t,id:'T-demo',category:'Domiciliary care',title:'Staged example',deadline:'2027-02-25'};
    if(!stageId){
      tender.tender_stages=null;
      tender.cana_questions=[{question:'Lot A quality',lotRefs:['1']},{question:'Lot B quality',lotRefs:['2']},{question:'Common quality'}];
    }
    const job={id:'job1',request_user_id:'user1',client_email:'example@example.com',request_payload:{tenderId:tender.id,stageId:failedReview?'stage2':stageId,lotName:'Lot A',lotRef:'1',companyDetails:{name:'Test company',email:'example@example.com'}}};
    const response=data=>({ok:true,status:200,json:async()=>data,text:async()=>JSON.stringify(data)});
    const fetch=async(url,opts={})=>{
      if(url.includes('status=eq.pending'))return response([job]);
      if(url.includes('cana_jobs?id=eq.')){statuses.push(JSON.parse(opts.body).status);return response([]);}
      if(url.includes('app_config'))return response([{value:{paused:false,daily_budget_pennies:10000}}]);
      if(url.includes('/ai_usage'))return response([]);
      if(url.includes('/tenders?'))return response([tender]);
      if(url.includes('/cana_knowledge'))return response([{}]);
      if(url.includes('/vault_documents?'))return response([]);
      if(url.includes('anthropic.com')){
        const b=JSON.parse(opts.body);prompts.push(JSON.stringify(b));
        if(b.messages[0].content.startsWith('CANA V3 INDEPENDENT QUESTION REVIEW')){
          if(failedReview)return response({content:[{type:'text',text:'invalid review'}],usage:{input_tokens:10,output_tokens:2}});
          const row=JSON.parse(b.messages[0].content.split('QUESTION AND ANSWER:\n')[1]);
          const revised=row.answer.includes('Updated service proposal');
          const data={score:'Not assessable',coverage:[{criterion:'Service proposal',status:'covered'}],issues:revised?[]:['Refine wording'],replacement:revised?null:row.answer.replace('Draft service proposal.','Updated service proposal [INSERT COUNCIL NAME].'),checks:['Confirm mobilisation evidence']};
          return response({content:[{type:'text',text:JSON.stringify(data)}],usage:{}});
        }
        if(b.messages[0].content.startsWith('CANA V3 CROSS-BID CONSISTENCY REVIEW')){
          const rows=JSON.parse(b.messages[0].content.split('ALL FINAL ANSWERS:\n')[1]);
          return response({content:[{type:'text',text:JSON.stringify({reviewed:rows.map(r=>r.index),issues:[],checks:[]})}],usage:{}});
        }
        const output=b.model.includes('haiku')?'[{"index":0,"answer":"We have verified experience."}]':'Draft service proposal. '.repeat(220);
        return response({content:[{type:'text',text:output}],usage:{}});
      }
      if(url.includes('resend.com')){emails.push(JSON.parse(opts.body));return response({id:'email'});}
      throw Error('Unexpected request '+url);
    };
    const mod={exports:{}};
    const rq=name=>name==='./_membership'?{enterpriseSeatOwner:async()=>null,companyProfileByUser:async()=>({company_name:'Test company'})}:name==='./_draft-delivery'?d:name==='./_tender-stages'?s:name==='./_bid-quality'?require('../netlify/functions/_bid-quality'):name==='./_bid-document'?require('../netlify/functions/_bid-document'):require(name);
    vm.runInNewContext(source,{require:rq,exports:mod.exports,module:mod,fetch,process:{env:{SUPABASE_SERVICE_KEY:'test',RESEND_API_KEY:'test',ANTHROPIC_API_KEY:'test'}},console:{log(){},error(){}},Buffer,URL,Intl,Date,AbortSignal});
    await mod.exports.handler({body:JSON.stringify({jobId:'job1'})});
    if(failedReview){assert.equal(statuses.at(-1),'error');assert.equal(emails.length,0);continue;}
    assert.equal(statuses.at(-1),'complete');assert.equal(emails.length,2);
    const a=emails[0].attachments;
    assert.deepEqual(a.map(x=>x.filename),[stageId==='stage1'?'Cana_PSQ_Draft_Answers.docx':'Cana_Tender_Responses_Draft.docx']);
    const zip=await JSZip.loadAsync(Buffer.from(a[0].content,'base64'));
    const xml=await zip.file('word/document.xml').async('string');
    if(stageId==='stage1'){
      assert.match(xml,/Describe your experience/);assert.match(xml,/We have verified experience/);assert.doesNotMatch(xml,/Lot A quality|Company name/);
      assert.doesNotMatch(prompts.join(' '),/Confirm exclusions|Lot A quality|Lot B quality/);
    } else {
      assert.match(xml,/Lot A quality/);assert.match(xml,/Common quality/);assert.match(xml,/Updated service proposal/);assert.match(xml,/Checks before submission/);assert.match(xml,/Confirm mobilisation evidence/);assert.match(xml,/C00000[^>]*[^]*?INSERT COUNCIL NAME/);assert.doesNotMatch(xml,/Lot B quality|Describe your experience/);
      if(!stageId){assert.match(prompts.join(' '),/Specification for A/);assert.doesNotMatch(prompts.join(' '),/Spec B|Lot B quality/);}
    }
  }
});
