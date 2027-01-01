const SB='https://igpjfpncfuawikoyzfcd.supabase.co';
const headers={'Content-Type':'application/json','Cache-Control':'no-store'};
const res=(statusCode,body)=>({statusCode,headers,body:JSON.stringify(body)});
const uuid=s=>typeof s==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);
const date=s=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&!Number.isNaN(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
function str(v,max){return typeof v==='string'?v.trim().slice(0,max):'';}
function email(v){return str(v,254).toLowerCase();}
function validEmail(s){return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(s);}
function body(event){if(typeof event.body!=='string'||event.body.length>15000)throw new Error('Invalid request');return JSON.parse(event.body);}
function meetingLink(v){try{const u=new URL(v);return u.protocol==='https:'&&!u.username&&!u.password&&u.hostname.includes('.')?u.href:null;}catch{return null;}}
async function db(path,options={}){
 const k=process.env.SUPABASE_SERVICE_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!k)throw Error('Sales service unavailable');
 const r=await fetch(SB+'/rest/v1/'+path,{...options,headers:{apikey:k,Authorization:'Bearer '+k,'Content-Type':'application/json',...(options.headers||{})}});
 if(!r.ok){let json=await r.json().catch(()=>({}));let safe=['Invalid request','Prospect not found','Meeting not found','Meeting cannot be scheduled','Choose a valid future UK date and time','A valid HTTPS meeting link is required','This time overlaps another meeting','This time is no longer available','Unable to book another meeting. Please contact hello@getcana.co.uk','Meeting has not taken place','Meeting cannot be cancelled','Complete the demo first','Invalid action'];throw Object.assign(Error(safe.includes(json.message)?json.message:'Sales service unavailable'),{status:safe.includes(json.message)?409:503});}
 if(r.status===204)return null;
 return r.json();
}
const rpc=(name,data)=>db('rpc/'+name,{method:'POST',body:JSON.stringify(data)});
function validSlot(day,time,kind,now=Date.now()){
 if(!date(day)||!/^\d{2}:(00|30)$/.test(time))return false;
 const weekday=new Date(day+'T12:00:00Z').getUTCDay(),[h,m]=time.split(':').map(Number),mins=h*60+m;
 if(weekday===0||weekday===6||mins<540||mins+(kind==='onboarding'?45:30)>1020)return false;
 // All permitted UK hours are outside daylight-saving transition hours.
 const utc=Date.parse(day+'T'+time+':00Z');
 const london=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/London',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(utc));
 const start=utc-(london===time?0:3600000);
 return start>=now+86400000&&start<=now+180*86400000;
}
function requestData(b,kind,source,verifiedEmail){
 const em=verifiedEmail||email(b.email),name=str(b.name,150),company=str(b.company,200),phone=str(b.phone,40),preferred=str(b.date,10),time=str(b.time,30);
 if(!validEmail(em)||!name||!company||!['demo','onboarding'].includes(kind)|| (preferred&&!date(preferred))|| (source==='staff'&&!['','Morning','Afternoon','Flexible'].includes(time)&&!/^\d{2}:(00|30)$/.test(time)))throw Object.assign(Error('Please enter your name, company and a valid email address.'),{status:400});
 if(!validSlot(preferred,time,kind))throw Object.assign(Error('Choose a weekday date and exact UK time, at least 24 hours in advance.'),{status:400});
 const today=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/London',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
 if(preferred&&preferred<today)throw Object.assign(Error('Choose a future date.'),{status:400});
 return {p_email:em,p_name:name,p_company:company,p_phone:phone,p_kind:kind,p_date:preferred||null,p_time:time,p_note:str(b.note,1200),p_source:source};
}
module.exports={res,db,rpc,body,uuid,date,str,email,validEmail,meetingLink,requestData,validSlot};
