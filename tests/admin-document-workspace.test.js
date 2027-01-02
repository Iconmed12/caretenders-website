const test = require('node:test');
const assert = require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const read=p=>fs.readFileSync(require('node:path').join(__dirname,'..',p),'utf8');

test('three upload cards only, reference reading, manual question entry and submission details',()=>{
  const html=read('public/admin.html');
  const docs=html.split('data-cp="docs"')[1].split('<!-- /docs panel -->')[0];
  assert.deepEqual([...docs.matchAll(/class="cana-drop-zone" id="([^"]+)"/g)].map(m=>m[1]),['qualityDrop','specDrop','scoringDrop']);
  assert.match(docs,/>ITT</);
  assert.match(docs,/handleCanaDoc\('quality',this.files\)/);
  assert.doesNotMatch(docs,/handleSq|Extract questions|Question source documents/);
  assert.match(html,/data-ct="pack"[^>]*>Submission details/);
  const submission=html.split('data-cp="pack"')[1].split('<!-- /pack panel -->')[0];
  assert.doesNotMatch(submission,/type="file"|deliveryDrop|completion documents/);
  for(const id of ['deliveryPortalName','deliveryPortalUrl','deliveryInterestDeadline','deliverySubmissionDeadline'])assert.match(submission,new RegExp('id="'+id+'"'));
});
test('portal save updates only portal fields and preserves existing stored files',async()=>{
  const savedDocs=[{fileName:'old.docx',data:'preserved'}];
  const tender={id:'T',completion_docs:savedDocs,submission_portal:{name:'ProContract (Proactis)',url:'https://example.org/old',interest_deadline:'2027-01-21T10:00',submission_deadline:'2027-01-21T12:00'}};
  const elements=Object.fromEntries(['deliveryPortalName','deliveryPortalUrl','deliveryInterestDeadline','deliverySubmissionDeadline','canaTenderSelect','deliverySaved'].map(id=>[id,{value:'',style:{}}]));
  elements.canaTenderSelect.value='T';
  let request;
  const ctx={allTenders:[tender],document:{getElementById:id=>elements[id]},API:'/api',adminHeaders:x=>x,showToast:()=>{},setTimeout:()=>{},fetch:async(url,opts)=>{request=JSON.parse(opts.body);return {ok:true,json:async()=>({ok:true})};}};
  vm.createContext(ctx);vm.runInContext(read('public/admin-delivery.js'),ctx);
  ctx.loadSubmissionDetails(tender);
  assert.equal(elements.deliveryPortalUrl.value,'https://example.org/old');
  assert.equal(elements.deliveryInterestDeadline.value,'2027-01-21T10:00');
  elements.deliveryPortalUrl.value='https://example.org/new';
  await ctx.saveSubmissionDetails();
  assert.deepEqual(Object.keys(request.fields),['submission_portal']);
  assert.equal(request.fields.submission_portal.url,'https://example.org/new');
  assert.equal(request.fields.submission_portal.submission_deadline,'2027-01-21T12:00');
  assert.equal(tender.completion_docs,savedDocs);
});
test('reference uploads do not count as manually entered questions',()=>{
  const list=read('netlify/functions/get-tenders.js');
  assert.match(list,/questions: qCount > 0/);
  assert.match(read('public/admin-cana-docs.js'),/hasQuestions = f.questions === true/);
});
