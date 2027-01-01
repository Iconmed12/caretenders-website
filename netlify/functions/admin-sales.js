// Internal CRM. Existing admin authentication excludes delivery-only writers.
const {requireAdmin,logAudit}=require('./_admin-auth');
const {res,db,rpc,body,uuid,date,str,requestData,meetingLink}=require('./_sales');
const {checkRate,tooMany}=require('./_rate-limit');
const {memberInfo}=require('./_membership');
const cols='id,company_name,contact_name,email,status,activated_at,applied_at';
exports.handler=async event=>{
 const denied=await requireAdmin(event,'admin-sales',{'Content-Type':'application/json','Cache-Control':'no-store'});if(denied)return denied;
 if(!(await checkRate(event,'admin-sales',60,60,true)))return tooMany({'Content-Type':'application/json'});
 try{
  if(event.httpMethod==='GET'){
   const q=event.queryStringParameters||{};
   if(q.lead){
    if(!uuid(q.lead))return res(400,{error:'Invalid prospect'});
    const [meetings,activity]=await Promise.all([db('cana_sales_meetings?lead_id=eq.'+q.lead+'&order=created_at.desc'),db('cana_sales_activity?lead_id=eq.'+q.lead+'&order=created_at.desc&limit=100')]);
    return res(200,{meetings,activity});
   }
   const [leads,meetings,applications,mails]=await Promise.all([
    db('cana_sales_leads?select=*&order=updated_at.desc&limit=500'),
    db('cana_sales_meetings?select=*&status=in.(requested,confirmed)&order=starts_at.asc.nullslast&limit=500'),
    db('membership_applications?select='+cols+'&order=applied_at.desc&limit=500'),
    db('cana_sales_mail?select=meeting_id,kind,revision,sent_at,attempts,last_error,cancelled_at&cancelled_at=is.null&order=available_at.desc&limit=500')
   ]);
   return res(200,{leads,meetings,applications,mails});
  }
  if(event.httpMethod!=='POST')return res(405,{error:'Method not allowed'});
  const b=body(event),actor=event._adminIdentity.email;
  if(b.action==='new'){
   const data=requestData(b,b.kind,'staff');
   if(b.kind==='onboarding'&&!(await memberInfo(data.p_email)).member)return res(403,{error:'Onboarding is available after membership activation.'});
   const r=await rpc('cana_sales_request',data);await logAudit(event,'sales_request_created',{lead_id:r.lead_id,kind:b.kind});return res(200,r);
  }
  if(!uuid(b.leadId))return res(400,{error:'Invalid prospect'});
  const data={p_action:b.action,p_lead:b.leadId,p_actor:actor,p_note:str(b.note,3000)};
  if(b.action==='update'){
   if(!['new','demo_booked','demo_completed','awaiting_decision','application','activated','closed'].includes(b.stage)||b.followUp&&!date(b.followUp))return res(400,{error:'Invalid pipeline details'});
   data.p_stage=b.stage;data.p_follow_up=b.followUp||null;
  }else{
   if(!uuid(b.meetingId)||!['schedule','complete','cancel','no_show','send_application'].includes(b.action))return res(400,{error:'Invalid meeting action'});
   data.p_meeting=b.meetingId;
   if(b.action==='schedule'){
    if(!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(b.local||'')||!meetingLink(b.url))return res(400,{error:'Choose a UK date, time and valid HTTPS meeting link.'});
    data.p_local=b.local;data.p_url=meetingLink(b.url);
   }
  }
  const r=await rpc('cana_sales_manage',data);
  await logAudit(event,'sales_'+b.action,{lead_id:b.leadId,meeting_id:b.meetingId||null});
  return res(200,r);
 }catch(e){return res(e.status||400,{error:e.status?e.message:'Unable to complete the sales action.'});}
};
