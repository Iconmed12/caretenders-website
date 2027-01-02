const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {handler}=require('../netlify/functions/extract-questions');
test('old question-extraction route is retired without contacting an AI model',async()=>{
 const result=await handler({httpMethod:'POST',body:JSON.stringify({text:'Test question'})});
 assert.equal(result.statusCode,410);
 assert.match(JSON.parse(result.body).error,/Enter each question/);
 const docs=fs.readFileSync(path.join(__dirname,'../public/admin-cana-docs.js'),'utf8');
 assert.doesNotMatch(docs,/extract-questions|extractSavedQuestions|Detecting questions automatically/);
});
test('manual stage tabs retain both stages and save every row',()=>{
 const vm=require('node:vm');
 class El{
  constructor(tag){this.tagName=tag;this.children=[];this.style={};this.dataset={};this.hidden=false;this.value='';this.textContent='';this.className='';this.checked=false;this.listeners={};}
  appendChild(e){this.children.push(e);e.parent=this;return e;}
  append(...es){es.forEach(e=>this.appendChild(e));}
  replaceChildren(){this.children=[];}
  set innerHTML(v){this.children=[];}
  setAttribute(){}
  addEventListener(name,fn){(this.listeners[name]||(this.listeners[name]=[])).push(fn);}
  remove(){this.parent.children=this.parent.children.filter(x=>x!==this);}
  focus(){}
  querySelector(sel){return this.querySelectorAll(sel)[0]||null;}
  querySelectorAll(sel){
    const all=[];function walk(el){for(const c of el.children||[]){all.push(c);walk(c);}}walk(this);
    if(sel==='.stage-lots input:checked')return all.filter(e=>e.tagName==='input'&&e.checked&&e.parent?.parent?.className==='stage-lots');
    return all.filter(e=>sel.startsWith('.')?e.className===sel.slice(1):e.tagName===sel);
  }
 }
 const els=Object.fromEntries(['canaQuestionsBuilder','question-stage-tabs','question-stage-heading','question-stage-help','add-cana-question-btn','add-cana-question-label','canaQuestionsEmpty','stage-mode','canaTenderSelect'].map(id=>[id,new El('div')]));
 els['stage-mode'].value='multi';els['canaTenderSelect'].value='T1';
 const ctx={document:{getElementById:id=>els[id]||null,createElement:t=>new El(t),createTextNode:t=>({textContent:t,children:[]})},allTenders:[{id:'T1',lots:[{ref:'1',name:'Homecare'},{ref:'2',name:'Reablement'}]}]};
 vm.createContext(ctx);
 for(const script of ['admin-tender-stages.js','admin-cana-questions.js'])vm.runInContext(fs.readFileSync(path.join(__dirname,'../public',script),'utf8'),ctx);
 const builder=els.canaQuestionsBuilder;
 ctx.buildCanaQuestionRows([]);
 ctx.addCanaQuestion();
 let row=builder.children[0];row.querySelector('textarea').value='Describe your experience';
 assert.equal(row.querySelector('.stage-answer'),null);assert.equal(row.querySelector('.stage-profile'),null);row.querySelector('.stage-ref').value='S1 Q1';
 row.querySelector('.stage-lots').querySelector('input').checked=true;
 ctx.selectQuestionStage('stage2');
 assert.equal(row.hidden,true);
 ctx.addCanaQuestion();
 const second=builder.children[1];second.querySelector('textarea').value='Explain proposed service delivery';
 second.querySelector('.stage-ref').value='S2 Q1';assert.equal(second.hidden,false);
 assert.equal(second.querySelector('.stage-answer'),null);
 const data=JSON.parse(JSON.stringify(ctx.getCanaQuestions()));
 assert.deepEqual(data.map(q=>[q.stage,q.question,q.answerType]),[['stage1','Describe your experience','narrative'],['stage2','Explain proposed service delivery','narrative']]);
 assert.deepEqual(data[0].lotRefs,['1']);
 ctx.selectQuestionStage('stage1');assert.equal(row.hidden,false);assert.equal(second.hidden,true);
 ctx.buildCanaQuestionRows(data);
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.getCanaQuestions())),data);
 const {stageContent}=require('../netlify/functions/_tender-stages');
 const t={cana_questions:data};
 assert.equal(stageContent(t,'stage1','1').psq.sections[0].fields[0].question,'Describe your experience');
 assert.deepEqual(stageContent(t,'stage2','1').questions.map(q=>q.question),['Explain proposed service delivery']);
 ctx.buildCanaQuestionRows([...data,{question:'Existing unassigned question'}]);
 ctx.selectQuestionStage('unassigned');
 assert.equal(builder.children[2].hidden,false);assert.equal(els['add-cana-question-btn'].disabled,true);
 els['stage-mode'].value='single';ctx.buildCanaQuestionRows([{question:'Single-stage quality question'}]);
 assert.equal(els['question-stage-tabs'].hidden,true);assert.equal(builder.children[0].hidden,false);
 const single=builder.children[0].querySelector('.stage-tag');
 assert.equal(single.hidden,false);
 assert.equal(single.querySelector('.stage-label').hidden,true);
 assert.equal(single.querySelector('.stage-label').style.display,'none');
 assert.equal(single.querySelector('.stage-lots').children.length,3);
 single.querySelector('.stage-lots').querySelector('input').checked=true;
 assert.equal(ctx.getCanaQuestions()[0].stage,'');
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.getCanaQuestions()[0].lotRefs)),['1']);
 const file={name:'Specification',text:'Reference material',stage:'both',lotRefs:['1']};
 const card=ctx.stageTag(file,false);
 assert.equal(card.hidden,false);
 assert.equal(card.querySelector('.stage-label').hidden,true);
 assert.equal(card.querySelector('.stage-lots').querySelector('input').checked,true);
 const docs={spec:[file]};
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.docsForStageSave(docs))),{spec:[{...file,stage:''}]});
 assert.equal(file.stage,'both');
 els['stage-mode'].value='multi';
 ctx.updateStageTagVisibility(card);
 assert.equal(card.querySelector('.stage-label').hidden,false);
 assert.equal(card.querySelector('.stage-value').value,'both');
 assert.equal(ctx.docsForStageSave(docs),docs);
 els['stage-mode'].value='single';ctx.allTenders[0].lots=[];
 const noLots=ctx.stageTag(file,false);
 assert.equal(noLots.hidden,true);
 assert.equal(noLots.style.display,'none');
});
