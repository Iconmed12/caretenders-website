'use strict';
const http=require('node:http');
const {secretKey,verifier,ID,owner}=require('./auth');
const {Sessions,SessionError}=require('./sessions');
const {ConnectionStore}=require('./connection-store');
const {providerConfig,launchBrowser}=require('./chromium');
function json(res,status,value){
 res.writeHead(status,{'content-type':'application/json','cache-control':'no-store, private','x-content-type-options':'nosniff','referrer-policy':'no-referrer'});res.end(JSON.stringify(value));
}
async function body(req){
 let size=0;const chunks=[];
 for await(const chunk of req){size+=chunk.length;if(size>8192)throw new SessionError(413,'Request too large');chunks.push(chunk);}
 return Buffer.concat(chunks);
}
function createService({key,launch,enabled=true,clock=Date.now,...limits}){
 const verify=verifier(key,{clock}),sessions=new Sessions({launch,clock,...limits});
 const server=http.createServer(async(req,res)=>{
  try{
   if(req.method==='GET'&&req.url==='/health'){json(res,200,{ok:true});return;}
   if(req.method!=='POST'||!['/ready','/sessions','/status','/frame','/input','/disconnect','/resume'].includes(req.url)){json(res,404,{error:'Not found'});return;}
   if(req.headers['content-type']!=='application/json'){json(res,415,{error:'JSON required'});return;}
   const bytes=await body(req);
   if(!verify(req.method,req.url,bytes,req.headers)){json(res,401,{error:'Unauthorised'});return;}
   let data;try{data=JSON.parse(bytes.toString('utf8'));owner(data);}catch{json(res,400,{error:'Invalid request'});return;}
   if(!data||Object.keys(data).some(k=>!['userId','orgId','sessionId','event','rememberSession'].includes(k))){json(res,400,{error:'Invalid request'});return;}
   if(data.rememberSession!==undefined&&(req.url!=='/sessions'||data.rememberSession!==true)){json(res,400,{error:'Invalid retention request'});return;}
   if(req.url==='/ready'){if(data.sessionId||data.event){json(res,400,{error:'Invalid request'});return;}json(res,200,{available:enabled,session:enabled?await sessions.existing(data):null,...(enabled&&sessions.store?{persistentSupported:true}:{})});return;}
   if(!enabled){json(res,503,{error:'Portal access is not enabled'});return;}
   if(req.url==='/sessions'){if(data.sessionId||data.event){json(res,400,{error:'Invalid request'});return;}json(res,201,await sessions.create(data,{rememberSession:data.rememberSession===true}));return;}
   if(!ID.test(data.sessionId||'')){json(res,400,{error:'Invalid session'});return;}
   const action=req.url.slice(1);
   if(action==='input'){
    if(!data.event||Object.keys(data.event).some(k=>!['frameId','type','x','y','text','key','delta','username','password'].includes(k))){json(res,400,{error:'Invalid input'});return;}
    if(data.event.type==='login'&&Object.keys(data.event).some(k=>!['frameId','type','username','password'].includes(k))){json(res,400,{error:'Invalid login input'});return;}
   }else if(data.event){json(res,400,{error:'Invalid request'});return;}
   json(res,200,await sessions[action](data,data.sessionId,data.event));
  }catch(e){if(!res.headersSent)json(res,e instanceof SessionError?e.status:503,{error:e instanceof SessionError?e.message:'Browser service unavailable'});}
 });
 server.requestTimeout=30_000;server.headersTimeout=10_000;
 const timer=setInterval(()=>sessions.sweep().catch(()=>{}),15_000);timer.unref();
 return {server,sessions,async close(){clearInterval(timer);await sessions.close();await new Promise(r=>server.close(r));}};
}
if(require.main===module){
 const key=secretKey(process.env.CANA_BROWSER_SIGNING_KEY),enabled=process.env.PORTAL_ASSIST_USER_LOGIN_ENABLED==='true';
 const config=enabled?providerConfig(process.env):null;
 const store=process.env.CANA_CONNECTION_DIR?new ConnectionStore({dir:process.env.CANA_CONNECTION_DIR,key:secretKey(process.env.CANA_CONNECTION_KEY)}):null;
 const service=createService({key,enabled,store,capacity:1,launch:(cookies=[])=>{if(!config)throw Error('Portal access disabled');return launchBrowser(config,{cookies});}});
 if(store){const cleanup=setInterval(()=>store.sweep().catch(()=>{}),60*60_000);cleanup.unref();}
 // Run behind private networking or a TLS proxy. Never expose directly to browsers.
 service.server.listen(Number(process.env.PORT||8080),process.env.BIND_HOST||'127.0.0.1');
 for(const signal of ['SIGTERM','SIGINT'])process.once(signal,()=>service.close().finally(()=>process.exit(0)));
}
module.exports={createService};
