const test=require('node:test');
const assert=require('node:assert/strict');
const JSZip=require('jszip');
const {buildBidDocument,splitQuestion,answerLines}=require('../netlify/functions/_bid-document');
test('Word template separates exact metadata, question, guidance, attachments and supplier response',async()=>{
 const guidance='Buyer guidance: All bidders must anonymise examples.\nDo not exceed the word limit.';
 const questions=[
 {ref:'MS1',question:'Workforce, Fair Pay and Ethical Care\n\nExplain recruitment.\nExplain retention.\nSupporting documents to upload\n● Training matrix\n'+guidance,scoring:'15%',wordLimit:'1,000',lotRefs:['1','2']},
 {ref:'MS2',question:'Explain governance.\n'+guidance,scoring:'20%',wordLimit:'750',lotRefs:['1']}];
 const responses=[{question:'MS1 | '+questions[0].question,answer:'Recruitment\n\nWe recruit responsibly. [INSERT COUNCIL NAME]',wordCount:7,wordLimit:1000},{answer:'We monitor quality.',wordCount:3,wordLimit:750}];
 const b=await buildBidDocument({tender:{title:'Homecare Framework | Stage 2',org:'Council',lots:[{ref:'1',name:'Homecare'},{ref:'2',name:'Reablement'}]},clientName:'Test Company',lotName:'Homecare',questions,responses,attachmentNotes:['MS1: Training matrix'],auditNotes:['MS2: Confirm records']});
 const zip=await JSZip.loadAsync(b);
 const xml=await zip.file('word/document.xml').async('string');
 assert.match(xml,/MS1 \| Workforce, Fair Pay and Ethical Care/);
 assert.match(xml,/Weighting \/ scoring: 15%/);
 assert.match(xml,/Word limit: 1,000/);
 assert.match(xml,/Applicable lots: Lot 1 - Homecare; Lot 2 - Reablement/);
 assert.match(xml,/Explain recruitment\./);
 assert.match(xml,/Explain retention\./);
 assert.equal((xml.match(/All bidders must anonymise examples/g)||[]).length,1);
 assert.equal((xml.match(/Supplier response/g)||[]).length,2);
 assert.match(xml,/Supporting documents checklist/);
 assert.match(xml,/Checks before submission/);
 assert.match(xml,/w:pageBreakBefore/);
 assert.match(xml,/w:color w:val="C00000"[^]*?\[INSERT COUNCIL NAME\]/);
 assert.match(await zip.file('word/footer1.xml').async('string'),/PAGE/);
 assert.equal(splitQuestion(questions[0].question).support,'Supporting documents to upload\n● Training matrix');
});
test('long paragraphs split only at existing sentence boundaries, preserving text and placeholders',()=>{
 const sentence='We implement safe delivery arrangements and review performance weekly.';
 const text=Array(25).fill(sentence).join(' ')+' [CONFIRM: current figures]';
 const lines=answerLines(text);
 assert.ok(lines.length>1);assert.equal(lines.join(' '),text);
});
