'use strict';
const {W,H}=require('./sessions');
const ORIGIN='https://procontract.due-north.com';
function providerConfig(env){
 // Live access is disabled by default. Set only when the actual supplier login
 // flow, allowed paths and provider permissions have been verified.
 if(env.PORTAL_ASSIST_PROVIDER_AUTHORISED!=='true')throw Error('ProContract browser access not enabled');
 const loginPaths=(env.PROCONTRACT_LOGIN_PATHS||'/Login').split(',').map(s=>s.trim());
 const authPaths=(env.PROCONTRACT_AUTH_PATHS||'').split(',').filter(Boolean).map(s=>s.trim());
 const marker=env.PROCONTRACT_AUTH_MARKER;
 const safePath=p=>/^\/[A-Za-z0-9/_-]{1,150}$/.test(p)&&!p.includes('//');
 if(!loginPaths.includes('/Login')||!loginPaths.every(safePath)||!authPaths.length||!authPaths.every(safePath)||!marker||marker.length>200||loginPaths.some(p=>authPaths.some(a=>a.toLowerCase()===p.toLowerCase())))throw Error('Verified login routes and authenticated marker required');
 return {origin:ORIGIN,start:ORIGIN+'/Login',loginPaths,authPaths,marker};
}
function allowedURL(raw,origin){
 try{const url=new URL(raw);return url.origin===origin&&url.protocol==='https:'&&!url.username&&!url.password;}catch{return false;}
}
async function launchBrowser(config,{chromium=require('playwright').chromium}={}){
 const browser=await chromium.launch({headless:true,chromiumSandbox:true});
 try{
  const context=await browser.newContext({viewport:{width:W,height:H},acceptDownloads:false,serviceWorkers:'block',permissions:[],ignoreHTTPSErrors:false});
  await context.route('**/*',route=>allowedURL(route.request().url(),config.origin)?route.continue():route.abort());
  await context.routeWebSocket('**/*',ws=>ws.close());
  const page=await context.newPage();
  context.on('page',p=>{if(p!==page)p.close().catch(()=>{});});
  page.on('download',d=>d.cancel().catch(()=>{}));
  await page.goto(config.start,{waitUntil:'domcontentloaded',timeout:15_000});
  const exact=(paths,path)=>paths.some(x=>x.toLowerCase()===path.toLowerCase());
  const state=async()=>{
   const raw=page.url();if(!allowedURL(raw,config.origin))return 'unknown';
   const pathname=new URL(raw).pathname;
   if(exact(config.loginPaths,pathname))return 'login';
   if(exact(config.authPaths,pathname)&&await page.locator(config.marker).count()===1&&await page.locator(config.marker).isVisible())return 'authenticated';
   return 'unknown';
  };
  const requireLogin=async()=>{if(await state()!=='login')throw Error('Not on verified login route');};
  return {
   state,
   async screenshot(){await requireLogin();return page.screenshot({type:'jpeg',quality:80,timeout:8000,mask:[page.locator('input[type=password]')]});},
   async input(e){
    await requireLogin();
    if(e.type==='click')await page.mouse.click(e.x,e.y);
    else if(e.type==='text')await page.keyboard.insertText(e.text);
    else if(e.type==='key')await page.keyboard.press(e.key);
    else if(e.type==='scroll')await page.mouse.wheel(0,e.delta);
    // Wait for submit navigation and auth marker before classifying; no arbitrary
    // navigation, clipboard, scripts or keyboard shortcuts supplied by callers.
    await page.waitForLoadState('domcontentloaded',{timeout:8000});
   },
   // Intended for trusted worker integration only; never return via public API.
   page,
   async close(){await browser.close();}
  };
 }catch(e){await browser.close().catch(()=>{});throw e;}
}
module.exports={providerConfig,allowedURL,launchBrowser};
