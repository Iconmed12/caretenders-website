const crypto=require('crypto');
const SB='https://igpjfpncfuawikoyzfcd.supabase.co';
function digest(token){return crypto.createHash('sha256').update(String(token)).digest('hex');}
function newToken(){return 'inv_'+crypto.randomBytes(32).toString('hex');}
async function teamAction(args){
  const key=process.env.SUPABASE_SERVICE_KEY||process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!key)throw Error('Team service unavailable');
  const r=await fetch(SB+'/rest/v1/rpc/manage_cana_team',{method:'POST',headers:{apikey:key,Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify(args)});
  const body=await r.json().catch(()=>({}));
  if(!r.ok){const message=String(body.message||'');const safe=['Active individual membership required','Already part of a team','Invalid company name','Invalid or expired invitation','Inviting membership inactive','Seat unavailable','No available seat','Active team owner required','Invalid invitation','This person already belongs to a team','This person already has a pending invitation','All team seats are in use','Confirmed sign-in required'];throw Object.assign(Error(safe.includes(message)?message:'Could not update team. Please try again.'),{status:safe.includes(message)?409:502});}
  return body;
}
module.exports={digest,newToken,teamAction};
