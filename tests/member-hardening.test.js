const test=require('node:test');
const assert=require('node:assert/strict');
const {digest,newToken}=require('../netlify/functions/_team');
const endpoints=['company-shared','delete-vault-doc','process-vault-doc','push-test','register-push','saved-tenders','tender-alerts','tender-request-create','tender-request-mine','review-allowance','enterprise'];
test('team invitation secrets are random and stored as one-way digests',()=>{
 const t=newToken(); assert.match(t,/^inv_[a-f0-9]{64}$/); assert.notEqual(t,newToken()); assert.match(digest(t),/^[a-f0-9]{64}$/); assert.notEqual(digest(t),t);
});
test('all member-only endpoints reject unauthenticated or inactive callers',async()=>{
 const original=global.fetch;
 const key=process.env.SUPABASE_SERVICE_KEY; process.env.SUPABASE_SERVICE_KEY='test-only';
 try{
  global.fetch=async(url)=>{if(url.includes('/rpc/rl_hit'))return new Response('true');throw Error('Unexpected request');};
  for(const name of endpoints){let res=await require('../netlify/functions/'+name).handler({httpMethod:'POST',headers:{},body:'{}'});assert.equal(res.statusCode,401,name);}
  global.fetch=async(url)=>{
   if(url.includes('/auth/v1/user'))return new Response(JSON.stringify({id:'11111111-1111-4111-8111-111111111111',email:'test@example.invalid',email_confirmed_at:'2026-01-01T00:00:00Z'}));
   if(url.includes('/rpc/rl_hit'))return new Response('true');
   if(url.includes('/subscriptions?')||url.includes('/enterprise_members?'))return new Response('[]');
   throw Error('Unexpected network access: '+url);
  };
  for(const name of endpoints){let res=await require('../netlify/functions/'+name).handler({httpMethod:'POST',headers:{authorization:'Bearer mock'},body:'{}'});assert.equal(res.statusCode,403,name);}
 }finally{global.fetch=original;if(key===undefined)delete process.env.SUPABASE_SERVICE_KEY;else process.env.SUPABASE_SERVICE_KEY=key;}
});
