// The public demo request and authenticated member onboarding request share a private queue.
const {checkRate,tooMany}=require('./_rate-limit');
const {requireMember}=require('./_require-member');
const {res,rpc,body,requestData}=require('./_sales');
exports.handler=async event=>{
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
  await rpc('cana_sales_request',data);
  // Identical response for repeat requests; does not disclose existing prospect records.
  return res(200,{ok:true,message:'Your request has been received. Our team will confirm your appointment by email.'});
 }catch(e){return res(e.status||400,{error:e.status?e.message:'Please check your details and try again.'});}
};
