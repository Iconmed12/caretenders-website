(function(){
const $=id=>document.getElementById(id);
const kind=new URLSearchParams(location.search).get('kind')==='onboarding'?'onboarding':'demo';
const form=$('booking-form'), submit=$('submit'), error=$('form-error');
const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
$('date').min=today;
let token='';
function fail(msg){error.hidden=false;error.textContent=msg;}
async function init(){
 if(kind!=='onboarding')return;
 document.title='Book onboarding | Cana Bids';
 $('eyebrow').textContent='Member onboarding';$('headline').textContent='Get started with Cana Bids.';
 $('intro').textContent='Meet with our team to set up your company profile, evidence and tendering workflow.';
 $('duration').textContent='45 minutes';$('form-title').textContent='Request onboarding';submit.textContent='Request onboarding';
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
 e.preventDefault();error.hidden=true;submit.disabled=true;const old=submit.textContent;submit.textContent='Sending request...';
 const data={kind};['name','company','email','phone','date','time','note','website'].forEach(k=>data[k]=$(k).value);
 try{
  const r=await fetch('/.netlify/functions/sales-request',{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(data)});
  const d=await r.json();if(!r.ok)throw Error(d.error||'Could not send request.');
  $('form-wrap').hidden=true;$('success').hidden=false;
 }catch(e){fail(e.message);submit.disabled=false;submit.textContent=old;}
});
init();
})();
