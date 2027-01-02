const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const html = fs.readFileSync(require.resolve('../public/cana.html'),'utf8');
const source = fs.readFileSync(require.resolve('../public/cana-core.js'),'utf8');
const tick = () => new Promise(resolve=>setImmediate(resolve));
const pending = () => { let resolve; const promise = new Promise(r=>resolve=r); return {promise,resolve}; };
function boot(opts={}) {
  const states=['entry','form','member','loading'].map(name=>({id:'state-'+name,active:name==='entry',classList:{add(){this.owner.active=true;},remove(){this.owner.active=false;}}}));
  states.forEach(s=>s.classList.owner=s);
  const els=new Map(states.map(s=>[s.id,s]));
  const elem=id=>{if(!els.has(id))els.set(id,{textContent:'',innerHTML:'',style:{},appendChild(){}});return els.get(id);};
  const steps=elem('steps');steps.style.display='none';
  const requests=[], redirects=[], timers=[];
  const session={user:{email:'member@example.com',id:'user1'},access_token:'test-token'};
  let authCount=0, profileCount=0;
  const response=(data,status=200)=>({ok:status===200,status,json:async()=>data});
  const sb={auth:{getSession:async()=>{authCount++;return {data:{session:opts.noSession?null:session}};}},from:()=>({select:()=>({eq:()=>({maybeSingle:async()=>{profileCount++;requests.push('profile');return opts.profileGate ? opts.profileGate.promise : {data:opts.missingProfile?null:{company_name:'Saved Company'},error:opts.profileError?{message:'offline'}:null};}})})})};
  const loc={pathname:'/cana.html',search:'?tender=T1',replace:url=>redirects.push(url)};
  const ctx={URLSearchParams, location:loc,localStorage:{getItem:()=>opts.noToken?null:'token'},document:{getElementById:elem,querySelectorAll:s=>s==='.state'?states:[],querySelector:s=>s==='.steps-bar'?steps:null,createElement:()=>elem('new')},setTimeout:fn=>{timers.push(fn);return timers.length;},clearTimeout(){},console,fetch:async url=>{
      if(url.includes('check-membership')){requests.push('membership');return opts.membershipGate?opts.membershipGate.promise:response({member:!opts.nonmember,plan:'gold'},opts.membershipStatus||200);}
      if(url.includes('get-tender-full')){requests.push('tender');return opts.tenderGate?opts.tenderGate.promise:response({title:'Hackney',lots:[]});}
      if(url.includes('review-allowance'))return response({});
      throw Error(url);
  }};
  ctx.window=ctx;ctx.supabase={createClient:()=>sb};
  vm.createContext(ctx);vm.runInContext(source,ctx);
  return {ctx,elem,requests,redirects,timers,active:()=>states.find(s=>s.active)?.id,counts:()=>[authCount,profileCount],response};
}
test('initial HTML does not show guest form or old steps',()=>{
  assert.match(html,/class="state active" id="state-entry"/);
  assert.match(html,/class="state" id="state-form"/);
  assert.match(html,/class="steps-bar" style="display:none"/);
  assert.doesNotMatch(html,/if \(typeof prefillFromProfile/);
});
test('slow member startup never exposes guest form and requests run in parallel',async()=>{
  const membershipGate=pending(),profileGate=pending(),tenderGate=pending();
  const b=boot({membershipGate,profileGate,tenderGate});
  await tick();
  assert.deepEqual(b.requests.sort(),['membership','profile','tender']);
  assert.equal(b.active(),'state-entry');
  b.timers[0]();
  assert.equal(b.active(),'state-entry');
  assert.equal(b.elem('entry-action').textContent,'Try again');
  membershipGate.resolve(b.response({member:true,plan:'gold'}));
  profileGate.resolve({data:{company_name:'Saved Company'},error:null});
  tenderGate.resolve(b.response({title:'Hackney',lots:[]}));
  await tick();
  assert.equal(b.active(),'state-member');
  assert.equal(b.elem('member-company-name').textContent,'Saved Company');
  assert.equal(b.elem('steps').style.display,'none');
  assert.deepEqual(b.counts(),[1,1]);
  b.ctx.showState('form');
  assert.equal(b.active(),'state-member');
  b.ctx.showState('ch');
  assert.equal(b.active(),'state-member');
});
test('failed checks, missing profile and nonmembers do not enter old form',async()=>{
  for(const [opts,title] of [[{membershipStatus:503},'Could not load your tender'],[{membershipStatus:401},'Please sign in again'],[{missingProfile:true},'Complete your company profile'],[{profileError:true},'Could not load your tender'],[{nonmember:true},'Membership required'],[{noSession:true},'Sign-in could not be confirmed']]){
    const b=boot(opts);await tick();
    assert.equal(b.active(),'state-entry');
    assert.equal(b.elem('entry-title').textContent,title);
  }
});
test('signed-out visitors are directed to login with tender return URL',()=>{
  const b=boot({noToken:true});
  assert.deepEqual(b.redirects,['/login.html?redirect=%2Fcana.html%3Ftender%3DT1']);
  assert.equal(b.active(),'state-entry');
});
