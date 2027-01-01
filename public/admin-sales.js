(function(){
const $=id=>document.getElementById(id);
const stages={new:'New enquiry',demo_booked:'Demo booked',demo_completed:'Demo completed',awaiting_decision:'Awaiting decision',application:'Membership application',activated:'Membership activated',closed:'Closed'};
const types={demo:'Product demo',onboarding:'Onboarding'};
const states={requested:'Awaiting confirmation',confirmed:'Confirmed',completed:'Completed',cancelled:'Cancelled',no_show:'No show'};
let model={leads:[],meetings:[],applications:[],mails:[]}, openId=null, filterMode='all';
function el(tag,cls,text){const e=document.createElement(tag);if(cls)e.className=cls;if(text!==undefined)e.textContent=text;return e;}
function btn(text,action,primary=false){const b=el('button',primary?'sales-primary':'sales-quiet',text);b.type='button';b.onclick=action;return b;}
function fmt(t){return t?new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',day:'numeric',month:'short',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(t)):'Not scheduled';}
function localTime(t){if(!t)return '';const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(new Date(t));const p=Object.fromEntries(parts.map(x=>[x.type,x.value]));return p.year+'-'+p.month+'-'+p.day+'T'+p.hour+':'+p.minute;}
function today(){return new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());}
async function api(payload,query=''){
 const r=await fetch('/.netlify/functions/admin-sales'+query,{method:payload?'POST':'GET',headers:adminHeaders(payload?{'Content-Type':'application/json'}:{}),...(payload?{body:JSON.stringify(payload)}:{})});
 const d=await r.json();if(!r.ok)throw Error(d.error||'Could not load sales');return d;
}
function field(label,type,value,options){
 const w=el('div','sales-field');const l=el('label','',label);
 const input=el(type==='select'?'select':type==='textarea'?'textarea':'input');
 if(type==='select')for(const [v,n] of options){const o=el('option','',n);o.value=v;input.append(o);}
 else if(type!=='textarea')input.type=type;
 input.value=value||'';l.append(input);w.append(l);return {w,input};
}
function empty(parent,text){parent.append(el('div','sales-empty',text));}
function tag(text,warn=false){return el('span','sales-tag'+(warn?' warn':''),text);}
function row(parent,title,sub,label,action,badge){const d=el('div','sales-row'),v=el('div');v.style.minWidth='0';v.append(el('strong','',title),el('small','',sub));d.append(v);if(badge)d.append(tag(badge));if(action)d.append(btn(label,action));parent.append(d);}
function appFor(lead){return model.applications.find(a=>String(a.email||'').toLowerCase()===lead.email);}
function effectiveStage(l){const a=appFor(l);return a?.activated_at||a?.status==='activated'?'activated':a&&a.status!=='declined'?'application':l.stage;}
function due(l){return l.follow_up_at&&l.follow_up_at<=today()&&!['activated','closed'].includes(effectiveStage(l));}
function render(){
 const newCount=model.meetings.filter(m=>m.status==='requested').length,upcoming=model.meetings.filter(m=>m.status==='confirmed'&&Date.parse(m.starts_at)>Date.now()).length,follow=model.leads.filter(due).length;
 const metrics=$('sales-metrics');metrics.replaceChildren();
 for(const [label,num,mode] of [['Meeting requests',newCount,'requests'],['Upcoming meetings',upcoming,'upcoming'],['Follow-ups due',follow,'due'],['Active prospects',model.leads.filter(l=>!['closed','activated'].includes(effectiveStage(l))).length,'active']]){
  const b=el('button','sales-metric');b.type='button';b.append(el('span','',label),el('strong','',num));b.onclick=()=>{filterMode=filterMode===mode?'all':mode;render();};metrics.append(b);
 }
 const leads=$('sales-leads');leads.replaceChildren();
 const f=$('sales-filter').value,q=$('sales-search').value.trim().toLowerCase();
 const list=model.leads.filter(l=>(!q||[l.company_name,l.contact_name,l.email].join(' ').toLowerCase().includes(q))&&(f==='all'||effectiveStage(l)===f)&&(filterMode==='all'||filterMode==='due'&&due(l)||filterMode==='active'&&!['closed','activated'].includes(effectiveStage(l))||filterMode==='requests'&&model.meetings.some(m=>m.lead_id===l.id&&m.status==='requested')||filterMode==='upcoming'&&model.meetings.some(m=>m.lead_id===l.id&&m.status==='confirmed'&&Date.parse(m.starts_at)>Date.now())));
 if(!list.length)empty(leads,'No prospects in this view.');
 for(const l of list){row(leads,l.company_name,l.contact_name+' · '+l.email+(due(l)?' · Follow-up due':''),'Open',()=>detail(l.id),stages[effectiveStage(l)]);}
 const cal=$('sales-calendar');cal.replaceChildren();
 const meetings=[...model.meetings].sort((a,b)=>(a.status==='requested'?0:1)-(b.status==='requested'?0:1)||String(a.starts_at||a.created_at).localeCompare(String(b.starts_at||b.created_at)));
 if(!meetings.length)empty(cal,'No meeting requests or confirmed meetings yet.');
 for(const m of meetings){const l=model.leads.find(x=>x.id===m.lead_id);if(!l)continue;
 row(cal,types[m.kind]+' · '+l.company_name,m.status==='requested'?'Preferred: '+(m.preferred_date||'Flexible')+' '+(m.preferred_time||''):fmt(m.starts_at)+' · '+m.duration_minutes+' min','Open',()=>detail(l.id),states[m.status]);}
 const apps=$('sales-applications');apps.replaceChildren();const direct=model.applications.filter(a=>!model.leads.some(l=>l.email===String(a.email||'').toLowerCase()));
 if(!direct.length)empty(apps,'No direct applications outside this pipeline.');
 direct.slice(0,30).forEach(a=>row(apps,a.company_name||'Organisation',a.contact_name+' · '+a.email,'Memberships',()=>showPage('memberships',$('navMemberships')),a.activated_at?'Activated':a.status||'Application'));
 const badge=$('sbSales');badge.textContent=newCount;badge.style.display=newCount?'':'none';
}
window.loadSales=async()=>{try{$('sales-status').textContent='Loading...';model=await api();render();$('sales-status').textContent='';}catch(e){$('sales-status').textContent=e.message;}};
window.refreshSalesBadge=async()=>{try{const x=await api();const n=x.meetings.filter(m=>m.status==='requested').length;$('sbSales').textContent=n;$('sbSales').style.display=n?'':'none';}catch{}};
function show(title,sub){$('sales-dialog-title').textContent=title;$('sales-dialog-sub').textContent=sub;$('sales-dialog-body').replaceChildren();$('sales-dialog-status').textContent='';if(!$('sales-dialog').open)$('sales-dialog').showModal();return $('sales-dialog-body');}
async function save(payload){
 $('sales-dialog-status').textContent='Saving...';const buttons=$('sales-dialog').querySelectorAll('button');buttons.forEach(b=>b.disabled=true);
 try{await api(payload);await window.loadSales();if(openId)await detail(openId);else $('sales-dialog').close();}
 catch(e){$('sales-dialog-status').textContent=e.message;}finally{buttons.forEach(b=>b.disabled=false);}
}
function newRequest(lead=null){
 openId=null;const b=show('New meeting request','Record a phone enquiry or arrange an additional meeting.');
 const f=el('div','sales-form');
 const names=field('Full name','text',lead?.contact_name),company=field('Organisation','text',lead?.company_name),email=field('Email','email',lead?.email),phone=field('Phone (optional)','tel',lead?.phone),kind=field('Meeting type','select','demo',[['demo','Product demonstration (30 min)'],['onboarding','Member onboarding (45 min)']]),day=field('Preferred date (optional)','date',''),note=field('Notes','textarea','');note.w.classList.add('sales-wide');
 [names,company,email,phone,kind,day,note].forEach(x=>f.append(x.w));b.append(f);
 const actions=el('div','sales-actions');actions.append(btn('Create request',()=>save({action:'new',name:names.input.value,company:company.input.value,email:email.input.value,phone:phone.input.value,kind:kind.input.value,date:day.input.value,note:note.input.value,time:'Flexible'}),true));b.append(actions);
}
async function detail(id){
 openId=id;const l=model.leads.find(x=>x.id===id);if(!l)return;
 const b=show(l.company_name,l.contact_name+' · '+l.email+(l.phone?' · '+l.phone:''));
 try{
  const d=await api(null,'?lead='+encodeURIComponent(id));if(openId!==id)return;
  const f=el('div','sales-form'),stage=field('Pipeline stage','select',l.stage,Object.entries(stages)),follow=field('Next follow-up','date',l.follow_up_at),note=field('Add meeting or follow-up notes','textarea','');note.w.classList.add('sales-wide');f.append(stage.w,follow.w,note.w);b.append(f);
  const actions=el('div','sales-actions');actions.append(btn('Save prospect',()=>save({action:'update',leadId:id,stage:stage.input.value,followUp:follow.input.value,note:note.input.value}),true),btn('New meeting',()=>newRequest(l)));
  if(appFor(l))actions.append(btn('View membership',()=>{$('sales-dialog').close();showPage('memberships',$('navMemberships'));}));b.append(actions,el('h3','','Meetings'));
  if(!d.meetings.length)empty(b,'No meetings recorded.');
  for(const m of d.meetings){
   const box=el('div','sales-meeting');box.append(el('strong','',types[m.kind]+' · '+states[m.status]));
   box.append(el('p','',m.starts_at?fmt(m.starts_at)+' · '+m.duration_minutes+' min':('Preferred: '+(m.preferred_date||'Flexible')+' '+(m.preferred_time||''))));
   if(m.request_note)box.append(el('p','',m.request_note));
   const mail=model.mails.find(x=>x.meeting_id===m.id&&x.kind==='confirmation'&&x.revision===m.revision);
   if(mail)box.append(el('p','',mail.sent_at?'Confirmation sent':mail.attempts>=8?'Confirmation delivery failed: contact the client':mail.last_error?'Confirmation retry pending':'Confirmation queued'));
   if(['requested','confirmed'].includes(m.status)){
    const form=el('div','sales-form'),dt=field('Date and time (UK)','datetime-local',localTime(m.starts_at)),url=field('Meeting link (HTTPS)','url',m.meeting_url);form.append(dt.w,url.w);box.append(form);
    const act=el('div','sales-actions');act.append(btn(m.status==='confirmed'?'Reschedule & notify':'Confirm & notify',()=>save({action:'schedule',leadId:id,meetingId:m.id,local:dt.input.value,url:url.input.value}),true),btn('Cancel meeting',()=>{if(confirm('Cancel this meeting? Confirmed meetings will receive a cancellation email.'))save({action:'cancel',leadId:id,meetingId:m.id});}));
    if(m.status==='confirmed'&&Date.parse(m.starts_at)<=Date.now())act.append(btn('Mark completed',()=>save({action:'complete',leadId:id,meetingId:m.id})),btn('No show',()=>save({action:'no_show',leadId:id,meetingId:m.id})));
    box.append(act);
   }
   if(m.status==='completed'&&m.kind==='demo'){const a=el('div','sales-actions');const fup=model.mails.find(x=>x.meeting_id===m.id&&x.kind==='follow_up');if(fup)a.append(el('p','sales-hint',fup.sent_at?'Application invitation sent':'Application invitation queued'));else a.append(btn('Send membership application link',()=>save({action:'send_application',leadId:id,meetingId:m.id}),true));box.append(a);}
   b.append(box);
  }
  b.append(el('h3','','Activity'));
  if(!d.activity.length)empty(b,'No activity yet.');
  for(const a of d.activity){const n=el('div','sales-activity');n.append(el('strong','',a.action.replaceAll('_',' ')),el('small','', ' · '+fmt(a.created_at)+' · '+a.actor));if(a.note)n.append(el('p','',a.note));b.append(n);}
 }catch(e){$('sales-dialog-status').textContent=e.message;}
}
$('sales-new').onclick=()=>newRequest();$('sales-close').onclick=()=>{openId=null;$('sales-dialog').close();};
$('sales-filter').append(...Object.entries(stages).map(([v,n])=>{const o=el('option','',n);o.value=v;return o;}));
$('sales-filter').onchange=()=>{filterMode='all';render();};$('sales-search').oninput=render;
})();
