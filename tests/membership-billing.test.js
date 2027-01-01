const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const crypto = require('node:crypto');
const load = (path, values={}) => {
  const c=vm.createContext({console, Intl, Date, URLSearchParams, ...values});
  vm.runInContext(fs.readFileSync(path,'utf8'),c);
  return c;
};
const inv={id:'invoice-test',plan:'monthly',split_months:12,amount_total:250000,due_on:'2027-01-01',status:'part_paid'};
test('schedule uses due dates plus explicit instalment slots and ignores voided receipts',()=>{
  const c=load('public/admin-member-profile.js');
  const rows=c.mpSchedule(inv,[
    {instalment_no:1,amount:20833,paid_at:'2027-01-01T12:00:00Z'},
    {instalment_no:1,amount:20833,paid_at:'2027-01-01T12:00:00Z',voided_at:'2027-01-01T12:01:00Z'},
    {instalment_no:3,amount:20833,paid_at:'2027-03-04T12:00:00Z'}
  ]);
  assert.equal(rows[0].paid,20833);
  assert.equal(rows[1].due,'2027-02-01');
  assert.equal(rows[1].paid,0);
  assert.equal(rows[2].due,'2027-03-01');
  assert.equal(rows[2].received,'4 Mar 2027');
  assert.equal(rows[11].amount,20837);
  assert.equal(rows.reduce((sum,r)=>sum+r.amount,0),250000);
});
test('month ends clamp independently without shifting March',()=>{
  const c=load('public/admin-member-profile.js');
  assert.equal(c.mpAddMonths('2027-01-31',1),'2027-02-28');
  assert.equal(c.mpAddMonths('2027-01-31',2),'2027-03-31');
  assert.equal(c.mpAddMonths('2028-01-31',1),'2028-02-29');
});
test('partial payment remains partial',()=>{
  const c=load('public/admin-member-profile.js');
  const rows=c.mpSchedule(inv,[{instalment_no:12,amount:20833,paid_at:'2027-12-01T12:00:00Z'}]);
  assert.equal(rows[11].amount-rows[11].paid,4);
});
test('double-click in the confirmation modal only sends one request and preserves slot 7',async()=>{
  const nodes={invPayRef:{value:'TX-7'},invPayDate:{value:'2027-01-01'},invPayConfirm:{disabled:false},invPayOverlay:{classList:{remove(){},add(){}}}};
  const c=load('public/admin-memberships.js',{document:{getElementById:id=>nodes[id]},showToast(){},alert(){},loadMemberships(){}});
  let received,requests=0;
  c.mbInvoicePost=async payload=>{requests++;received=payload;await new Promise(resolve=>setTimeout(resolve,15));return {status:'part_paid'}};
  c._invPayInvId='invoice-test';c._invPayInst=7;
  await Promise.all([c.invPayDo(),c.invPayDo()]);
  assert.equal(requests,1);assert.equal(received.instalment_no,7);assert.equal(nodes.invPayConfirm.disabled,false);
});
test('manual endpoint uses transactional writer and no Stripe calls, handles duplicate',async()=>{
  let sent;
  const fetch=async(url,options)=>{
    if(url.includes('/membership_invoices?'))return {ok:true,json:async()=>[inv]};
    assert.match(url,/\/rpc\/record_cana_membership_payment$/);
    sent=JSON.parse(options.body);return {ok:true,json:async()=>({ok:true,duplicate:true,status:'part_paid',paid:20833})};
  };
  const exports={};
  const c=load('netlify/functions/admin-invoice.js',{exports,fetch,process:{env:{SUPABASE_SERVICE_KEY:'test'}},require:name=>name==='crypto'?crypto:name==='./_admin-auth'?{requireAdmin:async e=>{e._adminIdentity={email:'test-admin@example.invalid'};return null},logAudit:async()=>{throw Error('audit must not double log')}}:{sendInvoiceEmail:async()=>({})}});
  const res=await exports.handler({httpMethod:'POST',body:JSON.stringify({action:'record_payment',invoice_id:'invoice-test',instalment_no:7,reference:'tx7'})});
  assert.equal(res.statusCode,200);assert.equal(sent.p_instalment,7);assert.equal(sent.p_amount,null);assert.equal(JSON.parse(res.body).duplicate,true);
});
test('Stripe checkout and invoice events use the identical verified receipt reference and slot',async()=>{
  const start=Date.parse('2027-01-01T10:00:00Z')/1000;
  const receipt={id:'in_test_1',subscription:'sub_test',status:'paid',currency:'gbp',amount_paid:20833,lines:{data:[{type:'subscription',period:{start}}]},status_transitions:{paid_at:start}};
  const sub={id:'sub_test',start_date:start,metadata:{product:'membership_monthly',invoice_id:'invoice-test'}};
  const sent=[];
  const exports={};
  load('netlify/functions/stripe-webhook.js',{exports,Buffer,require:name=>crypto,process:{env:{STRIPE_WEBHOOK_SECRET:'secret',STRIPE_SECRET_KEY:'sk_test_mock',SUPABASE_SERVICE_KEY:'test'}},fetch:async(url,opts)=>{
    if(url.includes('/v1/invoices/in_test_1'))return {ok:true,json:async()=>receipt};
    if(url.includes('/v1/subscriptions/sub_test'))return {ok:true,json:async()=>sub};
    if(url.includes('/rpc/record_cana_membership_payment')){sent.push(JSON.parse(opts.body));return {ok:true,json:async()=>({ok:true,stripe_months:1})};}
    throw Error('Unexpected network call '+url);
  }});
  async function fire(type,object){
    const body=JSON.stringify({type,data:{object}}),t=Math.floor(Date.now()/1000),sig=crypto.createHmac('sha256','secret').update(t+'.'+body).digest('hex');
    return exports.handler({body,headers:{'stripe-signature':'t='+t+',v1='+sig}});
  }
  assert.equal((await fire('checkout.session.completed',{mode:'subscription',metadata:sub.metadata,invoice:receipt.id,subscription:sub.id})).statusCode,200);
  assert.equal((await fire('invoice.payment_succeeded',receipt)).statusCode,200);
  assert.equal(sent.length,2);assert.equal(sent[0].p_reference,sent[1].p_reference);assert.equal(sent[0].p_instalment,1);assert.equal(sent[1].p_amount,20833);
});
