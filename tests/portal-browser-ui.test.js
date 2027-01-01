'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const script=fs.readFileSync(require('node:path').join(__dirname,'../public/portal-connections.js'),'utf8');
const sessionId='11111111-1111-4111-8111-111111111111',frameId='22222222-2222-4222-8222-222222222222';
async function until(fn){for(let i=0;i<25;i++){if(fn())return;await new Promise(r=>setImmediate(r));}assert.ok(fn(),'expected asynchronous state not reached');}
function fixture({eligible=true,available=false,pending=false,resume=false,native=false,loginOutcome='connected'}={}){
 const calls=[],nodes=new Map();let state='awaiting_login';
 function el(id){
  if(!nodes.has(id))nodes.set(id,{hidden:true,value:'',style:{},dataset:{},classList:{toggle(){}},addEventListener(k,fn){this[k]=fn;},removeAttribute(k){delete this[k];},setAttribute(k,v){this[k]=v;},focus(){this.focused=true;},blur(){this.focused=false;},setSelectionRange(){},getBoundingClientRect(){return {width:512,height:384,left:0,top:0};}});
  return nodes.get(id);
 }
 const response=(value,status=200)=>({ok:status===200,status,json:async()=>value});
 const frame=()=>({sessionId,status:state,...(state==='awaiting_login'?{frameId,image:'YWJj',...(native?{loginForm:{username:{x:60,y:170,width:180,height:28},password:{x:60,y:250,width:180,height:28},submit:{x:60,y:330,width:60,height:24}}}:{})}:{})});
 const window={addEventListener(){},confirm:()=>true};
 vm.runInNewContext(script,{window,document:{getElementById:el},setTimeout:(fn,ms)=>ms<1000?setImmediate(fn):null,clearTimeout:clearImmediate,AbortSignal,fetch:async(url,opt)=>{
  const body=opt.body?JSON.parse(opt.body):null;calls.push({url,body});
  if(url.endsWith('portal-assist-connections'))return response({eligible,status:pending?'setup_requested':'not_connected'});
  if(body.action==='ready')return available?response({available:true,session:resume?frame():null}):response({},503);
  if(body.action==='sessions')return response({sessionId,status:state});
  if(body.action==='frame')return state==='ended'?response({},404):response(frame());
  if(body.action==='input'){if(body.event.key==='Enter'||body.event.type==='login'){state=loginOutcome;if(state==='ended')return response({},503);}return response({sessionId,status:state});}
  if(body.action==='disconnect')return response({status:'disconnected'});
  return response(frame());
 }});
 return {el,calls,init:()=>window.canaPortalConnections({auth:{getSession:async()=>({data:{session:{access_token:'test'}}})}})};
}
test('unavailable worker never offers an enabled connect action',async()=>{
 const t=fixture();await t.init();assert.equal(t.el('portal-connection-status').textContent,'Unavailable');assert.equal(t.el('portal-connection-action').disabled,true);assert.equal(t.el('portal-login').hidden,true);
});
test('nonmember or ineligible accounts never query the browser gateway',async()=>{
 const t=fixture({eligible:false});await t.init();assert.equal(t.calls.length,1);assert.equal(t.el('portal-connections').hidden,true);
});
test('enabled worker starts actual session, renders a frame, and disconnects',async()=>{
 const t=fixture({available:true,pending:true});await t.init();
 const button=t.el('portal-connection-action');assert.equal(button.textContent,'Connect ProContract');
 await button.click();
 assert.equal(t.el('portal-connection-status').textContent,'Signing in');
 assert.equal(t.el('portal-login').hidden,false);assert.equal(t.el('portal-browser-frame').src,'data:image/jpeg;base64,YWJj');
 await button.click();assert.equal(t.calls.at(-1).body.action,'disconnect');assert.equal(t.el('portal-login').hidden,true);
});
test('ready response restores only the returned session and signed-in state hides login controls',async()=>{
 const t=fixture({available:true,resume:true});await t.init();
 assert.equal(t.el('portal-connection-status').textContent,'Signing in');
 t.el('portal-browser-text').keydown({key:'Enter',preventDefault(){}});
 await until(()=>t.el('portal-connection-status').textContent==='Signed in');
 assert.equal(t.el('portal-connection-status').textContent,'Signed in');
 assert.equal(t.el('portal-login').hidden,true);assert.equal(t.el('portal-browser-frame').src,undefined);
});

