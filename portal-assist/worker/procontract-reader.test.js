'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {parseIndex,inspectQuestion,classifyQuestion,classifyAttachment}=require('./procontract-reader');
const scope={responseId:'11111111-1111-4111-8111-111111111111',evaluationId:'22222222-2222-4222-8222-222222222222',rfxId:'33333333-3333-4333-8333-333333333333'};
const id='44444444-4444-4444-8444-444444444444';
const url='https://procontract.due-north.com/Supplier/EvaluationResponse/AnswerQuestion?'+new URLSearchParams({questionId:id,rfxResponseId:scope.responseId,evaluationId:scope.evaluationId,returnPage:scope.rfxId});
const row={href:url,label:'1.1 Supplier name',section:'Preliminary questions'};
test('question routes are locked to selected response, evaluation, activity and origin',()=>{
  assert.equal(parseIndex([row],scope)[0].id,id);
  assert.throws(()=>parseIndex([{...row,href:url.replace('procontract.due-north.com','example.com')}],scope));
  assert.throws(()=>parseIndex([{...row,href:url.replace(scope.responseId,scope.rfxId)}],scope));
  assert.throws(()=>parseIndex([row,row],scope));
});
test('observed single textarea is a candidate, not yet an approved mapping',()=>{
  const result=inspectQuestion({url,label:'Supplier name',controls:[{id:'text-answer',tag:'textarea',enabled:true}],hasExisting:true},scope,parseIndex([row],scope)[0]);
  assert.equal(result.type,'textarea');assert.equal(result.hasExisting,true);
  assert.equal(result.verifiedMapping,false);assert.equal(result.classification,'answer-candidate');
});
test('observed attachment question is a candidate; compound controls fail closed',()=>{
  const r={...row,label:'2.1 Business continuity plan',section:'Project questions'};
  const detail={url,label:'Business continuity plan',controls:[{id:'uploadFile-AttachmentAnswer_Public',tag:'a',enabled:true}]};
  assert.equal(inspectQuestion(detail,scope,parseIndex([r],scope)[0]).classification,'evidence-candidate');
  assert.equal(inspectQuestion({...detail,controls:[...detail.controls,{id:'other',tag:'input',enabled:true}]},scope,parseIndex([r],scope)[0]).classification,'manual');
  assert.throws(()=>inspectQuestion({...detail,label:'Different question'},scope,parseIndex([r],scope)[0]));
});
test('AI usage, signature, exclusions, legal commitments and payment questions remain manual',()=>{
  for(const label of ['AI-assisted tender responses','Artificial Intelligence and Machine Learning Tool Usage','Signed','Debarment list','Self-certify compliance','Can you commit to obtain insurance?','Payment terms','Form of tender']) {
    assert.equal(classifyQuestion({label,type:'textarea'}),'manual',label);
  }
  assert.equal(classifyQuestion({label:'Date',section:'5 Confirmations',type:'textarea'}),'manual');
});
test('quality PDF is a source, not a finished response; protected documents stay manual',()=>{
  assert.equal(classifyAttachment('Quality Questions and Supplier Response.pdf'),'quality-pdf-source');
  assert.equal(classifyAttachment('Quality Response.docx'),'quality-word');
  assert.equal(classifyAttachment('Procurement Specific Questionnaire.docx'),'psq-word');
  for(const f of ['Financial Submission.xlsx','Form of Tender.docx','Non-Collusion Certificate.docx','Contractual Undertaking.docx','Conflict of Interest Declaration.docx']) assert.equal(classifyAttachment(f),'manual');
});
