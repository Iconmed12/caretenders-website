// One-off review checkout. Never charge a saved card in the background.
const { priceFor, labelFor } = require('./_charges');
const SB = 'https://igpjfpncfuawikoyzfcd.supabase.co';
const SITE = 'https://getcana.co.uk';
function key() { return process.env.STRIPE_SECRET_KEY || process.env.Stripe_Key || ''; }
function amountFor(type) {
  const k=key();
  if (k.startsWith('sk_test_')) return 100;
  if (k.startsWith('sk_live_') && process.env.STRIPE_GO_LIVE === 'true') return priceFor(type);
  return null;
}
async function db(path, opts={}) {
  const svc=process.env.SUPABASE_SERVICE_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!svc) throw Error('Server not configured');
  const r=await fetch(SB+path,{...opts,headers:{apikey:svc,Authorization:'Bearer '+svc,'Content-Type':'application/json',...(opts.headers||{})}});
  if (!r.ok) throw Error('Could not update review request');
  if (r.status===204) return null;
  return r.json();
}
async function stripe(path,opts={}) {
  const k=key();
  if (!k) throw Error('Payment service unavailable');
  const r=await fetch('https://api.stripe.com/v1/'+path,{...opts,headers:{Authorization:'Bearer '+k,'Stripe-Version':'2024-06-20',...(opts.headers||{})}});
  const v=await r.json();
  if (!r.ok) throw Error('Payment service unavailable');
  return v;
}
async function loadJob(id) {
  const rows=await db('/rest/v1/cana_jobs?id=eq.'+encodeURIComponent(id)+'&select=*&limit=1');
  return rows[0]||null;
}
async function checkout(job) {
  if (!job || job.status!=='awaiting_payment' || job.checkout_amount!==amountFor(job.request_payload.reviewScope)) throw Error('Checkout unavailable');
  let s;
  if (job.stripe_session_id) {
    s=await stripe('checkout/sessions/'+encodeURIComponent(job.stripe_session_id));
  } else {
    const url=SITE+'/cana.html?tender='+encodeURIComponent(job.tender_id);
    const body=new URLSearchParams({
      mode:'payment', customer_email:job.client_email, client_reference_id:job.id,
      success_url:url+'&review_job='+encodeURIComponent(job.id),
      cancel_url:url+'&review_cancelled=1',
      'payment_method_types[0]':'card',
      'line_items[0][quantity]':'1',
      'line_items[0][price_data][currency]':'gbp',
      'line_items[0][price_data][unit_amount]':String(job.checkout_amount),
      'line_items[0][price_data][product_data][name]':labelFor(job.request_payload.reviewScope)+(job.checkout_amount===100?' (test payment)':''),
      'metadata[product]':'cana_review_checkout','metadata[job_id]':job.id,
      'metadata[user_id]':job.request_user_id
    });
    s=await stripe('checkout/sessions',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded','Idempotency-Key':'cana-review-'+job.id},body:body.toString()});
    await db('/rest/v1/cana_jobs?id=eq.'+encodeURIComponent(job.id)+'&stripe_session_id=is.null',{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({stripe_session_id:s.id})});
  }
  if (s.payment_status==='paid') return {paid:true};
  if (s.status!=='open' || !s.url || !s.url.startsWith('https://checkout.stripe.com/')) throw Error('Checkout expired. Start a new review request.');
  return {url:s.url};
}
async function confirm(sessionId, expectedJob) {
  const s=await stripe('checkout/sessions/'+encodeURIComponent(sessionId));
  if (!s.metadata || s.metadata.product!=='cana_review_checkout' || s.mode!=='payment' || s.payment_status!=='paid' || s.currency!=='gbp' || !s.payment_intent) throw Error('Payment not confirmed');
  const job=await loadJob(s.metadata.job_id);
  if (!job || (expectedJob && job.id!==expectedJob) || job.request_user_id!==s.metadata.user_id ||
      job.id!==s.client_reference_id || job.checkout_amount!==s.amount_total ||
      (job.stripe_session_id && job.stripe_session_id!==s.id)) throw Error('Checkout does not match review');
  return db('/rest/v1/rpc/confirm_cana_review_checkout',{method:'POST',body:JSON.stringify({
    p_job:job.id,p_session:s.id,p_intent:typeof s.payment_intent==='string'?s.payment_intent:s.payment_intent.id,p_amount:s.amount_total
  })});
}
async function trigger(jobId) {
  const r=await fetch(SITE+'/.netlify/functions/generate-cana-background',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({jobId})});
  if (!r.ok) throw Error('Could not queue generation');
}
module.exports={amountFor,db,loadJob,checkout,confirm,trigger};
