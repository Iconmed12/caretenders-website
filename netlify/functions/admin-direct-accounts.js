const {requireManager,logAudit}=require('./_admin-auth');
const {checkRate,tooMany}=require('./_rate-limit');
const {res,db,rpc,body,str,email,validEmail,uuid}=require('./_sales');
const SB='https://igpjfpncfuawikoyzfcd.supabase.co';
const headers={'Content-Type':'application/json','Cache-Control':'no-store'};
const kinds=['test','trial','complimentary'];
const durations=[7,14,30,90,365];
function validate(b){
 const em=email(b.email),name=str(b.name,150),company=str(b.company,200),password=b.password;
 if(!validEmail(em)||!/^[a-z0-9.!#$%&*+/=?^_`{|}~-]+@[a-z0-9.-]+$/i.test(em)||!name||!company||typeof password!=='string'||password.length<12||Buffer.byteLength(password)>72||!kinds.includes(b.kind)||!durations.includes(b.days))return null;
 return {em,name,company,password,kind:b.kind,days:b.days};
}
async function createAuth(v){
 const k=process.env.SUPABASE_SERVICE_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
 if(!k)throw Error('Service unavailable');
 const name=v.name.split(/\s+/);
 const r=await fetch(SB+'/auth/v1/admin/users',{method:'POST',headers:{apikey:k,Authorization:'Bearer '+k,'Content-Type':'application/json'},body:JSON.stringify({email:v.em,password:v.password,email_confirm:true,user_metadata:{full_name:v.name,first_name:name[0],last_name:name.slice(1).join(' '),company_name:v.company}})});
 if(!r.ok)return null;
 const u=await r.json();return uuid(u.id)?u.id:null;
}
exports.handler=async event=>{
 const denied=await requireManager(event,'admin-direct-accounts',headers);if(denied)return denied;
 if(!(await checkRate(event,'admin-direct-accounts',30,60,true)))return tooMany(headers);
 try{
  if(event.httpMethod==='GET')return res(200,{accounts:await rpc('cana_direct_accounts_list',{})});
  if(event.httpMethod!=='POST')return res(405,{error:'Method not allowed'});
  const b=body(event);
  if(b.action==='create'){
   const v=validate(b);if(!v)return res(400,{error:'Enter a valid email, name, company, access type, duration and password of at least 12 characters.'});
   const owners=String(process.env.ADMIN_EMAILS||'').split(',').map(x=>x.trim().toLowerCase());
   if(owners.includes(v.em)||v.em.endsWith('@staff.getcana.co.uk'))return res(409,{error:'Staff and owner accounts cannot be created here.'});
   if(!(await rpc('cana_direct_account_available',{p_email:v.em})))return res(409,{error:'This email already has a login, membership, application or team record. Use a new email.'});
   const id=await createAuth(v);if(!id)return res(409,{error:'Could not create login. It may already exist.'});
   try{await rpc('cana_direct_account_create',{p_user:id,p_email:v.em,p_name:v.name,p_company:v.company,p_kind:v.kind,p_days:v.days});}
   catch{await logAudit(event,'direct_account_provision_failed',{user_id:id,email:v.em});return res(503,{error:'Login created but access could not be granted. Contact the administrator before using this login.'});}
   await logAudit(event,'direct_account_created',{user_id:id,email:v.em,kind:v.kind,days:v.days});return res(201,{ok:true,email:v.em});
  }
  if(!uuid(b.id)||!['suspend','reactivate','extend'].includes(b.action)||((b.action!=='suspend')&&!durations.includes(b.days)))return res(400,{error:'Invalid account action'});
  await rpc('cana_direct_account_manage',{p_user:b.id,p_action:b.action,p_days:b.days||30});
  await logAudit(event,'direct_account_'+b.action,{user_id:b.id,days:b.days||null});return res(200,{ok:true});
 }catch{return res(503,{error:'Account service unavailable. Please try again.'});}
};
exports.validate=validate;
