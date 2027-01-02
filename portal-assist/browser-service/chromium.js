'use strict';
const {W,H}=require('./sessions');
const ORIGIN='https://procontract.due-north.com';
// Observed in the supplier's authenticated dashboard. Require both exact visible
// labels rather than guessing an element ID or treating the URL alone as proof.
const HOME_PATH='/SupplierPostLoginHome';
const HOME_LABELS=Object.freeze(['Vendor profile','Workgroups','Company details summary','Activities','Opportunities']);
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
 // Require two independent, previously observed supplier-home sections.
 // The visible sections may differ by account and screen configuration.
 let verified=0;
 for(const label of config.authLabels){
  const marker=page.getByText(label,{exact:true});
  const count=await marker.count();
  if(count===1&&await marker.isVisible())verified++;
  else if(count>1&&count<=20&&typeof marker.nth==='function'){
   const visibility=await Promise.all(Array.from({length:count},(_,i)=>marker.nth(i).isVisible()));
   if(visibility.filter(Boolean).length===1)verified++;
  }
  if(verified>=2)return 'authenticated';
 }
 return 'verification_pending';
}
// Locate the actual visible fields of the provider's login form; no client
// coordinates or selectors can choose what receives credentials.
async function loginForm(page){
 const username=page.getByLabel('User Name',{exact:true});
 const password=page.getByLabel('Password',{exact:true});
 const submit=page.getByRole('button',{name:/^continue$/i});
 if(await username.count()!==1||await password.count()!==1||await submit.count()!==1)return null;
 if(!await username.isVisible()||!await password.isVisible()||!await submit.isVisible()||!await username.isEditable()||!await password.isEditable()||!await submit.isEnabled())return null;
 if(!await username.evaluate(el=>el.tagName==='INPUT'&&['text','email'].includes(el.type))||!await password.evaluate(el=>el.tagName==='INPUT'&&el.type==='password'))return null;
 const fields={};
 for(const [key,el] of Object.entries({username,password,submit})){
  const box=await el.boundingBox();
  if(!box||box.x<0||box.y<0||box.width<8||box.height<8||box.x+box.width>W||box.y+box.height>H)return null;
  fields[key]={x:box.x,y:box.y,width:box.width,height:box.height};
 }
 return {username,password,submit,fields};
}
async function launchBrowser(config,{chromium=require('playwright').chromium,cookies=[]}={}){
 const browser=await chromium.launch({headless:true,chromiumSandbox:true});
 try{
  const context=await browser.newContext({viewport:{width:W,height:H},acceptDownloads:false,serviceWorkers:'block',permissions:[],ignoreHTTPSErrors:false});
  await context.route('**/*',route=>allowedURL(route.request().url(),config.origin)?route.continue():route.abort());
  await context.routeWebSocket('**/*',ws=>ws.close());
  const page=await context.newPage();
  context.on('page',p=>{if(p!==page)p.close().catch(()=>{});});
  page.on('download',d=>d.cancel().catch(()=>{}));
  if(cookies.length)await context.addCookies(cookies);
  await page.goto(cookies.length?config.origin+HOME_PATH:config.start,{waitUntil:'domcontentloaded',timeout:15_000});
  const state=async()=>{
   // Login may redirect before dashboard content is visible. Wait briefly on
   // the observed home path; never expose an authenticated frame.
   if(allowedURL(page.url(),config.origin)&&config.authPaths.some(x=>x.toLowerCase()===new URL(page.url()).pathname.toLowerCase())){
    // Delayed or ambiguous dashboard markers must not destroy a signed-in
    // browser or be treated as proof of sign-in.
    if(await classifyPage(page,config)==='authenticated')return 'authenticated';
    // Wait once for content to settle; a later status check can complete verification.
    await new Promise(resolve=>setTimeout(resolve,1200));
   }
   return classifyPage(page,config);
  };
  const requireLogin=async()=>{if(await state()!=='login')throw Error('Not on verified login route');};
  return {
   state,
   async cookies(){if(await state()!=='authenticated')throw Error('Portal sign-in not verified');return context.cookies(config.origin);},
   async revalidate(){await page.goto(config.origin+HOME_PATH,{waitUntil:'domcontentloaded',timeout:15_000});return state();},
   async screenshot(){
    await requireLogin();
    const form=await loginForm(page);
    const image=await page.screenshot({type:'jpeg',quality:80,timeout:8000,mask:form?[form.username,form.password]:[page.locator('input[type=password]')],maskColor:'#ffffff'});
    return {image,loginForm:form?.fields||null};
   },
   async input(e){
    await requireLogin();
    if(e.type==='login'){
     const form=await loginForm(page);
     if(!form)throw Error('Login form not recognised');
     await form.username.fill(e.username);
     await form.password.fill(e.password);
     await form.submit.click({timeout:8000});
     await page.waitForURL(url=>config.authPaths.some(x=>x.toLowerCase()===url.pathname.toLowerCase()),{timeout:5000}).catch(()=>{});
     // A submitted form may return a login error or navigate to the dashboard.
     // Do not retry or handle MFA automatically.
    }else if(e.type==='click')await page.mouse.click(e.x,e.y);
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
module.exports={providerConfig,allowedURL,classifyPage,loginForm,launchBrowser};
