// Cana, tender panels, doc upload, save. Split from admin-cana.js.
// Loads after admin-core.js (provides canaDocData, allTenders, API) and before admin-import.js.

function renderCanaPanels() {
  var live = [];
  var pending = [];

  // Only approved tenders appear in Cana panels (same gate as the main tabs).
  // Live panel = admin explicitly set status to 'live' via Set LIVE button.
  // Everything else approved goes to Needs Attention until promoted.
  var CANA_STATUSES = ['live', 'needs_docs', 'open'];
  allTenders.filter(function(t){ return isApproved(t) && CANA_STATUSES.indexOf(t.status) !== -1; }).forEach(function(t) {
    var f = t.docFlags || {};
    var hasSq      = !!f.sq;
    var hasQuality = !!f.quality;
    var hasSpec    = !!f.spec;
    var hasScoring = !!f.scoring;
    // Live = status explicitly set to 'live' by admin (Set LIVE on site button)
    var isLive = t.status === 'live';

    if (isLive) {
      live.push(t);
    } else {
      var missing = [];
      if (!hasQuality) missing.push('Questions');
      if (!hasSpec)    missing.push('Spec');
      if (!hasScoring) missing.push('Scoring');
      pending.push({ tender: t, missing: missing });
    }
  });

  // Update counts
  var liveCount    = document.getElementById('liveTenderCount');
  var pendingCount = document.getElementById('pendingTenderCount');
  if (liveCount)    liveCount.textContent    = live.length;
  if (pendingCount) pendingCount.textContent = pending.length;

  // Render live list
  var liveList = document.getElementById('liveTenderList');
  if (liveList) {
    if (!live.length) {
      liveList.innerHTML = '<div style="padding:12px;text-align:center;font-size:0.82rem;color:var(--text-light);">No live tenders yet</div>';
    } else {
      liveList.innerHTML = live.map(function(t, i) {
        return '<div style="display:flex;align-items:flex-start;gap:10px;padding:9px 10px;border-radius:8px;margin-bottom:2px;transition:background 0.15s;" class="cana-panel-row">' +
          '<span style="font-size:0.75rem;font-weight:700;color:#2d6a4f;min-width:18px;">' + (i+1) + ')</span>' +
          '<div data-tid="' + t.id + '" onclick="selectCanaFromPanel(this.dataset.tid)" style="flex:1;min-width:0;cursor:pointer;">' +
            '<div style="font-size:0.85rem;font-weight:600;color:#1a7a3f;line-height:1.3;word-break:break-word;">' + t.title + '</div>' +
            '<div style="font-size:0.73rem;color:#2d6a4f;">' + (t.org||'') + '</div>' +
          '</div>' +
          '<span style="font-size:0.7rem;font-weight:700;color:#1a7a3f;background:#e8f7ee;padding:2px 8px;border-radius:999px;flex-shrink:0;">● Live</span>' +
          '<button data-tid="' + t.id + '" data-title="' + t.title.replace(/"/g,"'") + '" onclick="removeTenderFromLive(this.dataset.tid, this.dataset.title)" style="background:none;border:none;color:#c53030;font-size:0.9rem;cursor:pointer;padding:2px 4px;flex-shrink:0;opacity:0.6;transition:opacity 0.2s;" title="Move back to Needs Attention" onmouseover="this.style.opacity=1" onmouseout="this.style.opacity=0.6">✕</button>' +
        '</div>';
      }).join('');
    }
  }

  // Render pending list
  var pendingList = document.getElementById('pendingTenderList');
  if (pendingList) {
    if (!pending.length) {
      pendingList.innerHTML = '<div style="padding:12px;text-align:center;font-size:0.82rem;color:var(--text-light);">All tenders are live ✓</div>';
    } else {
      pendingList.innerHTML = pending.map(function(item, i) {
        var missingBadges = item.missing.map(function(m) {
          return '<span style="font-size:0.68rem;font-weight:700;background:rgba(229,62,62,0.1);color:#c53030;padding:1px 6px;border-radius:4px;margin-left:3px;">' + m + '</span>';
        }).join('');
        return '<div style="display:flex;align-items:flex-start;gap:10px;padding:9px 10px;border-radius:8px;margin-bottom:2px;transition:background 0.15s;" class="cana-panel-row pending">' +
          '<span style="font-size:0.75rem;font-weight:700;color:#92400e;min-width:18px;">' + (i+1) + ')</span>' +
          '<div data-tid="' + item.tender.id + '" onclick="selectCanaFromPanel(this.dataset.tid)" style="flex:1;min-width:0;cursor:pointer;">' +
            '<div style="font-size:0.85rem;font-weight:600;color:var(--text);line-height:1.3;word-break:break-word;">' + item.tender.title + '</div>' +
            '<div style="font-size:0.73rem;color:var(--text-light);margin-top:2px;">Missing:' + missingBadges + '</div>' +
          '</div>' +
          '<button data-tid="' + item.tender.id + '" data-title="' + item.tender.title.replace(/"/g,"'") + '" onclick="removeTenderFromLive(this.dataset.tid, this.dataset.title)" style="background:none;border:none;color:#c53030;font-size:0.9rem;cursor:pointer;padding:2px 4px;flex-shrink:0;opacity:0.6;transition:opacity 0.2s;" title="Move back to Needs Attention" onmouseover="this.style.opacity=1" onmouseout="this.style.opacity=0.6">✕</button>' +
        '</div>';
      }).join('');
    }
  }
}

async function removeTenderFromLive(tenderId, tenderTitle) {
  if (!confirm('Move "' + tenderTitle + '" back to Needs Attention?\n\nDocuments and questions are kept.')) return;
  try {
    var res = await adminPatchTender(tenderId, { status:'needs_docs' });
    if (!res.ok) throw new Error('Could not update tender');
    // Update local allTenders
    var t = allTenders.find(function(x){ return x.id === tenderId; });
    if (t) t.status='needs_docs';
    renderCanaPanels();
    populateCanaTenderSelect();
    showToast('"' + tenderTitle + '" moved back to Needs Attention', 'success');
  } catch(err) {
    showToast('Failed: ' + (err.message||'Error'), 'error');
  }
}

function selectCanaFromPanel(tenderId) {
  // Select the tender in the dropdown and load it
  var sel = document.getElementById('canaTenderSelect');
  if (sel) {
    sel.value = tenderId;
    loadCanaDocs();
    // Scroll to the doc area
    var area = document.getElementById('canaDocArea');
    if (area) setTimeout(function(){ area.scrollIntoView({ behavior:'smooth', block:'start' }); }, 300);
  }
}

// Redesign: switch the workspace between Documents / Questions / Completion pack.
function canaTab(key) {
  document.querySelectorAll('#page-cana .cana-tab').forEach(function(t){
    t.classList.toggle('on', t.getAttribute('data-ct') === key);
  });
  document.querySelectorAll('#page-cana .cana-panel').forEach(function(p){
    p.hidden = (p.getAttribute('data-cp') !== key);
  });
}

function populateCanaTenderSelect(){
  var sel=document.getElementById('canaTenderSelect');
  if(!sel) return;
  var cur=sel.value||localStorage.getItem('cana_last_tender')||'';
  sel.innerHTML='<option value="">Choose a tender...</option>';
  var CANA_STATUSES = ['live','needs_docs','open'];
  allTenders.filter(function(t){ return isApproved(t) && CANA_STATUSES.indexOf(t.status) !== -1; }).forEach(function(t){
    var opt=document.createElement('option');
    opt.value=t.id;
    var hasAllDocs = !!(t.sq_data) && t.cana_docs &&
      t.cana_docs.quality && t.cana_docs.quality.length &&
      t.cana_docs.spec && t.cana_docs.spec.length &&
      t.cana_docs.scoring && t.cana_docs.scoring.length;
    opt.textContent = (hasAllDocs ? '✓ ' : '') + t.title + (t.org ? ' - ' + t.org : '');
    sel.appendChild(opt);
  });
  if(cur) sel.value=cur;
  renderCanaPanels();
  if(sel.value) { localStorage.setItem('cana_last_tender',sel.value); loadCanaDocs(); }
}

async function loadCanaDocs(){
  var id=document.getElementById('canaTenderSelect').value;
  var area=document.getElementById('canaDocArea');
  if(!id){area.style.display='none';return;}
  area.style.display='block';
  canaDocData={quality:[],spec:[],scoring:[]};
  var t=allTenders.find(function(x){return x.id===id;});
  renderTenderStatusBar(t);

  // List rows are light. Fetch the full record (extracted text, SQ internals,
  // completion pack) once per tender, then cache it so switching back is instant.
  if (t && !t._fullLoaded) {
    try {
      var fullRes = await fetch(API + '/get-tender-full?id=' + encodeURIComponent(id),{headers:adminHeaders()});
      if (fullRes.ok) {
        var full = await fullRes.json();
        if (full && full.id === id) {
          t.cana_docs = full.cana_docs;
          t.cana_questions = full.cana_questions;
          t.sq_data = full.sq_data;
          t.completion_docs = full.completion_docs;
          t.submission_portal = full.submission_portal;
          t.tender_stages=full.tender_stages;
          t.lots=full.lots;
          t._fullLoaded = true;
        }
      }
    } catch(e) { showToast('Could not load full tender data: ' + e.message, 'error'); }
  }

  if(document.getElementById('canaTenderSelect').value!==id)return;
  renderStageSettings(t);
  var docs=(t&&t.cana_docs)||{};
  if (typeof loadDeliveryPack === 'function') loadDeliveryPack(t);
  ['quality','spec','scoring'].forEach(function(type){
    canaDocData[type]=Array.isArray(docs[type])?docs[type]:(docs[type]?[docs[type]]:[]);
    renderCanaFiles(type);
  });
  var hasSq = !!(t && t.sq_data && (t.sq_data.fileName || t.sq_data.htmlPreview || (t.sq_data.sections && t.sq_data.sections.length > 0)));
  var hasQuestions = !!(t && Array.isArray(t.cana_questions) && t.cana_questions.length > 0);
  var hasSpec = canaDocData.spec.length > 0;
  var hasScoring = canaDocData.scoring.length > 0;
  var hasAny = hasSq || hasQuestions || hasSpec || hasScoring;
  var hasAll = hasQuestions && hasSpec && hasScoring;

  var badge = document.getElementById('canaDocStatus');
  if (!hasAny) {
    badge.style.display = 'none';
  } else if (hasAll) {
    badge.style.display = 'block';
    badge.style.background = '#e8f7ee';
    badge.style.border = '1px solid #9FE1CB';
    badge.style.color = '#1a7a3f';
    badge.textContent = '✓ All documents uploaded';
  } else {
    var missing = [];
    if (!hasQuestions) missing.push('Questions');
    if (!hasSpec) missing.push('Spec');
    if (!hasScoring) missing.push('Scoring');
    badge.style.display = 'block';
    badge.style.background = 'rgba(245,166,35,0.1)';
    badge.style.border = '1px solid rgba(245,166,35,0.35)';
    badge.style.color = '#92400e';
    badge.textContent = '⚠ Missing: ' + missing.join(', ');
  }
  document.getElementById('canaDocSaved').style.display='none';

  // Show already-uploaded SQ file if it exists in sq_data
  var sqFilesEl = document.getElementById('sqDocFiles');
  var sqStatusEl = document.getElementById('sqExtractStatus');
  if (sqFilesEl) {
    if (t && t.sq_data && t.sq_data.fileName) {
      var fn = t.sq_data.fileName;
      var fields = t.sq_data.totalFields || 0;
      var uploaded = t.sq_data.extractedAt ? new Date(t.sq_data.extractedAt).toLocaleDateString('en-GB') : '';
      sqFilesEl.innerHTML =
        '<div style="display:flex;align-items:center;gap:8px;padding:10px 12px;background:#f0fdf4;border:1.5px solid #9FE1CB;border-radius:8px;">' +
        '<span style="font-size:1.1rem;">✅</span>' +
        '<div style="flex:1;min-width:0;">' +
        '<div style="font-size:0.82rem;font-weight:700;color:#166534;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + fn + '</div>' +
        '<div style="font-size:0.75rem;color:#4a7c59;">' + (fields ? fields + ' fields extracted' : 'Uploaded') + (uploaded ? ' · ' + uploaded : '') + '</div>' +
        '</div>' +
        '<button onclick="clearSqFile();loadCanaDocs();" style="background:none;border:none;cursor:pointer;color:#6b7280;font-size:1rem;padding:2px 6px;">↺</button>' +
        '</div>';
      if (sqStatusEl) sqStatusEl.style.display = 'none';
    } else {
      sqFilesEl.innerHTML = '';
      if (sqStatusEl) sqStatusEl.style.display = 'none';
    }
  }

  // Load questions
  buildCanaQuestionRows(t && t.cana_questions ? t.cana_questions : []);
}

function updateCanaDocProgress(){
  var sections=['spec','scoring'];
  var filled=0;
  sections.forEach(function(s){
    if(window.canaDocData&&canaDocData[s]&&canaDocData[s].length) filled++;
  });
  var label=document.getElementById('canaDocProgressLabel');
  var fill=document.getElementById('canaDocProgressFill');
  if(label) label.textContent=filled+' of 2';
  if(fill) fill.style.width=Math.round((filled/2)*100)+'%';
}

function renderCanaFiles(type){
  var container=document.getElementById(type+'Files');
  if(!container){ updateCanaDocProgress(); return; }
  var files=canaDocData[type]||[];
  if(!files.length){container.innerHTML='';updateCanaDocProgress();return;}
    container.innerHTML='';
  files.forEach(function(f,i){
    var div=document.createElement('div');
    div.className='cana-file-item';
    var icon=document.createElement('i');icon.className='ti ti-file-text';
    var span=document.createElement('span');span.title=f.name;span.textContent=f.name;span.style.flex='1';span.style.overflow='hidden';span.style.textOverflow='ellipsis';span.style.whiteSpace='nowrap';span.style.fontWeight='500';
    var btn=document.createElement('button');btn.className='cana-file-remove';btn.title='Remove';btn.setAttribute('aria-label','Remove file');btn.innerHTML='<i class="ti ti-x" style="font-size:15px;"></i>';
    var t2=type,i2=i;btn.onclick=function(){removeCanaFile(t2,i2);};
    div.appendChild(icon);div.appendChild(span);div.appendChild(btn);
    div.style.flexWrap='wrap';syncDocTag(div,f);
    if(type==='quality'||type==='scoring'){var extract=document.createElement('button');extract.type='button';extract.textContent='Extract questions';extract.style.cssText='font-size:.75rem;padding:6px;border:1px solid #d9e0e6;border-radius:6px;background:white';extract.onclick=()=>extractSavedQuestions(f);div.appendChild(extract);}
    container.appendChild(div);
  });
  updateCanaDocProgress();
}

function removeCanaFile(type,index){canaDocData[type].splice(index,1);renderCanaFiles(type);}

function canaDragOver(e,zoneId){e.preventDefault();document.getElementById(zoneId).classList.add('drag-over');}

function canaDragLeave(zoneId){document.getElementById(zoneId).classList.remove('drag-over');}

function canaOnDrop(e,type){e.preventDefault();document.getElementById(type+'Drop').classList.remove('drag-over');handleCanaDoc(type,e.dataTransfer.files);}

async function handleCanaDoc(type,files){
  if(!files||!files.length) return;
  for(var i=0;i<files.length;i++){
    var file=files[i];
    showToast('Extracting '+file.name+'...','ai');
    try{
      var b64=await new Promise(function(res,rej){
        var reader=new FileReader();
        reader.onload=function(e){res(e.target.result.split(',')[1]);};
        reader.onerror=rej;
        reader.readAsDataURL(file);
      });
      var resp=await fetch('/.netlify/functions/extract-cana-doc',{
        method:'POST',
        headers:adminHeaders({'Content-Type':'application/json'}),
        body:JSON.stringify({fileBase64:b64,fileName:file.name,fileType:file.type})
      });
      var result=await resp.json();
      if(!resp.ok||result.error){showToast('Error: '+(result.error||'Could not read'),'error');continue;}
      canaDocData[type].push({name:file.name,text:result.text,extractionVersion:2});
      showToast(file.name+' extracted successfully','success');
      if(type==='quality'&&!stageMode()&&result.text.length<=12000){
        showToast('Detecting questions automatically...','ai');
        try{
          var qResp=await fetch('/.netlify/functions/extract-questions',{
            method:'POST',
            headers:adminHeaders({'Content-Type':'application/json'}),
            body:JSON.stringify({text:result.text})
          });
          var qResult=await qResp.json();
          if(qResp.ok&&qResult.questions&&qResult.questions.length){
            buildCanaQuestionRows(getCanaQuestions().concat(qResult.questions));
            showToast(qResult.questions.length+' questions detected and populated below','success');
          }else{
            showToast('Could not auto-detect questions, please add manually','error');
          }
        }catch(qe){showToast('Auto-detection failed: '+qe.message,'error');}
      }
    }catch(e){showToast('Failed: '+e.message,'error');}
  }
  renderCanaFiles(type);
}

async function saveCanaDocs() {
  var id = document.getElementById('canaTenderSelect') ? document.getElementById('canaTenderSelect').value : '';
  if (!id) { showToast('Please select a tender first', 'error'); return; }
  var t = allTenders.find(function(x) { return x.id === id; });
  if (!t || !t._fullLoaded) { showToast('Tender details could not be loaded. Reload before saving.', 'error'); return; }
  try {
    // Send only the changed fields. Whole-tender saves exceed request limits
    // once a tender carries extracted document text.
    var res = await fetch(API + '/patch-tender', {
      method: 'POST',
      headers: adminHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({
        tenderId: id,
        fields: { cana_docs: canaDocData, cana_questions: getCanaQuestions(), tender_stages:readStageSettings() }
      })
    });
    var d = await res.json();
    if (!res.ok || d.error) throw new Error(d.error);
    t.cana_docs = canaDocData;
    t.cana_questions = getCanaQuestions();
    t.tender_stages=readStageSettings();
    showToast('Cana saved successfully', 'success');
    var savedEl = document.getElementById('canaDocSaved');
    if (savedEl) savedEl.style.display = 'inline';
    await loadTenders();
    populateCanaTenderSelect();
    document.getElementById('canaTenderSelect').value = id;
  } catch(e) { showToast('Save failed: ' + e.message, 'error'); }
}

// Auto-login on page load

async function loadTenders(){
  // The admin scope needs a signed-in token. If we are not authed yet (e.g. this
  // ran before login finished), skip quietly; showAdminApp() calls this again
  // once the token is set.
  if (!window._adminToken) return;
  // Writers only use the delivery desk and are not allowed to read the tenders
  // list, so skip this for them (avoids a bogus "Could not load tenders" error).
  if (window._adminRole === 'writer') return;
  try{
    const res=await fetch(API+'/get-tenders?scope=all',{ headers: (typeof adminHeaders==='function'?adminHeaders():{}) });
    if(!res.ok){
      // 401/403 just means this role (e.g. a writer, before the role is known)
      // is not allowed to load tenders. That is expected, so stay quiet.
      if(res.status===401||res.status===403) return;
      throw new Error('HTTP '+res.status);
    }
    const data=await res.json();
    allTenders=Array.isArray(data)?data:[];
    // Sync nextId to avoid overwriting existing tenders
    allTenders.forEach(function(t){
      var m=t.id&&t.id.match(/(\d+)$/);
      if(m){var n=parseInt(m[1]);if(n>=nextId)nextId=n+1;}
    });
    renderAll();
    updateCounts();
    populateCanaTenderSelect();
  }catch(e){
    showToast('Could not load tenders','error');
  }
}

// ── GLOBAL VARS ───────────────────────────────────────────



async function extractSavedQuestions(file){
  var stage=file.stage||'';
  if(stageMode()&&!['stage1','stage2'].includes(stage)){
    showToast('Assign the question source to Stage 1 or Stage 2 first.','error');return;
  }
  if(!file.text||/^PK/.test(file.text)||(file.extractionVersion!==2&&file.text.length===20000)){
    showToast('Re-upload this source: the previous extraction is incomplete.','error');return;
  }
  var tenderId=document.getElementById('canaTenderSelect').value;
  try{
    showToast('Extracting questions. Check them against the original before enabling generation.','ai');
    // The extraction endpoint handles bounded passages. Use paragraph/row
    // boundaries with overlap and deduplicate; the admin must review completeness.
    var text=file.text, chunks=[],start=0;
    while(start<text.length){
      var end=Math.min(text.length,start+12000);
      if(end<text.length){var cut=text.lastIndexOf('\n',end);if(cut>start+8000)end=cut;}
      chunks.push(text.slice(start,end));
      if(end===text.length)break;
      start=Math.max(start+1,end-700);
    }
    if(chunks.length>20)throw Error('This source is too long; split it by question section first.');
    var existing=getCanaQuestions(), seen=new Set(existing.map(q=>(q.stage||'')+'|'+q.question.trim().toLowerCase()));
    var extracted=[];
    for(var chunk of chunks){
      var res=await fetch(API+'/extract-questions',{method:'POST',headers:adminHeaders({'Content-Type':'application/json'}),body:JSON.stringify({text:chunk,stage:stage})});
      var result=await res.json();
      if(!res.ok)throw Error(result.error||'Extraction failed');
      for(var q of result.questions||[]){
        var key=stage+'|'+q.question.trim().toLowerCase();if(seen.has(key))continue;seen.add(key);
        extracted.push({...q,stage,lotRefs:Array.isArray(file.lotRefs)?file.lotRefs:[],answerType:stage==='stage2'?'narrative':'manual'});
      }
    }
    if(document.getElementById('canaTenderSelect').value!==tenderId)return;
    buildCanaQuestionRows(getCanaQuestions().concat(extracted));
    canaTab('questions');showToast(extracted.length+' questions added for review. Verify references, lot coverage and answer types before saving.','success');
  }catch(e){showToast('Extraction not complete: '+e.message,'error');}
}
