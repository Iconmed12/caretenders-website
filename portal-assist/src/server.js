'use strict';
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {prepare,selectedAnswers}=require('./questionnaire');
const {fixture}=require('./fixture');
const {FixtureRunner,BrowserRunner}=require('./runner');
const TTL=15*60*1000, MAX=3;
const assets=path.resolve(__dirname,'../public');
function createServer({mode=process.env.PORTAL_MODE||'fixture',runnerFactory,ttl=TTL}={}){
 if(!['fixture','browser'].includes(mode))throw new Error('Use fixture or browser mode');
 const sessions=new Map();let starting=0;
 const stop=async(id)=>{const s=sessions.get(id);if(!s)return;sessions.delete(id);await s.runner.close().catch(()=>{});};
 const prune=()=>{for(const [id,s] of sessions)if(Date.now()>s.expires&&!s.busy)void stop(id);};
 const timer=setInterval(prune,1000);timer.unref();
 const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Frame-Options':'SAMEORIGIN','Content-Security-Policy':"default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-src 'self'; frame-ancestors 'self'; connect-src 'self'; form-action 'none'; base-uri 'none'"};
 const send=(res,status,data,type='application/json',extra={})=>{res.writeHead(status,{...headers,'Content-Type':type,...extra});res.end(type==='application/json'?JSON.stringify(data):data);};
 const fail=(res,status,error)=>send(res,status,{error});
 const cookie=req=>/(?:^|;\s*)cana_portal_session=([a-f0-9]{64})(?:;|$)/.exec(req.headers.cookie||'')?.[1];
 const safeBody=async req=>{let raw='';for await(const c of req){raw+=c.toString();if(raw.length>16000)throw Error('Request too large');}return raw?JSON.parse(raw):{};};
 const server=http.createServer(async(req,res)=>{
  // Prototype intentionally bound to loopback. No production hosting or membership data access.
  const address=server.address();const origin='http://127.0.0.1:'+address.port;
  if(req.headers.host!=='127.0.0.1:'+address.port)return fail(res,403,'Local test workspace only');
  const url=new URL(req.url,origin);
  if(url.origin!==origin)return fail(res,403,'Invalid origin');
  if(req.method==='POST'&&(req.headers.origin!==origin||!String(req.headers['content-type']||'').startsWith('application/json')))return fail(res,403,'Same-origin JSON request required');
  if(req.method==='GET'&&url.pathname==='/fixture')return send(res,200,fixture(),'text/html; charset=utf-8');
  if(req.method==='GET'&&['/','/app.js','/style.css'].includes(url.pathname)){
   const file=url.pathname==='/'?'index.html':url.pathname.slice(1);
   const type=file.endsWith('.html')?'text/html; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':'text/javascript; charset=utf-8';
   return send(res,200,fs.readFileSync(path.join(assets,file)),type);
  }
  if(!url.pathname.startsWith('/api/'))return fail(res,404,'Not found');
  prune();
  const id=cookie(req),s=id&&sessions.get(id);
  try{
   if(req.method==='GET'&&url.pathname==='/api/status')return send(res,200,{mode,active:!!s,expires:s?.expires||null});
   if(req.method==='POST'&&url.pathname==='/api/start'){
    await safeBody(req);
    if(s)return fail(res,409,'Close the existing session before starting another');
    if(sessions.size+starting>=MAX)return fail(res,429,'All test sessions are busy. Try again later.');
    starting++;
    let runner;
    try{runner=runnerFactory?await runnerFactory(origin+'/fixture'):mode==='browser'?await BrowserRunner.open(origin+'/fixture'):new FixtureRunner();}
    catch{return fail(res,503,'Chromium could not start. Install the pinned browser runtime and retry in browser mode.');}
    finally{starting--;}
    const next=crypto.randomBytes(32).toString('hex');
    const expires=Date.now()+ttl;sessions.set(next,{runner,expires,busy:false,scanId:null,drafts:[]});
    return send(res,201,{mode,active:true,expires},'application/json',{'Set-Cookie':'cana_portal_session='+next+'; HttpOnly; SameSite=Strict; Path=/; Max-Age='+Math.ceil(ttl/1000)});
   }
   if(!s||Date.now()>s.expires)return fail(res,401,'Start a new test session');
   if(s.busy)return fail(res,409,'Another operation is running');
   if(req.method==='POST'&&url.pathname==='/api/close'){
    await safeBody(req);await stop(id);
    return send(res,200,{active:false},'application/json',{'Set-Cookie':'cana_portal_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'});
   }
   if(req.method==='GET'&&url.pathname==='/api/preview'){
    s.busy=true;try{const preview=await s.runner.preview();return send(res,200,preview,Buffer.isBuffer(preview)?'image/png':'text/html; charset=utf-8');}finally{s.busy=false;}
   }
   if(req.method!=='POST')return fail(res,404,'Not found');
   s.busy=true;
   try{
    const body=await safeBody(req);
    if(url.pathname==='/api/scan'){
     s.drafts=prepare(await s.runner.scan());s.scanId=crypto.randomUUID();
     return send(res,200,{scanId:s.scanId,drafts:s.drafts});
    }
    if(url.pathname==='/api/apply'){
     if(typeof body.scanId!=='string'||body.scanId!==s.scanId)return fail(res,409,'Scan the questionnaire again before applying');
     const items=selectedAnswers(s.drafts,body.selected);
     s.scanId=null; // An approval cannot be replayed.
     const results=await s.runner.apply(items);
     s.drafts=prepare(await s.runner.scan());s.scanId=crypto.randomUUID();
     return send(res,200,{results,drafts:s.drafts,scanId:s.scanId});
    }
    return fail(res,404,'Not found');
   }finally{s.busy=false;}
  }catch(e){return fail(res,400,['Only approved evidence-backed drafts can be populated','Select at least one valid draft','Request too large'].includes(e.message)?e.message:'Operation could not be completed. Scan again or restart the test session.');}
 });
 async function shutdown(){clearInterval(timer);await Promise.all([...sessions.keys()].map(stop));await new Promise(resolve=>server.close(resolve));}
 return {server,shutdown};
}
if(require.main===module){
 if(process.env.NODE_ENV==='production')throw Error('This prototype is for local testing only. Production authentication is not implemented.');
 const {server,shutdown}=createServer();server.listen(Number(process.env.PORT||8765),'127.0.0.1',()=>console.log('Cana Portal Assist: http://127.0.0.1:'+server.address().port+' ('+(process.env.PORTAL_MODE||'fixture')+' mode)'));
 process.on('SIGTERM',()=>shutdown().then(()=>process.exit(0)));process.on('SIGINT',()=>shutdown().then(()=>process.exit(0)));
}
module.exports={createServer};
