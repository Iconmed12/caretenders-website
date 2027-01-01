const test=require('node:test'),assert=require('node:assert/strict');
const pay=require('../netlify/functions/_review-checkout');
const charges=require('../netlify/functions/_charges');
test('review prices and test-only checkout guard',()=>{
 process.env.STRIPE_SECRET_KEY='sk_test_dummy';process.env.STRIPE_GO_LIVE='false';
 assert.equal(pay.amountFor('response'),100);assert.equal(pay.amountFor('full'),100);
 process.env.STRIPE_SECRET_KEY='sk_live_dummy';assert.equal(pay.amountFor('full'),null);
 process.env.STRIPE_GO_LIVE='true';assert.equal(pay.amountFor('response'),25000);assert.equal(pay.amountFor('full'),75000);
 process.env.STRIPE_GO_LIVE='false';
});
test('direct card charging retired',async()=>{
 global.fetch=async()=>{throw Error('unexpected external request')};
 assert.equal((await charges.chargeNow({amount:75000})).status,'disabled');
 for(const name of ['request-review','admin-retry-review-charge','business-account-apply','complete-sq','save-cana-response','send-responses','fill-sq-doc','preview-sq-doc']){
  const r=await require('../netlify/functions/'+name).handler({httpMethod:'POST',headers:{},body:'{}'});
  assert.equal(r.statusCode,410,name);
 }
});
test('unverified membership and generation access denied without provider calls',async()=>{
 global.fetch=async()=>{throw Error('unexpected external request')};
 const r=await require('../netlify/functions/check-membership').handler({httpMethod:'GET',headers:{},queryStringParameters:{email:'other@example.invalid'}});
 assert.equal(r.statusCode,401);
 const g=await require('../netlify/functions/member-start').handler({httpMethod:'POST',headers:{},body:'{}'});
 assert.equal(g.statusCode,401);
});
test('one-off checkout uses exact amount and stable idempotency reference',async()=>{
 process.env.STRIPE_SECRET_KEY='sk_test_dummy';process.env.SUPABASE_SERVICE_KEY='fake';
 let provider=0;let job={id:'job-test',status:'awaiting_payment',checkout_amount:100,request_user_id:'test-user',client_email:'test@example.invalid',tender_id:'test-tender',request_payload:{reviewScope:'full'}};
 global.fetch=async(url,opt)=>{
  if(url.includes('api.stripe.com')){
   provider++;assert.equal(opt.headers['Idempotency-Key'],'cana-review-job-test');const b=new URLSearchParams(opt.body);assert.equal(b.get('mode'),'payment');assert.equal(b.get('line_items[0][price_data][unit_amount]'),'100');assert.equal(b.get('metadata[user_id]'),'test-user');
   return new Response(JSON.stringify({id:'cs_test_dummy',status:'open',url:'https://checkout.stripe.com/test'}));
  }
  assert(url.includes('/rest/v1/cana_jobs'));return new Response(null,{status:204});
 };
 assert.deepEqual(await pay.checkout(job),{url:'https://checkout.stripe.com/test'});assert.equal(provider,1);
});
test('Stripe paid session must match the member, job and exact amount', async()=>{
 process.env.STRIPE_SECRET_KEY='sk_test_dummy';process.env.SUPABASE_SERVICE_KEY='fake';
 const job={id:'job-test',request_user_id:'test-user',checkout_amount:100,stripe_session_id:'cs_test',request_payload:{reviewScope:'full'}};
 let amount=200,called=0;
 global.fetch=async(url,opt)=>{
   if(url.includes('api.stripe.com'))return new Response(JSON.stringify({id:'cs_test',client_reference_id:'job-test',metadata:{product:'cana_review_checkout',job_id:job.id,user_id:job.request_user_id},mode:'payment',payment_status:'paid',currency:'gbp',payment_intent:'pi_test',amount_total:amount}));
   if(url.includes('/rest/v1/cana_jobs'))return new Response(JSON.stringify([job]));
   called++;assert(url.includes('/rpc/confirm_cana_review_checkout'));return new Response(JSON.stringify({status:'pending'}));
 };
 await assert.rejects(()=>pay.confirm('cs_test'),/does not match/);
 assert.equal(called,0);amount=100;assert.equal((await pay.confirm('cs_test')).status,'pending');assert.equal(called,1);
});
