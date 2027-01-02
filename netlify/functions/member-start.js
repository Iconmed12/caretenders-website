// Reserve a member generation job and, when necessary, a one-off review checkout.
const crypto = require('crypto');
const {admit}=require('./_tender-stages');
const { TERMS_VERSION } = require('./_draft-delivery');
const { checkRate, tooMany } = require('./_rate-limit');
const { requireMember } = require('./_require-member');
const { enterpriseSeatOwner, companyProfileByUser, enterpriseScope } = require('./_membership');
const { limitsFor } = require('./_reviews');
const { priceFor } = require('./_charges');
const pay = require('./_review-checkout');
const cors={'Content-Type':'application/json','Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'Content-Type, Authorization','Access-Control-Allow-Methods':'POST, OPTIONS'};
function response(statusCode,body){return {statusCode,headers:cors,body:JSON.stringify(body)}}
function result(job){return {member:true,jobId:job.id,email:job.client_email,tenderId:job.tender_id,reviewSource:job.request_payload.reviewSource,status:job.status};}
exports.handler=async function(event){
  if(event.httpMethod==='OPTIONS')return response(200,{});
  if(event.httpMethod!=='POST')return response(405,{error:'Method not allowed'});
  try{
    const b=JSON.parse(event.body||'{}');
    if(b.accessToken && !event.headers?.authorization && !event.headers?.Authorization)event.headers={...(event.headers||{}),authorization:'Bearer '+b.accessToken};
    const gate=await requireMember(event,cors);
    if(gate.denied)return gate.denied;
    if(!(await checkRate(event,'member-start',12,60,true)))return tooMany(cors);
    const user=gate.user;
    if(b.resumeJob){
      let job=await pay.loadJob(String(b.resumeJob));
      if(!job || job.request_user_id!==user.id || !job.request_payload)return response(404,{error:'Review request not found'});
      if(job.status==='awaiting_payment'){
        if(!job.stripe_session_id)return response(402,{error:'Payment has not been confirmed'});
        try { await pay.confirm(job.stripe_session_id,job.id); } catch(e){return response(402,{error:'Payment has not been confirmed. If you paid, contact Cana before retrying.'})}
        job=await pay.loadJob(job.id);
      }
      if(job.status==='pending')await pay.trigger(job.id);
      return response(200,result(job));
    }
    const tenderId=String(b.tenderId||'');
    if(!tenderId || tenderId.length>160 || !b.companyDetails || typeof b.companyDetails!=='object' || Array.isArray(b.companyDetails))return response(400,{error:'Missing tender or company profile'});
    if(JSON.stringify(b.companyDetails).length>120000)return response(400,{error:'Company details too large'});
    const rows=await pay.db('/rest/v1/tenders?id=eq.'+encodeURIComponent(tenderId)+'&status=in.(live,open,closing,urgent)&select=id,title,status,lots,tender_stages,cana_questions,cana_docs&limit=1');
    const tender=rows[0];
    if(!tender || tender.tender_stages!=null&&tender.status!=='live')return response(404,{error:'Tender is no longer available'});
    const review=['response','full'].includes(b.includedReview)?b.includedReview:null;
    if(b.wantsReview && !review)return response(400,{error:'Choose a review from the member page'});
    const co={...b.companyDetails,email:user.email};
    const seat=await enterpriseSeatOwner(user.email, user.id);
    if(seat){const op=await companyProfileByUser(seat.owner_user_id);if(op){co.name=op.company_name||co.name||'';if(op.founded_year)co.founded=op.founded_year;}}
    let lot=null;
    if(b.lotName||b.lotRef){
      lot=(Array.isArray(tender.lots)?tender.lots:[]).find(x=>String(x.name||'')===String(b.lotName||'')&&String(x.ref||'')===String(b.lotRef||''));
      if(!lot)return response(400,{error:'Invalid tender lot'});
    }
    let stage;
    try {stage=admit(tender,b.stageId,lot);} catch(e){return response(400,{error:e.message});}
    const scope=await enterpriseScope(user.email, user.id);
    const account=scope?.owner_email||user.email;
    const emails=[...new Set([user.email,account,...(scope?.emails||[])])];
    const requestId=b.requestId||crypto.randomUUID();
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(requestId))return response(400,{error:'Invalid request reference'});
    const amount=review?pay.amountFor(review):null;
    const quote=await pay.db('/rest/v1/rpc/reserve_cana_job',{method:'POST',body:JSON.stringify({
      p_id:requestId,p_user:user.id,p_email:user.email,p_account:account,p_scope:emails,p_review:review,p_limit:review?(limitsFor(gate.mem.sub?.plan)[review]||0):0,
      p_confirm:b.confirmPaid===true&&amount!==null,p_amount:amount,
      p_payload:{tenderId,tenderTitle:tender.title,stageId:stage?.id||null,stageLabel:stage?.label||null,companyDetails:co,includeSq:false,engagementVersion:b.engagementVersion===TERMS_VERSION?TERMS_VERSION:null,engagementConfirmedAt:b.engagementVersion===TERMS_VERSION?new Date().toISOString():null,lotName:lot?.name||null,lotRef:lot?.ref||null}
    })});
    if(quote.payment_required)return response(402,{paymentRequired:true,paymentAvailable:amount!==null,amount:priceFor(review),checkoutAmount:amount,error:amount===null?'Additional review checkout is not enabled yet. Contact Cana for payment arrangements.':'Your included reviews are used. Pay for this additional review before it is ordered.'});
    const job=await pay.loadJob(quote.job_id);
    if(!job||String(job.request_payload?.stageId||'')!==String(stage?.id||'')||String(job.request_payload?.lotRef||'')!==String(lot?.ref||''))return response(409,{error:'Request already used for a different stage or lot. Start a new generation.'});
    if(job.status==='awaiting_payment'){
      const session=await pay.checkout(job);
      if(session.paid){await pay.confirm((await pay.loadJob(job.id)).stripe_session_id,job.id);await pay.trigger(job.id);return response(200,result(await pay.loadJob(job.id)));}
      return response(200,{paymentRequired:true,checkoutUrl:session.url,jobId:job.id});
    }
    if(job.status==='pending')await pay.trigger(job.id);
    return response(200,result(job));
  }catch(e){console.error('Member generation:',e.message);return response(500,{error:'Could not start your request. Please try again or contact Cana.'});}
};

