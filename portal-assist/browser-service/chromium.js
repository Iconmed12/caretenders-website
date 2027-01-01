'use strict';
const {W,H}=require('./sessions');
const ORIGIN='https://procontract.due-north.com';
// Observed in the supplier's authenticated dashboard. Require both exact visible
// labels rather than guessing an element ID or treating the URL alone as proof.
const HOME_PATH='/SupplierPostLoginHome';
const HOME_LABELS=Object.freeze(['Vendor profile','Workgroups']);
function providerConfig(env){
 // This switch enables only the member-controlled login browser; it is not
 // provider approval for automated tender access or credential sharing.
 if(env.PORTAL_ASSIST_USER_LOGIN_ENABLED!=='true')throw Error('ProContract browser access not enabled');
 const loginPaths=(env.PROCONTRACT_LOGIN_PATHS||'/Login').split(',').map(s=>s.trim());
 const authPaths=[HOME_PATH];
 const safePath=p=>/^\/[A-Za-z0-9/_-]{1,150}$/.test(p)&&!p.includes('//');
 if(!loginPaths.includes('/Login')||!loginPaths.every(safePath)||loginPaths.some(p=>authPaths.some(a=>a.toLowerCase()===p.toLowerCase())))throw Error('Verified login routes required');
 return {origin:ORIGIN,start:ORIGIN+'/Login',loginPaths,authPaths,authLabels:HOME_LABELS};
}
function allowedURL(raw,origin){
 try{const url=new URL(raw);return url.origin===origin&&url.protocol==='https:'&&!url.username&&!url.password;}catch{return false;}
}
async function classifyPage(page,config){
 const raw=page.url();
 if(!allowedURL(raw,config.origin))return 'unknown';
 const pathname=new URL(raw).pathname;
 const exact=paths=>paths.some(x=>x.toLowerCase()===pathname.toLowerCase());
 if(exact(config.loginPaths))return 'login';
 if(!exact(config.authPaths))return 'unknown';
 for(const label of config.authLabels){
  const marker=page.getByText(label,{exact:true});
  if(await marker.count()!==1||!await marker.isVisible())return 'unknown';
 }
 return 'authenticated';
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
  const state=async()=>{
   // Login may redirect before dashboard content is visible. Wait briefly on
   // the observed home path; never expose an authenticated frame.
   if(allowedURL(page.url(),config.origin)&&config.authPaths.some(x=>x.toLowerCase()===new URL(page.url()).pathname.toLowerCase())){
    for(const label of config.authLabels){
     await page.getByText(label,{exact:true}).waitFor({state:'visible',timeout:6000});
    }
   }
   return classifyPage(page,config);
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
module.exports={providerConfig,allowedURL,classifyPage,launchBrowser};
