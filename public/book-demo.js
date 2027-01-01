(function(){
const $=id=>document.getElementById(id);
const kind=new URLSearchParams(location.search).get('kind')==='onboarding'?'onboarding':'demo';
const form=$('booking-form'), submit=$('submit'), error=$('form-error');
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
$('date').min=today;
$('date').max=new Date(Date.now()+180*86400000).toISOString().slice(0,10);
let requestSeq=0;
async function slots(){
 const seq=++requestSeq,day=$('date').value,grid=$('slots'),status=$('slot-status');
 $('time').value='';grid.replaceChildren();
 if(!day){status.textContent='Choose a date to see available times.';return;}
 $('date').setCustomValidity('');
 if([0,6].includes(new Date(day+'T12:00:00Z').getUTCDay())){status.textContent='Bookings are available Monday to Friday.';return;}
 status.textContent='Checking availability...';
 try{
  const r=await fetch('/.netlify/functions/sales-request?'+new URLSearchParams({date:day,kind}),{cache:'no-store'}),d=await r.json();
  if(seq!==requestSeq)return;
  if(!r.ok)throw Error(d.error||'Could not load available times.');
  status.textContent=d.slots.length?'Choose a time. Slots are in UK time.':'No available times on this date. Please choose another day.';
  for(const t of d.slots){const b=document.createElement('button');b.type='button';b.textContent=t;b.setAttribute('aria-pressed','false');b.onclick=()=>{$('time').value=t;for(const x of grid.children)x.setAttribute('aria-pressed',String(x===b));error.hidden=true;};grid.append(b);}
 }catch(e){if(seq===requestSeq)status.textContent=e.message;}
}
$('date').addEventListener('change',slots);slots();
let token='';
function fail(msg){error.hidden=false;error.textContent=msg;}
async function init(){
 if(kind!=='onboarding')return;
 document.title='Book onboarding | Cana Bids';
 $('eyebrow').textContent='Member onboarding';$('headline').textContent='Get started with Cana Bids.';
 $('intro').textContent='Meet with our team to set up your company profile, evidence and tendering workflow.';
 $('duration').textContent='45 minutes';$('form-title').textContent='Book onboarding';submit.textContent='Book onboarding';
 $('back-link').href='/dashboard.html';$('back-link').textContent='Back to dashboard';$('success-link').href='/dashboard.html';$('success-link').textContent='Back to dashboard';
 $('topics').replaceChildren(...['Set up your organisation profile','Organise documents in your Evidence Vault','Generate and review a tender','Ask questions and invite your team'].map(t=>{const d=document.createElement('div');d.className='topic';const i=document.createElement('span');i.textContent='✓';d.append(i,document.createTextNode(t));return d;}));
 submit.disabled=true;
 try{
  const sb=supabase.createClient('https://igpjfpncfuawikoyzfcd.supabase.co','eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImlncGpmcG5jZnVhd2lrb3l6ZmNkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODA1OTE5NDEsImV4cCI6MjA5NjE2Nzk0MX0.7s3EEk5pJzwJm8jrY4c6XNN2hga2LB1AEWb_vsxNakA');
  const {data:{session}}=await sb.auth.getSession();
  if(!session){location.replace('/login.html?redirect='+encodeURIComponent('/book-demo.html?kind=onboarding'));return;}
  token=session.access_token;
  const g=await fetch('/.netlify/functions/check-membership',{headers:{Authorization:'Bearer '+token}});
  if(!g.ok||!(await g.json()).member){location.replace('/plans.html');return;}
  const u=session.user, meta=u.user_metadata||{};
  $('email').value=u.email;$('email').readOnly=true;
  $('name').value=meta.full_name||[meta.first_name,meta.last_name].filter(Boolean).join(' ');$('company').value=meta.company_name||'';
  const {data:p}=await sb.from('company_profiles').select('company_name').eq('user_id',u.id).maybeSingle();
  if(p?.company_name)$('company').value=p.company_name;
  submit.disabled=false;
 }catch{fail('We could not verify your membership. Please refresh and try again.');}
}
form.addEventListener('submit',async e=>{
 e.preventDefault();error.hidden=true;if(!$('time').value){fail('Choose an available meeting time.');return;}submit.disabled=true;const old=submit.textContent;submit.textContent='Booking...';
 const data={kind};['name','company','email','phone','date','time','note','website'].forEach(k=>data[k]=$(k).value);
 try{
  const r=await fetch('/.netlify/functions/sales-request',{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(data)});
  const d=await r.json();if(!r.ok){if(r.status===409)await slots();throw Error(d.error||'Could not book your meeting.');}
  $('booked-time').textContent=new Intl.DateTimeFormat('en-GB',{weekday:'long',day:'numeric',month:'long',year:'numeric',timeZone:'UTC'}).format(new Date(data.date+'T12:00:00Z'))+' at '+data.time+' (UK time)';$('form-wrap').hidden=true;$('success').hidden=false;
 }catch(e){fail(e.message);submit.disabled=false;submit.textContent=old;}
});
init();
})();
