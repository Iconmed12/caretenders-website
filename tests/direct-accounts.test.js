const test=require('node:test');const assert=require('node:assert/strict');
const {handler,validate}=require('../netlify/functions/admin-direct-accounts');
const {subIsActive}=require('../netlify/functions/_membership');
const {validSlot}=require('../netlify/functions/_sales');
test('validation and exact complimentary expiry',()=>{
 const b={email:'trial@example.invalid',name:'Test User',company:'Test',password:'a-long-test-password',kind:'test',days:30};
 assert.ok(validate(b));assert.ok(validate({...b,password:'Q7z!2kMv'}));assert.equal(validate({...b,password:'Q7z!2kM'}),null);assert.equal(validate({...b,days:0}),null);assert.equal(validate({...b,kind:'owner'}),null);assert.equal(validate({...b,password:'short'}),null);assert.equal(validate({...b,email:'invalid'}),null);
 assert.equal(subIsActive({product:'complimentary',status:'active',current_period_end:new Date(Date.now()-1000).toISOString()}),false);
 assert.equal(subIsActive({product:'complimentary',status:'suspended',current_period_end:new Date(Date.now()+100000).toISOString()}),false);
 assert.equal(subIsActive({product:'complimentary',status:'active',current_period_end:new Date(Date.now()+100000).toISOString()}),true);
});
test('anonymous direct-account creation denied',async()=>{let r=await handler({httpMethod:'POST',headers:{},body:'{}'});assert.equal(r.statusCode,401);});
test('exact UK date/time mandatory, weekday and notice enforced',()=>{const now=Date.parse('2027-07-01T08:00:00Z');assert.equal(validSlot('2027-07-02','09:00','demo',now),true);assert.equal(validSlot('2027-07-02','08:30','demo',now),false);assert.equal(validSlot('2027-07-03','10:00','demo',now),false);assert.equal(validSlot('2027-07-02','16:30','onboarding',now),false);assert.equal(validSlot('2027-07-02','Flexible','demo',now),false);});
