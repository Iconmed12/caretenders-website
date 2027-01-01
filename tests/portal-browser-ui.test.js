'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const script=fs.readFileSync(require('node:path').join(__dirname,'../public/portal-connections.js'),'utf8');
const sessionId='11111111-1111-4111-8111-111111111111',frameId='22222222-2222-4222-8222-222222222222';
function fixture({eligible=true,available=false,pending=false,resume=false}={}){
 const calls=[],nodes=new Map();let state='awaiting_login';
 function el(id){
  if(!nodes.has(id))nodes.set(id,{hidden:true,value:'',dataset:{},classList:{toggle(){}},addEventListener(k,fn){this[k]=fn;},removeAttribute(k){delete this[k];},setAttribute(k,v){this[k]=v;},querySelector(){return el('submit');},getBoundingClientRect(){return {width:512,height:384,left:0,top:0};}});
  return nodes.get(id);
 }
 const response=(value,status=200)=>({ok:status===200,status,json:async()=>value});
 const frame=()=>({sessionId,status:state,...(state==='awaiting_login'?{frameId,image:'YWJj'}:{})});
 const window={addEventListener(){},confirm:()=>true};
 vm.runInNewContext(script,{window,document:{getElementById:el},setTimeout:()=>1,clearTimeout(){},AbortSignal,fetch:async(url,opt)=>{
  const body=opt.body?JSON.parse(opt.body):null;calls.push({url,body});
  if(url.endsWith('portal-assist-connections'))return response({eligible,status:pending?'setup_requested':'not_connected'});
  if(body.action==='ready')return available?response({available:true,session:resume?frame():null}):response({},503);
  if(body.action==='sessions')return response({sessionId,status:state});
  if(body.action==='frame')return response(frame());
  if(body.action==='input'){if(body.event.key==='Enter')state='connected';return response({sessionId,status:state});}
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
 t.el('portal-browser-enter').click();
 await new Promise(resolve=>setImmediate(resolve));
 assert.equal(t.el('portal-connection-status').textContent,'Signed in');
 assert.equal(t.el('portal-login').hidden,true);assert.equal(t.el('portal-browser-frame').src,undefined);
});
