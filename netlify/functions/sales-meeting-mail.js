// Scheduled only: persistent outbox, short leases and stable provider idempotency.
const {db,rpc}=require('./_sales');
const esc=s=>String(s||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
const fmt=s=>s?new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',weekday:'long',day:'numeric',month:'long',year:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(s))+' (UK time)':'';
function message(m){
 const p=m.payload, label=p.kind==='onboarding'?'onboarding session':'product demonstration';
 let subject, content;
 if(m.kind==='request'){
  subject='New Cana Bids '+label+(p.booked?' booking':' request');
  content='<p>'+esc(p.name)+' at '+esc(p.company)+ (p.booked?' booked a ':' requested a ')+esc(label)+'.</p><p>Email: '+esc(p.email)+'</p><p>'+(p.booked?'Booked date: ':'Preferred date: ')+esc(p.preferred_date||'Flexible') +' · '+esc(p.preferred_time||'Any time')+'</p><p><a href="https://getcana.co.uk/admin.html">Open the Sales &amp; meetings desk</a></p>';
 }else if(m.kind==='confirmation'||m.kind==='reminder'){
  subject=m.kind==='confirmation'?'Your Cana Bids '+label+' is confirmed':'Reminder: your Cana Bids '+label;
  content='<p>Hello '+esc(p.name)+',</p><p>'+ (m.kind==='confirmation'?'Your meeting is confirmed.':'A reminder of your upcoming meeting.')+'</p><p><strong>'+esc(fmt(p.starts_at))+'</strong><br>'+esc(p.duration)+' minutes</p>'+(p.url?'<p><a href="'+esc(p.url)+'">Join your meeting</a></p>':'<p>Your time slot is reserved. We will email your joining link separately.</p>')+'<p>If you need to rearrange, reply to this email.</p>';
 }else if(m.kind==='cancelled'){
  subject='Your Cana Bids '+label+' has been cancelled';content='<p>Hello '+esc(p.name)+',</p><p>Your meeting on '+esc(fmt(p.starts_at))+' has been cancelled. Reply to arrange a new time.</p>';
 }else{
  subject='Your Cana Gold membership application';content='<p>Hello '+esc(p.name)+',</p><p>Thank you for joining our Cana Bids demonstration. When you are ready, you can apply for Cana Gold membership below.</p><p><a href="https://getcana.co.uk/become-member.html">Apply for membership</a></p><p>Reply to this email if you have any questions.</p>';
 }
 return {from:'Cana Bids <noreply@getcana.co.uk>',to:m.recipient,reply_to:'hello@getcana.co.uk',subject,html:'<div style="font-family:Arial,sans-serif;color:#0B1929;max-width:580px;margin:auto"><h2 style="border-bottom:2px solid #148C88;padding:16px 0">Cana Bids</h2>'+content+'<p style="color:#64748b">Cana Technology · getcana.co.uk</p></div>'};
}
async function patch(id,data){return db('cana_sales_mail?id=eq.'+id,{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify(data)});}
exports.handler=async function(){
 const key=process.env.RESEND_API_KEY;
 if(!key)return {statusCode:503,body:'Email unavailable'};
 let sent=0;
 for(const m of await rpc('cana_sales_claim_mail',{})){
  try{
   const current=(await db('cana_sales_mail?id=eq.'+m.id+'&select=cancelled_at,sent_at'))[0];
   if(!current||current.cancelled_at||current.sent_at)continue;
   // Do not send an obsolete confirmation or reminder after the meeting has begun.
   if(['confirmation','reminder'].includes(m.kind)&&(!m.payload.starts_at||Date.parse(m.payload.starts_at)<=Date.now())){
    await patch(m.id,{cancelled_at:new Date().toISOString(),lease_until:null});continue;
   }
   const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':'cana-sales-'+m.id},body:JSON.stringify(message(m))});
   if(!r.ok)throw Error('Email provider returned '+r.status);
   await patch(m.id,{sent_at:new Date().toISOString(),lease_until:null,last_error:null});sent++;
  }catch(e){await patch(m.id,{lease_until:null,available_at:new Date(Date.now()+Math.min(120,10*m.attempts)*60000).toISOString(),last_error:'Delivery attempt failed'}).catch(()=>{});}
 }
 return {statusCode:200,body:JSON.stringify({sent})};
};
exports.message=message;
