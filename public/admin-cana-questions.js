// Cana, question builder, status bar, toast util. Split from admin-cana.js.

// Stage tabs filter the visible DOM only. All rows remain in the builder and
// getCanaQuestions serializes both stages on every save.
var activeQuestionStage='stage1', questionTenderId=null;
function questionRowStage(row){return row.querySelector('.stage-value')?.value||'unassigned';}
function selectQuestionStage(stage){
  if(!['stage1','stage2','unassigned'].includes(stage))return;
  activeQuestionStage=stage;refreshQuestionStageView();
}
function refreshQuestionStageView(){
  var builder=document.getElementById('canaQuestionsBuilder');
  var tabs=document.getElementById('question-stage-tabs');
  var heading=document.getElementById('question-stage-heading');
  var help=document.getElementById('question-stage-help');
  var add=document.getElementById('add-cana-question-btn');
  var empty=document.getElementById('canaQuestionsEmpty');
  if(!builder||!tabs)return;
  var multi=stageMode(),rows=Array.from(builder.children),counts={stage1:0,stage2:0,unassigned:0};
  for(var row of rows){var key=questionRowStage(row);if(row.querySelector('textarea')?.value.trim())counts[key]=(counts[key]||0)+1;}
  if(multi&&activeQuestionStage==='unassigned'&&!rows.some(row=>questionRowStage(row)==='unassigned'))activeQuestionStage='stage1';
  tabs.hidden=!multi;tabs.style.display=multi?'flex':'none';tabs.replaceChildren();
  if(multi){
    var options=[['stage1','Stage 1 - PSQ / selection'],['stage2','Stage 2 - Quality responses']];
    if(rows.some(row=>questionRowStage(row)==='unassigned'))options.push(['unassigned','Unassigned']);
    for(var [id,name] of options){
      var b=document.createElement('button');b.type='button';b.dataset.questionStage=id;
      b.textContent=name+' ('+counts[id]+')';
      b.setAttribute('aria-pressed',String(activeQuestionStage===id));
      b.style.cssText='font:inherit;font-size:.82rem;font-weight:600;padding:9px 13px;border:1px solid '+(activeQuestionStage===id?'#0B1929':'#dbe2e8')+';background:'+(activeQuestionStage===id?'#0B1929':'#fff')+';color:'+(activeQuestionStage===id?'#fff':'#334155')+';border-radius:8px;cursor:pointer';
      b.onclick=(()=>{var stage=id;return ()=>selectQuestionStage(stage);})();tabs.appendChild(b);
    }
  }
  var visible=0;
  rows.forEach(row=>{
    var shown=!multi||questionRowStage(row)===activeQuestionStage;row.hidden=!shown;row.style.display=shown?'':'none';
    if(shown){visible++;row.querySelector('.q-num').textContent=visible;row.querySelector('.q-label').textContent='Question '+visible;}
  });
  if(heading)heading.textContent=!multi?'Tender Questions':activeQuestionStage==='stage1'?'Stage 1 - Selection questionnaire':activeQuestionStage==='stage2'?'Stage 2 - Quality responses':'Unassigned questions';
  if(help)help.textContent=multi&&activeQuestionStage==='unassigned'?'Assign these questions to a stage before saving.':'Type each question exactly as written in the buyer document.';
  if(add){add.disabled=multi&&activeQuestionStage==='unassigned';add.style.opacity=add.disabled?'.5':'1';document.getElementById('add-cana-question-label').textContent=multi?(activeQuestionStage==='stage2'?' Add Stage 2 question':activeQuestionStage==='stage1'?' Add Stage 1 question':' Add question'):' Add question';}
  if(empty){
    empty.style.display=visible?'none':'block';
    empty.textContent=multi?(activeQuestionStage==='unassigned'?'No unassigned questions.':'No questions entered for this stage yet.'):'No questions added yet, click "Add question" to start';
  }
}