test('click and type directly, preserving pointer order and batching text without the old entry form',async()=>{
 const t=fixture({available:true,resume:true});await t.init();
 const image=t.el('portal-browser-frame'),input=t.el('portal-browser-text');
 image.click({clientX:80,clientY:120});
 assert.equal(input.focused,true);
 input.value='\u200ba';input.input({inputType:'insertText'});
 input.value='\u200bb';input.input({inputType:'insertText'});
 input.keydown({key:'Tab',preventDefault(){}});
 input.paste({preventDefault(){},clipboardData:{getData:()=> 'fixture-password'}});
 input.keydown({key:'Enter',preventDefault(){}});
 await until(()=>t.el('portal-connection-status').textContent==='Signed in');
 const events=t.calls.filter(c=>c.body?.action==='input').map(c=>c.body.event);
 assert.deepEqual(events.map(e=>e.type),['click','text','key','text','key']);
 assert.equal(events[0].x,160);assert.equal(events[0].y,240);
 assert.equal(events[1].text,'ab');assert.equal(events[2].key,'Tab');assert.equal(events[3].text,'fixture-password');assert.equal(events[4].key,'Enter');
 assert.equal(input.value,'');
});
test('backspace and escape are handled without sending unwanted characters',async()=>{
 const t=fixture({available:true,resume:true});await t.init();
 const input=t.el('portal-browser-text');t.el('portal-browser-frame').click({clientX:40,clientY:40});
 input.keydown({key:'Backspace',preventDefault(){}});
 input.keydown({key:'Escape',preventDefault(){}});
 assert.equal(input.focused,false);
 await until(()=>t.calls.filter(c=>c.body?.action==='input').length===2);
 const events=t.calls.filter(c=>c.body?.action==='input').map(c=>c.body.event);
 assert.equal(events[1].key,'Backspace');
});

test('native fields do not transmit any keystrokes; one submit sends one login action and clears password',async()=>{
 const t=fixture({available:true,resume:true,native:true});await t.init();
 const form=t.el('portal-native-form'),username=t.el('portal-native-user'),password=t.el('portal-native-pass');
 assert.equal(form.hidden,false);
 username.value='fixture-user';password.value='fixture-secret';
 assert.equal(t.calls.filter(c=>c.body?.action==='input').length,0);
 form.submit({preventDefault(){}});
 assert.equal(password.value,'');
 await until(()=>t.el('portal-connection-status').textContent==='Signed in');
 const actions=t.calls.filter(c=>c.body?.action==='input');
 assert.equal(actions.length,1);assert.equal(actions[0].body.event.type,'login');
 assert.equal(actions[0].body.event.password,'fixture-secret');
 assert.equal(password.value,'');assert.equal(form.hidden,true);
});

test('cookie and other portal clicks remain interactive with native login fields visible',async()=>{
 const t=fixture({available:true,resume:true,native:true});await t.init();
 const form=t.el('portal-native-form'),username=t.el('portal-native-user'),password=t.el('portal-native-pass');
 username.value='fixture-user';password.value='fixture-secret';
 t.el('portal-browser-frame').click({clientX:300,clientY:185});
 await until(()=>t.calls.filter(c=>c.body?.action==='input').length===1 && !t.el('portal-native-submit').disabled);
 const actions=t.calls.filter(c=>c.body?.action==='input');
 assert.equal(actions[0].body.event.type,'click');
 assert.equal(actions[0].body.event.x,600);assert.equal(actions[0].body.event.y,370);
 assert.equal(t.el('portal-browser-text').focused,false);
 assert.equal(username.value,'fixture-user');assert.equal(password.value,'fixture-secret');assert.equal(form.hidden,false);
 form.submit({preventDefault(){}});
 await until(()=>t.el('portal-connection-status').textContent==='Signed in');
 assert.deepEqual(t.calls.filter(c=>c.body?.action==='input').map(c=>c.body.event.type),['click','login']);
});

test('failed sign-in followed by missing session clears stale controls without replaying password',async()=>{
 const t=fixture({available:true,resume:true,native:true,loginOutcome:'ended'});await t.init();
 t.el('portal-native-user').value='fixture-user';t.el('portal-native-pass').value='fixture-secret';
 t.el('portal-native-form').submit({preventDefault(){}});
 await until(()=>t.el('portal-connection-status').textContent==='Not connected');
 assert.equal(t.el('portal-connection-action').disabled,false);
 assert.equal(t.el('portal-login').hidden,true);
 assert.match(t.el('portal-connection-message').textContent,/session has ended/);
 assert.equal(t.calls.filter(c=>c.body?.action==='input').length,1);
});
test('unverified known dashboard hides login controls and never resends credentials',async()=>{
 const t=fixture({available:true,resume:true,native:true,loginOutcome:'verification_pending'});await t.init();
 t.el('portal-native-user').value='fixture-user';t.el('portal-native-pass').value='fixture-secret';
 t.el('portal-native-form').submit({preventDefault(){}});
 await until(()=>t.el('portal-connection-status').textContent==='Verifying sign-in');
 assert.equal(t.el('portal-login').hidden,true);assert.equal(t.calls.filter(c=>c.body?.action==='input').length,1);
});
