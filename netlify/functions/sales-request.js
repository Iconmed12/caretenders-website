// The public demo request and authenticated member onboarding request share a private queue.
const {checkRate,tooMany}=require('./_rate-limit');
const {requireMember}=require('./_require-member');
const {res,rpc,body,requestData,date}=require('./_sales');
exports.handler=async event=>{
 if(event.httpMethod==='GET'){
  if(!(await checkRate(event,'sales-slots',60,600,true)))return tooMany({'Content-Type':'application/json'});
  const q=event.queryStringParameters||{},kind=q.kind==='onboarding'?'onboarding':'demo';
  if(!date(q.date))return res(400,{error:'Choose a valid date.'});
  try{const slots=await rpc('cana_sales_available_slots',{p_date:q.date,p_kind:kind});return res(200,{slots:slots.map(x=>x.slot)});}catch{return res(503,{error:'Availability is temporarily unavailable.'});}
 }
 if(event.httpMethod!=='POST')return res(405,{error:'Method not allowed'});
 if(!(await checkRate(event,'sales-request',5,600,true)))return tooMany({'Content-Type':'application/json'});
 try{
  const b=body(event);
  if(b.website)return res(200,{ok:true});
  const kind=b.kind==='onboarding'?'onboarding':'demo';
  let verifiedEmail=null;
  if(kind==='onboarding'){
   const gate=await requireMember(event,{'Content-Type':'application/json','Cache-Control':'no-store'});
   if(gate.denied)return gate.denied;
   verifiedEmail=gate.user.email;
  }
  const data=requestData(b,kind,kind==='demo'?'website':'member',verifiedEmail);
  await rpc('cana_sales_book',data);
  // The database reserves the slot atomically; no private records are returned.
  return res(200,{ok:true,message:'Your meeting is booked. A confirmation email will follow, and our team will send your joining link.'});
 }catch(e){return res(e.status||400,{error:e.status?e.message:'Please check your details and try again.'});}
};
