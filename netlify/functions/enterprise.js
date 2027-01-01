const {requireMember}=require('./_require-member');
const {digest,newToken,teamAction}=require('./_team');
const {checkRate,tooMany}=require('./_rate-limit');
// Enterprise ("company circle") management for customers.
//   GET               -> the caller's enterprise context (owner overview, or member view, or none)
//   POST {action:create, name}                -> create an enterprise (caller becomes owner)
//   POST {action:invite, email, department}   -> owner invites a seat (emails a join link)
//   POST {action:remove, memberId}            -> owner removes/cancels a seat
// Auth is the caller's own Supabase token (verified via /auth/v1/user). All DB
// access uses the service key (tables are RLS-locked). Owner-only actions are
// enforced by checking the caller owns the enterprise.

const SB_URL = 'https://igpjfpncfuawikoyzfcd.supabase.co';
const FROM = 'Cana <noreply@getcana.co.uk>';
const SITE = 'https://getcana.co.uk';

exports.handler = async (event) => {
  const cors = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS'
  };
  if (event.httpMethod === 'OPTIONS') return { statusCode: 200, headers: cors, body: '' };

  const SB_KEY = process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  function sb(path, opts) {
    return fetch(SB_URL + path, Object.assign({ headers: { apikey: SB_KEY, Authorization: 'Bearer ' + SB_KEY, 'Content-Type': 'application/json' } }, opts || {}));
  }
  function esc(s) { return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  try {
    const gate=await requireMember(event,cors);if(gate.denied)return gate.denied;
    const user=gate.user;
    if(event.httpMethod==='POST'&&!(await checkRate(event,'team-write',12,60,true)))return tooMany(cors);

    // Resolve the caller's enterprise: as owner first, else as an active member.
    async function findEnterpriseForUser() {
      var oRes = await sb('/rest/v1/enterprises?owner_user_id=eq.' + encodeURIComponent(user.id) + '&select=*&limit=1');
      var owned = oRes.ok ? (await oRes.json())[0] : null;
      if (owned) return { ent: owned, role: 'owner' };
      var mRes = await sb('/rest/v1/enterprise_members?user_id=eq.' + encodeURIComponent(user.id) + '&status=eq.active&select=enterprise_id,department&limit=1');
      var mem = mRes.ok ? (await mRes.json())[0] : null;
      if (mem) {
        var eRes = await sb('/rest/v1/enterprises?id=eq.' + encodeURIComponent(mem.enterprise_id) + '&select=*&limit=1');
        var ent = eRes.ok ? (await eRes.json())[0] : null;
        if (ent) return { ent: ent, role: 'member', department: mem.department };
      }
      return null;
    }

    // ── GET: return context ──
    if (event.httpMethod === 'GET') {
      var ctx = await findEnterpriseForUser();
      if (!ctx) return { statusCode: 200, headers: cors, body: JSON.stringify({ role: null }) };
      if (ctx.role === 'member') {
        // Members can SEE the roster (who is who and their department), read-only.
        var mListRes = await sb('/rest/v1/enterprise_members?enterprise_id=eq.' + encodeURIComponent(ctx.ent.id) + '&status=in.(invited,active)&select=email,department,role,status&order=created_at.asc');
        var mList = mListRes.ok ? (await mListRes.json()) : [];
        return { statusCode: 200, headers: cors, body: JSON.stringify({ role: 'member', enterprise: { name: ctx.ent.name }, department: ctx.department, members: mList }) };
      }
      // Owner overview: members + a simple bid count per member email.
      var listRes = await sb('/rest/v1/enterprise_members?enterprise_id=eq.' + encodeURIComponent(ctx.ent.id) + '&status=in.(invited,active)&select=id,email,department,role,status,joined_at&order=created_at.asc');
      var members = listRes.ok ? (await listRes.json()) : [];
      var emails = members.map(function (m) { return (m.email || '').toLowerCase(); }).filter(Boolean);
      var counts = {};
      if (emails.length) {
        var inList = emails.map(function (e) { return encodeURIComponent(e); }).join(',');
        var jRes = await sb('/rest/v1/cana_jobs?client_email=in.(' + inList + ')&select=client_email');
        if (jRes.ok) { (await jRes.json()).forEach(function (j) { var k = (j.client_email || '').toLowerCase(); counts[k] = (counts[k] || 0) + 1; }); }
      }
      members.forEach(function (m) { m.bids = counts[(m.email || '').toLowerCase()] || 0; });
      return { statusCode: 200, headers: cors, body: JSON.stringify({
        role: 'owner',
        enterprise: { id: ctx.ent.id, name: ctx.ent.name, seat_limit: ctx.ent.seat_limit },
        seats_used: members.length,
        members: members
      }) };
    }

    if(event.httpMethod!=='POST')return {statusCode:405,headers:cors,body:JSON.stringify({error:'Method not allowed'})};
    const body=JSON.parse(event.body||'{}');
    const action=body.action;
    if(action==='create'){
      const result=await teamAction({p_user:user.id,p_action:'create',p_name:String(body.name||'').trim().slice(0,120)});
      return {statusCode:200,headers:cors,body:JSON.stringify({ok:true,enterprise:{id:result.enterprise_id,name:body.name,seat_limit:2}})};
    }
    const mine=await findEnterpriseForUser();
    if(!mine||mine.role!=='owner')return {statusCode:403,headers:cors,body:JSON.stringify({error:'Only the company owner can manage team seats.'})};
    if(action==='invite'){
      const email=String(body.email||'').trim().toLowerCase(),department=String(body.department||'').trim().slice(0,100);
      if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))return {statusCode:400,headers:cors,body:JSON.stringify({error:'Enter a valid email address.'})};
      const raw=newToken();
      await teamAction({p_user:user.id,p_action:'invite',p_team:mine.ent.id,p_email:email,p_department:department,p_token:digest(raw)});
      const link=SITE+'/join.html?token='+encodeURIComponent(raw);
      let emailed=false;
      try{
        if(process.env.RESEND_API_KEY){
          const r=await fetch('https://api.resend.com/emails',{method:'POST',headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json'},body:JSON.stringify({from:FROM,to:email,subject:'Invitation to join '+mine.ent.name+' on Cana',html:'<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto"><h2>Join '+esc(mine.ent.name)+' on Cana</h2><p>Your company has invited you to its membership team. This invitation expires in seven days.</p><p><a href="'+link+'">Accept your invitation</a></p></div>'})});
          emailed=r.ok;
        }
      }catch(e){}
      return {statusCode:200,headers:cors,body:JSON.stringify({ok:true,emailed,invitationLink:emailed?null:link})};
    }
    if(action==='remove'){
      await teamAction({p_user:user.id,p_action:'remove',p_team:mine.ent.id,p_seat:String(body.memberId||'')});
      return {statusCode:200,headers:cors,body:JSON.stringify({ok:true})};
    }
    return {statusCode:400,headers:cors,body:JSON.stringify({error:'Unknown team action'})};
  } catch (err) {
    return { statusCode: err.status || 500, headers: cors, body: JSON.stringify({ error: err.status?err.message:'Could not update your team.' }) };
  }
};
