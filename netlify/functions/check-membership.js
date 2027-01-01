// Membership information belongs to the authenticated account, not an email query.
const { verifyUser }=require('./_require-member');
const { memberInfo }=require('./_membership');
exports.handler=async function(event){
  const headers={'Content-Type':'application/json','Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Authorization, Content-Type'};
  if(event.httpMethod==='OPTIONS')return {statusCode:200,headers,body:''};
  const user=await verifyUser(event);
  if(!user)return {statusCode:401,headers,body:JSON.stringify({member:false,has_account:false})};
  const mem=await memberInfo(user.email, user.id);const sub=mem.sub;
  return {statusCode:200,headers,body:JSON.stringify({member:!!mem.member,via:mem.via,has_account:true,plan:sub?.plan||null,status:sub?.status||null,term_months:sub?.term_months||null,current_period_end:sub?.current_period_end||null,created_at:sub?.created_at||null})};
};