function buildCanaQuestionRows(questions) {
  var builder = document.getElementById('canaQuestionsBuilder');
  var empty = document.getElementById('canaQuestionsEmpty');
  if (!builder) return;
  var currentId=document.getElementById('canaTenderSelect')?.value;
  if(questionTenderId!==currentId){activeQuestionStage='stage1';questionTenderId=currentId;}
  builder.innerHTML = '';
  if (empty) empty.style.display = (questions && questions.length) ? 'none' : 'block';
  (questions || []).forEach(function(q) {
    addCanaQuestion(q.question, q.wordLimit, q.scoring,q,true);
  });
  refreshQuestionStageView();
}

function addCanaQuestion(q, wordLimit, scoring, item, loading) {
  if(!item&&stageMode()){
    if(activeQuestionStage==='unassigned')return;
    item={stage:activeQuestionStage,lotRefs:[],answerType:activeQuestionStage==='stage2'?'narrative':'manual'};
  }
  q = q || ''; wordLimit = wordLimit || ''; scoring = scoring || '';
  var builder = document.getElementById('canaQuestionsBuilder');
  var empty = document.getElementById('canaQuestionsEmpty');
  if (!builder) return;
  if (empty) empty.style.display = 'none';
  var n = builder.children.length + 1;
  var d = document.createElement('div');
  d.style.cssText = 'background:#fff;border-radius:12px;padding:1rem 1.1rem;margin-bottom:10px;box-shadow:var(--card-shadow);';
  var header = document.createElement('div');
  header.style.cssText = 'display:flex;align-items:center;gap:8px;margin-bottom:8px;';
  var num = document.createElement('div');
  num.className = 'q-num';
  num.style.cssText = 'background:#0B1929;color:white;width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:0.72rem;font-weight:700;flex-shrink:0;';
  num.textContent = n;
  var label = document.createElement('div');
  label.className = 'q-label';
  label.style.cssText = 'font-size:0.82rem;font-weight:600;flex:1;';
  label.textContent = 'Question ' + n;
  var rmBtn = document.createElement('button');
  rmBtn.style.cssText = 'background:none;border:none;color:#dc2626;cursor:pointer;';
  rmBtn.innerHTML = '<i class="ti ti-trash"></i>';
  rmBtn.onclick = function() {
    d.remove();
    refreshQuestionStageView();
  };
  header.appendChild(num);
  header.appendChild(label);
  header.appendChild(rmBtn);
  var ta = document.createElement('textarea');
  ta.placeholder = 'Paste or type the question here...';
  ta.value = q;
  ta.style.cssText = 'width:100%;min-height:80px;padding:11px 14px;border:1px solid var(--field-border);background:var(--field-bg);border-radius:10px;font-size:0.85rem;font-family:DM Sans,sans-serif;resize:vertical;line-height:1.6;outline:none;';
  var meta = document.createElement('div');
  meta.style.cssText = 'display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px;';
  var wlInp = document.createElement('input');
  wlInp.type = 'text';
  wlInp.placeholder = 'Word limit (optional)';
  wlInp.value = wordLimit;
  wlInp.style.cssText = 'padding:10px 12px;border:1px solid var(--field-border);background:var(--field-bg);border-radius:10px;font-size:0.8rem;font-family:DM Sans,sans-serif;outline:none;';
  var scInp = document.createElement('input');
  scInp.type = 'text';
  scInp.placeholder = 'Scoring (optional) e.g. 22%';
  scInp.value = scoring;
  scInp.style.cssText = 'padding:10px 12px;border:1px solid var(--field-border);background:var(--field-bg);border-radius:10px;font-size:0.8rem;font-family:DM Sans,sans-serif;outline:none;';
  meta.appendChild(wlInp);
  meta.appendChild(scInp);
  d.appendChild(header);
  d.appendChild(ta);
  d.appendChild(meta);
  var tag=stageTag(item,true);
  tag.querySelector('.stage-value').addEventListener('change',()=>{
    if(stageMode())activeQuestionStage=questionRowStage(d);
    refreshQuestionStageView();
  });
  ta.addEventListener('input',refreshQuestionStageView);
  d.appendChild(tag);
  builder.appendChild(d);
  if(!loading){refreshQuestionStageView();ta.focus();}
}

