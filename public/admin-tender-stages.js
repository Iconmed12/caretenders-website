// Stage configuration and explicit stage/lot tags for internal source material.
function stageTender(){return allTenders.find(t=>t.id===document.getElementById('canaTenderSelect').value);}
function stageMode(){return document.getElementById('stage-mode')?.value==='multi';}
function renderStageSettings(t){
  var panel=document.getElementById('stage-settings');
  if(!panel)return;
  var stages=t?.tender_stages;
  panel.innerHTML='<div style="font-weight:600;margin-bottom:10px">Procurement stages</div><label for="stage-mode">Tender type</label> <select id="stage-mode" style="padding:8px"><option value="single">Single-stage</option><option value="multi">Two-stage</option></select><div id="stage-dates" style="margin-top:12px"></div>';
  document.getElementById('stage-mode').value=Array.isArray(stages)?'multi':'single';
  var dates=document.getElementById('stage-dates');
  for(var id of ['stage1','stage2']){
    var found=(stages||[]).find(x=>x.id===id)||{};
    var box=document.createElement('div');
    box.style.cssText='border:1px solid #e0e6eb;border-radius:8px;padding:12px;margin-bottom:10px';
    box.innerHTML='<strong>'+(id==='stage1'?'Stage 1: Selection questionnaire':'Stage 2: Quality responses')+'</strong><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(190px,1fr));gap:10px;margin:10px 0"><label>Opens (UK time)<input id="'+id+'-opens" type="datetime-local" style="display:block;width:100%;padding:8px"></label><label>Closes (UK time)<input id="'+id+'-closes" type="datetime-local" style="display:block;width:100%;padding:8px"></label></div><label><input id="'+id+'-enabled" type="checkbox"> Enable generation during these dates</label>';
    dates.appendChild(box);
    document.getElementById(id+'-opens').value=found.opens||'';
    document.getElementById(id+'-closes').value=found.closes||'';
    document.getElementById(id+'-enabled').checked=found.enabled===true;
  }
  var tip=document.createElement('p');tip.style.cssText='font-size:.8rem;color:#64748b;margin:6px 0';tip.textContent='Leave unconfirmed dates blank and disable that stage. Assign each question and source document to its stage and applicable lots. Stage 2 does not require any previous generation or qualification tracking.';dates.appendChild(tip);
  dates.hidden=!stageMode();
  document.getElementById('stage-mode').onchange=()=>{
    dates.hidden=!stageMode();
    document.querySelectorAll('.stage-tag').forEach(el=>el.hidden=!stageMode());
    if(typeof refreshQuestionStageView==='function')refreshQuestionStageView();
  };
}
function readStageSettings(){
  if(!stageMode())return null;
  return ['stage1','stage2'].map(id=>({id,opens:document.getElementById(id+'-opens').value,closes:document.getElementById(id+'-closes').value,enabled:document.getElementById(id+'-enabled').checked}));
}
function stageTag(item,isQuestion){
  item=item||{};
  var wrapper=document.createElement('div');wrapper.className='stage-tag';
  wrapper.hidden=!stageMode();wrapper.style.cssText='margin-top:8px;flex-basis:100%;font-size:.78rem';
  var stage=document.createElement('select');stage.className='stage-value';
  var options=[['','Unassigned (not used)'],['stage1','Stage 1'],['stage2','Stage 2']];
  if(!isQuestion)options.push(['both','Both stages']);
  options.forEach(([value,label])=>{var o=document.createElement('option');o.value=value;o.textContent=label;stage.appendChild(o);});
  stage.value=item.stage||'';
  var sl=document.createElement('label');sl.textContent='Stage ';sl.appendChild(stage);wrapper.appendChild(sl);
  var lots=stageTender()?.lots||[];
  var lotBox=document.createElement('div');lotBox.className='stage-lots';lotBox.style.cssText='display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,180px),1fr));gap:6px 10px;margin:10px 0';
  if(lots.length){
    var label=document.createElement('div');label.style.cssText='grid-column:1/-1;font-weight:600';label.textContent='Applicable lots (none selected = all lots)';lotBox.appendChild(label);
    lots.forEach(l=>{var lab=document.createElement('label');lab.style.cssText='display:flex;align-items:flex-start;gap:6px;white-space:normal;overflow-wrap:anywhere';var cb=document.createElement('input');cb.type='checkbox';cb.style.cssText='flex:none;margin-top:2px';cb.value=String(l.ref||'');cb.checked=Array.isArray(item.lotRefs)&&item.lotRefs.includes(cb.value);lab.appendChild(cb);lab.appendChild(document.createTextNode(' '+l.name));lotBox.appendChild(lab);});
  }
  wrapper.appendChild(lotBox);
  if(isQuestion){
    var ref=document.createElement('input');ref.placeholder='Question reference';ref.className='stage-ref';ref.value=item.ref||'';
    var type=document.createElement('select');type.className='stage-answer';
    [['manual','Customer completes'],['narrative','Cana writes narrative'],['profile','Draft from verified profile']].forEach(([v,t])=>{var o=document.createElement('option');o.value=v;o.textContent=t;type.appendChild(o);});
    type.value=item.answerType||'manual';
    var profile=document.createElement('select');profile.className='stage-profile';
    [['','Select profile field'],['company_name','Company name'],['company_number','Company number'],['registered_address','Registered address'],['vat_number','VAT number'],['company_type','Company type'],['founded_year','Year founded'],['cqc_status','CQC status'],['cqc_provider_id','CQC provider ID'],['ico_number','ICO number'],['services','Services'],['experience','Experience'],['accreditations','Accreditations'],['total_staff','Staff size']].forEach(([v,t])=>{var o=document.createElement('option');o.value=v;o.textContent=t;profile.appendChild(o);});
    profile.value=item.profileKey||'';
    var meta=document.createElement('div');meta.style.cssText='display:flex;gap:8px;flex-wrap:wrap';meta.append(ref,type,profile);wrapper.appendChild(meta);
    function sync(){profile.style.display=type.value==='profile'?'':'none';}
    stage.onchange=()=>{type.value=stage.value==='stage2'?'narrative':'manual';sync();};type.onchange=sync;sync();
  }
  return wrapper;
}
function readStageTag(el){
  if(!el)return {};
  var ret={stage:el.querySelector('.stage-value').value,lotRefs:Array.from(el.querySelectorAll('.stage-lots input:checked')).map(x=>x.value)};
  if(el.querySelector('.stage-ref'))Object.assign(ret,{ref:el.querySelector('.stage-ref').value.trim(),answerType:el.querySelector('.stage-answer').value,profileKey:el.querySelector('.stage-profile').value});
  return ret;
}
function syncDocTag(el,file){var tag=stageTag(file,false);tag.addEventListener('change',()=>Object.assign(file,readStageTag(tag)));el.appendChild(tag);}
