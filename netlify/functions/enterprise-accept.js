const {verifyUser}=require('./_require-member');
const {digest,teamAction}=require('./_team');
const {checkRate,tooMany}=require('./_rate-limit');
const cors={'Content-Type':'application/json','Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'POST, OPTIONS'};
exports.handler=async function(event){
 if(event.httpMethod==='OPTIONS')return {statusCode:200,headers:cors,body:''};
 if(event.httpMethod!=='POST')return {statusCode:405,headers:cors,body:JSON.stringify({error:'Method not allowed'})};
 const user=await verifyUser(event);
 if(!user)return {statusCode:401,headers:cors,body:JSON.stringify({error:'Sign in with your invited email.'})};
 if(!(await checkRate(event,'team-accept',10,60,true)))return tooMany(cors);
 try{
   const token=String(JSON.parse(event.body||'{}').token||'');
   if(!/^inv_[0-9a-f]{64}$/.test(token))return {statusCode:400,headers:cors,body:JSON.stringify({error:'Invalid invitation.'})};
   const r=await teamAction({p_user:user.id,p_action:'accept',p_token:digest(token)});
   return {statusCode:200,headers:cors,body:JSON.stringify(r)};
 }catch(e){return {statusCode:e.status||400,headers:cors,body:JSON.stringify({error:e.status?e.message:'Could not accept invitation.'})};}
};
