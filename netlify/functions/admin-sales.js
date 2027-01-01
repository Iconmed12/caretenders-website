// Internal CRM. Existing admin authentication excludes delivery-only writers.
const {requireAdmin,logAudit}=require('./_admin-auth');
const {res,db,rpc,body,uuid,date,str,requestData,meetingLink}=require('./_sales');
const {checkRate,tooMany}=require('./_rate-limit');
const {memberInfo}=require('./_membership');
exports.handler=async event=>{
 const denied=await requireAdmin(event,'admin-sales',{'Content-Type':'application/json','Cache-Control':'no-store'});if(denied)return denied;
 if(!(await checkRate(event,'admin-sales',60,60,true)))return tooMany({'Content-Type':'application/json'});
 try{
  if(event.httpMethod==='GET'){
   const q=event.queryStringParameters||{};
   if(q.date){
    if(!date(q.date)||!['demo','onboarding'].includes(q.kind)||q.exclude&&!uuid(q.exclude))return res(400,{error:'Invalid date or meeting'});
    const slots=await rpc('cana_sales_available_slots',{p_date:q.date,p_kind:q.kind,p_exclude:q.exclude||null});
    return res(200,{slots:slots.map(x=>x.slot)});
   }
   if(q.lead){
    if(!uuid(q.lead))return res(400,{error:'Invalid prospect'});
    const active=await db('cana_sales_leads?id=eq.'+q.lead+'&archived_at=is.null&select=id');if(!active.length)return res(404,{error:'Prospect not found'});
    const [meetings,activity]=await Promise.all([db('cana_sales_meetings?lead_id=eq.'+q.lead+'&order=created_at.desc'),db('cana_sales_activity?lead_id=eq.'+q.lead+'&order=created_at.desc&limit=100')]);
    return res(200,{meetings,activity});
   }
   const [leads,meetings,mails]=await Promise.all([
    db('cana_sales_leads?select=*&archived_at=is.null&order=updated_at.desc&limit=500'),
    db('cana_sales_meetings?select=*,cana_sales_leads!inner(archived_at)&cana_sales_leads.archived_at=is.null&status=in.(requested,confirmed)&order=starts_at.asc.nullslast&limit=500'),
    db('cana_sales_mail?select=meeting_id,kind,revision,sent_at,attempts,last_error,cancelled_at&cancelled_at=is.null&order=available_at.desc&limit=500')
   ]);
   return res(200,{leads,meetings,mails});
  }
  if(event.httpMethod!=='POST')return res(405,{error:'Method not allowed'});
  const b=body(event),actor=event._adminIdentity.email;
  if(b.action==='new'){
   const data=requestData(b,b.kind,'staff');
   if(b.kind==='onboarding'&&!(await memberInfo(data.p_email)).member)return res(403,{error:'Onboarding is available after membership activation.'});
   const r=await rpc('cana_sales_book',data);await logAudit(event,'sales_booking_created',{lead_id:r.lead_id,kind:b.kind});return res(200,r);
  }
  if(!uuid(b.leadId))return res(400,{error:'Invalid prospect'});
  if(b.action==='delete'){
   if(b.confirm!==true)return res(400,{error:'Confirm prospect deletion first.'});
   const r=await rpc('cana_sales_archive',{p_lead:b.leadId,p_actor:actor});
   await logAudit(event,'sales_prospect_deleted',{lead_id:b.leadId,cancelled:r.cancelled});return res(200,r);
  }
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
