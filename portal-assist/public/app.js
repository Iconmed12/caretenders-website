'use strict';
const $=id=>document.getElementById(id);
let active=false,mode='fixture',busy=false,drafts=[],scanId=null,selected=new Set();
async function api(path,body){
 const r=await fetch('/api/'+path,{method:body===undefined?'GET':'POST',headers:body===undefined?{}:{'Content-Type':'application/json'},...(body===undefined?{}:{body:JSON.stringify(body)}),cache:'no-store'});
 const data=await r.json();if(!r.ok)throw Error(data.error||'Request failed');return data;
}
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;}
function paint(){
 $('start').disabled=busy||active;$('close').disabled=busy||!active;$('scan').disabled=busy||!active;$('refresh').disabled=busy||!active;$('apply').disabled=busy||!active||!scanId||!selected.size;
 $('select-all').disabled=busy||!drafts.some(d=>d.status==='ready');$('select-all').checked=!!drafts.filter(d=>d.status==='ready').length&&drafts.filter(d=>d.status==='ready').every(d=>selected.has(d.id));
 $('select-all').indeterminate=selected.size>0&&!$('select-all').checked;
 $('selection-count').textContent=selected.size+' selected';
 $('ready').textContent=drafts.filter(d=>d.status==='ready').length;$('filled').textContent=drafts.filter(d=>d.status==='existing').length;$('manual').textContent=drafts.filter(d=>['manual','missing'].includes(d.status)).length;
 $('connection').textContent=active?'Session active':'Not connected';$('connection').classList.toggle('connected',active);
 $('mode').textContent=mode==='browser'?'Isolated Chromium session · synthetic portal only':'Fixture simulation · no live browser or procurement account connected';
 $('portal-caption').textContent=mode==='browser'?'Isolated browser preview · synthetic PSQ':'Sample questionnaire preview · simulation';
}
function render(){
 const root=$('answers');root.replaceChildren();
 if(!drafts.length){root.append(el('p','empty','Scan the questionnaire to see evidence-backed drafts.'));paint();return;}
 for(const d of drafts){
  const row=el('div','answer'),col=el('div');
  if(d.status==='ready'){
   const checkbox=el('input');checkbox.type='checkbox';checkbox.checked=selected.has(d.id);checkbox.setAttribute('aria-label','Approve '+d.label);checkbox.disabled=busy;checkbox.addEventListener('change',()=>{if(checkbox.checked)selected.add(d.id);else selected.delete(d.id);paint();});row.append(checkbox);
  }else row.append(el('span','',d.status==='existing'?'✓':''));
  col.append(el('h3','',d.label),el('p','',d.section));
  const labels={ready:'Evidence found',existing:'Already answered',manual:'Manual review',missing:'Evidence missing'};
  col.append(el('span','badge '+d.status,labels[d.status]||d.status));
  if(d.answer)col.append(el('p','answer-value',d.answer),el('p','source',d.source+' · '+d.reference));else col.append(el('p','',d.reason));
  row.append(col);root.append(row);
 }
 paint();
}
function preview(){
 const root=$('preview');root.replaceChildren();
 if(!active){const box=el('div','placeholder');box.append(el('h3','','No active session'),el('p','','Start a test session to open the sample questionnaire.'));root.append(box);return;}
 const src='/api/preview?v='+Date.now();
 if(mode==='browser'){const img=el('img');img.alt='Isolated test portal screenshot';img.src=src;root.append(img);}else{const frame=el('iframe');frame.title='Synthetic questionnaire preview';frame.sandbox='';frame.src=src;root.append(frame);}
}
async function run(work){
 if(busy)return;busy=true;$('error').hidden=true;render();
 try{await work();}catch(e){$('error').textContent=e.message;$('error').hidden=false;}
 finally{busy=false;render();}
}
async function scan(){const d=await api('scan',{});drafts=d.drafts;scanId=d.scanId;selected.clear();$('result').textContent='';}
$('start').onclick=()=>run(async()=>{const d=await api('start',{});active=d.active;mode=d.mode;drafts=[];selected.clear();scanId=null;preview();await scan();});
$('close').onclick=()=>run(async()=>{await api('close',{});active=false;drafts=[];selected.clear();scanId=null;$('result').textContent='';preview();});
$('scan').onclick=()=>run(scan);
$('refresh').onclick=()=>preview();
$('select-all').onchange=()=>{selected=$('select-all').checked?new Set(drafts.filter(d=>d.status==='ready').map(d=>d.id)):new Set();render();};
$('apply').onclick=()=>run(async()=>{const d=await api('apply',{scanId,selected:[...selected]});const good=d.results.filter(r=>r.ok).length;drafts=d.drafts;scanId=d.scanId;selected.clear();$('result').textContent=good+' draft answer'+(good===1?'':'s')+' populated and verified. '+(d.results.length-good)+' not filled.';preview();});
run(async()=>{const d=await api('status');mode=d.mode;active=d.active;if(active){preview();await scan();}});
