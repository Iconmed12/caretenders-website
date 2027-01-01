const test=require('node:test');const assert=require('node:assert/strict');
const sales=require('../netlify/functions/_sales');
const {message}=require('../netlify/functions/sales-meeting-mail');
function nextWeekday(){let d=new Date(Date.now()+3*86400000);while([0,6].includes(d.getUTCDay()))d=new Date(+d+86400000);return d.toISOString().slice(0,10);}
test('public request validation, verified member identity and meeting link safety',()=>{
 const base={email:'someone@example.invalid',name:'Test Person',company:'Example',date:nextWeekday(),time:'10:00'};
 assert.equal(sales.requestData(base,'demo','website').p_email,base.email);
 assert.equal(sales.requestData(base,'onboarding','member','verified@example.invalid').p_email,'verified@example.invalid');
 assert.throws(()=>sales.requestData({...base,email:'bad'},'demo','website'));
 assert.equal(sales.meetingLink('javascript:alert(1)'),null);
 assert.equal(sales.meetingLink('https://user:pass@example.invalid'),null);
 assert.equal(sales.meetingLink('https://meet.google.com/abc-def-ghi'),'https://meet.google.com/abc-def-ghi');
});
test('meeting mail safely escapes input and renders UK time',()=>{
 const m=message({kind:'confirmation',recipient:'test@example.invalid',payload:{name:'<script>',kind:'demo',starts_at:'2027-07-01T09:00:00Z',duration:30,url:'https://meet.google.com/example'}});
 assert.match(m.html,/&lt;script&gt;/);assert.doesNotMatch(m.html,/<script>/);assert.match(m.html,/10:00/);assert.match(m.html,/Join your meeting/);
});
test('anonymous staff access and anonymous onboarding denied without creating records',async()=>{
 const original=global.fetch;const key=process.env.SUPABASE_SERVICE_KEY;process.env.SUPABASE_SERVICE_KEY='test';
 try{
 global.fetch=async(url)=>{if(url.includes('/rpc/rl_hit'))return new Response('true');throw Error('Unexpected network call');};
 let r=await require('../netlify/functions/admin-sales').handler({httpMethod:'GET',headers:{}});assert.equal(r.statusCode,401);
 r=await require('../netlify/functions/sales-request').handler({httpMethod:'POST',headers:{},body:JSON.stringify({kind:'onboarding'})});assert.equal(r.statusCode,401);
 }finally{global.fetch=original;if(key===undefined)delete process.env.SUPABASE_SERVICE_KEY;else process.env.SUPABASE_SERVICE_KEY=key;}
});
