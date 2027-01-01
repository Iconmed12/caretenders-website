'use strict';
const {randomUUID}=require('node:crypto');
const {owner}=require('./auth');
const W=1024,H=768;
class SessionError extends Error{
 constructor(status,message){super(message);this.status=status;}
}
class Sessions{
 constructor({launch,clock=Date.now,loginMs=10*60_000,idleMs=15*60_000,lifeMs=60*60_000,capacity=4}){
  Object.assign(this,{launch,clock,loginMs,idleMs,lifeMs,capacity});this.sessions=new Map();this.closed=false;
 }
 expired(s){const now=this.clock();return now>=s.started+this.lifeMs||now>=s.last+this.idleMs||(s.status!=='connected'&&now>=s.started+this.loginMs);}
 public(s){return {sessionId:s.id,status:s.status,width:W,height:H,expiresAt:new Date(Math.min(s.started+this.lifeMs,s.last+this.idleMs,s.status!=='connected'?s.started+this.loginMs:Infinity)).toISOString()};}
 async existing(actor){
  const who=owner(actor);await this.sweep();
  const s=[...this.sessions.values()].find(x=>!x.closing&&!this.expired(x)&&x.userId===who.userId&&x.orgId===who.orgId);
  if(!s||s.busy)return null;
  return this.status(actor,s.id);
 }
 async create(actor){
  const who=owner(actor);await this.sweep();
  if(this.closed)throw new SessionError(503,'Service unavailable');
  if([...this.sessions.values()].some(s=>s.userId===who.userId))throw new SessionError(409,'An active browser session already exists');
  if(this.sessions.size>=this.capacity)throw new SessionError(503,'Browser capacity reached');
  const started=this.clock(),s={...who,id:randomUUID(),started,last:started,status:'awaiting_login',busy:true,browser:null,frame:null,closing:false};
  this.sessions.set(s.id,s);
  try{
   s.browser=await this.launch();
   if(this.closed||s.closing||this.expired(s))throw new Error('Session expired');
   return this.public(s);
  }catch{await this.dispose(s);throw new SessionError(503,'Unable to start secure browser');}
  finally{s.busy=false;}
 }
 async dispose(s){
  s.closing=true;s.frame=null;
  if(s.browser){try{await s.browser.close();}catch{/* a failed browser must never be returned for reuse */}}
  this.sessions.delete(s.id);
 }
 async sweep(){
  await Promise.all([...this.sessions.values()].filter(s=>this.expired(s)&&!s.busy).map(s=>this.dispose(s)));
 }
 async use(actor,id,fn,{touch=true}={}){
  const who=owner(actor),s=this.sessions.get(id);
  if(!s||s.userId!==who.userId||s.orgId!==who.orgId||s.closing)throw new SessionError(404,'Session not found');
  if(this.expired(s)){if(!s.busy)await this.dispose(s);throw new SessionError(404,'Session expired');}
  if(s.busy)throw new SessionError(409,'Browser is busy');
  s.busy=true;
  try{
   if(!s.browser)throw new SessionError(503,'Browser unavailable');
   if(touch)s.last=this.clock();
   const result=await fn(s);
   if(s.closing||this.expired(s)){await this.dispose(s);throw new SessionError(404,'Session expired');}
   return result;
  }catch(e){
   if(e instanceof SessionError)throw e;
   await this.dispose(s);throw new SessionError(503,'Browser stopped. Reconnect to continue');
  }finally{s.busy=false;}
 }
 async refresh(s){
  const current=await s.browser.state();
  if(current==='authenticated'){s.status='connected';s.frame=null;}
  else if(current==='verification_pending'){s.status='verification_pending';s.frame=null;}
  else if(current==='login'){if(s.status!=='awaiting_login')s.frame=null;s.status='awaiting_login';}
  else {
   // Never expose a page outside the inspected sign-in and supplier-home routes.
   await this.dispose(s);
   throw new SessionError(503,'ProContract returned an unrecognised page. Sign-in was not verified.');
  }
 }
 status(actor,id){return this.use(actor,id,async s=>{await this.refresh(s);return this.public(s);},{touch:false});}
 frame(actor,id){return this.use(actor,id,async s=>{
  await this.refresh(s);
  if(s.status!=='awaiting_login')return this.public(s);
  const shot=await s.browser.screenshot();
  const image=Buffer.isBuffer(shot)?shot:shot.image;
  if(!Buffer.isBuffer(image)||image.length>2_500_000)throw Error('Unexpected frame');
  s.frame=randomUUID();return {...this.public(s),frameId:s.frame,image:image.toString('base64'),...(shot.loginForm?{loginForm:shot.loginForm}:{})};
 });}
 input(actor,id,event){return this.use(actor,id,async s=>{
  await this.refresh(s);
  if(s.status!=='awaiting_login'||!s.frame||event?.frameId!==s.frame)throw new SessionError(409,'Refresh the login view');
  const type=event.type;
  if(type==='login'){
   if(typeof event.username!=='string'||!event.username.trim()||event.username.length>320||typeof event.password!=='string'||!event.password||event.password.length>1024||/[\x00-\x1f\x7f]/.test(event.username+event.password))throw new SessionError(400,'Invalid login fields');
  }else if(type==='click'){
   if(!Number.isInteger(event.x)||!Number.isInteger(event.y)||event.x<0||event.y<0||event.x>=W||event.y>=H)throw new SessionError(400,'Invalid pointer');
  }else if(type==='text'){
   if(typeof event.text!=='string'||!event.text.length||event.text.length>1024||/[\x00-\x1f\x7f]/.test(event.text))throw new SessionError(400,'Invalid text');
  }else if(type==='key'){
   if(!['Tab','Shift+Tab','Enter','Backspace','Delete','ArrowLeft','ArrowRight','ArrowUp','ArrowDown','Home','End'].includes(event.key))throw new SessionError(400,'Unsupported key');
  }else if(type==='scroll'){
   if(!Number.isInteger(event.delta)||Math.abs(event.delta)>1200)throw new SessionError(400,'Invalid scroll');
  }else throw new SessionError(400,'Unsupported input');
  s.frame=null;
  await s.browser.input(event);await this.refresh(s);
  return this.public(s);
 });}
 async disconnect(actor,id){
  const who=owner(actor),s=this.sessions.get(id);
  if(!s||who.orgId!==s.orgId||who.userId!==s.userId)throw new SessionError(404,'Session not found');
  await this.dispose(s);return {status:'disconnected'};
 }
 async close(){this.closed=true;await Promise.all([...this.sessions.values()].map(s=>this.dispose(s)));}
}
module.exports={Sessions,SessionError,W,H};
