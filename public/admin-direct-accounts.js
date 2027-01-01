(function(){
const $=id=>document.getElementById(id);
const panel=$('direct-account-panel'),dialog=$('direct-dialog'),form=$('direct-form'),error=$('direct-error');
const types={test:'Internal test',trial:'Complimentary trial',complimentary:'Complimentary Cana Gold'};
async function api(data){const r=await fetch('/.netlify/functions/admin-direct-accounts',{method:data?'POST':'GET',headers:adminHeaders(data?{'Content-Type':'application/json'}:{}),...(data?{body:JSON.stringify(data)}:{})});const j=await r.json();if(!r.ok)throw Error(j.error||'Could not complete request');return j;}
function element(tag,text){let x=document.createElement(tag);x.textContent=text;return x;}
function button(text,fn){let b=element('button',text);b.type='button';b.className='sales-quiet';b.onclick=fn;return b;}
window.loadDirectAccounts=async()=>{
 if(!['owner','manager'].includes(window._adminRole)){panel.style.display='none';return;}
 panel.style.display='';const list=$('direct-list');
 try{
  const {accounts}=await api();list.replaceChildren();if(!accounts.length){list.append(element('p','No direct access accounts yet.'));return;}
  for(const a of accounts){const row=document.createElement('div');row.className='sales-row';const info=document.createElement('div');info.append(element('strong',a.company_name+' · '+a.full_name),element('small',a.email+' · '+types[a.kind]+' · '+a.status+' · Ends '+(a.expires_at?new Date(a.expires_at).toLocaleDateString('en-GB',{timeZone:'Europe/London'}):'not set')));row.append(info);
   const duration=document.createElement('select');duration.setAttribute('aria-label','Access duration');for(const n of [7,14,30,90,365]){const o=element('option',n+' days');o.value=n;duration.append(o);}duration.value='30';row.append(duration);
   const action=async(aName)=>{if(!confirm(aName+' access for '+a.email+'?'))return;try{await api({action:aName,id:a.user_id,days:Number(duration.value)});await window.loadDirectAccounts();}catch(e){alert(e.message);}};
   row.append(button(a.status==='active'?'Suspend':'Reactivate',()=>action(a.status==='active'?'suspend':'reactivate')),button('Extend',()=>action('extend')),button('Reset password',async()=>{if(!confirm('Send a password reset email to '+a.email+'?'))return;try{await usersApi({action:'reset',email:a.email});alert('Password reset email requested.');}catch(e){alert(e.message);}}));list.append(row);
  }
 }catch(e){list.textContent=e.message;}
};
$('direct-create').onclick=()=>{form.reset();error.textContent='';dialog.showModal();};$('direct-close').onclick=()=>{form.reset();dialog.close();};
form.onsubmit=async e=>{e.preventDefault();error.textContent='';const b=form.querySelector('[type=submit]');b.disabled=true;const data=Object.fromEntries(new FormData(form));data.days=Number(data.days);try{await api({action:'create',...data});form.reset();dialog.close();await window.loadDirectAccounts();if(typeof showToast==='function')showToast('Account created. They can sign in now.','success');else alert('Account created. They can sign in now.');}catch(e){error.textContent=e.message;}finally{b.disabled=false;}};
})();
