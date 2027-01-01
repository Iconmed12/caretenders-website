(function(){
const $=id=>document.getElementById(id);
const stages={new:'New enquiry',demo_booked:'Demo booked',demo_completed:'Demo completed',awaiting_decision:'Awaiting decision',application:'Membership application',activated:'Membership activated',closed:'Closed'};
const types={demo:'Product demo',onboarding:'Onboarding'};
const states={requested:'Needs scheduling',confirmed:'Booked',completed:'Completed',cancelled:'Cancelled',no_show:'No show'};
let fieldId=0;
let model={leads:[],meetings:[],mails:[]}, openId=null, filterMode='all';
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
 input.value=value||'';input.id='sales-field-'+(++fieldId);l.htmlFor=input.id;w.append(l,input);return {w,input};
}
function deleteButton(action){const b=btn('Delete',action);b.classList.add('sales-danger');return b;}
let deleting=false;
async function deleteProspect(l){
 if(deleting||!confirm('Delete '+l.company_name+' from Sales & Meetings? Any upcoming bookings will be cancelled and the customer notified. Membership and invoices are unaffected. Audit history is retained.'))return;
 deleting=true;const status=$('sales-dialog').open?$('sales-dialog-status'):$('sales-status');status.textContent='Deleting prospect...';
 try{await api({action:'delete',leadId:l.id,confirm:true});openId=null;if($('sales-dialog').open)$('sales-dialog').close();await window.loadSales();$('sales-status').textContent='Prospect deleted.';}
 catch(e){status.textContent=e.message;}finally{deleting=false;}
}
function empty(parent,text){parent.append(el('div','sales-empty',text));}
function tag(text,warn=false){return el('span','sales-tag'+(warn?' warn':''),text);}
function row(parent,title,sub,label,action,badge,remove){const d=el('div','sales-row'),v=el('div');v.style.minWidth='0';v.append(el('strong','',title),el('small','',sub));d.append(v);if(badge)d.append(tag(badge));if(action){const actions=el('div','sales-row-actions');actions.append(btn(label,action));if(remove)actions.append(deleteButton(remove));d.append(actions);}parent.append(d);}
function effectiveStage(l){return l.stage;}
function meetingState(m){return m.status==='confirmed'&&!m.meeting_url?'Booked · link needed':states[m.status];}
function due(l){return l.follow_up_at&&l.follow_up_at<=today()&&!['activated','closed'].includes(effectiveStage(l));}
function render(){
 const newCount=model.meetings.filter(m=>m.status==='requested'||m.status==='confirmed'&&!m.meeting_url).length,upcoming=model.meetings.filter(m=>m.status==='confirmed'&&Date.parse(m.starts_at)>Date.now()).length,follow=model.leads.filter(due).length;
 const metrics=$('sales-metrics');metrics.replaceChildren();
 for(const [label,num,mode] of [['Needs attention',newCount,'requests'],['Upcoming meetings',upcoming,'upcoming'],['Follow-ups due',follow,'due'],['Active prospects',model.leads.filter(l=>!['closed','activated'].includes(effectiveStage(l))).length,'active']]){
  const b=el('button','sales-metric');b.type='button';b.append(el('span','',label),el('strong','',num));b.onclick=()=>{filterMode=filterMode===mode?'all':mode;render();};metrics.append(b);
 }
 const leads=$('sales-leads');leads.replaceChildren();
 const f=$('sales-filter').value,q=$('sales-search').value.trim().toLowerCase();
 const list=model.leads.filter(l=>(!q||[l.company_name,l.contact_name,l.email].join(' ').toLowerCase().includes(q))&&(f==='all'||effectiveStage(l)===f)&&(filterMode==='all'||filterMode==='due'&&due(l)||filterMode==='active'&&!['closed','activated'].includes(effectiveStage(l))||filterMode==='requests'&&model.meetings.some(m=>m.lead_id===l.id&&(m.status==='requested'||m.status==='confirmed'&&!m.meeting_url))||filterMode==='upcoming'&&model.meetings.some(m=>m.lead_id===l.id&&m.status==='confirmed'&&Date.parse(m.starts_at)>Date.now())));
 if(!list.length)empty(leads,'No prospects in this view.');
 for(const l of list){row(leads,l.company_name,l.contact_name+' · '+l.email+(due(l)?' · Follow-up due':''),'Open',()=>detail(l.id),stages[effectiveStage(l)],()=>deleteProspect(l));}
 const cal=$('sales-calendar');cal.replaceChildren();
 const meetings=[...model.meetings].sort((a,b)=>(a.status==='requested'?0:1)-(b.status==='requested'?0:1)||String(a.starts_at||a.created_at).localeCompare(String(b.starts_at||b.created_at)));
 if(!meetings.length)empty(cal,'No meetings booked yet.');
 for(const m of meetings){const l=model.leads.find(x=>x.id===m.lead_id);if(!l)continue;
 row(cal,types[m.kind]+' · '+l.company_name,m.status==='requested'?'Requested: '+(m.preferred_date||'Flexible')+' '+(m.preferred_time||''):fmt(m.starts_at)+' · '+m.duration_minutes+' min','Open',()=>detail(l.id),meetingState(m));}
 const badge=$('sbSales');badge.textContent=newCount;badge.style.display=newCount?'':'none';
}
window.loadSales=async()=>{try{$('sales-status').textContent='Loading...';model=await api();render();$('sales-status').textContent='';}catch(e){$('sales-status').textContent=e.message;}};
window.refreshSalesBadge=async()=>{try{const x=await api();const n=x.meetings.filter(m=>m.status==='requested'||m.status==='confirmed'&&!m.meeting_url).length;$('sbSales').textContent=n;$('sbSales').style.display=n?'':'none';}catch{}};
function show(title,sub){$('sales-dialog-title').textContent=title;$('sales-dialog-sub').textContent=sub;$('sales-dialog-body').replaceChildren();$('sales-dialog-status').textContent='';if(!$('sales-dialog').open)$('sales-dialog').showModal();return $('sales-dialog-body');}
async function save(payload){
 $('sales-dialog-status').textContent='Saving...';const buttons=$('sales-dialog').querySelectorAll('button');buttons.forEach(b=>b.disabled=true);
 try{await api(payload);await window.loadSales();if(openId)await detail(openId);else $('sales-dialog').close();}
 catch(e){$('sales-dialog-status').textContent=e.message;}finally{buttons.forEach(b=>b.disabled=false);}
}
function pickSlots(day,kind,exclude=null){
 const wrap=el('div','sales-field sales-wide'), label=el('label','','Available times (UK)'), grid=el('div','sales-slots'), hint=el('p','sales-hint','Choose a date to see available times.');
 wrap.append(label,grid,hint);let value='',seq=0;
 async function load(){
  const n=++seq;value='';grid.replaceChildren();if(!day.value){hint.textContent='Choose a date to see available times.';return;}
  hint.textContent='Checking availability...';
  try{
   const d=await api(null,'?'+new URLSearchParams({date:day.value,kind:typeof kind==='function'?kind():kind,...(exclude?{exclude}:{})}));if(n!==seq)return;
   hint.textContent=d.slots.length?'Choose an available slot.':'No available slots. Choose another date.';
   for(const t of d.slots){const b=btn(t,()=>{value=t;for(const x of grid.children)x.setAttribute('aria-pressed',String(x===b));});b.setAttribute('aria-pressed','false');grid.append(b);}
  }catch(e){if(n===seq)hint.textContent=e.message;}
 }
 day.addEventListener('change',load);load();return {wrap,load,get value(){return value;}};
}
function newRequest(lead=null){
 openId=null;const b=show('Book a meeting','Choose an available date and time for the customer.');
 const f=el('div','sales-form');
 const names=field('Full name','text',lead?.contact_name),company=field('Organisation','text',lead?.company_name),email=field('Email','email',lead?.email),phone=field('Phone (optional)','tel',lead?.phone),kind=field('Meeting type','select','demo',[['demo','Product demonstration (30 min)'],['onboarding','Member onboarding (45 min)']]),day=field('Meeting date','date',''),note=field('Notes (optional)','textarea','');note.w.classList.add('sales-wide');day.input.min=today();
 const slots=pickSlots(day.input,()=>kind.input.value);kind.input.addEventListener('change',slots.load);
 [names,company,email,phone,kind,day].forEach(x=>f.append(x.w));f.append(slots.wrap,note.w);b.append(f);
 const actions=el('div','sales-actions');actions.append(btn('Book meeting',()=>{if(!slots.value){$('sales-dialog-status').textContent='Choose an available time.';return;}save({action:'new',name:names.input.value,company:company.input.value,email:email.input.value,phone:phone.input.value,kind:kind.input.value,date:day.input.value,note:note.input.value,time:slots.value});},true));b.append(actions);
}
async function detail(id){
 openId=id;const l=model.leads.find(x=>x.id===id);if(!l)return;
 const b=show(l.company_name,l.contact_name+' · '+l.email+(l.phone?' · '+l.phone:''));
 try{
  const d=await api(null,'?lead='+encodeURIComponent(id));if(openId!==id)return;
  const top=el('div','sales-meeting-head');top.append(el('h3','','Meetings'),btn('Book another meeting',()=>newRequest(l)));b.append(top);
  if(!d.meetings.length)empty(b,'No meetings recorded.');
  for(const m of d.meetings){
   const box=el('div','sales-meeting');box.append(el('strong','',types[m.kind]+' · '+meetingState(m)));
   box.append(el('p','',m.starts_at?fmt(m.starts_at)+' · '+m.duration_minutes+' min':('Requested: '+(m.preferred_date||'Flexible')+' '+(m.preferred_time||''))));
   if(m.request_note)box.append(el('p','',m.request_note));
   const mail=model.mails.find(x=>x.meeting_id===m.id&&x.kind==='confirmation'&&x.revision===m.revision);
   if(mail)box.append(el('p','',mail.sent_at?(m.meeting_url?'Joining link emailed':'Booking confirmation emailed'):mail.attempts>=8?'Confirmation delivery failed: contact the client':mail.last_error?'Confirmation retry pending':'Confirmation queued'));
   if(['requested','confirmed'].includes(m.status)){
    const hasSlot=m.status==='confirmed'&&m.starts_at, local=localTime(m.starts_at);
    const url=field('Meeting joining link (HTTPS)','url',m.meeting_url);url.input.placeholder='https://meet.google.com/...';box.append(url.w);
    const edit=el('details','sales-reschedule'),summary=el('summary','',hasSlot?'Change date or time':'Choose an available time');edit.append(summary);
    const day=field('Meeting date','date',hasSlot?local.slice(0,10):m.preferred_date);day.input.min=today();
    const slots=pickSlots(day.input,m.kind,m.id);edit.append(day.w,slots.wrap);if(!hasSlot)edit.open=true;box.append(edit);
    const act=el('div','sales-actions');
    const send=btn(hasSlot?(m.meeting_url?'Update link & email':'Send joining link'):'Book & email confirmation',()=>{
      const chosen=edit.open?(slots.value?day.input.value+'T'+slots.value:''):local;
      if(!chosen){$('sales-dialog-status').textContent='Choose an available time.';return;}
      if(!url.input.value){$('sales-dialog-status').textContent='Enter the meeting joining link.';return;}
      save({action:'schedule',leadId:id,meetingId:m.id,local:chosen,url:url.input.value});
    },true);edit.addEventListener('toggle',()=>{send.textContent=hasSlot?(edit.open?'Reschedule & email':m.meeting_url?'Update link & email':'Send joining link'):'Book & email confirmation';});act.append(send,btn('Cancel meeting',()=>{if(confirm('Cancel this meeting? The slot will become available and a booked customer will receive a cancellation email.'))save({action:'cancel',leadId:id,meetingId:m.id});}));
    if(m.status==='confirmed'&&Date.parse(m.starts_at)<=Date.now())act.append(btn('Mark completed',()=>save({action:'complete',leadId:id,meetingId:m.id})),btn('No show',()=>save({action:'no_show',leadId:id,meetingId:m.id})));
    if(hasSlot)box.append(el('p','sales-hint','This time is reserved. Sending the joining link emails the customer without changing the booking. Open Change date or time to reschedule.'));
    box.append(act);
   }
   if(m.status==='completed'&&m.kind==='demo'){const a=el('div','sales-actions');const fup=model.mails.find(x=>x.meeting_id===m.id&&x.kind==='follow_up');if(fup)a.append(el('p','sales-hint',fup.sent_at?'Application invitation sent':'Application invitation queued'));else a.append(btn('Send membership application link',()=>save({action:'send_application',leadId:id,meetingId:m.id}),true));box.append(a);}
   b.append(box);
  }
  const prospect=el('details','sales-prospect');prospect.append(el('summary','','Prospect details and follow-up'));
  const f=el('div','sales-form'),stage=field('Pipeline stage','select',l.stage,Object.entries(stages)),follow=field('Next follow-up','date',l.follow_up_at),note=field('Internal notes','textarea','');note.w.classList.add('sales-wide');f.append(stage.w,follow.w,note.w);prospect.append(f,btn('Save internal notes',()=>save({action:'update',leadId:id,stage:stage.input.value,followUp:follow.input.value,note:note.input.value})));b.append(prospect);
  b.append(el('h3','','Activity'));
  if(!d.activity.length)empty(b,'No activity yet.');
  for(const a of d.activity){const n=el('div','sales-activity');n.append(el('strong','',a.action.replaceAll('_',' ')),el('small','', ' · '+fmt(a.created_at)+' · '+a.actor));if(a.note)n.append(el('p','',a.note));b.append(n);}
  const removal=el('div','sales-delete-footer');removal.append(deleteButton(()=>deleteProspect(l)));b.append(removal);
 }catch(e){$('sales-dialog-status').textContent=e.message;}
}
$('sales-new').onclick=()=>newRequest();$('sales-close').onclick=()=>{openId=null;$('sales-dialog').close();};
$('sales-filter').append(...Object.entries(stages).map(([v,n])=>{const o=el('option','',n);o.value=v;return o;}));
$('sales-filter').onchange=()=>{filterMode='all';render();};$('sales-search').oninput=render;
})();