function getCanaQuestions() {
  var builder = document.getElementById('canaQuestionsBuilder');
  if (!builder) return [];
  return Array.from(builder.children).map(function(d) {
    var ta = d.querySelector('textarea');
    var inputs = d.querySelectorAll('input');
    return {
      question: ta ? ta.value.trim() : '',
      wordLimit: inputs[0] ? inputs[0].value.trim() : '',
      scoring: inputs[1] ? inputs[1].value.trim() : '',
      ...readStageTag(d.querySelector('.stage-tag'))
    };
  }).filter(function(q) { return q.question; });
}

function showToast(msg,type){
  type=type||'success';
  var t=document.getElementById('toast');
  document.getElementById('toastMsg').textContent=msg;
  t.className='toast show '+(type||'');
  var icons={success:'ti-check',error:'ti-alert-circle',ai:'ti-sparkles'};
  document.getElementById('toastIcon').className='ti '+(icons[type]||'ti-check');
  setTimeout(function(){t.classList.remove('show');},4000);
}



// Tenders are loaded by showAdminApp() once the admin session is confirmed, so
// we do not call loadTenders() here: doing it on DOMContentLoaded ran before the
// admin token was set and caused a "Could not load tenders" error.

// ── Tender status bar with Set Live control ──

function renderTenderStatusBar(t) {
  if (!t) return;
  var area = document.getElementById('canaDocArea');
  if (!area) return;
  var bar = document.getElementById('tender-status-bar');
  if (!bar) {
    bar = document.createElement('div');
    bar.id = 'tender-status-bar';
    area.insertBefore(bar, area.firstChild);
  }
  var status = t.status || 'unknown';
  var isLive = status === 'live';
  var color = isLive ? '#166534' : status === 'needs_docs' ? '#0369a1' : '#92400e';
  var bg    = isLive ? '#e8f7ee' : status === 'needs_docs' ? '#e0f2fe' : '#fefce8';
  var label = isLive ? '&#x2713; LIVE on site' : status === 'needs_docs' ? '&#x1F4C4; Needs documents, not visible to clients' : '&#x23F3; ' + status;

  bar.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:12px;background:' + bg + ';border:1.5px solid ' + color + '33;border-radius:10px;padding:12px 16px;margin-bottom:1rem;';
  var srcLink = t.source_url
    ? '<a href="' + t.source_url + '" target="_blank" style="font-size:0.8rem;color:#0369a1;font-weight:600;text-decoration:none;margin-left:auto;margin-right:12px;">Open original notice &#x2197;</a>'
    : '';
  bar.innerHTML =
    '<span style="font-weight:700;font-size:0.85rem;color:' + color + ';">' + label + '</span>' + srcLink +
    (isLive
      ? '<button data-status-action="needs_docs" data-tender="' + t.id + '" style="background:#fff;color:#92400e;border:1px solid #fbbf24;padding:7px 14px;border-radius:7px;font-size:0.8rem;font-weight:700;cursor:pointer;font-family:inherit;">Take offline</button>'
      : '<button data-status-action="live" data-tender="' + t.id + '" style="background:#166534;color:#fff;border:none;padding:7px 16px;border-radius:7px;font-size:0.8rem;font-weight:700;cursor:pointer;font-family:inherit;">&#x1F680; Set LIVE on site</button>');

  bar.onclick = function(e) {
    var btn = e.target.closest('[data-status-action]');
    if (btn) setTenderStatus(btn.getAttribute('data-tender'), btn.getAttribute('data-status-action'));
  };
}

async function setTenderStatus(id, newStatus) {
  try {
    var res = await adminPatchTender(id, { status: newStatus });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    var t = allTenders.find(function(x){ return x.id === id; });
    if (t) t.status = newStatus;
    renderTenderStatusBar(t);
    renderCanaPanels();   // re-sort Live vs Needs Attention immediately
    populateCanaTenderSelect();
    showToast(newStatus === 'live' ? 'Tender is now LIVE on the site' : 'Tender taken offline', 'success');
  } catch(e) { showToast('Status update failed: ' + e.message, 'error'); }
}


